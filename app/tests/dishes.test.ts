import { expect, test } from 'vitest';
import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { automatic, bestByPlace, currentFamily, dishes, familiesIn, searchDishes } from '../src/dishes.ts';
import { type Course, familiesOf, RICE } from '../src/families.ts';
import { proper } from '../src/typos.ts';
import { CATEGORIES } from '../shared/visit.ts';
import { bestAndWorst, byScore, fmt, fmtDelta, groupBy, norm, places, tone } from '../src/lib.ts';
import { ALIMENTOS, CRUCES } from './alimentos.ts';
import { CARTAS } from './cartas.ts';
import { INOCUAS, NUCLEOS } from './inocuas.ts';
import { NUEVOS } from './nuevos.ts';
import { PLATOS } from './platos.ts';
import { TANDAS } from './tandas.ts';

const plate = (name: string, scores: Record<string, number>, o: Partial<Plate> = {}): Plate => ({ id: name + Math.random(), name, scores, skipped: [], ...o });
const visit = (restaurant: string, o: Partial<Visit>) => ({ id: restaurant + Math.random(), restaurant, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: ['a', 'b'], mainShared: true, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '', score: 5, version: 1, ...o }) as unknown as Visit;
const data = (...visits: Visit[]) => ({ visits, people: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }] }) as unknown as GroupData;
/** Una carta: cada plato en un sitio, para buscar en ella. La nota baja con el orden. */
const menu = (...names: string[]) => dishes(data(...names.map((n, i) => visit(`R${i}`, { starters: [plate(n, { a: 10 - i / 50, b: 10 - i / 50 })] }))));
const find = (all: ReturnType<typeof menu>, q: string) => searchDishes(all, q).hits.map((d) => d.name);
const one = (name: string, category = 'Bar') => dishes(data(visit('X', { category, mains: [plate(name, { a: 7, b: 7 })] })))[0]?.families;

test('cada plato va a su familia, lo escriba cada uno como lo escriba', () => {
  const cases: [string, string[]][] = [['Cheeseburger', ['Hamburguesas']], ['Smash La Preferida', ['Hamburguesas']], ['Ternera 🍔', ['Hamburguesas']], ['Hamburguesa curry/pollo', ['Hamburguesas']], ['Tiramisu', ['Tiramisú']], ['Tarta queso', ['Tarta de queso']], ['Tarta de la abuela', ['Otras tartas']], ['Croquetón de jamón', ['Croquetas']],
    ['Espaguetis a la chabonara', ['Carbonara', 'Pasta']], ['Pizza carbonara', ['Pizzas']], ['Paella valenciana', ['Arroces y fideuás']], ['Arroz con leche', []], ['Mortadella con pizza', []], ['Costillas', ['Costillas']], ['Paella de costilla', ['Arroces y fideuás']], ['Croqueta de chuleta', ['Croquetas']], ['Zambiriñas', ['Vieiras y zamburiñas']], ['Bocata tortilla francesa', []]];
  for (const [name, families] of cases) expect([name, one(name)]).toEqual([name, families]);
});

test('dos platos con la misma nota salen siempre en el mismo orden, lleguen como lleguen las visitas, y los sitios, las ciudades y los países también', () => {
  const at = (id: string, restaurant: string, visitedAt: number, names: string[], o: Partial<Visit> = {}) => visit(restaurant, { id, visitedAt, starters: names.map((n) => plate(n, { a: 8, b: 8 })), score: 8, ...o });
  const all = [at('3', 'C', 5, ['Uno', 'Paella']), at('1', 'A', 5, ['Dos', 'Croquetas']), at('2', 'B', 5, ['Tres', 'Paella', 'Croquetas'], { city: 'Vigo' }), at('4', 'A', 9, ['Cuatro', 'Dos']), at('5', 'D', 1, ['Cinco'], { city: 'Oporto', country: 'Portugal' })];
  const seen = (vs: Visit[]) => [dishes(data(...vs)).map((d) => `${d.name} ${d.visit.id}`), familiesIn(dishes(data(...vs))), places(vs).sort(byScore).map((p) => p.latest.id), ...(['city', 'country'] as const).map((k) => groupBy(places(vs).sort(byScore), (p) => p.latest[k]).map((g) => `${g.label}, mejor ${g.items[0]!.latest.restaurant}`))];
  // Los platos, como los sitios: primero lo último y, con la misma fecha, por identificador.
  expect(seen(all)).toEqual([['Cuatro 4', 'Dos 4', 'Croquetas 1', 'Tres 2', 'Paella 2', 'Croquetas 2', 'Uno 3', 'Paella 3', 'Cinco 5'], ['Arroces y fideuás', 'Croquetas'], ['4', '2', '3', '5'], ['Lugo, mejor A', 'Vigo, mejor B', 'Oporto, mejor D'], ['España, mejor A', 'Portugal, mejor D']]);
  for (let i = 1; i < all.length; i++) for (const vs of [[...all.slice(i), ...all.slice(0, i)], [...all.slice(i), ...all.slice(0, i)].reverse()]) expect(seen(vs)).toEqual(seen(all));
});

test('los nombres de cartas reales van a la familia que diría una persona', () => {
  const cases = [...PLATOS, ...CARTAS, ...NUEVOS].flatMap(([families, names]) => names.split('|').map((name) => [name, families]));
  expect(new Set(cases.map(([n]) => n)).size).toBeGreaterThan(2200);
  expect(cases.map(([name]) => [name, one(name!)!.join(', ')])).toEqual(cases);
  // En una pizzería también son pasta, y no pizzas.
  for (const name of ['Spaguettis', 'Espaguettis', 'Spaguetti', 'Papardelle']) expect([name, one(name, 'Pizzería')]).toEqual([name, ['Pasta']]);
});

test('los cortes de carne y el sushi con el pescado delante tienen tipo', () => {
  for (const n of 'Lomo de vaca a la brasa|Lomo de vaca|Lomo de buey|Vaca vieja a la brasa|Buey a la brasa|Vaca a la brasa con patatas|Ternera a la brasa|Bistec|Bistec con patatas|Steak|Steak frites|Villagodio|Vacío'.split('|')) expect([n, one(n)]).toEqual([n, ['Chuletón y carnes a la brasa']]);
  for (const n of 'Salmón nigiri|Rollo california|Rollos california'.split('|')) expect([n, one(n)]).toEqual([n, ['Sushi']]);
  for (const n of 'Steak tartar|Steak sandwich|Ternera guisada|Lomo de cerdo|Lomo de merluza|Envasado al vacío|Rollo de canela|Rollitos de primavera'.split('|')) expect([n, one(n)]).toEqual([n, []]);
});

test('en ninguna de las listas de prueba cae un plato en una familia ajena', () => {
  const cases = TANDAS.flatMap(([families, names]) => names.split('|').map((n) => ({ n, families, is: one(n)!.join(', ') })));
  expect(cases.length).toBeGreaterThan(8500);
  expect(cases.filter((c) => c.is && c.is !== c.families)).toEqual([]);
  // Que falte alguno es aceptable; que falten muchos, no.
  expect(cases.filter((c) => c.families && !c.is).length).toBeLessThan(5);
});

test('la pasta se reconoce por cualquiera de sus formas', () => {
  const of = (names: string, category?: string) => [...new Set(names.split('|').map((n) => `${one(n, category)}`))];
  const shapes = 'Spaghettoni|Mezze maniche|Mezzi rigatoni|Pennette|Bavettine|Bigoli|Scialatielli|Conchiglioni|Capellini|Fagottini|Sacchetti|Sacottini|Saquitos|Fiocchi|Fetuchini|Tagliattelle|Tortiglioni|Crespelle|Nidos|Medallones de pasta';
  for (const names of [shapes, shapes.replace(/(?=\||$)/g, ' con trufa')]) for (const kind of ['Bar', 'Italiana', 'Pizzería']) expect([kind, of(names, kind)]).toEqual([kind, ['Pasta']]);
  expect(of('Fagottini de pera y queso|Sacchetti de pera|Fiocchi de pera|Saquitos de pasta rellenos de pera|Saquitos de queso|Nidos de tagliatelle|Crespelle de espinacas y ricotta|Conchiglioni rellenos de carne|Bavette al pesto|Tallarines a la boloñesa')).toEqual(['Pasta']);
  // Las mismas palabras, cuando dicen otra cosa.
  expect(of('Bavette de ternera|Bavette de angus|Bavette a la brasa|Saquitos de hojaldre|Saquitos crujientes de langostinos|Nidos de patata|Nido de golondrina|Medallones de merluza|Crespelle de chocolate|Tallarines chinos|Lasaña de berenjena sin pasta')).toEqual(['']);
  expect(of('Lasaña de berenjena sin pasta|Lasaña sin pasta de calabacín', 'Pizzería')).toEqual(['']);
  for (const kind of ['China', 'Japonesa', 'Tailandesa', 'Sushi']) {
    expect([kind, of('Tallarines|Tallarines fritos con pollo|Wok de tallarines|Tallarines de arroz|Fideos|Fideos fritos|Noodles|Noodles con gambas', kind)]).toEqual([kind, ['']]);
    expect([kind, of('Pad thai|Tallarines pad thai', kind), of('Tallarines al curry|Fideos al curry|Noodles al curry', kind)]).toEqual([kind, ['Pad thai'], ['Curry']]);
  }
});

test('un nombre que en cada cocina es una cosa va a su familia, y en la duda a ninguna', () => {
  const cases: [kinds: string, families: string, names: string][] = [
    // Tallarines, fideos y vermicelli: solo son pasta en una italiana o si lo dice la salsa.
    ['Peruana|Otro|Bar|Vegetariana', '', 'Tallarines|Tallarines saltados|Tallarines fritos con ternera|Tallarines verdes|Tallarines con gambas|Fideos con almejas|Vermicelli|Vermicelli de arroz|Tallarines con salsa japonesa'],
    ['Italiana|Pizzería', '', 'Tallarines fritos con ternera|Tallarines con soja|Fideos chinos|Sopa de fideos'],
    ['Italiana|Pizzería', 'Pasta', 'Tallarines|Tallarines con gambas|Tallarines con verduras salteadas|Tallarines con setas fritas|Fideos|Vermicelli|Nidos de tallarines|Bavette|Bavette con gambas'],
    ['Peruana|Otro|Bar|Italiana', 'Pasta', 'Tallarines al pesto|Tallarines a la boloñesa|Tallarines cuatro quesos|Fideos a la boloñesa|Vermicelli alle vongole|Bavette al pesto|Bavette alle vongole|Bavettine'],
    // La bavette de una francesa es carne.
    ['Francesa|Bar|Otro', '', 'Bavette|Bavettes|Bavette a la chalota|Bavette con trufa'], ['Italiana', '', 'Bavette de ternera'],
    // Un harumaki es un rollito.
    ['Japonesa|Sushi|Bar', '', 'Harumaki|Haru maki|Haru-makis de verduras|Rollitos haru maki'], ['Japonesa|Bar', 'Sushi', 'Maki de atún|Futomaki'],
    ['Española|Bar|Italiana|Otro', 'Empanadas', 'Empanadillas|Empanadillas fritas|Empanadillas de atún fritas|Empanadillas de pisto y huevo frito|Empanadillas con verduras a la plancha'],
    ['Española|Bar|Italiana|Otro', 'Pasta', 'Raviolis fritos|Raviolis de ricotta con salvia frita|Raviolis de ricotta a la plancha|Raviolis con espárragos a la plancha'], ['Italiana|Pizzería', 'Pasta', 'Raviolis a la plancha'],
    ['China|Japonesa|Tailandesa', 'Gyozas y dumplings', 'Empanadillas fritas|Empanadillas de atún fritas|Raviolis fritos'], ['Bar|Italiana', 'Gyozas y dumplings', 'Empanadillas chinas fritas|Raviolis japoneses|Raviolis coreanos'],
    // A secas, en una pastelería son dulces; con apellido, lo de siempre.
    ['Pastelería', '', 'Macarrones|Pasta|Tigres|Quesadillas'], ['Pastelería', 'Pasta', 'Macarrones con tomate|Pasta al pesto'], ['Brasileña', '', 'Pastel de queso'], ['Brasileña', 'Tarta de queso', 'Tarta de queso'],
    ['Francesa|Japonesa|Colombiana', '', 'Tortilla'], ['Francesa|Japonesa|Colombiana|Bar', 'Tortilla de patata', 'Tortilla de patata|Tortilla española|Pincho de tortilla'], ['Bar', 'Tortilla de patata', 'Tortilla'],
  ];
  const found = cases.flatMap(([kinds, families, names]) => kinds.split('|').flatMap((k) => names.split('|').map((n) => [k, n, families, one(n, k)!.join(', ')])));
  expect(found.filter(([, , families, is]) => is !== families)).toEqual([]);
});

test('en una hamburguesería o una pizzería, ni un artículo ni un ingrediente suelto dicen que sea otro plato', () => {
  const houses = [['Hamburguesería', 'Hamburguesas'], ['Pizzería', 'Pizzas']] as const;
  const own = 'La Teriyaki|La Cochinillo|La Frita|La Raclette|La Berenjena|Melanzane|Alcachofas|Salchicha|Berenjena|Huevo|Teriyaki|Raclette|Provolone|Verduras|Merluza|Berenjena y queso|Bacon y guacamole|Salchicha picante|La Frita cubana';
  const other = 'Las patatas|Patatas|Fritas|El steak tartar|El perrito|El sándwich|La sopa|Los huevos rotos|Huevos con patatas|Berenjena rebozada|La Berenjena rebozada|Merluza al horno|Melanzane alla parmigiana|Pollo teriyaki|Teriyaki de pollo|Cochinillo asado|El cochinillo asado|El cachopo|Pan|El postre|Gazpacho|Haru maki|Guacamole con nachos';
  for (const [kind, house] of houses) {
    expect(own.split('|').filter((n) => one(n, kind)!.join() !== house)).toEqual([]);
    expect(other.split('|').filter((n) => one(n, kind)!.includes(house))).toEqual([]);
    for (const [n, family] of [['Las costillas', 'Costillas'], ['La ensalada', 'Ensaladas'], ['La tarta de queso', 'Tarta de queso'], ['Los nachos', 'Nachos'], ['Las alitas', 'Alitas']]) expect([n, one(n!, kind)]).toEqual([n, [family]]);
  }
});

test('los entrantes y los postres de una hamburguesería o una pizzería van como en cualquier otro sitio', () => {
  const starters = 'Pollo crispy|Calamares|Gambas|Jamón|Pulpo|Mejillones|Carbonara|Alitas|La Torre|Berenjena'.split('|');
  const of = (category: string) => starters.map((n) => [n, dishes(data(visit('X', { category, starters: [plate(n, { a: 7, b: 7 })] })))[0]!.families]);
  for (const kind of ['Hamburguesería', 'Pizzería']) expect(of(kind)).toEqual(of('Bar'));
  expect(of('Hamburguesería').slice(0, 2)).toEqual([['Pollo crispy', ['Pollo rebozado']], ['Calamares', ['Calamares y chipirones']]]);
});

test('la fideuá está en «Arroces y fideuás», que se abre por cualquiera de los dos nombres y por el de antes', () => {
  const all = menu('Paella', 'Fideuá de marisco', 'Arroz negro', 'Croquetas'), rice = ['Paella', 'Fideuá de marisco', 'Arroz negro'];
  for (const q of ['arroz', 'Arroces', 'fideuá', 'fideuà', 'fideuas', 'Arroces y fideuás']) expect([q, searchDishes(all, q).hits.map((d) => d.name)]).toEqual([q, rice]);
  expect(familiesIn(all)).toEqual(['Arroces y fideuás']);
  expect([currentFamily('Arroces'), currentFamily('Pizzas'), currentFamily('')]).toEqual(['Arroces y fideuás', 'Pizzas', '']);
});

test('una ciudad escrita de dos formas se llama igual en cualquier orden', () => {
  const at = (city: string, restaurant = city) => visit(restaurant, { city }), label = (vs: Visit[]) => groupBy(vs, (v) => v.city).map((g) => g.label);
  const vs = [at('Aldea Rara', 'A'), at('aldea rara', 'B'), at('Aldea-Rara', 'C')];
  expect(label(vs)).toEqual(label([...vs].reverse()));
  // Por sitios cuentan también todas sus visitas: es el mismo nombre que por visitas.
  const more = [at('Aldea Rara', 'A'), at('aldea rara', 'A'), at('aldea rara', 'A'), at('Aldea Rara', 'B')].map((v, i) => ({ ...v, visitedAt: 9 - i })) as Visit[], extra = [...more, { ...at('aldea rara', 'A'), visitedAt: 1 } as Visit];
  expect(groupBy(places(extra), (p) => p.latest.city, (p) => p.visits.map((v) => v.city)).map((g) => g.label)).toEqual(label(extra));
  expect(label(extra)).toEqual(['aldea rara']);
});

test('nombres corrientes que se quedaban sin familia', () => {
  for (const [name, family] of [['Patates braves', 'Patatas bravas'], ['Patatas braves', 'Patatas bravas'], ['Lasaña de berenjena', 'Pasta'], ['Lasaña de berenjenas con carne', 'Pasta'], ['Jamón con melón', 'Jamón y embutidos'], ['Jamón ibérico con melón', 'Jamón y embutidos']] as const) expect([name, one(name)]).toEqual([name, [family]]);
});

test('la sepia, la pechuga empanada, los cortes ibéricos y las cantidades delante, sin llevarse lo que es de otra familia', () => {
  for (const [family, names] of [
    ['Calamares y chipirones', 'Sepia|Sepia a la plancha|Sepia con alioli|Sepia con mayonesa|Sepia en su tinta|Media docena de calamares|2 uds de chipirones'], ['Arroces y fideuás', 'Arroz con sepia|Fideuá de sepia'], ['Croquetas', 'Croquetas de sepia|Media docena de croquetas|Docena de croquetas|Un par de croquetas|2 uds croquetas|6 unidades de croquetas'],
    ['Ostras', 'Media docena de ostras|2 docenas de ostras'], ['Pollo rebozado', 'Pechuga empanada|Pechuga de pollo empanada|Pechugas de pollo rebozadas'], ['Tacos', 'Taco de pescado|Tacos de pollo'], ['Jamón y embutidos', 'Lomo ibérico de bellota|Lomo de bellota'], ['Chuletón y carnes a la brasa', 'Abanico ibérico|Lagarto ibérico a la brasa|Carne a la piedra'],
    ['', 'Albóndigas de sepia|Tacos de sepia|Tacos de pollo asado|Tacos de pescado en salsa|Lomo ibérico|Lomo ibérico de bellota a la brasa|Pechuga a la plancha|Pechuga de pollo|Pechuga de pavo empanada|Par de huevos fritos|Docena de churros'],
  ] as const) for (const name of names.split('|')) expect([name, one(name)!.join(', ')]).toEqual([name, family]);
});

test('el tipo automático del formulario es el que usará el ranking: el elegido en otra visita al sitio, si lo hay, sin cambiar nada', () => {
  const at = (id: string, visitedAt: number, names: [string, string?][], o: Partial<Visit> = {}) => visit('Casa Pepe', { id, visitedAt, starters: names.map(([n, family]) => plate(n, { a: 8 }, family ? { family } : {})), ...o });
  const old = at('1', 1, [['La Bomba', 'Croquetas'], ['Croquetas de la abuela', 'Ninguno'], ['Paella', 'Pasta'], ['Sorpresa', 'Pizzas']]), later = at('2', 2, [['Sorpresa', 'Tacos']]), now = at('3', 3, [['la bomba'], ['Croquetas de la abuela'], ['Paella', 'Croquetas'], ['Sorpresa'], ['Bravas'], ['Entrante 6'], ['Doble', 'Tacos'], ['doble']]), copy = JSON.stringify(now);
  expect(now.starters.map((p) => automatic([old, later], now, p, 'starter'))).toEqual([['Croquetas'], [], ['Pasta'], ['Tacos'], ['Patatas bravas'], [], [], ['Tacos']]);
  // Es lo que sale en el ranking, también para un plato que aún no ha probado nadie.
  for (const p of now.starters.slice(0, 5)) if (!p.family) expect(dishes(data(old, later, now)).find((d) => norm(d.name) === norm(p.name))!.families).toEqual(automatic([old, later], now, p, 'starter'));
  const none = at('4', 4, [], { starters: [plate('La Bomba', {}, { skipped: ['a', 'b'] }), plate('Bravas', {}, { skipped: ['a', 'b'] })] });
  expect(none.starters.map((p) => automatic([old], none, p, 'starter'))).toEqual([['Croquetas'], ['Patatas bravas']]);
  expect(JSON.stringify(now)).toBe(copy);
});

test('como postre, una tarta «de» lo que sea lo es, salvo que diga queso o algo salado', () => {
  const sweet = (names: string, course: Course = 'dessert') => names.split('|').map((n) => [n, familiesOf(n, 'Española', course).join()]);
  const all = (names: string, family: string) => names.split('|').map((n) => [n, family]);
  const tarts = 'Tarta de trufa|Tarta de trufa y nata|Tarta de San Marcos|Tarta de orujo|Tarta de milhojas|Tarta de licor|Tarta de horchata|Tarta de gin tonic|Tarta de selva negra';
  expect(sweet(tarts)).toEqual(all(tarts, 'Otras tartas'));
  // De entrante no se sabe.
  expect(sweet(tarts, 'starter')).toEqual(all(tarts, ''));
  // Lo salado que ya se conocía, tampoco como postre.
  const salty = ['Tarta flambeada', 'Tarta de trufa y foie', 'Pastel de carne', 'Pastel de cabracho', ...new Set(TANDAS.flatMap(([f, names]) => (f ? [] : names.split('|').filter((n) => /^tarta /i.test(n)))))].join('|');
  expect(salty.split('|').length).toBeGreaterThan(50);
  expect(sweet(salty)).toEqual(all(salty, ''));
  for (const [family, names] of [['Tarta de queso', 'Tarta de queso y trufa'], ['Brownie y coulant', 'Brownie de calabaza|Brownie de boniato|Volcán de dulce de leche|Fondant de caramelo'], ['Helados', 'Sorbete de limón y albahaca|Helado de albahaca'], ['', 'Arroz con leche de coco|Arroz con leche']] as const) expect(sweet(names)).toEqual(all(names, family));
  expect(sweet('Arroz con leche de coco', 'main')).toEqual(all('Arroz con leche de coco', RICE));
});

test('cuánto se pide no cambia lo que es ni lo que se busca', () => {
  const amounts = ['Dos medias raciones de', 'Medias raciones de', 'Cinco', '200 g de', '200 gr de', 'Un cuarto de', '1/4 de', '½ de', 'Medio kilo de', 'Un par de raciones de', 'Porciones de', 'Las mejores'];
  for (const a of amounts) expect([a, one(`${a} croquetas`), one(`${a} jamón`)]).toEqual([a, ['Croquetas'], ['Jamón y embutidos']]);
  const dishes = menu('Croquetas de jamón', 'Pollo asado');
  for (const a of amounts.slice(0, -1)) expect([a, find(dishes, `${a} croquetas`)]).toEqual([a, ['Croquetas de jamón']]);
});

test('otras maneras corrientes de decir un plato', () => {
  const cases: [string, string, string?][] = [['Tabla de quesos y embutidos', 'Jamón y embutidos'], ['Tabla de quesos e ibéricos', 'Jamón y embutidos'], ['Tabla de quesos', ''], ['Tabla de quesos y miel', ''], ['Tabla de verduras y jamón', ''], ['Clóchinas al vapor', 'Mejillones'], ['Sepionet a la plancha', 'Calamares y chipirones'],
    ['Lomo de vaca madurada', 'Chuletón y carnes a la brasa'], ['Medallones de solomillo', 'Chuletón y carnes a la brasa'], ['Medallones de merluza', ''], ['Medallones de solomillo de atún', ''], ['Raviolis de pera y gorgonzola', 'Pasta', 'Italiana'], ['Raviolis de pera y chocolate', '', 'Italiana'], ['Filete de pollo empanado', 'Pollo rebozado'], ['Filete de pollo a la plancha', ''],
    ['Chili cheese', 'Hamburguesas', 'Hamburguesería'], ['Smashed', 'Hamburguesas', 'Hamburguesería'], ['Chili cheese fries', '', 'Hamburguesería'], ['Smashed potatoes', '', 'Hamburguesería'], ['Jamón york', 'Pizzas', 'Pizzería'], ['Pulpo cocido', 'Pulpo', 'Pizzería'], ['Las mejores bravas', 'Patatas bravas']];
  for (const [name, family, category] of cases) expect([name, one(name, category)?.join()]).toEqual([name, family]);
  const dishes = menu('Mejillones al vapor', 'Clóchinas', 'Sepia', 'Sepionet');
  for (const q of ['mejillones', 'clóchinas']) expect([q, find(dishes, q)]).toEqual([q, ['Mejillones al vapor', 'Clóchinas']]);
  for (const q of ['sepia', 'sepionet']) expect([q, find(dishes, q)]).toEqual([q, ['Sepia', 'Sepionet']]);
});

test('el tipo automático no vuelve a recorrer las demás visitas mientras no cambien', () => {
  let reads = 0;
  const old = visit('X', { starters: [plate('Croquetas', { a: 7, b: 7 }), plate('Chocos', { a: 7, b: 7 }, { family: 'Pulpo' })] }), { starters } = old;
  Object.defineProperty(old, 'starters', { enumerable: true, get: () => { reads++; return starters; } });
  const now = visit('X', { starters: ['Croquetas', 'Chocos', 'Bravas'].map((n) => plate(n, { a: 5, b: 5 })) }), others = [old], ask = () => now.starters.map((p) => automatic(others, now, p, 'starter'));
  expect(ask()).toEqual([['Croquetas'], ['Pulpo'], ['Patatas bravas']]);
  const once = reads;
  ask();
  expect(reads).toBe(once);
});

test('un núcleo delicado con un alimento que lo cambia no entra en su familia', () => {
  const wrong: string[] = [], missing: string[] = [];
  for (const [core, family, right, unclear = []] of CRUCES) for (const [kind, foods] of Object.entries(ALIMENTOS)) for (const food of foods.split('|')) {
    if ((unclear as string[]).includes(kind)) continue;
    const name = `${core}${/ (y|con)$/.test(core) ? '' : ' de'} ${food}`, is = one(name)!.join(', ');
    if (!(right as string[]).includes(kind)) { if (is) wrong.push(name); } else if (is !== family) missing.push(name);
  }
  expect([wrong, missing]).toEqual([[], []]);
});

test('un nombre propio, un lugar, un adjetivo o una marca no cambian lo que es un plato', () => {
  const lost = NUCLEOS.flatMap(([core, family]) => INOCUAS.map((w) => `${core} ${w}`).filter((n) => !one(n)!.includes(family)));
  expect(INOCUAS).toHaveLength(60);
  // El jamón «al…» casi siempre está guisado: en la duda, ninguna.
  expect(lost).toEqual(['Jamón al chimichurri', 'Jamón ibérico al chimichurri', 'Cecina al chimichurri']);
  for (const [family, names] of [
    ['Alitas', 'Alitas Smoke|Alitas mango habanero'], ['Nachos', 'Nachos Full|Nachos Colorado|Nachos sin carne'], ['Quesadillas', 'Quesadillas de carrillera|Quesadillas de carillera'], ['Costillas', 'Costillas de cochinillo canario|Costillas BBQ miel'], ['Chuletón y carnes a la brasa', 'Bife uruguayo|Entrecot de simmental'],
    ['Vieiras y zamburiñas', 'Volandeiras del pacífico'], ['Helados', 'Helado de yogurt con pistacho|Helado de violetas'], ['Pasta', 'Tortello al demiglace|Spaghetti pistacho típico de la abuela|Espaguetis de Luigi'], ['Tarta de queso', 'La tarta de queso de Pepa|Tarta de queso de mi suegra'], ['Tacos', 'Tacos Don Pancho'], ['Otras tartas', 'Tarta de la suegra'],
  ] as const) for (const n of names.split('|')) expect([n, one(n)]).toEqual([n, [family]]);
});

test('lo que sigue al núcleo, y la cocina del sitio, pueden convertirlo en otra cosa', () => {
  // Cocina, familia y nombres.
  const cases: [string, string, string][] = [
    ['Pizzería','Pizzas','Jamón y queso|Gambas y ajo|Amatriciana|Carbonara|La carbonara|Pollo al curry|Cecina y rúcula|Jamón|Jamón serrano y rúcula|Pulpo|Gilda|Pollo crujiente|Mexicana|Atún y cebolla|Jamón ibérico y burrata|Calamares|Mejillones'],
    ['Pizzería','Carbonara, Pasta','Spaghetti a la carbonara|Pasta carbonara'],
    ['Pizzería','Pasta','Bucatini all’amatriciana|Lasaña'],['Pizzería','Alitas','Alitas'],['Pizzería','Jamón y embutidos','Jamón ibérico|Tabla de ibéricos'],['Pizzería','Ensaladas','Ensalada de jamón y queso|Ensalada César'],['Pizzería','Croquetas','Croquetas de jamón'],['Pizzería','Tarta de queso','Tarta de queso'],['Pizzería','Gambas y langostinos','Gambas al ajillo'],['Pizzería','Pulpo','Pulpo a la gallega'],
    ['Hamburguesería','Hamburguesas','Jamón y queso|Carbonara|Pollo crujiente|La Brava|Gilda|Crispy chicken'],['Hamburguesería','','Smash potatoes|Costillas de maíz|Corn ribs|Jamón asado'],['Hamburguesería','Costillas','Costillas BBQ'],['Hamburguesería','Tarta de queso','Cheesecake'],
    ['Bar','','Taco de atún|Tacos de salmón marinado|Tacos de queso manchego|Tacos de solomillo'],['Bar','Tacos','Tacos de pescado|Tacos de pescado estilo Baja|Tacos|Tacos de cochinita'],['Mexicana','Tacos','Tacos de pescado|Taco de atún|Tacos de queso'],
    ['Bar','Tarta de queso','Tarta La Viña|Tarta de queso La Viña|Tarta vasca|Tarta de Idiazábal|Tarta de Cabrales|Cheesecake|Tarta estilo La Viña|Tarta de la Viña'],
    ['Bar','Gyozas y dumplings','Raviolis a la plancha|Raviolis al vapor|Raviolis pekineses|Empanadillas a la plancha|Empanadillas al vapor|Empanadillas pekinesas|Empanadillas de cerdo al vapor|Empanadillas japonesas fritas|Empanadillas gyoza'],['China','Gyozas y dumplings','Raviolis de cerdo|Empanadillas|Empanadillas de gambas|Ravioli de carne'],
    ['Bar','','Smash potatoes|Costillas de maíz|Ribs de maíz|Tallarines de sepia|Tallarines de calamar|Tallarinas|Jamón al horno|Jamón braseado|Tarta de trigueros|Tarta de langostinos|Tarta de cecina|Espaguetis de calabacín|Canelón de aguacate|Arroz con mango|Arroz cremoso con leche|Arroz c/ leche|Arroz con dulce de leche|Macarrón de pistacho|Coulant de foie|Coulant de morcilla|Calamares del campo|Arroz meloso con mango|Arròs amb llet'],
    ['Bar','Pasta','Calamarata|Calamarata con marisco'],['Bar','Ramen','Tonkotsu'],['Bar','Croquetas','Tabla de croquetas'],['Bar','Alitas','Alita de pollo'],['Bar','Pollo rebozado','Pollo empanado'],['Bar','Sushi','Hot maki'],['Bar','Pizzas','Pizzetta'],['Bar','Arroces y fideuás','Paellita|Arroz con leche de coco'],['Bar','Otras tartas','Tarta de caramelo salado|Tarta de chocolate con caramelo salado'],
    ['Bar', '', 'Pizza dulce|Croquetas de arroz con leche|Croquetas de plátano|Tarta campera|Torrija salada|Flan de verduras|Dim sum de chocolate|Canelón de piña|Risotto de trigo|Sushi burger|Bao relleno de chocolate|Tacos de sandía|Quesadilla herreña|Tortilla de patata dulce|Bravas de yuca|Ensalada de frutos rojos|Empanadillas de cabello de ángel|Jamones asados|Cecina de atún|Pulpitos de gominola|Rabas de pollo|Gambas vegetales|Vieiras de nabo|Mejillones veganos|Tigres de chocolate|Ostras de monte|Chuletón de la huerta|Entrecot de coliflor|Costillas de mazorca|Alitas de setas|Pollo crujiente vegano|Kebab dulce'],
    ['Bar', 'Tarta de queso', 'Tarta tres quesos|Tarta de tres quesos'], ['Mexicana', '', 'Tortillas'], ['Bar', 'Pizzas', 'Pizza vegetal'],
  ];
  const found = cases.flatMap(([kind, families, names]) => names.split('|').map((n) => [kind, n, families, one(n, kind)!.join(', ')]));
  expect(found.map(([kind, n, , is]) => [kind, n, is])).toEqual(found.map(([kind, n, families]) => [kind, n, families]));
  // Lo que no es un principal va como en cualquier otro sitio.
  expect(dishes(data(visit('X', { category: 'Pizzería', starters: [plate('Carbonara', { a: 7, b: 7 }), plate('Gambas al ajillo', { a: 6, b: 6 })] }))).map((d) => d.families)).toEqual([['Carbonara', 'Pasta'], ['Gambas y langostinos']]);
});

test('presa, karaage y rigatoni se reconocen aunque se escriban de otra manera', () => {
  for (const [name, families] of [['Presa de angus', ['Chuletón y carnes a la brasa']], ['Tori no karaage', ['Pollo rebozado']], ['Rigotonni a la carbonara', ['Carbonara', 'Pasta']], ['Presa de pato', []]] as const) expect([name, one(name)]).toEqual([name, families]);
  expect(one('Provola', 'Pizzería')).toEqual(['Pizzas']);
});

test('en una hamburguesería, un principal con nombre propio es una hamburguesa', () => {
  expect(one('La Torre', 'Hamburguesería')).toEqual(['Hamburguesas']);
  expect(one('Alitas', 'Hamburguesería')).toEqual(['Alitas']);
  expect(one('Maialona', 'Pizzería')).toEqual(['Pizzas']);
  for (const other of ['Piadina de jamón', 'Panzerotti', 'Bistecca alla fiorentina', 'Medallones de rabo de toro', 'Pinchos morunos', 'Medio pollo', '1/2 pollo', 'Pollo al ast', 'Salchipapas', 'Perro caliente', 'Reuben', 'Lobster roll', 'Bolitas de queso']) for (const kind of ['Hamburguesería', 'Pizzería']) expect([other, one(other, kind)]).toEqual([other, []]);
  for (const other of ['Tarta salada', 'Sándwich club', 'Patatas con queso', 'Aros de cebolla', 'Brocheta de pollo', 'Pollo asado', 'Salmón a la plancha', 'Salsa carbonara', 'Perrito caliente', 'Provolone al horno', 'Pan de pizza con ajo']) for (const kind of ['Hamburguesería', 'Pizzería']) expect([other, one(other, kind)]).toEqual([other, []]);
  expect(one('Nachos', 'Pizzería')).toEqual(['Nachos']);
  for (const own of ['Cuatro quesos', 'Margarita', 'Trufada']) expect([own, one(own, 'Pizzería')]).toEqual([own, ['Pizzas']]);
  expect(one('La Torre')).toEqual([]);
  expect(dishes(data(visit('X', { category: 'Hamburguesería', starters: [plate('Pan', { a: 7, b: 7 })] })))[0]!.families).toEqual([]);
});

test('en una hamburguesería o una pizzería, lo que nombra otro plato no es de la casa, en singular o plural y en cualquier orden', () => {
  const other = 'Berenjena a la parmesana|Alcachofa a la romana|Escalopines al limón|Club sándwich|Pulled pork sandwich|Fish and chips|Milkshake|Saltimbocca|Vitello tonnato|Ossobuco|Salmón al horno|Onion rings|Cheese fries|Mozzarella sticks|Panna cotta|Cannoli|Pimiento relleno|Pollo con patatas|Pollo al limón|Melanzane alla parmigiana|Hot dog|Tequeño|Albóndiga en salsa|Carrillera al vino|Filete de ternera|Calamares del campo|Fried chicken sandwich';
  const own = 'La Torre|Sotobosco|Porcina|Provola|Maialona|Carbonara|La Torre con patatas|Atún y cebolla|Bacon y huevo frito|Jamón cocido y queso|Cuatro quesos|Pastrami';
  for (const [kind, house] of [['Pizzería', 'Pizzas'], ['Hamburguesería', 'Hamburguesas']] as const) {
    // Cada palabra, en singular y en plural, y las de dos, también al revés.
    const each = (n: string, f: (w: string) => string) => n.replace(/(^|(?<! (al?|la|en)) )(\p{L}{4,})/gu, (_, gap, __, w) => gap + f(w));
    const forms = other.split('|').flatMap((n) => [n, each(n, (w) => w.replace(/([nrl])es$/, '$1').replace(/s$/, '')), each(n, (w) => (/[aeo]$/.test(w) ? `${w}s` : w)), ...(/^\S+ \S+$/.test(n) ? [n.split(' ').reverse().join(' ')] : [])]);
    expect(forms.filter((n) => one(n, kind)!.includes(house))).toEqual([]);
    expect(own.split('|').filter((n) => one(n, kind)!.join() !== house)).toEqual([]);
    for (const n of ['Fried chicken', 'Tenders', 'Tenders de pollo']) expect([n, one(n, kind)]).toEqual([n, ['Pollo rebozado']]);
  }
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

test('el apóstrofo curvo o recto y los espacios de más no parten un restaurante ni un plato', () => {
  const dish = (name: string) => ({ mains: [plate(name, { a: 7, b: 7 })] });
  const a = visit('Casa d’Ana', dish('Pasta all’uovo')), b = visit("Casa  d'Ana", { ...dish("Pasta  all'uovo"), city: 'Lugo ' });
  expect(places([a, b])).toHaveLength(1);
  expect(dishes(data(a, b)).map((d) => d.visits)).toEqual([2]);
});

test('un puesto por restaurante, familias que se pueden comparar y búsqueda por familia', () => {
  const all = dishes(data(
    visit('X', { mains: [plate('Cheeseburger', { a: 9, b: 9 }), plate('Hamburguesa doble', { a: 4, b: 4 })], desserts: [plate('Flan', { a: 8, b: 8 })] }),
    visit('Y', { mains: [plate('Hamburguesa', { a: 6, b: 6 })], starters: [plate('Croqueta de jamón', { a: 7, b: 7 }), plate('Croqueta de setas', { a: 5, b: 5 })] }),
  ));
  expect(familiesIn(all)).toEqual(['Hamburguesas']);
  expect(bestByPlace(searchDishes(all, 'hamburguesa').hits).map((r) => [r.best.name, r.others.map((o) => o.name)])).toEqual([['Cheeseburger', ['Hamburguesa doble']], ['Hamburguesa', []]]);
  expect(searchDishes(all, 'burger').hits).toHaveLength(3);
  expect(searchDishes(all, 'croquetas JAMON').hits.map((d) => d.name)).toEqual(['Croqueta de jamón']);
  expect(searchDishes(all, 'ramen')).toEqual({ hits: [] });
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
  // Si todos empatan, ninguno destaca.
  expect(of(7, 7, 7)).toEqual(['', '', '']);
  expect(of(8.001, 8.004)).toEqual(['', '']);
  // Se compara lo que se ve.
  expect(of(8.004, 8.001, 6)).toEqual(['mejor', 'mejor', 'peor']);
  expect(of(8, 6)).toEqual(['mejor', '']);
  expect(of(8)).toEqual(['']);
});

test('los nombres que solo tiene una pizza lo son también como principal en una italiana', () => {
  for (const n of 'Margherita|Margarita|La Margherita|Margherita con burrata|Diavola|Quattro stagioni|Cuatro estaciones|4 estaciones|Capricciosa|Caprichosa|Hawaiana|Bufalina|Pepperoni|Prosciutto e funghi|Tonno e cipolla'.split('|')) expect([n, one(n, 'Italiana'), one(n, 'Pizzería')]).toEqual([n, ['Pizzas'], ['Pizzas']]);
  for (const n of 'Amatriciana|Carbonara|Marinara|Napolitana|Cuatro quesos|Quattro formaggi|Pollo alla diavola|Margherita de pollo|La Torre|Bolognese'.split('|')) expect([n, one(n, 'Italiana')!.includes('Pizzas')]).toEqual([n, false]);
  // En otra cocina, o de entrante, no se sabe.
  expect(one('Margarita', 'Mexicana')).toEqual([]);
  expect(dishes(data(visit('X', { category: 'Italiana', starters: [plate('Capricciosa', { a: 7, b: 7 })] })))[0]!.families).toEqual([]);
});

test('un plato escrito con una errata va a su familia, y ninguna palabra bien escrita se toca', () => {
  for (const [name, families] of Object.entries({ 'Croqetas de jamón': 'Croquetas', Tortila: 'Tortilla de patata', 'Piza barbacoa': 'Pizzas', 'Paela mixta': 'Arroces y fideuás', Humus: 'Hummus', 'Patatas brabas': 'Patatas bravas', Torija: 'Torrija', 'Macarones con tomate': 'Pasta', Macarones: 'Pasta', 'Solomilo al whisky': 'Chuletón y carnes a la brasa', Ensaldilla: 'Ensaladilla' })) expect([name, one(name)]).toEqual([name, [families]]);
  // Los macarons no son pasta, tampoco con una erre y en plural.
  for (const [name, kind] of [['Macarons', 'Bar'], ['Macarones', 'Pastelería'], ['Macarones', 'Cafetería'], ['Macarones de pistacho', 'Bar'], ['Macarones de colores', 'Bar'], ['Polo de limón', 'Bar'], ['Castilla y León', 'Bar']] as const) expect([name, kind, one(name, kind)]).toEqual([name, kind, []]);
  const known = new Set([...PLATOS, ...CARTAS, ...NUEVOS, ...TANDAS].flatMap(([, n]) => norm(n).split(/[^\p{L}\p{N}]+/u)));
  expect([...known].filter((w) => proper(w) !== w).sort()).toEqual(['espagueti', 'espaguettis', 'humus', 'risoto']);
});

test('en una mexicana, los tacos son tacos sean de lo que sean', () => {
  for (const n of ['Tacos de rajas', 'Tacos de canasta', 'Tacos de alambre', 'Tacos de asada', 'Tacos de lengua', 'Taco', 'Quesabirria', 'Quesabirrias', '3 tacos de canasta']) expect([n, one(n, 'Mexicana')]).toEqual([n, ['Tacos']]);
  for (const n of ['Tacos de chocolate', 'Tacos de helado']) expect([n, one(n, 'Mexicana')]).toEqual([n, []]);
  for (const n of ['Tacos de atún', 'Tacos de ternera asada']) expect([n, one(n)]).toEqual([n, []]);
});

test('«Jamón y embutidos»: las tablas, los surtidos y lo curado; lo cocinado, no', () => {
  const cured = 'Tabla de embutidos|Tabla de ibéricos|Tabla ibérica de embutidos|Embutidos|Embutido ibérico|Surtido de embutidos|Surtido de ibéricos|Surtido ibérico|Selección de ibéricos|Ibéricos|Plato de ibéricos|Embutidos de la tierra|Embutidos de León|Tabla de chorizo ibérico y salchichón|Chorizo ibérico|Chorizo ibérico de bellota|Chorizo de bellota|Chorizo curado|Salchichón|Salchichón ibérico|Fuet|Sobrasada|Lomo embuchado|Caña de lomo|Cecina de León|Jamón ibérico';
  const not = 'Chorizo|Chorizo a la sidra|Chorizo criollo|Chorizo al vino|Chorizos ibéricos al vino|Chorizo ibérico a la brasa|Chorizo ibérico con huevos rotos|Huevos con chorizo|Chorizo vegano|Embutidos a la brasa|Embutidos veganos|Lomo ibérico|Longaniza|Longaniza a la plancha|Salchichas|Tabla de quesos';
  for (const kind of ['Bar', 'Española', 'Otro']) {
    expect(cured.split('|').filter((n) => one(n, kind)!.join() !== 'Jamón y embutidos')).toEqual([]);
    expect(not.split('|').filter((n) => one(n, kind)!.includes('Jamón y embutidos'))).toEqual([]);
  }
  // En una pizzería, un ingrediente sigue siendo el nombre de una pizza.
  for (const n of ['Chorizo ibérico', 'Salami', 'Sobrasada']) expect([n, one(n, 'Pizzería')]).toEqual([n, ['Pizzas']]);
  const all = menu('Jamón ibérico', 'Cecina de León', 'Embutidos', 'Chorizo ibérico', 'Croquetas de jamón');
  for (const q of ['jamón', 'embutido', 'embutidos', 'Jamón y embutidos']) expect([q, find(all, q).slice(0, 4)]).toEqual([q, ['Jamón ibérico', 'Cecina de León', 'Embutidos', 'Chorizo ibérico']]);
  expect([currentFamily('Jamón y cecina'), currentFamily('Jamón y embutidos')]).toEqual(['Jamón y embutidos', 'Jamón y embutidos']);
});

test('un postre no es nunca un embutido, ni a secas lo que también es un dulce', () => {
  const as = (course: 'starters' | 'mains' | 'desserts', name: string, category = 'Italiana') => dishes(data(visit('X', { category, [course]: [plate(name, { a: 7, b: 7 })] })))[0]!.families.join();
  const CURED = 'Jamón y embutidos', all = (names: string, course: Parameters<typeof as>[0], category?: string) => [...new Set(names.split('|').map((n) => as(course, n, category)))];
  for (const course of ['desserts'] as const) for (const kind of ['Italiana', 'Bar', 'Heladería']) expect([course, kind, all('Coppa gelato|Coppa pistacho|Coppa mascarpone|Coppa tiramisú|Coppa stracciatella|Coppa amarena|Coppa della casa|Coppa del nonno', course, kind)]).toEqual([course, kind, ['']]);
  expect([as('starters', 'Coppa'), as('desserts', 'Coppa')]).toEqual([CURED, '']);
  for (const course of ['starters', 'mains'] as const) expect(all('Coppa di Parma|Coppa ibérica|Coppa piacentina|Tabla de coppa|Coppa con rúcula y parmesano|Coppa de cerdo', course)).toEqual([CURED]);
  // Lo mismo con los demás nombres que comparten un plato y un dulce.
  expect(all('Jamón ibérico|Salami|Macarrones|Macarones|Macarones de la casa|Pasta|Tigres|Quesadillas|Nidos|Arroz', 'desserts', 'Bar')).toEqual(['']);
  expect(['Macarrones', 'Tigres', 'Quesadillas', 'Arroz', 'Jamón ibérico'].map((n) => as('starters', n, 'Bar'))).toEqual(['Pasta', 'Mejillones', 'Quesadillas', 'Arroces y fideuás', CURED]);
  expect(['Tarta de queso', 'Macarrones con tomate', 'Tacos de pescado'].map((n) => as('desserts', n, 'Mexicana'))).toEqual(['Tarta de queso', 'Pasta', 'Tacos']);
});

test('más nombres corrientes que se quedaban sin familia, y los que se les parecen', () => {
  for (const [family, names] of [
    ['Jamón y embutidos', 'Tabla ibérica|Paleta ibérica|Paleta de bellota|Salchichón de Vic'], ['Chuletón y carnes a la brasa', 'Ojo de bife|Vacío a la parrilla|Carne a la brasa|Parrillada de carne'], ['Calamares y chipirones', 'Chocos fritos|Choco frito'],
    ['Tarta de queso', 'Cheescake|Cheescake de pistacho'], ['Brownie y coulant', 'Browni|Browni con helado'], ['Pad thai', 'Pad tai|Padthai|Pad thai de pollo'], ['Croquetas', '½ ración de croquetas|1/2 ración de croquetas'],
  ] as const) for (const n of names.split('|')) expect([n, one(n)]).toEqual([n, [family]]);
  for (const n of 'Tabla ibérica de quesos|Paleta de cordero|Paleta ibérica asada|Paleta ibérica a baja temperatura|Paletas de helado|Envasado al vacío|Carne vegetal a la brasa|Parrillada de verduras|Chocos de chocolate|Choco crispy'.split('|')) expect([n, one(n)]).toEqual([n, []]);
  const all = menu('Pad tai', 'Padthai de gambas', '½ ración de callos', 'Patatas');
  for (const q of ['pad', 'pad t', 'pad ta', 'pad tai', 'pad thai', 'padthai', 'padt', 'padth', 'phad thai']) expect([q, find(all, q)]).toEqual([q, ['Pad tai', 'Padthai de gambas']]);
  for (const q of ['½', '½ ración', '1/2 ración de callos', 'callos']) expect([q, find(all, q)]).toEqual([q, ['½ ración de callos']]);
});

test('un marisco hecho de otro no es de su familia', () => {
  const own: Record<string, string[]> = { 'Rabas|Raba|Calamares|Chipirones|Puntillitas|Chopitos|Rabas fritas': ['calamar', 'sepia'], 'Gambas|Langostinos|Gambones': ['gamba', 'langostino'], 'Mejillones|Tigres': ['mejillón'], 'Pulpo|Vieiras|Zamburiñas|Ostras': [] };
  const wrong = Object.entries(own).flatMap(([cores, fine]) => cores.split('|').flatMap((c) => ALIMENTOS.marisco.split('|').filter((f) => !fine.includes(f) && f !== 'surimi').map((f) => `${c} de ${f}`))).filter((n) => one(n)!.length);
  expect(wrong).toEqual([]);
  for (const [family, names] of [['Calamares y chipirones', 'Rabas de calamar|Calamares rellenos de gambas|Chipirones rellenos de marisco|Calamares en salsa de ostras|Calamares y gambas de Huelva'], ['Mejillones', 'Tigres de mejillón|Tigres de marisco|Mejillones con crema de cangrejo'], ['Gambas y langostinos', 'Gambas de Huelva|Langostinos con pulpo']] as const) for (const n of names.split('|')) expect([n, one(n)]).toEqual([n, [family]]);
});

test('otros nombres que se quedaban sin familia', () => {
  for (const [family, names] of [['Hamburguesas', 'Minihamburguesas|Mini-hamburguesas|Minihamburguesa de pollo'], ['Tortilla de patata', 'Tortilla con jamón|Tortilla con queso'], ['Pasta', 'Fusilloni|Malloreddus alla campidanese|Busiate|Troccoli'], ['Sushi', 'Combo de sushi|Combo sushi'], ['Curry', 'Lamb vindaloo|Massaman curry|Chicken madras|Beef curry']] as const) for (const n of names.split('|')) expect([n, one(n)]).toEqual([n, [family]]);
  for (const [n, kind] of [['Tortilla con queso', 'Mexicana'], ['Tortilla con jamón y queso', 'Francesa'], ['Tortilla de queso', 'Bar'], ['Combo de quesos', 'Bar'], ['Quattro formaggi', 'Italiana']] as const) expect([n, one(n, kind)]).toEqual([n, []]);
});

test('en una italiana, una pasta «de» carne o pescado es pasta; el alga y lo que se corta en tiras, no', () => {
  const names = 'Linguine de bogavante|Espaguetis de almejas|Tagliatelle de salmón|Macarrones de atún|Pappardelle de jabalí|Tagliatelle de ternera'.split('|');
  for (const kind of ['Italiana', 'Pizzería']) for (const n of names) expect([kind, n, one(n, kind)]).toEqual([kind, n, ['Pasta']]);
  for (const n of [...names, 'Tallarines de sepia']) expect([n, one(n)]).toEqual([n, []]);
  for (const n of ['Espaguetis de mar', 'Espaguetis de calabacín', 'Tallarines de sepia a la plancha', 'Tallarines de ternera cruda', 'Espaguetis de chocolate']) expect([n, dishes(data(visit('X', { category: 'Italiana', starters: [plate(n, { a: 7, b: 7 })] })))[0]!.families]).toEqual([n, []]);
});

test('la tortilla de la casa o de la abuela es de patata donde lo es la tortilla con jamón', () => {
  for (const n of ['Tortilla de la casa', 'Tortilla de la abuela', 'Tortilla de la abuela con jamón']) for (const kind of CATEGORIES) expect([n, kind, one(n, kind)]).toEqual([n, kind, one('Tortilla con jamón', kind)]);
  expect([one('Tortilla de la casa'), one('Tortilla de la casa', 'Mexicana'), one('Tortilla de la casa', 'Francesa')]).toEqual([['Tortilla de patata'], [], []]);
});

const inKitchens = (name: string, kitchens: string[]) => kitchens.map((c) => one(name, c)?.join('+') ?? '');

test('una pasta que se dice oriental se trata como los tallarines', () => {
  for (const name of ['Pasta china', 'Pasta oriental', 'Pasta oriental con gambas']) expect([name, ...inKitchens(name, ['China', 'Japonesa', 'Tailandesa', 'Bar'])]).toEqual([name, '', '', '', '']);
  for (const name of ['Pasta', 'Pasta con gambas', 'Pasta con mayonesa japonesa']) expect([name, ...inKitchens(name, ['China', 'Bar', 'Italiana'])]).toEqual([name, 'Pasta', 'Pasta', 'Pasta']);
});

test('familias de nombres extranjeros corrientes', () => {
  for (const [name, family] of [['Paneer tikka masala', 'Curry'], ['Panang curry', 'Curry'], ['Kimchi ramen', 'Ramen'], ['Ravioli di zucca', 'Pasta'], ['Tortelli di zucca', 'Pasta'], ['Pinsa', 'Pizzas'], ['Pinsa romana', 'Pizzas'], ['Ebi roll', 'Sushi'], ['Tiger roll', 'Sushi'], ['Volcano roll', 'Sushi']] as const) expect([name, ...inKitchens(name, ['Bar', 'Italiana'])]).toEqual([name, family, family]);
  expect(inKitchens('Quattro formaggi', ['Pizzería', 'Bar'])).toEqual(['Pizzas', '']);
});

