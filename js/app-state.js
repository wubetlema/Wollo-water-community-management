// app-state.js — Application state and data management.
// Holds shared state, data mapping, and refresh logic.

const emptyData = () => ({ points: [], schedules: [], reports: [], maintenance: [], announcements: [], technicians: [], pendingUsers: [], users: [], communities: [], notifications: [], monitoringReport: null, summary: {}, analytics: null, feedback: [], households: [], backup: null, auditStats: null, technicianPerformance: null, waterQualityTrends: null });
let data = emptyData();
let currentUser = null;
let currentPage = 'dashboard';
let amharic = localStorage.getItem('wello-language') === 'am';
let toastTimer;
let authMode = 'login';
let registrationCredentials = null;
let registrationNotice = '';
let registrationStatus = '';
let registrationEmailVerified = false;
let registrationRejectionReason = '';
let resetTokenForDev = '';
// Development-only verification token returned by the backend when the email
// provider is not configured. Always empty in production (the backend never
// sends it outside development), so no production guard is needed here.
let devVerificationToken = '';
// Email delivery result for the most recent verification email ('sent',
// 'not_configured', 'disabled', or 'failed'). Displayed on the status page.
let registrationEmailDelivery = '';
let analyticsRange = null;
let tableState = { page: 1, pageSize: 10, sortColumn: null, sortDirection: 'asc' };

function setTableState(updates) { Object.assign(tableState, updates); }
function getTableState() { return { ...tableState }; }

function sortItems(items, column, direction) {
  if (!column) return items;
  return [...items].sort((a, b) => {
    const av = a[column] ?? ''; const bv = b[column] ?? '';
    const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
    return direction === 'asc' ? cmp : -cmp;
  });
}

function paginateItems(items, page, pageSize) {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

function paginationControls(totalItems, page, pageSize, onPageChange) {
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  const pages = [];
  for (let p = start; p <= end; p++) pages.push(p);
  const prev = page > 1 ? `<button class="button secondary text-link" data-page="${page - 1}" aria-label="Previous page">${t('Previous')}</button>` : '';
  const next = page < totalPages ? `<button class="button secondary text-link" data-page="${page + 1}" aria-label="Next page">${t('Next')}</button>` : '';
  const pageButtons = pages.map(p => `<button class="button secondary text-link ${p === page ? 'active' : ''}" data-page="${p}" aria-label="Page ${p}" aria-current="${p === page ? 'true' : 'false'}">${p}</button>`).join('');
  return `<div class="pagination" role="navigation" aria-label="Pagination">${prev}${pageButtons}${next}<span class="pagination-info">${t('Page')} ${page} ${t('of')} ${totalPages} (${totalItems} ${t('records')})</span></div>`;
}

function bindPagination(container, onPageChange) {
  container.querySelectorAll('[data-page]').forEach(btn => {
    btn.addEventListener('click', () => { onPageChange(Number(btn.dataset.page)); });
  });
}

const content = document.getElementById('content');
const amharicText = window.WolloTranslations;
document.documentElement.lang = amharic ? 'am' : 'en';
document.body.dir = 'ltr';
document.getElementById('languageToggle').textContent = amharic ? 'EN' : 'አማ';

function t(key) { return amharic ? (amharicText[key] || key) : key; }

function translateDom(root = document) {
  if (amharic) root.querySelectorAll?.('[data-en][data-am]').forEach(el => { el.textContent = el.dataset.am; });
  else root.querySelectorAll?.('[data-en][data-am]').forEach(el => { el.textContent = el.dataset.en; });
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const trimmed = node.nodeValue.trim();
    const english = amharic ? trimmed : Object.keys(amharicText).find(key => amharicText[key] === trimmed);
    if (trimmed && english && (amharic || amharicText[english])) node.nodeValue = node.nodeValue.replace(trimmed, amharic ? amharicText[english] : english);
  }
  root.querySelectorAll?.('[placeholder],[title],[aria-label]').forEach(el => ['placeholder', 'title', 'aria-label'].forEach(attr => { if (el.hasAttribute(attr)) { const value = el.getAttribute(attr), english = amharic ? value : Object.keys(amharicText).find(key => amharicText[key] === value); if (english && amharicText[english]) el.setAttribute(attr, amharic ? amharicText[english] : english); } }));
}

const pretty = value => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const displayLocale = () => amharic ? 'am-ET-u-ca-gregory' : 'en-US';
const timeLabel = value => value ? new Date(value).toLocaleString(displayLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const dateStamp = value => value ? new Date(value).toLocaleDateString(displayLocale(), { month: 'short', day: 'numeric' }).toUpperCase() : '—';
const scheduleTime = item => `${new Date(item.startsAt).toLocaleTimeString(displayLocale(), { hour: 'numeric', minute: '2-digit' })} – ${new Date(item.endsAt).toLocaleTimeString(displayLocale(), { hour: 'numeric', minute: '2-digit' })}`;
const enumType = value => ({ borehole: 'BOREHOLE', spring: 'SPRING', 'hand pump': 'HAND_PUMP', reservoir: 'RESERVOIR', 'public tap': 'PUBLIC_TAP', other: 'OTHER' }[String(value).toLowerCase()] || value);
const enumStatus = value => ({ Operational: 'OPERATIONAL', Maintenance: 'MAINTENANCE', Inactive: 'INACTIVE', 'Permanently Closed': 'PERMANENTLY_CLOSED' }[value] || value);
const pointStatusLabel = value => ({ OPERATIONAL: 'Operational', MAINTENANCE: 'Maintenance', INACTIVE: 'Inactive' }[value] || pretty(value));
const requestStatusLabel = value => ({ OPEN: 'Open', ASSIGNED: 'Assigned', IN_PROGRESS: 'In progress', RESOLVED: 'Resolved' }[value] || pretty(value));
const reportStatusLabel = value => ({ OPEN: 'Open', UNDER_REVIEW: 'Under review', RESOLVED: 'Resolved' }[value] || pretty(value));
const scheduleStatusLabel = value => ({ SCHEDULED: 'Scheduled', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', CANCELLED: 'Cancelled' }[value] || pretty(value));
const categoryEnum = value => ({ 'service update': 'SERVICE_UPDATE', 'community update': 'COMMUNITY_UPDATE', reminder: 'REMINDER' }[String(value).toLowerCase()] || value);
const typeReportEnum = value => ({ 'water shortage': 'SHORTAGE', 'supply issue': 'SUPPLY_ISSUE', leak: 'LEAK', 'water point damage': 'DAMAGE', 'water quality concern': 'WATER_QUALITY_CONCERN', other: 'OTHER' }[String(value).toLowerCase()] || value);

function mapData(raw) {
  data.points = (raw.waterPoints || []).map(p => ({ id: p.id, name: p.name, location: p.location, latitude: p.latitude, longitude: p.longitude, type: pretty(p.type), status: pointStatusLabel(p.status), rawStatus: p.status, waterSafetyStatus: p.waterSafetyStatus || 'UNKNOWN', waterSafetyReason: p.waterSafetyReason || null, level: p.waterLevelPercent == null ? '—' : `${p.waterLevelPercent}%`, legacyLevel: p.waterLevelPercent != null && !p.lastInspectedAt, threshold: p.lowWaterThresholdPercent ?? 20, householdCapacity: p.householdCapacity, manufacturer: p.manufacturer, modelName: p.modelName, serialNumber: p.serialNumber, installationDate: p.installationDate, warrantyExpiresAt: p.warrantyExpiresAt, maintenanceIntervalDays: p.maintenanceIntervalDays, nextMaintenanceAt: p.nextMaintenanceAt, lowWater: p.waterLevelPercent != null && p.waterLevelPercent <= (p.lowWaterThresholdPercent ?? 20), updatedAt: p.lastInspectedAt }));
  data.schedules = (raw.schedules || []).map(s => ({ id: s.id, date: dateStamp(s.startsAt), time: `${new Date(s.startsAt).toLocaleTimeString(displayLocale(), { hour: 'numeric', minute: '2-digit' })} – ${new Date(s.endsAt).toLocaleTimeString(displayLocale(), { hour: 'numeric', minute: '2-digit' })}`, point: s.waterPoint?.name || 'Water point', waterPointId: s.waterPointId, group: s.groupName, households: s.householdCount, status: scheduleStatusLabel(s.status), rawStatus: s.status, startsAt: s.startsAt, endsAt: s.endsAt }));
  data.reports = (raw.reports || []).map(r => ({ id: r.id, title: r.title, description: r.description, community: `${r.community?.name || 'Community'}${r.reporter?.fullName ? ` · ${r.reporter.fullName}` : ''}`, communityId: r.communityId, reporterId: r.reporterId, type: pretty(r.type), priority: pretty(r.priority), assignedTo: r.assignedTo?.fullName || 'Unassigned', assignedToId: r.assignedToId, reviewNotes: r.reviewNotes, resolutionNotes: r.resolutionNotes, resolutionEvidence: r.resolutionEvidence, responseTimeMinutes: r.responseTimeMinutes, createdAt: r.createdAt, status: reportStatusLabel(r.status), rawStatus: r.status }));
  data.maintenance = (raw.requests || []).map(m => ({ id: m.id, title: m.title, description: m.description, point: m.waterPoint?.name || 'Water point', waterPointId: m.waterPointId, pointStatus: m.waterPoint?.status, communityId: m.communityId, requestedById: m.requestedById, assignee: m.assignedTo?.fullName || 'Unassigned', assignedToId: m.assignedToId, priority: pretty(m.priority), createdAt: m.createdAt, resolvedAt: m.resolvedAt, status: requestStatusLabel(m.status), rawStatus: m.status }));
  data.announcements = (raw.announcements || []).map(a => ({ id: a.id, title: a.title, body: a.body, by: a.author?.fullName || a.community?.name || 'Water committee', publishedAt: a.publishedAt, tag: pretty(a.category) }));
  data.technicians = raw.technicians || [];
  data.summary = raw.summary || {};
  const synced = document.getElementById('syncLabel');
  if (synced) synced.textContent = `Last synced ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

async function refreshData() {
  try {
    const communityId = currentUser?.communityId;
    const techQuery = `?includeCommittee=true${currentUser?.role === 'ADMIN' && communityId ? `&communityId=${communityId}` : ''}`;
    const [summary, points, schedules, reports, maintenance, announcements, technicians, pending, communities, monitoring, notifications, users, feedbackResult, householdsResult] = await Promise.all([
      apiRequest('/dashboard'), apiRequest('/water-points'), apiRequest('/schedules'), apiRequest('/reports'),
      apiRequest('/maintenance'), apiRequest('/announcements'),
      ['ADMIN', 'COMMITTEE'].includes(currentUser?.role) ? apiRequest(`/auth/technicians${techQuery}`) : Promise.resolve({ technicians: [] }),
      ['ADMIN', 'COMMITTEE'].includes(currentUser?.role) ? apiRequest('/auth/users/pending') : Promise.resolve({ users: [] }),
      apiRequest('/communities'), apiRequest('/water-points/monitoring-report'), apiRequest('/notifications'),
      currentUser?.role === 'ADMIN' ? apiRequest('/auth/users') : Promise.resolve({ users: [] }),
      apiRequest('/feedback').catch(() => ({ feedback: [] })),
      apiRequest('/households').catch(() => ({ households: [] })),
    ]);
    mapData({ summary: summary.summary, waterPoints: points.waterPoints, schedules: schedules.schedules, reports: reports.reports, requests: maintenance.requests, announcements: announcements.announcements, technicians: technicians.technicians });
    data.monitoringReport = monitoring.report;
    data.notifications = notifications.notifications || [];
    const monitored = new Map((monitoring.report.points || []).map(p => [Number(p.id), p]));
    data.points.forEach(point => { const report = monitored.get(Number(point.id)); point.legacyLevel = Boolean(report?.legacyWaterLevelPercent != null); point.lowWater = Boolean(report?.lowWater); });
    data.pendingUsers = pending.users || [];
    data.users = users.users || [];
    data.communities = communities.communities || [];
    data.feedback = (feedbackResult.feedback || []).map(f => ({
      id: f.id, title: f.title, description: f.description, type: pretty(f.type), rating: f.rating,
      isAnonymous: f.isAnonymous, priority: pretty(f.priority), status: pretty(f.status),
      rawStatus: f.status, submittedByName: f.submittedBy?.fullName || f.submittedByName || (f.isAnonymous ? 'Anonymous' : '—'),
      createdAt: f.createdAt, waterPointId: f.waterPointId, communityId: f.communityId,
      responseNotes: f.responseNotes || null,
    }));
    data.households = (householdsResult.households || []).map(h => ({
      id: h.id, headOfHouseholdName: h.headOfHouseholdName, phone: h.phone,
      membersCount: h.membersCount, waterPoint: h.waterPoint, waterPointId: h.waterPointId,
      communityId: h.communityId, active: h.active, notes: h.notes, createdAt: h.createdAt,
    }));
    updateCounts();
    document.body.classList.remove('offline-mode');
    if (currentUser) persistOfflineSnapshot(currentUser, data).catch(() => { });
  } catch (error) { renderLoadError(error); throw error; }
}

// Load audit stats lazily (admin only) when the page is opened.
async function loadAuditStats() {
  try {
    data.auditStats = await apiRequest('/audit-logs/dashboard');
    render();
  } catch (e) { console.error('Failed to load audit stats:', e.message); }
}

// Load technician performance lazily (admin/committee) when the page is opened.
async function loadTechnicianPerformance() {
  try {
    data.technicianPerformance = await apiRequest('/maintenance/technician-performance');
    render();
  } catch (e) { console.error('Failed to load technician performance:', e.message); }
}

// Load water quality trends lazily when the page is opened.
async function loadWaterQualityTrends() {
  try {
    data.waterQualityTrends = await apiRequest('/water-quality?limit=200');
    // Transform into monthly trend buckets for the UI
    const byMonth = new Map();
    for (const ins of (data.waterQualityTrends.inspections || [])) {
      const month = new Date(ins.testDate).toISOString().slice(0, 7);
      if (!byMonth.has(month)) byMonth.set(month, { month, total: 0, safe: 0, unsafe: 0, inconclusive: 0, verified: 0, pending: 0, waterPoints: new Set() });
      const row = byMonth.get(month);
      row.total++;
      if (ins.assessment === 'SAFE') row.safe++;
      else if (ins.assessment === 'UNSAFE') row.unsafe++;
      else row.inconclusive++;
      if (ins.verificationStatus === 'VERIFIED') row.verified++;
      else if (ins.verificationStatus === 'PENDING') row.pending++;
      if (ins.waterPoint?.id) row.waterPoints.add(ins.waterPoint.id);
    }
    const trends = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).map(row => ({
      ...row,
      uniqueWaterPoints: row.waterPoints.size,
      safetyRate: row.total > 0 ? Math.round((row.safe / row.total) * 100) : null,
      waterPoints: undefined,
    }));
    const totalTests = trends.reduce((s, r) => s + r.total, 0);
    const unsafeCount = trends.reduce((s, r) => s + r.unsafe, 0);
    const pendingReview = trends.reduce((s, r) => s + r.pending, 0);
    data.waterQualityTrends = {
      trends,
      summary: {
        total: totalTests,
        unsafeCount,
        pendingReview,
        unsafeRate: totalTests > 0 ? Math.round((unsafeCount / totalTests) * 100) : null,
      },
    };
    render();
  } catch (e) { console.error('Failed to load water quality trends:', e.message); }
}

// Load backup status lazily when the page is opened.
async function loadBackupStatus() {
  try {
    data.backup = await apiRequest('/backup/status');
    render();
  } catch (e) { console.error('Failed to load backup status:', e.message); }
}

function updateCounts() {
  document.getElementById('pointNavCount').textContent = data.points.length;
  document.getElementById('reportNavCount').textContent = data.reports.filter(x => x.rawStatus !== 'RESOLVED').length;
  document.getElementById('maintNavCount').textContent = data.maintenance.filter(x => x.rawStatus !== 'RESOLVED').length;
}

function userCanManage() { return ['ADMIN', 'COMMITTEE'].includes(currentUser?.role); }
