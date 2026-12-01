// households feature UI and workflows — Household registration
function householdsPage() {
  const ts = getTableState();
  const sorted = sortItems(data.households || [], ts.sortColumn, ts.sortDirection);
  const paginated = paginateItems(sorted, ts.page, ts.pageSize);
  var actions = '<button class="button secondary" id="householdStats">' + esc(t('Household statistics')) + '</button><button class="button secondary" id="exportHouseholds">' + esc(t('Export CSV')) + '</button>';
  if (userCanManage()) actions += '<button class="button primary" id="addHousehold"><span class="plus">＋</span> ' + esc(t('Register household')) + '</button>';
  var wpOptions = '<option value="">' + esc(t('All water points')) + '</option>' + (data.points || []).map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
  return pageHead('HOUSEHOLD REGISTRATION', 'Households', 'Registered households for improved water distribution planning.', actions) + '<section class="panel page-panel"><div class="toolbar"><label class="search-box">⌕ <input id="tableSearch" placeholder="' + esc(t('Search households…')) + '" /></label><select class="filter-select" id="activeFilter"><option value="">' + esc(t('All households')) + '</option><option>' + esc(t('Active')) + '</option><option>' + esc(t('Inactive')) + '</option></select><select class="filter-select" id="waterPointFilter">' + wpOptions + '</select><span class="subheading">' + esc((data.households || []).length + ' ' + t('households')) + '</span></div><div class="table-wrap"><table class="data-table"><thead><tr>' + sortableHeader('headOfHouseholdName', t('HEAD OF HOUSEHOLD'), ts.sortColumn, ts.sortDirection) + sortableHeader('phone', t('PHONE'), ts.sortColumn, ts.sortDirection) + sortableHeader('membersCount', t('MEMBERS'), ts.sortColumn, ts.sortDirection) + sortableHeader('waterPoint', t('WATER POINT'), ts.sortColumn, ts.sortDirection) + sortableHeader('active', t('STATUS'), ts.sortColumn, ts.sortDirection) + sortableHeader('createdAt', t('REGISTERED'), ts.sortColumn, ts.sortDirection) + '<th>' + esc(t('ACTIONS')) + '</th></tr></thead><tbody>' + paginated.map(function (h) {
    return '<tr data-status="' + esc(h.active ? 'Active' : 'Inactive') + '" data-waterpoint="' + esc(h.waterPointId || '') + '" data-search="' + esc((h.headOfHouseholdName + ' ' + (h.phone || '') + ' ' + (h.waterPoint ? h.waterPoint.name : '')).toLowerCase()) + '"><td><b>' + esc(h.headOfHouseholdName) + '</b></td><td>' + esc(h.phone || '—') + '</td><td>' + esc(h.membersCount) + '</td><td>' + esc(h.waterPoint ? h.waterPoint.name : t('Unassigned')) + '</td><td><span class="pill ' + (h.active ? 'scheduled' : 'inactive') + '">' + esc(h.active ? t('Active') : t('Inactive')) + '</span></td><td>' + esc(timeLabel(h.createdAt)) + '</td><td>' + householdActions(h) + '</td></tr>';
  }).join('') + '</tbody></table></div>' + ((data.households || []).length > ts.pageSize ? renderTablePagination((data.households || []).length, ts.page, ts.pageSize, function (p) { setTableState({ page: p }); render(); }) : '') + '</section>';
}

function householdActions(h) {
  var action = '';
  if (userCanManage()) action = '<button class="text-link" data-action="edit-household" data-id="' + h.id + '">' + esc(t('Edit')) + '</button>';
  return action;
}

function addHousehold() {
  // Non-admin users are always scoped to their own community — no dropdown needed.
  const communityField = currentUser.role === 'ADMIN'
    ? field(t('Community'), 'communityId', null, (data.communities || []).map(function (c) { return { value: String(c.id), label: c.name }; }), true, String(currentUser.communityId || ''))
    : '';
  openModal(t('Register household'), field(t('Head of household name'), 'headOfHouseholdName', 'text', null, true) + field(t('Phone (optional)'), 'phone', 'tel', null, false, '', false) + field(t('Members count'), 'membersCount', 'number', null, false, '1', true) + communityField + field(t('Water point (optional)'), 'waterPointId', null, [{ value: '', label: t('Not linked to a point') }].concat((data.points || []).map(function (p) { return { value: String(p.id), label: p.name }; })), false, '', false) + field(t('Notes (optional)'), 'notes', 'textarea', null, true, '', false), async function (o) {
    var body = {
      headOfHouseholdName: o.headOfHouseholdName,
      phone: o.phone || null,
      membersCount: Number(o.membersCount),
      communityId: currentUser.role === 'ADMIN' ? Number(o.communityId) : Number(currentUser.communityId),
      waterPointId: o.waterPointId || null,
      notes: o.notes || null
    };
    await apiRequest('/households', { method: 'POST', body: body });
  }, 'HOUSEHOLD REGISTRATION');
}

async function editHousehold(h) {
  openModal(t('Edit household'), field(t('Head of household name'), 'headOfHouseholdName', 'text', null, true, h.headOfHouseholdName) + field(t('Phone (optional)'), 'phone', 'tel', null, false, h.phone || '', false) + field(t('Members count'), 'membersCount', 'number', null, true, h.membersCount, true) + field(t('Water point (optional)'), 'waterPointId', null, [{ value: '', label: t('Not linked to a point') }].concat((data.points || []).map(function (p) { return { value: String(p.id), label: p.name }; })), false, h.waterPointId ? String(h.waterPointId) : '', false) + field(t('Active'), 'active', null, [{ value: 'true', label: t('Active') }, { value: 'false', label: t('Inactive') }], false, h.active ? 'true' : 'false', false) + field(t('Notes (optional)'), 'notes', 'textarea', null, true, h.notes || '', false), async function (o) {
    var body = { headOfHouseholdName: o.headOfHouseholdName, phone: o.phone || null, membersCount: Number(o.membersCount), waterPointId: o.waterPointId || null, active: o.active === 'true', notes: o.notes || null };
    await apiRequest('/households/' + h.id, { method: 'PATCH', body: body });
  }, 'EDIT HOUSEHOLD');
}

async function showHouseholdStats() {
  try {
    var result = await apiRequest('/households/stats');
    var stats = result.stats || {};
    document.getElementById('modalEyebrow').textContent = t('HOUSEHOLD STATISTICS');
    document.getElementById('modalTitle').textContent = t('Household summary');
    var wpList = Object.entries(stats.byWaterPoint || {}).map(function (entry) { return (entry[0] === 'unassigned' ? t('Unassigned') : entry[0]) + ': ' + entry[1]; }).join(', ');
    document.getElementById('modalFields').innerHTML = '<p><b>' + esc(t('Total households')) + ':</b> ' + esc(stats.total) + '</p><p><b>' + esc(t('Active')) + ':</b> ' + esc(stats.active) + ' · <b>' + esc(t('Inactive')) + ':</b> ' + esc(stats.inactive) + '</p><p><b>' + esc(t('Total members')) + ':</b> ' + esc(stats.totalMembers) + '</p><p><b>' + esc(t('By water point')) + ':</b> ' + wpList + '</p>';
    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = function (e) { e.preventDefault(); };
    document.getElementById('modalBackdrop').classList.add('open');
    translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

async function exportHouseholdsCsv() {
  try {
    var households = data.households || [];
    var rows = [[t('Head of household'), t('Phone'), t('Members'), t('Water point'), t('Status'), t('Registered at')]].concat(households.map(function (h) { return [h.headOfHouseholdName, h.phone || '—', h.membersCount, h.waterPoint ? h.waterPoint.name : t('Unassigned'), h.active ? t('Active') : t('Inactive'), timeLabel(h.createdAt)]; }));
    var csv = rows.map(function (r) { return r.map(function (x) { return '"' + String(x ?? '').replaceAll('"', '""') + '"'; }).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'wollo-water-households.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast(t('Household export is ready.'));
  } catch (error) { toast(error.message); }
}
