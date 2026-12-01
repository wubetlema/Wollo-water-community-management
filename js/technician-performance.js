// technician-performance feature UI and workflows — Technician performance reports
function technicianPerformancePage() {
  return pageHead('MAINTENANCE MANAGEMENT', 'Technician performance', 'Technician workload and resolution performance reports.', '') + '<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">' + esc(t('Technician performance')) + '</h2><p class="panel-subtitle">' + esc(t('Assigned, resolved, in-progress, and open requests by technician.')) + '</p></div>' + technicianPerformancePanel() + '</section>';
}

function technicianPerformancePanel() {
  if (!data.technicianPerformance) return emptyState(t('No performance data'), t('Technician performance reports will appear after the first check.'));
  var d = data.technicianPerformance;
  var perf = d.performance || [];
  if (!perf.length) return emptyState(t('No technician data'), t('No technicians with assigned requests in the selected range.'));
  var rows = perf.map(function(t) {
    return '<tr><td>' + esc(t.name || 'Unknown') + '</td><td>' + esc(t.assigned) + '</td><td>' + esc(t.resolved) + '</td><td>' + esc(t.inProgress) + '</td><td>' + esc(t.open) + '</td><td>' + esc(t.avgResolutionMinutes != null ? t.avgResolutionMinutes : '—') + '</td><td>' + esc(Number(t.totalCost || 0).toLocaleString(displayLocale())) + '</td><td>' + esc(t.records) + '</td></tr>';
  }).join('');
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('Technician')) + '</th><th>' + esc(t('Assigned')) + '</th><th>' + esc(t('Resolved')) + '</th><th>' + esc(t('In progress')) + '</th><th>' + esc(t('Open')) + '</th><th>' + esc(t('Avg resolution (min)')) + '</th><th>' + esc(t('Total cost')) + '</th><th>' + esc(t('Records')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}
