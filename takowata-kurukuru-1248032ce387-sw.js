// 電波が弱くても開き直せるように、ゲームの1枚だけを控えておく
const NAME = 'takowata-1248032ce387';
const PAGE = self.registration.scope;
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.add(PAGE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(caches.open(NAME).then(async c => {
    // 控えをすぐ出し、新しい版は裏で取りに行く（次に開いたとき反映）
    const fresh = fetch(e.request).then(r => { if (r.ok) c.put(PAGE, r.clone()); return r; });
    const hit = await c.match(PAGE);
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  }));
});
