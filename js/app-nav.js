// app-nav.js — Page navigation, rendering, and event binding.
// Depends on app-state.js for shared state and formatting helpers.

function toast(message) {
  const el = document.getElementById('toast'); el.textContent = t(message); el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/**
 * confirmDestructive — accessible confirmation helper for irreversible actions.
 *
 * Returns true if the user confirmed. Uses window.confirm as the primitive so
 * it works in all browsers without a custom modal; the message string is
 * composed here so it is consistent and translatable.
 *
 * @param {string} actionLabel  What will happen (e.g. "Permanently close this water point")
 * @param {string} [extraNote]  Optional extra line (e.g. "This cannot be undone.")
 */
function confirmDestructive(actionLabel, extraNote = '') {
  const message = extraNote ? `${actionLabel}\n\n${extraNote}` : actionLabel;
  return window.confirm(t(message));
}

function emptyState(title, copy) { return `<div class="empty-state"><div>◌</div><b>${esc(title)}</b><p>${esc(copy)}</p></div>`; }

function pageHead(kicker, title, subtitle, actions = '') { return `<div class="page-heading"><div><p class="eyebrow">${esc(kicker)}</p><h1>${title}</h1><p class="subheading">${esc(subtitle)}</p></div><div class="heading-actions">${actions}</div></div>`; }

function statusTag(s) { const cl = s === 'Maintenance' || s === 'In progress' || s === 'Assigned' ? 'maintenance' : s === 'Inactive' || s === 'Open' ? 'inactive' : ''; return `<span class="status-tag ${cl}">${esc(s)}</span>`; }

function updateShell() {
  document.body.classList.remove('auth-required');
  const name = document.getElementById('userName'); if (name) name.textContent = currentUser.fullName;
  const role = document.getElementById('userRole'); if (role) role.textContent = pretty(currentUser.role);
  const community = document.getElementById('communityName'); if (community) community.textContent = currentUser.community?.name || (currentUser.role === 'ADMIN' ? t('All communities') : `Community ${currentUser.communityId || ''}`);
  const initials = (currentUser.fullName || 'WW').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  document.querySelectorAll('.avatar').forEach(el => { if (el.id !== 'userAvatar') el.textContent = initials; });
  const userAvatar = document.getElementById('userAvatar'); if (userAvatar) userAvatar.textContent = initials;
}

function render() {
  if (!currentUser) { content.innerHTML = authPage(); bindAuthEvents(); translateDom(content); return; }
  updateShell();
  content.innerHTML = renderers[currentPage] ? renderers[currentPage]() : emptyState('Page not found', 'This page is not available.');
  const breadcrumbs = {
    dashboard: 'Overview',
    analytics: 'Reports & analytics',
    approvals: 'Account approvals',
    'water-points': 'Water points',
    map: 'Water map',
    forecast: 'Water outlook',
    schedule: 'Distribution schedule',
    reports: 'Community reports',
    maintenance: 'Maintenance',
    announcements: 'Announcements',
    feedback: 'Community feedback',
    households: 'Households',
    backup: 'Backup status',
    'audit-dashboard': 'Audit dashboard',
    'water-quality-trends': 'Water quality trends',
    'technician-performance': 'Technician performance',
    sensors: 'IoT sensors',
    'lab-reports': 'Lab reports',
    tankers: 'Water tankers',
    settings: 'Settings & governance',
  };
  const pageTitle = breadcrumbs[currentPage] || currentPage;
  document.getElementById('breadcrumb').textContent = pageTitle;
  // Update the document title so browser tabs and screen readers reflect the current page.
  document.title = `${pageTitle} · Wollo Water`;

  document.querySelectorAll('.nav-item').forEach(b => {
    const isActive = b.dataset.page === currentPage;
    b.classList.toggle('active', isActive);
    // aria-current="page" tells screen readers which nav item is active.
    b.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  // Role-specific navigation visibility.
  document.querySelectorAll('.nav-item').forEach(b => {
    const page = b.dataset.page;
    const role = currentUser.role;
    const hidden =
      (role === 'TECHNICIAN' && page === 'schedule') ||
      (!userCanManage() && page === 'approvals') ||
      (role !== 'ADMIN' && ['audit-dashboard', 'backup'].includes(page)) ||
      (role !== 'ADMIN' && page === 'settings') ||
      (!userCanManage() && page === 'technician-performance');
    b.style.display = hidden ? 'none' : '';
    // Keep hidden items out of the tab order.
    if (hidden) b.setAttribute('tabindex', '-1'); else b.removeAttribute('tabindex');
  });

  bindPageEvents();
  content.querySelectorAll('table').forEach((table, index) => {
    if (!table.querySelector('caption')) {
      const caption = document.createElement('caption');
      caption.className = 'sr-only';
      caption.textContent = `${t('Data table')} ${index + 1}`;
      table.prepend(caption);
    }
    // Ensure every <th> has an explicit scope attribute.
    table.querySelectorAll('th:not([scope])').forEach(th => th.setAttribute('scope', 'col'));
  });
  // Wrap every unlabelled <input> and <select> in forms to ensure accessible labels.
  content.querySelectorAll('input:not([aria-label]):not([aria-labelledby]), select:not([aria-label]):not([aria-labelledby])').forEach(el => {
    const label = el.closest('label') || content.querySelector(`label[for="${el.id}"]`);
    if (!label && el.placeholder) el.setAttribute('aria-label', el.placeholder);
  });
  translateDom(content);
  translateDom(document.querySelector('.sidebar'));
  translateDom(document.querySelector('.topbar'));
}

function renderLoading(message = 'Loading your account…') {
  document.body.classList.add('auth-required');
  content.innerHTML = `<section class="auth-card load-card"><div class="loading-spinner" aria-hidden="true"></div><p class="load-message">${esc(message)}</p></section>`;
  translateDom(content);
}

function renderLoadError(error) {
  if (currentUser) updateShell(); else document.body.classList.add('auth-required');
  const reason = error?.status ? t(error.message) : 'The server is unavailable. Check that the backend is running, then retry.';
  content.innerHTML = `<section class="auth-card load-card"><div class="load-error-icon">!</div><p class="eyebrow">${esc(t('Unable to load community data.'))}</p><h1>${esc(t('Please try again'))}</h1><p class="auth-copy">${esc(reason)}</p><button class="button primary auth-submit" id="retryLoading">${esc(t('Retry'))}</button></section>`;
  translateDom(content);
  document.getElementById('retryLoading')?.addEventListener('click', retryLoading);
}

async function retryLoading() {
  renderLoading(currentUser ? 'Loading community records…' : 'Loading your account…');
  if (!currentUser) return start();
  try { await refreshData(); render(); }
  catch (error) { renderLoadError(error); }
}

function go(page) {
  currentPage = page;
  render();
  document.getElementById('sidebar').classList.remove('open');
  window.scrollTo(0, 0);
  // Trigger lazy data loads for pages that fetch independently of refreshData().
  if (page === 'analytics' && !data.analytics) loadAnalytics().catch(e => toast(e.message));
  if (page === 'forecast' && !forecastSnapshot) loadForecast();
  if (page === 'audit-dashboard' && !data.auditStats) loadAuditStats();
  if (page === 'technician-performance' && !data.technicianPerformance) loadTechnicianPerformance();
  if (page === 'water-quality-trends' && !data.waterQualityTrends) loadWaterQualityTrends();
  if (page === 'backup' && !data.backup) loadBackupStatus();
  if (page === 'settings' && !adminSettingsCache) loadAdminSettings();
}

function field(label, name, type = 'text', options = null, wide = false, value = '', required = true) {
  let control;
  const needed = required ? 'required' : '';
  const id = `field-${name}`;
  const ranges = { latitude: ['-90', '90', '0.000001'], longitude: ['-180', '180', '0.000001'], waterLevelPercent: ['0', '100', '1'], lowWaterThresholdPercent: ['0', '100', '1'], householdCount: ['1', '', '1'], householdCapacity: ['1', '', '1'], distributedLitres: ['0.01', '', '0.01'], cost: ['0', '', '0.01'] };
  const range = ranges[name] || ['0', '', '1'];
  const attrs = `id="${id}" name="${esc(name)}" ${needed}`;
  if (options) { const choices = required ? [{ value: '', label: 'Select an option' }, ...options] : options; control = `<select ${attrs}>${choices.map(o => { const val = typeof o === 'object' ? o.value : o; const text = typeof o === 'object' ? o.label : o; return `<option value="${esc(val)}" ${String(val) === String(value) ? 'selected' : ''}>${esc(text)}</option>`; }).join('')}</select>`; }
  else if (type === 'textarea') control = `<textarea ${attrs} maxlength="${name === 'description' ? 10000 : 5000}" placeholder="Add a few details…">${esc(value)}</textarea>`;
  else control = `<input ${attrs} type="${esc(type)}" value="${esc(value)}" ${type === 'number' ? `min="${range[0]}" ${range[1] ? `max="${range[1]}"` : ''} step="${range[2]}"` : ''} ${type === 'email' ? 'autocomplete="email"' : type === 'tel' ? 'pattern="[+]?[0-9 ()-]{7,30}" title="Use 7 to 30 digits, spaces, parentheses, or hyphens"' : ''} ${name === 'password' ? 'minlength="12" autocomplete="new-password"' : ''} maxlength="${name === 'email' ? 190 : name === 'phone' ? 30 : 255}" placeholder="${esc(label)}" />`;
  return `<div class="field ${wide ? 'wide' : ''}"><label for="${id}">${esc(label)}${required ? ' <span aria-hidden="true">*</span>' : ''}</label>${control}</div>`;
}

function openModal(title, fields, onSave, eyebrow = 'NEW RECORD') {
  const back = document.getElementById('modalBackdrop');
  window.welloModalReturnFocus = document.activeElement;
  document.getElementById('modalTitle').textContent = title; document.getElementById('modalEyebrow').textContent = eyebrow;
  document.getElementById('modalFields').innerHTML = fields; back.classList.add('open');
  document.getElementById('submitModal').hidden = false;
  const form = document.getElementById('modalForm');
  form.onsubmit = async e => {
    e.preventDefault(); const submit = document.getElementById('submitModal'); if (submit.disabled) return; submit.disabled = true;
    try { if (!form.reportValidity()) return; const obj = Object.fromEntries(new FormData(form).entries()); if (obj.date && obj.start && obj.end && new Date(`${obj.date}T${obj.end}`) <= new Date(`${obj.date}T${obj.start}`)) { const end = form.elements.end; end.setCustomValidity(t('End time must be after start time.')); end.reportValidity(); end.addEventListener('input', () => end.setCustomValidity(''), { once: true }); return; } const outcome = await onSave(obj); back.classList.remove('open'); toast(outcome?.message || 'Changes saved to the community database.'); if (!outcome?.queued) { await refreshData(); render(); } }
    catch (error) { toast(error.message); }
    finally { submit.disabled = false; }
  };
  translateDom(back);
  back.setAttribute('aria-hidden', 'false');
  setTimeout(() => document.querySelector('#modalFields input, #modalFields select, #modalFields textarea')?.focus(), 30);
}

function bindPageEvents() {
  bindGISMap(); bindForecast(); bindInventoryPanel();
  document.getElementById('analyticsFilter')?.addEventListener('submit', async e => { e.preventDefault(); const values = Object.fromEntries(new FormData(e.currentTarget)); try { data.analytics = null; render(); await loadAnalytics(values) } catch (error) { toast(error.message) } });
  document.getElementById('analyticsCsv')?.addEventListener('click', exportAnalyticsCsv);
  document.getElementById('analyticsPdf')?.addEventListener('click', () => window.print());
  document.getElementById('addPoint')?.addEventListener('click', () => addPoint());
  document.getElementById('reportProblem')?.addEventListener('click', addReport);
  document.getElementById('addSchedule')?.addEventListener('click', () => addSchedule());
  document.getElementById('addMaintenance')?.addEventListener('click', addMaintenance);
  document.getElementById('addAnnouncement')?.addEventListener('click', () => addAnnouncement());
  document.getElementById('addStaff')?.addEventListener('click', addStaffAccount);
  document.getElementById('addCommunity')?.addEventListener('click', addCommunity);
  document.getElementById('bulkApprove')?.addEventListener('click', async () => {
    const ids = data.pendingUsers.filter(u => u.emailVerified).map(u => u.id);
    if (!ids.length) { toast(t('No verified pending accounts to approve.')); return; }
    if (!confirm(t(`Approve ${ids.length} verified account(s)?`))) return;
    try { const result = await apiRequest('/auth/users/bulk-approval', { method: 'POST', body: { ids, approvalStatus: 'APPROVED' } }); await refreshData(); render(); toast(`${t('Approved')} ${result.summary.approved} · ${t('Skipped')} ${result.summary.skipped}`); }
    catch (e) { toast(e.message); }
  });
  document.getElementById('addFeedback')?.addEventListener('click', addFeedback);
  document.getElementById('feedbackStats')?.addEventListener('click', showFeedbackStats);
  document.getElementById('exportFeedback')?.addEventListener('click', exportFeedbackCsv);
  document.getElementById('addHousehold')?.addEventListener('click', addHousehold);
  document.getElementById('householdStats')?.addEventListener('click', showHouseholdStats);
  document.getElementById('exportHouseholds')?.addEventListener('click', exportHouseholdsCsv);
  document.getElementById('refreshBackup')?.addEventListener('click', refreshBackupStatus);
  document.getElementById('saveSettings')?.addEventListener('click', saveAdminSettings);
  document.querySelectorAll('[data-action="suspend-community"]').forEach(b => b.addEventListener('click', () => setCommunityAccess(Number(b.dataset.id), true)));
  document.querySelectorAll('[data-action="restore-community"]').forEach(b => b.addEventListener('click', () => setCommunityAccess(Number(b.dataset.id), false)));
  document.getElementById('exportPoints')?.addEventListener('click', () => exportCsv('points'));
  document.getElementById('exportReports')?.addEventListener('click', () => exportCsv('reports'));
  document.getElementById('exportMaintenance')?.addEventListener('click', () => exportCsv('maintenance'));
  document.getElementById('exportDistribution')?.addEventListener('click', exportDistributionReport);
  document.getElementById('reportStats')?.addEventListener('click', () => showOperationalStats('reports'));
  document.getElementById('maintenanceStats')?.addEventListener('click', () => showOperationalStats('maintenance'));
  document.getElementById('waterMonitoringReport')?.addEventListener('click', showWaterMonitoringReport);
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  document.querySelectorAll('[data-action="edit-point"]').forEach(b => b.addEventListener('click', () => addPoint(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="record-level"]').forEach(b => b.addEventListener('click', () => recordWaterLevel(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="show-qr"]').forEach(b => b.addEventListener('click', () => showPointQr(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="water-history"]').forEach(b => b.addEventListener('click', () => showWaterHistory(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="quality-history"]').forEach(b => b.addEventListener('click', () => showQualityHistory(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="record-point-inspection"]').forEach(b => b.addEventListener('click', () => recordPointInspection(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="point-inspection-history"]').forEach(b => b.addEventListener('click', () => showPointInspectionHistory(data.points.find(p => p.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="delete-point"]').forEach(b => b.addEventListener('click', async () => {
    const point = data.points.find(p => p.id === Number(b.dataset.id));
    if (!point) return;
    if (!confirmDestructive(
      `Permanently close "${point.name}"?`,
      'The water point and all its history will remain in the database. This status cannot be reversed from the application.'
    )) return;
    const reason = window.prompt(t('Reason for permanently closing this water point (required):'));
    if (!reason || !reason.trim()) { toast(t('A reason is required to permanently close a water point.')); return; }
    try {
      await apiRequest(`/water-points/${b.dataset.id}`, { method: 'PATCH', body: { status: 'PERMANENTLY_CLOSED', statusReason: reason.trim() } });
      await refreshData(); render(); toast(t('Water point permanently closed.'));
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-action="edit-schedule"]').forEach(b => b.addEventListener('click', () => addSchedule(data.schedules.find(s => s.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="start-schedule"]').forEach(b => b.addEventListener('click', async () => { try { await apiRequest(`/schedules/${b.dataset.id}/start`, { method: 'POST', body: {} }); await refreshData(); render(); toast('Distribution started.'); } catch (e) { toast(e.message); } }));
  document.querySelectorAll('[data-action="record-distribution"]').forEach(b => b.addEventListener('click', () => recordDistribution(data.schedules.find(s => s.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="complete-schedule"]').forEach(b => b.addEventListener('click', async () => {
    const s = data.schedules.find(x => x.id === Number(b.dataset.id));
    const label = s ? `Complete distribution for "${s.group}"?` : 'Complete this distribution?';
    if (!confirmDestructive(label, 'You cannot add more delivery records after completing.')) return;
    try { await apiRequest(`/schedules/${b.dataset.id}/complete`, { method: 'POST', body: {} }); await refreshData(); render(); toast('Distribution completed.'); } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-action="distribution-history"]').forEach(b => b.addEventListener('click', () => showDistributionHistory(data.schedules.find(s => s.id === Number(b.dataset.id)))));
  document.getElementById('distributionStats')?.addEventListener('click', showDistributionStats);
  document.querySelectorAll('[data-action="edit-announcement"]').forEach(b => b.addEventListener('click', () => addAnnouncement(data.announcements.find(a => a.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="review-report"]').forEach(b => b.addEventListener('click', () => reviewReport(data.reports.find(r => r.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="assign-report"]').forEach(b => b.addEventListener('click', () => assignReport(data.reports.find(r => r.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="resolve-report"]').forEach(b => b.addEventListener('click', () => resolveReport(data.reports.find(r => r.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="reopen-report"]').forEach(b => b.addEventListener('click', () => reopenReport(data.reports.find(r => r.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="report-history"]').forEach(b => b.addEventListener('click', () => showReportHistory(data.reports.find(r => r.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="report-priority"]').forEach(b => b.addEventListener('click', () => changeReportPriority(data.reports.find(r => r.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="approve-user"], [data-action="reject-user"]').forEach(b => b.addEventListener('click', async () => { const approvalStatus = b.dataset.action === 'approve-user' ? 'APPROVED' : 'REJECTED'; const rejectionReason = approvalStatus === 'REJECTED' ? (window.prompt(t('Optional rejection explanation for the applicant:')) || '') : undefined; try { const result = await apiRequest(`/auth/users/${b.dataset.id}/approval`, { method: 'PATCH', body: { approvalStatus, ...(rejectionReason ? { rejectionReason } : {}) } }); await refreshData(); render(); const emailMessage = result.emailNotification === 'sent' ? ' Email sent.' : result.emailNotification === 'not_configured' ? ' Email not sent: configure email settings in server/.env.' : ' Email delivery failed; check the server logs and contact the applicant directly.'; toast(`Registration ${approvalStatus.toLowerCase()}.${emailMessage}`); } catch (e) { toast(e.message); } }));
  document.querySelectorAll('[data-action="user-role"]').forEach(b => b.addEventListener('click', () => changeUserRole(data.users.find(u => u.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="user-activity"]').forEach(b => b.addEventListener('click', () => showUserActivity(data.users.find(u => u.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="user-active"]').forEach(b => b.addEventListener('click', async () => {
    const active = b.dataset.active !== 'true';
    const user = data.users.find(u => u.id === Number(b.dataset.id));
    const name = user?.fullName || 'this account';
    if (!active && !confirmDestructive(
      `Deactivate ${name}?`,
      'The user will immediately lose access to all community records until reactivated.'
    )) return;
    try { await apiRequest(`/auth/users/${b.dataset.id}/active`, { method: 'PATCH', body: { active } }); await refreshData(); render(); toast(active ? 'Account activated.' : 'Account deactivated.'); } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-action="revoke-sessions"]').forEach(b => b.addEventListener('click', async () => { try { await apiRequest(`/auth/users/${b.dataset.id}/revoke-sessions`, { method: 'POST', body: {} }); await refreshData(); render(); toast('All sessions for this account have been revoked.'); } catch (e) { toast(e.message); } }));
  document.querySelectorAll('[data-action="assign-maintenance"]').forEach(b => b.addEventListener('click', () => assignMaintenance(data.maintenance.find(m => m.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="review-feedback"]').forEach(b => b.addEventListener('click', () => reviewFeedback((data.feedback || []).find(f => f.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="resolve-feedback"]').forEach(b => b.addEventListener('click', () => resolveFeedback((data.feedback || []).find(f => f.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="reopen-feedback"]').forEach(b => b.addEventListener('click', () => reopenFeedback((data.feedback || []).find(f => f.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="feedback-history"]').forEach(b => b.addEventListener('click', () => showFeedbackHistory((data.feedback || []).find(f => f.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="edit-household"]').forEach(b => b.addEventListener('click', () => editHousehold((data.households || []).find(h => h.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="advance-maintenance"]').forEach(b => b.addEventListener('click', async () => { const m = data.maintenance.find(x => x.id === Number(b.dataset.id)); try { await apiRequest(`/maintenance/${m.id}`, { method: 'PATCH', body: { status: 'IN_PROGRESS' } }); await refreshData(); render(); toast('Maintenance request started.'); } catch (e) { toast(e.message); } }));
  document.querySelectorAll('[data-action="record-repair"]').forEach(b => b.addEventListener('click', () => recordRepair(data.maintenance.find(m => m.id === Number(b.dataset.id)))));
  document.querySelectorAll('[data-action="maintenance-history"]').forEach(b => b.addEventListener('click', () => showMaintenanceHistory(data.maintenance.find(m => m.id === Number(b.dataset.id)))));
  const search = document.getElementById('tableSearch'), filter = document.getElementById('statusFilter');
  const typeFilter = document.getElementById('typeFilter');
  const activeFilter = document.getElementById('activeFilter');
  const waterPointFilter = document.getElementById('waterPointFilter');
  function applyFilter() { setTableState({ page: 1 }); document.querySelectorAll('.data-table tbody tr[data-search], .data-table tbody tr[data-status]').forEach(tr => { const q = (search?.value || '').toLowerCase(), s = filter?.value || ''; const matchesText = !q || (tr.dataset.search || '').includes(q); const matchesStatus = !s || tr.dataset.status === s; const tf = typeFilter?.value || ''; const matchesType = !tf || tr.dataset.type === tf; const af = activeFilter?.value || ''; const matchesActive = !af || tr.dataset.status === af; const wf = waterPointFilter?.value || ''; const matchesWaterPoint = !wf || tr.dataset.waterpoint === wf; tr.style.display = matchesText && matchesStatus && matchesType && matchesActive && matchesWaterPoint ? '' : 'none'; }); }
  search?.addEventListener('input', applyFilter); filter?.addEventListener('change', applyFilter);
  typeFilter?.addEventListener('change', applyFilter);
  activeFilter?.addEventListener('change', applyFilter);
  waterPointFilter?.addEventListener('change', applyFilter);
  bindTableSorting(content, (column, dir) => { render(); });
  bindTablePagination(content, p => { setTableState({ page: p }); render(); });
}

function renderTablePagination(totalItems, page, pageSize, onPageChange) {
  const ts = getTableState();
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const p = Math.min(Math.max(1, page), totalPages);
  const start = Math.max(1, p - 2);
  const end = Math.min(totalPages, p + 2);
  const pages = [];
  for (let i = start; i <= end; i++) pages.push(i);
  const prev = p > 1 ? `<button class="button secondary text-link" data-page="${p - 1}" aria-label="${t('Previous')}">${t('Previous')}</button>` : '';
  const next = p < totalPages ? `<button class="button secondary text-link" data-page="${p + 1}" aria-label="${t('Next')}">${t('Next')}</button>` : '';
  const pageButtons = pages.map(i => `<button class="button secondary text-link ${i === p ? 'active' : ''}" data-page="${i}" aria-label="${t('Page')} ${i}" aria-current="${i === p ? 'true' : 'false'}">${i}</button>`).join('');
  return `<div class="pagination" role="navigation" aria-label="${t('Pagination')}">${prev}${pageButtons}${next}<span class="pagination-info">${t('Page')} ${p} ${t('of')} ${totalPages} (${totalItems} ${t('records')})</span></div>`;
}

function bindTablePagination(container, onPageChange) {
  const pag = container.querySelector('.pagination');
  if (!pag) return;
  pag.querySelectorAll('[data-page]').forEach(btn => {
    btn.addEventListener('click', () => { onPageChange(Number(btn.dataset.page)); });
  });
}

function sortableHeader(column, label, currentSort, currentDir) {
  const isActive = currentSort === column;
  const dirArrow = isActive ? (currentDir === 'asc' ? ' ▲' : ' ▼') : '';
  return `<th class="sortable${isActive ? ' sorted' : ''}" data-sort="${column}" aria-sort="${isActive ? currentDir : 'none'}">${esc(label)}${dirArrow}</th>`;
}

function bindTableSorting(container, onSortChange) {
  container.querySelectorAll('th.sortable[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const column = th.dataset.sort;
      const ts = getTableState();
      const newDir = (ts.sortColumn === column && ts.sortDirection === 'asc') ? 'desc' : 'asc';
      setTableState({ sortColumn: column, sortDirection: newDir, page: 1 });
      onSortChange(column, newDir);
    });
  });
}

async function start() {
  const verifyToken = new URLSearchParams(location.search).get('verify');
  if (verifyToken) {
    try { const result = await apiRequest('/auth/verify-email', { method: 'POST', body: { token: verifyToken } }); history.replaceState({}, '', location.pathname); toast(result.message); }
    catch (error) { toast(error.message); }
  }
  renderLoading('Loading your account…');
  try { const response = await apiRequest('/auth/me'); currentUser = response.user; window.welloUserId = currentUser.id; renderLoading('Loading community records…'); await refreshData(); render(); flushOfflineQueue(currentUser.id); const pointParam = new URLSearchParams(location.search).get('point'); if (pointParam) { history.replaceState({}, '', location.pathname); go('water-points'); const target = data.points.find(p => p.id === Number(pointParam)); if (target) setTimeout(() => showPointQr(target), 300); } }
  catch (error) {
    if (error.kind === 'network' || !navigator.onLine) { const snapshot = await loadOfflineSnapshot().catch(() => null); if (snapshot) { currentUser = snapshot.user; window.welloUserId = currentUser.id; data = snapshot.records; document.body.classList.add('offline-mode'); render(); showOfflineQueue(); return; } }
    if (error.status === 401 || error.status === 403) { currentUser = null; render(); } else renderLoadError(error);
  }
}

window.addEventListener('wello-api-state', event => {
  const status = document.getElementById('requestStatus'), label = status?.querySelector('span'), sync = document.getElementById('syncLabel');
  if (!status) return;
  const pending = event.detail.pending > 0; status.hidden = !pending; if (label) label.textContent = t('Working…'); if (sync && pending) sync.textContent = t('Updating community records…');
  if (!pending && sync && currentUser) sync.textContent = `${t('Last synced')} ${new Date().toLocaleTimeString(displayLocale(), { hour: 'numeric', minute: '2-digit' })}`;
});

const modalBackdrop = document.getElementById('modalBackdrop');
new MutationObserver(() => {
  const open = modalBackdrop.classList.contains('open'); modalBackdrop.setAttribute('aria-hidden', String(!open));
  if (open) { const focusable = modalBackdrop.querySelector('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])'); focusable?.focus(); }
  else if (window.welloModalReturnFocus?.isConnected) { window.welloModalReturnFocus.focus(); window.welloModalReturnFocus = null; }
}).observe(modalBackdrop, { attributes: true, attributeFilter: ['class'] });

document.addEventListener('keydown', event => {
  if (!modalBackdrop.classList.contains('open')) return;
  if (event.key === 'Escape') { modalBackdrop.classList.remove('open'); return; }
  if (event.key !== 'Tab') return;
  const items = [...modalBackdrop.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]')].filter(node => !node.hidden);
  if (!items.length) return; const first = items[0], last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});

// ── Page renderer registry ────────────────────────────────────────────────
// Every navigable page key must be listed here.
// Missing entries would cause "renderers[currentPage] is not a function".
const renderers = {
  dashboard: dash,
  analytics: analyticsPage,
  approvals: () => `${approvalsPage()}${currentUser?.role === 'ADMIN' ? lockedAccountsPanel() : ''}`,
  'water-points': pointsPage,
  map: gisPage,
  forecast: forecastPage,
  schedule: schedulePage,
  reports: reportsPage,
  maintenance: () => `${maintPage()}${preventiveMaintenancePanel()}${userCanManage() ? inventoryPanel() : ''}`,
  announcements: announcementsPage,
  feedback: feedbackPage,
  households: householdsPage,
  backup: backupPage,
  'audit-dashboard': auditDashboardPage,
  'water-quality-trends': waterQualityTrendsPage,
  'technician-performance': technicianPerformancePage,
  sensors: sensorsPage,
  'lab-reports': labReportsPage,
  tankers: tankersPage,
  settings: settingsPage,
};

start();
