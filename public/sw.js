const CACHE = 'rs3-wealth-standalone-__VERSION__';
const FILES = __PRECACHE__;
const PRECACHED = new Set(
  FILES.map((path) => new URL(path, self.registration.scope).href),
);
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))),
      )
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('rs3-wealth-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never intercept OAuth callbacks, their bridge, or cross-origin Graph/auth requests.
  if (
    event.request.method !== 'GET' ||
    url.origin !== location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.endsWith('/redirect.html') ||
    url.pathname.endsWith('/vendor/msal-redirect.js') ||
    (event.request.mode !== 'navigate' && !PRECACHED.has(url.href))
  )
    return;
  event.respondWith(
    fetch(
      event.request,
      event.request.mode === 'navigate' ? { cache: 'no-cache' } : undefined,
    ).catch(() =>
      caches.match(event.request).then(async (response) => {
        if (response) return response;
        if (event.request.mode === 'navigate') return caches.match('./');
        throw new Error('No cached response is available.');
      }),
    ),
  );
});
