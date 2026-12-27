/* Приложение открывается сразу из сохранённой копии и не ждёт сети: фонарик нужен и там, где связь плохая.
   Новая версия скачивается целиком в фоне (install) и подменяет старую разом — файлы разных версий не смешиваются. */
const CACHE = 'lightlive-v12', ASSETS = 'lightlive-assets-1'; // ASSETS — шрифты и база маяков: не меняются, при обновлении не скачиваются заново
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'ticker.js', 'extra.js', 'concert.js', 'signals.js', 'preview.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const BIG = ['lighthouses.json', ...'amatic balsam bubbles caveat comfort dela glitch handjet jbmono kelly lobster marck monts neucha oswald pacifico playfair press rubik rubmono ruslan russo seymour slab sofiaxc stalin tektur unbound vibes wet yeseva'.split(' ').map(f => `fonts/${f}.woff2`)];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    await (await caches.open(CACHE)).addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // на этом же адресе живут другие сайты со своими кэшами — убираем только собственные старые
    for (const k of await caches.keys()) if (k.startsWith('lightlive-') && k !== CACHE && k !== ASSETS) await caches.delete(k);
    await self.clients.claim();
  })());
});
/* шрифты и маяки докачиваем, когда страница попросит: это не должно задерживать обновление */
self.addEventListener('message', e => {
  if (e.data !== 'assets') return;
  e.waitUntil((async () => { const c = await caches.open(ASSETS); for (const f of BIG) if (!(await c.match(f))) await c.add(f).catch(() => {}); })());
});
self.addEventListener('fetch', e => {
  const q = e.request, url = new URL(q.url);
  if (q.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const hit = await (await caches.open(CACHE)).match(q.mode === 'navigate' ? './' : q, { ignoreSearch: true }) || await (await caches.open(ASSETS)).match(q, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(q);
    if (r.ok && /\/fonts\/|lighthouses\.json$/.test(url.pathname)) { const copy = r.clone(); e.waitUntil(caches.open(ASSETS).then(c => c.put(q, copy))); }
    return r;
  })());
});
