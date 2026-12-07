// app.js — Application entry point. Bootstraps state and navigation modules.
window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('languageToggle').addEventListener('click', e => {
    amharic = !amharic;
    localStorage.setItem('wello-language', amharic ? 'am' : 'en');
    document.documentElement.lang = amharic ? 'am' : 'en';
    document.body.dir = 'ltr';
    e.currentTarget.textContent = amharic ? 'EN' : 'አማ';
    e.currentTarget.setAttribute('aria-label', t('Change language'));
    render();
    if (document.getElementById('modalBackdrop').classList.contains('open')) translateDom(document.getElementById('modalBackdrop'));
    toast(amharic ? 'Language changed to Amharic' : 'Language changed to English');
  });
  document.getElementById('logoutBtn').addEventListener('click', logout);
  document.querySelectorAll('.nav-item').forEach(b => b.addEventListener('click', () => {
    go(b.dataset.page);
    // Also clear mobile-nav state when any nav item is activated.
    document.getElementById('sidebar').classList.remove('open');
    document.body.classList.remove('sidebar-open');
    document.getElementById('mobileMenu')?.setAttribute('aria-expanded', 'false');
  }));
  document.getElementById('mobileMenu').addEventListener('click', e => {
    const open = document.getElementById('sidebar').classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
    // Apply body class so CSS can dim content area and trap pointer events.
    document.body.classList.toggle('sidebar-open', open);
    // Move focus into the sidebar when it opens so keyboard users can navigate it.
    if (open) {
      const firstNav = document.querySelector('#sidebar .nav-item:not([tabindex="-1"])');
      if (firstNav) firstNav.focus();
    }
  });
  document.getElementById('closeModal').addEventListener('click', () => document.getElementById('modalBackdrop').classList.remove('open'));
  document.getElementById('cancelModal').addEventListener('click', () => document.getElementById('modalBackdrop').classList.remove('open'));
  document.getElementById('modalBackdrop').addEventListener('click', e => { if (e.target.id === 'modalBackdrop') e.currentTarget.classList.remove('open'); });
  // Close mobile nav on Escape key.
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById('sidebar').classList.contains('open')) {
      document.getElementById('sidebar').classList.remove('open');
      document.body.classList.remove('sidebar-open');
      document.getElementById('mobileMenu')?.setAttribute('aria-expanded', 'false');
      document.getElementById('mobileMenu')?.focus();
    }
  });
  document.getElementById('notificationsBtn').addEventListener('click', showNotifications);
  document.getElementById('profileBtn').addEventListener('click', editProfile);
  document.getElementById('helpBtn').addEventListener('click', showHelpCentre);
  window.addEventListener('wello-session-expired', () => {
    if (currentUser?.id) clearOfflineSnapshot(currentUser.id).catch(() => { });
    purgeApiCaches();
    forecastSnapshot = null; mapPoints = []; delete window.welloUserId;
    currentUser = null; data = emptyData(); authMode = 'login';
    render(); toast('Your session expired. Please sign in again.');
  });
});
