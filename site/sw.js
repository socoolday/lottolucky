// 온라인이면 항상 새 파일을 받고, 오프라인이면 마지막으로 받은 파일을 쓴다.
const CACHE = 'lotto';
const FILES = ['./', 'style.css', 'app.js', 'lotto.js', 'data/draws.json', 'vendor/jsQR.js', 'manifest.webmanifest', 'icons/192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request.url, { cache: 'no-cache' });
      if (res.ok) e.waitUntil(cache.put(e.request.url, res.clone()));
      return res;
    } catch {
      return (await cache.match(e.request.url, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
