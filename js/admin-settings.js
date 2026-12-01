// admin-settings.js — Administrator governance and settings page.
// Lazy-loads the activity summary and app settings; renders notification
// toggles, password policy, and community suspend/restore controls.
let adminSettingsCache = null;
let activitySummaryCache = null;

function adminStatCard(label, value, hint) {
  return `<div class="stat-card"><span class="stat-value">${esc(value)}</span><div class="stat-label">${esc(label)}</div>${hint ? `<small>${esc(hint)}</small>` : ''}</div>`;
}

function activitySummaryPanel() {
  const s = activitySummaryCache;
  if (!s) return `<section class="panel page-panel">${emptyState(t('Loading activity summary…'), '')}</section>`;
  return `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Administrator activity'))}</h2><p class="panel-subtitle">${esc(t(`Account and audit activity over the last ${s.windowDays} days.`))}</p></div></div><div class="stats-grid">${adminStatCard(t('Total accounts'), s.totalUsers)}${adminStatCard(t('Active'), s.activeUsers)}${adminStatCard(t('Pending approval'), s.pendingUsers)}${adminStatCard(t('Locked out'), s.lockedUsers)}${adminStatCard(t('Expired'), s.expiredUsers)}${adminStatCard(t('Recent logins'), s.recentLogins, t(`Last ${s.windowDays} days`))}${adminStatCard(t('Recent registrations'), s.recentRegistrations, t(`Last ${s.windowDays} days`))}${adminStatCard(t('Record changes'), s.recentChanges, t(`Last ${s.windowDays} days`))}</div></section>`;
}

function notificationSettingsPanel() {
  const ns = adminSettingsCache?.notificationSettings || { emailOnRegistration: true, emailOnApproval: true, emailOnMaintenance: true };
  const toggle = (id, label, checked) => `<label class="toggle-row"><span>${esc(label)}</span><input type="checkbox" id="${id}" ${checked ? 'checked' : ''} /></label>`;
  return `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Email notifications'))}</h2><p class="panel-subtitle">${esc(t('Choose which account events trigger an outbound email. In-app notifications are always recorded.'))}</p></div><button class="button primary" id="saveSettings">${esc(t('Save settings'))}</button></div><div class="settings-list">${toggle('emailOnRegistration', t('Email applicants a verification link on registration'), ns.emailOnRegistration)}${toggle('emailOnApproval', t('Email applicants when their registration is approved or rejected'), ns.emailOnApproval)}${toggle('emailOnMaintenance', t('Email users about maintenance and service updates'), ns.emailOnMaintenance)}</div></section>`;
}

function passwordPolicyPanel() {
  const p = adminSettingsCache?.passwordPolicy || {};
  const rows = [
    [t('Minimum length'), p.minLength],
    [t('Require uppercase'), p.requireUpper ? t('Yes') : t('No')],
    [t('Require lowercase'), p.requireLower ? t('Yes') : t('No')],
    [t('Require a number'), p.requireDigit ? t('Yes') : t('No')],
    [t('Require a symbol'), p.requireSymbol ? t('Yes') : t('No')],
  ];
  return `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Password policy'))}</h2><p class="panel-subtitle">${esc(t('Active password requirements enforced on registration and password changes.'))}</p></div></div><div class="table-wrap"><table class="data-table"><tbody>${rows.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function communityAccessPanel() {
  const communities = data.communities || [];
  const rows = communities.map(c => `<tr><td><b>${esc(c.name)}</b><small>${esc(c.region || '')}</small></td><td>${c.active === false ? `<span class="pill urgent">${esc(t('Suspended'))}</span>` : `<span class="status-tag">${esc(t('Active'))}</span>`}</td><td>${c.active === false ? `<button class="text-link" data-action="restore-community" data-id="${c.id}">${esc(t('Restore'))}</button>` : `<button class="text-link reject-link" data-action="suspend-community" data-id="${c.id}">${esc(t('Suspend'))}</button>`}</td></tr>`).join('') || `<tr><td colspan="3">${emptyState(t('No communities'), t('Create a community to manage member access.'))}</td></tr>`;
  return `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Community access'))}</h2><p class="panel-subtitle">${esc(t('Suspended communities block member sign-in until restored.'))}</p></div><span class="pill">${communities.length} ${esc(t('communities'))}</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>${esc(t('COMMUNITY'))}</th><th>${esc(t('STATUS'))}</th><th>${esc(t('ACTION'))}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function settingsPage() {
  const loading = !adminSettingsCache;
  const body = loading
    ? `<section class="panel page-panel">${emptyState(t('Loading settings…'), '')}</section>`
    : `${activitySummaryPanel()}${notificationSettingsPanel()}${passwordPolicyPanel()}${communityAccessPanel()}`;
  return `${pageHead('ADMINISTRATION', 'Settings & governance', 'Manage administrator activity, email notifications, password policy, and community access.', '')}${body}`;
}

async function loadAdminSettings() {
  try {
    const [settings, summary] = await Promise.all([
      apiRequest('/auth/admin/settings'),
      apiRequest('/auth/admin/activity-summary'),
    ]);
    adminSettingsCache = settings;
    activitySummaryCache = summary.summary;
    render();
  } catch (e) { adminSettingsCache = { notificationSettings: {}, passwordPolicy: {} }; activitySummaryCache = null; toast(e.message); render(); }
}

async function saveAdminSettings() {
  const notificationSettings = {
    emailOnRegistration: document.getElementById('emailOnRegistration')?.checked ?? true,
    emailOnApproval: document.getElementById('emailOnApproval')?.checked ?? true,
    emailOnMaintenance: document.getElementById('emailOnMaintenance')?.checked ?? true,
  };
  try {
    await apiRequest('/auth/admin/settings', { method: 'PUT', body: { notificationSettings } });
    adminSettingsCache = { ...adminSettingsCache, notificationSettings };
    toast(t('Settings updated.'));
  } catch (e) { toast(e.message); }
}

async function setCommunityAccess(id, suspend) {
  const action = suspend ? t('suspend') : t('restore');
  if (!confirm(t(`${action[0].toUpperCase()}${action.slice(1)} this community?`))) return;
  const reason = suspend ? (window.prompt(t('Reason for suspending this community (required):')) || '') : '';
  if (suspend && !reason.trim()) { toast(t('A reason is required to suspend a community.')); return; }
  try {
    await apiRequest(`/communities/${id}/${suspend ? 'suspend' : 'restore'}`, { method: 'POST', body: suspend ? { reason: reason.trim() } : {} });
    await refreshData(); render();
    toast(suspend ? t('Community suspended.') : t('Community restored.'));
  } catch (e) { toast(e.message); }
}