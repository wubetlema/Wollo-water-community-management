const CACHE_NAME = 'wollo-shell-v5';
const API_CACHE_NAME = 'wollo-api-v5';
const SHELL = ['/', '/styles.css', '/app.js', '/manifest.webmanifest', '/wollo-icon.svg', '/wollo-icon-192.png', '/wollo-icon-512.png', ...[
  'api', 'charts', 'translations', 'validation', 'auth', 'dashboard', 'water-points',
  'schedules', 'reports', 'maintenance', 'announcements', 'inspections', 'notifications',
  'admin', 'admin-settings', 'utilities', 'offline', 'gis', 'forecast', 'inventory',
  'dom-utils', 'app-state', 'app-nav', 'feedback', 'households', 'backup',
  'audit-dashboard', 'water-quality-trends', 'technician-performance', 'help', 'modules',
  'qrcode.min'
].map(name => `/js/${name}.js`)];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  // Drop every previously cached API response and stale shell cache on upgrade.
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  // Frontend asks the worker to purge cached API data on logout / account switch.
  if (event.data && event.data.type === 'WELLO_CLEAR_API_CACHE') {
    event.waitUntil(caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith('wollo-api')).map(key => caches.delete(key))
    )));
  }
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== 'GET') return;

  // SECURITY: never cache authenticated /api responses. They may contain private
  // community data and must not leak across sessions or be served while offline.
  // Offline reads use the encrypted local snapshot, not the HTTP cache.
  if (url.pathname.startsWith('/api/')) return;

  // Only static shell assets are cached (network-first, cache fallback).
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
    return response;
  }).catch(async () => (await caches.match(event.request)) || Response.error()));
});