// admin feature UI and workflows.
function approvalsPage() {
  const ts = getTableState();
  const sorted = sortItems(data.pendingUsers, ts.sortColumn, ts.sortDirection);
  const paginated = paginateItems(sorted, ts.page, ts.pageSize);
  return `${pageHead('ACCOUNT MANAGEMENT', 'Users and community access', 'Review community membership requests, manage staff roles, and check account activity.', `${currentUser.role === 'ADMIN' ? '<button class="button secondary" id="addCommunity">＋ Add community</button><button class="button primary" id="addStaff"><span class="plus">＋</span> Add team account</button>' : ''}${data.pendingUsers.length ? '<button class="button secondary" id="bulkApprove">Approve all verified</button>' : ''}`)}<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Pending membership verification'))}</h2><p class="panel-subtitle">${esc(t('Committee approval verifies the resident’s selected community before access is granted.'))}</p></div><span class="pill">${data.pendingUsers.length} ${esc(t('pending'))}</span></div><div class="table-wrap"><table class="data-table"><thead><tr>${sortableHeader('fullName', t('APPLICANT'), ts.sortColumn, ts.sortDirection)}${sortableHeader('email', t('EMAIL'), ts.sortColumn, ts.sortDirection)}${sortableHeader('community.name', t('COMMUNITY'), ts.sortColumn, ts.sortDirection)}${sortableHeader('createdAt', t('REQUESTED'), ts.sortColumn, ts.sortDirection)}<th>${esc(t('ACTION'))}</th></tr></thead><tbody>${paginated.map(u => `<tr><td><b>${esc(u.fullName)}</b></td><td>${esc(u.email)}</td><td>${esc(u.community?.name || '—')}</td><td>${esc(timeLabel(u.createdAt))}</td><td><button class="text-link" data-action="approve-user" data-id="${u.id}">${esc(t('Approve'))}</button><button class="text-link reject-link" data-action="reject-user" data-id="${u.id}">${esc(t('Reject'))}</button></td></tr>`).join('') || `<tr><td colspan="5">${emptyState(t('No accounts awaiting approval'), t('New community registrations will appear here.'))}</td></tr>`}</tbody></table></div>${data.pendingUsers.length > ts.pageSize ? renderTablePagination(data.pendingUsers.length, ts.page, ts.pageSize, p => { setTableState({ page: p }); render(); }) : ''}</section>${currentUser.role === 'ADMIN' ? `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Community users and staff'))}</h2><p class="panel-subtitle">${esc(t('Change roles, activate or deactivate accounts, or review user activity.'))}</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>${esc(t('USER'))}</th><th>${esc(t('ROLE'))}</th><th>${esc(t('COMMUNITY'))}</th><th>${esc(t('ACCESS'))}</th><th>${esc(t('ACTIVITY'))}</th><th>${esc(t('ACTIONS'))}</th></tr></thead><tbody>${data.users.map(u => `<tr><td><b>${esc(u.fullName)}</b><small>${esc(u.email)}</small></td><td>${esc(pretty(u.role))}</td><td>${esc(u.community?.name || '—')}</td><td>${esc(u.active ? t('Active') : t('Inactive'))}</td><td><button class="text-link" data-action="user-activity" data-id="${u.id}">${esc(t('Activity'))}</button></td><td><button class="text-link" data-action="user-role" data-id="${u.id}">${esc(t('Change role'))}</button> <button class="text-link" data-action="user-active" data-id="${u.id}" data-active="${u.active}">${esc(u.active ? t('Deactivate') : t('Activate'))}</button> ${u.lockedUntil ? `<button class="text-link" data-action="revoke-sessions" data-id="${u.id}">${esc(t('Revoke sessions'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
}

function lockedAccountsPanel() { const locked = data.users.filter(u => u.lockedUntil && new Date(u.lockedUntil) > new Date()); return `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Login lockouts'))}</h2><p class="panel-subtitle">${esc(t('Active temporary lockouts from repeated failed sign-in attempts.'))}</p></div><span class="pill">${locked.length} ${esc(t('locked'))}</span></div>${locked.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>${esc(t('USER'))}</th><th>${esc(t('FAILED ATTEMPTS'))}</th><th>${esc(t('LOCKED UNTIL'))}</th><th>${esc(t('ACTION'))}</th></tr></thead><tbody>${locked.map(u => `<tr><td>${esc(u.fullName)}<small>${esc(u.email)}</small></td><td>${esc(u.failedLoginAttempts)}</td><td>${esc(timeLabel(u.lockedUntil))}</td><td><button class="text-link" data-action="revoke-sessions" data-id="${u.id}">${esc(t('Revoke sessions'))}</button></td></tr>`).join('')}</tbody></table></div>` : emptyState(t('No active login lockouts'), t('Accounts locked after repeated failures will appear here.'))}</section>` }


async function addStaffAccount() {
  try {
    const result = await apiRequest('/communities');
    if (!result.communities.length) return toast(t('Create a community before adding staff accounts.'));
    openModal(t('Add team account'), field(t('Full name'), 'fullName') + field(t('Email'), 'email', 'email') + field(t('Temporary password (12+ characters)'), 'password', 'password', null, true) + field(t('Role'), 'role', null, ['COMMITTEE', 'TECHNICIAN']) + field(t('Community'), 'communityId', null, result.communities.map(c => ({ value: String(c.id), label: c.name }))), async o => {
      await apiRequest('/auth/users', { method: 'POST', body: { fullName: o.fullName, email: o.email, password: o.password, role: o.role, communityId: Number(o.communityId) } });
    }, 'ADMINISTRATION');
  } catch (error) { toast(error.message); }
}

async function addCommunity() {
  openModal(t('Add community'), field(t('Community name'), 'name', 'text', null, true) + field(t('Region'), 'region', 'text', null, true) + field(t('Zone (optional)'), 'zone', 'text', null, false) + field(t('Woreda (optional)'), 'woreda', 'text', null, false) + field(t('Kebele (optional)'), 'kebele', 'text', null, false) + field(t('Annual maintenance budget (ETB, optional)'), 'annualMaintenanceBudget', 'number', null, false, '', false), async o => {
    if (o.annualMaintenanceBudget === '') delete o.annualMaintenanceBudget; else o.annualMaintenanceBudget = Number(o.annualMaintenanceBudget);
    await apiRequest('/communities', { method: 'POST', body: o });
  }, 'COMMUNITY SETUP');
}

function changeUserRole(user) {
  openModal(t('Change user role'), field(t('Role'), 'role', null, ['ADMIN', 'COMMITTEE', 'TECHNICIAN', 'COMMUNITY'], false, user.role) + field(t('Community'), 'communityId', null, data.communities.map(c => ({ value: String(c.id), label: c.name })), true, user.communityId || '', user.role !== 'ADMIN'), async o => {
    await apiRequest(`/auth/users/${user.id}/role`, { method: 'PATCH', body: { role: o.role, communityId: o.communityId ? Number(o.communityId) : null } });
  }, 'USER MANAGEMENT');
}

async function showUserActivity(user) {
  try {
    const { activity } = await apiRequest(`/auth/users/${user.id}/activity`);
    document.getElementById('modalEyebrow').textContent = t('USER ACTIVITY');
    document.getElementById('modalTitle').textContent = user.fullName;
    const fieldsContainer = document.getElementById('modalFields');
    fieldsContainer.innerHTML = '';

    if (!activity.length) {
      DomUtils.renderEmptyState(fieldsContainer, t('No activity history'), t('Recorded account activity will appear here.'));
    } else {
      const wrap = DomUtils.createEl('div', { className: 'table-wrap' });
      const table = document.createElement('table');
      table.className = 'data-table';
      const caption = document.createElement('caption');
      caption.className = 'sr-only';
      caption.textContent = `${t('Activity history for')} ${user.fullName}`;
      const thead = document.createElement('thead');
      thead.innerHTML = `<tr><th>${esc(t('DATE'))}</th><th>${esc(t('ACTION'))}</th><th>${esc(t('RECORD'))}</th><th>${esc(t('IP ADDRESS'))}</th><th>${esc(t('DETAILS'))}</th></tr>`;
      const tbody = document.createElement('tbody');
      for (const a of activity) {
        const record = `${a.entityType}${a.entityId ? ` #${a.entityId}` : ''}`;
        const detailText = JSON.stringify(a.details || {});
        tbody.append(DomUtils.buildTableRow([
          timeLabel(a.createdAt),
          a.action,
          record,
          a.ipAddress || '—',
          detailText
        ]));
      }
      table.append(caption, thead, tbody);
      wrap.append(table);
      fieldsContainer.append(wrap);
    }

    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = e => e.preventDefault();
    document.getElementById('modalBackdrop').classList.add('open');
  } catch (e) { toast(e.message); }
}
