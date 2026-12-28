import { expect, test } from 'vitest';
import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { norm } from '../shared/visit.ts';
import { dishes, familiesIn, searchDishes, type Dish } from '../src/dishes.ts';
import { CARTAS } from './cartas.ts';
import { GRAFIAS } from './grafias.ts';
import { NUEVOS } from './nuevos.ts';
import { PLATOS } from './platos.ts';

type Item = string | { name: string; at?: string; family?: string; category?: string; visitedAt?: number };
let n = 0;
/** Una carta: cada plato, en su sitio. La nota baja con el orden. */
const menu = (...items: Item[]) => dishes({ visits: items.map((it, i) => {
  const { name, at = `R${i}`, family, category = 'Bar', visitedAt = 1 } = typeof it === 'string' ? { name: it } : it, plate = { id: 'x', name, scores: { a: 10 - i / items.length }, skipped: [], ...(family && { family }) } as Plate;
  return { id: `v${n++}`, restaurant: at, category, city: 'Lugo', country: 'España', visitedAt, diners: ['a'], mainShared: true, starters: [plate], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '' } as unknown as Visit;
}) } as GroupData);
const find = (all: Dish[], q: string) => searchDishes(all, q).hits.map((d) => d.name);
const NAMES = [...PLATOS, ...CARTAS, ...NUEVOS].flatMap(([, x]) => x.split('|'));
const dice = (seed: number) => (max: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * max); };

test('un plato sale si cada palabra está en su nombre o en el de su familia, en cualquier orden: todos en una lista y por nota', () => {
  const all = menu('Tacos de solomillo', 'Croquetas de jamón', 'Solomillo al whisky', { name: 'Cuatro quesos', family: 'Pizzas' }, 'Pizza cuatro quesos', 'Tabla de quesos', { name: 'Crispy chicken', family: 'Hamburguesas' }, 'Hamburguesa de pollo', 'Jamón ibérico', 'Cecina', 'Cheesecake', 'Arroz con leche', 'Fideuá', 'Panceta', 'Pan');
  for (const [q, names] of [
    ['solomillo', ['Tacos de solomillo', 'Solomillo al whisky']], ['whisky solomillo', ['Solomillo al whisky']], ['jamón', ['Croquetas de jamón', 'Jamón ibérico', 'Cecina']], ['pizza cuatro quesos', ['Cuatro quesos', 'Pizza cuatro quesos']],
    ['hamburguesa pollo', ['Hamburguesa de pollo']], ['burger', ['Crispy chicken', 'Hamburguesa de pollo']], ['tarta de queso', ['Cheesecake']], ['queso tarta', ['Cheesecake']], ['tarta', ['Cheesecake']], ['arroz', ['Arroz con leche', 'Fideuá']], ['QUÉSO', ['Cuatro quesos', 'Pizza cuatro quesos', 'Tabla de quesos', 'Cheesecake']],
    ['pan', ['Panceta', 'Pan']], ['croq', ['Croquetas de jamón']], ['croq jamón', []], ['croquetas ja', ['Croquetas de jamón']], ['ramen', []], ['!!', []], ['', []],
  ] as const) expect([q, find(all, q)]).toEqual([q, names]);
});

test('una familia no hace falta nombrarla entera: vale cualquier palabra suya que cuente, junto a las del plato', () => {
  const all = menu('Chuletón', 'Entrecot de vaca', { name: 'Pollo a la brasa', family: 'Ninguno' }, 'Bravas', 'Cheesecake', 'Ensaladilla', 'Tortilla de Betanzos', 'Cecina', 'Alitas de la casa');
  for (const [q, names] of [
    ['chuletón a la brasa', ['Chuletón', 'Entrecot de vaca']], ['entrecot a la brasa', ['Entrecot de vaca']], ['brasa', ['Chuletón', 'Entrecot de vaca', 'Pollo a la brasa']], ['carnes vaca', ['Entrecot de vaca']], ['patatas', ['Bravas', 'Tortilla de Betanzos']], ['patates braves', ['Bravas']], ['queso', ['Cheesecake']],
    ['ensaladilla rusa', ['Ensaladilla']], ['tortilla española', ['Tortilla de Betanzos']], ['charcutería', ['Cecina']], ['wings', ['Alitas de la casa']], ['entrecot de buey a la brasa', []], ['a la', ['Pollo a la brasa']],
  ] as const) expect([q, find(all, q)]).toEqual([q, names]);
});

test('lo que falte puede ser una palabra entera del restaurante, pero algo tiene que ser del plato', () => {
  const all = menu({ name: 'Croquetas de jamón', at: 'Casa Pepe' }, { name: 'Pollo frito', at: 'Asador Norte' }, { name: 'Cheeseburger', at: 'Casa Pepe' }, { name: 'Croquetas de setas', at: 'Museo del Jamón' }, { name: 'Pan de maíz', at: 'O Pulpo' });
  for (const [q, names] of [
    ['croquetas pepe', ['Croquetas de jamón']], ['croquetas de casa Pépe', ['Croquetas de jamón']], ['croquetas pep', []], ['hamburguesa casa pepe', ['Cheeseburger']], ['pepe', []], ['casa pepe', []], ['pollo asado', []], ['pollo asador', ['Pollo frito']],
    ['croquetas jamón', ['Croquetas de jamón', 'Croquetas de setas']], ['ración de pulpo', []], ['pan pulpo', ['Pan de maíz']],
  ] as const) expect([q, find(all, q)]).toEqual([q, names]);
});

test('las palabras que no dicen nada y las cantidades no cuentan, salvo que no se haya escrito otra cosa', () => {
  const pasta = ['Espaguetis a la carbonara', 'Spaghetti alla carbonara', 'Espaguetis carbonara'], all = menu(...pasta, 'Croquetas de jamón', 'Media ración de callos', 'Penne all’arrabbiata', 'Tres leches', 'Leche frita');
  for (const q of ['espaguetis carbonara', 'espaguetis a la carbonara', 'spaghetti alla carbonara', 'espaguetis de c', 'espaguetis al']) expect([q, find(all, q)]).toEqual([q, pasta]);
  for (const q of ['ración de croquetas', '2 raciones de croquetas', 'media de croquetas', '½ ración de croquetas', 'plato de croquetas', 'una tapa de croquetas', 'croquetas d']) expect([q, find(all, q)]).toEqual([q, ['Croquetas de jamón']]);
  for (const [q, names] of [['penne arrabbiata', ['Penne all’arrabbiata']], ['penne all arrabbiata', ['Penne all’arrabbiata']], ['media', ['Media ración de callos']], ['ración de', ['Media ración de callos']], ['tres leches', ['Tres leches']], ['3 leches', ['Tres leches']], ['leche', ['Tres leches', 'Leche frita']]] as const) expect([q, find(all, q)]).toEqual([q, names]);
});

test('«gong bao» y «chori pan» solo valen enteras', () => {
  const all = menu('Pollo kung pao', 'Bao de cerdo', 'Choripán', 'Pan con tomate', 'Cheeseburger', 'Aguachile', 'Tres leches', 'Gyozas sin chili con carne');
  for (const [q, names] of [['bao', ['Bao de cerdo']], ['gong bao', ['Pollo kung pao']], ['pollo gong bao', ['Pollo kung pao']], ['gongbao', ['Pollo kung pao']], ['pan', ['Pan con tomate']], ['chori pan', ['Choripán']], ['cheese burger', ['Cheeseburger']], ['agua', ['Aguachile']], ['3 leches', ['Tres leches']]] as const) expect([q, find(all, q)]).toEqual([q, names]);
});

test('una palabra con varias grafías se encuentra con cualquiera, también dentro de otra de varias palabras', () => {
  const all = menu('Ensalada César de pollo', 'Ensalada Caesar con pollo', 'Smash burger bowl', 'Nachos con chili con carne');
  for (const q of ['cesar', 'cesar pollo', 'cesar de pollo', 'caesar pollo', 'caesar con pollo', 'pollo caesar', 'ensalada caesar pollo']) expect([q, find(all, q)]).toEqual([q, ['Ensalada César de pollo', 'Ensalada Caesar con pollo']]);
  expect(find(menu('Tarte tatin de manzana', 'Crème brûlée de coco'), 'tarta manzana')).toEqual(['Tarte tatin de manzana']); expect(find(menu('Crème brûlée de coco'), 'crema coco')).toHaveLength(1);
  expect(find(all, 'burguer bowl')).toEqual(['Smash burger bowl']); expect(find(all, 'chilli nachos')).toEqual(['Nachos con chili con carne']);
});

test('una cantidad delante sobra si es una docena o un par y, si es un número, solo cuando con él no sale nada', () => {
  const all = menu('Croquetas de jamón', 'Croquetas de setas', 'Tres leches', 'Leche frita', 'Pizza cuatro quesos', 'Tabla de quesos', 'Cheesecake');
  for (const q of ['6 croquetas', 'dos croquetas', 'media docena de croquetas', 'docena de croquetas', '2 docenas de croquetas', 'un par de croquetas', 'seis raciones de croquetas', '6 uds de croquetas', '12 croq', '1kg de croquetas', '2x croquetas', 'ración completa de croquetas', '6 piezas de croquetas', 'tapita de croquetas']) expect([q, find(all, q)]).toEqual([q, ['Croquetas de jamón', 'Croquetas de setas']]);
  for (const [q, names] of [['4 croquetas de jamón', ['Croquetas de jamón']], ['tres leches', ['Tres leches']], ['3 leches', ['Tres leches']], ['4 quesos', ['Pizza cuatro quesos']], ['cuatro quesos', ['Pizza cuatro quesos']], ['6 ostras', []], ['6', []]] as const) expect([q, find(all, q)]).toEqual([q, names]);
  // Si se quita el número, se dice: «cuatro quesos» no son todos los quesos.
  for (const [q, as] of [['6 croquetas', 'croquetas'], ['dos de Jamón', 'Jamón'], ['cinco quesos', 'quesos'], ['4 quesos', undefined], ['un par de croquetas', undefined]] as const) expect([q, searchDishes(all, q).as]).toEqual([q, as]);
  expect(searchDishes(all, '6 croqetas')).toMatchObject({ as: 'croquetas', hits: [{ name: 'Croquetas de jamón' }, { name: 'Croquetas de setas' }] });
});

test('«con cebolla» no trae «sin cebolla», tampoco si se empieza por «con»', () => {
  const all = menu('Tortilla sin cebolla', 'Tortilla con cebolla', { name: 'Tortilla sin cebolla con chorizo', at: 'La Cebolla' }, 'Pizza sin salsa barbacoa y con cebolla');
  for (const q of ['con cebolla', 'con ceb', 'con cebollas']) expect([q, find(all, q)]).toEqual([q, ['Tortilla con cebolla', 'Pizza sin salsa barbacoa y con cebolla']]);
  for (const q of ['tortilla con cebolla', 'tortilla con ceb']) expect([q, find(all, q)]).toEqual([q, ['Tortilla con cebolla']]);
  expect(find(all, 'tortilla sin cebolla')).toEqual(['Tortilla sin cebolla', 'Tortilla sin cebolla con chorizo']);
  expect(find(all, 'tortilla con chorizo sin cebolla')).toEqual(['Tortilla sin cebolla con chorizo']);
});

test('las erratas solo se corrigen si no hay ningún resultado, y se dice qué se enseña', () => {
  const all = menu('Croquetas de jamón', 'Pizza margarita', 'Solomillo', 'Bacalao al pil pil', 'Tortilla');
  for (const [q, as, name] of [['croqetas', 'croquetas', 'Croquetas de jamón'], ['croqetas jamón', 'croquetas jamón', 'Croquetas de jamón'], ['piza', 'pizza', 'Pizza margarita'], ['solomilo', 'solomillo', 'Solomillo'], ['bacalo', 'bacalao', 'Bacalao al pil pil'], ['tortiya', 'tortilla', 'Tortilla'], ['cocretas', 'croquetas', 'Croquetas de jamón']] as const) expect([q, searchDishes(all, q).as, find(all, q)]).toEqual([q, as, [name]]);
  for (const q of ['croquetas', 'croketas', 'solomil', 'lazaña', 'zzz']) expect([q, searchDishes(all, q).as]).toEqual([q, undefined]);
  expect(find(menu('Pizarra de quesos', 'Pizza'), 'piza')).toEqual(['Pizarra de quesos']);
  // Lo mal escrito en un plato se encuentra bien escrito y como está.
  for (const q of ['espaguettis', 'espaguett', 'espaguetis']) expect(find(menu('Espaguettis'), q)).toEqual(['Espaguettis']);
  for (const [q, other] of [['vaca', 'Bacalao'], ['boniato', 'Bonito'], ['langosta', 'Langostinos'], ['quesada', 'Quesadillas'], ['macarons', 'Macarrones']] as const) expect([q, find(menu(other), q)]).toEqual([q, []]);
  for (const q of ['h', 'ham', 'hamb', 'hambur']) expect(find(menu('Pan tumaca', 'Hamburguesa', 'Taco ambulante'), q)).toEqual(['Hamburguesa']);
});

test('las grafías de un mismo plato se encuentran entre sí, letra a letra', () => {
  const wrong: string[] = [], more = ['Croquetas|Kroketas|Croketas', 'Hamburguesa|Hamburgesa|Hanburguesa', 'Gyozas|Guiozas|Gyosas', 'Wonton|Wan tun|Wantán', 'Lasaña|Lasagna|Lasagne|Lassaña', 'Ñoquis|Gnocchi|Gnochi', 'Pad thai|Padthai|Pad tai|Phad thai', 'Costillas BBQ|Costillas barbacoa', 'Patatas|Papas|Patates', 'Espaguetis|Spaghetti|Espaguettis'];
  expect(GRAFIAS.length).toBeGreaterThan(150);
  for (const g of [...GRAFIAS, ...more]) {
    const names = g.split('|'), all = menu(...names);
    for (const q of names) for (let i = 1; i <= q.length; i++) { const { hits, as } = searchDishes(all, q.slice(0, i)); if (as || hits.length < names.length) wrong.push(`${q.slice(0, i)}: ${hits.map((d) => d.name)}`); }
  }
  expect(wrong).toEqual([]);
});

test('cualquier principio de un nombre encuentra su plato, y el de cada botón trae toda su familia', () => {
  const names = [...NAMES.filter((_, i) => i % 8 === 0), 'Ensalada «La Buena» (para 2)', '1/2 ración de callos', 'Ternera 🍔🍟', 'Huevo a 65°', 'Coca-Cola®', 'Pan   con  tomate', 'De la huerta'], all = menu(...names), lost: string[] = [];
  for (const name of names) for (let i = 1; i <= name.length; i++) if (norm(name.slice(0, i)).match(/[\p{L}\p{N}\p{So}]/u) && !find(all, name.slice(0, i)).includes(name)) lost.push(`${name}: ${name.slice(0, i)}`);
  expect(lost).toEqual([]);
  const card = menu(...NAMES), labels = new Set(card.flatMap((d) => d.families));
  expect(labels.size).toBeGreaterThan(35);
  for (const label of labels) for (const q of [label, ...label.split(' y ')]) { const hits = new Set(searchDishes(card, q).hits); expect([q, card.filter((d) => d.families.includes(label) && !hits.has(d) && q !== label).map((d) => d.name)]).toEqual([q, []]); }
  for (const label of labels) if (!label.includes(' y ')) expect(find(card, label)).toEqual(expect.arrayContaining(card.filter((d) => d.families.includes(label)).map((d) => d.name)));
}, 30_000);

test('al azar: lo mismo que una búsqueda ingenua', () => {
  // Cada palabra, con sus formas. La ingenua compara formas de esta lista; no sabe nada de `src/dishes.ts`.
  const WORDS = ['croqueta croquetas', 'jamon jamones', 'pollo pollos', 'pan panes', 'panceta pancetas', 'queso quesos', 'arroz arroces', 'leche leches', 'nuez nueces', 'chipiron chipirones txipiron txipirones', 'seta setas', 'casa', 'cebolla cebollas', 'cebollino', 'limon limones', 'brasa brasas', 'norte', 'pizza pizzas', 'curry curri', 'ramen'].map((x) => x.split(' '));
  const LABELS: Record<string, string[]> = { Pizzas: ['pizza'], Croquetas: ['croqueta'], Curry: ['curry'], Ramen: ['ramen'], 'Tarta de queso': ['tarta', 'queso', 'cheesecake'], 'Chuletón y carnes a la brasa': ['chuleton', 'carnes', 'brasa'] }, VOID = 'a agli ai al all alla alle allo amb and ao au aux con d da de degli dei del dell della delle dello di e el en i l la las los o por su un una unas unos with y'.split(' ');
  const r = dice(7), pick = <T,>(xs: readonly T[]) => xs[r(xs.length)]!, word = () => pick(WORDS), of = (w: string) => WORDS.find((f) => f.includes(w)) ?? [w];
  let found = 0;
  for (let k = 0; k < 4000; k++) {
    const all = menu(...Array.from({ length: 8 }, (_, i) => ({ name: Array.from({ length: 1 + r(4) }, () => `${pick(['', '', 'de ', 'con ', 'sin ', 'a la '])}${pick(word())}`).join(' '), at: `${pick(['Bar', 'Casa', 'La'])} ${pick(word())} ${i}`, family: pick(['Ninguno', ...Object.keys(LABELS)]) })));
    const typed = Array.from({ length: 1 + r(3) }, () => `${pick(['', '', '', 'de ', 'con ', 'a la '])}${pick(word())}`).join(' '), q = r(2) ? typed : typed.slice(0, 1 + r(typed.length)).trim(), ws = q.split(' ');
    let having = false;
    const asked = ws.map((w, i) => { having = w === 'con' || (having && w !== 'sin'); const last = i === ws.length - 1; return { w, last, having, says: !VOID.some((e) => e === w || (last && e.startsWith(w))) }; });
    const count = asked.some((a) => a.says) ? asked.filter((a) => a.says) : asked.map((a) => ({ ...a, having: false }));
    const same = (w: string, last: boolean, x: string) => of(x).some((f) => f === w || (last && f.startsWith(w)));
    const naive = all.filter((d) => {
      const name = d.name.split(' '), place = d.visit.restaurant.toLowerCase().split(' ');
      const own = count.map(({ w, last, having }) => name.some((x, i) => same(w, last, x) && !(having && name[i - 1] === 'sin')) || d.families.some((l) => LABELS[l]!.some((x) => same(w, last, x))));
      return own.includes(true) && count.every(({ w, having }, i) => own[i] || (place.some((x) => same(w, false, x)) && !(having && name.some((x) => same(w, false, x)))));
    });
    found += naive.length;
    expect([q, all.map((d) => `${d.name} [${d.families}] ${d.visit.restaurant}`), find(all, q)]).toEqual([q, all.map((d) => `${d.name} [${d.families}] ${d.visit.restaurant}`), naive.map((d) => d.name)]);
  }
  expect(found).toBeGreaterThan(2000);
});

test('al azar: escribir una letra más nunca añade platos, salvo al corregir una errata, quitar una cantidad o acabar el nombre del restaurante', () => {
  const r = dice(23), added: string[] = [], pick = <T,>(xs: readonly T[]) => xs[r(xs.length)]!, VOID = /^(a|ai|al|all[aeo]?|amb|and|con|de|del|di|e|el|en|i|la|las|los|o|un|una|y)$/;
  for (let k = 0; k < 250; k++) {
    const all = menu(...Array.from({ length: 60 }, (_, i) => ({ name: pick(NAMES), at: `Casa ${pick(NAMES).split(' ').at(-1)} ${i}` }))), words = Array.from({ length: 3 }, () => pick(pick(NAMES).split(' '))), typed = r(2) ? pick(NAMES) : words.join(' ');
    let before: ReturnType<typeof searchDishes> | undefined, last = '';
    for (let i = 1; i <= typed.length; i++) {
      const q = typed.slice(0, i), now = searchDishes(all, q), said = norm(last).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      // Mientras solo hay palabras que no dicen nada, cuentan; en cuanto hay otra, dejan de contar.
      const says = said.some((w, j) => !VOID.test(w) && (j < said.length - 1 || !'agli allo and con de el i la los o por su una with y'.split(' ').some((e) => e.startsWith(w)))) && !/^(medi[oa]|raci|tapa|plato|trozo|docena|par|\d+\b|un|dos|tres|cuatro|cinco|seis)/.test(norm(last));
      if (before && says && !before.as && !now.as) for (const d of now.hits) if (!before.hits.includes(d) && !said.some((w) => find([{ ...d, name: d.visit.restaurant, families: [] }], w).length)) added.push(`${q}: ${d.name} [${d.families}] ${d.visit.restaurant}`);
      before = now; last = q;
    }
  }
  expect(added).toEqual([]);
});

test('con 2.000 platos de 120 letras, la primera letra y las demás salen al momento', () => {
  const r = dice(3), all = menu(...Array.from({ length: 2000 }, () => { let s = ''; while (s.length < 120) s += `${NAMES[r(NAMES.length)]} `; return s.slice(0, 120); }));
  const time = (q: string) => { const t = performance.now(); searchDishes(all, q); return performance.now() - t; };
  // Holgado: en CI hay varias pruebas a la vez.
  expect(time('c')).toBeLessThan(1500);
  for (const q of ['cr', 'croquetas de jam', 'pollo con patatas y queso', 'zzz']) expect(time(q)).toBeLessThan(200);
}, 30_000);

test('el tipo elegido a mano manda en el ranking, los botones y la búsqueda, y uno que ya no existe es como si no se hubiera elegido', () => {
  const all = menu({ name: 'La Bomba', family: 'Croquetas' }, 'Croquetas de jamón', { name: 'Croquetas de la abuela', family: 'Ninguno' }, { name: 'Espaguetis a la carbonara', family: 'Pasta' }, { name: 'Pizza margarita', family: 'Tipo antiguo' }, { name: 'Croquetón', family: 'Pizzas' });
  expect(all.map((d) => d.families)).toEqual([['Croquetas'], ['Croquetas'], [], ['Pasta'], ['Pizzas'], ['Pizzas']]);
  expect(familiesIn(all)).toEqual(['Croquetas', 'Pizzas']);
  expect([find(all, 'croquetas'), find(all, 'pizza'), find(all, 'carbonara'), find(all, 'croquetas bomba')]).toEqual([['La Bomba', 'Croquetas de jamón', 'Croquetas de la abuela'], ['Pizza margarita', 'Croquetón'], ['Espaguetis a la carbonara'], ['La Bomba']]);
  // El mismo plato en varias visitas: vale la última que lo diga, vengan en el orden que vengan.
  const visits = [{ name: 'Sorpresa', at: 'X', family: 'Pizzas', visitedAt: 1 }, { name: 'sorpresa', at: 'X', family: 'Tacos', visitedAt: 2 }, { name: 'Sorpresa', at: 'X', visitedAt: 3 }];
  for (const list of [visits, [...visits].reverse()]) expect(menu(...list).map((d) => [d.families, d.visits])).toEqual([[['Tacos'], 3]]);
  // La nota y el orden no dependen del tipo.
  expect(menu({ name: 'Uno', family: 'Tacos' }, 'Dos').map((d) => [d.name, d.score])).toEqual(menu('Uno', 'Dos').map((d) => [d.name, d.score]));
});
