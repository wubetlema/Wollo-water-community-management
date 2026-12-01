// schedules feature UI and workflows.
function schedulePage() {
  const ts = getTableState();
  const sorted = sortItems(data.schedules, ts.sortColumn, ts.sortDirection);
  const paginated = paginateItems(sorted, ts.page, ts.pageSize);
  return `${pageHead('WATER DISTRIBUTION', 'Distribution schedule', 'Schedules shared from the community database.', `${userCanManage() ? '<button class="button secondary" id="exportDistribution">'+esc(t('Export distribution report'))+'</button><button class="button primary" id="addSchedule"><span class="plus">＋</span> Create schedule</button>' : ''}`)}<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">${esc(t('Distribution windows'))}</h2><p class="panel-subtitle">${esc(t('Times and water points recorded by the committee'))}</p></div><button class="text-link" id="distributionStats">${esc(t('Distribution statistics'))}</button></div><div class="table-wrap"><table class="data-table"><thead><tr>${sortableHeader('date', t('DATE'), ts.sortColumn, ts.sortDirection)}${sortableHeader('time', t('TIME'), ts.sortColumn, ts.sortDirection)}${sortableHeader('point', t('WATER POINT'), ts.sortColumn, ts.sortDirection)}${sortableHeader('group', t('COMMUNITY / GROUP'), ts.sortColumn, ts.sortDirection)}${sortableHeader('status', t('STATUS'), ts.sortColumn, ts.sortDirection)}<th></th></tr></thead><tbody>${paginated.map(s => `<tr data-search="${esc((s.point + ' ' + s.group + ' ' + s.date).toLowerCase())}" data-status="${esc(s.status)}"><td><b>${esc(dateStamp(s.startsAt))}</b></td><td>${esc(scheduleTime(s))}</td><td>${esc(s.point)}</td><td>${esc(s.group)}${s.households ? ` · ${s.households} ${esc(t('households'))}` : ''}</td><td><span class="pill ${s.rawStatus === 'SCHEDULED' ? 'scheduled' : ''}">${esc(s.status)}</span></td><td>${userCanManage() ? `${s.rawStatus === 'SCHEDULED' ? `<button class="text-link" data-action="start-schedule" data-id="${s.id}">${esc(t('Start'))}</button><button class="text-link" data-action="edit-schedule" data-id="${s.id}">${esc(t('Edit'))}</button>` : ''}${s.rawStatus === 'IN_PROGRESS' ? `<button class="text-link" data-action="record-distribution" data-id="${s.id}">${esc(t('Record'))}</button><button class="text-link" data-action="complete-schedule" data-id="${s.id}">${esc(t('Complete'))}</button>` : ''}` : ''}<button class="text-link" data-action="distribution-history" data-id="${s.id}">${esc(t('History'))}</button></td></tr>`).join('') || `<tr><td colspan="6">${emptyState(t('No schedules yet'), t('Create a distribution schedule to share collection times.'))}</td></tr>`}</tbody></table></div>${data.schedules.length > ts.pageSize ? renderTablePagination(data.schedules.length, ts.page, ts.pageSize, p => { setTableState({ page: p }); render(); }) : ''}</section>`; }

async function showDistributionHistory(schedule) {
  try {
    const result = await apiRequest(`/schedules/${schedule.id}/records`), s = result.summary;
    const rows = result.records.map(r => `<tr><td>${esc(timeLabel(r.recordedAt))}</td><td>${esc(r.distributedLitres)} L</td><td>${esc(r.householdCount)}</td><td>${esc(r.responsibleOperator?.fullName || '—')}</td><td>${esc(r.notes || '—')}</td></tr>`).join('');
    document.getElementById('modalEyebrow').textContent = t('DISTRIBUTION RECORD'); document.getElementById('modalTitle').textContent = `${schedule.point} · ${t('History')}`;
    document.getElementById('modalFields').innerHTML = `<p>${esc(t('Planned households'))}: ${esc(s.plannedHouseholds ?? '—')} · ${esc(t('Served'))}: ${esc(s.actualHouseholds)} · ${esc(t('Distributed'))}: ${esc(s.distributedLitres)} L · ${esc(t('Completion'))}: ${esc(s.completionPercentage == null ? '—' : `${s.completionPercentage}%`)} · ${esc(t('Duration'))}: ${esc(s.distributionMinutes == null ? '—' : `${s.distributionMinutes} min`)}</p>${rows ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>${esc(t('DATE'))}</th><th>${esc(t('LITRES'))}</th><th>${esc(t('HOUSEHOLDS'))}</th><th>${esc(t('OPERATOR'))}</th><th>${esc(t('NOTES'))}</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState(t('No distribution records yet'), t('Start the schedule and record actual deliveries.'))}`;
    document.getElementById('submitModal').hidden = true; document.getElementById('modalForm').onsubmit = e => e.preventDefault(); document.getElementById('modalBackdrop').classList.add('open'); translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

function addSchedule(schedule = null) {
  if (!data.points.length) return toast(t('Add a water point before creating a schedule.'));
  const pointOptions = data.points.map(p => ({ value: String(p.id), label: p.name }));
  const starts = schedule?.startsAt ? new Date(schedule.startsAt) : null;
  const ends = schedule?.endsAt ? new Date(schedule.endsAt) : null;
  const dval = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
  const tval = d => d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
  openModal(schedule ? t('Edit distribution schedule') : t('Create distribution schedule'), field(t('Water point'), 'waterPointId', null, pointOptions, false, schedule?.waterPointId || '') + field(t('Date'), 'date', 'date', null, false, dval(starts)) + field(t('Start time'), 'start', 'time', null, false, tval(starts)) + field(t('End time'), 'end', 'time', null, false, tval(ends)) + field(t('Community / group'), 'groupName', 'text', null, true, schedule?.group || '') + field(t('Household count (optional)'), 'householdCount', 'number', null, false, schedule?.households || '', false), async o => {
    const startDate = new Date(`${o.date}T${o.start}`); const endDate = new Date(`${o.date}T${o.end}`);
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate <= startDate) throw new Error(t('End time must be after start time.'));
    const startsAt = startDate.toISOString(); const endsAt = endDate.toISOString();
    const conflict = data.schedules.some(s => s.id !== schedule?.id && s.waterPointId === Number(o.waterPointId) && !['CANCELLED', 'COMPLETED'].includes(s.rawStatus) && new Date(s.startsAt) < endDate && new Date(s.endsAt) > startDate);
    if (conflict) throw new Error(t('A distribution schedule already overlaps this water point and time.'));
    const body = { waterPointId: Number(o.waterPointId), startsAt, endsAt, groupName: o.groupName };
    if (o.householdCount) body.householdCount = Number(o.householdCount);
    if (schedule) await apiRequest(`/schedules/${schedule.id}`, { method: 'PATCH', body }); else await apiRequest('/schedules', { method: 'POST', body });
  });
}

function recordDistribution(schedule) {
  openModal(t('Record distribution'), field(t('Distributed litres'), 'distributedLitres', 'number', null, false, '', true) + field(t('Households served'), 'householdCount', 'number', null, false, '', true) + field(t('Notes (optional)'), 'notes', 'textarea', null, true, '', false), async o => {
    return await apiRequest(`/schedules/${schedule.id}/records`, { method: 'POST', body: { distributedLitres: Number(o.distributedLitres), householdCount: Number(o.householdCount), notes: o.notes || undefined } });
  }, 'ACTUAL DELIVERY');
}

async function showDistributionStats() {
  try {
    const { stats } = await apiRequest('/schedules/stats');
    document.getElementById('modalEyebrow').textContent = t('WATER DISTRIBUTION'); document.getElementById('modalTitle').textContent = t('Distribution statistics');
    document.getElementById('modalFields').innerHTML = `<p>${esc(t('Schedules'))}: ${stats.schedules} · ${esc(t('Completed'))}: ${stats.completedSchedules}</p><p>${esc(t('Planned households'))}: ${stats.plannedHouseholds} · ${esc(t('Served'))}: ${stats.actualHouseholds}</p><p>${esc(t('Distributed'))}: ${Number(stats.distributedLitres).toLocaleString(displayLocale())} L · ${esc(t('Completion'))}: ${stats.completionPercentage == null ? '—' : `${stats.completionPercentage}%`}</p>`;
    document.getElementById('submitModal').hidden = true; document.getElementById('modalForm').onsubmit = e => e.preventDefault(); document.getElementById('modalBackdrop').classList.add('open'); translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

async function exportDistributionReport(){try{const {report}=await apiRequest('/schedules/report');const rows=[[t('Community'),t('Group'),t('Water point'),t('Date'),t('Status'),t('Planned households'),t('Actual households'),t('Litres distributed'),t('Completion %')],...report.map(r=>[r.community,r.groupName,r.waterPoint,timeLabel(r.startsAt),t(r.status),r.plannedHouseholds,r.actualHouseholds,r.distributedLitres,r.completionPercentage])];const csv=rows.map(r=>r.map(x=>`"${String(x??'').replaceAll('"','""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='wollo-water-distribution-report.csv';a.click();URL.revokeObjectURL(a.href);toast(t('Distribution report exported.'))}catch(e){toast(e.message)}}
