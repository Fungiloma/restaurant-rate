// Recorrido completo en Chromium contra `wrangler dev` con datos inventados. Uso: npm run build && npm run e2e
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const PORT = process.env.PORT ?? '8799';
const BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(`${tmpdir()}/rater-`);
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const wrangler = (...a) => execFileSync('npx', ['wrangler', ...a, '--persist-to', dir], { env, stdio: 'pipe' });
const hash = (t) => createHash('sha256').update(t).digest('base64url');
writeFileSync(`${dir}/seed.sql`, readFileSync(new URL('seed.sql', import.meta.url), 'utf8').replace('HASH_ANA', hash('token-ana')).replace('HASH_BEA', hash('token-bea')));
wrangler('d1', 'migrations', 'apply', 'DB', '--local');
wrangler('d1', 'execute', 'DB', '--local', '--file', `${dir}/seed.sql`);
const server = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', dir, '--var', 'DEV_LOGIN:1'], { env, stdio: 'ignore', detached: true });
const browser = await chromium.launch();
const problems = [];

const device = async (colorScheme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', colorScheme, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET/.test(m.text())) problems.push(m.text()); });
  return page;
};
const a11y = async (page, where) => {
  await page.evaluate(axe);
  const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }));
  for (const v of violations) problems.push(`${where}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target).join(' ; ')}`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) problems.push(`${where}: desborda ${over}px`);
};
const login = (page, name, path = '/') => page.goto(`${BASE}/auth/dev?name=${name}&return=${encodeURIComponent(path)}`);
const step = async (name, f) => { const t = Date.now(); await f(); console.log(`✓ ${name} (${Date.now() - t} ms)`); };
const next = (page) => page.click('.rate-foot .primary');

try {
  for (let i = 0; i < 60 && !(await fetch(BASE).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 250));
  const guest = await device('dark'), ana = await device(), bea = await device();

  await step('invitado: ve el ranking de los fundadores y el detalle, sin ejecutar HTML', async () => {
    await guest.goto(BASE);
    await guest.click('text=Bar "El Ñu"');
    await guest.waitForSelector('text=<b>Volveremos</b>');
    assert.equal(await guest.textContent('.score.xl'), '8,00');
    assert.equal(await guest.locator('text=Editar visita').count(), 0);
    await a11y(guest, 'detalle oscuro');
    await guest.goBack();
    for (const t of ['Ranking', 'Grupo', 'Cuenta']) { await guest.click(`nav >> text=${t}`); await a11y(guest, `${t} oscuro`); }
    await guest.click('[aria-label="Puntuar un restaurante"]');
    await guest.waitForSelector('text=Continuar con Google');
  });

  await step('invitación: Ana administra y Bea es fundadora', async () => {
    await login(ana, 'Ana', '/unirse/token-ana');
    await a11y(ana, 'invitación');
    await ana.click('text=Unirme como Ana');
    await login(bea, 'Bea', '/unirse/token-bea');
    await bea.click('text=Unirme como Bea');
    await ana.waitForSelector('text=Bar "El Ñu"');
  });

  await step('reabrir una invitación ya usada en otro navegador permite entrar con la misma cuenta', async () => {
    const other = await device();
    await other.goto(`${BASE}/unirse/token-ana`);
    await other.waitForSelector('text=Si ya la usaste tú');
    await other.fill('.signin [name=name]', 'Ana');
    await other.click('.signin >> text=Entrar');
    await other.waitForSelector('text=Ya estás en este grupo');
    await other.click('text=Entrar');
    await other.waitForSelector('.diary');
    await other.context().close();
  });

  await step('puntuar sin conexión, recargar a medias y subir al volver', async () => {
    await ana.evaluate(() => navigator.serviceWorker.ready);
    await ana.waitForFunction(() => navigator.serviceWorker.controller);
    await ana.context().setOffline(true);
    await ana.click('[aria-label="Puntuar un restaurante"]');
    await a11y(ana, 'puntuar 1');
    await next(ana);
    await ana.waitForSelector('text=Falta el nombre');
    await ana.fill('text=Nombre >> input', 'Casa Prueba');
    await ana.selectOption('text=Cocina >> select', 'Española');
    await ana.fill('text=Ciudad >> input', 'Valencia');
    await ana.fill('text=País >> input', 'España');
    await next(ana);
    await ana.click('.chip >> text=Ana'); await ana.click('.chip >> text=Carlos');
    await a11y(ana, 'puntuar 2');
    await ana.reload();
    await ana.waitForSelector('text=2 comensales');
    await next(ana);
    // Cambiar de opción no borra lo escrito.
    await ana.fill('[aria-label="Nombre del plato"]', 'Croquetas');
    await ana.locator('input[type=range]').first().fill('8');
    await ana.click('text=Sin entrantes'); await ana.click('text=Con entrantes');
    assert.equal(await ana.inputValue('[aria-label="Nombre del plato"]'), 'Croquetas');
    assert.equal(await ana.locator('input[type=range]').first().inputValue(), '8');
    await ana.click('text=Sin entrantes');
    await next(ana);
    await ana.locator('[aria-label="Nombre del plato"]').first().fill('Paella');
    await ana.click('text=Para compartir');
    assert.equal(await ana.locator('[aria-label="Nombre del plato"]').first().inputValue(), 'Paella');
    await ana.click('text=Uno cada uno');
    assert.equal(await ana.locator('[aria-label="Nombre del plato"]').first().inputValue(), 'Paella');
    await ana.locator('[aria-label="Nombre del plato"]').first().fill('Principal de Ana');
    const sliders = ana.locator('input[type=range]');
    await sliders.nth(0).fill('9'); await sliders.nth(1).fill('6');
    await ana.click('[aria-label="Subir Principal de Ana, Ana"]');
    await a11y(ana, 'puntuar 4');
    await next(ana);
    await ana.locator('text=No probó').nth(1).click();
    await next(ana);
    await a11y(ana, 'puntuar 6');
    await ana.fill('textarea', 'Buen arroz');
    // La nota es una sorpresa: no se adelanta en el botón.
    assert.equal(await ana.textContent('.rate-foot .primary'), 'Descubrir la nota');
    await next(ana);
    await ana.waitForSelector('text=1 nota sin tocar');
    await a11y(ana, 'aviso');
    await ana.click('text=Guardar así');
    await ana.waitForSelector('text=Contando los votos');
    assert.equal(await ana.locator('.reveal strong').count(), 0);
    await ana.waitForSelector('.reveal strong');
    assert.equal(await ana.textContent('.reveal strong'), '6,69');
    await ana.waitForSelector('text=Puesto 2 de 2 en Constitución');
    await a11y(ana, 'nota final');
    await ana.click('text=Ver el detalle');
    await ana.waitForSelector('.reveal', { state: 'detached' });
    await ana.waitForSelector('text=Se subirá cuando haya conexión');
    // Principales (9,05 + 6) / 2 = 7,525 al 67 % y postre 5 al 33 %.
    assert.equal(await ana.textContent('.score.xl'), '6,69');
    assert.equal((await (await fetch(`${BASE}/api/groups/fundadores`)).json()).visits.length, 1);
    await ana.context().setOffline(false);
    await ana.waitForSelector('text=Se subirá cuando haya conexión', { state: 'detached' });
    const { visits } = await (await fetch(`${BASE}/api/groups/fundadores`)).json();
    assert.equal(visits.find((v) => v.restaurant === 'Casa Prueba').score.toFixed(2), '6.69');
  });

  const edit = async (page, note) => { await page.click('text=Editar visita'); for (let i = 0; i < 5; i++) await next(page); await page.fill('textarea', note); await next(page); };
  await step('conflicto: no se pisa el cambio de otra persona sin avisar', async () => {
    const other = await device();
    await login(other, 'Ana');
    await other.click('text=Casa Prueba');
    await other.waitForSelector('text=Editar visita');
    await ana.context().setOffline(true);
    await edit(ana, 'Versión A');
    await edit(other, 'Versión B');
    await other.waitForSelector('text=Se subirá', { state: 'detached' });
    await ana.context().setOffline(false);
    await ana.waitForSelector('text=Otra persona ha cambiado esta visita');
    await a11y(ana, 'conflicto');
    await ana.click('text=Guardar la mía');
    await ana.waitForSelector('main .notice', { state: 'detached' });
    const { visits } = await (await fetch(`${BASE}/api/groups/fundadores`)).json();
    assert.equal(visits.find((v) => v.restaurant === 'Casa Prueba').note, 'Versión A');
  });

  await step('guardar mientras otra sincronización está en marcha', async () => {
    await ana.route('**/api/groups/fundadores', async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.continue().catch(() => {}); });
    await ana.evaluate(() => { dispatchEvent(new Event('online')); });
    await edit(ana, 'Versión C');
    await ana.waitForSelector('main .notice');
    await ana.waitForSelector('main .notice', { state: 'detached' });
    await ana.unroute('**/api/groups/fundadores');
    const { visits } = await (await fetch(`${BASE}/api/groups/fundadores`)).json();
    assert.equal(visits.find((v) => v.restaurant === 'Casa Prueba').note, 'Versión C');
  });

  await step('ranking: por nota de entrada y con filtros que se combinan', async () => {
    await ana.click('nav >> text=Ranking');
    const names = () => ana.locator('.board strong').allTextContents();
    assert.deepEqual(await names(), ['Bar "El Ñu"', 'Casa Prueba']);
    assert.equal(await ana.locator('[aria-label=Zona]').count(), 0);
    await ana.click('.filter-btn');
    await ana.selectOption('[aria-label=Zona]', 'Comunitat Valenciana');
    await ana.selectOption('[aria-label=Ciudad]', 'Valencia');
    await ana.selectOption('[aria-label=Cocina]', 'Española');
    assert.deepEqual(await names(), ['Casa Prueba']);
    await a11y(ana, 'ranking filtrado');
    assert.match(await ana.textContent('.filter-btn'), /3$/);
    await ana.click('text=Quitar filtros');
    await ana.fill('[aria-label=Buscar]', 'nu');
    assert.deepEqual(await names(), ['Bar "El Ñu"']);
    await ana.fill('[aria-label=Buscar]', 'xyz');
    await ana.waitForSelector('text=Nada con esos filtros');
    await ana.click('text=Quitar filtros');
    await ana.click('text=Casa Prueba');
    await ana.waitForSelector('text=Editar visita');
  });

  await step('si alguien adelanta al primero, el color de zona y las medallas se mueven con él', async () => {
    const rows = () => ana.locator('.board li').evaluateAll((ls) => ls.map((l) => [l.querySelector('strong').textContent, l.className, getComputedStyle(l).backgroundColor]));
    const put = (id, city, country, n) => ana.evaluate(async ([id, city, country, n]) => {
      const visit = { id, restaurant: `Sitio de ${city}`, category: 'Bar', city, country, visitedAt: 1700000000000, diners: ['p-ana'], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Uno', dinerId: 'p-ana', scores: { 'p-ana': n }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' };
      return (await fetch(`/api/groups/fundadores/visits/${id}`, { method: 'PUT', body: JSON.stringify({ visit, baseVersion: 0 }) })).status;
    }, [id, city, country, n]);
    const refresh = async (first) => { await ana.evaluate(() => dispatchEvent(new Event('online'))); await ana.waitForSelector(`.board .first >> text=${first}`); };
    await ana.click('nav >> text=Ranking');
    await ana.waitForSelector('.board');
    const before = await rows();
    assert.deepEqual(before[0].slice(0, 2), ['Bar "El Ñu"', 'first']);
    assert.equal(await put('z1', 'Las Palmas', 'España', 9), 201);
    await refresh('Sitio de Las Palmas');
    let now = await rows();
    assert.equal(now[0][2], 'rgb(27, 58, 155)');
    assert.deepEqual(now[1].slice(0, 2), ['Bar "El Ñu"', '']);
    assert.notEqual(now[1][2], before[0][2]);
    assert.equal(await put('z2', 'Roma', 'Italia', 9.5), 201);
    await refresh('Sitio de Roma');
    now = await rows();
    assert.equal(now[0][2], 'rgb(15, 95, 56)');
    assert.equal(now.filter((r) => r[1] === 'first').length, 1);
    await ana.click('.board .first a');
    assert.equal(await ana.locator('.banner').evaluate((b) => getComputedStyle(b).backgroundColor), 'rgb(15, 95, 56)');
    for (const id of ['z1', 'z2']) await ana.evaluate((id) => fetch(`/api/groups/fundadores/visits/${id}`, { method: 'DELETE' }), id);
    await ana.click('nav >> text=Ranking');
    await refresh('El Ñu');
    assert.deepEqual(await rows(), before);
  });

  await step('la política de privacidad se abre desde la cuenta y se lee sin JavaScript', async () => {
    await ana.click('nav >> text=Cuenta');
    await ana.waitForSelector('text=Datos de Constitución');
    await a11y(ana, 'cuenta');
    await ana.fill('text=Tu nombre >> input', 'Ana María');
    await ana.click('text=Guardar');
    await ana.waitForSelector('text=Nombre guardado');
    await a11y(ana, 'cuenta con nombre guardado');
    await ana.click('text=Privacidad');
    await ana.waitForSelector('h1 >> text=Privacidad');
    assert.equal(await ana.title(), 'Privacidad de Restaurant Rater');
    await a11y(ana, 'privacidad');
    assert.match(await (await ana.request.get(new URL('/privacidad', ana.url()).href)).text(), /Agencia Española/);
    await ana.click('text=Volver a Restaurant Rater');
    await ana.waitForSelector('.diary');
  });

  await step('países, ciudades y vuelta atrás', async () => {
    await ana.click('nav >> text=Ranking');
    await ana.click('text=GeoRanking');
    await a11y(ana, 'países');
    await ana.click('.board >> text=España');
    await ana.click('.board >> text=Valencia');
    await ana.waitForSelector('text=2 restaurantes, media');
    await ana.click('.crumb');
    await ana.waitForSelector('text=Ciudades de España');
    await ana.click('nav >> text=Sitios');
    await ana.click('text=Casa Prueba');
    await ana.waitForSelector('text=Editar visita');
  });

  await step('grupo privado: enlace, visibilidad y permisos', async () => {
    const luis = await device(), mar = await device();
    // Conexión lenta: pulsar + antes de que lleguen los datos espera y responde bien.
    await luis.route('**/api/groups/fundadores', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue().catch(() => {}); });
    await login(luis, 'Luis');
    await luis.click('[aria-label="Puntuar un restaurante"]');
    await luis.waitForSelector('text=En Constitución solo puntúan los fundadores');
    await luis.click('.switcher');
    await a11y(luis, 'grupos');
    await luis.fill('text=Crear un grupo privado >> input', 'Los martes');
    await luis.click('dialog >> text=Crear >> nth=-1');
    await luis.waitForSelector('text=Aún no hay restaurantes');
    await luis.click('nav >> text=Grupo');
    await a11y(luis, 'grupo propio');
    const url = await luis.evaluate(async () => {
      const { groups } = await (await fetch('/api/me')).json();
      return (await (await fetch(`/api/groups/${groups.find((g) => !g.isPublic).id}/invites`, { method: 'POST', body: '{}' })).json()).url;
    });
    await login(mar, 'Mar');
    await mar.click('.switcher');
    assert.equal(await mar.locator('dialog >> text=Los martes').count(), 0);
    await mar.goto(url);
    await mar.click('text=Unirme como Mar');
    await mar.waitForSelector('.switcher >> text=Los martes');
    await bea.reload();
    await bea.click('.switcher');
    await bea.click('dialog >> text=Los martes');
    await bea.click('nav >> text=Grupo');
    await bea.waitForSelector('text=Lo ves como fundador');
  });

  await step('borrar y restaurar desde la papelera', async () => {
    await ana.click('text=Borrar'); await ana.click('text=Borrar visita');
    await ana.waitForSelector('text=Casa Prueba', { state: 'detached' });
    await ana.waitForSelector('text=Bar "El Ñu"');
    await ana.click('nav >> text=Cuenta'); await ana.click('text=Papelera'); await ana.click('text=Restaurar');
    await ana.waitForSelector('text=Visita restaurada');
  });

  assert.deepEqual([...new Set(problems)], []);
  console.log('Sin errores de consola, accesibilidad ni desbordes.');
} finally {
  await browser.close();
  process.kill(-server.pid);
  rmSync(dir, { recursive: true, force: true });
}
