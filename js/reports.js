// reports feature UI and workflows.
function reportsPage() {
  const ts = getTableState();
  const sorted = sortItems(data.reports, ts.sortColumn, ts.sortDirection);
  const paginated = paginateItems(sorted, ts.page, ts.pageSize);
  return `${pageHead('COMMUNITY FEEDBACK', 'Community reports', 'Water supply and infrastructure issues reported by residents.', `<button class="button secondary" id="reportStats">${esc(t('Report statistics'))}</button><button class="button secondary" id="exportReports">${esc(t('Export CSV'))}</button><button class="button primary" id="reportProblem"><span class="plus">＋</span> ${esc(t('Submit a report'))}</button>`)}<section class="panel page-panel"><div class="toolbar"><label class="search-box">⌕ <input id="tableSearch" placeholder="${esc(t('Search reports…'))}" /></label><select class="filter-select" id="statusFilter"><option value="">${esc(t('All statuses'))}</option><option>${esc(t('Open'))}</option><option>${esc(t('Under review'))}</option><option>${esc(t('Assigned'))}</option><option>${esc(t('Resolved'))}</option></select><span class="subheading">${data.reports.length} ${esc(t('reports'))}</span></div><div class="table-wrap"><table class="data-table"><thead><tr>${sortableHeader('title', t('REPORT'), ts.sortColumn, ts.sortDirection)}${sortableHeader('type', t('TYPE / PRIORITY'), ts.sortColumn, ts.sortDirection)}${sortableHeader('community', t('LOCATION / REPORTER'), ts.sortColumn, ts.sortDirection)}${sortableHeader('createdAt', t('RECEIVED'), ts.sortColumn, ts.sortDirection)}${sortableHeader('responseTimeMinutes', t('RESPONSE'), ts.sortColumn, ts.sortDirection)}${sortableHeader('status', t('STATUS'), ts.sortColumn, ts.sortDirection)}<th>${esc(t('ACTIONS'))}</th></tr></thead><tbody>${paginated.map(r => `<tr data-status="${esc(r.status)}" data-search="${esc(`${r.title} ${r.community} ${r.type}`.toLowerCase())}"><td><b>${esc(r.title)}</b><small class="table-description">${esc(r.description)}</small></td><td><span class="report-type">${esc(r.type)}</span><small>${esc(r.priority)}</small></td><td>${esc(r.community)}<small>${esc(r.assignedTo)}</small></td><td>${esc(timeLabel(r.createdAt))}</td><td>${r.responseTimeMinutes == null ? '—' : `${r.responseTimeMinutes} min`}</td><td><span class="pill ${r.rawStatus === 'OPEN' ? 'urgent' : 'scheduled'}">${esc(r.status)}</span></td><td>${userCanManage() ? reportActions(r) : ''}<button class="text-link" data-action="report-history" data-id="${r.id}">${esc(t('History'))}</button></td></tr>`).join('') || `<tr><td colspan="7">${emptyState(t('No reports yet'), t('Reports submitted by community members will appear here.'))}</td></tr>`}</tbody></table></div>${data.reports.length > ts.pageSize ? renderTablePagination(data.reports.length, ts.page, ts.pageSize, p => { setTableState({ page: p }); render(); }) : ''}</section>`; }

function reportActions(report) {
  let action = '';
  if (report.rawStatus === 'OPEN') action = `<button class="text-link" data-action="review-report" data-id="${report.id}">${esc(t('Review'))}</button>`;
  if (report.rawStatus === 'UNDER_REVIEW') action = `<button class="text-link" data-action="assign-report" data-id="${report.id}">${esc(t('Assign'))}</button>`;
  if (report.rawStatus === 'ASSIGNED') action = `<button class="text-link" data-action="resolve-report" data-id="${report.id}">${esc(t('Resolve'))}</button>`;
  if (report.rawStatus === 'RESOLVED') action = `<button class="text-link" data-action="reopen-report" data-id="${report.id}">${esc(t('Reopen'))}</button>`;
  return `${action}<button class="text-link" data-action="report-priority" data-id="${report.id}">${esc(t('Priority'))}</button>`;
}

function changeReportPriority(report) {
  openModal(t('Change report priority'), field(t('Priority'), 'priority', null, [t('Low'), t('Normal'), t('High'), t('Urgent')], false, report.priority), async o => {
    await apiRequest(`/reports/${report.id}`, { method: 'PATCH', body: { priority: o.priority.toUpperCase() } });
  }, 'REPORT PRIORITY');
}

function addReport() {
  const communityField = currentUser.role === 'ADMIN' ? field(t('Community'), 'communityId', null, data.communities.map(c => ({ value: String(c.id), label: c.name })), true) : '';
  const pointField = currentUser.role === 'ADMIN' ? '' : field(t('Water point (optional)'), 'waterPointId', null, [{ value: '', label: t('Not linked to a point') }, ...data.points.map(p => ({ value: String(p.id), label: p.name }))], false, '', false);
  openModal(t('Report a water issue'), communityField + field(t('What is the issue?'), 'title', 'text', null, true) + field(t('Report type'), 'type', null, [t('Water shortage'), t('Supply issue'), t('Leak'), t('Water point damage'), t('Water quality concern'), t('Other')]) + field(t('Priority'), 'priority', null, [t('Low'), t('Normal'), t('High'), t('Urgent')], false, t('Normal')) + field(t('Description'), 'description', 'textarea', null, true) + pointField, async o => {
    const body = { title: o.title, description: o.description, type: typeReportEnum(o.type), priority: o.priority.toUpperCase(), waterPointId: o.waterPointId || null };
    if (currentUser.role === 'ADMIN') body.communityId = Number(o.communityId);
    await apiRequest('/reports', { method: 'POST', body });
  }, 'COMMUNITY REPORT');
}

function reviewReport(report) {
  openModal(t('Review community report'), field(t('Review notes (optional)'), 'reviewNotes', 'textarea', null, true, report.reviewNotes || '', false), async o => {
    await apiRequest(`/reports/${report.id}`, { method: 'PATCH', body: { status: 'UNDER_REVIEW', reviewNotes: o.reviewNotes || null } });
  }, 'REPORT REVIEW');
}

function assignReport(report) {
  const options = data.technicians.filter(u => Number(u.communityId) === Number(report.communityId)).map(u => ({ value: String(u.id), label: `${u.fullName} · ${pretty(u.role)}` }));
  if (!options.length) return toast(t('No active committee member or technician is available in this community.'));
  openModal(t('Assign report'), field(t('Assign to'), 'assignedToId', null, options), async o => {
    await apiRequest(`/reports/${report.id}`, { method: 'PATCH', body: { assignedToId: Number(o.assignedToId) } });
  }, 'REPORT ASSIGNMENT');
}

function resolveReport(report) {
  openModal(t('Resolve community report'), field(t('Resolution notes'), 'resolutionNotes', 'textarea', null, true, '', false) + field(t('Resolution evidence (optional)'), 'resolutionEvidence', 'textarea', null, true, '', false), async o => {
    if (!o.resolutionNotes.trim() && !o.resolutionEvidence.trim()) throw new Error(t('Add resolution notes or evidence before resolving this report.'));
    await apiRequest(`/reports/${report.id}`, { method: 'PATCH', body: { status: 'RESOLVED', resolutionNotes: o.resolutionNotes, resolutionEvidence: o.resolutionEvidence } });
  }, 'RESOLUTION');
}

function reopenReport(report) {
  openModal(t('Reopen report'), field(t('Why is this report being reopened?'), 'reopenReason', 'textarea', null, true), async o => {
    await apiRequest(`/reports/${report.id}`, { method: 'PATCH', body: { status: 'OPEN', reopenReason: o.reopenReason } });
  }, 'REOPEN REPORT');
}

async function showReportHistory(report) {
  try {
    const result = await apiRequest(`/reports/${report.id}/history`);
    const rows = result.history.map(h => `<tr><td>${esc(timeLabel(h.createdAt))}</td><td>${esc(pretty(h.action))}</td><td>${esc(h.fromStatus ? `${pretty(h.fromStatus)} → ${pretty(h.toStatus)}` : pretty(h.toStatus || ''))}</td><td>${esc(h.actor?.fullName || '—')}</td><td>${esc(h.notes || '—')}</td></tr>`).join('');
    document.getElementById('modalEyebrow').textContent = t('REPORT HISTORY'); document.getElementById('modalTitle').textContent = report.title;
    document.getElementById('modalFields').innerHTML = `<p>${esc(t('First response'))}: ${result.responseTimeMinutes == null ? '—' : `${result.responseTimeMinutes} min`}</p>${rows ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>${esc(t('DATE'))}</th><th>${esc(t('ACTION'))}</th><th>${esc(t('STATUS'))}</th><th>${esc(t('ACTOR'))}</th><th>${esc(t('NOTES'))}</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState(t('No report history yet'), t('Workflow updates will appear here.'))}`;
    document.getElementById('submitModal').hidden = true; document.getElementById('modalForm').onsubmit = e => e.preventDefault(); document.getElementById('modalBackdrop').classList.add('open'); translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}
