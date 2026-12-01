// water-quality-trends feature UI and workflows — Water quality trend analysis
function waterQualityTrendsPage() {
  return pageHead('WATER QUALITY', 'Water quality trends', 'Trend analysis of water quality tests over time.', '') + '<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">' + esc(t('Water quality trends')) + '</h2><p class="panel-subtitle">' + esc(t('Safe, unsafe, and inconclusive test results grouped by month.')) + '</p></div>' + waterQualityTrendsPanel() + '</section>';
}

function waterQualityTrendsPanel() {
  if (!data.waterQualityTrends) return emptyState(t('No trend data'), t('Water quality trends will appear after the first check.'));
  var d = data.waterQualityTrends;
  var summary = d.summary || {};
  var rows = d.trends.map(function(t) {
    return '<tr><td>' + esc(t.month) + '</td><td>' + esc(t.total) + '</td><td>' + esc(t.safe) + '</td><td>' + esc(t.unsafe) + '</td><td>' + esc(t.inconclusive) + '</td><td>' + esc(t.verified) + '</td><td>' + esc(t.pending) + '</td><td>' + esc(t.uniqueWaterPoints) + '</td><td>' + esc(t.safetyRate != null ? t.safetyRate + '%' : '—') + '</td></tr>';
  }).join('');
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('Month')) + '</th><th>' + esc(t('Total tests')) + '</th><th>' + esc(t('Safe')) + '</th><th>' + esc(t('Unsafe')) + '</th><th>' + esc(t('Inconclusive')) + '</th><th>' + esc(t('Verified')) + '</th><th>' + esc(t('Pending review')) + '</th><th>' + esc(t('Unique water points')) + '</th><th>' + esc(t('Safety rate')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div><div class="panel-head" style="margin-top:20px"><div><h2 class="panel-title">' + esc(t('Summary')) + '</h2></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('Metric')) + '</th><th>' + esc(t('Value')) + '</th></tr></thead><tbody><tr><td>' + esc(t('Total tests in range')) + '</td><td>' + esc(summary.total || 0) + '</td></tr><tr><td>' + esc(t('Unsafe tests')) + '</td><td>' + esc(summary.unsafeCount || 0) + '</td></tr><tr><td>' + esc(t('Pending review')) + '</td><td>' + esc(summary.pendingReview || 0) + '</td></tr><tr><td>' + esc(t('Unsafe rate')) + '</td><td>' + esc(summary.unsafeRate != null ? summary.unsafeRate + '%' : '—') + '</td></tr></tbody></table></div>';
}
