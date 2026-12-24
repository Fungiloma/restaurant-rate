// El service worker que se publicó con 9df2cbf: hay móviles que todavía lo tienen. Solo lo usa tests/e2e-versiones.mjs.
const PREFIX = 'restaurant-rater-';
const CACHE = PREFIX + '__VERSION__';
const FILES = __FILES__;
const WAIT = 3000;

self.addEventListener('install', (e) => {
  // cache: 'reload' evita precargar una copia vieja de la caché HTTP.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Solo las cachés propias: el origen puede compartirse con otras apps.
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /^\/(api|auth)\//.test(url.pathname)) return;
  if (e.request.mode === 'navigate') {
    // Primero la red, para que lleguen las actualizaciones; si no responde pronto, la copia guardada.
    e.respondWith(Promise.race([fetch(e.request), new Promise((_, no) => setTimeout(no, WAIT))])
      .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? (await caches.match('/')) ?? fetch(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
});
