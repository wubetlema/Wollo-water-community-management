// utilities feature UI and workflows.
function editProfile() {
  openModal('Update your profile', field('Full name','fullName','text',null,true,currentUser.fullName) + field('Phone','phone','tel',null,true,currentUser.phone||'',false), async o=>{
    const {user}=await apiRequest('/auth/me',{method:'PATCH',body:{fullName:o.fullName,phone:o.phone||null}}); currentUser={...currentUser,...user}; render();
  },'MY ACCOUNT');
  const action=document.createElement('button'); action.type='button'; action.className='text-link'; action.textContent='Change password'; action.addEventListener('click',changeOwnPassword); document.getElementById('modalFields').append(action);
  if (currentUser.role === 'ADMIN') { const recovery=document.createElement('button'); recovery.type='button'; recovery.className='text-link'; recovery.textContent='Generate recovery codes'; recovery.addEventListener('click',generateRecoveryCodes); document.getElementById('modalFields').append(recovery); }
  const sessionsBtn=document.createElement('button'); sessionsBtn.type='button'; sessionsBtn.className='text-link'; sessionsBtn.textContent='Manage active sessions'; sessionsBtn.addEventListener('click',showSessions); document.getElementById('modalFields').append(sessionsBtn);
}

async function showSessions() {
  try {
    const { sessions } = await apiRequest('/auth/sessions');
    const rows = sessions.map(s => `<article class="panel page-panel"><b>${s.current ? esc(t('This device (current session)')) : esc(t('Other session'))}</b><p>${esc(s.ipAddress || '—')}</p><small>${esc(new Date(s.lastSeenAt || s.createdAt).toLocaleString())}</small><small class="table-description">${esc(s.userAgent || '')}</small>${s.current ? '' : `<button class="text-link reject-link" data-revoke-session="${esc(s.id)}">${esc(t('Revoke'))}</button>`}</article>`).join('') || '<p>No active sessions.</p>';
    document.getElementById('modalEyebrow').textContent = t('ACCOUNT SECURITY');
    document.getElementById('modalTitle').textContent = t('Active sessions');
    document.getElementById('modalFields').innerHTML = `<p>${esc(t('Each sign-in creates a session. Revoke any session you do not recognise.'))}</p>${rows}`;
    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = e => e.preventDefault();
    document.getElementById('modalBackdrop').classList.add('open');
    document.querySelectorAll('[data-revoke-session]').forEach(btn => btn.addEventListener('click', async () => {
      if (!confirm(t('Revoke this session?'))) return;
      try { await apiRequest(`/auth/sessions/${btn.dataset.revokeSession}`, { method: 'DELETE' }); toast(t('Session revoked.')); showSessions(); }
      catch (error) { toast(error.message); }
    }));
    translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

async function generateRecoveryCodes() {
  try {
    const { recoveryCodes } = await apiRequest('/auth/me/recovery-codes', { method: 'POST', body: {} });
    document.getElementById('modalEyebrow').textContent = t('ACCOUNT SECURITY');
    document.getElementById('modalTitle').textContent = t('Recovery codes');
    document.getElementById('modalFields').innerHTML = `<p>${esc(t('Store these codes securely. Each works once for administrator recovery. They are shown only now.'))}</p><ul class="help-centre">${recoveryCodes.map(c => `<li><code>${esc(c)}</code></li>`).join('')}</ul>`;
    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = e => e.preventDefault();
    translateDom(document.getElementById('modalBackdrop'));
  } catch (error) { toast(error.message); }
}

function changeOwnPassword(){
  openModal('Change password',field('Current password','currentPassword','password',null,true)+field('New password (12+ characters)','newPassword','password',null,true),async()=>{},'ACCOUNT SECURITY');
  const form=document.getElementById('modalForm');
  form.onsubmit=async e=>{e.preventDefault();const submit=document.getElementById('submitModal');submit.disabled=true;try{const body=Object.fromEntries(new FormData(form).entries());await apiRequest('/auth/me/password',{method:'POST',body});document.getElementById('modalBackdrop').classList.remove('open');if(currentUser?.id)clearOfflineSnapshot(currentUser.id).catch(()=>{});delete window.welloUserId;forecastSnapshot=null;mapPoints=[];currentUser=null;data=emptyData();authMode='login';render();toast('Password updated. Please sign in again.');}catch(error){toast(error.message);}finally{submit.disabled=false;}};
}

function exportCsv(kind) {
  const h=key=>t(key);
  const rows = kind === 'points' ? [[h('Name'), h('Location'), h('Type'), h('Status'), h('Latitude'), h('Longitude'), h('Water level'), h('Last updated')], ...data.points.map(p => [p.name, p.location, p.type, p.status, p.latitude, p.longitude, p.level, timeLabel(p.updatedAt)])] : kind === 'maintenance' ? [[h('Request'),h('Water point'),h('Assignee'),h('Priority'),h('Status'),h('Reported'),h('Resolved')], ...data.maintenance.map(m=>[m.title,m.point,m.assignee,m.priority,m.status,timeLabel(m.createdAt),timeLabel(m.resolvedAt)])] : kind === 'reports' ? [[h('Report'),h('Type'),h('Priority'),h('Community/reporter'),h('Assigned to'),h('Response minutes'),h('Status'),h('Received')], ...data.reports.map(r=>[r.title,r.type,r.priority,r.community,r.assignedTo,r.responseTimeMinutes,r.status,timeLabel(r.createdAt)])] : [[h('Date'),h('Time'),h('Water point'),h('Community/group'),h('Planned households'),h('Status')], ...data.schedules.map(s => [dateStamp(s.startsAt), scheduleTime(s), s.point, s.group, s.households, s.status])];
  const csv = rows.map(r => r.map(x => `"${String(x).replaceAll('"', '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `wollo-water-${kind}.csv`; a.click(); URL.revokeObjectURL(a.href); toast('CSV export is ready.');
}
