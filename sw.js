const CACHE = 'rs3-wealth-standalone-v105';
const FILES = ['./', './index.html', './style.css?v=102', './app.js?v=105', './shared-dialog.js?v=96', './app-updates.js?v=55', './portfolio.js?v=105', './portfolio-storage.js?v=105', './backup-autosave.js?v=103', './backup-controls.js?v=93', './onedrive-auth.js?v=93', './onedrive-provider.js?v=99', './cloud-backup.js?v=101', './onedrive-backup.js?v=104', './vendor/msal-browser.js', './example-portfolio.json', './manifest.webmanifest', './screenshots/desktop.png', './screenshots/mobile.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE)
  .then(cache => cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' }))))
  .then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(key => key.startsWith('rs3-wealth-') && key !== CACHE).map(key => caches.delete(key))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Never intercept OAuth callbacks, their bridge, or cross-origin Graph/auth requests.
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') ||
      url.pathname.endsWith('/redirect.html') || url.pathname.endsWith('/vendor/msal-redirect.js')) return;
  event.respondWith(fetch(event.request, event.request.mode === 'navigate' ? { cache: 'no-cache' } : undefined)
    .catch(() => caches.match(event.request).then(response => response ||
      (event.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
