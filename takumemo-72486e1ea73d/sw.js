// 電波の無い店でも開けるようにする。つながる時は常に新しい版を取り、取れない時だけ控えを出す
const CACHE = 'poker-log';
const FILES = ['./', './core.js', './made.js', './tendency.js', './range.js', './store.js', './baseline.js', './baseline-mtt.js', './app.js', './equity.js', './equity-worker.js', './equity-view.js', './baseline-view.js', './words.js', './style.css', './equity.css', './manifest.webmanifest', './icon.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { signal: AbortSignal.timeout(3000) });
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
