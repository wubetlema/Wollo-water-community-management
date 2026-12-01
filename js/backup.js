// backup feature UI and workflows — Backup monitoring dashboard
function backupPage() {
  var actions = userCanManage() ? '<button class="button secondary" id="refreshBackup">' + esc(t('Refresh backup status')) + '</button>' : '';
  return pageHead('DATA PROTECTION', 'Backup status', 'Automated database backups with gzip compression and retention policy.', actions) + '<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">' + esc(t('Backup monitoring')) + '</h2><p class="panel-subtitle">' + esc(t('Scheduled MySQL backups with gzip compression and retention policy.')) + '</p></div></div>' + backupStatusPanel() + backupHistoryPanel() + '</section>';
}

function backupStatusPanel() {
  if (!data.backup) return emptyState(t('No backup data'), t('Backup status will appear after the first check.'));
  var status = data.backup.status || 'no_backups';
  var statusLabel = status === 'healthy' ? t('Healthy') : status === 'warning' ? t('Warning') : status === 'critical' ? t('Critical') : t('No backups');
  var statusClass = status === 'healthy' ? 'scheduled' : status === 'warning' ? 'maintenance' : status === 'critical' ? 'urgent' : 'inactive';
  var latest = data.backup.latest;
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('Status')) + '</th><th>' + esc(t('Latest backup')) + '</th><th>' + esc(t('Size')) + '</th><th>' + esc(t('Age')) + '</th><th>' + esc(t('Total backups')) + '</th></tr></thead><tbody><tr><td><span class="pill ' + statusClass + '">' + esc(statusLabel) + '</span></td><td>' + (latest ? esc(timeLabel(latest.createdAt)) : esc(t('None'))) + '</td><td>' + (latest ? esc(latest.sizeMB + ' MB') : '—') + '</td><td>' + (latest ? (latest.ageDays != null ? latest.ageDays + ' ' + esc(t('days old')) : '—') : '—') + '</td><td>' + esc(data.backup.totalBackups || 0) + '</td></tr></tbody></table></div>';
}

function backupHistoryPanel() {
  var backups = data.backup ? data.backup.backups : [];
  if (!backups.length) return emptyState(t('No backup history'), t('Run a backup to see history here.'));
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + esc(t('Filename')) + '</th><th>' + esc(t('Size')) + '</th><th>' + esc(t('Created')) + '</th><th>' + esc(t('Age')) + '</th></tr></thead><tbody>' + backups.map(function(b) { return '<tr><td>' + esc(b.name) + '</td><td>' + esc(b.sizeMB + ' MB') + '</td><td>' + esc(timeLabel(b.createdAt)) + '</td><td>' + (b.ageDays != null ? b.ageDays + ' ' + esc(t('days old')) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
}

async function refreshBackupStatus() {
  try {
    data.backup = await apiRequest('/backup/status');
    render();
    toast(t('Backup status refreshed.'));
  } catch (error) { toast(error.message); }
}
