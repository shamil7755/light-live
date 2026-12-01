const CACHE = 'lightlive-v10';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'ticker.js', 'extra.js', 'signals.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const FONTS = ['lighthouses.json',"fonts/amatic.woff2","fonts/balsam.woff2","fonts/bubbles.woff2","fonts/caveat.woff2","fonts/comfort.woff2","fonts/dela.woff2","fonts/glitch.woff2","fonts/handjet.woff2","fonts/jbmono.woff2","fonts/kelly.woff2","fonts/lobster.woff2","fonts/marck.woff2","fonts/monts.woff2","fonts/neucha.woff2","fonts/oswald.woff2","fonts/pacifico.woff2","fonts/playfair.woff2","fonts/press.woff2","fonts/rubik.woff2","fonts/rubmono.woff2","fonts/ruslan.woff2","fonts/russo.woff2","fonts/seymour.woff2","fonts/slab.woff2","fonts/sofiaxc.woff2","fonts/stalin.woff2","fonts/tektur.woff2","fonts/unbound.woff2","fonts/vibes.woff2","fonts/wet.woff2","fonts/yeseva.woff2"];
self.addEventListener('install', e => {
  // приложение — обязательно; шрифты — по возможности, их сбой не должен мешать обновлению
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))).then(() => Promise.allSettled(FONTS.map(f => c.add(f))))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const font = e.request.url.includes('/fonts/');
  // сверяемся с сервером, а не с кэшем браузера: иначе после обновления 10 минут могли бы смешаться новая страница и старый скрипт
  let q = e.request; try { if (!font) q = new Request(e.request, { cache: 'no-cache' }); } catch {}
  const net = () => fetch(q).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; });
  const old = () => caches.match(e.request, { ignoreSearch: true });
  // шрифты не меняются — сразу из кэша; остальное сначала из сети (чтобы приходили обновления), без сети — из кэша
  e.respondWith(font ? old().then(r => r || net()) : net().catch(old));
});
