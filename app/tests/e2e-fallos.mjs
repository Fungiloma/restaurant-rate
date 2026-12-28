// Lo que pasa cuando algo falla o se cruza: varias pestañas, mala cobertura, grupos que desaparecen, letra grande. Uso: npm run build && npm run e2e
import assert from 'node:assert/strict';
import { a11y, BASE, device, freeze, login, next, problems, run, step } from './harness.mjs';

const local = (page) => page.evaluate(() => globalThis.stored());
const server = async (page, gid = 'fundadores') => (await page.evaluate((g) => fetch(`/api/groups/${g}`).then((r) => r.json()), gid)).visits;
const call = (page, method, path, body) => page.evaluate(([method, path, body]) => fetch(`/api${path}`, { method, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), [method, path, body]);
const plus = (page) => page.click('[aria-label="Puntuar un restaurante"]');
const city = async (page, name) => { await page.locator('text=Ciudad >> input').focus(); await page.fill('text=Ciudad >> input', name); await page.click(`[role=option] >> text="${name}" >> nth=0`); };
const fill = async (page, name) => {
  await page.fill('text=Nombre >> input', name);
  await page.selectOption('text=Cocina >> select', 'Bar');
  await city(page, 'Lugo');
};
/** Puntúa hasta el final con todo por defecto. */
const finish = async (page, who = 'Ana') => {
  await next(page);
  if (!await page.locator(`.chip[aria-pressed=true] >> text=${who}`).count()) await page.click(`.chip >> text=${who}`);
  for (let i = 0; i < 5; i++) await next(page);
  if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
};
const sync = (page) => page.evaluate(() => { dispatchEvent(new Event('online')); });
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

/** Palabras partidas entre dos líneas. Las de más de 25 letras, que solo salen en estas pruebas, no caben en ninguna. */
const split = (page) => page.evaluate(() => {
  const out = new Set(), walk = document.createTreeWalker(document.querySelector('dialog[open]') ?? document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode, e = n.parentElement;
    if (e.closest('.sr, option, script, .toast, datalist, [aria-hidden=true]')) continue;
    for (const m of n.data.matchAll(/[\p{L}\p{N},]+/gu)) if (m[0].length <= 25) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (new Set([...r.getClientRects()].filter((x) => x.width).map((x) => Math.round(x.top))).size > 1) out.add(`parte «${m[0]}»`); }
  }
  return [...out];
});

/** Los botones de un aviso se distinguen de él y se leen, en claro y en oscuro (WCAG AA: 3:1 el borde y 4,5:1 el texto). */
/** El aviso que ha llegado con la pantalla ya abierta va por encima: se pide verlo. */
const late = (page) => page.click('.standing .text-btn');
const noticeButtons = async (page, count, where) => {
  for (const colorScheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme });
    const found = await page.evaluate(() => {
      const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
      return [...document.querySelectorAll('.notice .btn')].map((e) => { const s = getComputedStyle(e), n = getComputedStyle(e.closest('.notice'));
        return { text: e.textContent, edge: parseFloat(s.borderTopWidth) ? ratio(s.borderTopColor, n.backgroundColor) : ratio(s.backgroundColor, n.backgroundColor), ink: ratio(s.color, s.backgroundColor) }; });
    });
    assert.equal(found.length, count, where);
    for (const b of found) assert.ok(b.edge >= 3 && b.ink >= 4.5, `${where}, ${colorScheme}: ${JSON.stringify(b)}`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/aviso-${where}-${colorScheme}.png` });
  }
};

await run(async () => {
  const ana = await device(), bea = await device(), guest = await device();
  await Promise.all([[ana, 'Ana'], [bea, 'Bea']].map(async ([p, n]) => { await login(p, n, `/unirse/token-${n.toLowerCase()}`); await p.click(`text=Unirme como ${n}`); await p.waitForSelector('.diary'); }));
  const { body: g } = await call(ana, 'POST', '/groups', { name: 'Los martes' });
  const { body: gone } = await call(ana, 'POST', '/groups', { name: 'Efímero' });
  await ana.reload();
  await ana.waitForSelector('.diary');
  // La misma persona en otro móvil. `remote` cambia la visita de ejemplo desde allí y espera a que llegue.
  const elsewhere = await device();
  await login(elsewhere, 'Ana');
  const remote = async (change) => {
    const { score, version, createdBy, canEdit, ...visit } = (await server(elsewhere)).find((v) => v.id === 'v1');
    assert.equal((await call(elsewhere, 'PUT', '/groups/fundadores/visits/v1', { visit: { ...visit, ...change }, baseVersion: version })).status, 200);
    await sync(ana);
    await ana.waitForFunction((n) => globalThis.stored().data.fundadores.visits.some((v) => v.id === 'v1' && v.version === n), version + 1);
  };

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
    await other.waitForFunction(() => !globalThis.stored().pending.length);
    assert.equal((await server(other)).filter((v) => v.restaurant === 'Casa Dos Pestañas').length, 1);
    await other.close();
    await ana.goto(BASE); await ana.waitForSelector('text=Casa Dos Pestañas');
  });

  await step('escribir un nombre que empieza como otro no arrastra sus datos', async () => {
    await plus(ana);
    await ana.fill('text=Ciudad >> input', 'Oporto');
    await ana.locator('text=Nombre >> input').pressSequentially('Casa Dos Pestañas Bis');
    await ana.locator('text=Ciudad >> input').focus();
    assert.equal(await ana.inputValue('text=Ciudad >> input'), 'Oporto');
    assert.equal(await ana.inputValue('text=Cocina >> select'), '');
    // Con el nombre exacto se completa solo lo que falta.
    await ana.fill('text=Nombre >> input', 'Casa Dos Pestañas');
    await ana.locator('text=Ciudad >> input').focus();
    assert.deepEqual([await ana.inputValue('text=Ciudad >> input'), await ana.inputValue('text=Cocina >> select')], ['Oporto', 'Bar']);
    // El país de otra ciudad no se le pone a la escrita: hay que elegirla.
    await next(ana); await visibleToast(ana, 'Elige la ciudad en la lista');
    // Lo que no está se puede usar igual, eligiendo el país.
    await ana.fill('text=Ciudad >> input', 'Aldea Inventada'); await ana.click('text=No está: usar «Aldea Inventada»');
    await ana.selectOption('.city select', 'Portugal'); await next(ana); await ana.waitForSelector('text=¿Quién ha comido?');
    assert.deepEqual([(await local(ana)).draft.visit.city, (await local(ana)).draft.visit.country], ['Aldea Inventada', 'Portugal']);
    await ana.click('text=Atrás');
  });

  await step('la ciudad se puede corregir y la lista no cambia bajo el dedo', async () => {
    const input = 'text=Ciudad >> input', chosen = async () => { const v = (await local(ana)).draft.visit; return [v.city, v.country]; };
    const options = () => ana.$$eval('[role=option]', (l) => l.map((x) => x.textContent));
    let answer; const reply = new Promise((ok) => { answer = ok; });
    // Al corregir la ciudad vuelve la lista y se borra el país, se eligiera como se eligiera.
    await ana.fill(input, 'Aldea'); await ana.click('text=No está: usar «Aldea»'); await ana.selectOption('.city select', 'Italia');
    await ana.fill(input, 'Bilbao');
    assert.deepEqual(await chosen(), ['Bilbao', '']); assert.equal(await ana.locator('.city select').count(), 0);
    await ana.click('[role=option] >> text=Bilbao >> nth=0'); assert.deepEqual(await chosen(), ['Bilbao', 'España']);
    // El servidor tarda: lo suyo se añade detrás y «No está» solo sale al final.
    await ana.route('**/api/cities?*', async (r) => { await reply; await r.fulfill({ json: [{ city: 'Vitoria', region: '', country: 'Chile' }] }); });
    await ana.fill(input, 'Vitoria'); await ana.waitForSelector('[role=option] >> text=Vitoria-Gasteiz');
    const before = await options(); assert.ok(before[0].startsWith('Vitoria-Gasteiz') && !before.some((t) => t.startsWith('No está')), before);
    await ana.press(input, 'ArrowDown'); answer(); await ana.waitForSelector('text=No está: usar «Vitoria»');
    assert.deepEqual(await options(), [...before, 'VitoriaChile', 'No está: usar «Vitoria»']);
    assert.equal(await ana.getAttribute(input, 'aria-activedescendant'), 'city-1');
    assert.match(await ana.textContent('.city [role=status]'), /^\d+ ciudades$/);
    // Con el teclado, la opción activa siempre se ve.
    for (let i = 0; i < before.length; i++) await ana.press(input, 'ArrowDown');
    assert.ok(await ana.$eval('[aria-selected=true]', (x) => { const b = x.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }));
    await ana.unroute('**/api/cities?*');
    // Si el servidor no contesta, no se espera para siempre.
    await ana.route('**/api/cities?*', () => {});
    // Una errata propone las parecidas. Intro no elige ninguna por su cuenta; tocarla, sí.
    await ana.fill(input, 'Madird'); await ana.waitForSelector('text=No está: usar «Madird»'); assert.match((await options())[0], /^Madrid/); assert.match(await ana.locator('#cities [aria-selected=true]').innerText(), /No está/);
    await ana.press(input, 'Enter'); assert.equal((await chosen())[0], 'Madird'); await ana.fill(input, 'Madirdd'); await ana.fill(input, 'Madird'); await ana.click('#cities >> text=/^Madrid$/'); assert.equal((await chosen())[0], 'Madrid');
    await ana.fill(input, 'Ninguna Parte'); await ana.click('text=No está: usar «Ninguna Parte»'); await ana.unroute('**/api/cities?*');
    // Un nombre de una letra también vale.
    await ana.fill(input, 'Y'); await ana.click('text=No está: usar «Y»'); await ana.selectOption('.city select', 'Francia'); assert.deepEqual(await chosen(), ['Y', 'Francia']);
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
    await ana.click('[aria-label=Salir]'); await ana.waitForSelector('.diary');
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
    await ana.waitForSelector('text=Hay visitas que no se han podido subir'); await late(ana);
    await ana.waitForSelector('.notice.bad >> text=Casa Huérfana'); await noticeButtons(ana, 1, 'portada');
    await ana.click('.notice.bad >> text=Casa Huérfana');
    await ana.waitForSelector('text=Ese grupo no existe o ya no estás en él');
    await noticeButtons(ana, 4, 'ficha');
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
    await ana.evaluate((visit) => globalThis.storeOld((s) => Object.assign(s, { data: {}, pending: [{ gid: 'fuera', baseVersion: 0, visit }], draft: { gid: 'fuera', baseVersion: 0, step: 0, visit: { ...visit, id: 'otro' } } })), copy.visits[0]);
    await ana.reload(); await late(ana);
    await ana.click('.notice.bad >> text=Casa Huérfana');
    await ana.waitForSelector('text=Comensal 1');
    await ana.click('text=Descartar mis cambios'); await ana.click('dialog >> text=/^Descartar$/');
    await plus(ana); await ana.waitForSelector('.where >> text=Grupo no disponible');
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
  });

  await step('abrir una edición y volver no deja borrador: luego se edita la versión actual', async () => {
    await ana.goto(`${BASE}/visita/fundadores/v1`); await ana.click('text=Editar visita');
    await ana.waitForSelector('.editing >> text=Bar "El Ñu"');
    await a11y(ana, 'editar');
    // El primer «atrás» es el del formulario.
    await next(ana); await ana.goBack(); await ana.waitForSelector('h1 >> text=Restaurante'); await ana.goBack(); await ana.waitForSelector('text=Editar visita');
    await remote({ note: 'De otra persona' });
    await ana.waitForSelector('text=De otra persona');
    await ana.click('text=Editar visita');
    assert.equal((await local(ana)).draft.visit.note, 'De otra persona');
    // Abierta y sin tocar, si cambia mientras tanto también se actualiza.
    await remote({ note: 'Otra vez', visitedAt: 1600000000000 });
    await ana.waitForFunction(() => globalThis.stored().draft.visit.note === 'Otra vez');
    assert.equal(await ana.inputValue('input[type=date]'), '2020-09-13');
    // Salir no pregunta por un borrador que no se va a guardar.
    await ana.click('[aria-label=Salir]'); await ana.waitForSelector('text=Editar visita');
    assert.equal((await local(ana)).draft, null);
    await ana.click('text=Editar visita'); await ana.goBack(); await ana.click('nav >> text=Sitios');
    await ana.waitForSelector('.diary'); assert.equal(await ana.locator('.notice.draft').count(), 0);
  });

  await step('guardar una edición sin cambios no sube nada', async () => {
    await ana.click('.rows >> text=Bar "El Ñu"'); await ana.click('text=Editar visita');
    await ana.context().setOffline(true);
    for (let i = 0; i < 6; i++) await next(ana);
    await ana.waitForSelector('text=Editar visita');
    assert.deepEqual([(await local(ana)).pending, (await local(ana)).draft], [[], null]);
    await ana.context().setOffline(false);
  });

  await step('retomar una edición de una visita que ha cambiado avisa antes de seguir', async () => {
    await ana.click('text=Editar visita'); await ana.fill('text=Nombre >> input', 'Mi cambio');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await remote({ note: 'Ajena 1' });
    await ana.click('.notice.draft >> text=Edición de Bar "El Ñu"');
    await ana.waitForSelector('text=Esta visita ha cambiado');
    await a11y(ana, 'visita cambiada');
    // Cerrar el aviso lleva a la ficha para ver qué ha cambiado, y no pierde nada.
    await ana.click('[aria-label=Cerrar]'); await ana.waitForSelector('text=Ajena 1');
    await ana.click('text=Editar visita'); await ana.click('text=Seguir con mis cambios');
    assert.equal(await ana.inputValue('text=Nombre >> input'), 'Mi cambio');
    await ana.reload(); await ana.waitForSelector('.editing');
    assert.equal(await ana.locator('dialog').count(), 0);
    // Si vuelve a cambiar, vuelve a avisar. Aparece sin tocar nada: recién salido, un dedo que iba a otra cosa no elige por la persona.
    await ana.evaluate(() => { new MutationObserver((_, o) => { const all = [...document.querySelectorAll('dialog .actions .btn')]; if (all.length) { globalThis.born = all.map((b) => b.disabled); o.disconnect(); } }).observe(document.body, { childList: true, subtree: true }); });
    await remote({ note: 'Ajena 2' }); await ana.waitForSelector('text=Esta visita ha cambiado'); assert.deepEqual(await ana.evaluate(() => globalThis.born), [true, true]);
    await ana.click('text=Editar la versión actual');
    assert.equal(await ana.inputValue('text=Nombre >> input'), 'Bar "El Ñu"');
    assert.equal((await local(ana)).draft.visit.note, 'Ajena 2');
    // Un borrador guardado por la versión anterior de la app también avisa.
    await ana.evaluate(() => globalThis.storeOld((s) => { delete s.draft.original; s.draft.baseVersion = 1; s.draft.visit.note = 'Vieja'; }));
    await ana.reload(); await ana.click('text=Editar la versión actual');
    await ana.click('[aria-label=Salir]'); await ana.waitForSelector('text=Ajena 2');
  });

  await step('+ con una edición a medias pregunta, y no la confunde con una visita nueva', async () => {
    await ana.click('text=Editar visita'); await ana.goBack();
    await plus(ana); await ana.waitForSelector('text=Siguiente');
    assert.equal(await ana.inputValue('text=Nombre >> input'), '');
    assert.equal(await ana.locator('.editing').count(), 0);
    await ana.click('[aria-label=Salir]'); await ana.waitForSelector('.diary');
    await ana.click('.rows >> text=Bar "El Ñu"'); await ana.click('text=Editar visita');
    await ana.fill('text=Nombre >> input', 'A medias');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await plus(ana); await ana.waitForSelector('text=Estás editando Bar "El Ñu"');
    await a11y(ana, 'edición a medias');
    await ana.click('text=Seguir editando');
    await ana.waitForSelector('.editing >> text=Bar "El Ñu"');
    assert.equal(await ana.inputValue('text=Nombre >> input'), 'A medias');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await plus(ana); await ana.click('text=Puntuar otro restaurante');
    await ana.waitForSelector('text=Siguiente');
    assert.equal(await ana.inputValue('text=Nombre >> input'), '');
    assert.notEqual((await local(ana)).draft.visit.id, 'v1');
    // Un borrador de visita nueva se retoma sin preguntar.
    await ana.fill('text=Nombre >> input', 'Nueva a medias');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador');
    await plus(ana); assert.equal(await ana.inputValue('text=Nombre >> input'), 'Nueva a medias');
    await ana.click('[aria-label=Salir]'); await ana.click('dialog >> text=Descartar');
  });

  await step('después de editar y guardar basta un «Volver»', async () => {
    await ana.click('nav >> text=Ranking'); await ana.click('.board >> text=Bar "El Ñu"'); await ana.click('text=Editar visita');
    await city(ana, 'Alboraya'); for (let i = 0; i < 6; i++) await next(ana);
    await ana.waitForSelector('.hero >> text=Alboraya');
    await ana.waitForSelector('main .notice', { state: 'detached' });
    await ana.click('[aria-label=Volver]');
    await ana.waitForSelector('.board');
    // Desde el aviso de la portada no hay ficha debajo: se vuelve a la portada.
    await ana.click('.board >> text=Bar "El Ñu"'); await ana.click('text=Editar visita'); await city(ana, 'Valencia');
    await ana.click('[aria-label=Salir]'); await ana.click('text=Dejar en borrador'); await ana.click('text=Continuar');
    for (let i = 0; i < 6; i++) await next(ana);
    await ana.waitForSelector('.hero >> text=Valencia'); await ana.click('[aria-label=Volver]'); await ana.waitForSelector('.diary');
  });

  await step('ranking por plato: familias, búsqueda, un puesto por restaurante y vuelta de la ficha', async () => {
    const plate = (id, name, n) => ({ id, name, scores: { 'p-ana': n }, skipped: [] });
    const visit = (id, restaurant, city, starters) => ({ id, restaurant, category: 'Bar', city, country: 'España', visitedAt: 1690000000000, diners: ['p-ana'], mainShared: true, starters, mains: [plate(`${id}m`, 'Principal 1', 9.9)], desserts: [], adjustments: {}, pricePerPerson: null, note: '' });
    for (const v of [visit('pl1', 'Casa Croqueta', 'Lugo', [plate('c1', 'Croqueta de setas', 6), plate('c2', 'Croquetas de jamón', 9.5)]), visit('pl2', 'La Freiduría', 'Burgos', [plate('c3', 'Croqueton', 8)])])
      assert.equal((await call(ana, 'PUT', `/groups/fundadores/visits/${v.id}`, { visit: v, baseVersion: 0 })).status, 201);
    await ana.reload(); await ana.click('nav >> text=Ranking'); await ana.click('text=Platos'); await ana.waitForSelector('.families');
    const titles = () => ana.locator('.board strong').allTextContents();
    // Primero sale lo guardado y después lo que se descarga.
    await ana.waitForSelector('.board >> text=Croquetas de jamón');
    assert.equal((await titles())[0], 'Croquetas de jamón'); assert.ok(!(await titles()).includes('Principal 1'));
    await ana.click('.families >> text=Croquetas'); await a11y(ana, 'platos');
    assert.deepEqual(await titles(), ['Croquetas de jamón', 'Croqueton']);
    await ana.waitForSelector('text=También: Croqueta de setas (6,00)'); await ana.waitForSelector('text=2 restaurantes, por su mejor plato');
    await ana.click('.board .row >> nth=1'); await ana.waitForSelector('h1 >> text=La Freiduría'); await ana.click('[aria-label=Volver]'); await ana.waitForSelector('.families');
    assert.deepEqual(await titles(), ['Croquetas de jamón', 'Croqueton']);
    await ana.click('.filter-btn'); await ana.selectOption('[aria-label=Ciudad]', 'Burgos'); assert.deepEqual(await titles(), ['Croqueton']);
    await ana.click('text=Quitar filtros'); await ana.fill('[aria-label="Buscar un plato"]', 'croqueta setas'); assert.deepEqual(await titles(), ['Croqueta de setas']);
    await ana.fill('[aria-label="Buscar un plato"]', 'zzz'); await ana.waitForSelector('text=Ningún plato así');
    for (const id of ['pl1', 'pl2']) assert.ok((await call(ana, 'DELETE', `/groups/fundadores/visits/${id}`)).status < 300);
    await ana.click('nav >> text=Sitios'); await ana.reload(); await ana.waitForSelector('.tabs');
  });
  await step('al volver de una ficha el ranking sigue como estaba; desde el menú empieza plegado', async () => {
    await ana.click('nav >> text=Ranking'); await ana.click('.filter-btn');
    await ana.selectOption('[aria-label=Cocina]', 'Bar'); await ana.fill('[aria-label=Buscar]', 'nu');
    await ana.click('.board >> text=Bar "El Ñu"'); await ana.click('[aria-label=Volver]');
    await ana.waitForSelector('.board');
    assert.deepEqual([await ana.inputValue('[aria-label=Cocina]'), await ana.inputValue('[aria-label=Buscar]'), await ana.locator('.board li').count()], ['Bar', 'nu', 1]);
    await ana.click('nav >> text=Sitios'); await ana.click('nav >> text=Ranking'); await ana.waitForSelector('.board');
    assert.equal(await ana.locator('.filters').count(), 0);
    assert.match(await ana.textContent('.filter-btn'), /Filtrar$/);
    // Repetir la pestaña no pierde lo elegido, ni al volver después de una ficha.
    await ana.click('text=GeoRanking'); await ana.click('.board >> text=España'); await ana.click('.board >> text=Valencia');
    await ana.click('nav >> text=Ranking');
    await ana.click('.board >> text=Bar "El Ñu"'); await ana.click('[aria-label=Volver]');
    await ana.click('.crumb >> text=España'); await ana.waitForSelector('text=Ciudades de España');
    // Al cambiar de grupo no se arrastran.
    await ana.click('.switcher'); await ana.click('dialog >> text=Los martes'); await ana.waitForSelector('text=Sitio del martes');
    assert.match(await ana.textContent('.filter-btn'), /Filtrar$/);
  });

  await step('una visita con un comensal eliminado del grupo se ve, se descarga y se arregla', async () => {
    const id = crypto.randomUUID();
    assert.equal((await call(ana, 'POST', `/groups/${g.id}/people`, { id, name: 'Temporal' })).status, 201);
    await sync(ana); await ana.waitForFunction(([g, id]) => globalThis.stored().data[g].people.some((p) => p.id === id), [g.id, id]);
    await ana.context().setOffline(true);
    await plus(ana); await fill(ana, 'Casa Temporal'); await next(ana); await ana.click('.chip >> text=Ana'); await ana.click('.chip >> text=Temporal');
    for (let i = 0; i < 5; i++) await next(ana);
    await ana.click('text=Guardar así'); await seen(ana);
    assert.equal((await call(elsewhere, 'DELETE', `/groups/${g.id}/people/${id}`)).status, 204);
    await ana.context().setOffline(false);
    await ana.waitForSelector('text=Hay comensales que no son del grupo'); await late(ana);
    await ana.waitForSelector('.hero >> text=Comensal eliminado');
    const [file] = await Promise.all([ana.waitForEvent('download'), ana.click('text=Descargar copia')]);
    const copy = JSON.parse(await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'));
    assert.deepEqual(copy.people.map((p) => p.name).sort(), ['Ana', 'Comensal eliminado']);
    await ana.click('text="Editar"'); await next(ana);
    await ana.waitForSelector('text=2 comensales');
    await a11y(ana, 'comensal eliminado');
    await ana.click('.chip >> text=Comensal eliminado'); await ana.waitForSelector('text=1 comensal');
    // Su sitio se queda, para que los demás no se muevan, pero ya no se puede elegir.
    assert.ok(await ana.locator('.chip', { hasText: 'Comensal eliminado' }).isDisabled());
    await ana.fill('text=¿Falta alguien? >> input', 'Sustituto'); await ana.click('text=Añadir'); await ana.waitForSelector('text=2 comensales');
    for (let i = 0; i < 5; i++) await next(ana);
    await ana.click('text=Guardar así');
    await ana.waitForSelector('main .notice', { state: 'detached' });
    const v = (await server(ana, g.id)).find((x) => x.restaurant === 'Casa Temporal');
    assert.equal(v.diners.length, 2); assert.ok(!v.diners.includes(id));
  });

  await step('lo rechazado se puede reintentar después de restaurar la visita', async () => {
    await ana.context().setOffline(true);
    await ana.click('text=Editar visita'); await city(ana, 'Burgos'); for (let i = 0; i < 6; i++) await next(ana);
    const { id } = (await local(ana)).pending[0].visit;
    await call(elsewhere, 'DELETE', `/groups/${g.id}/visits/${id}`);
    await ana.context().setOffline(false);
    await ana.waitForSelector('text=Esta visita está en la papelera'); await late(ana);
    await call(elsewhere, 'POST', `/groups/${g.id}/visits/${id}/restore`);
    await ana.click('text=Reintentar');
    await ana.waitForSelector('main .notice', { state: 'detached' });
    assert.equal((await server(ana, g.id)).find((x) => x.id === id).city, 'Burgos');
  });

  await step('si no se puede compartir ni copiar, el enlace queda a la vista', async () => {
    await ana.evaluate(() => { globalThis.allow = false; const no = () => Promise.reject(new DOMException('The request is not allowed', 'NotAllowedError'));
      navigator.share = ({ url }) => (globalThis.allow ? (globalThis.sent = url, Promise.resolve()) : no()); Object.defineProperty(navigator, 'clipboard', { value: { writeText: no } }); });
    await ana.click('[aria-label=Compartir]');
    assert.equal(await ana.inputValue('dialog input'), ana.url());
    await ana.click('[aria-label=Cerrar]');
    await ana.click('nav >> text=Grupo'); await ana.click('text=Invitar con un enlace');
    await ana.waitForSelector('text=Copia el enlace'); await a11y(ana, 'copiar enlace');
    const url = await ana.inputValue('dialog input');
    assert.match(url, /\/unirse\/.+/);
    await ana.click('dialog >> text="Compartir"'); assert.equal(await ana.inputValue('dialog input'), url);
    await ana.evaluate(() => { globalThis.allow = true; });
    await ana.click('dialog >> text="Compartir"'); await visibleToast(ana, 'Invitación enviada. Caduca en 14 días.');
    assert.equal(await ana.evaluate(() => globalThis.sent), url);
    assert.equal(await ana.locator('dialog').count(), 0);
  });

  await step('expulsar y anular invitaciones: pide confirmación, conserva las notas y el enlace deja de valer', async () => {
    const eva = await device(), { url } = (await call(ana, 'POST', `/groups/${g.id}/invites`, {})).body, path = new URL(url).pathname;
    await login(eva, 'Eva');
    const token = path.split('/').pop();
    assert.equal((await call(eva, 'POST', `/invites/${token}`, {})).status, 200);
    await eva.goto(`${BASE}/`); await eva.click('.switcher'); await eva.click('dialog >> text=Los martes'); await eva.waitForSelector('.diary .row');
    await sync(ana); await ana.click('li:has-text("Eva") >> text=Gestionar');
    await a11y(ana, 'gestionar con cuenta');
    await ana.click('text=Expulsar del grupo'); await ana.waitForSelector('text=¿Expulsar a Eva?');
    // Un fundador expulsado de un grupo privado lo sigue viendo: no se promete lo contrario.
    assert.match(await ana.innerText('dialog'), /Dejará de ser miembro del grupo y no podrá puntuar en él\./); assert.doesNotMatch(await ana.innerText('dialog'), /podrá ver/); await a11y(ana, 'expulsar');
    if (process.env.SHOTS) await ana.screenshot({ path: `${process.env.SHOTS}/expulsar.png` });
    await ana.click('dialog >> text="Cancelar"');
    assert.equal((await call(eva, 'GET', `/groups/${g.id}`)).status, 200);
    await ana.click('li:has-text("Eva") >> text=Gestionar'); await ana.click('text=Expulsar del grupo'); await ana.click('dialog >> text="Expulsar"');
    await visibleToast(ana, 'Eva ya no está en el grupo');
    await ana.click('li:has-text("Eva") >> text=Gestionar'); await ana.waitForSelector('text=Invitar a crear su cuenta'); await ana.click('[aria-label=Cerrar]');
    // A quien se expulsa se le retira el grupo del móvil y la app sigue funcionando.
    await sync(eva); await eva.waitForSelector('.switcher >> text=Constitución');
    assert.ok(!(await local(eva)).data[g.id]);
    assert.equal((await call(eva, 'POST', `/invites/${token}`, {})).status, 410);

    const again = new URL((await call(ana, 'POST', `/groups/${g.id}/invites`, {})).body.url).pathname;
    await ana.click('text=Anular invitaciones'); await a11y(ana, 'anular invitaciones'); await ana.click('dialog >> text="Anular"');
    await visibleToast(ana, 'Invitaciones anuladas');
    if (process.env.SHOTS) await ana.screenshot({ path: `${process.env.SHOTS}/grupo.png`, fullPage: true });
    await eva.goto(BASE + again); await eva.waitForSelector('text=Esta invitación ya no vale');
  });

  await step('si la red falla después de crear un grupo o un comensal, repetir no duplica', async () => {
    const lost = async (path, again) => {
      let first = true, gone; const cut = new Promise((ok) => { gone = ok; });
      await ana.route(path, async (r) => { if (r.request().method() !== 'POST' || !first) return r.continue(); first = false; await r.fetch(); await r.abort(); gone(); });
      // El aviso se va en cuanto se ve hecho: no se espera a verlo.
      await again(); await cut; await again();
      await ana.unroute(path);
    };
    await ana.fill('text=Añadir a alguien >> input', 'Repetida');
    await lost('**/people', () => ana.click('form >> text="Añadir"'));
    await ana.waitForSelector('.plain >> text=Repetida');
    await ana.waitForFunction(() => !document.querySelector('form.inline input').value);
    // Alguien la añade desde otro móvil: al decir que ya existe, se la ve.
    await call(elsewhere, 'POST', `/groups/${g.id}/people`, { id: crypto.randomUUID(), name: 'Ajena' });
    await ana.fill('text=Añadir a alguien >> input', 'ajena'); await ana.click('form >> text="Añadir"');
    await visibleToast(ana, 'Ya existe esa persona'); await ana.waitForSelector('.plain >> text=Ajena');
    await ana.click('.switcher'); await ana.fill('text=Crear un grupo privado >> input', 'Una vez');
    await lost('**/api/groups', () => ana.click('dialog >> text="Crear"'));
    await ana.waitForSelector('.switcher >> text=Una vez');
    assert.equal((await call(ana, 'GET', '/me')).body.groups.filter((x) => x.name === 'Una vez').length, 1);
    await ana.click('.switcher'); await ana.click('dialog >> text=Constitución');
  });

  await step('los textos largos sin espacios no ensanchan la pantalla ni tapan la nota', async () => {
    const problems = [], shots = process.env.SHOTS, W = (n, c = 'W') => c.repeat(n);
    await Promise.all([320, 360].map(async (width) => {
      const page = await device(), user = W(38) + width;
      await page.setViewportSize({ width, height: 640 });
      const look = async (where) => {
        for (const c of await cut(page)) problems.push(`${width} ${where}: ${c}`);
        const over = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
        if (over > 0) problems.push(`${width} ${where}: desborda ${over}px`);
        if (shots) await page.screenshot({ path: `${shots}/largo-${width}-${where}.png` });
      };
      await login(page, user); await page.waitForSelector('.diary');
      const { body: big } = await call(page, 'POST', '/groups', { name: W(60) });
      const people = (await call(page, 'GET', `/groups/${big.id}`)).body.people.map((p) => p.id), second = crypto.randomUUID();
      await call(page, 'POST', `/groups/${big.id}/people`, { id: second, name: W(60, 'M') }); people.push(second);
      const plate = (id, dinerId) => ({ id, name: W(120), scores: Object.fromEntries((dinerId ? [dinerId] : people).map((p) => [p, 10])), skipped: [], ...(dinerId && { dinerId }) });
      const visit = (id, visitedAt) => ({ id: `${id}-${width}`, restaurant: W(120), category: 'Hamburguesería', city: W(80), country: W(80, 'M'), visitedAt, diners: people, mainShared: false, starters: [plate('s'), { ...plate('s2'), skipped: people.slice(1) }], mains: people.map((p) => plate(p, p)), desserts: [plate('d')], adjustments: {}, pricePerPerson: 9999.99, note: W(400) });
      for (const v of [visit('l1', 1700000000000), visit('l2', 1690000000000)]) assert.equal((await call(page, 'PUT', `/groups/${big.id}/visits/${v.id}`, { visit: v, baseVersion: 0 })).status, 201);
      const { url } = (await call(page, 'POST', `/groups/${big.id}/invites`, {})).body;
      await page.reload(); await page.click('.switcher'); await look('hoja grupos'); await page.click('dialog >> .pick >> nth=1'); await page.waitForSelector('.diary .row'); await look('sitios');
      await page.click('nav >> text=Ranking'); await page.click('.filter-btn'); await look('ranking');
      await page.click('text=Platos'); await look('platos'); await page.fill('[aria-label="Buscar un plato"]', 'W'); await look('platos por sitio');
      await page.click('text=GeoRanking'); await look('países'); await page.click('.board .row'); await look('ciudades'); await page.click('.board .row'); await look('ciudad');
      await page.click('nav >> text=Grupo'); await look('grupo'); await page.click('text=Gestionar >> nth=0'); await look('hoja comensal'); await page.click('[aria-label=Cerrar]');
      await page.click('text=Cambiar nombre'); await look('hoja nombre'); await page.click('[aria-label=Cerrar]'); await page.click('text=Borrar grupo'); await look('hoja borrar'); await page.click('[aria-label=Cerrar]');
      await page.click('nav >> text=Cuenta'); await look('cuenta');
      await page.goto(`${BASE}/visita/${big.id}/l1-${width}`); await page.waitForSelector('text=Editar visita'); await look('ficha');
      await page.click('text=Editar visita'); await look('editar 1');
      for (const n of [2, 3, 4, 5, 6]) { await next(page); await look(`editar ${n}`); }
      await page.fill('textarea', 'x'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await look('borrador');
      await plus(page); await look('hoja edición'); await page.click('[aria-label=Cerrar]');
      await page.click('nav >> text=Cuenta'); await page.click('.block >> text=Cerrar sesión'); await look('hoja salir'); await page.click('text=Cancelar');
      await page.goto(`${BASE}/visita/${big.id}/l2-${width}`); await page.click('text=Editar visita'); await look('hoja borrador');
      await page.click('text=Perderlo y editar esta'); await page.click('[aria-label=Salir]');
      await call(page, 'DELETE', `/groups/${big.id}/visits/l2-${width}`);
      await page.click('nav >> text=Cuenta'); await page.click('text=Papelera'); await page.waitForSelector('dialog li'); await look('papelera'); await page.click('[aria-label=Cerrar]');
      // Una visita nueva, hasta la nota, que además no se puede subir.
      await page.route('**/visits/*', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 400, json: { error: 'No vale' } }) : r.continue()));
      await page.click('nav >> text=Sitios'); await plus(page); await fill(page, W(120)); await next(page);
      for (let i = 0; i < 2; i++) await page.click(`.chip >> nth=${i}`);
      for (let i = 0; i < 5; i++) await next(page);
      await page.click('text=Guardar así'); await page.waitForSelector('.reveal strong'); await look('nota');
      await page.click('text=Ver el detalle'); await look('rechazada sola'); await late(page); await page.waitForSelector('text=Reintentar'); await look('rechazada');
      await page.click('nav >> text=Sitios'); await page.waitForSelector('.notice.bad'); await look('aviso rechazada');
      const joiner = await device(); await joiner.setViewportSize({ width, height: 640 });
      await login(joiner, W(39, 'M') + (width === 320 ? 1 : 2), new URL(url).pathname); await joiner.waitForSelector('text=Unirme como');
      await joiner.click('.chip');
      for (const c of await cut(joiner)) problems.push(`${width} unirse: ${c}`);
      await Promise.all([page, joiner].map((p) => p.context().close()));
    }));
    assert.deepEqual(problems, []);
  });

  await step('con el texto ampliado o la pantalla estrecha no se corta nada', async () => {
    const problems = [], shots = process.env.SHOTS;
    const long = { id: 'larga', restaurant: 'Restaurante Asador Donostiarra', category: 'Hamburguesería', city: 'San Sebastián de los Reyes', country: 'España', visitedAt: 1700000000000, mainShared: false, diners: ['p-ana', 'p-carlos'], starters: [{ id: 's', name: 'Berenjenas', scores: { 'p-ana': 10 }, skipped: ['p-carlos'] }], mains: ['p-ana', 'p-carlos'].map((d) => ({ id: d, name: 'Chuletón', dinerId: d, scores: { [d]: 10 }, skipped: [] })), desserts: [], adjustments: { 'p-ana': { service: -0.5, price: -0.5 } }, pricePerPerson: 1234.56, note: '' };
    assert.equal((await call(ana, 'PUT', '/groups/fundadores/visits/larga', { visit: long, baseVersion: 0 })).status, 201);
    const sizes = [[320, 568, 16], [360, 740, 24], [390, 844, 32], [320, 568, 32]];
    await Promise.all(sizes.map(async ([width, height, font]) => {
      const page = await device();
      await page.setViewportSize({ width, height });
      await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: font } });
      const look = async (where) => { for (const c of [...await cut(page), ...await split(page)]) problems.push(`${width}/${font} ${where}: ${c}`); if (shots) await page.screenshot({ path: `${shots}/${width}-${font}-${where}.png`, fullPage: !where.startsWith('hoja') && where !== 'nota' }); };
      await login(page, 'Ana'); await page.waitForSelector('.diary');
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${font}px`);
      await look('sitios');
      await page.click('.switcher'); await look('hoja grupos'); await page.click('[aria-label=Cerrar]');
      await page.click('nav >> text=Ranking'); await page.click('.filter-btn'); await page.selectOption('[aria-label=Cocina]', 'Hamburguesería'); await look('ranking'); await page.click('text=Quitar filtros'); await look('ranking entero');
      await page.click('text="Platos"'); await look('platos'); await page.fill('[aria-label="Buscar un plato"]', 'chuletón'); await look('un plato');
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

  await step('una visita nueva sin nada escrito no es un borrador; con solo la fecha cambiada, sí', async () => {
    const page = await device(), title = 'text=Nombre >> input', draft = async () => (await local(page)).draft;
    const day = () => page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    await login(page, 'Ana'); await page.waitForSelector('.diary');
    const pick = async (name) => { await page.click('.switcher'); await page.click(`dialog >> text=${name}`); await page.waitForSelector(`.switcher >> text=${name}`); await page.waitForFunction(() => { const s = globalThis.stored(); return !!s.data[s.gid]; }); };
    await plus(page); await page.waitForSelector('.where >> text=Constitución');
    // Recargar, volver atrás y adelante no saca del formulario.
    await page.reload(); await page.waitForSelector(title);
    await page.goBack(); await page.waitForSelector('.diary'); await page.goForward(); await page.waitForSelector(title);
    await page.goBack(); await page.waitForSelector('.diary');
    assert.equal(await page.locator('.notice.draft').count(), 0);
    // Días después, y también si lo dejó guardado una versión anterior: fecha de hoy y grupo que se está viendo.
    const old = await page.evaluate(() => { globalThis.storeOld((s) => { s.draft.visit.visitedAt = 1700000012345; }); return JSON.parse(localStorage.getItem('restaurant-rater')).draft.visit.id; });
    await page.reload(); await page.waitForSelector('.diary');
    assert.equal(await page.locator('.notice.draft').count(), 0);
    await pick('Los martes');
    await plus(page); await page.waitForSelector('.where >> text=Los martes');
    assert.equal(await page.inputValue('input[type=date]'), await day());
    assert.notEqual((await draft()).visit.id, old);
    // Salir no pregunta, y editar otra tampoco.
    await page.click('[aria-label=Salir]'); await page.waitForSelector('.switcher');
    assert.equal(await page.locator('dialog').count(), 0); assert.equal(await draft(), null);
    await plus(page); await page.waitForSelector(title); await page.goBack();
    await page.click('text=Sitio del martes'); await page.click('text=Editar visita'); await page.waitForSelector('.editing >> text=Sitio del martes');
    await page.click('[aria-label=Salir]'); await page.click('nav >> text=Sitios');
    // Con solo la fecha cambiada se avisa y se retoma, aunque se esté viendo otro grupo.
    await plus(page); await page.fill('input[type=date]', '2021-05-05');
    await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    await page.waitForSelector('.notice.draft >> text=Visita a medias');
    await pick('Constitución'); await plus(page); await page.waitForSelector('.where >> text=Los martes');
    assert.equal(await page.inputValue('input[type=date]'), '2021-05-05');
    await page.click('[aria-label=Salir]'); await page.click('dialog >> text=Descartar');
    await page.context().close();
  });

  await step('quien administra cambia el nombre del grupo; el resto no ve la opción', async () => {
    const page = await device();
    await login(page, 'Ana'); await page.waitForSelector('.diary');
    const { body: mine } = await call(page, 'POST', '/groups', { name: 'Los jeuves' });
    await page.reload(); await page.click('.switcher'); await page.click('dialog >> text=Los jeuves'); await page.click('nav >> text=Grupo');
    await page.click('text=Cambiar nombre'); await a11y(page, 'nombre del grupo');
    assert.equal(await page.inputValue('dialog input'), 'Los jeuves');
    await page.context().setOffline(true);
    await page.fill('dialog input', 'Los jueves'); await page.click('dialog >> text=Guardar'); await visibleToast(page, 'Sin conexión');
    await page.context().setOffline(false);
    await page.click('dialog >> text=Guardar'); await page.waitForSelector('dialog', { state: 'detached' });
    await page.waitForSelector('.switcher >> text=Los jueves');
    await page.click('.switcher'); await page.waitForSelector('dialog >> text=Los jueves'); await page.click('[aria-label=Cerrar]');
    // Bea lo ve como fundadora y es miembro del público, pero no administra ninguno de los dos.
    await bea.goto(BASE); await bea.click('nav >> text=Grupo'); await bea.waitForSelector('text=Añadir a alguien');
    assert.equal(await bea.locator('text=Cambiar nombre').count(), 0);
    await bea.click('.switcher'); await bea.click('dialog >> text=Los jueves'); await bea.waitForSelector('text=Lo ves como fundador');
    assert.equal(await bea.locator('text=Cambiar nombre').count(), 0);
    assert.equal((await call(page, 'DELETE', `/groups/${mine.id}`)).status, 204);
    await page.context().close();
  });

  await step('un nombre escrito en la mesa sin añadir no se ignora, y sin red se puede seguir', async () => {
    const page = await device(), who = 'text=¿Falta alguien? >> input';
    await login(page, 'Ana'); await page.waitForSelector('.diary');
    await plus(page); await fill(page, 'Casa Mesa'); await next(page); await page.click('.chip >> text=Ana');
    await page.context().setOffline(true);
    await page.fill(who, 'Óscar'); await next(page);
    await visibleToast(page, '«Óscar» está sin añadir'); await page.waitForSelector('h1 >> text=Mesa');
    await page.click('text="Añadir"'); await visibleToast(page, 'Sin conexión');
    await page.fill(who, ' '); await next(page); await page.waitForSelector('h1 >> text=Entrantes');
    await page.context().setOffline(false);
    await page.click('text=Atrás'); await page.fill(who, 'Óscar'); await next(page); await visibleToast(page, '«Óscar» está sin añadir');
    await page.click('text="Añadir"'); await page.waitForSelector('text=2 comensales');
    await next(page); await page.waitForSelector('h1 >> text=Entrantes');
    await page.click('[aria-label=Salir]'); await page.click('dialog >> text=Descartar');
    await page.context().close();
  });

  await step('borrar una visita con una edición a medias avisa y no la deja en la portada', async () => {
    const page = await device();
    await login(page, 'Ana'); await page.waitForSelector('.diary');
    const { score, version, createdBy, canEdit, ...visit } = (await server(page)).find((v) => v.id === 'v1');
    assert.equal((await call(page, 'PUT', '/groups/fundadores/visits/papelera', { visit: { ...visit, id: 'papelera', restaurant: 'Casa Papelera' }, baseVersion: 0 })).status, 201);
    const open = `${BASE}/visita/fundadores/papelera`, title = 'text=Nombre >> input', draft = async () => (await local(page)).draft;
    await page.goto(open); await page.click('text=Editar visita'); await page.fill(title, 'Casa cambiada');
    await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    await page.goto(open); await page.click('text="Borrar"');
    await page.waitForSelector('text=Perderás los cambios que tienes a medias'); await a11y(page, 'borrar con edición');
    // Ni conservarla ni un fallo de red tocan lo escrito.
    await page.click('text=Conservar'); assert.equal((await draft()).visit.restaurant, 'Casa cambiada');
    await page.context().setOffline(true);
    await page.click('text="Borrar"'); await page.click('text=Borrar visita'); await visibleToast(page, 'Sin conexión');
    assert.equal((await draft()).visit.restaurant, 'Casa cambiada');
    await page.context().setOffline(false);
    await page.click('text=Borrar visita'); await page.waitForSelector('.diary');
    await page.waitForSelector('text=Casa Papelera', { state: 'detached' });
    assert.equal(await page.locator('.notice.draft').count(), 0); assert.equal(await draft(), null);
    // Al restaurarla vuelve como estaba y se edita sin avisos.
    await page.click('nav >> text=Cuenta'); await page.click('text=Papelera'); await page.click('li:has-text("Casa Papelera") >> text=Restaurar'); await page.waitForSelector('text=Visita restaurada');
    await page.goto(open); await page.click('text=Editar visita');
    assert.equal(await page.inputValue(title), 'Casa Papelera'); assert.equal(await page.locator('dialog').count(), 0);
    await page.click('[aria-label=Salir]'); await page.waitForSelector('text=Editar visita');
    // El borrador de otra visita no se toca ni se menciona.
    await plus(page); await page.fill(title, 'Otra cosa'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    await page.goto(open); await page.click('text="Borrar"'); await page.waitForSelector('text=Irá a la papelera');
    assert.equal(await page.locator('text=Perderás los cambios').count(), 0);
    await page.click('text=Borrar visita'); await page.waitForSelector('.notice.draft >> text=Otra cosa');
    await page.context().close();
  });

  await step('editar una visita nueva cuya respuesta se perdió no avisa de un conflicto que no existe', async () => {
    const page = await device();
    await login(page, 'Ana'); await page.waitForSelector('.diary');
    let first = true;
    await page.route('**/visits/*', async (r) => { if (!first) return r.continue(); first = false; await r.fetch(); await page.context().setOffline(true); await r.abort(); });
    await plus(page); await fill(page, 'Casa Eco'); await finish(page); await seen(page);
    await page.waitForSelector('text=Se subirá cuando haya conexión');
    assert.equal((await server(elsewhere)).filter((v) => v.restaurant === 'Casa Eco').length, 1);
    await page.click('text=Editar visita'); await city(page, 'Soria'); for (let i = 0; i < 6; i++) await next(page);
    await page.waitForSelector('.hero >> text=Soria');
    await page.context().setOffline(false);
    await page.waitForFunction(() => { const [p] = globalThis.stored().pending; return !p || p.error; });
    assert.deepEqual((await local(page)).pending, []);
    assert.deepEqual((await server(page)).filter((v) => v.restaurant === 'Casa Eco').map((v) => [v.city, v.version]), [['Soria', 2]]);
    await page.context().close();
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

  await step('la nota final: ni fiesta sin motivo, ni cerrada sin verla, ni otra vez al volver', async () => {
    const page = await device();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await login(page, 'Olga'); await page.click('.switcher');
    await page.fill('text=Crear un grupo privado >> input', 'Suspense'); await page.click('dialog >> text="Crear"'); await page.waitForSelector('.switcher >> text=Suspense');
    /** Puntúa y para en la animación, cuando ya admite toques. */
    const rate = async (name, score) => {
      await plus(page); await page.fill('text=Nombre >> input', name); await page.locator('text=Ciudad >> input').focus();
      // Un sitio ya conocido se completa solo.
      if (!await page.inputValue('text=Ciudad >> input')) await fill(page, name);
      await next(page);
      if (!await page.locator('.chip[aria-pressed=true]').count()) await page.click('.chip >> text=Olga');
      await next(page); await page.click('text=Sin entrantes'); await next(page);
      if (score === null) await page.locator('text=No probó').first().click(); else await page.locator('input[type=range]').first().fill(String(score));
      await next(page); await page.click('text=Sin postre'); await next(page); await next(page);
      if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
      await page.waitForSelector('text=Contando los votos'); await page.waitForTimeout(800);
    };
    const line = () => page.textContent('.reveal-line'), extras = () => page.$$eval('.crown, .rain, .fly', (l) => l.map((x) => x.getAttribute('class')).sort()), tap = () => page.mouse.click(195, 20);
    await rate('Casa Sin Nota', null);
    // El vapor sale por encima de la campana: no se puede recortar.
    assert.equal(await page.$eval('.cloche', (e) => getComputedStyle(e).overflow), 'visible');
    await tap(); assert.equal(await line(), 'Nota final: –. Sin nota');
    await page.keyboard.press('Escape'); await page.waitForSelector('.reveal', { state: 'detached' });
    // Dos toques seguidos donde va a salir el botón no lo pulsan, pero el foco y el teclado siguen.
    await rate('Casa Nueve', 9);
    const { x, y, width, height } = await page.locator('.reveal .btn').boundingBox();
    for (const wait of [200, 0]) { await page.mouse.click(x + width / 2, y + height / 2); await page.waitForTimeout(wait); }
    assert.match(await line(), /^Nota final: 9,00\. ¡Directo al número 1!Número 1 en Suspense$/); assert.deepEqual(await extras(), ['crown', 'rain']);
    await page.focus('.reveal .btn'); await page.waitForTimeout(800); await page.keyboard.press('Enter'); await page.waitForSelector('.reveal', { state: 'detached' });
    // Ya era el número 1 y lo sigue siendo por la media, no por este 3.
    await rate('Casa Nueve', 3); await tap();
    assert.match(await line(), /^Nota final: 3,00\. Con el hambre que traíamos…Número 1 en Suspense, por la media de sus 2 visitas$/); assert.deepEqual(await extras(), ['fly']);
    await seen(page);
    // Salir a medias con «atrás» la da por vista.
    await rate('Casa Atrás', 5); await page.goBack(); await page.waitForSelector('.reveal', { state: 'detached' });
    await page.goForward(); await page.waitForSelector('text=Editar visita'); assert.equal(await page.textContent('h1'), 'Casa Atrás'); assert.equal(await page.locator('.reveal').count(), 0);
    await page.context().close();
  });

  await step('sin la lista de ciudades cargada, «No está» espera, pero nunca falta', async () => {
    const input = 'text=Ciudad >> input', none = 'text=No está: usar «Bilbao»';
    const start = async (answer) => {
      const page = await device(); await page.context().route('**/ciudades.json', answer);
      await login(page, 'Ana'); await page.waitForSelector('.diary'); await plus(page); await page.fill(input, 'Bilbao');
      return page;
    };
    let load; const loaded = new Promise((ok) => { load = ok; });
    await Promise.all([
      // Tarda: primero llega el servidor, sin nada, y «No está» no sale hasta que está la lista.
      start(async (r) => { await loaded; await r.continue(); }).then(async (page) => {
        await page.waitForTimeout(1500); assert.equal(await page.locator('[role=option]').count(), 0);
        load(); await page.waitForSelector('[role=option] >> text=Bilbao >> nth=0'); await page.waitForSelector(none);
        assert.match((await page.$$eval('[role=option]', (l) => l.map((x) => x.textContent))).at(-1), /^No está/); await page.context().close();
      }),
      // No carga o no contesta: se puede seguir igual.
      ...[(r) => r.abort(), () => {}].map((answer) => start(answer).then(async (page) => { await page.click(none); await page.selectOption('.city select', 'España'); await page.context().close(); })),
    ]);
  });

  /** Un grupo recién hecho con sus visitas, abierto en un móvil nuevo. */
  const group = async (who, name, visits = []) => {
    const page = await device();
    await login(page, who); await page.waitForSelector('.diary');
    const { body: mine } = await call(page, 'POST', '/groups', { name });
    const me = (await call(page, 'GET', `/groups/${mine.id}`)).body.people[0].id;
    for (const v of visits) {
      const plates = (names) => names.map(([n, x], i) => ({ id: `${n}${i}`, name: n, scores: { [me]: x }, skipped: [] }));
      const visit = { category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1700000000000, diners: [me], mainShared: true, adjustments: {}, pricePerPerson: null, note: '', ...v, id: `${name}-${v.id}`, starters: plates(v.starters ?? []), mains: plates(v.mains ?? [['Uno', 7]]), desserts: [] };
      assert.equal((await call(page, 'PUT', `/groups/${mine.id}/visits/${visit.id}`, { visit, baseVersion: 0 })).status, 201);
    }
    await page.reload(); await page.click('.switcher'); await page.click(`dialog >> text="${name}"`); await page.waitForSelector(`.switcher >> text=${name}`);
    return { page, gid: mine.id, me };
  };
  const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  const at = async (page, selector) => { const b = await page.locator(selector).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

  await step('un doble toque no se salta pantallas ni guarda sin querer; ir rápido y el teclado, sí avanzan', async () => {
    const { page } = await group('Dora', 'Toques'), title = () => page.textContent('h1');
    const twice = async (selector, delay = 120) => { const [x, y] = await at(page, selector); await page.mouse.click(x, y); await page.waitForTimeout(delay); await page.mouse.click(x, y); await page.waitForTimeout(450); };
    await twice('[aria-label="Puntuar un restaurante"]'); assert.equal(await page.locator('.toast span').count(), 0);
    await fill(page, 'Casa Toques'); await twice('.rate-foot .primary'); assert.equal(await title(), 'Mesa');
    await page.click('.chip >> text=Dora');
    for (const name of ['Entrantes', 'Principales', 'Postres', 'Servicio y precio']) { await twice('.rate-foot .primary', name === 'Entrantes' ? 20 : 250); assert.equal(await title(), name); }
    assert.equal((await local(page)).pending.length, 0);
    // Tampoco hacia atrás, ni donde «Atrás» desaparece y queda «Siguiente».
    await twice('.rate-foot >> text=Atrás'); assert.equal(await title(), 'Postres');
    for (let i = 0; i < 3; i++) await page.press('.rate-foot >> text=Atrás', 'Enter');
    assert.equal(await title(), 'Mesa'); await twice('.rate-foot >> text=Atrás'); assert.equal(await title(), 'Restaurante');
    // Quien va rápido, a medio segundo por pantalla, no pierde ningún toque.
    for (const name of ['Mesa', 'Entrantes']) { const [x, y] = await at(page, '.rate-foot .primary'); await page.mouse.click(x, y); await page.waitForTimeout(500); assert.equal(await title(), name); }
    // Repetir sobre el mismo botón vale siempre.
    const [x, y] = await at(page, '[aria-label="Más: Platos"]'); for (let i = 0; i < 4; i++) await page.mouse.click(x, y);
    assert.equal(await page.textContent('.stepper output'), '5');
    for (const name of ['Principales', 'Postres', 'Servicio y precio']) { await next(page); assert.equal(await title(), name); }
    // El aviso de notas sin tocar no se acepta con el mismo doble toque, ni «Borrar» pasa de la ficha a confirmarse.
    await twice('.rate-foot .primary'); assert.equal(await page.locator('text=Guardar así').count(), 1); assert.equal((await local(page)).pending.length, 0);
    await page.click('text=Guardar así'); await seen(page);
    await page.click('text=Editar visita'); for (let i = 0; i < 5; i++) await next(page);
    await page.fill('textarea', 'Cambio'); await twice('.rate-foot .primary'); await page.waitForSelector('text=Editar visita'); assert.match(page.url(), /visita/);
    await page.context().close();
  });

  await step('el segundo toque de un doble toque tampoco pone el foco en un campo de texto; uno aparte, sí', async () => {
    await (await group('Fermín', 'Foco')).page.context().close();
    const page = await device('light', { hasTouch: true, isMobile: true }), focused = () => page.evaluate(() => document.activeElement.tagName);
    await login(page, 'Fermín'); await page.click('.switcher'); await page.click('dialog >> text="Foco"'); await page.waitForSelector('.switcher >> text=Foco'); await page.waitForTimeout(450); await page.tap('[aria-label="Puntuar un restaurante"]'); await page.waitForTimeout(450);
    await page.fill('text=Nombre >> input', 'Casa Foco'); await page.selectOption('text=Cocina >> select', 'Bar'); await city(page, 'Lugo'); await page.waitForTimeout(450);
    // En la pantalla siguiente, un campo justo donde estaba «Siguiente».
    const [x, y] = await at(page, '.rate-foot .primary'); await page.evaluate((top) => { const s = document.styleSheets[0]; s.insertRule(`.inline input { position: fixed; z-index: 9; left: 0; width: 100%; top: ${top}px; height: 60px; }`, s.cssRules.length); }, y - 30);
    await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y); await page.waitForTimeout(450);
    assert.deepEqual([await page.textContent('h1'), await focused()], ['Mesa', 'H1']);
    await page.touchscreen.tap(x, y); assert.equal(await focused(), 'INPUT');
    await page.context().close();
  });

  await step('al borrar una visita de un grupo que no es el elegido, se dice de cuál es la papelera', async () => {
    const { page, gid } = await group('Nerea', 'Lunes', [{ id: 'l1', restaurant: 'Casa Lunes' }, { id: 'l2', restaurant: 'Casa Martes' }]);
    await page.goto(`${BASE}/visita/${gid}/Lunes-l1`); await page.click('text="Borrar"'); await page.click('text=Borrar visita'); await visibleToast(page, 'Puedes restaurarla desde Cuenta.');
    await page.click('.switcher'); await page.click('dialog >> text="Constitución"'); await page.waitForSelector('.switcher >> text=Constitución');
    await page.goto(`${BASE}/visita/${gid}/Lunes-l2`); await page.click('text="Borrar"'); await page.click('text=Borrar visita'); await visibleToast(page, 'Puedes restaurarla desde Cuenta, eligiendo Lunes.');
    await page.context().close();
  });

  await step('la ciudad que escribe la persona sustituye a la que rellena la app', async () => {
    const { page } = await group('Ciro', 'Rellenos', [{ id: 'a', restaurant: 'Casa Norte', city: 'Bilbao', mains: [['Uno', 7]] }]), input = 'text=Ciudad >> input';
    for (const go of [() => page.click(input), () => page.locator(input).focus()]) {
      await plus(page); await page.fill('text=Nombre >> input', 'Casa Norte'); await page.focus('text=Nombre >> input'); await go();
      assert.equal(await page.inputValue(input), 'Bilbao');
      await page.keyboard.type('Valencia'); assert.equal(await page.inputValue(input), 'Valencia');
      // Un segundo toque sí deja corregir una letra.
      await page.click('[role=option] >> text="Valencia" >> nth=0'); await page.locator('text=Nombre >> input').focus(); await page.click(input); await page.waitForTimeout(450); await page.click(input); await page.keyboard.press('End'); await page.keyboard.type('x');
      assert.equal(await page.inputValue(input), 'Valenciax');
      await page.click('[aria-label=Salir]'); await page.click('dialog >> text=Descartar'); await page.waitForSelector('.diary');
    }
    await page.context().close();
  });

  await step('ranking: países, ciudades, «Mejor» y lista cuadran, y filtrar no cambia la nota', async () => {
    const { page, gid } = await group('Gema', 'Cuadrar', [
      { id: '1', restaurant: 'Dos Caras', category: 'Bar', city: 'Lugo', mains: [['Paella mixta', 10]] }, { id: '2', restaurant: 'Dos Caras', category: 'Española', city: 'Lugo', visitedAt: 1710000000000, mains: [['Paella mixta', 4]] },
      { id: '3', restaurant: 'Fijo', category: 'Bar', city: 'Lugo', mains: [['Arroz negro', 8]] }, { id: '4', restaurant: 'Lejos', category: 'Bar', city: 'Burgos', mains: [['Tarta', 9], ['Croquetas', 9], ['Flan', 5], ['Café', 5]] },
      { id: '5', restaurant: 'Pub', category: 'Bar', city: 'Londres', country: 'Inglaterra', mains: [['Pastel', 6]] }, { id: '6', restaurant: 'Taberna', category: 'Bar', city: 'Londres', country: 'Reino Unido', mains: [['Pastel', 5]] },
    ]);
    const rows = () => page.locator('.board li').evaluateAll((l) => l.map((x) => [x.querySelector('strong').textContent, x.querySelector('.score').textContent, x.querySelector('small').innerText.match(/Mejor: (.*)/)?.[1]]));
    await page.click('nav >> text=Ranking');
    assert.deepEqual((await rows()).slice(0, 3).map((r) => r.slice(0, 2)), [['Fijo', '8,00'], ['Dos Caras', '7,00'], ['Lejos', '7,00']].sort((a, b) => b[1].localeCompare(a[1])));
    // Dos Caras es de las dos cocinas y conserva su media en cualquiera.
    await page.click('.filter-btn'); await page.selectOption('[aria-label=Cocina]', 'Española');
    assert.deepEqual((await rows())[0].slice(0, 2), ['Dos Caras', '7,00']); assert.match(await page.textContent('.board small'), /Española · Lugo · media de 2 visitas/);
    await page.click('text=Platos'); await page.waitForSelector('.families'); await page.selectOption('[aria-label=Cocina]', 'Española');
    assert.deepEqual((await rows()).map((r) => r.slice(0, 2)), [['Paella mixta', '7,00']]); assert.match(await page.textContent('.board small'), /media de 2 visitas/); await shot(page, 'platos-media');
    await page.click('text=GeoRanking');
    const countries = await rows();
    assert.deepEqual(countries, [['España', '7,33', 'Fijo'], ['Reino Unido', '5,50', 'Pub']]);
    await shot(page, 'georanking');
    for (const [country] of countries) {
      await page.click(`.board >> text="${country}"`); await page.waitForSelector('.crumb');
      for (const [name, score, best] of await rows()) {
        await page.waitForTimeout(450); await page.click(`.board >> text="${name}"`); await page.waitForSelector('text=/restaurantes?, media/');
        assert.equal((await page.textContent('.count span')).split('media ')[1], score); assert.equal((await rows())[0][0], best);
        await page.click('.crumb'); await page.waitForSelector('text=Ciudades de');
      }
      await page.waitForTimeout(450); await page.click('.crumb'); await page.waitForSelector('text=Países, por');
    }
    // El «atrás» del móvil hace lo mismo que ese botón, vuelve de una ficha a donde se estaba y, desde los países, sale.
    const back = async (text) => { await page.goBack(); await page.waitForSelector(text); assert.equal(new URL(page.url()).pathname, '/ranking'); await page.waitForTimeout(450); };
    await page.click('.board >> text="España"'); await page.waitForSelector('text=Ciudades de España'); await back('text=Países, por');
    await page.click('.board >> text="España"'); await page.waitForSelector('text=Ciudades de España'); await page.waitForTimeout(450); await page.click('.board >> text="Lugo"'); await page.waitForSelector('text=2 restaurantes, media'); await page.waitForTimeout(450);
    await page.click('.board >> text="Fijo"'); await page.waitForSelector('.hero'); await page.goBack(); await page.waitForSelector('text=2 restaurantes, media');
    await back('text=Ciudades de España'); await page.click('nav >> text=Grupo'); await page.waitForSelector('text=Comensales'); await page.goBack(); await page.waitForSelector('text=Ciudades de España');
    await back('text=Países, por'); await page.click('text="Platos"'); await page.waitForSelector('.families'); await page.goBack(); await page.waitForSelector('.diary');
    // En la ficha, los empatados comparten etiqueta.
    await page.goto(`${BASE}/visita/${gid}/Cuadrar-4`); await page.waitForSelector('.plate');
    assert.deepEqual(await page.$$eval('.plate h3', (l) => l.map((x) => x.textContent)), ['TartaEl mejor', 'CroquetasEl mejor', 'FlanEl peor', 'CaféEl peor']); await shot(page, 'empates');
    await page.context().close();
  });

  await step('platos: sin nombres se explica qué falta, y al volver la familia elegida está a la vista', async () => {
    const none = await group('Nil', 'Sin nombres', [{ id: 'a', restaurant: 'Uno', mains: [['Principal 1', 7], ['Principal de Rosa', 9]] }]);
    await none.page.click('nav >> text=Ranking'); await none.page.click('text=Platos'); await none.page.waitForSelector('text=Aún no hay platos con nombre');
    assert.equal(await none.page.locator('text=/de 0|Quita/i').count(), 0); await a11y(none.page, 'platos sin nombre'); await shot(none.page, 'platos-sin-nombre'); await none.page.context().close();
    const many = ['Hamburguesa', 'Pizza', 'Croquetas', 'Tarta de queso', 'Tiramisú', 'Torrija', 'Brownie', 'Flan', 'Ramen', 'Tacos', 'Nachos', 'Gildas', 'Pulpo', 'Ostras'].map((n) => [n, 7]);
    const { page } = await group('Vera', 'Familias', ['A', 'B', 'C'].map((r) => ({ id: r, restaurant: `Sitio ${r}`, mains: many })));
    await page.click('nav >> text=Ranking'); await page.click('text=Platos');
    const chip = page.locator('.families .chip').last(), label = await chip.textContent();
    await chip.click(); await page.click('.board .row >> nth=0'); await page.waitForSelector('.hero'); await page.click('[aria-label=Volver]'); await page.waitForSelector('.families');
    assert.equal(await page.textContent('.families [aria-pressed=true]'), label);
    assert.ok(await page.$eval('.families [aria-pressed=true]', (e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; })); await shot(page, 'familia-visible');
    // Con el teclado, lo que desaparece al pulsarlo no se lleva el foco.
    const focused = () => page.evaluate(() => document.activeElement.className + '|' + document.activeElement.textContent.slice(0, 12));
    await page.focus('text=Quitar filtros'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement.matches('.filter-btn'));
    await page.focus('text=Ver los 42'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement.matches('.row')); assert.match(await focused(), /^row\|31/);
    await page.context().close();
  });

  await step('al cambiar de pantalla cambian el título y el foco', async () => {
    const page = await device(), title = (t) => page.waitForFunction((x) => document.title === x && document.activeElement.tagName === 'H1', t);
    await page.goto(`${BASE}/`); await page.waitForSelector('.diary'); assert.equal(await page.title(), 'Restaurant Rater');
    for (const [tab, name] of [['Ranking', 'Ranking'], ['Grupo', 'Grupo'], ['Cuenta', 'Cuenta']]) { await page.focus(`nav >> text=${tab}`); await page.keyboard.press('Enter'); await title(`${name} - Restaurant Rater`); }
    await page.click('nav >> text=Sitios'); await title('Restaurant Rater');
    await page.click('.rows a >> nth=0'); await page.waitForFunction(() => document.activeElement.tagName === 'H1' && document.title.startsWith(document.activeElement.textContent));
    await page.goBack(); await title('Restaurant Rater');
    // Una dirección mal escrita se explica en vez de quedarse en blanco.
    for (const bad of ['/visita/%E0%A4%A/x', '/%', '/unirse/%zz']) { await page.goto(BASE + bad); await page.waitForSelector('main :is(h1, h2)'); }
    await page.context().close();
  });

  await step('con red lenta, + da señal y no abre el formulario si ya se está en otra pantalla', async () => {
    const page = await device(), add = '[aria-label="Puntuar un restaurante"]';
    await login(page, 'Ana'); await page.waitForSelector('.diary');
    const slow = async () => { let open; const wait = new Promise((ok) => { open = ok; }); await page.evaluate(() => localStorage.clear()); await page.route('**/api/me', async (r) => { await wait; await r.continue().catch(() => {}); }); await page.goto(BASE); await page.waitForSelector('.tabs'); return async () => { open(); await page.unroute('**/api/me'); }; };
    let release = await slow();
    await page.click(add); await page.waitForSelector(`${add}[aria-busy=true]`); await visibleToast(page, 'Cargando…'); await shot(page, 'mas-lento');
    await page.click('nav >> text=Cuenta'); await release();
    await page.waitForSelector(`${add}[aria-busy=false]`); await page.waitForTimeout(300);
    assert.match(page.url(), /cuenta$/); assert.equal((await local(page)).draft, null);
    release = await slow(); await page.click(add); await page.waitForSelector(`${add}[aria-busy=true]`); await release();
    await page.waitForSelector('.rate'); assert.equal(await page.locator('.toast span').count(), 0);
    await page.context().close();
  });

  await step('lo que dejó otra cuenta en este móvil no se sube sin preguntar', async () => {
    const { page, gid } = await group('Rosa', 'Compartido');
    await page.context().setOffline(true); await plus(page); await fill(page, 'Casa de Rosa'); await finish(page, 'Rosa'); await seen(page);
    // Caduca su sesión y entra otra persona, que también es del grupo.
    const { url } = (await (async () => { await page.context().setOffline(false); return call(page, 'POST', `/groups/${gid}/invites`, {}); })()).body;
    await page.waitForFunction(() => !globalThis.stored().pending.length);
    await page.route('**/visits/*', (r) => r.abort()); await plus(page); await fill(page, 'Casa Pendiente'); await finish(page, 'Rosa'); await seen(page);
    await page.waitForFunction(() => globalThis.stored().pending.length === 1); await page.context().clearCookies(); await page.unroute('**/visits/*');
    await login(page, 'Blas', new URL(url).pathname); await page.click('text=Unirme como Blas'); await page.waitForSelector('.switcher >> text=Compartido');
    await page.waitForSelector('text=que no se guardaron con tu cuenta'); await a11y(page, 'aviso de otra cuenta'); await shot(page, 'otra-cuenta-portada');
    await noticeButtons(page, 1, 'otra-cuenta');
    assert.ok(!(await server(page, gid)).some((v) => v.restaurant === 'Casa Pendiente'));
    await page.click('.notice >> text=Casa Pendiente'); await page.waitForSelector('text=Rosa dejó esta visita sin subir en este móvil'); await a11y(page, 'ficha de otra cuenta'); await shot(page, 'otra-cuenta-ficha');
    assert.equal(await page.locator('text=Editar visita').count(), 0);
    await page.click('text=Subir con mi cuenta'); await page.waitForSelector('main .notice', { state: 'detached' });
    assert.ok((await server(page, gid)).some((v) => v.restaurant === 'Casa Pendiente')); assert.deepEqual((await local(page)).pending, []);
    await page.context().close();
  });

  await step('lo que dejó otra cuenta no se ofrece subirlo ni seguirlo a quien no es del grupo', async () => {
    const { page } = await group('Iria', 'Solo de Iria');
    await page.route('**/visits/*', (r) => r.abort()); await plus(page); await fill(page, 'Casa Privada'); await finish(page, 'Iria'); await seen(page);
    await page.waitForFunction(() => globalThis.stored().pending.length === 1);
    await plus(page); await fill(page, 'Casa a Medias'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await page.waitForSelector('.notice.draft');
    await page.context().clearCookies(); await page.unroute('**/visits/*'); await login(page, 'Tomás'); await page.waitForSelector('text=que no se guardaron con tu cuenta'); await late(page);
    await page.click('.notice >> text=Casa Privada'); await page.waitForSelector('text=Con la tuya no se puede.'); await a11y(page, 'ficha ajena de otro grupo');
    assert.equal(await page.locator('text=Subir con mi cuenta').count(), 0); assert.equal(await page.locator('text=Descargar copia').count(), 1);
    await page.click('[aria-label=Volver]'); await page.click('.notice.draft'); await page.waitForSelector('text=Con la tuya no se puede guardar'); await a11y(page, 'borrador ajeno de otro grupo');
    assert.equal(await page.locator('text=Seguir con mi cuenta').count(), 0);
    // Cierra sesión y vuelve Iria: todo sigue ahí, en su grupo, y se sube.
    await page.click('[aria-label=Salir]'); await page.click('nav >> text=Cuenta'); await page.click('text=Cerrar sesión'); await page.waitForSelector('.diary');
    await login(page, 'Iria'); await page.waitForSelector('.switcher >> text=Solo de Iria'); await page.waitForFunction(() => !globalThis.stored().pending.length);
    await page.waitForSelector('.diary >> text=Casa Privada'); await page.waitForSelector('.notice.draft >> text=Casa a Medias a medias');
    await page.context().close();
  });

  await step('quien no puede puntuar en el grupo que ve va al suyo, si solo tiene uno', async () => {
    const { page, gid } = await group('Valeria', 'Mesa de Valeria');
    await page.click('.switcher'); await page.click('dialog .pick >> text=Constitución'); await page.waitForSelector('.diary');
    await plus(page); await page.waitForSelector('.where >> text=Mesa de Valeria'); assert.equal((await local(page)).draft.gid, gid);
    await page.click('[aria-label=Salir]'); await page.waitForSelector('.switcher >> text=Mesa de Valeria');
    // Con dos no se elige por ella, y sin ninguno se le dice que lo cree.
    await call(page, 'POST', '/groups', { name: 'Otra mesa' }); await page.click('.switcher'); await page.click('dialog .pick >> text=Constitución'); await page.waitForFunction(() => globalThis.stored().me.groups.length === 3);
    await plus(page); await visibleToast(page, 'Cambia a uno de tus grupos arriba'); assert.equal(await page.locator('.rate').count(), 0);
    await page.context().close();
    const alone = await device(); await login(alone, 'Sola'); await alone.waitForSelector('.diary'); await plus(alone); await visibleToast(alone, 'Crea tu grupo arriba'); await alone.context().close();
  });

  await step('una visita importada con un precio de más decimales se puede editar', async () => {
    const { page, gid } = await group('Zoe', 'Precios');
    const [{ id: zoe, name }] = (await call(page, 'GET', `/groups/${gid}`)).body.people;
    const v = { id: 'cara', restaurant: 'Casa Cara', category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1700000000000, diners: [zoe], mainShared: true, starters: [], mains: [{ id: 'm', name: 'Uno', scores: { [zoe]: 7 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: 23.4567, note: '' };
    assert.equal((await call(page, 'POST', `/groups/${gid}/import`, { people: [{ id: zoe, name }], visits: [v] })).body.visits, 1);
    // Y una que se hubiera guardado así antes: este móvil la recibe con todos sus decimales.
    await page.route(`**/api/groups/${gid}`, async (r) => { const res = await r.fetch(), d = await res.json(); for (const x of d.visits) x.pricePerPerson = 23.4567; await r.fulfill({ response: res, json: d }); });
    await page.goto(`${BASE}/visita/${gid}/cara`); await page.waitForFunction(() => Object.values(globalThis.stored().data).some((d) => d.visits.some((x) => x.pricePerPerson === 23.4567))); await page.unrouteAll({ behavior: 'wait' });
    await page.click('text=Editar visita'); for (let i = 0; i < 5; i++) await next(page);
    assert.equal(await page.inputValue('text=Precio por persona >> input'), '23,46');
    await page.fill('text=Comentario >> textarea', 'Buena'); await next(page); await page.waitForSelector('blockquote >> text=Buena');
    await page.waitForFunction(() => !globalThis.stored().pending.length); assert.deepEqual((await server(page, gid)).map((x) => [x.pricePerPerson, x.note]), [[23.46, 'Buena']]);
    await page.context().close();
  });

  await step('el borrador que dejó otra cuenta dice de quién es y pregunta antes de seguirlo', async () => {
    const { page, gid } = await group('Olga', 'De dos');
    const { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body;
    const leave = async (name) => { await plus(page); await fill(page, name); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await page.waitForSelector(`.notice.draft >> text=/^${name} a medias$/`); };
    await leave('Casa de Olga');
    // Caduca su sesión y entra otra persona del grupo.
    await page.context().clearCookies(); await login(page, 'Raúl', new URL(url).pathname); await page.click('text=Unirme como Raúl');
    await page.waitForSelector('.notice.draft >> text=Casa de Olga a medias, de Olga'); await a11y(page, 'portada con borrador ajeno');
    for (const open of [() => plus(page), () => page.click('.notice.draft')]) {
      await open(); await page.waitForSelector('h1 >> text=Borrador de Olga'); await page.waitForSelector('text=Olga dejó a medias en este móvil Casa de Olga');
      assert.equal(await page.locator('text=Nombre >> input').count(), 0);
      await a11y(page, 'borrador ajeno'); await shot(page, 'borrador-ajeno');
      await page.click('[aria-label=Salir]'); await page.waitForSelector('.notice.draft');
    }
    assert.equal((await local(page)).draft.by.name, 'Olga');
    await plus(page); await page.click('text=Seguir con mi cuenta'); assert.equal(await page.inputValue('text=Nombre >> input'), 'Casa de Olga');
    await page.waitForFunction(() => document.activeElement?.matches('.rate h1'));
    await finish(page, 'Raúl'); await seen(page); await page.waitForFunction(() => !globalThis.stored().pending.length);
    assert.ok((await server(page, gid)).find((v) => v.restaurant === 'Casa de Olga')?.canEdit);
    // Descartarlo deja sitio al propio.
    await page.evaluate(() => { const k = 'restaurant-rater:borrador', id = crypto.randomUUID(); localStorage.setItem(k, JSON.stringify({ by: { id: 'x', name: 'Olga' }, gid: globalThis.stored().gid, baseVersion: 0, step: 0, visit: { id, restaurant: 'Otra', category: '', city: '', country: '', visitedAt: 1, diners: [], mainShared: false, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '' } })); });
    await page.goto(BASE); await plus(page); await page.click('text=Descartar el borrador'); await page.waitForSelector('.diary');
    assert.equal(await page.locator('.notice.draft').count(), 0);
    await plus(page); assert.equal(await page.inputValue('text=Nombre >> input'), '');
    await page.context().close();
  });

  await step('restaurar sin cambios lo que se estaba editando no es un cambio', async () => {
    const { page, gid } = await group('Pilar', 'Papelera');
    await plus(page); await fill(page, 'Casa Vuelta'); await finish(page, 'Pilar'); await seen(page); await page.waitForFunction(() => !globalThis.stored().pending.length);
    const { id } = (await server(page, gid))[0], path = `/groups/${gid}/visits/${id}`;
    await page.click('text=Editar visita'); await city(page, 'Soria');
    await call(page, 'DELETE', path); await call(page, 'POST', `${path}/restore`);
    await page.reload(); await page.waitForFunction(() => globalThis.stored().draft?.baseVersion === 3);
    assert.equal(await page.locator('dialog').count(), 0); assert.equal(await page.inputValue('text=Ciudad >> input'), 'Soria');
    await finish(page, 'Pilar'); await page.waitForSelector('.hero >> text=Soria'); await page.waitForFunction(() => !globalThis.stored().pending.length);
    assert.deepEqual((await server(page, gid)).map((v) => [v.city, v.version]), [['Soria', 4]]);
    await page.context().close();
  });

  await step('sin red, la portada dice que lo pendiente se subirá después, y no que se está subiendo', async () => {
    const { page } = await group('Nuria', 'Sin red');
    await page.context().setOffline(true); await plus(page); await fill(page, 'Casa Lejos'); await finish(page, 'Nuria'); await seen(page);
    await page.click('nav >> text=Cuenta'); await page.waitForSelector('text=Se subirán cuando haya conexión');
    assert.equal(await page.locator('text=Subiendo visitas').count(), 0); await a11y(page, 'pendiente sin red'); await shot(page, 'pendiente-sin-red');
    await page.context().setOffline(false); await page.waitForSelector('main .notice', { state: 'detached' });
    await page.context().close();
  });

  await step('al cerrar una hoja con Escape el foco vuelve al botón que la abrió', async () => {
    const { page } = await group('Irene', 'Foco'), focused = (selector) => page.waitForFunction((s) => document.activeElement?.matches(s), selector);
    await page.focus('.switcher'); await page.keyboard.press('Enter'); await page.waitForSelector('dialog'); await page.keyboard.press('Escape'); await focused('.switcher');
    await plus(page); await fill(page, 'Casa Foco'); await next(page);
    if (!await page.locator('.chip[aria-pressed=true]').count()) await page.click('.chip >> text=Irene');
    for (let i = 0; i < 5; i++) await next(page);
    await page.waitForSelector('dialog >> text=Guardar así'); await page.keyboard.press('Escape'); await page.waitForSelector('dialog', { state: 'detached' }); await focused('.rate-foot .primary');
    await page.keyboard.press('Enter'); await page.click('dialog >> text=Revisar'); await focused('.rate-foot .primary');
    await page.context().close();
  });

  await step('a 320 px los filtros se leen enteros', async () => {
    const page = await device();
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 568 }); await page.goto(`${BASE}/ranking`); if (!await page.locator('.filter-btn[aria-expanded=true]').count()) await page.click('.filter-btn'); await page.waitForSelector('.filter-row select');
      const short = await page.evaluate(() => [...document.querySelectorAll('.filter-row select')].filter((e) => {
        const s = getComputedStyle(e), c = document.createElement('canvas').getContext('2d'); c.font = s.font;
        return c.measureText(e.options[0].text).width > e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      }).map((e) => e.options[0].text));
      assert.deepEqual([width, short], [width, []]); await shot(page, `filtros-${width}`);
    }
    await page.context().close();
  });

  await step('quien entra por un enlace y se llama como un comensal no queda duplicado', async () => {
    const { page, gid } = await group('Alba', 'Cuadrilla'), people = async () => (await call(page, 'GET', `/groups/${gid}`)).body.people.map((p) => p.name);
    assert.equal((await call(page, 'POST', `/groups/${gid}/people`, { id: crypto.randomUUID(), name: 'brúno' })).status, 201);
    const path = new URL((await call(page, 'POST', `/groups/${gid}/invites`, {})).body.url).pathname;
    const bruno = await device(); await login(bruno, 'Bruno', path);
    await bruno.waitForSelector('text=Unirme como brúno, con su historial'); await bruno.waitForSelector('.chip[aria-pressed=true] >> text=brúno'); await a11y(bruno, 'unirse con el mismo nombre'); await shot(bruno, 'unirse-elegido');
    await bruno.click('text=Unirme como brúno'); await bruno.waitForSelector('.switcher >> text=Cuadrilla'); assert.deepEqual(await people(), ['Alba', 'brúno']);
    // Otra Alba, cuando la primera ya tiene cuenta: se le pide otro nombre.
    const other = await device(); await login(other, 'Alba%20', path);
    await other.click('text=Unirme como Alba'); await visibleToast(other, 'Ya hay alguien que se llama Alba'); await other.waitForSelector('text=¿Cómo te llamamos a ti?'); await a11y(other, 'unirse con otro nombre'); await shot(other, 'unirse-otro-nombre');
    await other.fill('.join input', 'Alba Ruiz'); await other.click('text=Unirme como Alba Ruiz'); await other.waitForSelector('.switcher >> text=Cuadrilla');
    assert.deepEqual(await people(), ['Alba', 'Alba Ruiz', 'brúno']);
    await Promise.all([page, bruno, other].map((p) => p.context().close()));
  });

  await step('con red lenta, lo que se escribe mientras responde el servidor no se borra', async () => {
    const { page, gid } = await group('Nora', 'Despacio');
    /** Deja la próxima escritura esperando hasta que se suelte. */
    const hold = async () => { let free; const gate = new Promise((ok) => { free = ok; }); await page.route('**/api/groups/**', async (r) => { if (r.request().method() !== 'GET') await gate; await r.continue(); }); return async () => { free(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); await page.unroute('**/api/groups/**'); }; };
    const adding = async (field) => {
      for (const [name, next] of [['Uno', 'Dos'], ['Dos', '']]) {
        const go = await hold(); await page.fill(field, name); await page.click('text="Añadir"'); await page.fill(field, next || name); await go();
        assert.equal(await page.inputValue(field), next, name);
      }
    };
    await page.click('nav >> text=Grupo'); await adding('text=Añadir a alguien >> input');
    // Se abre la ficha de otra persona antes de que responda la primera.
    const sheet = async (name) => { await page.click(`li:has-text("${name}") >> text=Gestionar`); await page.waitForSelector(`dialog h2 >> text=${name}`); }, go = await hold();
    await sheet('Uno'); await page.fill('dialog input', 'Unai'); await page.click('dialog >> text=Guardar'); await page.click('dialog [aria-label=Cerrar]'); await sheet('Dos'); await page.fill('dialog input', 'Dosi'); await go();
    assert.equal(await page.inputValue('dialog input'), 'Dosi'); await page.waitForSelector('li >> text=Unai'); await page.click('dialog [aria-label=Cerrar]');
    for (const p of (await call(page, 'GET', `/groups/${gid}`)).body.people.filter((p) => !p.isMe)) await call(page, 'DELETE', `/groups/${gid}/people/${p.id}`);
    await page.reload(); await page.waitForFunction((gid) => stored().data[gid].people.length === 1, gid); await plus(page); await fill(page, 'Casa Lenta'); await next(page); await adding('text=¿Falta alguien? >> input');
    // Y quien llega se pone detrás: los demás no cambian de sitio.
    assert.deepEqual(await page.locator('.chips .chip').allTextContents(), ['Nora', 'Uno', 'Dos']);
    await page.fill('text=¿Falta alguien? >> input', 'Ada'); await page.click('text="Añadir"'); await page.waitForSelector('text=3 comensales');
    assert.deepEqual(await page.locator('.chips .chip').allTextContents(), ['Nora', 'Uno', 'Dos', 'Ada']);
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('borrar con red lenta no saca de la pantalla a la que se ha ido después', async () => {
    const { page, gid } = await group('Olga', 'Borrados');
    const me = (await call(page, 'GET', `/groups/${gid}`)).body.people[0].id, id = crypto.randomUUID();
    await call(page, 'PUT', `/groups/${gid}/visits/${id}`, { baseVersion: 0, visit: { id, restaurant: 'Casa Borrada', category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1_700_000_000_000, diners: [me], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Uno', dinerId: me, scores: {}, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' } });
    await page.reload(); await page.click('text=Casa Borrada');
    let free; const gate = new Promise((ok) => { free = ok; });
    await page.route('**/visits/*', async (r) => { if (r.request().method() === 'DELETE') await gate; await r.continue(); });
    await page.click('text=Borrar'); await page.click('dialog >> text=Borrar visita'); await page.click('dialog [aria-label=Cerrar]'); await page.click('nav >> text=Ranking'); free();
    await visibleToast(page, 'Visita en la papelera'); assert.equal(new URL(page.url()).pathname, '/ranking');
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('una fecha imposible ya guardada no deja la app en blanco, y se puede corregir', async () => {
    const page = await device(); await login(page, 'Ana'); await page.waitForSelector('.diary');
    await page.route('**/api/groups/fundadores', async (r) => { const response = await r.fetch(), json = await response.json(); for (const v of json.visits) if (v.id === 'v1') v.visitedAt = 9e15; await r.fulfill({ response, json }); });
    await page.reload(); await page.waitForSelector('.month >> text=Sin fecha'); await page.click('text=Bar "El Ñu"'); await page.waitForSelector('.hero >> text=Sin fecha');
    await page.click('text=Editar visita'); await page.waitForSelector('.editing >> text=Sin fecha'); await next(page); assert.equal(await page.textContent('h1'), 'Restaurante');
    await page.fill('[type=date]', '2024-05-01'); await next(page); assert.equal(await page.textContent('h1'), 'Mesa');
    for (const path of ['/ranking', '/cuenta', '/grupo']) { await page.goto(BASE + path); await page.waitForSelector('.tabs'); }
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('una copia grande se importa por partes, y si se corta sigue donde estaba', async () => {
    const { page, gid } = await group('Pablo', 'Mudanza');
    const mine = (await call(page, 'GET', `/groups/${gid}`)).body.people[0], count = async () => (await server(page, gid)).length, sizes = [];
    const visit = (i, o = {}) => ({ id: `mudanza-${i}`, restaurant: `Sitio ${i}`, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1_700_000_000_000 + i, diners: [mine.id], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Uno', dinerId: mine.id, scores: { [mine.id]: 7 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '', ...o });
    const send = (visits) => page.setInputFiles('input[type=file]', { name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ people: [mine], visits })) });
    let failAt = 0;
    await page.route('**/import', async (r) => { const { visits, check } = r.request().postDataJSON(); sizes.push(check ? -visits.length : visits.length); if (sizes.length === failAt) await r.abort(); else await r.continue(); });
    const many = Array.from({ length: 60 }, (_, i) => visit(i));
    await page.click('nav >> text=Cuenta');
    // La última no vale: no entra ninguna.
    await send([...many, visit(60, { city: '' })]); await visibleToast(page, '«Sitio 60»: Falta la ciudad'); assert.equal(await count(), 0);
    sizes.length = 0; failAt = 5; await send(many); await visibleToast(page, 'Solo ha entrado una parte: al menos 25 visitas'); assert.deepEqual([await count(), sizes], [25, [-25, -25, -10, 25, 25]]);
    failAt = 0; await send(many); await visibleToast(page, 'Añadido: 35 visitas'); assert.equal(await count(), 60);
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('a 320 px, en el ranking se corta la ciudad y no de cuántas visitas es la media', async () => {
    const { page, gid } = await group('Queta', 'Media'), me = (await call(page, 'GET', `/groups/${gid}`)).body.people[0].id;
    for (let i = 0; i < 3; i++) { const id = crypto.randomUUID(); await call(page, 'PUT', `/groups/${gid}/visits/${id}`, { baseVersion: 0, visit: { id, restaurant: 'Casa Media', category: 'Hamburguesería', city: 'Santiago de Compostela y alrededores', country: 'España', visitedAt: 1_700_000_000_000 + i, diners: [me], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Smash', dinerId: me, scores: { [me]: 7 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' } }); }
    await page.setViewportSize({ width: 320, height: 640 }); await page.goto(`${BASE}/ranking`);
    for (const tab of ['Restaurantes', 'Platos']) {
      await page.click(`.segmented >> text=${tab}`); await page.waitForSelector('.board small >> text=media de 3 visitas'); await shot(page, `media-${tab}`);
      const [end, box, cut, names] = await page.locator('.board small').first().evaluate((e) => { const r = document.createRange(), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let last; while (w.nextNode()) last = w.currentNode; r.selectNodeContents(last); const line = e.querySelector('.about span:nth-child(2)'); return [r.getBoundingClientRect().right, e.getBoundingClientRect().right, !!line && line.scrollWidth > line.clientWidth, !!line && line.previousSibling.scrollWidth <= line.previousSibling.clientWidth]; });
      assert.ok(end <= box + 0.5, `${tab}: se corta`); assert.ok(cut && names, `${tab}: solo cede la ciudad`);
    }
    // Lo que pasa a otra línea no la empieza con el punto, sea la ciudad o la media.
    let wrapped = 0;
    for (const width of [360, 320, 300, 280]) {
      await page.setViewportSize({ width, height: 640 });
      const parts = await page.locator('.board .about').first().evaluate((e) => { const left = e.closest('small').getBoundingClientRect().left; return [...e.children].slice(1).map((s) => { const r = document.createRange(), t = document.createTreeWalker(s, NodeFilter.SHOW_TEXT).nextNode(), at = t.data.indexOf('·'); r.setStart(t, at); r.setEnd(t, at + 1); const dot = r.getBoundingClientRect(); return { below: s.offsetTop > e.firstChild.offsetTop, starts: s.getBoundingClientRect().left <= left + 1, seen: dot.right > left + 0.5 }; }); });
      for (const p of parts) { assert.equal(p.seen, !p.starts, `${width} px: ${JSON.stringify(parts)}`); wrapped += p.starts; }
      await shot(page, `media-${width}`);
    }
    assert.ok(wrapped > 0, 'nada ha pasado a otra línea');
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('si tras guardar un cambio falla la descarga, se confirma, se ve y no dice que ha fallado', async () => {
    const { page, gid } = await group('Remo', 'Recarga', [{ id: 'r1', restaurant: 'Casa Una' }, { id: 'r2', restaurant: 'Casa Dos' }]);
    let broken = false;
    // Lo escrito llega siempre; lo que se corta es la lectura de detrás.
    await page.route('**/api/**', async (r) => { if (r.request().method() !== 'GET') { await r.continue(); broken = true; } else if (broken) await r.abort(); else await r.continue(); });
    // Lo que se pulsa después no es el segundo toque de uno doble.
    const back = async (alone) => { broken = false; if (!alone) await sync(page); await page.waitForSelector('text=Sin conexión. Ves', { state: 'detached', timeout: 12_000 }); await page.waitForTimeout(450); };
    const quiet = async () => assert.equal(await page.locator('.toast >> text=/Sin conexión|inesperado/').count(), 0), said = async (text) => { await visibleToast(page, text); await quiet(); };
    await page.click('text=Casa Una'); await page.click('text="Borrar"'); await page.click('text=Borrar visita');
    await said('Visita en la papelera'); await page.waitForSelector('.diary >> text=Casa Dos'); assert.equal(await page.locator('text=Casa Una').count(), 0);
    // Se vuelve a pedir sola, sin tocar nada.
    await back(true);
    await page.click('nav >> text=Cuenta'); await page.click('text=Papelera'); await page.click('text=Restaurar'); await said('Visita restaurada'); await page.click('dialog [aria-label=Cerrar]');
    await page.click('nav >> text=Sitios'); await page.waitForSelector('.diary >> text=Casa Una'); await back();
    await page.click('nav >> text=Grupo'); await page.fill('text=Añadir a alguien >> input', 'Tea'); await page.click('text="Añadir"'); await page.waitForSelector('li >> text=Tea'); await quiet(); await back();
    await page.click('li:has-text("Tea") >> text=Gestionar'); await page.fill('dialog input', 'Teo'); await page.click('dialog >> text=Guardar'); await page.waitForSelector('dialog', { state: 'detached' }); await page.waitForSelector('li >> text=Teo'); await quiet(); await back();
    await page.click('li:has-text("Teo") >> text=Gestionar'); await page.click('dialog >> text=Ocultar al elegir mesa'); await page.waitForSelector('li:has-text("Teo") >> text=Oculto'); await back();
    await page.click('text=Cambiar nombre'); await page.fill('dialog input', 'Recargado'); await page.click('dialog >> text=Guardar'); await page.waitForSelector('.switcher >> text=Recargado'); await back();
    const { people, visits: [v] } = (await call(page, 'GET', `/groups/${gid}`)).body;
    await page.click('nav >> text=Cuenta');
    await page.setInputFiles('input[type=file]', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ people, visits: [{ ...v, id: 'r3', restaurant: 'Casa Tres' }] })) });
    await said('Añadido: 1 visita y 0 comensales'); await back(); await page.click('nav >> text=Sitios'); await page.waitForSelector('.diary >> text=Casa Tres');
    // También al crear un grupo, y al salir de él o borrarlo.
    await page.click('.switcher'); await page.fill('text=Crear un grupo privado >> input', 'Recién hecho'); await page.click('dialog >> text="Crear"'); await page.waitForSelector('.switcher >> text=Grupos'); await back(); await page.waitForSelector('.switcher >> text=Recién hecho');
    await page.click('nav >> text=Grupo'); await page.click('text=Borrar grupo'); await page.click('dialog >> text=Borrar grupo >> nth=-1'); await page.waitForSelector('.switcher >> text=Constitución');
    broken = false; await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('al renombrar con red lenta, lo que se sigue escribiendo no se pierde', async () => {
    const { page, gid } = await group('Sara', 'Renombres'); await call(page, 'POST', `/groups/${gid}/people`, { id: crypto.randomUUID(), name: 'Mari' });
    await page.reload(); await page.click('nav >> text=Grupo'); await page.click('li:has-text("Mari") >> text=Gestionar');
    let free; const gate = new Promise((ok) => { free = ok; });
    await page.route('**/people/*', async (r) => { await gate; await r.continue(); });
    await page.fill('dialog input', 'María'); await page.click('dialog >> text=Guardar'); await page.fill('dialog input', 'María José'); free();
    // Lo guardado se ve en el título y lo que falta sigue en el campo.
    await page.waitForSelector('dialog h2 >> text="María"'); assert.equal(await page.inputValue('dialog input'), 'María José');
    await page.click('dialog >> text=Guardar'); await page.waitForSelector('dialog', { state: 'detached' }); await page.waitForSelector('li >> text=María José');
    // Lo mismo con el nombre de un grupo que se está creando.
    let go; const wait = new Promise((ok) => { go = ok; });
    await page.route('**/api/groups', async (r) => { await wait; await r.continue(); });
    await page.click('.switcher'); await page.fill('text=Crear un grupo privado >> input', 'Uno'); await page.click('dialog >> text="Crear"'); await page.fill('text=Crear un grupo privado >> input', 'Dos'); go();
    await page.waitForSelector('dialog .pick[aria-current=true] >> text=Uno'); assert.equal(await page.inputValue('text=Crear un grupo privado >> input'), 'Dos');
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('el precio admite coma y punto en cualquier idioma, y lo que no es un precio ni se guarda ni se borra', async () => {
    for (const locale of ['en-US', 'es-ES']) {
      const page = await device('light', { locale }); await login(page, 'Ana'); await page.waitForSelector('.diary');
      const field = 'text=Precio por persona >> input', price = async () => (await local(page)).draft.visit.pricePerPerson;
      await plus(page); await fill(page, `Casa ${locale}`); await next(page); await page.click('.chip >> text=Ana'); for (let i = 0; i < 4; i++) await next(page);
      assert.equal(await page.getAttribute(field, 'inputmode'), 'decimal');
      for (const text of ['12,5', '12.5']) { await page.fill(field, ''); await page.locator(field).pressSequentially(text); assert.deepEqual([await page.inputValue(field), await price()], [text, 12.5], locale); }
      for (const text of ['12,555', '1.250,50', 'doce', '-3']) {
        await page.fill(field, text); await next(page); await page.waitForTimeout(100);
        assert.deepEqual([await page.inputValue(field), await price(), await page.textContent('h1'), await page.locator('dialog').count()], [text, null, 'Servicio y precio', 0]);
      }
      // Sigue ahí al cambiar de paso y al recargar.
      await page.fill(field, '7,'); assert.equal(await price(), 7); await page.fill(field, '7,x'); await page.click('text=Atrás'); await next(page); assert.equal(await page.inputValue(field), '7,x'); await page.reload(); assert.equal(await page.inputValue(field), '7,x'); await a11y(page, 'precio');
      await page.fill(field, '12,5'); await page.click('text=Atrás'); await next(page); assert.equal(await page.inputValue(field), '12,5');
      await next(page); await page.click('text=Guardar así'); await seen(page); await page.waitForSelector('.hero >> text=/12,50.€ por persona/');
      // Al editarla sale lo guardado, y sin tocarlo no hay cambios.
      await page.waitForFunction(() => !globalThis.stored().pending.length); await page.click('text=Editar visita'); for (let i = 0; i < 5; i++) await next(page); assert.equal(await page.inputValue(field), '12,5');
      await page.click('[aria-label=Salir]'); await page.waitForSelector('.hero'); await page.click('text="Borrar"'); await page.click('text=Borrar visita'); await page.waitForSelector('.diary'); await page.context().close();
    }
  });

  await step('una ciudad fuera de la lista escrita de dos formas se ve elegida en su filtro', async () => {
    const at = (id, restaurant, city, visitedAt, category = 'Bar') => ({ id, restaurant, city, visitedAt, category });
    // Por visitas gana una forma y por sitios, la otra.
    const { page, gid } = await group('Tere', 'Aldeas', [at('1', 'A', 'Aldea Rara', 1700000000005), at('2', 'A', 'aldea rara', 1700000000004), at('3', 'A', 'aldea rara', 1700000000003), at('4', 'A', 'aldea rara', 1700000000002), at('5', 'B', 'Aldea Rara', 1700000000001)]);
    await page.click('nav >> text=Ranking'); await page.click('text=GeoRanking'); await page.click('.board >> text=España');
    const name = await page.textContent('.board strong'); await page.click('.board .row'); await page.waitForSelector('text=2 restaurantes, media'); await page.click('.filter-btn');
    const shown = () => page.$eval('[aria-label=Ciudad]', (e) => [e.selectedOptions[0].textContent, e.dataset.on]);
    assert.deepEqual(await shown(), [name, 'true']);
    // Aunque después se escriba de otra forma o ya no quede ninguna.
    await page.evaluate(() => { const s = history.state; s.ranking.f.city = 'ALDEA-RARA'; history.replaceState(s, ''); }); await page.reload(); await page.waitForSelector('.board'); assert.deepEqual(await shown(), [name, 'true']);
    await page.evaluate(() => { const s = history.state; s.ranking.f.city = 'Desaparecida'; history.replaceState(s, ''); }); await page.reload(); await page.waitForSelector('text=Nada con esos filtros'); assert.deepEqual(await shown(), ['Desaparecida', 'true']);
    // La familia elegida antes de que cambiara de nombre sigue valiendo.
    for (const [id, dish] of [['1', 'Paella'], ['5', 'Fideuá']]) { const v = (await server(page, gid)).find((x) => x.id === `Aldeas-${id}`), { score, version, createdBy, canEdit, ...visit } = v; visit.mains[0].name = dish; assert.equal((await call(page, 'PUT', `/groups/${gid}/visits/${v.id}`, { visit, baseVersion: version })).status, 200); }
    await sync(page); await page.click('text=Quitar filtros'); await page.click('text=Platos'); await page.waitForSelector('.families >> text=Arroces y fideuás');
    await page.evaluate(() => { const s = history.state; s.ranking.family = 'Arroces'; history.replaceState(s, ''); }); await page.reload(); await page.waitForSelector('.families [aria-pressed=true] >> text=Arroces y fideuás'); assert.equal(await page.locator('.board li').count(), 2);
    await page.context().close();
  });

  await step('una visita sin subir se puede descartar, pero no a medias de una subida', async () => {
    const { page, gid } = await group('Uxía', 'Descartes', [{ id: 'd1', restaurant: 'Casa Subida' }]);
    await page.context().setOffline(true);
    await plus(page); await fill(page, 'Casa Local'); await finish(page, 'Uxía'); await seen(page);
    // «Descartar» sale donde se acaba de pulsar para cerrar la nota: antes de ese rato sería un doble toque.
    await a11y(page, 'sin subir'); await page.waitForTimeout(450);
    await page.click('.actions.end >> text=Descartar'); await page.waitForSelector('text=¿Descartar tus cambios?'); await page.click('text=Conservar'); assert.equal((await local(page)).pending.length, 1);
    await page.click('.actions.end >> text=Descartar'); await page.click('dialog >> text=/^Descartar$/'); await page.waitForSelector('.diary'); assert.equal(await page.locator('text=Casa Local').count(), 0); assert.equal((await local(page)).pending.length, 0);
    // Una edición: vuelve a verse lo del servidor.
    await page.click('text=Casa Subida'); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Cambiada'); for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
    await page.waitForSelector('h1 >> text=Casa Cambiada'); await page.click('.actions.end >> text=Descartar'); await page.click('dialog >> text=/^Descartar$/'); await page.waitForSelector('h1 >> text=Casa Subida'); assert.equal(await page.locator('.notice').count(), 0);
    // La subida empieza con la pregunta ya abierta: el botón se apaga, y al terminar lo dice y la pregunta no se quita de debajo del dedo.
    let free; const gate = new Promise((ok) => { free = ok; });
    await page.route('**/visits/*', async (r) => { await gate; await r.continue(); });
    await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Buena'); for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
    await page.waitForSelector('h1 >> text=Casa Buena'); await page.click('.actions.end >> text=Descartar'); await page.waitForSelector('dialog .danger:not([disabled])');
    await page.context().setOffline(false); await page.waitForSelector('dialog .danger[disabled]'); assert.equal((await local(page)).pending.length, 1); free();
    await page.waitForSelector('dialog >> text=Ya se han subido'); assert.equal(await page.locator('dialog .danger').isDisabled(), true); await page.click('dialog >> .actions >> text=Cerrar'); await page.waitForSelector('.notice', { state: 'detached' });
    assert.deepEqual((await server(page, gid)).map((v) => v.restaurant), ['Casa Buena']);
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });

  await step('descartar una visita sin subir avisa de la edición a medias y también la quita', async () => {
    const { page } = await group('Wanda', 'Medias', [{ id: 'm1', restaurant: 'Casa Entera' }]), warns = 'text=Perderás también los cambios que tienes a medias';
    await page.context().setOffline(true);
    await plus(page); await fill(page, 'Casa Media'); await finish(page, 'Wanda'); await seen(page);
    // Sin edición a medias no se menciona.
    await page.waitForTimeout(450);
    await page.click('.actions.end >> text=Descartar'); await page.waitForSelector('text=¿Descartar tus cambios?'); assert.equal(await page.locator(warns).count(), 0); await page.click('text=Conservar');
    await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa a Medias'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    await page.click('.row >> text=Casa Media'); await page.click('.actions.end >> text=Descartar'); await page.waitForSelector(warns); await a11y(page, 'descartar con edición');
    await page.click('text=Conservar'); assert.equal((await local(page)).draft.visit.restaurant, 'Casa a Medias');
    await page.click('.actions.end >> text=Descartar'); await page.click('dialog >> text=/^Descartar$/'); await page.waitForSelector('.diary');
    assert.deepEqual([await page.locator('.notice.draft').count(), (await local(page)).draft, (await local(page)).pending], [0, null, []]);
    await page.context().setOffline(false); await page.context().close();
  });

  await step('importar dice cuántas están en la papelera, y un archivo que no es una copia no enseña un error técnico', async () => {
    const { page, gid } = await group('Vera', 'Papeles', [{ id: 'x1', restaurant: 'Casa Uno' }, { id: 'x2', restaurant: 'Casa Dos' }]);
    const { people, visits } = (await call(page, 'GET', `/groups/${gid}`)).body, send = (text) => page.setInputFiles('input[type=file]', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.click('nav >> text=Cuenta');
    for (const text of ['null', '{"people":[],"visits":null}', '[null]', 'no es json']) { await page.waitForSelector('.toast span', { state: 'detached' }); await send(text); await visibleToast(page, 'El archivo no es una copia válida'); }
    await send(JSON.stringify({ people, visits })); await visibleToast(page, 'Ya lo tenías todo');
    // En la copia hay algo más nuevo: no se cambia nada, y se dice.
    const newer = visits.map((v, i) => (i ? v : { ...v, note: 'De la copia', version: v.version + 1 }));
    await send(JSON.stringify({ people, visits: newer })); await visibleToast(page, 'No hay nada nuevo. 1 visita de la copia es distinta y no se ha cambiado');
    assert.deepEqual((await call(page, 'GET', `/groups/${gid}`)).body.visits, visits);
    await call(page, 'DELETE', `/groups/${gid}/visits/${visits[0].id}`);
    await send(JSON.stringify({ people, visits })); await visibleToast(page, 'No hay nada nuevo. 1 visita de la copia está en la papelera');
    await call(page, 'DELETE', `/groups/${gid}/visits/${visits[1].id}`);
    await send(JSON.stringify({ people, visits: [...visits, { ...visits[0], id: 'x3' }] })); await visibleToast(page, 'Añadido: 1 visita y 0 comensales. 2 visitas de la copia están en la papelera');
    // La copia que ofrece la dirección antigua: tal como la guardó la v3.
    const old = { id: 'v3-1', date: 1_700_000_000_000, restaurantName: 'Casa Vieja', category: 'Bar', city: 'Lugo', country: 'España', diners: ['c-zoe', 'c-ana'], hasStarter: false, hasDessert: false, mainShared: false, starters: [], mains: [{ id: 'm1', name: 'Uno', scores: { 'c-ana': 9 } }, { id: 'm2', name: 'Dos', scores: { 'c-zoe': 7 } }], desserts: [], adjustments: {}, pricePerPerson: 12.5, note: '' };
    await send(JSON.stringify({ exportedAt: 'x', visits: [old], people: [{ id: 'c-zoe', name: 'Zoe', createdAt: 1 }, { id: 'c-ana', name: 'Ana', createdAt: 1 }] })); await visibleToast(page, 'Añadido: 1 visita y 2 comensales');
    await page.click('nav >> text=Sitios'); await page.waitForSelector('.diary >> text=Casa Vieja');
    await page.context().close();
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

  /** Deja esperando lo que encaje hasta que se suelte. */
  const hold = async (page, method, path) => { let free, held = 0; const gate = new Promise((ok) => { free = ok; }); await page.route(path, async (r) => { if (r.request().method() !== method) return r.fallback(); held++; await gate; await r.continue(); }); return { free, waiting: async () => { while (!held) await page.waitForTimeout(20); } }; };

  await step('lo que se ve de un grupo que no es el elegido se pone al día, y avisa si ha cambiado o ya no está', async () => {
    const { page, gid } = await group('Xoel', 'Los jueves', [{ id: 'j1', restaurant: 'Casa Vieja' }]), id = 'Los jueves-j1', open = `${BASE}/visita/${gid}/${id}`;
    const change = async (o) => { const { score, version, createdBy, canEdit, ...visit } = (await server(page, gid)).find((v) => v.id === id); assert.equal((await call(page, 'PUT', `/groups/${gid}/visits/${id}`, { visit: { ...visit, ...o }, baseVersion: version })).status, 200); };
    const back = () => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }), chosen = async () => assert.equal((await local(page)).gid, 'fundadores');
    // El grupo está guardado en el móvil y ahora se ve otro.
    await page.click('.switcher'); await page.click('dialog >> text="Constitución"'); await page.waitForSelector('.switcher >> text=Constitución');
    await change({ restaurant: 'Casa Nueva' });
    await page.goto(open); await page.waitForSelector('h1 >> text=Casa Nueva'); await chosen();
    // Con la ficha abierta, al volver a la app y al volver la red.
    await change({ restaurant: 'Casa Vuelta' }); await back(); await page.waitForSelector('h1 >> text=Casa Vuelta');
    await change({ restaurant: 'Casa Red' }); await sync(page); await page.waitForSelector('h1 >> text=Casa Red'); await chosen();
    // Editando: sin nada escrito se abre la actual; si no, se avisa.
    await page.click('text=Editar visita'); await change({ restaurant: 'Casa Otra' }); await back();
    await page.waitForFunction(() => document.querySelector('.rate input').value === 'Casa Otra');
    await page.fill('text=Nombre >> input', 'Casa Mía'); await change({ restaurant: 'Casa Suya' }); await back();
    await page.waitForSelector('text=Esta visita ha cambiado'); await page.click('text=Seguir con mis cambios'); await page.waitForSelector('dialog', { state: 'detached' });
    // La han borrado: se dice al momento, no al guardar, y el borrador se puede dejar por si vuelve.
    await call(page, 'DELETE', `/groups/${gid}/visits/${id}`); await back();
    await page.waitForSelector('dialog >> text=La han borrado del grupo'); await a11y(page, 'editar una borrada');
    await page.click('text=Dejar en borrador'); await page.waitForSelector('.notice.draft'); await chosen();
    await page.click('text=Continuar'); await page.waitForSelector('dialog >> text=La han borrado del grupo'); await page.click('text=Dejar en borrador');
    await call(page, 'POST', `/groups/${gid}/visits/${id}/restore`); await page.click('text=Continuar'); await page.waitForSelector('.rate h1');
    await page.waitForSelector('dialog', { state: 'detached' }); assert.equal(await page.inputValue('text=Nombre >> input'), 'Casa Mía');
    await call(page, 'DELETE', `/groups/${gid}/visits/${id}`); await back(); await page.click('text=Descartar mis cambios'); await page.waitForSelector('.diary, .empty'); assert.equal((await local(page)).draft, null);
    // Y la ficha guardada de una visita borrada.
    await page.goto(open); await page.waitForSelector('text=Esta visita ya no está');
    await page.context().close();
  });

  await step('si se pierde la respuesta de una acción, la pantalla se corrige sola y repetirla no da error', async () => {
    const { page, gid } = await group('Yago', 'Perdidas', [{ id: 'p1', restaurant: 'Casa Una' }]);
    const add = async (name) => { await call(page, 'POST', `/groups/${gid}/people`, { id: crypto.randomUUID(), name }); }, guests = [];
    const joined = async (name) => { const p = await device(); guests.push(p); await login(p, name); const { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body; assert.equal((await call(p, 'POST', `/invites/${url.split('/').pop()}`, {})).status, 200); return p; };
    for (const n of ['Una', 'Dos']) await add(n);
    await joined('Irene'); await joined('Jacobo'); const kai = await joined('Kai');
    // La acción llega y su respuesta no. Con `blind` tampoco se puede volver a mirar: se avisa y se repite sobre la pantalla vieja. Sin él, el aviso se va en cuanto se ve hecho.
    const lose = async (p, blind, f) => { await p.waitForSelector('.toast span', { state: 'detached' }); let on = true, lost; const cut = new Promise((ok) => { lost = ok; }), h = async (r) => { const write = r.request().method() !== 'GET'; if (on && write) await r.fetch(); if (on && (write || blind)) await r.abort(); else await r.fallback(); if (write) lost(); }; await p.route('**/api/**', h); await f(); await cut; if (blind) await visibleToast(p, 'Sin conexión'); on = false; await p.unroute('**/api/**', h); };
    await page.click('nav >> text=Grupo'); await sync(page); await page.waitForSelector('li >> text=Kai');
    const sheet = (name, button) => async () => { await page.click(`li:has-text("${name}") >> text=Gestionar`); await page.click(`dialog >> text=${button}`); };
    const remove = (name) => page.locator(`.plain >> li:has-text("${name}")`);
    await lose(page, false, sheet('Una', '/^Eliminar$/')); await remove('Una').waitFor({ state: 'detached' });
    await lose(page, true, sheet('Dos', '/^Eliminar$/')); await page.click('dialog >> text=/^Eliminar$/'); await remove('Dos').waitFor({ state: 'detached' }); await page.waitForSelector('dialog', { state: 'detached' });
    const expel = (name) => async () => { await sheet(name, 'Expulsar del grupo')(); await page.click('dialog >> text="Expulsar"'); };
    await lose(page, false, expel('Irene')); await page.click('dialog [aria-label=Cerrar]'); await sheet('Irene', 'Ocultar')();
    // Ocultar llega, y el botón sigue pidiendo ocultar: repetirlo no lo deshace. Al revés, igual.
    const active = async () => (await call(page, 'GET', `/groups/${gid}`)).body.people.find((p) => p.name === 'Jacobo').active;
    await lose(page, false, sheet('Jacobo', 'Ocultar')); await page.waitForSelector('li:has-text("Jacobo") >> text=Oculto'); await page.click('dialog >> text=Ocultar al elegir mesa'); await page.waitForSelector('dialog', { state: 'detached' }); assert.equal(await active(), false);
    await lose(page, false, sheet('Jacobo', 'Volver a mostrar')); await page.waitForSelector('li:has-text("Jacobo") >> text=Oculto', { state: 'detached' }); await page.click('dialog >> text=Volver a mostrar'); await page.waitForSelector('dialog', { state: 'detached' }); assert.equal(await active(), true);
    // Con el nombre a medias la ficha sigue abierta, y el botón pasa a lo contrario.
    await page.click('li:has-text("Jacobo") >> text=Gestionar'); await page.fill('dialog input', 'Jacob'); await page.click('dialog >> text=Ocultar al elegir mesa'); await page.waitForSelector('dialog >> text=Volver a mostrar'); assert.equal(await page.inputValue('dialog input'), 'Jacob'); await page.click('dialog >> text=Volver a mostrar'); await page.waitForSelector('dialog >> text=Ocultar al elegir mesa'); assert.equal(await active(), true); await page.click('dialog [aria-label=Cerrar]');
    // Un fallo de verdad: el aviso no tapa ningún botón de la hoja, tocarlo no hace nada, y que salga bien otra cosa no lo quita.
    let calls = 0; const broken = (r) => { calls++; return r.request().method() === 'PATCH' ? r.fulfill({ status: 503, body: '' }) : r.fallback(); };
    await page.waitForSelector('.toast span', { state: 'detached' }); await page.route('**/people/**', broken); await page.click('li:has-text("Jacobo") >> text=Gestionar'); await page.fill('dialog input', 'Jacob'); await page.click('dialog >> text=Guardar'); await visibleToast(page, 'El servidor no responde');
    assert.deepEqual(await page.evaluate(() => { const t = document.querySelector('dialog .toast span').getBoundingClientRect(); return [...document.querySelectorAll('dialog button, dialog input')].filter((b) => { const r = b.getBoundingClientRect(); return r.top < t.bottom && r.bottom > t.top && r.left < t.right && r.right > t.left; }).map((b) => b.textContent); }), []);
    const sent = calls, spot = await page.locator('dialog .toast span').boundingBox(); await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2); assert.deepEqual([calls, await page.locator('dialog').count()], [sent, 1]);
    await page.click('dialog [aria-label=Cerrar]'); await page.click('li:has-text("Kai") >> text=Gestionar'); await page.click('dialog >> text=Ocultar al elegir mesa'); await page.waitForSelector('li:has-text("Kai") >> text=Oculto'); assert.equal(await page.locator('.toast span', { hasText: 'El servidor no responde' }).count() > 0, true);
    await page.click('li:has-text("Kai") >> text=Gestionar'); await page.click('dialog >> text=Volver a mostrar'); await page.waitForSelector('dialog', { state: 'detached' }); await page.unroute('**/people/**', broken);
    await lose(page, true, expel('Jacobo')); await page.click('dialog >> text="Expulsar"'); await visibleToast(page, 'Jacobo ya no está en el grupo');
    // Renombrar el grupo, a uno mismo, borrar una visita y ocultar: basta con que se vea lo que hay.
    await lose(page, false, async () => { await page.click('text=Cambiar nombre'); await page.fill('dialog input', 'Encontradas'); await page.click('dialog >> text=Guardar'); }); await page.click('dialog [aria-label=Cerrar]'); await page.waitForSelector('.switcher >> text=Encontradas');
    await page.click('nav >> text=Cuenta'); await lose(page, false, async () => { await page.fill('text=Tu nombre >> input', 'Yago B.'); await page.click('text="Guardar"'); }); await page.waitForFunction(() => globalThis.stored().me.user.name === 'Yago B.');
    await page.click('nav >> text=Sitios'); await page.click('text=Casa Una'); await lose(page, false, async () => { await page.click('text="Borrar"'); await page.click('text=Borrar visita'); }); await page.waitForSelector('text=Esta visita ya no está');
    // Salir, unirse y borrar el grupo.
    await kai.goto(BASE); await kai.click('.switcher'); await kai.click('dialog >> text=Encontradas'); await kai.click('nav >> text=Grupo'); await kai.waitForSelector('text=Salir del grupo');
    await lose(kai, true, async () => { await kai.click('text=Salir del grupo'); await kai.click('dialog >> text="Salir"'); }); await kai.click('dialog >> text="Salir"'); await kai.waitForSelector('.switcher >> text=Constitución');
    const { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body;
    await kai.goto(url); await kai.waitForSelector('.chip[aria-pressed=true] >> text=Kai'); await lose(kai, false, () => kai.click('.btn.primary')); await kai.waitForSelector('text=Ya estás en este grupo'); await kai.click('text="Entrar"'); await kai.waitForSelector('.switcher >> text=Encontradas');
    await page.goto(`${BASE}/grupo`); await lose(page, true, async () => { await page.click('text=Borrar grupo'); await page.click('dialog >> .danger'); }); await page.click('dialog >> .danger'); await page.waitForSelector('.switcher >> text=Constitución');
    // Borrar la cuenta: al repetir, la sesión ya no está. Se dice y se ve.
    await page.click('nav >> text=Cuenta'); await page.click('text=Borrar cuenta'); await lose(page, true, () => page.click('dialog >> .danger')); await page.click('dialog >> .danger'); await visibleToast(page, 'Ya no hay sesión'); await page.waitForSelector('text=Continuar con Google');
    assert.equal((await local(page)).me.user, null); assert.equal((await call(page, 'GET', '/me')).body.user, null);
    await Promise.all([page, ...guests].map((p) => p.context().close()));
  });

  await step('una respuesta que llega tarde no cambia ni la pantalla ni el grupo que se ha elegido mientras', async () => {
    const { page } = await group('Zulema', 'Primero'), on = (name) => page.waitForSelector(`.switcher >> text=${name}`), path = () => new URL(page.url()).pathname;
    const choose = async (name) => { await page.click('.switcher'); await page.click(`dialog >> .pick >> text="${name}"`); await on(name); };
    const settle = async (h) => { h.free(); await page.waitForLoadState('networkidle'); await page.unrouteAll({ behavior: 'wait' }); };
    // Se crea un grupo, se cierra la hoja y se elige otro.
    let h = await hold(page, 'POST', '**/api/groups');
    await page.click('.switcher'); await page.fill('text=Crear un grupo privado >> input', 'Segundo'); await page.click('dialog >> text="Crear"'); await h.waiting(); await page.click('[aria-label=Cerrar]'); await choose('Constitución');
    h.free(); await visibleToast(page, 'Grupo creado: Segundo'); await settle(h); await on('Constitución');
    // Con la hoja cerrada y nada elegido, tampoco cambia. Y no cierra la que se haya vuelto a abrir.
    h = await hold(page, 'POST', '**/api/groups');
    await page.click('.switcher'); await page.fill('text=Crear un grupo privado >> input', 'Tercero'); await page.click('dialog >> text="Crear"'); await h.waiting(); await page.click('[aria-label=Cerrar]'); await page.click('.switcher');
    h.free(); await page.waitForSelector('dialog >> .pick >> text=Tercero'); await page.click('[aria-label=Cerrar]'); await settle(h); await on('Constitución');
    // Se sale de un grupo y se elige otro. Si no se elige nada, se pasa al de los fundadores.
    await choose('Segundo'); await page.click('nav >> text=Grupo'); h = await hold(page, 'DELETE', '**/api/groups/*');
    await page.click('text=Borrar grupo'); await page.click('dialog >> .danger'); await h.waiting(); await page.click('[aria-label=Cerrar]'); await choose('Tercero'); await settle(h);
    await page.click('.switcher'); await page.waitForSelector('dialog >> .pick >> text=Segundo', { state: 'detached' }); await page.click('[aria-label=Cerrar]'); await on('Tercero');
    // Se acepta una invitación y se va a otra pantalla.
    const { gid: far } = await (async () => { const o = await group('Quino', 'Lejano'); const { url } = (await call(o.page, 'POST', `/groups/${o.gid}/invites`, {})).body; await page.goto(url); await o.page.context().close(); return o; })();
    h = await hold(page, 'POST', '**/api/invites/*'); await page.click('.btn.primary'); await h.waiting(); await page.evaluate(() => { history.pushState(history.state, '', '/ranking'); dispatchEvent(new PopStateEvent('popstate')); }); await page.waitForSelector('.tabs');
    h.free(); await visibleToast(page, 'Ya estás en Lejano'); await settle(h); assert.equal(path(), '/ranking'); await on('Tercero'); assert.ok((await local(page)).me.groups.some((x) => x.id === far));
    // Se cierra la sesión y se va a otra pantalla.
    await page.click('nav >> text=Cuenta'); h = await hold(page, 'POST', '**/api/logout'); await page.click('text=Cerrar sesión'); await h.waiting(); await page.click('nav >> text=Ranking');
    h.free(); await page.waitForFunction(() => !globalThis.stored().me?.user); await settle(h); assert.equal(path(), '/ranking');
    await page.context().close();
  });

  await step('borrar la cuenta dice qué grupos se borran con ella, y «Tu nombre», quién cambia el de cada grupo', async () => {
    const { page, gid } = await group('Ulises', 'Solo mío'), other = await device();
    await page.click('nav >> text=Cuenta'); await page.waitForSelector('text=lo cambia quien administra el grupo'); await a11y(page, 'cuenta con ayuda');
    const ask = async () => { await page.click('text=Borrar cuenta'); await page.waitForSelector('dialog >> text=Se borran tu correo'); const text = await page.innerText('dialog'); return text; };
    assert.match(await ask(), /Este grupo también se borra, con sus visitas, porque no hay nadie más en él: Solo mío\./); await a11y(page, 'borrar cuenta'); await page.click('text=Cancelar');
    await call(page, 'POST', '/groups', { name: 'Otro mío' }); assert.match(await ask(), /Estos grupos también se borran.*: Otro mío, Solo mío\./s); await page.click('text=Cancelar');
    // Se mira en el momento: si entra alguien, ese grupo se queda.
    const { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body; await login(other, 'Rita'); assert.equal((await call(other, 'POST', `/invites/${url.split('/').pop()}`, {})).status, 200);
    assert.match(await ask(), /Este grupo también se borra.*: Otro mío\./s); await page.click('text=Cancelar');
    await Promise.all([page, other].map((p) => p.context().close()));
  });

  await step('mientras se importa se ve que no hay que cerrar la app, dure lo que dure', async () => {
    const { page } = await group('Violeta', 'Larga'), me = (await local(page)).data, gid = (await local(page)).gid, mine = me[gid].people[0];
    const visits = Array.from({ length: 30 }, (_, i) => ({ id: `larga-${i}`, restaurant: `Sitio ${i}`, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1_700_000_000_000 + i, diners: [mine.id], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Uno', dinerId: mine.id, scores: {}, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' }));
    await page.click('nav >> text=Cuenta'); const h = await hold(page, 'POST', '**/import');
    await page.setInputFiles('input[type=file]', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ people: [mine], visits })) });
    await visibleToast(page, 'Importando. No cierres la app.'); await page.waitForTimeout(5000); await visibleToast(page, 'Importando. No cierres la app.');
    // También si se va a otra pantalla. Al acabar, el resultado lo sustituye y no vuelve.
    await page.click('nav >> text=Ranking'); await visibleToast(page, 'Importando. No cierres la app.');
    h.free(); await visibleToast(page, 'Añadido: 30 visitas'); await page.waitForSelector('.toast span', { state: 'detached' });
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('platos: una sola lista por nota con lo que lleva cada palabra en el nombre, en su tipo o en el restaurante', async () => {
    const { page } = await group('Hugo', 'Carta', [{ id: 'c1', restaurant: 'Casa Pepe', starters: [['Croquetas de jamón', 9]] }, { id: 'c2', restaurant: 'La Dehesa', starters: [['Cecina', 6]] }, { id: 'c3', restaurant: 'El Faro', starters: [['Croquetas de choco', 8], ['Chipirones', 5]] }]);
    await page.click('nav >> text=Ranking'); await page.click('text="Platos"');
    const search = async (q) => { await page.fill('[aria-label="Buscar un plato"]', q); return page.evaluate(() => [...document.querySelectorAll('.board li')].map((l) => `${l.querySelector('.pos').textContent} ${l.querySelector('strong').textContent}`)); };
    assert.deepEqual(await search('jamón'), ['1 Croquetas de jamón', '2 Cecina']);
    assert.deepEqual(await search('calamares'), ['1 Chipirones']);
    assert.deepEqual(await search('croquetas pepe'), ['1 Croquetas de jamón']);
    assert.deepEqual(await search('gambas'), []); await page.waitForSelector('text=Ningún plato así');
    assert.deepEqual(await search('chocos'), ['1 Croquetas de choco']);
    // Con una errata se dice qué se enseña, sin mover el campo; con una palabra que no está, nada.
    const field = () => page.locator('[aria-label="Buscar un plato"]').boundingBox(), at = await field(), said = () => page.textContent('.count');
    assert.deepEqual(await search('croqetas'), ['1 Croquetas de jamón', '2 Croquetas de choco']); assert.match(await said(), /^Resultados de "croquetas"\. 2 restaurantes/); assert.deepEqual(await field(), at);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/errata.png` });
    await search('croquetas'); assert.doesNotMatch(await said(), /Resultados de/);
    assert.deepEqual(await search('cecilia'), []); await page.waitForSelector('text=Ningún plato así');
    await page.context().close();
  });

  await step('el aviso de un fallo se quita en cuanto el reintento funciona', async () => {
    const { page } = await group('Toni', 'Avisos');
    await page.click('nav >> text=Grupo'); await page.click('text=Cambiar nombre'); await page.fill('dialog input', 'Avisados');
    const cut = (r) => (r.request().method() === 'PATCH' ? r.abort() : r.fallback());
    await page.route('**/api/groups/*', cut); await page.click('dialog >> text=Guardar'); await visibleToast(page, 'Sin conexión');
    await page.unroute('**/api/groups/*', cut); await page.click('dialog >> text=Guardar');
    await page.waitForSelector('dialog', { state: 'detached' }); await page.waitForSelector('.toast span', { state: 'detached', timeout: 1000 });
    await page.context().close();
  });

  await step('quien llega tarde a la mesa queda con su principal, y si se borró el nombre no entra', async () => {
    const { page, gid } = await group('Tadeo', 'Mesa lenta'), mains = async () => (await local(page)).draft.visit.mains.length, people = async () => (await call(page, 'GET', `/groups/${gid}`)).body.people.map((p) => p.name).sort();
    const table = async () => { await plus(page); await page.waitForSelector('.rate'); if (await page.locator('text=Nombre >> input').count()) { await fill(page, 'Casa Lenta'); await next(page); } if (await page.locator('.chip[aria-pressed=true]').count() === 0) await page.click('.chip >> text=Tadeo'); await page.waitForSelector('text=1 comensal'); };
    await table();
    // Se borra el nombre sin esperar y se avanza a «Principales».
    let h = await hold(page, 'POST', '**/people'); const wait = async () => { h.free(); await page.waitForLoadState('networkidle'); await page.unrouteAll({ behavior: 'wait' }); };
    await page.fill('text=¿Falta alguien? >> input', 'Arrepentido'); await page.click('text="Añadir"'); await h.waiting(); await page.fill('text=¿Falta alguien? >> input', '');
    await next(page); await next(page); await page.waitForSelector('h1 >> text=Principales'); await wait();
    await page.waitForFunction((g) => globalThis.stored().data[g].people.some((p) => p.name === 'Arrepentido'), gid);
    assert.deepEqual([await page.locator('.plate-edit').count(), await mains(), (await local(page)).draft.visit.diners.length], [1, 1, 1]);
    // Se sale del formulario y se vuelve con la respuesta aún en camino: entra, y con principal.
    await page.press('text="Atrás"', 'Enter'); await page.press('text="Atrás"', 'Enter'); await page.waitForSelector('text=1 comensal');
    h = await hold(page, 'POST', '**/people'); await page.fill('text=¿Falta alguien? >> input', 'Tardón'); await page.click('text="Añadir"'); await h.waiting();
    await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await page.click('.notice.draft'); await page.waitForSelector('text=1 comensal'); await next(page); await next(page); await page.waitForSelector('h1 >> text=Principales');
    await wait(); await page.waitForFunction(() => document.querySelectorAll('.plate-edit').length === 2);
    assert.deepEqual(await page.$$eval('.plate-name', (l) => l.map((e) => e.value).sort()), ['Principal de Tadeo', 'Principal de Tardón']);
    // Lo mismo desde cualquier otro paso: al llegar a «Principales» está.
    await next(page); await next(page); await page.waitForSelector('h1 >> text=Servicio'); assert.equal(await page.locator('.taster').count(), 4);
    await next(page); await page.click('text=Guardar así'); await page.waitForSelector('.hero'); await page.waitForFunction(() => !globalThis.stored().pending.length);
    assert.deepEqual(await people(), ['Arrepentido', 'Tadeo', 'Tardón']); await page.context().close();
  });

  await step('un borrador que rompía el formulario, o de otra versión, se abre arreglado', async () => {
    const { page, gid } = await group('Saúl', 'Roto'), me = (await local(page)).data[gid].people[0].id, { body: luz } = await call(page, 'POST', `/groups/${gid}/people`, { id: crypto.randomUUID(), name: 'Luz' });
    await page.reload(); await page.waitForFunction(([g, id]) => globalThis.stored().data[g]?.people.some((p) => p.id === id), [gid, luz.id]); await plus(page); await fill(page, 'Casa Rota'); await next(page); await page.click('.chip >> text=Saúl'); await next(page); await next(page); await page.waitForSelector('h1 >> text=Principales');
    const good = (await local(page)).draft, put = async (change) => { await page.evaluate((d) => localStorage.setItem('restaurant-rater:borrador', JSON.stringify(d)), { ...good, ...change, visit: { ...good.visit, ...change.visit } }); await page.goto(`${BASE}/puntuar`); await page.waitForSelector('.rate h1'); };
    const plate = { id: 'x', name: 'Suelto', scores: {}, skipped: [] };
    await put({ visit: { diners: [me, luz.id] } }); await page.waitForFunction(() => document.querySelectorAll('.plate-edit').length === 2); assert.ok((await page.$$eval('.plate-name', (l) => l.map((e) => e.value))).includes('Principal de Luz'));
    for (const visit of [{ mains: [] }, { mains: [plate] }, { mains: [{ ...plate, scores: null, skipped: undefined }] }, { mains: null }, { diners: [me, 'ya-no-esta'] }, { mainShared: true, mains: [] }, { mainShared: true, mains: [{ ...plate, dinerId: me }] }, { starters: [{ id: 'y' }], desserts: 3, adjustments: null, note: null, pricePerPerson: 'x', visitedAt: 'ayer' }])
      for (let step = 0; step < 6; step++) { await put({ step, kept: { spare: 3, mains: { own: [null] } }, visit }); assert.equal(await page.locator('text=Algo ha fallado').count(), 0, JSON.stringify([step, visit])); }
    // Desde ahí se puede terminar.
    await put({ visit: { diners: [me, luz.id] } }); for (let i = 0; i < 3; i++) await next(page); await page.click('text=Guardar así'); await page.waitForSelector('.hero'); await page.waitForFunction(() => !globalThis.stored().pending.length);
    assert.equal((await server(page, gid)).length, 1); await page.context().close();
  });

  await step('si una pantalla falla se puede volver a cargar y descargar lo que hay en el móvil, sin perder nada', async () => {
    const { page, gid } = await group('Rocío', 'Fallo', [{ id: 'f1', restaurant: 'Casa Sana' }]);
    await page.context().setOffline(true); await plus(page); await fill(page, 'Casa Pendiente'); await next(page); await page.click('.chip >> text=Rocío'); for (let i = 0; i < 5; i++) await next(page); await page.click('text=Guardar así'); await page.waitForSelector('.hero'); await page.context().setOffline(false);
    await page.waitForFunction(() => !globalThis.stored().pending.length); await page.goto(BASE); await page.waitForSelector('.diary');
    // Datos descargados que ninguna versión debería dejar: sin red no se pueden sustituir.
    await page.route('**/api/**', (r) => r.abort()); await page.waitForLoadState('networkidle'); await sync(page); await page.waitForSelector('text=Sin conexión. Ves');
    await page.evaluate((g) => { const K = 'restaurant-rater', s = JSON.parse(localStorage.getItem(K)); s.data[g].visits = [{ id: 'rota' }]; localStorage.setItem(K, JSON.stringify(s)); localStorage.setItem(`${K}:visita:p`, JSON.stringify({ gid: 'otro', at: 1, baseVersion: 0, visit: { id: 'p', restaurant: 'Sin subir', diners: ['a'], mains: [] } })); }, gid);
    const { length } = problems, disk = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k.includes(':visita:')))), before = await disk();
    await page.reload(); await page.waitForSelector('text=Algo ha fallado'); await a11y(page, 'fallo'); await shot(page, 'fallo');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('text=Descargar lo que hay en el móvil')]), copy = JSON.parse((await import('node:fs')).readFileSync(await file.path(), 'utf8'));
    assert.equal(copy.movil['restaurant-rater:visita:p'].visit.restaurant, 'Sin subir'); assert.equal(await disk(), before);
    // Con red, al volver a cargar se descarga lo bueno.
    await page.unrouteAll({ behavior: 'wait' }); await page.waitForFunction((g) => { dispatchEvent(new Event('online')); return globalThis.stored().data[g]?.visits.length === 2; }, gid, { polling: 500 });
    await page.click('text=Volver a cargar'); await page.waitForSelector('.diary >> text=Casa Sana'); assert.equal(await disk(), before);
    // Los errores de esta prueba son a propósito.
    problems.splice(length); await page.context().close();
  });

  await step('una invitación o un enlace abiertos con un corte lo dicen y se abren solos al volver la red', async () => {
    const { page, gid } = await group('Quique', 'Con corte', [{ id: 'q1', restaurant: 'Casa Enlace' }]), { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body, other = await device();
    await login(other, 'Pía'); await other.waitForSelector('.diary'); let cut = true, asked = 0;
    await other.route('**/api/**', async (r) => { if (/invites|groups\/(?!fundadores)/.test(r.request().url()) && r.request().method() === 'GET') { asked++; if (cut) return r.abort(); } return r.continue(); });
    await other.goto(url); await other.waitForSelector('text=La invitación se abrirá sola'); assert.equal(await other.locator('text=No se puede usar').count(), 0); await a11y(other, 'invitación sin red'); await shot(other, 'invitacion-sin-red');
    cut = false; await sync(other); await other.waitForSelector('h1 >> text=Con corte');
    // Sin que nadie avise de que ha vuelto la red, también.
    cut = true; await other.reload(); await other.waitForSelector('text=La invitación se abrirá sola'); cut = false; await other.waitForSelector('h1 >> text=Con corte', { timeout: 20_000 });
    await other.click('.btn.primary'); await other.waitForSelector('.switcher >> text=Con corte');
    // Un enlace a una visita: el corte es solo de esa petición.
    const fresh = await device(); await login(fresh, 'Pía'); await fresh.waitForSelector('.diary'); cut = true;
    await fresh.route('**/api/**', async (r) => (cut && r.request().url().includes(gid) ? r.abort() : r.continue())); await fresh.goto(`${BASE}/visita/${gid}/Con corte-q1`); await fresh.waitForSelector('text=Se abrirá solo en cuanto se pueda'); await a11y(fresh, 'enlace sin red');
    cut = false; await sync(fresh); await fresh.waitForSelector('.hero >> text=Casa Enlace');
    // Una que no vale sí se dice, y no se insiste.
    await call(page, 'DELETE', `/groups/${gid}/invites`); const guest2 = await device(); await guest2.goto(url); await guest2.waitForSelector('text=No se puede usar esta invitación'); assert.ok(asked > 0);
    for (const p of [page, other, fresh, guest2]) { await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.context().close(); }
  });

  await step('la ficha y la lista no se mueven cuando un aviso llega o se va solo: subida, rechazo y su arreglo', async () => {
    const { page, gid } = await group('Nerea', 'Sin saltos', [{ id: 'n1', restaurant: 'Casa Repetida' }, { id: 'n2', restaurant: 'Casa Repetida' }]);
    // Dónde está todo lo que se puede pulsar, menos lo del propio aviso y el último botón, que cambia de nombre sin moverse.
    const spots = () => page.$$eval('main :is(a, button)', (all) => all.filter((e) => !e.closest('.notice')).map((e) => { const { left, top } = e.getBoundingClientRect(); return [Math.round(left), Math.round(top + scrollY)]; }));
    const edit = async (name) => { await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', name); for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así'); await page.waitForSelector(`h1 >> text=${name}`); };
    const settled = () => page.waitForFunction(() => { const { pending, draft } = globalThis.stored(); return !draft && !pending.length; });
    await page.click('.row >> text=Casa Repetida');
    let h = await hold(page, 'PUT', '**/visits/*'); await edit('Casa repetida'); await h.waiting(); await page.waitForSelector('text=Guardada en este móvil. Subiendo…'); let at = await spots();
    h.free(); await settled(); await page.waitForSelector('main .notice', { state: 'detached' }); assert.deepEqual(await spots(), at); await page.unrouteAll({ behavior: 'wait' });
    // Un rechazo que llega con la ficha a la vista.
    let no; const gate = new Promise((ok) => { no = ok; });
    await page.route('**/visits/*', async (r) => { if (r.request().method() !== 'PUT') return r.continue(); await gate; return r.fulfill({ status: 409, json: { error: 'Esta visita ha cambiado desde que la abriste' } }); });
    await edit('Casa Repetida'); await page.waitForSelector('text=Guardada en este móvil'); at = await spots();
    no(); await page.waitForSelector('text=No se ha podido subir. Esta visita ha cambiado'); assert.deepEqual(await spots(), at); await a11y(page, 'rechazo sobre la ficha');
    await late(page); await page.waitForSelector('.notice.bad >> text=Guardar la mía'); at = (await spots()).slice(0, -1); await page.unrouteAll({ behavior: 'wait' });
    await page.click('text=Guardar la mía'); await settled(); await page.waitForSelector('main .notice', { state: 'detached' }); await page.waitForFunction(() => document.activeElement?.matches('.hero h1')); assert.deepEqual((await spots()).slice(0, at.length), at); await a11y(page, 'hueco del aviso');
    // En la lista, también donde «Sin subir» no cabe en la misma línea.
    await page.setViewportSize({ width: 320, height: 700 }); h = await hold(page, 'PUT', '**/visits/*'); await edit('Casa Segunda'); await h.waiting(); await page.click('nav >> text=Sitios'); await page.waitForSelector('.tag >> text=Sin subir'); at = await spots();
    h.free(); await settled(); await page.waitForSelector('.tag >> text=Sin subir', { state: 'hidden' }); assert.deepEqual(await spots(), at); await page.unrouteAll({ behavior: 'wait' }); await page.click('.row >> text=Casa Segunda');
    // Y si la rechazan.
    h = await hold(page, 'PUT', '**/visits/*'); await edit('Casa Tercera'); await h.waiting(); await page.click('nav >> text=Sitios'); await page.waitForSelector('text=Subiendo visitas'); at = await spots();
    await call(page, 'DELETE', `/groups/${gid}/visits/${(await local(page)).pending[0].visit.id}`); h.free();
    await page.waitForSelector('text=Hay visitas que no se han podido subir.'); assert.deepEqual(await spots(), at); await a11y(page, 'rechazo sobre la lista'); await shot(page, 'rechazo-lista');
    await late(page); await page.click('.notice.bad >> text=Casa Tercera'); await page.waitForSelector('text=Esta visita está en la papelera');
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('al empezar y al acabar una subida, o al irse y volver la red, la lista no se mueve', async () => {
    const { page } = await group('Marga', 'Quieta', [{ id: 'm1', restaurant: 'Casa Quieta' }]), top = () => page.$eval('.diary .row:has-text("Casa Quieta")', (e) => Math.round(e.getBoundingClientRect().top + scrollY));
    const h = await hold(page, 'PUT', '**/visits/*');
    await plus(page); await fill(page, 'Casa Antigua'); await page.fill('input[type=date]', '2020-01-01'); await next(page); await page.click('.chip >> text=Marga'); for (let i = 0; i < 5; i++) await next(page); await page.click('text=Guardar así'); await seen(page); await h.waiting();
    await page.click('[aria-label=Volver]'); await page.waitForSelector('text=Subiendo visitas'); const at = await top(); await a11y(page, 'subiendo'); await shot(page, 'subiendo');
    h.free(); await page.waitForFunction(() => !globalThis.stored().pending.length); await page.waitForSelector('text=Subiendo visitas', { state: 'detached' }); assert.equal(await top(), at);
    await page.unrouteAll({ behavior: 'wait' }); await page.context().setOffline(true); await page.waitForSelector('text=Sin conexión. Ves'); assert.equal(await top(), at); await a11y(page, 'sin red');
    await page.context().setOffline(false); await page.waitForSelector('text=Sin conexión. Ves', { state: 'detached', timeout: 12_000 }); assert.equal(await top(), at); await page.context().close();
  });

  // Lo que se puede pulsar fuera de los avisos y de la barra de abajo, y dónde está.
  const still = (page) => page.$$eval('main :is(a, button)', (all) => all.filter((e) => !e.closest('.notice')).map((e) => { const { left, top } = e.getBoundingClientRect(); return [e.textContent, Math.round(left), Math.round(top + scrollY)]; }));
  /** Lo que se lee en los avisos, sin los huecos. */
  const said = (page) => page.$$eval('main .notice', (all) => all.filter((e) => !e.hidden).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean));
  const saysUntil = (page, text, on = true) => page.waitForFunction(([text, on]) => [...document.querySelectorAll('main .notice')].some((e) => !e.hidden && e.innerText.replace(/\s+/g, ' ').includes(text)) === on, [text, on], { timeout: 8000 }).catch(async () => assert.fail(`«${text}» ${on}: ${JSON.stringify(await said(page))}`));

  await step('en ninguna pantalla se mueve nada cuando aparece o se va un aviso que va por encima', async () => {
    const { page, gid } = await group('Quique', 'Sin baile', [{ id: 'q1', restaurant: 'Casa Baile', starters: [['Croquetas', 8]] }]), net = page.context();
    const check = async (where) => {
      const at = await still(page); assert.ok(at.length, where);
      await net.setOffline(true); await saysUntil(page, 'Sin conexión. Ves'); assert.deepEqual(await still(page), at, `${where}, sin red`);
      await net.setOffline(false); await saysUntil(page, 'Sin conexión. Ves', false); assert.deepEqual(await still(page), at, `${where}, otra vez con red`);
    };
    await page.waitForSelector('.row'); await check('sitios');
    await page.click('nav >> text=Ranking'); await check('ranking'); await page.click('.filter-btn'); await check('ranking con filtros'); await page.click('text="Platos"'); await page.waitForSelector('.board .row'); await check('platos'); await page.click('text=GeoRanking'); await check('países'); await page.click('.board .row'); await check('ciudades');
    await page.click('nav >> text=Grupo'); await check('grupo'); await page.click('nav >> text=Cuenta'); await check('cuenta');
    // Una visita que rechaza el servidor mientras se mira el ranking: el aviso trae un botón.
    let free; const no = new Promise((ok) => { free = ok; });
    await page.route('**/visits/*', async (r) => { if (r.request().method() !== 'PUT') return r.continue(); await no; return r.fulfill({ status: 400, json: { error: 'No vale' } }); });
    await page.goto(`${BASE}/visita/${gid}/Sin baile-q1`); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Baila'); for (let i = 0; i < 6; i++) await next(page); await page.waitForSelector('h1 >> text=Casa Baila');
    await page.click('[aria-label=Volver]'); await page.click('nav >> text=Ranking'); await saysUntil(page, 'Subiendo visitas'); const at = await still(page); free(); await saysUntil(page, 'no se han podido subir'); assert.deepEqual(await still(page), at);
    await page.unrouteAll({ behavior: 'wait' }); await net.close();
  });

  await step('con dos ventanas y red lenta, al volver a entrar cada una recupera su grupo', async () => {
    const { page } = await group('Nerea', 'Ventana lenta', [{ id: 'n1', restaurant: 'Casa Lenta' }]), two = await page.context().newPage(), here = (p, name) => p.waitForSelector(`.switcher >> text=${name}`);
    // A la segunda, la respuesta de cuando no había sesión le llega después de entrar en la primera.
    await two.route('**/api/me', async (r) => { const answer = await r.fetch().catch(() => null); await new Promise((ok) => setTimeout(ok, 750)); if (answer) await r.fulfill({ response: answer }).catch(() => {}); });
    await two.goto(`${BASE}/ranking`); await two.waitForSelector('text=Casa Lenta');
    await page.click('nav >> text=Cuenta'); await page.click('text=Cerrar sesión'); await page.waitForSelector('text=Constitución'); await here(two, 'Constitución'); await two.waitForSelector('.rank-top');
    await login(page, 'Nerea'); await here(page, 'Ventana lenta'); await here(two, 'Ventana lenta');
    await two.unrouteAll({ behavior: 'ignoreErrors' }); await page.context().close();
  });
  await step('con dos ventanas, cerrar la sesión, borrar la cuenta o salir del grupo en una lleva a la otra al grupo público', async () => {
    const { page, gid } = await group('Rosa', 'Dos ventanas', [{ id: 'r1', restaurant: 'Casa Ventana' }]), { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body, zoe = await device();
    await login(zoe, 'Zoe', new URL(url).pathname); await zoe.click('text=Unirme como Zoe'); await zoe.waitForSelector('text=Casa Ventana');
    const other = await zoe.context().newPage(), here = (p, name) => p.waitForSelector(`.switcher >> text=${name}`);
    await other.goto(BASE); await here(other, 'Dos ventanas'); await other.waitForSelector('text=Casa Ventana');
    await zoe.click('nav >> text=Grupo'); await zoe.click('text=Salir del grupo'); await zoe.click('dialog >> text="Salir"'); await here(zoe, 'Constitución'); await here(other, 'Constitución'); await other.waitForSelector('.diary');
    await login(page, 'Rosa'); const two = await page.context().newPage(); await here(page, 'Dos ventanas'); await two.goto(`${BASE}/ranking`); await two.waitForSelector('text=Casa Ventana');
    await page.click('nav >> text=Cuenta'); await page.click('text=Cerrar sesión'); await page.waitForSelector('text=Constitución'); await here(two, 'Constitución'); await two.waitForSelector('.rank-top'); assert.equal((await local(two)).me.user, null);
    // Al volver a entrar, las dos recuperan el suyo.
    await login(page, 'Rosa'); await here(page, 'Dos ventanas'); await here(two, 'Dos ventanas'); await two.waitForSelector('text=Casa Ventana');
    await page.click('nav >> text=Cuenta'); await page.click('text=Borrar cuenta'); await page.click('dialog >> .danger'); await here(two, 'Constitución'); await two.waitForSelector('.rank-top');
    await Promise.all([zoe, page].map((p) => p.context().close()));
  });

  await step('el tipo automático de un plato es el elegido en otra visita al mismo sitio, y no se guarda en esta', async () => {
    const { page, gid } = await group('Saúl', 'Tipos', [{ id: 's1', restaurant: 'Casa Tipo', starters: [['La Bomba', 8]] }]);
    const [v] = await server(page, gid), { score: _s, version, createdBy: _c, canEdit: _e, ...rest } = v;
    assert.equal((await call(page, 'PUT', `/groups/${gid}/visits/${v.id}`, { visit: { ...rest, starters: rest.starters.map((p) => ({ ...p, family: 'Croquetas' })) }, baseVersion: version })).status, 200);
    await sync(page); await plus(page); await page.fill('text=Nombre >> input', 'Casa Tipo'); await page.press('text=Nombre >> input', 'Tab'); await next(page); await page.click('.chip >> text=Saúl'); await next(page);
    const type = page.locator('.plate-type select').first(), shown = () => type.evaluate((e) => e.selectedOptions[0].textContent);
    assert.equal(await shown(), 'Ninguno (automático)'); await page.fill('.plate-name', 'La bomba'); assert.equal(await shown(), 'Croquetas (automático)');
    await type.selectOption('Tacos'); assert.equal(await type.locator('option').first().textContent(), 'Croquetas (automático)'); await type.selectOption(''); assert.equal(await shown(), 'Croquetas (automático)');
    assert.ok(!('family' in (await local(page)).draft.visit.starters[0])); await page.context().close();
  });

  await step('al volver a entrar con la sesión caducada no se sigue pidiendo que se inicie', async () => {
    const { page } = await group('Celia', 'De Celia');
    await page.route('**/visits/*', (r) => r.abort()); await plus(page); await fill(page, 'Casa Caducada'); await finish(page, 'Celia'); await seen(page); await page.waitForFunction(() => globalThis.stored().pending.length === 1);
    await page.context().clearCookies(); await page.click('[aria-label=Volver]'); await sync(page); await page.click('nav >> text=Cuenta'); await saysUntil(page, 'Inicia sesión para subir');
    await page.unrouteAll({ behavior: 'wait' }); await login(page, 'Celia', '/cuenta'); await page.waitForSelector('text=Cerrar sesión'); await page.waitForFunction(() => !globalThis.stored().pending.length);
    await saysUntil(page, 'Inicia sesión', false); await a11y(page, 'cuenta al volver a entrar');
    await page.context().close();
  });

  await step('al cambiar de cuenta, en la misma pestaña o en otra, los avisos dicen lo de la cuenta de ahora y nada se mueve', async () => {
    const { page, gid } = await group('Alma', 'De las dos', [{ id: 'a1', restaurant: 'Casa Común' }, { id: 'a2', restaurant: 'Casa Segunda' }]), { url } = (await call(page, 'POST', `/groups/${gid}/invites`, {})).body;
    const bruno = await device(); await login(bruno, 'Bruno', new URL(url).pathname); await bruno.click('text=Unirme como Bruno'); await bruno.waitForSelector('.diary'); await bruno.context().close();
    // Una visita rechazada y una edición a medias, las dos de Alma.
    // Ancha, para que «, de Alma» quepa en la misma línea con cualquier tipo de letra: si no, el aviso va por encima.
    await page.setViewportSize({ width: 900, height: 844 });
    await page.route('**/visits/*', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 400, json: { error: 'No vale' } }) : r.continue())); await plus(page); await fill(page, 'Casa Parada'); await finish(page, 'Alma'); await seen(page); await page.waitForFunction(() => globalThis.stored().pending[0]?.error);
    await page.click('[aria-label=Volver]'); await page.click('.row >> text=Casa Común'); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa cambiada'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    await page.click('nav >> text=Ranking'); await page.click('nav >> text=Sitios'); await saysUntil(page, 'Edición de Casa Común a medias Continuar'); await saysUntil(page, 'Casa Parada');
    const parada = `/visita/${gid}/${(await local(page)).pending[0].visit.id}`, ficha = await page.context().newPage(); await ficha.goto(BASE + parada); await saysUntil(ficha, 'No se ha podido subir. No vale. Reintentar');
    // En la ficha, lo que va detrás del aviso.
    const below = () => ficha.$eval('.parts', (e) => Math.round(e.getBoundingClientRect().top + scrollY)), was = await below(), at = await still(page), tab = await page.context().newPage(); await tab.setViewportSize({ width: 900, height: 844 });
    // Otra pestaña entra con otra cuenta del grupo: en las que ya estaban abiertas cambia lo que se lee y nada de sitio.
    await tab.context().clearCookies(); await login(tab, 'Bruno'); await saysUntil(tab, 'Edición de Casa Común a medias, de Alma');
    await saysUntil(page, 'no se guardaron con tu cuenta'); await saysUntil(page, 'no se han podido subir', false); await saysUntil(page, 'a medias, de Alma'); assert.deepEqual(await still(page), at);
    await saysUntil(ficha, 'no se guardó con tu cuenta'); await saysUntil(ficha, 'Reintentar', false); assert.equal(await ficha.locator('.notice.bad').count(), 0); assert.equal(await below(), was);
    await late(page); await saysUntil(page, 'Ábrelas para decidir qué hacer. Casa Parada'); await page.waitForFunction(() => document.activeElement?.id === 'aviso-ajenas'); await a11y(page, 'tras pedir ver el aviso');
    // Y vuelve Alma: nada le dice que sea de otra.
    await tab.context().clearCookies(); await login(tab, 'Alma'); await saysUntil(page, 'de Alma', false); await saysUntil(page, 'Edición de Casa Común a medias Continuar'); await saysUntil(page, 'no se guardaron con tu cuenta', false);
    await saysUntil(tab, 'Edición de Casa Común a medias Continuar'); assert.ok(!(await said(tab)).some((t) => /de Alma|con tu cuenta/.test(t)), String(await said(tab)));
    await saysUntil(ficha, 'No vale. Reintentar'); assert.equal(await below(), was); await page.context().close();
  });

  await step('con el móvil lleno y una visita que no se puede subir, se ven los dos avisos y el botón', async () => {
    const { page } = await group('Lorea', 'Sin sitio', [{ id: 'l1', restaurant: 'Casa Llena' }]); let refused = false;
    await page.route('**/visits/*', (r) => (r.request().method() !== 'PUT' ? r.continue() : refused ? r.fulfill({ status: 400, json: { error: 'No vale' } }) : r.abort()));
    await page.click('.row >> text=Casa Llena'); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Rebosada');
    await page.evaluate(() => { globalThis.put = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('', 'QuotaExceededError'); }; });
    for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
    // En la ficha y en la lista, si el rechazo llega estando en ellas.
    refused = true; await sync(page); await page.waitForSelector('text=Ver qué hacer'); assert.match(await page.innerText('.notice.standing'), /no tiene espacio[^]*No se ha podido subir/); assert.equal(await page.locator('.toast').isVisible(), false); await a11y(page, 'móvil lleno y sin subir');
    await page.click('text=Ver qué hacer'); refused = false; await page.click('text=Reintentar'); await page.waitForFunction(() => !document.querySelector('.notice.bad'));
    await page.click('nav >> text=Sitios'); await page.waitForSelector('.row'); refused = true; await sync(page); await page.waitForSelector('.notice.standing .text-btn'); assert.match(await page.innerText('.notice.standing'), /no tiene espacio/); assert.equal(await page.locator('.toast').isVisible(), false); await page.click('.notice.standing .text-btn');
    await page.evaluate(() => { Storage.prototype.setItem = globalThis.put; });
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('con el teclado, al ver un aviso o resolverlo el foco sigue en el aviso o pasa al título', async () => {
    const { page } = await group('Leire', 'Con teclado', [{ id: 'l1', restaurant: 'Casa Foco' }, { id: 'l2', restaurant: 'Casa Otra' }]), on = (selector) => page.waitForFunction((s) => document.activeElement?.matches(s), selector);
    let status = 400; await page.route('**/visits/*', (r) => (r.request().method() === 'PUT' && status ? r.fulfill({ status, json: { error: 'No vale' } }) : r.continue()));
    await page.click('.row >> text=Casa Foco'); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Teclado'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await page.waitForSelector('.notice.draft');
    await page.click('.notice.draft'); for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
    await page.waitForSelector('text=Ver qué hacer'); await page.press('.standing .text-btn', 'Enter'); await on('.notice.bad .btn');
    // Falla otra vez: el aviso vuelve a su sitio y el foco, con él.
    await page.press('text=Reintentar', 'Enter'); await on('.notice.bad .btn');
    status = 0; await page.press('text=Reintentar', 'Enter'); await page.waitForFunction(() => !globalThis.stored().pending.length); await on('.hero h1');
    // Descartar, con su pregunta.
    status = 400; await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Fallida'); for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
    await page.waitForSelector('text=Ver qué hacer'); await page.press('.standing .text-btn', 'Enter'); await page.press('text=Descartar mis cambios', 'Enter'); await page.press('dialog >> .danger', 'Enter'); await on('.hero h1');
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('lo que una pestaña descarta deja de ofrecerse en las demás, sin que se mueva nada', async () => {
    const { page, gid } = await group('Inma', 'Dos pestañas', [{ id: 'i1', restaurant: 'Casa Fija' }, { id: 'i2', restaurant: 'Casa Otra' }]);
    const leave = async (name) => { await plus(page); await page.fill('text=Nombre >> input', name); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await page.waitForSelector('.notice.draft'); };
    await leave('Casa a Medias'); const other = await page.context().newPage(), sheet = await page.context().newPage(); await sheet.goto(BASE); await other.goto(BASE); await saysUntil(other, 'Casa a Medias a medias Continuar'); const at = await still(other);
    // La otra ve lo que se escribe después. Si ya no cabe en su sitio, por encima.
    const rename = (name) => sheet.evaluate((name) => { const k = 'restaurant-rater:borrador', d = JSON.parse(localStorage.getItem(k)); d.visit.restaurant = name; localStorage.setItem(k, JSON.stringify(d)); }, name);
    await rename('Casa'); await saysUntil(other, 'Casa a medias Continuar'); assert.deepEqual(await still(other), at);
    await rename('Restaurante con un nombre larguísimo '.repeat(3).trim()); await saysUntil(other, 'Hay un borrador a medias. Ver'); assert.deepEqual(await still(other), at);
    await late(other); await saysUntil(other, 'larguísimo a medias Continuar'); await other.waitForFunction(() => document.activeElement?.id === 'aviso-borrador'); await a11y(other, 'borrador con un nombre largo');
    // Se cierra la sesión sabiendo que se pierde.
    await page.click('nav >> text=Cuenta'); await page.click('text=Cerrar sesión'); await page.click('dialog >> .danger'); await page.waitForFunction(() => globalThis.stored().me?.user === null);
    await saysUntil(other, 'Continuar', false); assert.equal(await other.locator('.notice.draft').isVisible(), false); assert.equal((await local(other)).draft, null);
    await login(page, 'Inma'); await other.waitForSelector('.switcher >> text=Dos pestañas'); await other.waitForSelector('.row >> text=Casa Fija');
    // Ni con la pregunta ya abierta, en la ficha o al pulsar +.
    const ficha = `/visita/${gid}/Dos pestañas-i1`; await page.goto(BASE + ficha); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa cambiada'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
    await sheet.goto(`${BASE}/visita/${gid}/Dos pestañas-i2`); await sheet.click('text=Editar visita'); await sheet.waitForSelector('dialog >> text=Tienes un borrador a medias'); await other.goto(BASE); await plus(other); await other.waitForSelector('dialog >> text=Estás editando Casa Fija');
    await page.click('.notice.draft'); await page.click('[aria-label=Salir]'); await page.click('dialog >> text=Descartar');
    for (const p of [sheet, other]) { await p.waitForSelector('dialog >> text=Ya no hay nada a medias'); assert.equal(await p.locator('dialog .primary').isDisabled(), true); await a11y(p, 'pregunta sin borrador'); }
    await page.context().close();
  });

  await step('se pide cerrar la sesión, la respuesta se pierde y lo que se guarda después sigue ahí al volver a entrar', async () => {
    for (const [name, button] of [['Fermín', 'Cerrar sesión'], ['Felisa', 'Borrar cuenta']]) {
      const { page } = await group(name, `De ${name}`), { body: other } = await call(page, 'GET', '/me');
      let cut = false;
      // La petición llega al servidor; su respuesta y todo lo de después, no.
      await page.route('**/api/**', async (r) => { const { url, method } = { url: r.request().url(), method: r.request().method() }; if (/\/api\/(logout|me)$/.test(url) && method !== 'GET') { cut = true; await r.fetch(); return r.abort(); } return cut ? r.abort() : r.continue(); });
      await page.click('nav >> text=Cuenta'); await page.click(`.block >> text=${button}`); if (button === 'Borrar cuenta') await page.click('dialog >> .danger'); await visibleToast(page, 'Sin conexión');
      if (await page.locator('dialog').count()) await page.click('dialog >> text=Cancelar');
      await page.click('nav >> text=Sitios'); await plus(page); await fill(page, 'Casa Después'); await next(page); await page.click(`.chip >> text=${name}`); for (let i = 0; i < 5; i++) await next(page); await page.click('text=Guardar así'); await seen(page);
      await page.click('[aria-label=Volver]'); await plus(page); await page.fill('text=Nombre >> input', 'Casa Empezada'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador');
      await page.unrouteAll({ behavior: 'wait' }); await sync(page); await page.waitForFunction(() => globalThis.stored().me?.user === null);
      assert.deepEqual([(await local(page)).pending.map((p) => [p.visit.restaurant, p.by.id]), (await local(page)).draft.visit.restaurant], [[['Casa Después', other.user.id]], 'Casa Empezada']);
      await page.waitForSelector('.notice >> text=Inicia sesión para subir'); await a11y(page, 'cerrada con pendientes');
      if (button === 'Cerrar sesión') { await login(page, name); await page.waitForFunction(() => globalThis.stored().me?.user && !globalThis.stored().pending.length); assert.equal((await local(page)).draft.visit.restaurant, 'Casa Empezada'); }
      await page.context().close();
    }
  });

  await step('con un nombre de grupo largo, «Salir» no se estrecha', async () => {
    const { page } = await group('Celia', 'La cuadrilla de los jueves que nunca se pone de acuerdo'); await plus(page); await page.waitForSelector('.where');
    const { width, height } = await page.locator('[aria-label=Salir]').boundingBox(); assert.deepEqual([width, height], [44, 44]); await a11y(page, 'grupo de nombre largo'); await page.context().close();
  });

  await step('la papelera enseña las que no caben de una vez', async () => {
    const { page, gid } = await group('Pepa', 'Con cubo', [{ id: 't1', restaurant: 'Casa Tirada' }]); await call(page, 'DELETE', `/groups/${gid}/visits/Con cubo-t1`);
    const [one] = (await call(page, 'GET', `/groups/${gid}/trash`)).body, many = Array.from({ length: 101 }, (_, i) => ({ ...one, id: `t${i}`, restaurant: `Tirada ${i}` }));
    await page.route('**/trash*', (r) => { const from = Number(new URL(r.request().url()).searchParams.get('from')); return r.fulfill({ json: many.slice(from, from + 100) }); });
    await page.click('nav >> text=Cuenta'); await page.click('text=Papelera'); await page.waitForSelector('dialog >> text=Tirada 99'); assert.equal(await page.locator('dialog li').count(), 100);
    await page.click('text=Ver más antiguas'); await page.waitForSelector('dialog >> text=Tirada 100'); assert.deepEqual([await page.locator('dialog li').count(), await page.locator('text=Ver más antiguas').count()], [101, 0]); await a11y(page, 'papelera larga');
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('borrar una visita con red lenta no se lleva lo que se escribe mientras responde', async () => {
    const { page } = await group('Lola', 'Borrado lento', [{ id: 'l1', restaurant: 'Casa Lola' }]); await page.click('.row >> text=Casa Lola');
    const h = await hold(page, 'DELETE', '**/visits/*'); await page.click('text="Borrar"'); await page.click('text=Borrar visita'); await h.waiting(); await page.click('dialog >> text=Conservar');
    await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa Lola, corregida'); h.free(); await page.waitForSelector('text=Esta visita ya no está');
    await page.waitForSelector('dialog .primary:not([disabled])'); await page.click('text=Dejar en borrador'); await page.waitForSelector('.notice.draft'); assert.equal((await local(page)).draft.visit.restaurant, 'Casa Lola, corregida');
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('seleccionar un texto con el ratón y soltar fuera no cierra la hoja; pulsar fuera, sí', async () => {
    const { page } = await group('Berta', 'Con ratón', [{ id: 'r1', restaurant: 'Casa Ratón' }]);
    await page.click('nav >> text=Grupo'); await page.click('text=Gestionar >> nth=0');
    const { x, y, width, height } = await page.locator('dialog input').first().boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2); await page.mouse.down(); await page.mouse.move(x + 5, 20, { steps: 4 }); await page.mouse.up();
    assert.equal(await page.locator('dialog[open]').count(), 1);
    await page.mouse.click(x + 5, 20); await page.waitForSelector('dialog', { state: 'detached' });
    await page.context().close();
  });

  await step('un sitio sin nota no lleva puesto, y «Sin subir» sale aunque lo pendiente no sea lo último de ese sitio', async () => {
    const { page, gid, me } = await group('Olga', 'Sin nota');
    const save = (id, restaurant, visitedAt, skipped) => call(page, 'PUT', `/groups/${gid}/visits/${id}`, { baseVersion: 0, visit: { id, restaurant, category: 'Bar', city: 'Lugo', country: 'España', visitedAt, diners: [me], mainShared: true, starters: [], mains: [{ id: 'm', name: 'Callos', scores: { [me]: 7 }, skipped }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' } });
    for (const args of [['sn1', 'Casa Nota', 1_700_000_000_000, []], ['sn2', 'Casa Nota', 1_600_000_000_000, []], ['sn3', 'Casa Muda', 1_650_000_000_000, [me]]]) assert.equal((await save(...args)).status, 201);
    await page.reload(); await page.waitForSelector('.diary >> text=Casa Muda');
    await page.click('nav >> text=Ranking'); await page.waitForSelector('.board >> text=Casa Muda');
    assert.deepEqual(await page.locator('.board li').evaluateAll((all) => all.map((li) => [li.querySelector('strong').textContent, li.querySelector('.pos')?.textContent ?? '', li.className])), [['Casa Nota', '1', 'first'], ['Casa Muda', '', '']]);
    await page.context().setOffline(true);
    await page.goto(`${BASE}/visita/${gid}/sn2`); await page.click('text=Editar visita'); await page.fill('text=Nombre >> input', 'Casa nota'); for (let i = 0; i < 6; i++) await next(page); if (await page.locator('text=Guardar así').count()) await page.click('text=Guardar así');
    await page.waitForSelector('.notice'); await page.click('nav >> text=Sitios');
    assert.deepEqual(await page.locator('.diary .row').evaluateAll((all) => all.map((r) => [r.querySelector('strong').textContent.toLowerCase(), !!r.querySelector('.tag')])), [['casa nota', true], ['casa muda', false]]);
    await page.context().close();
  });

  await step('la invitación de administrar se ofrece a quien ya es miembro, y al importar se dice lo que se borró en la v3', async () => {
    const { page, gid } = await group('Inés', 'Con mando');
    let sent = 0;
    await page.route('**/api/invites/sube', (r) => { if (r.request().method() === 'POST') { sent++; return r.fulfill({ json: { groupId: gid } }); } return r.fulfill({ json: { groupId: gid, groupName: 'Con mando', isPublic: false, person: 'Inés', claimable: [], alreadyMember: true, promotes: true } }); });
    await page.goto(`${BASE}/unirse/sube`); await page.waitForSelector('text=pasas también a administrarlo'); await a11y(page, 'invitación de administrar');
    await page.click('text=Administrar el grupo'); await page.waitForURL(`${BASE}/`); assert.equal(sent, 1);
    // La de otro comensal lo dice antes, y no ofrece administrar.
    await page.route('**/api/invites/ajena', (r) => r.fulfill({ json: { groupId: gid, groupName: 'Con mando', isPublic: false, person: 'Otra', claimable: [], alreadyMember: true, foreign: true } }));
    await page.goto(`${BASE}/unirse/ajena`); await page.waitForSelector('text=es de Otra, y aquí eres otra persona'); assert.equal(await page.locator('text=Administrar el grupo').count(), 0); await a11y(page, 'invitación ajena'); await page.click('text="Entrar"'); await page.waitForURL(`${BASE}/`);
    // Sin nadie más administrando solo se puede borrar el grupo.
    await page.click('nav >> text=Grupo'); await page.waitForSelector('text=Borrar grupo'); assert.equal(await page.locator('text=Salir del grupo').count(), 0);
    await page.route(`**/api/groups/${gid}`, async (r) => { const d = await (await r.fetch()).json(); return r.fulfill({ json: { ...d, group: { ...d.group, shared: true } } }); });
    await page.reload(); await page.click('text=Salir del grupo'); await page.waitForSelector('text=¿Salir de Con mando?'); await a11y(page, 'salir quien administra'); await page.click('text=Cancelar'); assert.equal(await page.locator('text=Borrar grupo').count(), 1);
    await page.route('**/import', (r) => r.fulfill({ json: { people: 0, visits: 0, deleted: ['z1', 'z2'] } }));
    await page.click('nav >> text=Cuenta'); await page.setInputFiles('input[type=file]', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from('{"people":[],"visits":[]}') });
    await visibleToast(page, 'No hay nada nuevo. 2 visitas de la copia se borraron en la app anterior y no vuelven');
    await page.unrouteAll({ behavior: 'wait' }); await page.context().close();
  });

  await step('lo que falta para seguir se deja de pedir al corregirlo o al cambiar de paso', async () => {
    const { page } = await group('Rosa', 'Con prisa'), none = () => page.waitForFunction(() => !document.querySelector('.toast span'), null, { timeout: 1500 });
    await plus(page); await next(page); await visibleToast(page, 'Falta el nombre'); await page.fill('text=Nombre >> input', 'Casa Prisa'); await none();
    await page.selectOption('text=Cocina >> select', 'Bar'); await page.fill('text=Ciudad >> input', 'Lugo'); await page.waitForSelector('[role=option]');
    await next(page); await visibleToast(page, 'Elige la ciudad en la lista'); await page.click('[role=option] >> text="Lugo" >> nth=0'); await none();
    await next(page); await page.waitForSelector('h1 >> text=Mesa');
    await next(page); await visibleToast(page, 'Elige al menos a una persona'); await page.click('.chip >> text=Rosa'); await none();
    await page.fill('text=¿Falta alguien? >> input', 'Eva'); await next(page); await visibleToast(page, '«Eva» está sin añadir'); await page.fill('text=¿Falta alguien? >> input', ''); await none();
    await page.click('.chip >> text=Rosa'); await next(page); await visibleToast(page, 'Elige al menos a una persona'); await page.click('text="Atrás"'); await page.waitForSelector('h1 >> text=Restaurante'); await none();
    await page.context().close();
  });

  await step('si se pierde la respuesta, el aviso de que no hay red se va en cuanto se ve hecho', async () => {
    const { page, gid } = await group('Olga', 'Sin respuesta', [{ id: 'o1', restaurant: 'Casa Ida' }]), none = () => page.waitForFunction(() => !document.querySelector('.toast span'), null, { timeout: 3000 });
    const lose = async (f, done) => { await page.route('**/api/**', async (r) => { if (r.request().method() === 'GET') return r.continue(); await r.fetch(); return r.abort(); }); await f(); await page.waitForSelector(done); await none(); await page.unrouteAll({ behavior: 'wait' }); };
    await page.click('text=Casa Ida');
    await lose(async () => { await page.click('text="Borrar"'); await page.click('text=Borrar visita'); }, 'text=Esta visita ya no está');
    await page.click('text=Ver restaurantes'); await page.click('nav >> text=Grupo'); await page.fill('text=Añadir a alguien >> input', 'Pepe'); await page.click('text="Añadir"'); await page.waitForSelector('.plain >> text=Pepe');
    await lose(async () => { await page.click('.plain li:has-text("Pepe") >> text=Gestionar'); await page.click('text="Eliminar"'); await page.waitForSelector('dialog', { state: 'detached' }); }, '.plain:not(:has-text("Pepe"))');
    await lose(async () => { await page.click('text=Borrar grupo'); await page.click('dialog >> .danger'); }, '.switcher:not(:has-text("Sin respuesta"))');
    assert.equal((await call(page, 'GET', `/groups/${gid}`)).status, 404);
    await page.click('nav >> text=Cuenta'); await lose(() => page.click('text=Cerrar sesión'), 'text=Continuar con Google');
    await login(page, 'Olga', '/cuenta'); await page.click('text=Borrar cuenta'); await lose(() => page.click('dialog >> .danger'), 'text=Continuar con Google');
    await page.context().close();
  });

  await step('con el servidor caído y red, se dice que no responde', async () => {
    const { page } = await group('Nora', 'Caído');
    await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '' })); await sync(page); await page.waitForSelector('text=El servidor no responde. Ves los últimos datos'); assert.equal(await page.locator('text=Sin conexión').count(), 0);
    await page.click('nav >> text=Cuenta'); await page.click('text=Actualizar'); await visibleToast(page, 'El servidor no responde. Inténtalo más tarde'); await a11y(page, 'servidor caído');
    await page.unrouteAll({ behavior: 'wait' }); await sync(page); await page.waitForSelector('text=El servidor no responde', { state: 'detached' });
    await page.context().close();
  });

  await step('a 320 px y letra doble, el aviso del borrador no parte palabras', async () => {
    const { page } = await group('Irma', 'Letra grande');
    await page.setViewportSize({ width: 320, height: 568 }); await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 32 } });
    await plus(page); await page.fill('text=Nombre >> input', 'Restaurante Constitución'); await page.click('[aria-label=Salir]'); await page.click('text=Dejar en borrador'); await page.waitForSelector('.notice.draft');
    assert.deepEqual([await split(page), await cut(page)], [[], []]); await a11y(page, 'borrador al doble');
    await page.context().close();
  });

  await step('en ordenador se llega a todas las familias sin desplazar la fila', async () => {
    const { page, gid } = await group('Vera', 'Muchas familias'), me = (await call(page, 'GET', `/groups/${gid}`)).body.people[0].id;
    const starters = ['Croquetas', 'Gildas', 'Hummus', 'Paella', 'Pulpo', 'Mejillones', 'Nachos', 'Ramen', 'Tiramisú'].map((name, i) => ({ id: `p${i}`, name, scores: { [me]: 7 }, skipped: [] }));
    for (const restaurant of ['Uno', 'Dos']) assert.equal((await call(page, 'PUT', `/groups/${gid}/visits/${restaurant}-vera`, { baseVersion: 0, visit: { id: `${restaurant}-vera`, restaurant, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1.7e12, diners: [me], mainShared: true, starters, mains: [{ id: 'm', name: 'Principal 1', scores: { [me]: 7 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note: '' } })).status, 201);
    await sync(page); await page.click('nav >> text=Ranking'); await page.click('text="Platos"'); await page.waitForSelector('.families >> text=Tiramisú');
    assert.ok(await page.$$eval('.families .chip', (all) => all.length > 8 && all.every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }))); await a11y(page, 'familias en ordenador');
    await page.context().close();
  });

  await step('la política de privacidad no se sale con el texto al doble y 320 px', async () => {
    const page = await device();
    await page.setViewportSize({ width: 320, height: 568 }); await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 32 } });
    await page.goto(`${BASE}/privacidad`); await page.waitForSelector('h1'); await a11y(page, 'privacidad al doble');
    await page.context().close();
  });
});
