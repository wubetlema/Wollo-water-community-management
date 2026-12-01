const router = require('express').Router();
const { Op } = require('sequelize');
const { query, param } = require('express-validator');
const {
  sequelize,
  WaterPoint,
  WaterLevelMeasurement,
  WaterQualityInspection,
  DistributionSchedule,
  DistributionRecord,
  CommunityReport,
  MaintenanceRequest,
  MaintenanceRecord,
  SparePart,
  SparePartUsage,
  Community,
  User,
} = require('../models');
const { authenticate, allow } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const { allowOnly } = require('../middleware/requestShape');
const validate = require('../middleware/validate');
const PDFDocument = require('pdfkit');

function monthKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function yearKey(date) {
  return String(new Date(date).getFullYear());
}

function formatDate(date) {
  return new Date(date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatInteger(num) {
  return Number(num || 0).toLocaleString();
}

async function fetchReportData(communityId, from, to, isAdmin) {
  const scope = isAdmin ? {} : { communityId };
  const dateRange = { [Op.gte]: from, [Op.lte]: to };

  // Fetch independent queries in parallel
  const [
    points,
    measurements,
    qualityInspections,
    schedules,
    records,
    reports,
    maintenanceRequests,
    spareParts,
  ] = await Promise.all([
    WaterPoint.findAll({ where: scope, attributes: ['id', 'name', 'status', 'waterLevelPercent', 'lowWaterThresholdPercent', 'communityId', 'householdCapacity'] }),
    (async () => {
      const pointIds = scope.communityId
        ? await WaterPoint.findAll({ where: scope, attributes: ['id'], raw: true }).then(r => r.map(p => p.id))
        : null;
      return WaterLevelMeasurement.findAll({
        where: { measuredAt: dateRange, ...(pointIds ? { waterPointId: { [Op.in]: pointIds } } : {}) },
        attributes: ['waterPointId', 'waterLevelPercent', 'measuredAt'],
      });
    })(),
    WaterQualityInspection.findAll({ where: { ...scope, testDate: dateRange }, attributes: ['waterPointId', 'assessment', 'testDate', 'parameters', 'results'] }),
    DistributionSchedule.findAll({ where: { ...scope, startsAt: dateRange }, include: [{ association: 'records', attributes: ['distributedLitres', 'householdCount'] }, { association: 'waterPoint', attributes: ['name'] }], attributes: ['id', 'groupName', 'startsAt', 'status', 'householdCount'] }),
    DistributionRecord.findAll({ attributes: ['distributedLitres', 'householdCount', 'recordedAt'], include: [{ association: 'schedule', where: scope, attributes: [] }] }),
    CommunityReport.findAll({ where: { ...scope, createdAt: dateRange }, attributes: ['status', 'priority', 'type', 'createdAt', 'resolvedAt'] }),
    MaintenanceRequest.findAll({ where: { ...scope, createdAt: dateRange }, attributes: ['id', 'status', 'priority', 'createdAt', 'resolvedAt', 'waterPointId'] }),
    SparePart.findAll({ where: scope, attributes: ['id', 'name', 'quantity', 'reorderLevel', 'unitCost', 'communityId', 'waterPointId'] }),
  ]);

  // Fetch dependent queries sequentially after maintenanceRequests resolves
  const requestIds = maintenanceRequests.length ? maintenanceRequests.map(r => r.id) : [0];
  const [maintenanceRecords, sparePartUsages] = await Promise.all([
    MaintenanceRecord.findAll({ where: { requestId: { [Op.in]: requestIds } }, attributes: ['requestId', 'cost', 'completedAt', 'partsCost', 'laborCost'] }),
    SparePartUsage.findAll({ attributes: ['sparePartId', 'quantity', 'totalCost', 'maintenanceRecordId'], include: [{ model: MaintenanceRecord, as: 'maintenanceRecord', where: { requestId: { [Op.in]: requestIds } }, attributes: [] }] }),
  ]);

  const pointIds = points.map(p => p.id);
  const measurementsByPoint = new Map();
  for (const m of measurements) {
    if (!measurementsByPoint.has(m.waterPointId)) measurementsByPoint.set(m.waterPointId, []);
    measurementsByPoint.get(m.waterPointId).push(m);
  }

  const qualityByPoint = new Map();
  for (const q of qualityInspections) {
    if (!qualityByPoint.has(q.waterPointId)) qualityByPoint.set(q.waterPointId, []);
    qualityByPoint.get(q.waterPointId).push(q);
  }

  const waterAvailability = points.map(p => {
    const pointMeasurements = measurementsByPoint.get(p.id) || [];
    const avgLevel = pointMeasurements.length
      ? Math.round(pointMeasurements.reduce((s, m) => s + Number(m.waterLevelPercent), 0) / pointMeasurements.length)
      : p.waterLevelPercent ?? null;
    const pointQuality = qualityByPoint.get(p.id) || [];
    const unsafeCount = pointQuality.filter(q => q.assessment === 'UNSAFE').length;
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      currentLevel: p.waterLevelPercent,
      avgLevel,
      threshold: p.lowWaterThresholdPercent,
      householdCapacity: p.householdCapacity,
      measurementCount: pointMeasurements.length,
      qualityTests: pointQuality.length,
      unsafeTests: unsafeCount,
    };
  });

  const distributionByMonth = new Map();
  for (const schedule of schedules) {
    const key = monthKey(schedule.startsAt);
    if (!distributionByMonth.has(key)) distributionByMonth.set(key, { month: key, planned: 0, served: 0, litres: 0, schedules: 0, completed: 0 });
    const row = distributionByMonth.get(key);
    row.planned += Number(schedule.householdCount || 0);
    row.served += schedule.records.reduce((s, r) => s + Number(r.householdCount || 0), 0);
    row.litres += schedule.records.reduce((s, r) => s + Number(r.distributedLitres || 0), 0);
    row.schedules++;
    if (schedule.status === 'COMPLETED') row.completed++;
  }

  const maintenanceByMonth = new Map();
  for (const req of maintenanceRequests) {
    const key = monthKey(req.createdAt);
    if (!maintenanceByMonth.has(key)) maintenanceByMonth.set(key, { month: key, total: 0, resolved: 0, urgent: 0, cost: 0 });
    const row = maintenanceByMonth.get(key);
    row.total++;
    if (req.status === 'RESOLVED') row.resolved++;
    if (req.priority === 'URGENT') row.urgent++;
  }
  for (const rec of maintenanceRecords) {
    const req = maintenanceRequests.find(r => r.id === rec.requestId);
    if (req) {
      const key = monthKey(req.createdAt);
      if (maintenanceByMonth.has(key)) maintenanceByMonth.get(key).cost += Number(rec.cost || 0);
    }
  }

  const qualityByMonth = new Map();
  for (const q of qualityInspections) {
    const key = monthKey(q.testDate);
    if (!qualityByMonth.has(key)) qualityByMonth.set(key, { month: key, total: 0, safe: 0, unsafe: 0, inconclusive: 0 });
    const row = qualityByMonth.get(key);
    row.total++;
    if (q.assessment === 'SAFE') row.safe++;
    else if (q.assessment === 'UNSAFE') row.unsafe++;
    else row.inconclusive++;
  }

  const sparePartSummary = spareParts.map(p => {
    const usages = sparePartUsages.filter(u => u.sparePartId === p.id);
    const totalUsed = usages.reduce((s, u) => s + Number(u.quantity || 0), 0);
    const totalCost = usages.reduce((s, u) => s + Number(u.totalCost || 0), 0);
    return {
      name: p.name,
      currentStock: Number(p.quantity),
      reorderLevel: Number(p.reorderLevel),
      unitCost: Number(p.unitCost),
      usedInPeriod: totalUsed,
      costInPeriod: totalCost,
      lowStock: Number(p.quantity) <= Number(p.reorderLevel),
    };
  });

  const totalPlannedHouseholds = schedules.reduce((s, sc) => s + Number(sc.householdCount || 0), 0);
  const totalServedHouseholds = records.reduce((s, r) => s + Number(r.householdCount || 0), 0);
  const totalLitres = records.reduce((s, r) => s + Number(r.distributedLitres || 0), 0);
  const totalMaintenanceCost = maintenanceRecords.reduce((s, r) => s + Number(r.cost || 0), 0);
  const totalPartsCost = maintenanceRecords.reduce((s, r) => s + Number(r.partsCost || 0), 0);
  const totalLaborCost = maintenanceRecords.reduce((s, r) => s + Number(r.laborCost || 0), 0);

  return {
    period: { from, to },
    community: isAdmin ? 'All Communities' : (await Community.findByPk(communityId))?.name || `Community ${communityId}`,
    waterPoints: waterAvailability,
    distributionByMonth: [...distributionByMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
    maintenanceByMonth: [...maintenanceByMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
    qualityByMonth: [...qualityByMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
    spareParts: sparePartSummary,
    summary: {
      totalWaterPoints: points.length,
      operationalPoints: points.filter(p => p.status === 'OPERATIONAL').length,
      lowWaterPoints: waterAvailability.filter(w => w.avgLevel !== null && w.avgLevel <= (w.threshold || 20)).length,
      totalDistributionSchedules: schedules.length,
      completedSchedules: schedules.filter(s => s.status === 'COMPLETED').length,
      plannedHouseholds: totalPlannedHouseholds,
      servedHouseholds: totalServedHouseholds,
      coveragePercent: totalPlannedHouseholds ? Math.round((totalServedHouseholds / totalPlannedHouseholds) * 100) : null,
      totalLitres,
      totalReports: reports.length,
      openReports: reports.filter(r => r.status !== 'RESOLVED').length,
      totalMaintenanceRequests: maintenanceRequests.length,
      resolvedMaintenance: maintenanceRequests.filter(r => r.status === 'RESOLVED').length,
      urgentMaintenance: maintenanceRequests.filter(r => r.priority === 'URGENT' && r.status !== 'RESOLVED').length,
      totalMaintenanceCost,
      totalPartsCost,
      totalLaborCost,
      totalQualityTests: qualityInspections.length,
      unsafeTests: qualityInspections.filter(q => q.assessment === 'UNSAFE').length,
      sparePartItems: spareParts.length,
      lowStockItems: sparePartSummary.filter(s => s.lowStock).length,
    },
  };
}

function generatePDF(data, title) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    // Resolve once PDFKit signals it has finished writing all pages.
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const colWidth = pageWidth / 4;

    function addTitle(text, size = 18) {
      doc.fontSize(size).font('Helvetica-Bold').text(text, { align: 'center' });
      doc.moveDown(0.5);
    }

    function addSubtitle(text, size = 12) {
      doc.fontSize(size).font('Helvetica').fillColor('#555').text(text, { align: 'center' });
      doc.moveDown(0.8);
    }

    function addSectionHeader(text) {
      doc.moveDown(0.5);
      doc.fontSize(13).font('Helvetica-Bold').fillColor('#2c3e50').text(text);
      doc.moveTo(doc.x, doc.y + 2).lineTo(doc.x + pageWidth, doc.y + 2).strokeColor('#2c3e50').stroke();
      doc.moveDown(0.5);
    }

    function addKeyValue(label, value, indent = 0) {
      doc.fontSize(10).font('Helvetica-Bold').fillColor('#333').text(label, { continued: true, indent });
      doc.font('Helvetica').fillColor('#000').text(` ${value}`);
    }

    function addTable(headers, rows, colWidths) {
      const startX = doc.x;
      const rowHeight = 20;
      const headerHeight = 22;

      doc.fontSize(9).font('Helvetica-Bold').fillColor('#fff');
      doc.rect(startX, doc.y, pageWidth, headerHeight).fill('#2c3e50');
      let x = startX + 5;
      headers.forEach((h, i) => {
        doc.text(h, x + 2, doc.y + 6, { width: colWidths[i] - 4 });
        x += colWidths[i];
      });
      doc.y += headerHeight;

      let rowIndex = 0;
      for (const row of rows) {
        if (doc.y > doc.page.height - doc.page.margins.bottom - rowHeight) {
          doc.addPage();
        }
        const bgColor = rowIndex % 2 === 0 ? '#f8f9fa' : '#fff';
        doc.rect(startX, doc.y, pageWidth, rowHeight).fill(bgColor);
        doc.fontSize(9).font('Helvetica').fillColor('#000');
        x = startX + 5;
        row.forEach((cell, i) => {
          doc.text(String(cell), x + 2, doc.y + 5, { width: colWidths[i] - 4 });
          x += colWidths[i];
        });
        doc.y += rowHeight;
        rowIndex++;
      }
      doc.moveDown(0.5);
    }

    addTitle('Wollo Water Management System');
    addTitle(title, 16);
    addSubtitle(`${data.period.from.toLocaleDateString()} – ${data.period.to.toLocaleDateString()} | ${data.community}`);
    addSubtitle(`Generated: ${new Date().toLocaleString()}`);

    addSectionHeader('Executive Summary');
    const s = data.summary;
    addKeyValue('Total Water Points:', s.totalWaterPoints);
    addKeyValue('Operational:', s.operationalPoints);
    addKeyValue('Low Water Alert:', s.lowWaterPoints);
    addKeyValue('Distribution Schedules:', `${s.completedSchedules}/${s.totalDistributionSchedules} completed`);
    addKeyValue('Household Coverage:', `${formatInteger(s.servedHouseholds)} / ${formatInteger(s.plannedHouseholds)} (${s.coveragePercent ?? 'N/A'}%)`);
    addKeyValue('Total Litres Distributed:', formatNumber(s.totalLitres));
    addKeyValue('Maintenance Requests:', `${s.resolvedMaintenance}/${s.totalMaintenanceRequests} resolved`);
    addKeyValue('Urgent Pending:', s.urgentMaintenance);
    addKeyValue('Maintenance Cost:', `${formatNumber(s.totalMaintenanceCost)} (Parts: ${formatNumber(s.totalPartsCost)}, Labor: ${formatNumber(s.totalLaborCost)})`);
    addKeyValue('Water Quality Tests:', `${s.totalQualityTests} (${s.unsafeTests} unsafe)`);
    addKeyValue('Spare Part Items:', `${s.lowStockItems}/${s.sparePartItems} low stock`);
    addKeyValue('Community Reports:', `${s.openReports}/${s.totalReports} open`);

    addSectionHeader('Water Availability by Point');
    const waterHeaders = ['Water Point', 'Status', 'Current Level', 'Avg Level', 'Threshold', 'Measurements', 'Quality Tests', 'Unsafe'];
    const waterColWidths = [pageWidth * 0.22, pageWidth * 0.1, pageWidth * 0.1, pageWidth * 0.1, pageWidth * 0.1, pageWidth * 0.12, pageWidth * 0.13, pageWidth * 0.13];
    const waterRows = data.waterPoints.map(w => [
      w.name,
      w.status,
      w.currentLevel !== null ? `${w.currentLevel}%` : 'N/A',
      w.avgLevel !== null ? `${w.avgLevel}%` : 'N/A',
      `${w.threshold}%`,
      w.measurementCount,
      w.qualityTests,
      w.unsafeTests,
    ]);
    addTable(waterHeaders, waterRows, waterColWidths);

    addSectionHeader('Monthly Distribution');
    const distHeaders = ['Month', 'Schedules', 'Completed', 'Planned HH', 'Served HH', 'Coverage %', 'Litres'];
    const distColWidths = [pageWidth * 0.18, pageWidth * 0.12, pageWidth * 0.12, pageWidth * 0.14, pageWidth * 0.14, pageWidth * 0.14, pageWidth * 0.16];
    const distRows = data.distributionByMonth.map(d => [
      d.month,
      d.schedules,
      d.completed,
      formatInteger(d.planned),
      formatInteger(d.served),
      d.planned ? `${Math.round((d.served / d.planned) * 100)}%` : 'N/A',
      formatNumber(d.litres),
    ]);
    addTable(distHeaders, distRows, distColWidths);

    addSectionHeader('Monthly Maintenance');
    const maintHeaders = ['Month', 'Total', 'Resolved', 'Urgent', 'Cost'];
    const maintColWidths = [pageWidth * 0.2, pageWidth * 0.15, pageWidth * 0.15, pageWidth * 0.15, pageWidth * 0.2];
    const maintRows = data.maintenanceByMonth.map(m => [
      m.month,
      m.total,
      m.resolved,
      m.urgent,
      formatNumber(m.cost),
    ]);
    addTable(maintHeaders, maintRows, maintColWidths);

    addSectionHeader('Monthly Water Quality');
    const qualHeaders = ['Month', 'Total', 'Safe', 'Unsafe', 'Inconclusive'];
    const qualColWidths = [pageWidth * 0.2, pageWidth * 0.15, pageWidth * 0.15, pageWidth * 0.15, pageWidth * 0.2];
    const qualRows = data.qualityByMonth.map(q => [
      q.month,
      q.total,
      q.safe,
      q.unsafe,
      q.inconclusive,
    ]);
    addTable(qualHeaders, qualRows, qualColWidths);

    addSectionHeader('Spare Part Inventory');
    const spareHeaders = ['Part', 'Stock', 'Reorder', 'Unit Cost', 'Used', 'Cost', 'Status'];
    const spareColWidths = [pageWidth * 0.25, pageWidth * 0.1, pageWidth * 0.1, pageWidth * 0.13, pageWidth * 0.1, pageWidth * 0.15, pageWidth * 0.17];
    const spareRows = data.spareParts.map(s => [
      s.name,
      formatInteger(s.currentStock),
      formatInteger(s.reorderLevel),
      formatNumber(s.unitCost),
      formatInteger(s.usedInPeriod),
      formatNumber(s.costInPeriod),
      s.lowStock ? 'LOW STOCK' : 'OK',
    ]);
    addTable(spareHeaders, spareRows, spareColWidths);

    doc.end();
    // Promise is resolved by the 'end' listener registered at the top of this function.
  });
}

router.get('/monthly', authenticate, communityScope, allow('ADMIN', 'COMMITTEE'), [query('month').optional().isISO8601(), query('communityId').optional().isInt({ min: 1 })], allowOnly('query', ['month', 'communityId']), validate, async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'ADMIN';
    const communityId = isAdmin ? (req.query.communityId ? Number(req.query.communityId) : null) : req.communityId;
    if (isAdmin && !communityId) return res.status(400).json({ error: 'Admin must specify communityId query parameter.' });
    if (isAdmin && communityId) {
      const community = await Community.findByPk(communityId, { attributes: ['id', 'active'] });
      if (!community || !community.active) return res.status(400).json({ error: 'Community not found or inactive.' });
    }

    const month = req.query.month ? new Date(req.query.month) : new Date();
    const from = new Date(month.getFullYear(), month.getMonth(), 1);
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59, 999);

    const data = await fetchReportData(communityId, from, to, isAdmin);
    const pdfBuffer = await generatePDF(data, `Monthly Report — ${month.toLocaleString('default', { month: 'long', year: 'numeric' })}`);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="monthly-report-${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
});

router.get('/annual', authenticate, communityScope, allow('ADMIN', 'COMMITTEE'), [query('year').optional().isInt({ min: 2020, max: 2030 }), query('communityId').optional().isInt({ min: 1 })], allowOnly('query', ['year', 'communityId']), validate, async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'ADMIN';
    const communityId = isAdmin ? (req.query.communityId ? Number(req.query.communityId) : null) : req.communityId;
    if (isAdmin && !communityId) return res.status(400).json({ error: 'Admin must specify communityId query parameter.' });
    if (isAdmin && communityId) {
      const community = await Community.findByPk(communityId, { attributes: ['id', 'active'] });
      if (!community || !community.active) return res.status(400).json({ error: 'Community not found or inactive.' });
    }

    const year = req.query.year ? Number(req.query.year) : new Date().getFullYear();
    const from = new Date(year, 0, 1);
    const to = new Date(year, 11, 31, 23, 59, 59, 999);

    const data = await fetchReportData(communityId, from, to, isAdmin);
    const pdfBuffer = await generatePDF(data, `Annual Report — ${year}`);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="annual-report-${year}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
});

module.exports = router;