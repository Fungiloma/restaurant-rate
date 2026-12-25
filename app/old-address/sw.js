// Sustituye al sw.js de la v3 el día del cambio. Aquel sirve siempre lo guardado, así que solo este fichero llega a los móviles que ya la usan.
// Borra las cachés de la v3, se da de baja y lleva las pestañas abiertas a la página nueva. No toca localStorage ni IndexedDB: ahí están las visitas.
const V3 = /^rater-v\d+$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  await Promise.all((await caches.keys()).filter((k) => V3.test(k)).map((k) => caches.delete(k)));
  await self.clients.claim();
  const tabs = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  // Con otra dirección, para no recibir la página antigua de la caché del navegador, que GitHub Pages deja valer diez minutos.
  // No se espera a que carguen: el navegador podría esperar a su vez a que esto termine.
  for (const tab of tabs) tab.navigate(new URL('./?nueva', self.registration.scope).href).catch(() => {});
})()));
