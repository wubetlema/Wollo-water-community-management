// notifications feature UI and workflows.
// All notification content (title, body) is user-supplied and must never
// be injected as raw HTML. This module uses DOM APIs exclusively.

async function showNotifications() {
  const backdrop = document.getElementById('modalBackdrop');
  const fieldsContainer = document.getElementById('modalFields');

  // Show loading state immediately so the user sees feedback.
  document.getElementById('modalEyebrow').textContent = t('ACCOUNT UPDATES');
  document.getElementById('modalTitle').textContent = t('Notifications');
  fieldsContainer.innerHTML = '';
  fieldsContainer.append(DomUtils.buildLoadingState(t('Loading notifications…')));
  document.getElementById('submitModal').hidden = true;
  document.getElementById('modalForm').onsubmit = e => e.preventDefault();
  backdrop.classList.add('open');

  try {
    const result = await apiRequest('/notifications');
    data.notifications = result.notifications || [];

    fieldsContainer.innerHTML = '';

    if (!data.notifications.length) {
      DomUtils.renderEmptyState(
        fieldsContainer,
        t('No notifications yet'),
        t('Updates about your reports and maintenance requests will appear here.')
      );
    } else {
      const list = DomUtils.createEl('div', { attrs: { role: 'list' } });

      for (const notification of data.notifications) {
        // buildNotificationCard uses DOM APIs — no innerHTML, no escaping needed.
        const card = DomUtils.buildNotificationCard(notification, async (n) => {
          try {
            await apiRequest(`/notifications/${n.id}/read`, { method: 'PATCH', body: {} });
            await showNotifications();
          } catch (error) {
            toast(error.message);
          }
        });
        card.setAttribute('role', 'listitem');
        list.append(card);
      }

      fieldsContainer.append(list);
    }

    translateDom(backdrop);
  } catch (error) {
    // Show error inline rather than hiding the modal — user can retry.
    fieldsContainer.innerHTML = '';
    const msg = DomUtils.createEl('p', {
      className: 'auth-copy',
      text: error.message || t('The server is unavailable. Check that the backend is running, then retry.')
    });
    const retry = DomUtils.createEl('button', {
      className: 'button primary auth-submit',
      text: t('Retry'),
      attrs: { type: 'button' }
    });
    retry.addEventListener('click', showNotifications);
    fieldsContainer.append(msg, retry);
  }
}
