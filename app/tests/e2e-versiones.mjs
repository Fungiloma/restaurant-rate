// Varias versiones publicadas seguidas, con la red cortada a medias, muy lenta o sin red. Uso: npm run build && node tests/e2e-versiones.mjs
// Cada versión es dist/ con otro nombre de JS. OLD=<carpeta> usa como primera un dist/ de verdad de una versión anterior.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname } from 'node:path';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const root = mkdtempSync(`${tmpdir()}/versiones-`), here = (f) => new URL(f, import.meta.url).pathname;
function publish(n, template) {
  const dir = `${root}/${n}`;
  if (n === 'vieja' && process.env.OLD) cpSync(process.env.OLD, dir, { recursive: true });
  else cpSync(here('../dist'), dir, { recursive: true });
  const js = readdirSync(`${dir}/assets`).find((f) => f.endsWith('.js')), html = readFileSync(`${dir}/index.html`, 'utf8');
  renameSync(`${dir}/assets/${js}`, `${dir}/assets/index-${n}.js`);
  writeFileSync(`${dir}/assets/index-${n}.js`, `${readFileSync(`${dir}/assets/index-${n}.js`, 'utf8')};globalThis.version='${n}';`);
  writeFileSync(`${dir}/index.html`, html.replace(js, `index-${n}.js`).replace('<head>', `<head><meta name="v" content="${n}">`));
  execFileSync('node', [here('../scripts/build-sw.mjs'), dir, ...(template ? [template] : [])]);
}
for (const n of ['1', '2', '3', '4', '5']) publish(n);
publish('vieja', here('sw-antiguo.js'));

/** `cut`: lo que no llega. `slow`: milisegundos que tarda cada fichero. `live`: la versión publicada. */
let live = '1', cut = null, slow = 0, asked = [];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const group = { group: { id: 'fundadores', name: 'Los martes', isPublic: true, role: 'member' }, people: [{ id: 'a', name: 'Ana', linked: true, isMe: true, active: true }], visits: [] };
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  asked.push(pathname);
  if (cut?.test(pathname)) return req.socket.destroy();
  if (pathname === '/api/me') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { id: 'u', name: 'Ana', email: 'ana@example.com' }, groups: [{ id: 'fundadores', name: 'Los martes', isPublic: true, role: 'member' }], devLogin: false }));
  if (pathname.startsWith('/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(group));
  const dir = `${root}/${live}`;
  if (slow) await new Promise((ok) => setTimeout(ok, slow));
  for (const f of [pathname, `${pathname}.html`, ...(pathname.startsWith('/assets/') ? [] : ['/index.html'])]) {
    try { const body = readFileSync(dir + f); return res.writeHead(200, { 'content-type': TYPES[extname(f)], 'cache-control': f.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' }).end(body); } catch { /* el siguiente */ }
  }
  res.writeHead(404, { 'cache-control': 'no-store' }).end();
});
await new Promise((ok) => server.listen(0, ok));
const BASE = `http://localhost:${server.address().port}`, browser = await chromium.launch(), problems = [];

const phone = async () => {
  live = '1'; cut = null; slow = 0;
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.setDefaultTimeout(10_000);
  return page;
};
/** La versión que se ve. El HTML y el JS tienen que ser de la misma. */
const version = async (page) => { await page.waitForSelector('.tabs, .rate'); const v = await page.evaluate(() => [document.querySelector('[name=v]').content, globalThis.version]); assert.equal(v[0], v[1], 'HTML y JS de la misma versión'); return v[0]; };
const settled = (page) => page.evaluate(async () => {
  const r = await navigator.serviceWorker.ready, w = r.installing ?? r.waiting;
  await r.update().catch(() => {});
  const next = r.installing ?? r.waiting ?? w;
  if (next) await new Promise((ok) => { const f = () => { if (['activated', 'redundant'].includes(next.state)) ok(); }; next.addEventListener('statechange', f); f(); });
});
const ready = async (page, path = '/') => { await page.goto(BASE + path); await page.waitForFunction(() => navigator.serviceWorker.controller); await settled(page); };
const step = async (name, f) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; const t = Date.now(); await f(); console.log(`✓ ${name} (${Date.now() - t} ms)`); };
/** Como si se dejara la app en segundo plano o se volviera a ella. */
const hide = (page, hidden) => page.evaluate((hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, value: hidden }); Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);

try {
  await step('mientras la versión nueva no llega entera se abre la guardada; cuando llega, la nueva', async () => {
    const page = await phone(); await ready(page);
    live = '2'; cut = /^\/assets\//;
    for (let i = 0; i < 3; i++) { await page.goto(BASE); assert.equal(await version(page), '1'); await settled(page); }
    // Falla lo último de la lista: tampoco vale a medias.
    cut = /privacidad$/; await page.goto(BASE); assert.equal(await version(page), '1'); await settled(page);
    cut = null; await page.goto(BASE); await settled(page); await page.goto(BASE); assert.equal(await version(page), '2');
    await page.context().close();
  });

  await step('con la red muy lenta o sin red se abre al momento y no se mezclan versiones', async () => {
    const page = await phone(); await ready(page);
    live = '2'; slow = 1500;
    const t = Date.now(); await page.goto(BASE); assert.equal(await version(page), '1'); assert.ok(Date.now() - t < 1200, 'no espera a la red');
    // Se publica otra mientras se descarga la anterior.
    await page.waitForTimeout(700); live = '3'; await settled(page); slow = 0;
    await page.goto(BASE); assert.ok(['1', '2', '3'].includes(await version(page)));
    await settled(page); await page.goto(BASE); assert.equal(await version(page), '3');
    await page.context().setOffline(true); await page.goto(`${BASE}/ranking?x=1`); assert.equal(await version(page), '3');
    await page.goto(`${BASE}/privacidad`); await page.waitForSelector('h1 >> text=Privacidad');
    await page.context().setOffline(false); await page.context().close();
  });

  await step('de cada versión solo se baja lo que cambia, y no se acumulan copias', async () => {
    const page = await phone(); await ready(page);
    for (const n of ['2', '3', '4', '5']) {
      asked = []; live = n; await settled(page);
      assert.deepEqual(asked.filter((p) => p.startsWith('/assets/')), [`/assets/index-${n}.js`]);
      await page.goto(BASE); assert.equal(await version(page), n);
    }
    assert.equal((await page.evaluate(() => caches.keys())).length, 2);
    await page.context().close();
  });

  await step('una pantalla abierta a medio cargar encuentra sus ficheros aunque ya haya otra versión', async () => {
    const page = await phone(); await ready(page);
    live = '2'; await settled(page);
    assert.equal(await page.evaluate(() => fetch('/assets/index-1.js', { cache: 'reload' }).then((r) => r.status)), 200);
    await page.context().close();
  });

  await step('con la app abierta cambia al pasar a segundo plano, pero nunca a quien está puntuando', async () => {
    const page = await phone(); await ready(page);
    await page.click('[aria-label="Puntuar un restaurante"]'); await page.fill('text=Nombre >> input', 'Casa Versión');
    live = '2'; await hide(page, false); await settled(page);
    await hide(page, true); await page.waitForTimeout(400);
    assert.equal(await version(page), '1'); assert.equal(await page.inputValue('text=Nombre >> input'), 'Casa Versión');
    await hide(page, false); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    assert.equal(await version(page), '1');
    await hide(page, true); await page.waitForFunction(() => globalThis.version === '2');
    await page.click('text=Continuar'); assert.equal(await page.inputValue('text=Nombre >> input'), 'Casa Versión');
    await page.context().close();
  });

  await step('desde el service worker antiguo se pasa al nuevo sin perder nada', async () => {
    const page = await phone(); live = 'vieja'; await ready(page);
    await page.click('[aria-label="Puntuar un restaurante"]'); await page.fill('text=Nombre >> input', 'Casa Antigua'); await page.goto(BASE);
    // El antiguo pide el HTML a la red: si justo entonces no llega el JS, lo dice en vez de quedarse en blanco, y con red se arregla solo.
    live = '2'; cut = /^\/assets\//; await page.goto(BASE); await page.waitForSelector('text=vuelve a abrirla'); assert.equal(await page.isVisible('.waiting'), true);
    cut = null; await page.goto(BASE); assert.equal(await version(page), '2'); await settled(page);
    assert.equal((await page.evaluate(() => caches.keys())).length, 2);
    live = '3'; cut = /^\/assets\//; await page.goto(BASE); assert.equal(await version(page), '2');
    await page.click('text=Continuar'); assert.equal(await page.inputValue('text=Nombre >> input'), 'Casa Antigua');
    await page.context().close();
  });
  await step('sin lo que falta en un iPhone con iOS 15.4 la app arranca, carga y abre el formulario', async () => {
    const page = await phone();
    await page.addInitScript(() => {
      for (const k of ['timeout', 'any']) delete AbortSignal[k];
      for (const k of ['toSorted', 'toReversed', 'toSpliced', 'with', 'group']) delete Array.prototype[k];
      for (const [o, ks] of [[Object, ['groupBy']], [Map, ['groupBy']], [Promise, ['withResolvers', 'try']], [Set.prototype, ['union', 'intersection', 'difference']]]) for (const k of ks) delete o[k];
      for (const k of ['CloseWatcher', 'navigation', 'scheduler', 'requestIdleCallback']) delete globalThis[k];
    });
    await page.goto(BASE); await page.waitForSelector('text=Aún no hay restaurantes'); assert.equal(await page.locator('text=Sin conexión').count(), 0);
    await page.click('[aria-label="Puntuar un restaurante"]'); await page.waitForSelector('.rate');
    await page.context().close();
  });

  // El ensayo usa la v3 de verdad, la de la raíz. El día en que se sustituya ya no estará ahí, y no habrá nada que ensayar.
  const v3 = (f) => readFileSync(here(`../../${f}`)), swapped = (f) => readFileSync(here(`../old-address/${f}`));
  if (/rater-v\d+'/.test(v3('sw.js'))) await step('día del cambio: quien ya usa la v3 llega a la página nueva, conserva lo guardado y puede descargarlo', async () => {
    let changed = [];
    const pages = createServer((req, res) => {
      const f = new URL(req.url, 'http://x').pathname.replace(/^\/restaurant-rate\//, '') || 'index.html';
      try { const body = changed.includes(f) ? swapped(f) : v3(f); res.writeHead(200, { 'content-type': TYPES[extname(f)], 'cache-control': 'max-age=600' }).end(body); } catch { res.writeHead(404).end(); }
    });
    await new Promise((ok) => pages.listen(0, ok));
    const old = `http://localhost:${pages.address().port}/restaurant-rate/`, ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), left = [];
    // Todo lo de fuera, cortado: ni Firebase ni la app nueva.
    await ctx.route((u) => u.hostname !== 'localhost', (r) => { if (r.request().isNavigationRequest()) left.push(r.request().url()); return r.abort(); });
    const page = await ctx.newPage(), isOld = (p) => p.evaluate(() => typeof buildDetail === 'function'), title = 'h1 >> text=Restaurant Rater ha cambiado de dirección';
    page.setDefaultTimeout(10_000);
    await page.goto(`${old}index.html`); await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.evaluate(async () => {
      await caches.open('otra-app'); localStorage.setItem('rater-ever-synced', '1'); localStorage.setItem('rater-auth', '1');
      const ids = ['c-zoe', 'c-ana']; await DB.put('people', { id: ids[0], name: 'Zoe', createdAt: 1 }); await DB.put('people', { id: ids[1], name: 'Ana', createdAt: 1 });
      await DB.put('visits', { id: 'v3-1', date: 1_700_000_000_000, restaurantName: 'Casa Vieja', category: 'Bar', city: 'Lugo', country: 'España', diners: ids, hasStarter: false, hasDessert: false, mainShared: false, starters: [], mains: [{ id: 'm1', name: 'Uno', scores: { 'c-ana': 9 } }, { id: 'm2', name: 'Dos', scores: { 'c-zoe': 7 } }], desserts: [], adjustments: {}, pricePerPerson: 12.5, note: 'á €' });
    });
    const stored = (p) => p.evaluate(async () => { const db = await new Promise((ok) => { const r = indexedDB.open('restaurant-rater'); r.onsuccess = () => ok(r.result); }), all = (s) => new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); }); const out = [{ ...localStorage }, db.version, await all('visits'), await all('people')]; db.close(); return out; });
    const before = await stored(page), two = await ctx.newPage();
    await two.goto(old); assert.ok(await isOld(two));
    // Cambiar solo index.html no llega: el service worker de la v3 sirve siempre lo guardado.
    changed = ['index.html']; await page.goto(`${old}index.html`); await page.waitForTimeout(500); assert.ok(await isOld(page));
    // Con los dos, basta abrirla: también cambian las demás pestañas.
    changed = ['index.html', 'sw.js']; await page.goto(`${old}index.html`).catch(() => {});
    for (const p of [page, two]) { await p.waitForSelector(title); await p.waitForSelector('text=queda 1 visita guardada'); }
    assert.equal(await page.getAttribute('a', 'href'), 'https://restaurant-rater.josbla-97.workers.dev');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('text=Descargar copia')]), copy = JSON.parse(readFileSync(await file.path(), 'utf8'));
    const { convert } = await import('../shared/legacy.ts'), [{ visit }] = convert({ people: Object.fromEntries(copy.people.map((p) => [p.id, p])), visits: Object.fromEntries(copy.visits.map((v) => [v.id, v])) });
    assert.deepEqual([visit.restaurant, visit.pricePerPerson, visit.mains.map((m) => [m.name, m.dinerId])], ['Casa Vieja', 12.5, [['Uno', 'c-ana'], ['Dos', 'c-zoe']]]);
    // Ni se ha ido sola ni ha tocado nada más que las cachés de la v3. Al volver a abrirla ya no hay nada en medio.
    assert.deepEqual([left, await stored(page), await page.evaluate(() => caches.keys()), await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))], [[], before, ['otra-app'], 0]);
    await two.close(); // La dirección con la que se instaló aún puede salir de la caché del navegador: también acaba en la nueva.
    for (const f of ['index.html', '?otra']) { await page.goto(old + f).catch(() => {}); await page.waitForSelector(title); }
    await page.waitForSelector('text=Descargar copia');
    await page.evaluate(axe); assert.deepEqual((await page.evaluate(() => globalThis.axe.run(document))).violations.map((v) => v.id), []);
    // Quien no tiene nada guardado pasa directo, y sin crearle la base de la v3.
    const fresh = await (await browser.newContext()).newPage(), gone = [];
    await fresh.context().route((u) => u.hostname !== 'localhost', (r) => { gone.push(r.request().url()); return r.fulfill({ body: 'nueva' }); });
    await fresh.goto(old); await fresh.waitForURL('https://restaurant-rater.josbla-97.workers.dev/'); assert.equal(gone.length, 1);
    await fresh.goto(`${old}sw.js`); assert.deepEqual(await fresh.evaluate(() => indexedDB.databases()), []);
    await fresh.context().close(); await ctx.close(); pages.closeAllConnections(); pages.close();
  });
  assert.deepEqual([...new Set(problems)], []);
} finally { await browser.close(); server.closeAllConnections(); server.close(); rmSync(root, { recursive: true, force: true }); }
