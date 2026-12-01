// feedback feature UI and workflows — Community feedback system
function feedbackPage() {
  const ts = getTableState();
  const sorted = sortItems(data.feedback || [], ts.sortColumn, ts.sortDirection);
  const paginated = paginateItems(sorted, ts.page, ts.pageSize);
  const actions = '<button class="button secondary" id="feedbackStats">' + esc(t('Feedback statistics')) + '</button><button class="button secondary" id="exportFeedback">' + esc(t('Export CSV')) + '</button><button class="button primary" id="addFeedback"><span class="plus">＋</span> ' + esc(t('Submit feedback')) + '</button>';
  return pageHead('COMMUNITY FEEDBACK', 'Community feedback', 'Satisfaction surveys, complaints, service ratings, and participation reports.', actions) + '<section class="panel page-panel"><div class="toolbar"><label class="search-box">⌕ <input id="tableSearch" placeholder="' + esc(t('Search feedback…')) + '" /></label><select class="filter-select" id="statusFilter"><option value="">' + esc(t('All statuses')) + '</option><option>' + esc(t('Open')) + '</option><option>' + esc(t('Under review')) + '</option><option>' + esc(t('Resolved')) + '</option><option>' + esc(t('Closed')) + '</option></select><select class="filter-select" id="typeFilter"><option value="">' + esc(t('All types')) + '</option><option>' + esc(t('Satisfaction survey')) + '</option><option>' + esc(t('Complaint')) + '</option><option>' + esc(t('Service rating')) + '</option><option>' + esc(t('Participation')) + '</option><option>' + esc(t('Other')) + '</option></select><span class="subheading">' + esc((data.feedback || []).length + ' ' + t('feedback items')) + '</span></div><div class="table-wrap"><table class="data-table"><thead><tr>' + sortableHeader('title', t('FEEDBACK'), ts.sortColumn, ts.sortDirection) + sortableHeader('type', t('TYPE'), ts.sortColumn, ts.sortDirection) + sortableHeader('rating', t('RATING'), ts.sortColumn, ts.sortDirection) + sortableHeader('priority', t('PRIORITY'), ts.sortColumn, ts.sortDirection) + sortableHeader('status', t('STATUS'), ts.sortColumn, ts.sortDirection) + sortableHeader('createdAt', t('SUBMITTED'), ts.sortColumn, ts.sortDirection) + '<th>' + esc(t('ACTIONS')) + '</th></tr></thead><tbody>' + paginated.map(function(f) {
    return '<tr data-status="' + esc(f.rawStatus) + '" data-type="' + esc(f.type) + '" data-search="' + esc((f.title + ' ' + f.type + ' ' + (f.submittedByName || (f.isAnonymous ? t('Anonymous') : ''))).toLowerCase()) + '"><td><b>' + esc(f.title) + '</b><small class="table-description">' + esc(f.description) + '</small></td><td><span class="report-type">' + esc(f.type) + '</span>' + (f.isAnonymous ? ' <span class="pill anonymous">' + esc(t('Anonymous')) + '</span>' : '') + '<br/><small>' + esc(f.submittedByName || t('Anonymous')) + '</small></td><td>' + (f.rating != null ? f.rating + ' / 5' : '—') + '</td><td><span class="pill ' + (f.priority === 'Urgent' || f.priority === 'High' ? 'urgent' : 'scheduled') + '">' + esc(f.priority) + '</span></td><td>' + esc(timeLabel(f.createdAt)) + '</td><td><span class="pill ' + (f.rawStatus === 'OPEN' ? 'urgent' : f.rawStatus === 'RESOLVED' ? 'scheduled' : '') + '">' + esc(f.status) + '</span></td><td>' + feedbackActions(f) + '</td></tr>';
  }).join('') + '</tbody></table></div>' + ((data.feedback || []).length > ts.pageSize ? renderTablePagination((data.feedback || []).length, ts.page, ts.pageSize, function(p) { setTableState({ page: p }); render(); }) : '') + '</section>';
}

function feedbackActions(f) {
  var action = '';
  if (f.rawStatus === 'OPEN') action = '<button class="text-link" data-action="review-feedback" data-id="' + f.id + '">' + esc(t('Review')) + '</button>';
  if (f.rawStatus === 'UNDER_REVIEW') action = '<button class="text-link" data-action="resolve-feedback" data-id="' + f.id + '">' + esc(t('Resolve')) + '</button>';
  if (f.rawStatus === 'RESOLVED') action = '<button class="text-link" data-action="reopen-feedback" data-id="' + f.id + '">' + esc(t('Reopen')) + '</button>';
  return action + '<button class="text-link" data-action="feedback-history" data-id="' + f.id + '">' + esc(t('History')) + '</button>';
}

function addFeedback() {
  openModal(t('Submit community feedback'), field(t('Title'), 'title', 'text', null, true) + field(t('Feedback type'), 'type', null, [t('Satisfaction survey'), t('Complaint'), t('Service rating'), t('Participation'), t('Other')]) + field(t('Rating (1-5)'), 'rating', 'number', null, false, '', false) + field(t('Priority'), 'priority', null, [t('Low'), t('Normal'), t('High'), t('Urgent')], false, t('Normal')) + field(t('Anonymous submission'), 'isAnonymous', null, [{ value: 'true', label: t('Yes, submit anonymously') }, { value: 'false', label: t('No, use my name') }], false, 'false', false) + field(t('Description'), 'description', 'textarea', null, true) + field(t('Water point (optional)'), 'waterPointId', null, [{ value: '', label: t('Not linked to a point') }].concat((data.points || []).map(function(p) { return { value: String(p.id), label: p.name }; })), false, '', false), async function(o) {
    var body = { title: o.title, description: o.description, type: o.type.toUpperCase().replace(/ /g, '_'), rating: o.rating ? Number(o.rating) : null, priority: o.priority.toUpperCase(), isAnonymous: o.isAnonymous === 'true', submittedByName: o.isAnonymous === 'true' ? 'Anonymous' : '', waterPointId: o.waterPointId || null };
    await apiRequest('/feedback', { method: 'POST', body: body });
  }, 'COMMUNITY FEEDBACK');
}

function reviewFeedback(f) {
  openModal(t('Review feedback'), field(t('Status'), 'status', null, [t('Open'), t('Under review'), t('Resolved'), t('Closed')], false, f.status) + field(t('Priority'), 'priority', null, [t('Low'), t('Normal'), t('High'), t('Urgent')], false, f.priority) + field(t('Response notes'), 'responseNotes', 'textarea', null, true, f.responseNotes || '', false), async function(o) {
    await apiRequest('/feedback/' + f.id, { method: 'PATCH', body: { status: o.status.toUpperCase().replace(/ /g, '_'), priority: o.priority.toUpperCase(), responseNotes: o.responseNotes || null } });
  }, 'FEEDBACK REVIEW');
}

function resolveFeedback(f) {
  openModal(t('Resolve feedback'), field(t('Resolution notes'), 'responseNotes', 'textarea', null, true, f.responseNotes || '', false), async function(o) {
    if (!o.responseNotes.trim()) throw new Error(t('Add resolution notes before resolving this feedback.'));
    await apiRequest('/feedback/' + f.id, { method: 'PATCH', body: { status: 'RESOLVED', responseNotes: o.responseNotes } });
  }, 'RESOLUTION');
}

function reopenFeedback(f) {
  openModal(t('Reopen feedback'), field(t('Why reopen?'), 'reopenReason', 'textarea', null, true), async function(o) {
    await apiRequest('/feedback/' + f.id, { method: 'PATCH', body: { status: 'OPEN', responseNotes: o.reopenReason } });
  }, 'REOPEN FEEDBACK');
}

async function showFeedbackHistory(f) {
  try {
    var result = await apiRequest('/feedback/' + f.id + '/history');
    var history = result.history || [];
    var rows = history.map(function(h) {
      return '<tr><td>' + esc(timeLabel(h.createdAt)) + '</td><td>' + esc(pretty(h.action)) + '</td><td>' + esc(h.fromStatus ? pretty(h.fromStatus) + ' → ' + pretty(h.toStatus) : pretty(h.toStatus || '')) + '</td><td>' + esc(h.actor ? h.actor.fullName : '—') + '</td><td>' + esc(h.notes || '—') + '</td></tr>';
    }).join('');
    document.getElementById('modalEyebrow').textContent = t('FEEDBACK HISTORY');
    document.getElementById('modalTitle').textContent = f.title;
    document.getElementById('modalFields').innerHTML = rows ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('DATE')) + '</th><th>' + esc(t('ACTION')) + '</th><th>' + esc(t('STATUS')) + '</th><th>' + esc(t('ACTOR')) + '</th><th>' + esc(t('NOTES')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : emptyState(t('No feedback history yet'), t('Workflow updates will appear here.'));
    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = function(e) { e.preventDefault(); };
    document.getElementById('modalBackdrop').classList.add('open');
    translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

async function showFeedbackStats() {
  try {
    var result = await apiRequest('/feedback/stats');
    var stats = result.stats || {};
    var ratings = stats.averageRating != null ? 'Average rating: ' + stats.averageRating + ' / 5' : 'No ratings yet';
    document.getElementById('modalEyebrow').textContent = t('FEEDBACK STATISTICS');
    document.getElementById('modalTitle').textContent = t('Feedback summary');
    var typeList = Object.entries(stats.byType || {}).map(function(entry) { return pretty(entry[0]) + ': ' + entry[1]; }).join(', ');
    var statusList = Object.entries(stats.byStatus || {}).map(function(entry) { return pretty(entry[0]) + ': ' + entry[1]; }).join(', ');
    document.getElementById('modalFields').innerHTML = '<p><b>' + esc(t('Total feedback')) + ':</b> ' + esc(stats.total) + '</p><p><b>' + esc(t('Open')) + ':</b> ' + esc(stats.openCount) + ' · <b>' + esc(t('Resolved')) + ':</b> ' + esc(stats.resolvedCount) + '</p><p><b>' + esc(t('Anonymous submissions')) + ':</b> ' + esc(stats.anonymousCount) + ' · <b>' + esc(t('Urgent complaints')) + ':</b> ' + esc(stats.urgentComplaints) + '</p><p><b>' + ratings + '</b></p><p><b>' + esc(t('By type')) + ':</b> ' + typeList + '</p><p><b>' + esc(t('By status')) + ':</b> ' + statusList + '</p>';
    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = function(e) { e.preventDefault(); };
    document.getElementById('modalBackdrop').classList.add('open');
    translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

async function exportFeedbackCsv() {
  try {
    var feedback = data.feedback || [];
    var rows = [[t('Title'), t('Type'), t('Rating'), t('Priority'), t('Status'), t('Submitted by'), t('Submitted at')]].concat(feedback.map(function(f) { return [f.title, f.type, f.rating != null ? f.rating : '—', f.priority, f.status, f.submittedByName || t('Anonymous'), timeLabel(f.createdAt)]; }));
    var csv = rows.map(function(r) { return r.map(function(x) { return '"' + String(x ?? '').replaceAll('"', '""') + '"'; }).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'wollo-water-feedback.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast(t('Feedback export is ready.'));
  } catch (error) { toast(error.message); }
}
