import { expect, test } from 'vitest';
import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { bestByPlace, dishes, familiesIn, searchDishes } from '../src/dishes.ts';
import { bestAndWorst, fmt, fmtDelta, tone } from '../src/lib.ts';
import { PLATOS } from './platos.ts';

const plate = (name: string, scores: Record<string, number>, o: Partial<Plate> = {}): Plate => ({ id: name + Math.random(), name, scores, skipped: [], ...o });
const visit = (restaurant: string, o: Partial<Visit>) => ({ id: restaurant + Math.random(), restaurant, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: ['a', 'b'], mainShared: true, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '', score: 5, version: 1, ...o }) as unknown as Visit;
const data = (...visits: Visit[]) => ({ visits, people: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }] }) as unknown as GroupData;
/** Una carta: cada plato en un sitio, para buscar en ella. La nota baja con el orden. */
const menu = (...names: string[]) => dishes(data(...names.map((n, i) => visit(`R${i}`, { starters: [plate(n, { a: 10 - i / 50, b: 10 - i / 50 })] }))));
const find = (all: ReturnType<typeof menu>, q: string) => searchDishes(all, q).map((d) => d.name);
const one = (name: string, category = 'Bar') => dishes(data(visit('X', { category, mains: [plate(name, { a: 7, b: 7 })] })))[0]?.families;

test('cada plato va a su familia, lo escriba cada uno como lo escriba', () => {
  const cases: [string, string[]][] = [['Cheeseburger', ['Hamburguesas']], ['Smash La Preferida', ['Hamburguesas']], ['Ternera 🍔', ['Hamburguesas']], ['Hamburguesa curry/pollo', ['Hamburguesas']], ['Tiramisu', ['Tiramisú']], ['Tarta queso', ['Tarta de queso']], ['Tarta de la abuela', ['Otras tartas']], ['Croquetón de jamón', ['Croquetas']],
    ['Espaguetis a la chabonara', ['Carbonara', 'Pasta']], ['Pizza carbonara', ['Pizzas']], ['Paella valenciana', ['Arroces']], ['Arroz con leche', []], ['Mortadella con pizza', []], ['Costillas', ['Costillas']], ['Paella de costilla', ['Arroces']], ['Croqueta de chuleta', ['Croquetas']], ['Zambiriñas', ['Vieiras y zamburiñas']], ['Bocata tortilla francesa', []]];
  for (const [name, families] of cases) expect([name, one(name)]).toEqual([name, families]);
});

test('los nombres de cartas reales van a la familia que diría una persona', () => {
  const cases = PLATOS.flatMap(([families, names]) => names.split('|').map((name) => [name, families]));
  expect(new Set(cases.map(([n]) => n)).size).toBeGreaterThan(300);
  expect(cases.map(([name]) => [name, one(name!)!.join(', ')])).toEqual(cases);
  // En una pizzería también son pasta, y no pizzas.
  for (const name of ['Spaguettis', 'Espaguettis', 'Spaguetti', 'Papardelle']) expect([name, one(name, 'Pizzería')]).toEqual([name, ['Pasta']]);
});

test('una palabra abre la familia solo si la nombra; si es más concreta, busca lo escrito', () => {
  const all = menu(...PLATOS.flatMap(([, names]) => names.split('|')));
  for (const [q, is, not] of [
    ['carbonara', /carbonara/i, 'Lasaña de carne'], ['paella', /paella/i, 'Arroz negro'], ['solomillo', /solomillo/i, 'Chuletón'], ['calamares', /calamar/i, 'Chipirones'], ['jamón', /jamón/i, 'Jamoncitos de pollo'], ['alcachofas', /alcachofa/i, 'Setas ostra'],
    ['hamburguesa', /burger|smash|hamburguesa/i, 'La Torre'], ['ostras', /^ostra/i, 'Ternera con salsa de ostras'], ['empanada', /^(.* )?(mini |de )?empanad(a|illa)s?\b(?! con miel)/i, 'Merluza empanada'], ['tarta de queso', /(tarta|pastel).* quesos?|cheesecake|tarta queso/i, 'Tarta de zanahoria con crema de queso'],
  ] as const) {
    const hits = find(all, q);
    expect(hits.length, q).toBeGreaterThan(1);
    expect([q, hits.filter((n) => !is.test(n))]).toEqual([q, []]);
    expect(hits, q).not.toContain(not);
  }
  expect(find(all, 'burger')).toEqual(expect.arrayContaining(['Cheeseburger', 'Doble smash', 'Hamburguesa vegana']));
  expect(find(all, 'pasta')).toEqual(expect.arrayContaining(['Spaghetti', 'Lasaña de carne']));
  for (const no of ['Pasta de té', 'Pizza carbonara']) expect(find(all, 'pasta')).not.toContain(no);
  expect(find(all, 'arroz')).not.toContain('Croquetas de risotto');
  expect(find(all, 'tartas')).toEqual(expect.arrayContaining(['Tarta de queso', 'Carrot cake']));
  // El nombre completo encuentra siempre su plato.
  for (const n of ['Pasta de té', 'Arroz con leche', 'Merluza empanada', 'Ternera con salsa de ostras', 'Huevos con puntilla', 'Helado de tarta de queso', 'Mortadella con pizza']) expect(find(all, n)).toContain(n);
  expect(find(all, 'la').length).toBeGreaterThan(0);
  expect(find(all, '!!')).toEqual([]);
});

test('buscar no distingue singular y plural ni las palabras vacías', () => {
  const all = menu('Tortilla de patata', 'Tortilla española', 'Tortilla francesa', 'Alcachofa a la brasa', 'Tarta de queso', 'Hamburguesa pollo', 'Tarta chocolate', 'Repollo', 'Txuletón', 'Spaghetti');
  for (const [q, names] of [['tortilla de patatas', ['Tortilla de patata', 'Tortilla española']], ['alcachofas', ['Alcachofa a la brasa']], ['tartas', ['Tarta de queso', 'Tarta chocolate']], ['hamburguesa de pollo', ['Hamburguesa pollo']], ['tarta de chocolate', ['Tarta chocolate']], ['pollo', ['Hamburguesa pollo']], ['chuletones', ['Txuletón']], ['espaguetis', ['Spaghetti']], ['alcach', ['Alcachofa a la brasa']]] as const) expect([q, find(all, q)]).toEqual([q, names]);
});

test('en una hamburguesería, un principal con nombre propio es una hamburguesa', () => {
  expect(one('La Torre', 'Hamburguesería')).toEqual(['Hamburguesas']);
  expect(one('Alitas', 'Hamburguesería')).toEqual(['Alitas']);
  expect(one('Maialona', 'Pizzería')).toEqual(['Pizzas']);
  expect(one('La Torre')).toEqual([]);
  expect(dishes(data(visit('X', { category: 'Hamburguesería', starters: [plate('Pan', { a: 7, b: 7 })] })))[0]!.families).toEqual([]);
});

test('la nota es la de quienes lo probaron y no entra lo que no tiene nombre ni notas', () => {
  const list = dishes(data(visit('X', {
    starters: [plate('Nachos', { a: 9, b: 2 }, { skipped: ['b'] }), plate('Gildas', { a: 9, b: 9 }, { skipped: ['a', 'b'] }), plate('Entrante 1', { a: 9, b: 9 }), plate(' ', { a: 9, b: 9 })],
    mains: [plate('Principal de Ana', { a: 9, b: 9 }), plate('Principal 2', { a: 9, b: 9 }), plate('Principal de Rosa', { a: 9, b: 9 }), plate('Cordero', { a: 6, b: 7 })],
  })));
  expect(list.map((d) => [d.name, d.score])).toEqual([['Nachos', 9], ['Cordero', 6.5]]);
});

test('el mismo plato en el mismo sitio sale una vez, con la media, y enlaza la última visita', () => {
  const old = visit('X', { mainShared: false, mains: [plate('Hamburguesa pollo', { a: 8 }, { dinerId: 'a' }), plate('hamburguesa  Pollo'.replace('  ', ' '), { b: 5 }, { dinerId: 'b' })] });
  const last = visit('x', { visitedAt: 9, mains: [plate('Hamburguesa Pollo', { a: 2, b: 2 })] });
  const [d, ...rest] = dishes(data(old, last));
  expect(rest).toEqual([]);
  expect([d!.score, d!.name, d!.visit.id, d!.visits]).toEqual([5, 'Hamburguesa Pollo', last.id, 2]);
});

test('un puesto por restaurante, familias que se pueden comparar y búsqueda por familia', () => {
  const all = dishes(data(
    visit('X', { mains: [plate('Cheeseburger', { a: 9, b: 9 }), plate('Hamburguesa doble', { a: 4, b: 4 })], desserts: [plate('Flan', { a: 8, b: 8 })] }),
    visit('Y', { mains: [plate('Hamburguesa', { a: 6, b: 6 })], starters: [plate('Croqueta de jamón', { a: 7, b: 7 }), plate('Croqueta de setas', { a: 5, b: 5 })] }),
  ));
  expect(familiesIn(all)).toEqual(['Hamburguesas']);
  expect(bestByPlace(searchDishes(all, 'hamburguesa')).map((r) => [r.best.name, r.others.map((o) => o.name)])).toEqual([['Cheeseburger', ['Hamburguesa doble']], ['Hamburguesa', []]]);
  expect(searchDishes(all, 'burger')).toHaveLength(3);
  expect(searchDishes(all, 'croquetas JAMON').map((d) => d.name)).toEqual(['Croqueta de jamón']);
  expect(searchDishes(all, 'ramen')).toEqual([]);
});

test('los empates del tercer decimal se redondean hacia arriba', () => {
  expect([6.925, 7.175, 6.9249, 1.005, -0.125, 7.997, 10, -0.001].map(fmt)).toEqual(['6,93', '7,18', '6,92', '1,01', '-0,13', '8,00', '10,00', '0,00']);
  expect([tone(7.995), tone(7.994)]).toEqual(['top', 'good']);
});

test('un ajuste que se redondea a cero no lleva signo', () => {
  expect([0.0045, 0.005, -0.0045, -0.005, 0, 0.5].map(fmtDelta)).toEqual(['0,00', '+0,01', '0,00', '-0,01', '0,00', '+0,50']);
});

test('el mejor y el peor son todos los empatados, y el peor nunca iguala al mejor', () => {
  const of = (...scores: number[]) => { const { best, worst } = bestAndWorst(scores); return scores.map((s) => (best(s) ? 'mejor' : worst(s) ? 'peor' : '')); };
  expect(of(9, 9, 5, 5)).toEqual(['mejor', 'mejor', 'peor', 'peor']);
  expect(of(7, 7, 7)).toEqual(['mejor', 'mejor', 'mejor']);
  // Se compara lo que se ve.
  expect(of(8.004, 8.001, 6)).toEqual(['mejor', 'mejor', 'peor']);
  expect(of(8, 6)).toEqual(['mejor', '']);
  expect(of(8)).toEqual(['']);
});
