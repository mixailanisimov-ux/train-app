const prefix = 'moi-trenirovki:' + self.registration.scope + ':';
const cacheName = prefix + '__BUILD_ID__';
const urls = __PRECACHE__;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })))));
});
self.addEventListener('message', event => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const previous = keys.filter(key => key.startsWith(prefix) && key !== cacheName);
    const current = await caches.open(cacheName);
    for (const key of previous) {
      const cache = await caches.open(key);
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname.startsWith(new URL('ocr/', self.registration.scope).pathname) &&
            !(await current.match(request))) {
          const response = await cache.match(request);
          if (response) await current.put(request, response);
        }
      }
    }
    // Keep the preceding shell for other tabs that haven't reloaded yet.
    await Promise.all(previous.slice(0, -1).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path === 'sw.js' || path.startsWith('docs/screenshots/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (path === 'manifest.webmanifest' || path.startsWith('data/')) {
      try {
        const response = await fetch(request, { cache: path === 'manifest.webmanifest' ? 'no-cache' : request.cache, signal: AbortSignal.timeout(3000) });
        if (response.ok) {
          await cache.put(request, response.clone()).catch(() => {});
          return response;
        }
        if (response.status === 404) return response;
      } catch { /* use offline data */ }
      return await cache.match(request) ?? Response.error();
    }
    if (request.mode === 'navigate') return await cache.match('./') ?? fetch(request);
    const known = await cache.match(request);
    if (known) return known;
    if (path.startsWith('ocr/')) {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    }
    return await caches.match(request) ?? fetch(request);
  })());
});
