import { expect, test } from 'vitest';
import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { bestByPlace, dishes, familiesIn, searchDishes } from '../src/dishes.ts';
import { fmt, tone } from '../src/lib.ts';

const plate = (name: string, scores: Record<string, number>, o: Partial<Plate> = {}): Plate => ({ id: name + Math.random(), name, scores, skipped: [], ...o });
const visit = (restaurant: string, o: Partial<Visit>) => ({ id: restaurant + Math.random(), restaurant, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: ['a', 'b'], mainShared: true, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '', score: 5, version: 1, ...o }) as unknown as Visit;
const data = (...visits: Visit[]) => ({ visits, people: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }] }) as unknown as GroupData;
const one = (name: string, category = 'Bar') => dishes(data(visit('X', { category, mains: [plate(name, { a: 7, b: 7 })] })))[0]?.families;

test('cada plato va a su familia, lo escriba cada uno como lo escriba', () => {
  const cases: [string, string[]][] = [['Cheeseburger', ['Hamburguesas']], ['Smash La Preferida', ['Hamburguesas']], ['Ternera 🍔', ['Hamburguesas']], ['Hamburguesa curry/pollo', ['Hamburguesas']], ['Tiramisu', ['Tiramisú']], ['Tarta queso', ['Tarta de queso']], ['Tarta de la abuela', ['Otras tartas']], ['Croquetón de jamón', ['Croquetas']],
    ['Espaguetis a la chabonara', ['Carbonara', 'Pasta']], ['Pizza carbonara', ['Pizzas']], ['Paella valenciana', ['Arroces']], ['Arroz con leche', []], ['Mortadella con pizza', []], ['Costillas', ['Costillas']], ['Paella de costilla', ['Arroces']], ['Croqueta de chuleta', ['Croquetas']], ['Zambiriñas', ['Vieiras y zamburiñas']], ['Bocata tortilla francesa', []]];
  for (const [name, families] of cases) expect([name, one(name)]).toEqual([name, families]);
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
    mains: [plate('Principal de Ana', { a: 9, b: 9 }), plate('Principal 2', { a: 9, b: 9 }), plate('Principal de cordero', { a: 6, b: 7 })],
  })));
  expect(list.map((d) => [d.name, d.score])).toEqual([['Nachos', 9], ['Principal de cordero', 6.5]]);
});

test('el mismo plato en el mismo sitio sale una vez, con la media, y enlaza la última visita', () => {
  const old = visit('X', { mainShared: false, mains: [plate('Hamburguesa pollo', { a: 8 }, { dinerId: 'a' }), plate('hamburguesa  Pollo'.replace('  ', ' '), { b: 5 }, { dinerId: 'b' })] });
  const last = visit('x', { visitedAt: 9, mains: [plate('Hamburguesa Pollo', { a: 2, b: 2 })] });
  const [d, ...rest] = dishes(data(old, last));
  expect(rest).toEqual([]);
  expect([d!.score, d!.name, d!.visit.id]).toEqual([5, 'Hamburguesa Pollo', last.id]);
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
