// announcements feature UI and workflows.
function announcementsPage() { return `${pageHead('COMMUNITY UPDATES', 'Announcements', 'Updates published for your community.', `${userCanManage() ? '<button class="button primary" id="addAnnouncement"><span class="plus">＋</span> New announcement</button>' : ''}`)}<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">Recent announcements</h2><p class="panel-subtitle">Published by the water administration</p></div></div>${data.announcements.map(a => `<article class="notice-card"><div class="notice-icon">◌</div><div><h3>${esc(a.title)}</h3><p>${esc(a.body)}</p><small>${esc(a.by)} · ${esc(timeLabel(a.publishedAt))}</small></div><span class="pill">${esc(a.tag)}</span>${userCanManage() ? `<button class="text-link" data-action="edit-announcement" data-id="${a.id}">Edit</button>` : ''}</article>`).join('') || emptyState('No announcements yet', 'Published community updates will appear here.')}</section>`; }

function addAnnouncement(item = null) {
  const communityField = !item && currentUser.role === 'ADMIN' ? field('Community', 'communityId', null, data.communities.map(c => ({ value: String(c.id), label: c.name })), true) : '';
  const form = communityField + field('Announcement title', 'title', 'text', null, true, item?.title || '') + field('Category', 'category', null, ['Service update', 'Community update', 'Reminder'], false, item?.tag || 'Community update') + field('Message', 'body', 'textarea', null, true, item?.body || '');
  openModal(item ? 'Edit announcement' : 'Publish announcement', form, async o => {
    const body = { title: o.title, body: o.body, category: categoryEnum(o.category) };
    if (item) await apiRequest(`/announcements/${item.id}`, { method: 'PATCH', body });
    else { if (currentUser.role === 'ADMIN') body.communityId = Number(o.communityId); await apiRequest('/announcements', { method: 'POST', body }); }
  }, item ? 'UPDATE ANNOUNCEMENT' : 'COMMUNITY UPDATE');
}
