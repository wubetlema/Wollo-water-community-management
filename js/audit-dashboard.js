// audit-dashboard feature UI and workflows — Advanced audit dashboard
function auditDashboardPage() {
  return pageHead('ACCOUNTABILITY', 'Audit dashboard', 'Advanced audit statistics and administrator activity monitoring.', '') + '<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">' + esc(t('Audit statistics')) + '</h2><p class="panel-subtitle">' + esc(t('User actions, entity changes, and security events over time.')) + '</p></div></div>' + auditStatsPanel() + '</section>';
}

function auditStatsPanel() {
  if (!data.auditStats) return emptyState(t('No audit data'), t('Audit statistics will appear after the first check.'));
  var s = data.auditStats.stats || {};
  var actionList = Object.entries(s.byAction || {}).map(function(entry) { return pretty(entry[0]) + ': ' + entry[1]; }).join('<br/>') || '—';
  var entityList = Object.entries(s.byEntity || {}).map(function(entry) { return pretty(entry[0]) + ': ' + entry[1]; }).join('<br/>') || '—';
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('Metric')) + '</th><th>' + esc(t('Value')) + '</th></tr></thead><tbody><tr><td>' + esc(t('Total audit events')) + '</td><td>' + esc(s.total || 0) + '</td></tr><tr><td>' + esc(t('By action')) + '</td><td>' + actionList + '</td></tr><tr><td>' + esc(t('By entity')) + '</td><td>' + entityList + '</td></tr><tr><td>' + esc(t('Top users')) + '</td><td>' + auditTopUsers(s.topUsers || []) + '</td></tr></tbody></table></div>';
}

function auditTopUsers(users) {
  if (!users.length) return '—';
  return '<ul>' + users.map(function(u) { return '<li>' + esc(u.fullName || u.email || 'Unknown') + ' (' + esc(u.role || '—') + '): ' + esc(u.count) + '</li>'; }).join('') + '</ul>';
}
