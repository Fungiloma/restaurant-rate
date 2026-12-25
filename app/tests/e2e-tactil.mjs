// La app con el dedo: los deslizadores y el «atrás» del móvil. Uso: npm run build && npm run e2e
import assert from 'node:assert/strict';
import { finger, fling } from './dedo.mjs';
import { BASE, device, login, next, run, step } from './harness.mjs';

const draft = (page) => page.evaluate(() => globalThis.stored().draft);
/** Todas las notas y ajustes escritos en el borrador. */
const written = async (page) => { const { visit: v } = await draft(page); return JSON.stringify([[...v.starters, ...v.mains, ...v.desserts].map((p) => p.scores), v.adjustments]); };
const title = (page) => page.textContent('h1');
const open = async (name) => {
  const page = await device('light', { hasTouch: true, isMobile: true, viewport: { width: 390, height: 640 } });
  await login(page, name); await page.waitForSelector('.tabs');
  await page.click('.switcher'); await page.fill('text=Crear un grupo privado >> input', `Mesa de ${name}`); await page.click('dialog >> text=Crear >> nth=-1');
  await page.waitForSelector('text=Aún no hay restaurantes');
  return page;
};
const start = async (page, restaurant, who) => {
  await page.click('[aria-label="Puntuar un restaurante"]');
  await page.fill('text=Nombre >> input', restaurant); await page.selectOption('text=Cocina >> select', 'Bar');
  await page.fill('text=Ciudad >> input', 'Lugo'); await page.click('[role=option] >> text="Lugo" >> nth=0');
  await next(page); await page.click(`.chip >> text=${who}`);
};
/** Dónde está la barra: el centro, cada extremo y la bola. */
const bar = (page, i = 0) => page.locator('.slider input').nth(i).evaluate((e) => {
  e.scrollIntoView({ block: 'center' });
  const r = e.getBoundingClientRect(), at = (n) => r.left + 14 + (r.width - 28) * n;
  return { y: r.top + r.height / 2, left: at(0), right: at(1), ball: at((e.valueAsNumber - +e.min) / (+e.max - +e.min)), at: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map(at) };
});
const value = (page, i = 0) => page.locator('.slider input').nth(i).evaluate((e) => e.valueAsNumber);

await run(async () => {
  const page = await open('Dora');

  await step('desplazar la página con el dedo sobre un deslizador no cambia ninguna nota', async () => {
    await start(page, 'Casa Dedo', 'Dora'); await next(page);
    await page.click('[aria-label="Más: Platos"]'); await page.click('[aria-label="Más: Platos"]');
    for (const name of ['Entrantes', 'Principales', 'Postres', 'Servicio y precio']) {
      assert.equal(await title(page), name);
      const before = await written(page), count = await page.locator('.slider input').count();
      let moved = 0;
      for (let i = 0; i < count; i++) for (const [from, drift, dy] of [['ball', 0, -220], ['at1', 18, 160], ['at9', -24, -160], ['right', 0, 200]]) {
        const b = await bar(page, i), x = from.startsWith('at') ? b.at[+from.slice(2)] : b[from], top = await page.evaluate(() => scrollY);
        await finger(page, [[x, b.y], [x + drift, b.y + dy]]);
        moved += Math.abs((await page.evaluate(() => scrollY)) - top);
        assert.equal(await written(page), before, `${name}, barra ${i}, ${from} ${dy}`);
      }
      if (name === 'Entrantes') {
        assert.ok(moved > 200, 'la página se desplaza');
        // Tocar para parar la página mientras se mueve tampoco es elegir una nota.
        const b = await bar(page, 1), rolling = page.evaluate(() => new Promise((ok) => { let n = 0; const go = () => { scrollBy(0, n % 2 ? 1 : -1); if (n++ < 40) requestAnimationFrame(go); else ok(); }; go(); }));
        await finger(page, [[b.at[2], b.y]]); await rolling; assert.equal(await written(page), before, 'en movimiento');
        await fling(page, b.at[2], b.y, -300); assert.equal(await written(page), before, 'inercia'); await page.waitForTimeout(300);
        const c = await bar(page, 1); await page.waitForTimeout(300);
        await finger(page, [[c.at[2], c.y], [c.at[2] + 6, c.y + 40], [c.at[8], c.y + 200]]); assert.equal(await written(page), before, 'se tuerce después');
        await finger(page, [[c.at[2], c.y], [c.at[2] + 14, c.y + 4], [c.at[2] + 20, c.y + 240]]); assert.equal(await written(page), before, 'empieza torcido');
        // El sistema corta el gesto, por ejemplo con una llamada.
        await finger(page, [[(await bar(page, 1)).at[2], c.y], [c.at[7], c.y]], { end: 'touchCancel' }); assert.equal(await written(page), before, 'cortado');
      }
      if (name !== 'Servicio y precio') await next(page);
    }
    // Sin tocar siguen sin tocar: el aviso final las cuenta todas.
    await next(page); await page.waitForSelector('text=5 notas sin tocar');
    // El segundo toque de un doble toque en «Revisar» cae en lo que había debajo: tampoco cuenta.
    const { x, y, width, height } = await page.locator('text=Revisar').boundingBox(), at = [x + width / 2, y + height / 2];
    await page.locator('.slider label').last().evaluate((e, y) => { e.style.cssText = `position:fixed;z-index:9;left:0;width:100%;top:${y - 22}px`; }, at[1]);
    const before = await written(page); await finger(page, [at]); await finger(page, [at]); assert.equal(await page.locator('dialog').count(), 0); assert.equal(await written(page), before, 'doble toque');
    await page.locator('.slider label').last().evaluate((e) => e.removeAttribute('style'));
  });

  await step('arrastrar, tocar la barra, los botones, el teclado y el ratón sí la cambian', async () => {
    for (let i = 0; i < 2; i++) {
      const span = i ? 3 : 1.5, near = async (n, what) => { const v = await value(page, i); assert.ok(Math.abs(v - (n - 0.5) * span) <= 0.05 * span, `${what}: ${v}`); };
      let b = await bar(page, i);
      await finger(page, [[b.ball, b.y], [b.at[8], b.y + 6]]); await near(0.8, 'desde la bola');
      await finger(page, [[b.at[2], b.y], [b.at[3], b.y - 8]]); await near(0.3, 'desde la barra');
      await finger(page, [[b.at[9], b.y]]); await near(0.9, 'un toque');
      await finger(page, [[b.at[1], b.y]], { hold: 900 }); await near(0.1, 'un toque largo');
      await finger(page, [[b.at[5], b.y], [b.right + 40, b.y]]); await near(1, 'fuera de la barra');
      await page.mouse.click(b.at[4], b.y); await near(0.4, 'clic');
      const held = await written(page); await page.mouse.move(b.at[4], b.y); await page.mouse.down(); await page.mouse.move(b.at[6], b.y + 30, { steps: 4 }); assert.equal(await written(page), held, 'sin soltar'); assert.match(await page.locator('.taster-head output').nth(i).textContent(), i ? /\+0,3/ : /\+0,15/); await page.mouse.up(); await near(0.6, 'ratón');
      const input = page.locator('.slider input').nth(i), v = await value(page, i);
      await input.press('ArrowRight'); assert.equal((await value(page, i)).toFixed(2), (v + 0.05).toFixed(2));
      await input.press('Home'); await near(0, 'Inicio'); await input.press('End'); await near(1, 'Fin');
      await page.locator('.slider .round').nth(i * 2).tap(); assert.equal((await value(page, i)).toFixed(2), (span / 2 - 0.05).toFixed(2));
    }
    assert.deepEqual(Object.values((await draft(page)).visit.adjustments), [{ service: 0.7, price: 1.45 }]);
  });

  await step('«No probó» se marca y se desmarca con dos toques seguidos, y con el teclado no pierde el foco', async () => {
    await page.press('.rate-foot >> text=Atrás', 'Enter'); assert.equal(await title(page), 'Postres');
    const skip = page.locator('.taster-head .chip').first(), pressed = () => skip.getAttribute('aria-pressed'), before = await written(page);
    await skip.evaluate((e) => { e.scrollIntoView({ block: 'center' }); globalThis.same = e; });
    const { x, y, width, height } = await skip.boundingBox(), at = [x + width / 2, y + height / 2];
    await finger(page, [at]); assert.equal(await pressed(), 'true'); assert.equal(await page.locator('.taster').first().locator('.slider').isVisible(), false);
    await page.waitForTimeout(190); await finger(page, [at]); assert.equal(await pressed(), 'false');
    await skip.focus();
    for (const now of ['true', 'false']) { await page.keyboard.press('Space'); assert.deepEqual([await pressed(), await skip.evaluate((e) => e === globalThis.same && e === document.activeElement)], [now, true]); }
    assert.equal(await written(page), before); await next(page);
  });

  await step('«Intro» en un campo cierra el teclado: ni avanza ni guarda; en el botón, sí', async () => {
    const focused = () => page.evaluate(() => document.activeElement.tagName);
    const enter = async (selector, where) => { await page.locator(selector).first().focus(); await page.keyboard.press('Enter'); assert.equal(await title(page), where, selector); };
    await enter('[inputmode=decimal]', 'Servicio y precio'); assert.notEqual(await focused(), 'INPUT');
    await enter('input[type=range]', 'Servicio y precio');
    await page.fill('textarea', 'Uno'); await page.press('textarea', 'End'); await page.keyboard.press('Enter'); await page.keyboard.type('Dos'); assert.equal(await page.inputValue('textarea'), 'Uno\nDos');
    assert.equal(await page.locator('dialog').count(), 0);
    // Un precio que no vale se sigue avisando al avanzar, también con el teclado.
    await page.fill('[inputmode=decimal]', '-3'); await next(page); assert.equal(await page.locator('dialog').count(), 0); await page.fill('[inputmode=decimal]', '');
    for (const where of ['Postres', 'Principales', 'Entrantes']) { await page.press('.rate-foot >> text=Atrás', 'Enter'); await enter('.plate-name', where); await enter('input[type=range]', where); }
    assert.notEqual(await page.evaluate(() => document.activeElement.className), 'plate-name');
    await page.press('.rate-foot >> text=Atrás', 'Enter');
    await page.fill('text=¿Falta alguien? >> input', ' '); await enter('text=¿Falta alguien? >> input', 'Mesa'); await page.fill('text=¿Falta alguien? >> input', '');
    await page.press('.rate-foot >> text=Atrás', 'Enter');
    for (const field of ['text=Nombre >> input', 'text=Ciudad >> input', '[type=date]']) await enter(field, 'Restaurante');
    await next(page); assert.equal(await title(page), 'Mesa');
  });

  await step('«atrás» en el móvil: un paso, la hoja abierta o salir con el borrador guardado', async () => {
    const back = async (n = -1) => { await page.evaluate((n) => history.go(n), n); await page.waitForTimeout(150); };
    await next(page); await next(page); await next(page); assert.equal(await title(page), 'Postres');
    await back(); assert.equal(await title(page), 'Principales');
    await page.reload(); await page.waitForSelector('.rate'); assert.equal(await title(page), 'Principales');
    await back(); assert.equal(await title(page), 'Entrantes');
    // Con la hoja abierta, solo la cierra.
    await page.click('[aria-label=Salir]'); await page.waitForSelector('text=¿Salir sin guardar?'); await back();
    assert.deepEqual([await page.locator('dialog').count(), await title(page)], [0, 'Entrantes']);
    await back(); await back(); assert.deepEqual([await title(page), new URL(page.url()).pathname], ['Restaurante', '/puntuar']);
    await back(); await page.waitForSelector('.notice.draft >> text=Casa Dedo'); assert.equal(new URL(page.url()).pathname, '/');
    await back(1); assert.equal(await title(page), 'Restaurante');
    await back(); await page.click('text=Continuar'); for (let i = 0; i < 3; i++) await next(page);
    // Pulsar muy seguido no se sale de la app ni pierde nada.
    for (let i = 0; i < 2; i++) await page.evaluate(() => { history.back(); }); await page.waitForTimeout(300);
    assert.equal((await draft(page)).visit.restaurant, 'Casa Dedo');
    if (!await page.locator('.rate').count()) await page.click('text=Continuar');
    // Al salir o guardar no quedan pasos por deshacer: un «atrás» lleva a la pantalla de antes.
    while (await title(page) !== 'Servicio y precio') await next(page);
    await next(page); await page.click('text=Guardar así'); await page.click('text=Ver el detalle'); await page.waitForSelector('.reveal', { state: 'detached' });
    await back(); await page.waitForSelector('.diary'); assert.equal(new URL(page.url()).pathname, '/');
    // En cualquier otra pantalla, igual.
    await page.click('nav >> text=Ranking'); await page.click('.switcher'); await page.waitForSelector('dialog'); await back();
    assert.deepEqual([await page.locator('dialog').count(), await title(page)], [0, 'Ranking']);
    await back(); assert.equal(await title(page), 'Restaurantes');
    await page.click('nav >> text=Ranking'); await back(); await page.click('.switcher'); await page.waitForSelector('dialog'); await back(1);
    assert.deepEqual([await page.locator('dialog').count(), await title(page)], [0, 'Ranking']);
  });

  const PEOPLE = ['Dora', 'Ana', 'Bea', 'Carlos', 'Leo', 'Maximiliano', 'Pía'], WIDTHS = [320, 360, 390, 430];
  /** Un móvil por ancho, todos a la vez, con el grupo de Dora y el formulario abierto en la mesa. */
  const phones = async (f) => {
    const { gid } = await page.evaluate(() => globalThis.stored());
    await page.evaluate(async ([gid, names]) => { for (const name of names) await fetch(`/api/groups/${gid}/people`, { method: 'POST', body: JSON.stringify({ id: crypto.randomUUID(), name }) }); }, [gid, PEOPLE.slice(1)]);
    await Promise.all(WIDTHS.map(async (width) => {
      const p = await device('light', { hasTouch: true, isMobile: true });
      await p.setViewportSize({ width, height: 700 }); await login(p, 'Dora'); await p.waitForSelector('.tabs');
      await p.evaluate((gid) => { const s = globalThis.stored(); localStorage.setItem('restaurant-rater', JSON.stringify({ me: s.me, data: s.data, gid })); }, gid);
      await p.reload(); await p.waitForSelector('.tabs');
      await p.click('[aria-label="Puntuar un restaurante"]'); await p.fill('text=Nombre >> input', `Casa ${width}`); await p.selectOption('text=Cocina >> select', 'Bar');
      await p.fill('text=Ciudad >> input', 'Lugo'); await p.click('[role=option] >> text="Lugo" >> nth=0'); await next(p);
      await f(p, width); await p.context().close();
    }));
  };
  /** Mira dónde está cada cosa y la toca sin volver a mirar, como quien va deprisa. */
  const spots = (p, selector) => p.locator(selector).evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
  const taps = async (p, points, every) => { for (const at of points) { const t = Date.now(); await finger(p, [at]); await p.waitForTimeout(Math.max(0, every - (Date.now() - t))); } };

  await step('elegir la mesa y marcar «No probó» deprisa a varias personas no toca a otras ni pone notas', async () => {
    await phones(async (p, width) => {
      const chips = await spots(p, '.chips .chip'); assert.equal(chips.length, PEOPLE.length);
      await taps(p, chips, 200); assert.equal((await draft(p)).visit.diners.length, PEOPLE.length, `${width}: mesa`);
      assert.deepEqual(await spots(p, '.chips .chip'), chips, `${width}: la mesa no se mueve`);
      await taps(p, chips.slice(3), 450); assert.equal((await draft(p)).visit.diners.length, 3, `${width}: quitar`); await taps(p, chips.slice(3), 200);
      await next(p); await p.waitForSelector('.taster');
      for (const every of [200, 450, 600, 800]) {
        await p.locator('.taster').first().evaluate((e) => scrollTo(0, scrollY + e.getBoundingClientRect().top - 60));
        const all = (await spots(p, '.taster-head .chip')).filter(([, y]) => y < 600); assert.ok(all.length >= 4);
        for (const n of [all.length, 0]) {
          await taps(p, all, every);
          const { starters: [plate] } = (await draft(p)).visit; assert.deepEqual([width, every, plate.skipped.length, plate.scores], [width, every, n, {}]);
        }
      }
      // Sin barra: tampoco para el teclado ni para el lector de pantalla.
      await finger(p, [(await spots(p, '.taster-head .chip'))[0]]);
      await p.locator('.taster-head .chip').first().focus(); await p.keyboard.press('Tab');
      assert.equal(await p.evaluate(() => document.activeElement.closest('.taster') === document.querySelectorAll('.taster')[1]), true, 'tabulador');
      assert.equal(await p.getByRole('slider', { name: 'Entrante 1, Ana' }).count(), 0); assert.equal(await p.getByRole('slider', { name: 'Entrante 1, Bea' }).count(), 1);
      assert.equal(await p.getByRole('button', { name: 'No probó: Entrante 1, Ana', pressed: true }).count(), 1);
    });
  });

  await step('quitar platos, entrantes o el reparto con la página a medio bajar no mueve lo que se está tocando', async () => {
    await phones(async (p, width) => {
      await finger(p, [(await spots(p, '.chips .chip'))[0]]); await next(p); await p.waitForSelector('.taster');
      const y = (selector) => p.locator(selector).first().evaluate((e) => e.getBoundingClientRect().y);
      /** Con la página bajada, pulsa y comprueba que el botón sigue en su sitio. */
      const still = async (selector, times = 1) => {
        await p.evaluate(() => scrollTo(0, 140)); await p.waitForTimeout(60); const [at] = await spots(p, selector), before = await y(selector);
        assert.ok(await p.evaluate(() => scrollY) > 100 && before > 0, `${width}: ${selector} bajada`);
        await taps(p, Array(times).fill(at), 200); assert.equal(await y(selector), before, `${width}: ${selector}`);
      };
      const more = async (n) => { for (let i = 0; i < n; i++) await p.press('[aria-label="Más: Platos"]', 'Enter'); };
      await more(3); await still('[aria-label="Menos: Platos"]', 3); assert.equal((await draft(p)).visit.starters.length, 1);
      await more(3); await still('.segmented [aria-pressed=false]'); assert.equal((await draft(p)).visit.starters.length, 0);
      await next(p); await p.click('text=Para compartir'); await more(3); await still('.segmented [aria-pressed=false]'); assert.equal((await draft(p)).visit.mainShared, false);
      // En el paso siguiente no queda hueco de más.
      await next(p); await p.click('text=Sin postre'); await next(p); await p.press('.rate-foot >> text=Atrás', 'Enter');
      assert.ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), `${width}: hueco`);
    });
  });
});
