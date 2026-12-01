const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, Sensor, WaterPoint, WaterLevelMeasurement, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');

function scoped(req, point, res) {
  if (!point) { res.status(404).json({ error: 'Water point not found.' }); return false; }
  if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); res.status(403).json({ error: 'You can only access your community water points.' }); return false; }
  return true;
}

router.get('/', authenticate, communityScope, [query('waterPointId').optional().isInt({ min: 1 }), query('status').optional().isIn(['ACTIVE', 'MAINTENANCE', 'INACTIVE']), query('limit').optional().isInt({ min: 1, max: 200 }), query('offset').optional().isInt({ min: 0, max: 100000 })], allowOnly('query', ['waterPointId', 'status', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { waterPointId: { [Op.in]: (await WaterPoint.findAll({ where: { communityId: req.communityId }, attributes: ['id'] })).map(p => p.id) } };
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    if (req.query.status) where.status = req.query.status;
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: sensors, count } = await Sensor.findAndCountAll({ where, include: [{ model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] }], order: [['createdAt', 'DESC']], limit, offset });
    res.json({ sensors, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

router.post('/', authenticate, allow('ADMIN', 'COMMITTEE'), [body('name').trim().isLength({ min: 2, max: 120 }), body('waterPointId').isInt({ min: 1 }), body('sensorType').optional().isIn(['WATER_LEVEL', 'FLOW', 'QUALITY']), body('serialNumber').optional({ nullable: true }).isString().isLength({ max: 120 }), body('firmware').optional({ nullable: true }).isString().isLength({ max: 60 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['name', 'waterPointId', 'sensorType', 'serialNumber', 'firmware', 'notes']), validate, async (req, res, next) => {
  try {
    const point = await WaterPoint.findByPk(req.body.waterPointId);
    if (!scoped(req, point, res)) return;
    const sensor = await Sensor.create({ name: req.body.name, waterPointId: point.id, sensorType: req.body.sensorType || 'WATER_LEVEL', serialNumber: req.body.serialNumber || null, firmware: req.body.firmware || null, notes: req.body.notes || null, status: 'ACTIVE', lastCalibrationAt: new Date() });
    await audit(req, 'CREATE', 'Sensor', sensor.id, { waterPointId: point.id });
    res.status(201).json({ sensor });
  } catch (err) { next(err); }
});

router.patch('/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('name').optional().trim().isLength({ min: 2, max: 120 }), body('status').optional().isIn(['ACTIVE', 'MAINTENANCE', 'INACTIVE']), body('serialNumber').optional({ nullable: true }).isString().isLength({ max: 120 }), body('firmware').optional({ nullable: true }).isString().isLength({ max: 60 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['name', 'status', 'serialNumber', 'firmware', 'notes']), validate, async (req, res, next) => {
  try {
    const sensor = await Sensor.findByPk(req.params.id);
    if (!sensor) return res.status(404).json({ error: 'Sensor not found.' });
    const point = await WaterPoint.findByPk(sensor.waterPointId);
    if (!scoped(req, point, res)) return;
    await sensor.update(Object.fromEntries(Object.entries(req.body)));
    await audit(req, 'UPDATE', 'Sensor', sensor.id, { fields: Object.keys(req.body) });
    res.json({ sensor });
  } catch (err) { next(err); }
});

router.post('/:id/calibrate', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['notes']), validate, async (req, res, next) => {
  try {
    const sensor = await Sensor.findByPk(req.params.id);
    if (!sensor) return res.status(404).json({ error: 'Sensor not found.' });
    const point = await WaterPoint.findByPk(sensor.waterPointId);
    if (!scoped(req, point, res)) return;
    const next = new Date(Date.now() + 90 * 86400000);
    await sensor.update({ lastCalibrationAt: new Date(), nextCalibrationAt: next, status: 'ACTIVE' });
    await audit(req, 'SENSOR_CALIBRATED', 'Sensor', sensor.id, { nextCalibrationAt: next, notes: req.body.notes || null });
    res.json({ sensor });
  } catch (err) { next(err); }
});

// Record a sensor reading. Clearly marked source=SENSOR; never presented as manual.
router.post('/:id/readings', authenticate, [param('id').isInt({ min: 1 }), body('waterLevelPercent').isInt({ min: 0, max: 100 }), body('measuredAt').optional().isISO8601()], allowOnly('body', ['waterLevelPercent', 'measuredAt']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const sensor = await Sensor.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!sensor) { await transaction.rollback(); return res.status(404).json({ error: 'Sensor not found.' }); }
    const point = await WaterPoint.findByPk(sensor.waterPointId, { transaction });
    if (!scoped(req, point, res)) { await transaction.rollback(); return; }
    if (sensor.status !== 'ACTIVE') { await transaction.rollback(); return res.status(409).json({ error: 'Sensor is not active. Calibrate or activate it first.' }); }
    const measuredAt = req.body.measuredAt ? new Date(req.body.measuredAt) : new Date();
    const recent = await WaterLevelMeasurement.findOne({ where: { sensorId: sensor.id }, order: [['measuredAt', 'DESC']], transaction });
    let suspicious = false, duplicateOfId = null;
    if (recent) {
      const delta = Math.abs(Number(recent.waterLevelPercent) - Number(req.body.waterLevelPercent));
      if (delta >= 40) suspicious = true;
      if (Number(recent.waterLevelPercent) === Number(req.body.waterLevelPercent) && new Date(measuredAt) - new Date(recent.measuredAt) < 60000) { duplicateOfId = recent.id; suspicious = true; }
    }
    const reading = await WaterLevelMeasurement.create({ waterPointId: point.id, waterLevelPercent: Number(req.body.waterLevelPercent), measuredAt, source: 'SENSOR', sensorId: sensor.id, suspicious, duplicateOfId, recordedById: req.user.id }, { transaction });
    if (!point.lastInspectedAt || measuredAt >= new Date(point.lastInspectedAt)) await point.update({ waterLevelPercent: reading.waterLevelPercent, lastInspectedAt: measuredAt }, { transaction });
    await audit(req, 'RECORD_SENSOR_READING', 'WaterLevelMeasurement', reading.id, { sensorId: sensor.id, source: 'SENSOR', suspicious, duplicateOfId }, { transaction });
    await transaction.commit();
    if (suspicious) notifyCommunity(point.communityId, 'Sensor reading needs review', `${point.name} reported a suspicious sensor reading (${reading.waterLevelPercent}%). A supervisor should verify it.`, `/water-points/${point.id}`, req.user.id).catch(() => {});
    res.status(201).json({ reading, suspicious, duplicate: Boolean(duplicateOfId), source: 'SENSOR' });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

// Supervisor verification of a measurement (manual or sensor).
router.post('/verify-reading', authenticate, allow('ADMIN', 'COMMITTEE'), [body('measurementId').isInt({ min: 1 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['measurementId', 'notes']), validate, async (req, res, next) => {
  try {
    const reading = await WaterLevelMeasurement.findByPk(req.body.measurementId);
    if (!reading) return res.status(404).json({ error: 'Measurement not found.' });
    const point = await WaterPoint.findByPk(reading.waterPointId);
    if (!scoped(req, point, res)) return;
    if (Number(reading.recordedById) === Number(req.user.id)) return res.status(400).json({ error: 'A different supervisor must verify this reading.' });
    await reading.update({ verifiedById: req.user.id, verifiedAt: new Date(), suspicious: false });
    await audit(req, 'MEASUREMENT_VERIFIED', 'WaterLevelMeasurement', reading.id, { source: reading.source });
    res.json({ reading });
  } catch (err) { next(err); }
});

// Seasonal trend comparison.
router.get('/trends', authenticate, communityScope, [query('waterPointId').optional().isInt({ min: 1 }), query('year').optional().isInt({ min: 2000, max: 2100 })], allowOnly('query', ['waterPointId', 'year']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { waterPointId: { [Op.in]: (await WaterPoint.findAll({ where: { communityId: req.communityId }, attributes: ['id'] })).map(p => p.id) } };
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    const year = Number(req.query.year || new Date().getFullYear());
    const start = new Date(year, 0, 1), end = new Date(year + 1, 0, 1);
    where.measuredAt = { [Op.gte]: start, [Op.lt]: end };
    const readings = await WaterLevelMeasurement.findAll({ where, attributes: ['waterPointId', 'waterLevelPercent', 'measuredAt', 'source'], order: [['measuredAt', 'ASC']] });
    const seasons = { WINTER: [], SPRING: [], SUMMER: [], AUTUMN: [] };
    const seasonOf = m => { const n = new Date(m).getMonth(); return n < 2 || n === 11 ? 'WINTER' : n < 5 ? 'SPRING' : n < 8 ? 'SUMMER' : 'AUTUMN'; };
    for (const r of readings) seasons[seasonOf(r.measuredAt)].push(Number(r.waterLevelPercent));
    const summary = Object.fromEntries(Object.entries(seasons).map(([k, v]) => [k, v.length ? { count: v.length, avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length) } : { count: 0, avg: null }]));
    res.json({ year, seasons: summary, totalReadings: readings.length });
  } catch (err) { next(err); }
});

// Repeated sudden-drop alerts.
router.get('/drop-alerts', authenticate, communityScope, [query('waterPointId').optional().isInt({ min: 1 })], allowOnly('query', ['waterPointId']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { waterPointId: { [Op.in]: (await WaterPoint.findAll({ where: { communityId: req.communityId }, attributes: ['id'] })).map(p => p.id) } };
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    const readings = await WaterLevelMeasurement.findAll({ where, order: [['waterPointId', 'ASC'], ['measuredAt', 'DESC']], limit: 500 });
    const byPoint = {};
    for (const r of readings) { (byPoint[r.waterPointId] = byPoint[r.waterPointId] || []).push(r); }
    const alerts = [];
    for (const [pointId, list] of Object.entries(byPoint)) {
      let drops = 0;
      for (let i = 1; i < list.length; i++) { if (Number(list[i - 1].waterLevelPercent) - Number(list[i].waterLevelPercent) >= 30) drops++; }
      if (drops >= 2) alerts.push({ waterPointId: Number(pointId), suddenDrops: drops });
    }
    res.json({ alerts });
  } catch (err) { next(err); }
});

async function notifyCommunity(communityId, title, message, link, userId) {
  const members = await User.findAll({ where: { communityId, active: true, approvalStatus: 'APPROVED', id: { [Op.ne]: userId } }, attributes: ['id'] });
  for (const m of members) await notifyUser(m.id, title, message, link);
}

module.exports = router;