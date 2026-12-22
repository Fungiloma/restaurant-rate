// Lo que pasa cuando algo falla o se cruza: varias pestañas, mala cobertura, grupos que desaparecen, letra grande. Uso: npm run build && npm run e2e
import assert from 'node:assert/strict';
import { a11y, BASE, device, freeze, login, next, run, step } from './harness.mjs';

const KEY = 'restaurant-rater';
const local = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const server = async (page, gid = 'fundadores') => (await page.evaluate((g) => fetch(`/api/groups/${g}`).then((r) => r.json()), gid)).visits;
const call = (page, method, path, body) => page.evaluate(([method, path, body]) => fetch(`/api${path}`, { method, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), [method, path, body]);
const plus = (page) => page.click('[aria-label="Puntuar un restaurante"]');
const fill = async (page, name) => {
  await page.fill('text=Nombre >> input', name);
  await page.selectOption('text=Cocina >> select', 'Bar');
  await page.fill('text=Ciudad >> input', 'Lugo');
  await page.fill('text=País >> input', 'España');
};
/** Puntúa hasta el final con todo por defecto. */
const finish = async (page, who = 'Ana') => {
  await next(page);
  if (!await page.locator(`.chip[aria-pressed=true] >> text=${who}`).count()) await page.click(`.chip >> text=${who}`);
  for (let i = 0; i < 5; i++) await next(page);
  if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
};
const seen = async (page) => { await page.click('text=Ver el detalle', { timeout: 8000 }); await page.waitForSelector('.reveal', { state: 'detached' }); };
/** El aviso no solo existe: es lo que se ve en ese punto de la pantalla. */
const visibleToast = async (page, text) => {
  const el = page.locator('.toast span', { hasText: text });
  await el.first().waitFor();
  assert.ok(await el.evaluateAll((all) => all.some((e) => { e.style.pointerEvents = 'auto'; const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })), `tapado: ${text}`);
};

/** Textos y botones que se salen de la pantalla o quedan recortados. */
const cut = (page) => page.evaluate(() => [...document.querySelectorAll('main *, nav *, dialog *')].filter((e) => {
  const r = e.getBoundingClientRect(), s = getComputedStyle(e);
  if (!r.width || e.closest('.sr, svg, .toast, .sparks, option, [aria-hidden=true]') || s.visibility === 'hidden') return false;
  if (r.left < -0.5 || r.right > innerWidth + 0.5) return true;
  if (e.matches('input, select, textarea')) return false;
  if (s.display !== 'inline' && !e.matches('.rate') && e.scrollWidth > e.clientWidth + 1 && s.textOverflow !== 'ellipsis') return true;
  // Un texto más ancho que su caja se monta sobre lo de al lado.
  const box = e.closest('.row, li, .btn, .filter-btn, .switcher, .segmented button, .tabs a, .score, .parts > div, .reveal-dial, .chip');
  return !!box && r.right > box.getBoundingClientRect().right + 1;
}).map((e) => `${e.tagName}.${e.className} ${e.textContent.slice(0, 30)}`).slice(0, 6));

await run(async () => {
  const ana = await device(), bea = await device(), guest = await device();
  await Promise.all([[ana, 'Ana'], [bea, 'Bea']].map(async ([p, n]) => { await login(p, n, `/unirse/token-${n.toLowerCase()}`); await p.click(`text=Unirme como ${n}`); await p.waitForSelector('.diary'); }));
  const { body: g } = await call(ana, 'POST', '/groups', { name: 'Los martes' });
  const { body: gone } = await call(ana, 'POST', '/groups', { name: 'Efímero' });
  await ana.reload();
  await ana.waitForSelector('.diary');

  await step('editar otra visita, o la misma otra vez, no pisa el borrador', async () => {
    await plus(ana);
    await ana.fill('text=Nombre >> input', 'Casa Borrador');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await ana.click('text=Bar "El Ñu"');
    await ana.click('text=Editar visita');
    await ana.waitForSelector('text=perderás el borrador de Casa Borrador');
    await a11y(ana, 'borrador a medias');
    assert.equal((await local(ana)).draft.visit.restaurant, 'Casa Borrador');
    await ana.click('text=Seguir con el borrador');
    assert.equal(await ana.inputValue('text=Nombre >> input'), 'Casa Borrador');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await ana.click('text=Bar "El Ñu"'); await ana.click('text=Editar visita'); await ana.click('text=Perderlo y editar esta');
    await ana.fill('text=Nombre >> input', 'Bar cambiado');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await ana.click('.rows >> text=Bar "El Ñu"'); await ana.click('text=Editar visita');
    assert.equal(await ana.inputValue('text=Nombre >> input'), 'Bar cambiado');
  });

  await step('cerrar sesión o borrar la cuenta avisa de que se pierde el borrador', async () => {
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await ana.click('nav >> text=Cuenta');
    for (const button of ['Cerrar sesión', 'Borrar cuenta']) {
      await ana.click(`.block >> text=${button}`);
      await ana.waitForSelector('text=Perderás el borrador de Bar cambiado');
      await ana.click('text=Cancelar');
    }
    assert.ok((await local(ana)).me.user);
    await ana.click('nav >> text=Sitios'); await ana.click('text=Continuar');
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
  });

  await step('dos pestañas: lo guardado sin red en una lo sube la otra', async () => {
    const other = await ana.context().newPage();
    await other.goto(BASE); await other.waitForSelector('.diary');
    await ana.context().setOffline(true);
    await plus(ana); await fill(ana, 'Casa Dos Pestañas'); await finish(ana);
    await ana.waitForSelector('text=Contando los votos');
    await ana.goto('about:blank');
    await ana.context().setOffline(false);
    await other.waitForFunction((k) => !JSON.parse(localStorage.getItem(k)).pending.length, KEY);
    assert.equal((await server(other)).filter((v) => v.restaurant === 'Casa Dos Pestañas').length, 1);
    await other.close();
    await ana.goto(BASE); await ana.waitForSelector('text=Casa Dos Pestañas');
  });

  await step('escribir un nombre que empieza como otro no arrastra sus datos', async () => {
    await plus(ana);
    await ana.fill('text=Ciudad >> input', 'Oporto');
    await ana.locator('text=Nombre >> input').pressSequentially('Casa Dos Pestañas Bis');
    await ana.locator('text=País >> input').focus();
    assert.equal(await ana.inputValue('text=Ciudad >> input'), 'Oporto');
    assert.equal(await ana.inputValue('text=Cocina >> select'), '');
    // Con el nombre exacto se completa solo lo que falta.
    await ana.fill('text=Nombre >> input', 'Casa Dos Pestañas');
    await ana.locator('text=País >> input').focus();
    assert.deepEqual([await ana.inputValue('text=Ciudad >> input'), await ana.inputValue('text=Cocina >> select'), await ana.inputValue('text=País >> input')], ['Oporto', 'Bar', 'España']);
  });

  await step('la fecha se puede escribir con el teclado', async () => {
    const date = ana.locator('input[type=date]'), year = async () => new Date((await local(ana)).draft.visit.visitedAt).getFullYear();
    const now = await year();
    await date.evaluate((e) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '0002-05-04'); e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await year(), now);
    await date.focus();
    await ana.keyboard.type('05052021');
    assert.equal(await date.inputValue(), '2021-05-05');
    assert.equal(await year(), 2021);
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
  });

  await step('+ puntúa en el grupo de la ficha que se está viendo', async () => {
    const visit = { id: 'martes-1', restaurant: 'Sitio del martes', category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1700000000000, mainShared: true, diners: [], starters: [], mains: [{ id: 'm', name: 'Uno', scores: {}, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' };
    const { body: d } = await call(ana, 'GET', `/groups/${g.id}`);
    visit.diners = [d.people[0].id];
    assert.equal((await call(ana, 'PUT', `/groups/${g.id}/visits/${visit.id}`, { visit, baseVersion: 0 })).status, 201);
    await ana.goto(`${BASE}/visita/${g.id}/${visit.id}`);
    await ana.waitForSelector('text=Editar visita');
    await plus(ana);
    await ana.waitForSelector('.where >> text=Los martes');
    assert.equal((await local(ana)).draft.gid, g.id);
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
  });

  await step('enlace a una visita nueva de un grupo ya guardado', async () => {
    await bea.route('**/api/me', (r) => r.abort());
    const { body: d } = await call(ana, 'GET', '/groups/fundadores');
    const visit = { ...d.visits.find((v) => v.restaurant === 'Casa Dos Pestañas'), id: 'nueva', restaurant: 'Recién puesta' };
    assert.equal((await call(ana, 'PUT', '/groups/fundadores/visits/nueva', { visit, baseVersion: 0 })).status, 201);
    await bea.goto(`${BASE}/visita/fundadores/nueva`);
    await bea.waitForSelector('h1 >> text=Recién puesta');
    await bea.unroute('**/api/me');
    await bea.goto(`${BASE}/visita/fundadores/no-existe`);
    await bea.waitForSelector('text=Esta visita ya no está');
  });

  await step('sin sesión, un grupo privado y uno que no existe se ven igual y se puede entrar', async () => {
    const texts = [];
    for (const id of [g.id, 'no-existe']) {
      await guest.goto(`${BASE}/visita/${id}/martes-1`);
      await guest.waitForSelector('text=Continuar con Google');
      texts.push(await guest.innerText('main'));
    }
    assert.equal(texts[0], texts[1]);
    await a11y(guest, 'enlace privado sin sesión');
  });

  await step('la visita y el borrador de un grupo borrado se pueden ver, descargar y descartar', async () => {
    await ana.goto(BASE);
    await ana.click('.switcher'); await ana.click('dialog >> text=Efímero'); await ana.waitForSelector('text=Aún no hay restaurantes');
    await ana.context().setOffline(true);
    await plus(ana); await fill(ana, 'Casa Huérfana'); await finish(ana); await seen(ana);
    await ana.click('nav >> text=Sitios');
    await plus(ana); await ana.fill('text=Nombre >> input', 'Borrador huérfano');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    assert.equal((await call(bea, 'GET', '/me')).status, 200);
    // Se borra desde otro dispositivo.
    const other = await device();
    await login(other, 'Ana');
    assert.equal((await call(other, 'DELETE', `/groups/${gone.id}`)).status, 204);
    await other.context().close();
    await ana.context().setOffline(false);
    await ana.click('.notice.bad >> text=Casa Huérfana');
    await ana.waitForSelector('text=No existe ese grupo');
    await a11y(ana, 'visita sin grupo');
    const [file] = await Promise.all([ana.waitForEvent('download'), ana.click('text=Descargar copia')]);
    const copy = JSON.parse(await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'));
    assert.deepEqual([copy.visits[0].restaurant, copy.people[0].name], ['Casa Huérfana', 'Ana']);
    // Descartar la única copia pide confirmación.
    await ana.click('text=Descartar mis cambios'); await ana.click('text=Conservar');
    assert.equal((await local(ana)).pending.length, 1);
    await ana.click('text=Descartar mis cambios'); await ana.click('dialog >> text=/^Descartar$/');
    await ana.waitForSelector('.diary');
    assert.equal((await local(ana)).pending.length, 0);
    await ana.click('text=Continuar');
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
    await ana.waitForSelector('.diary');
    assert.equal((await local(ana)).draft, null);
    // Quedó guardado así con una versión anterior, que además borraba los datos del grupo.
    await ana.evaluate(([k, visit]) => { const s = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...s, data: {}, pending: [{ gid: 'fuera', baseVersion: 0, visit }], draft: { gid: 'fuera', baseVersion: 0, step: 0, visit: { ...visit, id: 'otro' } } })); }, [KEY, copy.visits[0]]);
    await ana.reload();
    await ana.click('.notice.bad >> text=Casa Huérfana');
    await ana.waitForSelector('text=Comensal 1');
    await ana.click('text=Descartar mis cambios'); await ana.click('dialog >> text=/^Descartar$/');
    await plus(ana); await ana.waitForSelector('.where >> text=Grupo no disponible');
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
  });

  await step('con el texto ampliado o la pantalla estrecha no se corta nada', async () => {
    const problems = [], shots = process.env.SHOTS;
    const long = { id: 'larga', restaurant: 'Restaurante Asador Donostiarra', category: 'Hamburguesería', city: 'San Sebastián de los Reyes', country: 'España', visitedAt: 1700000000000, mainShared: false, diners: ['p-ana', 'p-carlos'], starters: [{ id: 's', name: 'Berenjenas', scores: { 'p-ana': 10 }, skipped: ['p-carlos'] }], mains: ['p-ana', 'p-carlos'].map((d) => ({ id: d, name: 'Chuletón', dinerId: d, scores: { [d]: 10 }, skipped: [] })), desserts: [], adjustments: { 'p-ana': { service: -0.5, price: -0.5 } }, pricePerPerson: 1234.56, note: '' };
    assert.equal((await call(ana, 'PUT', '/groups/fundadores/visits/larga', { visit: long, baseVersion: 0 })).status, 201);
    const sizes = [[320, 568, 16], [360, 740, 24], [390, 844, 32]];
    await Promise.all(sizes.map(async ([width, height, font]) => {
      const page = await device();
      await page.setViewportSize({ width, height });
      await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: font } });
      const look = async (where) => { for (const c of await cut(page)) problems.push(`${width}/${font} ${where}: ${c}`); if (shots) await page.screenshot({ path: `${shots}/${width}-${where}.png`, fullPage: !where.startsWith('hoja') && where !== 'nota' }); };
      await login(page, 'Ana'); await page.waitForSelector('.diary');
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${font}px`);
      await look('sitios');
      await page.click('.switcher'); await look('hoja grupos'); await page.click('[aria-label=Cerrar]');
      await page.click('nav >> text=Ranking'); await page.click('.filter-btn'); await page.selectOption('[aria-label=Cocina]', 'Hamburguesería'); await look('ranking');
      await page.click('text=GeoRanking'); await look('países');
      await page.click('nav >> text=Grupo'); await look('grupo');
      await page.click('text=Gestionar >> nth=0'); await look('hoja comensal'); await page.click('[aria-label=Cerrar]');
      await page.click('nav >> text=Cuenta'); await look('cuenta');
      await page.goto(`${BASE}/visita/fundadores/larga`); await page.waitForSelector('text=Editar visita'); await look('ficha');
      await plus(page); await fill(page, 'Casa Grande'); await look('puntuar 1'); await next(page);
      await page.click('.chip >> text=Ana'); await look('puntuar 2'); await next(page);
      for (const n of [3, 4, 5, 6]) { await look(`puntuar ${n}`); if (n < 6) await next(page); }
      await page.context().setOffline(true);
      await next(page); await page.click('text=Guardar así');
      await page.waitForSelector('.reveal strong'); await look('nota');
      await page.context().close();
    }));
    assert.deepEqual(problems, []);
  });

  await step('los avisos se ven por encima de los diálogos', async () => {
    await ana.click('nav >> text=Grupo');
    await ana.click('text=Gestionar >> nth=0');
    await ana.fill('dialog >> text=Nombre >> input', 'Bea');
    await ana.click('dialog >> text=Guardar');
    await visibleToast(ana, 'Ya existe esa persona');
    await ana.click('[aria-label=Cerrar]');
  });

  await step('un doble toque con red lenta no repite la acción', async () => {
    let posts = 0;
    await ana.route('**/api/groups', async (r) => { posts++; await new Promise((ok) => setTimeout(ok, 600)); await r.continue(); });
    await ana.click('.switcher');
    await ana.fill('text=Crear un grupo privado >> input', 'Solo uno');
    await ana.locator('dialog form.inline').evaluate((f) => { f.requestSubmit(); f.requestSubmit(); });
    await ana.waitForSelector('.switcher >> text=Solo uno');
    assert.equal(posts, 1);
    await ana.unroute('**/api/groups');
    await ana.click('.switcher'); await ana.click('dialog >> text=Constitución');
  });

  await step('«Actualizar» sin red no dice que ha actualizado', async () => {
    await ana.click('nav >> text=Cuenta');
    await ana.click('text=Actualizar'); await visibleToast(ana, 'Actualizado');
    await ana.context().setOffline(true);
    await ana.click('text=Actualizar'); await visibleToast(ana, 'Sin conexión. Inténtalo');
    await ana.context().setOffline(false);
  });

  await step('un fichero que no existe da 404 y no se guarda; las rutas de la app siguen abriendo', async () => {
    const no = await fetch(`${BASE}/assets/no-existe.js`);
    assert.deepEqual([no.status, no.headers.get('cache-control')], [404, 'no-store']);
    const page = await fetch(`${BASE}/visita/a/b`), html = await page.text();
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(page.headers.get('cache-control'), /max-age=0/);
    const asset = await fetch(BASE + html.match(/\/assets\/[^"]+\.js/)[0]);
    assert.match(asset.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(`${BASE}/privacidad`)).status, 200);
  });

  await step('con mala cobertura la app y la privacidad se abren igual', async () => {
    await ana.evaluate(() => navigator.serviceWorker.ready);
    await ana.waitForFunction(() => navigator.serviceWorker.controller);
    freeze(true);
    try {
      await ana.goto(BASE); await ana.waitForSelector('.diary');
      await ana.goto(`${BASE}/privacidad`); await ana.waitForSelector('h1 >> text=Privacidad');
    } finally { freeze(false); }
    await ana.goto(BASE); await ana.waitForSelector('.diary');
  });
});
