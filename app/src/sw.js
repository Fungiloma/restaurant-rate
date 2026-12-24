// Plantilla: scripts/build-sw.mjs rellena la versión y los ficheros.
const PREFIX = 'restaurant-rater-';
const CACHE = PREFIX + '__VERSION__';
const FILES = __FILES__;
/** Llevan su contenido en el nombre: sirve la copia de cualquier versión. */
const ASSET = /^\/assets\//;

// La app se abre siempre de la copia guardada, HTML y JS de la misma versión. La nueva la sustituye cuando este service worker termina de instalarse,
// que es cuando ya está entera. Si algo no llega, el navegador lo descarta, sigue el anterior y lo vuelve a intentar.
async function install() {
  const cache = await caches.open(CACHE), keep = async (f) => {
    if (ASSET.test(f)) {
      const have = await caches.match(f);
      if (have) return cache.put(f, have);
    }
    // cache: 'reload' evita guardar una copia vieja de la caché HTTP.
    const r = await fetch(new Request(f, { cache: 'reload' }));
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return cache.put(f, r);
  };
  await Promise.all(FILES.map(keep));
  // Si se publica otra versión a media descarga, el HTML puede ser de esa.
  const html = await (await cache.match('/')).text();
  if (!FILES.every((f) => !/\.(js|css)$/.test(f) || !ASSET.test(f) || html.includes(f))) throw new Error('HTML de otra versión');
  await self.skipWaiting();
}
/** Se queda la última versión completa anterior: puede haber una pantalla suya a medio cargar. Las cachés que no son de esta app no se tocan. */
async function clean() {
  const old = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE), whole = [];
  for (const k of old) if (await (await caches.open(k)).match('/')) whole.push(k);
  await Promise.all(old.filter((k) => k !== whole.at(-1)).map((k) => caches.delete(k)));
  await self.clients.claim();
}
async function answer(request) {
  const own = await caches.open(CACHE), { pathname } = new URL(request.url);
  const hit = request.mode === 'navigate' ? await own.match(request, { ignoreSearch: true }) ?? await own.match('/') : ASSET.test(pathname) ? await caches.match(request) : await own.match(request);
  return hit ?? fetch(request);
}

self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => e.waitUntil(clean()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /^\/(api|auth)\//.test(url.pathname)) return;
  e.respondWith(answer(e.request));
});
