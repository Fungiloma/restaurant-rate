import { expect, test } from 'vitest';
import { readPrice, writePrice } from '../shared/visit.ts';
import type { Plate, VisitInput } from '../shared/types.ts';
import { finished, individual, resize, switchMains, toggleCourse, type Work, mend } from '../src/draft.ts';

const name = (id: string) => ({ a: 'Ana', b: 'Bea', c: 'Carlos' })[id]!;
const plate = (id: string, name: string, scores: Record<string, number> = {}, dinerId?: string): Plate => ({ id, name, scores, skipped: [], ...(dinerId ? { dinerId } : {}) });
const work = (v: Partial<VisitInput> = {}): Work => ({
  visit: { id: 'v', restaurant: 'R', category: 'Bar', city: 'C', country: 'P', visitedAt: 1, diners: ['a', 'b'], mainShared: false, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '', ...v },
});
const say = (w: Work) => w.visit.mains.map((m) => [m.name, m.scores]);

test('quitar los entrantes y volver a ponerlos recupera platos y notas', () => {
  const starters = [plate('1', 'Croquetas', { a: 9 }), plate('2', 'Bravas', { b: 7 })];
  const off = toggleCourse(work({ starters }), 'starters', false, 'Entrante');
  expect(off.visit.starters).toEqual([]);
  expect(toggleCourse(off, 'starters', true, 'Entrante').visit.starters).toEqual(starters);
});

test('bajar y subir el número de platos no pierde los que se quitan', () => {
  const desserts = [plate('1', 'Flan', { a: 6 }), plate('2', 'Tarta', { a: 8 }), plate('3', 'Café', { b: 5 })];
  const one = resize(work({ desserts }), 'desserts', 1, 'Postre');
  expect(one.visit.desserts).toHaveLength(1);
  const four = resize(one, 'desserts', 4, 'Postre').visit.desserts;
  expect(four.slice(0, 3)).toEqual(desserts);
  expect(four[3]!.name).toBe('Postre 4');
});

test('pasar a compartir conserva nombres y notas, y une el mismo plato', () => {
  const w = work({ diners: ['a', 'b', 'c'], mains: [plate('1', 'Paella', { a: 9 }, 'a'), plate('2', 'paella ', { b: 7 }, 'b'), plate('3', 'Chuletón', { c: 8 }, 'c')] });
  const shared = switchMains(w, true, name);
  expect(say(shared)).toEqual([['Paella', { a: 9, b: 7 }], ['Chuletón', { c: 8 }]]);
  expect(shared.visit.mains.every((m) => !m.dinerId)).toBe(true);
  // Y al volver, cada uno tiene lo suyo tal y como estaba.
  expect(switchMains(shared, false, name).visit.mains).toEqual(w.visit.mains);
});

test('lo escrito en cada modo se respeta, y lo no tocado se actualiza', () => {
  let w = switchMains(work({ mains: [plate('1', 'Paella', { a: 9 }, 'a'), plate('2', 'Principal de Bea', {}, 'b')] }), true, name);
  w = switchMains(w, false, name);
  w.visit.mains[0] = { ...w.visit.mains[0]!, name: 'Fideuá' };
  w = switchMains(w, true, name);
  expect(w.visit.mains[0]!.name).toBe('Fideuá');
  w.visit.mains[0] = { ...w.visit.mains[0]!, name: 'Arroz', scores: { a: 4, b: 6 } };
  w = switchMains(switchMains(w, false, name), true, name);
  expect(say(w)[0]).toEqual(['Arroz', { a: 4, b: 6 }]);
});

test('de compartir a individual reparte lo escrito y al volver sigue todo', () => {
  const mains = [plate('1', 'Pizza', { a: 8, b: 6 }), plate('2', 'Pasta', { a: 5, b: 7 })];
  const own = switchMains(work({ mainShared: true, mains }), false, name);
  expect(say(own)).toEqual([['Pizza', { a: 8 }], ['Pasta', { b: 7 }]]);
  expect(switchMains(own, true, name).visit.mains).toEqual(mains);
});

test('sin nada escrito, compartir empieza con dos platos', () => {
  const v = work().visit;
  expect(say(switchMains({ visit: { ...v, mains: individual(v, name) } }, true, name))).toEqual([['Principal 1', {}], ['Principal 2', {}]]);
});

test('quitar a alguien de la mesa conserva lo suyo hasta guardar, y no se guarda', () => {
  const mains = [plate('1', 'Paella', { a: 9 }, 'a'), plate('2', 'Merluza', { b: 7 }, 'b')];
  const without = { ...work({ mains, starters: [plate('3', 'Pan', { a: 5, b: 6 })] }).visit, diners: ['a'] };
  const kept = individual(without, name);
  const saved = finished({ ...without, mains: kept }, name);
  expect(saved.mains.map((m) => m.name)).toEqual(['Paella']);
  expect(saved.starters[0]!.scores).toEqual({ a: 5 });
  expect(individual({ ...without, mains: kept, diners: ['a', 'b'] }, name)).toEqual(mains);
});

test('un nombre que empieza por «Principal de» sin ser el automático se conserva', () => {
  const w = work({ mains: [plate('1', 'Principal de ternera', {}, 'a'), plate('2', 'Principal de Bea', {}, 'b')] });
  const shared = switchMains(w, true, name);
  expect(say(shared)).toEqual([['Principal de ternera', {}], ['Principal 2', {}]]);
  expect(say(switchMains({ visit: shared.visit }, false, name))).toEqual([['Principal de ternera', {}], ['Principal de Bea', {}]]);
});

test('el precio se lee con coma o con punto, y lo que no es un precio no pasa por uno', () => {
  for (const [text, n] of [['12,5', 12.5], ['12.5', 12.5], ['12,50', 12.5], [' 12,5 € ', 12.5], ['€12', 12], ['12,', 12], [',5', 0.5], ['0', 0], ['10000', 10000], ['', null], ['  ', null]] as const) expect([text, readPrice(text)]).toEqual([text, n]);
  for (const bad of ['12,555', '1.250,50', '1.250', '12 50', '-3', '1e3', 'doce', ',', '€', '10000,01', '12,5,0', '+4', '12€5']) expect([bad, readPrice(bad)]).toEqual([bad, undefined]);
  // Lo guardado se enseña con coma, y al leerlo vuelve a ser lo mismo.
  for (const n of [12.5, 0.1, 23.46, 20, 0, 10000, null]) expect(readPrice(writePrice(n))).toBe(n);
  expect([writePrice(12.5), writePrice(null), writePrice(undefined)]).toEqual(['12,5', '', '']);
  // Un borrador antiguo podía llevar un número que el formulario no dejaba guardar: se ve y tampoco deja.
  expect([-5, 99999].map((n) => readPrice(writePrice(n)))).toEqual([undefined, undefined]);
});

test('el tipo elegido a mano sigue con el plato al pasar a compartir y al volver, y con otra versión de la app', () => {
  const mains = [{ ...plate('1', 'Paella', { a: 9 }, 'a'), family: 'Tacos' }, { ...plate('2', 'Principal de Bea', {}, 'b'), family: 'Ninguno' }], w = switchMains(work({ mains }), true, name);
  expect(w.visit.mains.map((m) => [m.name, m.family])).toEqual([['Paella', 'Tacos'], ['Principal 2', 'Ninguno']]);
  expect(switchMains(w, false, name).visit.mains).toEqual(mains);
  // El mismo plato pedido por dos se une: vale el tipo de quien lo haya elegido.
  expect(switchMains(work({ mains: [plate('1', 'Paella', { a: 9 }, 'a'), { ...plate('2', 'paella', { b: 7 }, 'b'), family: 'Tacos' }] }), true, name).visit.mains[0]).toMatchObject({ name: 'Paella', family: 'Tacos' });
  const shared = { ...work({ mains: [{ ...plate('1', 'Pizza', { a: 8, b: 6 }), family: 'Pasta' }, plate('2', 'Pan', { a: 5 })] }).visit, mainShared: true };
  expect(switchMains({ visit: shared }, false, name).visit.mains.map((m) => m.family)).toEqual(['Pasta', undefined]);
  // Al leerla del móvil no se toca, y lo que no podría subirse se quita.
  expect(mend(shared, name)).toBe(shared);
  for (const family of [3, null, '', ' ', 'x'.repeat(41)]) expect('family' in mend({ ...shared, mains: [{ ...shared.mains[0], family }] }, name)!.mains[0]!).toBe(false);
});
