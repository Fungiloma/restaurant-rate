import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { bestByPlace, currentFamily, dishes, familiesIn, searchDishes } from '../src/dishes.ts';
import { plain } from '../src/families.ts';
import { spellings } from '../src/foods.ts';
import { proper } from '../src/typos.ts';
import { CATEGORIES } from '../shared/visit.ts';
import { bestAndWorst, fmt, fmtDelta, groupBy, norm, places, tone } from '../src/lib.ts';
import { ALIMENTOS, CRUCES } from './alimentos.ts';
import { CARTAS } from './cartas.ts';
import { GRAFIAS } from './grafias.ts';
import { INOCUAS, NUCLEOS } from './inocuas.ts';
import { NUEVOS } from './nuevos.ts';
import { PLATOS } from './platos.ts';
import { TANDAS } from './tandas.ts';

const plate = (name: string, scores: Record<string, number>, o: Partial<Plate> = {}): Plate => ({ id: name + Math.random(), name, scores, skipped: [], ...o });
const visit = (restaurant: string, o: Partial<Visit>) => ({ id: restaurant + Math.random(), restaurant, category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: ['a', 'b'], mainShared: true, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '', score: 5, version: 1, ...o }) as unknown as Visit;
const data = (...visits: Visit[]) => ({ visits, people: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }] }) as unknown as GroupData;
/** Una carta: cada plato en un sitio, para buscar en ella. La nota baja con el orden. */
const menu = (...names: string[]) => dishes(data(...names.map((n, i) => visit(`R${i}`, { starters: [plate(n, { a: 10 - i / 50, b: 10 - i / 50 })] }))));
const find = (all: ReturnType<typeof menu>, q: string) => { const { hits, also } = searchDishes(all, q); return [...hits, ...also].map((d) => d.name); };
const one = (name: string, category = 'Bar') => dishes(data(visit('X', { category, mains: [plate(name, { a: 7, b: 7 })] })))[0]?.families;

test('cada plato va a su familia, lo escriba cada uno como lo escriba', () => {
  const cases: [string, string[]][] = [['Cheeseburger', ['Hamburguesas']], ['Smash La Preferida', ['Hamburguesas']], ['Ternera 🍔', ['Hamburguesas']], ['Hamburguesa curry/pollo', ['Hamburguesas']], ['Tiramisu', ['Tiramisú']], ['Tarta queso', ['Tarta de queso']], ['Tarta de la abuela', ['Otras tartas']], ['Croquetón de jamón', ['Croquetas']],
    ['Espaguetis a la chabonara', ['Carbonara', 'Pasta']], ['Pizza carbonara', ['Pizzas']], ['Paella valenciana', ['Arroces y fideuás']], ['Arroz con leche', []], ['Mortadella con pizza', []], ['Costillas', ['Costillas']], ['Paella de costilla', ['Arroces y fideuás']], ['Croqueta de chuleta', ['Croquetas']], ['Zambiriñas', ['Vieiras y zamburiñas']], ['Bocata tortilla francesa', []]];
  for (const [name, families] of cases) expect([name, one(name)]).toEqual([name, families]);
});

test('los nombres de cartas reales van a la familia que diría una persona', () => {
  const cases = [...PLATOS, ...CARTAS, ...NUEVOS].flatMap(([families, names]) => names.split('|').map((name) => [name, families]));
  expect(new Set(cases.map(([n]) => n)).size).toBeGreaterThan(2200);
  expect(cases.map(([name]) => [name, one(name!)!.join(', ')])).toEqual(cases);
  // En una pizzería también son pasta, y no pizzas.
  for (const name of ['Spaguettis', 'Espaguettis', 'Spaguetti', 'Papardelle']) expect([name, one(name, 'Pizzería')]).toEqual([name, ['Pasta']]);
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
  expect(of('Bavette de ternera|Bavette de angus|Bavette a la brasa|Saquitos de hojaldre|Saquitos crujientes de langostinos|Saquitos de pasta filo|Nidos de patata|Nido de golondrina|Medallones de solomillo|Medallones de merluza|Crespelle de chocolate|Tallarines chinos|Lasaña de berenjena sin pasta')).toEqual(['']);
  expect(of('Lasaña de berenjena sin pasta|Lasaña sin pasta de calabacín', 'Pizzería')).toEqual(['']);
  for (const kind of ['China', 'Japonesa', 'Tailandesa', 'Sushi']) {
    expect([kind, of('Tallarines|Tallarines fritos con pollo|Wok de tallarines|Tallarines de arroz|Fideos|Fideos fritos|Noodles|Noodles con gambas|Saquitos', kind)]).toEqual([kind, ['']]);
    expect([kind, of('Pad thai|Tallarines pad thai', kind), of('Tallarines al curry|Fideos al curry|Noodles al curry', kind)]).toEqual([kind, ['Pad thai'], ['Curry']]);
  }
});

test('un nombre que en cada cocina es una cosa va a su familia, y en la duda a ninguna', () => {
  const cases: [kinds: string, families: string, names: string][] = [
    // Tallarines, fideos y vermicelli: solo son pasta en una italiana o si lo dice la salsa.
    ['Peruana|Otro|Bar|Vegetariana', '', 'Tallarines|Tallarines saltados|Tallarines fritos con ternera|Tallarines verdes|Tallarines con gambas|Fideos con almejas|Vermicelli|Vermicelli de arroz|Nidos de tallarines|Tallarines con salsa japonesa'],
    ['Italiana|Pizzería', '', 'Tallarines fritos con ternera|Tallarines con soja|Fideos chinos|Sopa de fideos'],
    ['Italiana|Pizzería', 'Pasta', 'Tallarines|Tallarines con gambas|Tallarines con verduras salteadas|Tallarines con setas fritas|Fideos|Vermicelli|Nidos de tallarines|Bavette|Bavette con gambas'],
    ['Peruana|Otro|Bar|Italiana', 'Pasta', 'Tallarines al pesto|Tallarines a la boloñesa|Tallarines cuatro quesos|Fideos a la boloñesa|Vermicelli alle vongole|Bavette al pesto|Bavette alle vongole|Bavettine'],
    // La bavette de una francesa es carne.
    ['Francesa|Bar|Otro', '', 'Bavette|Bavettes|Bavette a la chalota|Bavette con trufa'], ['Italiana', '', 'Bavette a la chalota|Bavette alla griglia|Bavette de ternera'],
    // Un harumaki es un rollito.
    ['Japonesa|Sushi|Bar', '', 'Harumaki|Haru maki|Haru-makis de verduras|Rollitos haru maki'], ['Japonesa|Bar', 'Sushi', 'Maki de atún|Futomaki'],
    ['Española|Bar|Italiana|Otro', 'Empanadas', 'Empanadillas|Empanadillas fritas|Empanadillas de atún fritas|Empanadillas de pisto y huevo frito|Empanadillas con verduras a la plancha'],
    ['Española|Bar|Italiana|Otro', 'Pasta', 'Raviolis fritos|Raviolis de ricotta con salvia frita|Raviolis de ricotta a la plancha|Raviolis con espárragos a la plancha'], ['Italiana|Pizzería', 'Pasta', 'Raviolis a la plancha'],
    ['China|Japonesa|Tailandesa', 'Gyozas y dumplings', 'Empanadillas fritas|Empanadillas de atún fritas|Raviolis fritos'], ['Bar|Italiana', 'Gyozas y dumplings', 'Empanadillas chinas fritas|Raviolis japoneses|Raviolis coreanos'],
    // A secas, en una pastelería son dulces; con apellido, lo de siempre.
    ['Pastelería', '', 'Macarrones|Pasta|Tigres|Quesadillas|Nidos'], ['Pastelería', 'Pasta', 'Macarrones con tomate|Pasta al pesto'], ['Turca|Griega', '', 'Nidos|Saquitos'], ['Brasileña', '', 'Pastel de queso'], ['Brasileña', 'Tarta de queso', 'Tarta de queso'],
    ['Francesa|Japonesa|Colombiana', '', 'Tortilla'], ['Francesa|Japonesa|Colombiana|Bar', 'Tortilla de patata', 'Tortilla de patata|Tortilla española|Pincho de tortilla'], ['Bar', 'Tortilla de patata', 'Tortilla'],
  ];
  const found = cases.flatMap(([kinds, families, names]) => kinds.split('|').flatMap((k) => names.split('|').map((n) => [k, n, families, one(n, k)!.join(', ')])));
  expect(found.filter(([, , families, is]) => is !== families)).toEqual([]);
});

test('en una hamburguesería o una pizzería, ni un artículo ni un ingrediente suelto dicen que sea otro plato', () => {
  const houses = [['Hamburguesería', 'Hamburguesas'], ['Pizzería', 'Pizzas']] as const;
  const own = 'La Teriyaki|La Cochinillo|La Frita|La Raclette|La Berenjena|Melanzane|Alcachofas|Salchicha|Berenjena|Huevo|Teriyaki|Raclette|Provolone|Verduras|Merluza|La Brisket|El Campero|La Milanesa|La Secreto|La Kebab|La Costilla|La Nachos|La Doble Teriyaki|Berenjena y queso|Bacon y guacamole|Salchicha picante|La Raclette de Pepe|La Frita cubana';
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
    ['Bar','','Tacos de pescado|Taco de atún|Tacos de salmón marinado|Tacos de queso manchego|Tacos de solomillo'],['Bar','Tacos','Tacos de pescado estilo Baja|Tacos|Tacos de cochinita'],['Mexicana','Tacos','Tacos de pescado|Taco de atún|Tacos de queso'],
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

test('una palabra abre la familia solo si la nombra; si es más concreta, busca lo escrito', () => {
  const all = menu(...PLATOS.flatMap(([, names]) => names.split('|')));
  for (const [q, is, not] of [
    ['carbonara', /carbonara/i, 'Lasaña de carne'], ['paella', /paella/i, 'Arroz negro'], ['solomillo', /solomillo/i, 'Chuletón'], ['calamares', /calamar|chipir|rabas|puntill/i, 'Gambas al ajillo'], ['alcachofas', /alcachofa/i, 'Setas ostra'],
    ['hamburguesa', /burger|smash|hamburguesa/i, 'La Torre'], ['tarta de queso', /(tarta|pastel).* quesos?|cheesecake|tarta queso/i, 'Tarta de zanahoria con crema de queso'],
  ] as const) {
    const hits = find(all, q);
    expect(hits.length, q).toBeGreaterThan(1);
    expect([q, hits.filter((n) => !is.test(n))]).toEqual([q, []]);
    expect(hits, q).not.toContain(not);
  }
  expect(find(all, 'burger')).toEqual(expect.arrayContaining(['Cheeseburger', 'Doble smash', 'Hamburguesa vegana']));
  expect(find(all, 'pasta')).toEqual(expect.arrayContaining(['Spaghetti', 'Lasaña de carne']));
  expect(find(all, 'pasta')).not.toContain('Pizza carbonara');
  expect(find(all, 'arroz')).not.toContain('Croquetas de risotto');
  expect(find(all, 'tartas')).toEqual(expect.arrayContaining(['Tarta de queso', 'Carrot cake']));
  // El nombre completo encuentra siempre su plato.
  for (const n of ['Pasta de té', 'Arroz con leche', 'Merluza empanada', 'Ternera con salsa de ostras', 'Huevos con puntilla', 'Helado de tarta de queso', 'Mortadella con pizza']) expect(find(all, n)).toContain(n);
  expect(find(all, 'la').length).toBeGreaterThan(0);
  expect(find(all, '!!')).toEqual([]);
});

test('primero sale lo que es de lo buscado y después lo que solo lo lleva escrito', () => {
  // De mejor a peor nota: por nota sola, lo que acompaña iría delante.
  const all = menu('Arroz con leche', 'Pastel de pescado', 'Ternera con salsa de ostras', 'Merluza empanada', 'Jamoncitos de pollo', 'Brownie con helado', 'Tarta de zanahoria con crema de queso', 'Tarta de choclo', 'Paella', 'Tarta de queso', 'Cheesecake', 'Tarta de chocolate', 'Ostras', 'Empanada', 'Jamón ibérico', 'Helado');
  for (const [q, names] of [
    ['arroz', ['Paella', 'Arroz con leche']], ['paella', ['Paella']], ['ostras', ['Ostras', 'Ternera con salsa de ostras']], ['empanada', ['Empanada', 'Merluza empanada']], ['jamón', ['Jamón ibérico']], ['helado', ['Helado', 'Brownie con helado']],
    ['tarta de queso', ['Tarta de queso', 'Cheesecake']], ['merluza empanada', ['Merluza empanada']], ['arroz con leche', ['Arroz con leche']],
  ] as const) expect([q, find(all, q)]).toEqual([q, names]);
  expect(find(all, 'pastel')).toContain('Pastel de pescado');
  expect(find(all, 'pastel')[0]).not.toBe('Pastel de pescado');
});

test('lo buscado y lo que solo lo lleva escrito van aparte, cada lista por nota', () => {
  const { hits, also } = searchDishes(menu('Arroz con leche', 'Arroz negro', 'Croquetas con arroz', 'Paella'), 'arroz');
  expect([hits.map((d) => d.name), also.map((d) => d.name)]).toEqual([['Arroz negro', 'Paella'], ['Arroz con leche', 'Croquetas con arroz']]);
  for (const list of [hits, also]) expect(list.map((d) => d.score)).toEqual(list.map((d) => d.score).sort((a, b) => b - a));
});

test('el nombre exacto y el de cada botón van al ranking, y una palabra entera no trae las que empiezan igual', () => {
  const names = ['Arroz negro con leche de coco', 'Arroz con leche', 'Tarta de queso', 'Tarta de puerros', 'Tartar de atún', 'Pan con tomate', 'Pan', 'Panceta', 'Té verde', 'Ternera asada', 'Calamares', 'Calamares fritos', 'Gyozas', 'Dim sum', 'Jamón ibérico', 'Cecina', 'Chuletón', 'Picaña', 'Jamoncitos de pollo'];
  const all = menu(...names), search = (q: string) => { const { hits, also } = searchDishes(all, q); return [hits, also].map((l) => l.map((d) => d.name)); };
  for (const n of names) expect([n, search(n)[0]!.includes(n)]).toEqual([n, true]);
  expect(search('tarta')).toEqual([['Tarta de queso'], ['Tarta de puerros']]);
  expect(search('pan')).toEqual([['Pan con tomate', 'Pan'], []]);
  expect(search('te')).toEqual([['Té verde'], []]);
  expect(search('calamares')).toEqual([['Calamares', 'Calamares fritos'], []]);
  for (const [q, name] of [['tart', 'Tartar de atún'], ['panc', 'Panceta'], ['ter', 'Ternera asada'], ['t', 'Té verde']] as const) expect(search(q).flat()).toContain(name);
  expect(search('gyozas y dumplings')).toEqual([['Gyozas', 'Dim sum'], []]);
  expect(search('jamón y cecina')).toEqual([['Jamón ibérico', 'Cecina'], []]);
  expect(search('Chuletón y carnes a la brasa')).toEqual([['Chuletón', 'Picaña'], []]);
  // Cada botón encuentra justo lo suyo.
  const card = menu(...PLATOS.flatMap(([, n]) => n.split('|')));
  for (const label of new Set(card.flatMap((d) => d.families))) expect([label, searchDishes(card, label).hits.map((d) => d.name).sort()]).toEqual([label, card.filter((d) => d.families.includes(label)).map((d) => d.name).sort()]);
});

test('presa, karaage y rigatoni se reconocen aunque se escriban de otra manera', () => {
  for (const [name, families] of [['Presa de angus', ['Chuletón y carnes a la brasa']], ['Tori no karaage', ['Pollo rebozado']], ['Rigotonni a la carbonara', ['Carbonara', 'Pasta']], ['Presa de pato', []]] as const) expect([name, one(name)]).toEqual([name, families]);
  expect(one('Provola', 'Pizzería')).toEqual(['Pizzas']);
});

test('a medio escribir, con cantidades o con un emoji también se encuentra', () => {
  const all = menu('Spaghetti', 'Tarta de chocolate', 'Cheesecake', 'Pizza margarita', 'Mini hamburguesas', 'Trío de quesos', 'Plato combinado', 'Cazuela de fabes', 'Media ración de oreja', 'Tapa de callos', 'Sorpresa 🍰', 'Croquetas de jamón', 'Mollete con jamón y pizza');
  for (const [q, name] of [['spag', 'Spaghetti'], ['tarta de choc', 'Tarta de chocolate'], ['cheesec', 'Cheesecake'], ['tarta d', 'Tarta de chocolate'], ['mini', 'Mini hamburguesas'], ['trío', 'Trío de quesos'], ['plato', 'Plato combinado'], ['cazuela', 'Cazuela de fabes'],
    ['ración', 'Media ración de oreja'], ['media', 'Media ración de oreja'], ['tapa', 'Tapa de callos'], ['🍰', 'Sorpresa 🍰'], ['ración de croquetas', 'Croquetas de jamón'], ['pizza jamón', 'Mollete con jamón y pizza']] as const) expect([q, find(all, q)]).toEqual([q, [name]]);
  expect(find(all, 'pizza d')).toEqual(['Pizza margarita', 'Mollete con jamón y pizza']);
});

test('cualquier principio de un nombre, desde dos letras, encuentra su plato', () => {
  // Una de cada cinco de las dos cartas y algunas escrituras raras.
  const names = [...[...PLATOS, ...CARTAS].flatMap(([, n]) => n.split('|')).filter((_, i) => i % 5 === 0).slice(0, 292), 'Ensalada «La Buena» (para 2)', '1/2 ración de callos', 'Ternera 🍔🍟', 'Huevo a 65°', 'All’arrabbiata', 'Coca-Cola®', 'Pan   con  tomate', 'De la huerta'];
  const all = menu(...names), lost: string[] = [];
  expect(names).toHaveLength(300);
  const starts = new Map<string, string[]>();
  for (const n of names) for (let i = 2; i <= n.length; i++) starts.set(n.slice(0, i), [...(starts.get(n.slice(0, i)) ?? []), n]);
  // «Pan» ya es una palabra entera de otro plato: no trae «Panceta».
  const written = new Set(names.flatMap((n) => norm(n).split(/[^\p{L}\p{N}]+/u)).flatMap((w) => [w, `${w}s`, w.replace(/s$/, '')]));
  for (const [q, from] of starts) if (!written.has(norm(q).split(/[^\p{L}\p{N}]+/u).at(-1)!)) { const hits = new Set(find(all, q)); lost.push(...from.filter((n) => !hits.has(n)).map((n) => `${n}: ${q}`)); }
  expect(lost).toEqual([]);
}, 30_000);

test('«croketas» encuentra las croquetas y «ribs», las costillas', () => {
  const all = menu('Croquetas de jamón', 'Costillas BBQ', 'Croissant', 'Alitas', 'Rib eye', 'Kroketas de setas');
  for (const q of ['croketas', 'kroketas', 'crocketas', 'cocretas', 'croke']) expect([q, searchDishes(all, q).hits.map((d) => d.name)]).toEqual([q, ['Croquetas de jamón', 'Kroketas de setas']]);
  expect(searchDishes(all, 'ribs').hits.map((d) => d.name)).toEqual(['Costillas BBQ']);
  expect(searchDishes(all, 'wings').hits.map((d) => d.name)).toEqual(['Alitas']);
});

test('buscar no distingue singular y plural ni las palabras vacías', () => {
  const all = menu('Tortilla de patata', 'Tortilla española', 'Tortilla francesa', 'Alcachofa a la brasa', 'Tarta de queso', 'Hamburguesa pollo', 'Tarta chocolate', 'Repollo', 'Txuletón', 'Spaghetti');
  for (const [q, names] of [['tortilla de patatas', ['Tortilla de patata', 'Tortilla española']], ['alcachofas', ['Alcachofa a la brasa']], ['tartas', ['Tarta de queso', 'Tarta chocolate']], ['hamburguesa de pollo', ['Hamburguesa pollo']], ['tarta de chocolate', ['Tarta chocolate']], ['pollo', ['Hamburguesa pollo']], ['chuletones', ['Txuletón']], ['espaguetis', ['Spaghetti']], ['papas', ['Tortilla de patata']], ['pastel de queso', ['Tarta de queso']], ['alcach', ['Alcachofa a la brasa']]] as const) expect([q, find(all, q)]).toEqual([q, names]);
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
  expect(searchDishes(all, 'ramen')).toEqual({ hits: [], also: [] });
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

test('cualquiera de los nombres del botón de una familia la abre, y lo que solo lo lleva escrito va debajo y sin puesto', () => {
  const all = menu('Croquetas de jamón', 'Arroz con gambas', 'Pizza de cecina', 'Pasta con langostinos', 'Bocadillo de calamares', 'Jamón ibérico', 'Cecina de León', 'Gambas al ajillo', 'Langostinos cocidos', 'Calamares a la romana', 'Chipirones', 'Vieiras', 'Zamburiñas', 'Brownie', 'Coulant', 'Chuletón', 'Solomillo', 'Gyozas', 'Dim sum', 'Paella', 'Fideuá', 'Arroz negro');
  const search = (q: string) => { const { hits, also } = searchDishes(all, q); return [hits, also].map((l) => l.map((d) => d.name)); };
  // Sale de los propios botones: cada nombre de cada uno, en singular y en plural.
  const labels = [...new Set(menu(...PLATOS.flatMap(([, n]) => n.split('|'))).flatMap((d) => d.families))].filter((l) => l.includes(' y '));
  expect(labels.length).toBeGreaterThan(6);
  for (const label of labels) for (const name of label.split(' y ')) {
    const one = name.split(' ').map((w) => w.replace(/([nrlz])es$/, '$1').replace(/arroc$/i, 'arroz').replace(/([aeiougt])s$/, '$1')).join(' '), many = name.split(' ').map((w) => (/[aeiouáéíóú]$/.test(w) && w.length > 2 ? `${w}s` : w)).join(' ');
    const own = all.filter((d) => d.families.includes(label)).map((d) => d.name);
    expect(own.length, label).toBeGreaterThan(1);
    for (const q of [name, one, many, norm(one)]) expect([q, search(q)[0]]).toEqual([q, own]);
  }
  expect(search('jamón')).toEqual([['Jamón ibérico', 'Cecina de León'], ['Croquetas de jamón']]);
  expect(search('gambas')).toEqual([['Gambas al ajillo', 'Langostinos cocidos'], ['Arroz con gambas']]);
  expect(search('calamares')).toEqual([['Calamares a la romana', 'Chipirones'], ['Bocadillo de calamares']]);
  expect(search('cecina')).toEqual([['Jamón ibérico', 'Cecina de León'], ['Pizza de cecina']]);
  // Lo más concreto se busca tal cual.
  for (const [q, name] of [['solomillo', 'Solomillo'], ['paella', 'Paella'], ['dim sum', 'Dim sum'], ['jamón ibérico', 'Jamón ibérico'], ['gambas al ajillo', 'Gambas al ajillo']] as const) expect([q, search(q)[0]]).toEqual([q, [name]]);
  // Si no hay ninguno de la familia, lo demás tampoco compite.
  expect(searchDishes(menu('Croquetas de jamón', 'Paella'), 'jamón')).toMatchObject({ hits: [], also: [{ name: 'Croquetas de jamón' }] });
});

test('lo escrito puede repartirse entre el plato y el restaurante, sin cambiar lo que ya sale por el plato', () => {
  const at = (restaurant: string, ...names: string[]) => visit(restaurant, { starters: names.map((n, i) => plate(n, { a: 9 - i, b: 9 - i })) });
  const all = dishes(data(at('Casa Pepe', 'Croquetas de jamón', 'Cheeseburger', 'Tarta de queso'), at('Museo del Jamón', 'Croquetas de pollo', 'Croquetas de jamón', 'Jamón ibérico'), at('La Buena', 'Croquetas de setas', 'Pan')));
  const search = (q: string) => { const { hits, also } = searchDishes(all, q), show = (l: typeof hits) => l.map((d) => `${d.name}, ${d.visit.restaurant}`).sort(); return [show(hits), show(also)]; };
  const pepe = 'Croquetas de jamón, Casa Pepe', museum = 'Croquetas de jamón, Museo del Jamón';
  for (const q of ['croquetas pepe', 'pepe croquetas', 'croquetas de casa pepe', 'Croketas en Casa Pépe', 'croquetas jamon pepe', 'croquetas pep', 'ración de croquetas pepe']) expect([q, search(q)]).toEqual([q, [[pepe], []]]);
  expect(search('hamburguesa casa pepe')).toEqual([['Cheeseburger, Casa Pepe'], []]);
  // Se quita lo menos posible: «jamón» es del plato si puede serlo.
  expect(search('croquetas de jamón museo')).toEqual([[museum], []]);
  // Una búsqueda que ya encuentra platos da el mismo ranking que sin restaurantes.
  expect(search('croquetas de jamón')).toEqual([[pepe, museum], ['Croquetas de pollo, Museo del Jamón']]);
  for (const q of ['croquetas', 'jamón', 'pan', 'tarta de queso']) expect([q, search(q)[1]!.filter((n) => !/jam/i.test(n))]).toEqual([q, []]);
  // Solo el restaurante no es un plato.
  for (const q of ['pepe', 'casa pepe', 'ramen pepe', 'croquetas luis']) expect([q, search(q)]).toEqual([q, [[], []]]);
});

test('las erratas corrientes de lo más buscado encuentran y agrupan igual', () => {
  for (const [bad, good] of [['hamburgesa', 'Hamburguesa'], ['Amburguesas', 'Hamburguesa'], ['amburgesa', 'Hamburguesa'], ['hanburguesa', 'Hamburguesa'], ['lassaña', 'Lasaña'], ['gyosas', 'Gyozas'], ['guiozas', 'Gyozas'], ['guiosa', 'Gyozas'], ['wan tun', 'Wonton'], ['wantún', 'Wonton'], ['wan tan', 'Wonton'], ['won tons', 'Wonton']] as const) {
    expect([bad, one(bad), one(`${bad} de pollo`)]).toEqual([bad, one(good), one(`${good} de pollo`)]);
    for (const [dish, q] of [[good, bad], [bad, good]] as const) expect([q, searchDishes(menu(`${dish} de pollo`, 'Mango lassi', 'Won Kee', 'Pan'), q).hits.map((d) => d.name)]).toEqual([q, [`${dish} de pollo`]]);
    // Tampoco se pierde mientras se escribe.
    for (let i = 4; i <= bad.length; i++) expect([bad.slice(0, i), searchDishes(menu(good, bad), bad.slice(0, i)).hits.map((d) => d.name)]).toEqual([bad.slice(0, i), [good, bad]]);
  }
});

test('los nombres que solo tiene una pizza lo son también como principal en una italiana', () => {
  for (const n of 'Margherita|Margarita|La Margherita|Margherita con burrata|Diavola|Quattro stagioni|Cuatro estaciones|4 estaciones|Capricciosa|Caprichosa|Hawaiana|Bufalina|Pepperoni|Prosciutto e funghi|Tonno e cipolla'.split('|')) expect([n, one(n, 'Italiana'), one(n, 'Pizzería')]).toEqual([n, ['Pizzas'], ['Pizzas']]);
  for (const n of 'Amatriciana|Carbonara|Marinara|Napolitana|Cuatro quesos|Quattro formaggi|Pollo alla diavola|Margherita de pollo|La Torre|Bolognese'.split('|')) expect([n, one(n, 'Italiana')!.includes('Pizzas')]).toEqual([n, false]);
  // En otra cocina, o de entrante, no se sabe.
  expect(one('Margarita', 'Mexicana')).toEqual([]);
  expect(dishes(data(visit('X', { category: 'Italiana', starters: [plate('Capricciosa', { a: 7, b: 7 })] })))[0]!.families).toEqual([]);
});

/** Una carta con la cocina de cada sitio. */
const carta = (...plates: [name: string, category?: string][]) => dishes(data(...plates.map(([n, category = 'Bar'], i) => visit(`R${i}`, { category, starters: [plate(n, { a: 10 - i / 50, b: 10 - i / 50 })] }))));
const split = (all: ReturnType<typeof menu>, q: string) => { const { hits, also } = searchDishes(all, q); return [hits, also].map((l) => l.map((d) => d.name)); };

test('al buscar un plato sin familia, llevan puesto los que empiezan por él y los demás van debajo', () => {
  const all = menu('Tacos de solomillo', 'Nachos con guacamole', 'Solomillo de ternera', 'Guacamole', 'Brocheta de solomillo', 'Solomillo ibérico', 'Solomillo al whisky', 'Pan con tomate rosa', 'Tostada de sobrasada', 'Pollo con setas');
  const loin = [['Solomillo de ternera', 'Brocheta de solomillo', 'Solomillo ibérico', 'Solomillo al whisky'], ['Tacos de solomillo']];
  // Letra a letra no cambia de sitio nada.
  for (let n = 3; n <= 'solomillo'.length; n++) expect([n, split(all, 'solomillo'.slice(0, n))]).toEqual([n, loin]);
  for (const q of ['Solomillos', 'solomillo de', 'media ración de solomillo', 'solomilo']) expect([q, split(all, q)]).toEqual([q, loin]);
  for (let n = 2; n <= 'guacamole'.length; n++) expect([n, split(all, 'guacamole'.slice(0, n))]).toEqual([n, [['Guacamole'], ['Nachos con guacamole']]]);
  for (const q of ['solomillo d', 'solomillo de t', 'solomillo de ternera', 'solomillo ternera']) expect([q, split(all, q)[0]![0], split(all, q)[0]!.includes('Tacos de solomillo')]).toEqual([q, 'Solomillo de ternera', false]);
  // Si ninguno empieza así, como siempre.
  expect(split(all, 'setas')).toEqual([['Pollo con setas'], []]);
  // También si parte de lo escrito es el restaurante: los de cada sitio compiten entre todos.
  const at = (r: string, n: string, score: number) => visit(r, { starters: [plate(n, { a: score, b: score })] });
  expect(split(dishes(data(at('Casa Pepe', 'Tacos de solomillo', 9), at('Bar Pepe', 'Solomillo', 6))), 'solomillo pepe')).toEqual([['Solomillo'], ['Tacos de solomillo']]);
});

test('las erratas corrientes se encuentran al terminar la palabra, se dice qué se enseña, y si hay algo que empieza así no se corrige nada', () => {
  const all = carta(['Croquetas de jamón'], ['Tortilla'], ['Pizza margarita'], ['Paella'], ['Hummus'], ['Ceviche'], ['Patatas bravas'], ['Torrija'], ['Macarrones con tomate'], ['Macarons de pistacho', 'Pastelería'], ['Solomillo'], ['Ensaladilla rusa'], ['Huevos rotos']);
  for (const [q, name] of Object.entries({ croqetas: 'Croquetas de jamón', tortila: 'Tortilla', piza: 'Pizza margarita', paela: 'Paella', humus: 'Hummus', cebiche: 'Ceviche', 'patatas brabas': 'Patatas bravas', torija: 'Torrija', macarones: 'Macarrones con tomate', macarons: 'Macarons de pistacho', solomilo: 'Solomillo', ensaldilla: 'Ensaladilla rusa', 'uevos rotos': 'Huevos rotos', 'croqetas r0': 'Croquetas de jamón', tortiya: 'Tortilla', crocretas: 'Croquetas de jamón' })) expect([q, find(all, q)]).toEqual([q, [name]]);
  for (const [q, as] of Object.entries({ croqetas: 'croquetas', 'croqetas JAMON': 'croquetas jamón', solomilo: 'solomillo', crocretas: 'croquetas', croquetas: undefined, croketas: undefined, jamon: undefined, cebi: undefined, zzzz: undefined })) expect([q, searchDishes(all, q).as]).toEqual([q, as]);
  expect(searchDishes(menu('Lasaña'), 'lazaña')).toEqual({ hits: [], also: [] });
  expect(searchDishes(menu('Bacalao al pil pil'), 'bacalo')).toMatchObject({ as: 'bacalao', hits: [{ name: 'Bacalao al pil pil' }] });
  // Lo que alguien escribió mal en su plato se encuentra también a medias.
  expect(find(menu('Espaguettis', 'Croqetas'), 'espaguett')).toEqual(['Espaguettis']);
  expect(find(menu('Pizarra de quesos', 'Pizza'), 'piza')).toEqual(['Pizarra de quesos']);
  for (const q of ['zzz', 'castila', 'x', 'de']) expect([q, find(menu('Costillas', 'Pizza'), q)]).toEqual([q, []]);
});

test('un plato escrito con una errata va a su familia, y ninguna palabra bien escrita se toca', () => {
  for (const [name, families] of Object.entries({ 'Croqetas de jamón': 'Croquetas', Tortila: 'Tortilla de patata', 'Piza barbacoa': 'Pizzas', 'Paela mixta': 'Arroces y fideuás', Humus: 'Hummus', 'Patatas brabas': 'Patatas bravas', Torija: 'Torrija', 'Macarones con tomate': 'Pasta', Macarones: 'Pasta', 'Solomilo al whisky': 'Chuletón y carnes a la brasa', Ensaldilla: 'Ensaladilla' })) expect([name, one(name)]).toEqual([name, [families]]);
  // Los macarons no son pasta, tampoco con una erre y en plural.
  for (const [name, kind] of [['Macarons', 'Bar'], ['Macarones', 'Pastelería'], ['Macarones', 'Cafetería'], ['Macarones de pistacho', 'Bar'], ['Macarones de colores', 'Bar'], ['Surtido de macarones', 'Bar'], ['Macarones franceses', 'Bar'], ['Polo de limón', 'Bar'], ['Castilla y León', 'Bar']] as const) expect([name, kind, one(name, kind)]).toEqual([name, kind, []]);
  const known = new Set([...PLATOS, ...CARTAS, ...NUEVOS, ...TANDAS].flatMap(([, n]) => norm(n).split(/[^\p{L}\p{N}]+/u)));
  expect([...known].filter((w) => proper(w) !== w).sort()).toEqual(['espagueti', 'espaguettis', 'humus', 'risoto']);
});

test('«lasaña» y «lasagna», y «ñoquis» y «gnocchi», se encuentran entre sí', () => {
  const all = menu('Lasaña de carne', 'Lasagna boloñesa', 'Lasagne verde', 'Gnocchi al pesto', 'Ñoquis de patata', 'Noodles', 'Pasta alle noci');
  for (const q of ['lasaña', 'lasagna', 'lasagne', 'lasañas', 'lasag', 'lassagna']) expect([q, find(all, q)]).toEqual([q, ['Lasaña de carne', 'Lasagna boloñesa', 'Lasagne verde']]);
  for (const q of ['ñoquis', 'ñoqui', 'gnocchi', 'gnocch', 'gnoc', 'gnochi', 'noquis']) expect([q, find(all, q)]).toEqual([q, ['Gnocchi al pesto', 'Ñoquis de patata']]);
  expect([find(all, 'noo'), find(all, 'noci')]).toEqual([['Noodles'], ['Pasta alle noci']]);
});

test('en una mexicana, los tacos son tacos sean de lo que sean', () => {
  for (const n of ['Tacos de rajas', 'Tacos de canasta', 'Tacos de alambre', 'Tacos de asada', 'Tacos de lengua', 'Taco', 'Quesabirria', 'Quesabirrias', '3 tacos de canasta']) expect([n, one(n, 'Mexicana')]).toEqual([n, ['Tacos']]);
  for (const n of ['Tacos de chocolate', 'Tacos de helado']) expect([n, one(n, 'Mexicana')]).toEqual([n, []]);
  for (const n of ['Tacos de atún', 'Tacos de ternera asada']) expect([n, one(n)]).toEqual([n, []]);
});

test('«Jamón y embutidos»: las tablas, los surtidos y lo curado; lo cocinado, no', () => {
  const cured = 'Tabla de embutidos|Tabla de ibéricos|Tabla ibérica de embutidos|Embutidos|Embutido ibérico|Surtido de embutidos|Surtido de ibéricos|Surtido ibérico|Selección de ibéricos|Ibéricos|Plato de ibéricos|Embutidos de la tierra|Embutidos de León|Tabla de chorizo ibérico y salchichón|Chorizo ibérico|Chorizo ibérico de bellota|Chorizo de bellota|Chorizo curado|Salchichón|Salchichón ibérico|Fuet|Sobrasada|Lomo embuchado|Caña de lomo|Cecina de León|Jamón ibérico';
  const not = 'Chorizo|Chorizo a la sidra|Chorizo criollo|Chorizo al vino|Chorizos ibéricos al vino|Chorizo ibérico a la brasa|Chorizo ibérico con huevos rotos|Huevos con chorizo|Chorizo vegano|Embutidos a la brasa|Embutidos veganos|Ibérico|Lomo ibérico|Longaniza|Longaniza a la plancha|Salchichas|Tabla de quesos';
  for (const kind of ['Bar', 'Española', 'Otro']) {
    expect(cured.split('|').filter((n) => one(n, kind)!.join() !== 'Jamón y embutidos')).toEqual([]);
    expect(not.split('|').filter((n) => one(n, kind)!.includes('Jamón y embutidos'))).toEqual([]);
  }
  // En una pizzería, un ingrediente sigue siendo el nombre de una pizza.
  for (const n of ['Chorizo ibérico', 'Salami', 'Sobrasada']) expect([n, one(n, 'Pizzería')]).toEqual([n, ['Pizzas']]);
  const all = menu('Jamón ibérico', 'Cecina de León', 'Embutidos', 'Chorizo ibérico', 'Croquetas de jamón');
  for (const q of ['cecina', 'jamón', 'embutido', 'embutidos', 'Jamón y embutidos', 'jamón y cecina']) expect([q, split(all, q)[0]]).toEqual([q, ['Jamón ibérico', 'Cecina de León', 'Embutidos', 'Chorizo ibérico']]);
  expect([currentFamily('Jamón y cecina'), currentFamily('Jamón y embutidos')]).toEqual(['Jamón y embutidos', 'Jamón y embutidos']);
});

test('una palabra bien escrita que no está en el grupo no enseña otra cosa, ni entera ni a medias', () => {
  for (const [q, other] of [['vaca', 'Bacalao'], ['boniato', 'Bonito'], ['langosta', 'Langostinos'], ['anguila', 'Angulas'], ['quesada', 'Quesadillas'], ['mole', 'Mollejas'], ['brioche', 'Brocheta'], ['polo', 'Pollo'], ['copa', 'Coppa'], ['macarons', 'Macarrones']] as const) {
    const all = menu(other);
    for (let i = 3; i <= q.length; i++) if (!norm(other).startsWith(q.slice(0, i))) expect([q.slice(0, i), searchDishes(all, q.slice(0, i))]).toEqual([q.slice(0, i), { hits: [], also: [] }]);
  }
  // Todas las palabras que se conocen, y todas las de las listas, enteras y a medio escribir: lo único que se corrige son otras grafías de lo mismo.
  const lists = [...PLATOS, ...CARTAS, ...NUEVOS, ...TANDAS].map(([, n]) => n).concat(Object.values(ALIMENTOS), INOCUAS, NUCLEOS.map(([n]) => n), ['foods', 'families'].map((f) => readFileSync(new URL(`../src/${f}.ts`, import.meta.url), 'utf8').replace(/^\s*(\/\/|\/\*\*| \*).*$/gm, '').replace(/\\[a-z]/g, ' ')));
  const words = new Set(lists.flatMap((n) => norm(n).split(/[^\p{L}\p{N}]+/u))), changed = new Map<string, string>();
  expect(words.size).toBeGreaterThan(2800);
  for (const w of words) for (let i = 3; i <= w.length; i++) { const q = w.slice(0, i), is = proper(q); if (!is.startsWith(q)) changed.set(q, is); }
  expect(Object.fromEntries(changed)).toEqual({ entrecott: 'entrecot', entrecotte: 'entrecot', piza: 'pizza', espaguetti: 'espaguetis', espaguettis: 'espaguetis', risoto: 'risotto', humus: 'hummus', cebiche: 'ceviche' });
});

test('«Coppa» es embutido si lo dice o si es un entrante que se llama solo así, y un postre no lo es nunca', () => {
  const as = (course: 'starters' | 'mains' | 'desserts', name: string, category = 'Italiana') => dishes(data(visit('X', { category, [course]: [plate(name, { a: 7, b: 7 })] })))[0]!.families.join();
  const CURED = 'Jamón y embutidos', all = (names: string, course: Parameters<typeof as>[0], category?: string) => [...new Set(names.split('|').map((n) => as(course, n, category)))];
  for (const course of ['starters', 'mains', 'desserts'] as const) for (const kind of ['Italiana', 'Bar', 'Heladería']) expect([course, kind, all('Coppa gelato|Coppa pistacho|Coppa mascarpone|Coppa tiramisú|Coppa stracciatella|Coppa amarena|Coppa della casa|Coppa del nonno', course, kind)]).toEqual([course, kind, ['']]);
  expect([as('starters', 'Coppa'), as('mains', 'Coppa'), as('desserts', 'Coppa')]).toEqual([CURED, '', '']);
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
  for (const n of 'Tabla ibérica de quesos|Paleta de cordero|Paleta ibérica asada|Paleta ibérica a baja temperatura|Paletas de helado|Vacío|Envasado al vacío|Carne vegetal a la brasa|Parrillada de verduras|Chocos de chocolate|Choco crispy'.split('|')) expect([n, one(n)]).toEqual([n, []]);
  const all = menu('Pad tai', 'Padthai de gambas', '½ ración de callos', 'Patatas');
  for (const q of ['pad', 'pad t', 'pad ta', 'pad tai', 'pad thai', 'padthai', 'padt', 'padth', 'phad thai']) expect([q, find(all, q)]).toEqual([q, ['Pad tai', 'Padthai de gambas']]);
  for (const q of ['½', '½ ración', '1/2 ración de callos', 'callos']) expect([q, find(all, q)]).toEqual([q, ['½ ración de callos']]);
});

test('con un «Arròs…» en el grupo, a medio escribir siguen saliendo los demás arroces', () => {
  const all = menu('Arròs negre', 'Arroz negro', 'Arroz con leche');
  expect(find(menu('Smash', 'Smashed potatoes'), 'smashe')).toEqual(['Smashed potatoes']);
  for (const q of ['arr', 'arro', 'arroz', 'arròs']) expect([q, find(all, q).sort()]).toEqual([q, ['Arroz con leche', 'Arroz negro', 'Arròs negre']]);
});

test('las dos grafías de un mismo plato se encuentran entre sí, enteras y al ir escribiéndolas, sin cambiar la familia de nada', () => {
  for (const forms of ['Entrecot|Entrecote|Entrecots|Entrecôte|Entrecotte|Entrecôtes', 'Margarita|Margherita', 'Cuscús|Couscous', 'Musaka|Moussaka', 'Cruasán|Croissant|Cruasanes|Croissants', 'Tajín|Tajine|Tagine', 'Crep|Crepe|Crepes|Crêpe', 'Pincho|Pintxo|Pintxos']) {
    const names = forms.split('|'), all = menu(...names.map((n) => `${n} de la casa`), 'Pan', 'Mousse de limón', 'Pintada asada', 'Cusco', 'Tagliatelle');
    for (const n of names) {
      expect([n, split(all, n)]).toEqual([n, [names.map((x) => `${x} de la casa`), []]]);
      for (let i = 3; i < n.length; i++) expect([n.slice(0, i), find(all, n.slice(0, i)).includes(`${n} de la casa`)]).toEqual([n.slice(0, i), true]);
    }
  }
  expect(find(menu('Couscous de cordero', 'Ceviche Cusco'), 'cusco')).toEqual(['Ceviche Cusco']);
  // Lo que aún se está escribiendo sigue sin confundirse.
  expect(split(menu('Smash', 'Con pan', 'Conejo'), 'cone')).toEqual([['Conejo'], []]);
  expect(split(menu('Smash', 'Smashed potatoes'), 'smashe')[0]).toEqual(['Smashed potatoes']);
});

test('lo curado, lo embuchado y lo crudo no es carne a la brasa, y lo que lleva al lado no cuenta', () => {
  const GRILL = 'Chuletón y carnes a la brasa';
  for (const n of 'Presa ibérica curada|Secreto ibérico curado|Pluma curada|Solomillo curado|Solomillo de cerdo curado|Lomo bajo curado|Lomo alto de vaca curado|Presa embuchada|Presa ibérica semicurada|Entrecot crudo|Solomillo en conserva|Picaña curada|Costillas curadas'.split('|')) expect([n, ['', 'Jamón y embutidos'].includes(one(n)!.join())]).toEqual([n, true]);
  for (const n of 'Solomillo al queso curado|Solomillo con queso curado|Solomillo relleno de queso curado|Secreto ibérico y queso curado|Entrecot con salsa de queso curado|Chuletón de vaca madurado|Chuletón ahumado|Solomillo ibérico'.split('|')) expect([n, one(n)]).toEqual([n, [GRILL]]);
  expect(['Costillas ahumadas', 'Mejillones en conserva', 'Lomo embuchado', 'Jamón curado', 'Jamón crudo', 'Vieira cruda'].map((n) => one(n)!.join())).toEqual(['Costillas', 'Mejillones', 'Jamón y embutidos', 'Jamón y embutidos', 'Jamón y embutidos', 'Vieiras y zamburiñas']);
});

test('un marisco hecho de otro no es de su familia', () => {
  const own: Record<string, string[]> = { 'Rabas|Raba|Calamares|Chipirones|Puntillitas|Chopitos|Rabas fritas': ['calamar', 'sepia'], 'Gambas|Langostinos|Gambones': ['gamba', 'langostino'], 'Mejillones|Tigres': ['mejillón'], 'Pulpo|Vieiras|Zamburiñas|Ostras': [] };
  const wrong = Object.entries(own).flatMap(([cores, fine]) => cores.split('|').flatMap((c) => ALIMENTOS.marisco.split('|').filter((f) => !fine.includes(f) && f !== 'surimi').map((f) => `${c} de ${f}`))).filter((n) => one(n)!.length);
  expect(wrong).toEqual([]);
  for (const [family, names] of [['Calamares y chipirones', 'Rabas de calamar|Calamares rellenos de gambas|Chipirones rellenos de marisco|Calamares en salsa de ostras|Calamares y gambas de Huelva'], ['Mejillones', 'Tigres de mejillón|Tigres de marisco|Mejillones con crema de cangrejo'], ['Gambas y langostinos', 'Gambas de Huelva|Langostinos con pulpo']] as const) for (const n of names.split('|')) expect([n, one(n)]).toEqual([n, [family]]);
});

test('lo que queda al quitar el restaurante tiene que decir algo', () => {
  const at = (restaurant: string, ...names: string[]) => visit(restaurant, { starters: names.map((n, i) => plate(n, { a: 9 - i, b: 9 - i })) });
  const all = dishes(data(at('O Pulpo', 'Pan de maíz', 'Media ración de callos', 'Tarta de la abuela', 'Tempura de verduras'), at('La Croqueta', 'Tarta de queso', 'Plato de cuchara'), at('Bar Uno', 'Pulpo a la gallega', 'Croquetas de jamón')));
  for (const q of ['ración de pulpo', 'media ración de pulpo', '½ ración de pulpo', 'tapa de pulpo', 'tapa pulpo', 'ración pulpo', '2 raciones de pulpo', 'ración del pulpo']) expect([q, split(all, q)]).toEqual([q, [['Pulpo a la gallega'], []]]);
  for (const q of ['plato de croquetas', 'ración de croqueta', 'plato de la croqueta']) expect([q, split(all, q)]).toEqual([q, [['Croquetas de jamón'], []]]);
  expect(split(all, 'ración de')[0]).toEqual(['Media ración de callos']);
  expect(split(menu('Pan de maíz', 'Flan'), 'ración de')).toEqual([[], []]);
  // Lo que sí dice algo se encuentra como antes.
  for (const [q, name] of [['tarta de o pulpo', 'Tarta de la abuela'], ['ración de callos pulpo', 'Media ración de callos'], ['pan pulpo', 'Pan de maíz']] as const) expect([q, split(all, q)[0]]).toEqual([q, [name]]);
  expect(find(all, 'tempura pulpo')).toContain('Tempura de verduras');
});

test('otros nombres que se quedaban sin familia', () => {
  for (const [family, names] of [['Hamburguesas', 'Minihamburguesas|Mini-hamburguesas|Minihamburguesa de pollo'], ['Tortilla de patata', 'Tortilla con jamón|Tortilla con queso'], ['Pasta', 'Fusilloni|Malloreddus alla campidanese|Busiate|Troccoli'], ['Sushi', 'Combo de sushi|Combo sushi'], ['Curry', 'Lamb vindaloo|Massaman curry|Chicken madras|Beef curry']] as const) for (const n of names.split('|')) expect([n, one(n)]).toEqual([n, [family]]);
  for (const [n, kind] of [['Tortilla con queso', 'Mexicana'], ['Tortilla con jamón y queso', 'Francesa'], ['Tortilla de queso', 'Bar'], ['Combo de quesos', 'Bar'], ['Quattro formaggi', 'Italiana']] as const) expect([n, one(n, kind)]).toEqual([n, []]);
});

test('las grafías correctas de un mismo plato se encuentran entre sí, letra a letra y con espacios o sin ellos, y van a la misma familia', () => {
  // De una lista escrita aparte de la tabla de `src/foods.ts`: así una que falte allí se nota aquí.
  const wrong: string[] = [], groups = GRAFIAS.map((g) => g.split('|'));
  expect(groups.length).toBeGreaterThan(150);
  for (const names of groups) {
    const all = menu(...names, 'Yuca'), each = names.map((n) => menu(n));
    for (const q of names) for (let i = 2; i <= q.length; i++) {
      const typed = q.slice(0, i), { hits, as } = searchDishes(all, typed), found = hits.map((d) => d.name);
      if (as || names.some((n, k) => !found.includes(n) || !searchDishes(each[k]!, typed).hits.length)) wrong.push(`${typed}: ${found}`);
    }
    for (const kind of CATEGORIES) if (new Set(names.map((n) => one(n, kind)!.join())).size > 1) wrong.push(`${kind}: ${names.map((n) => `${n} [${one(n, kind)}]`)}`);
  }
  expect(wrong).toEqual([]);
  // Con el resto del nombre, y con las dos cosas a la vez.
  const all = menu('Tartare de atún con alioli', 'Cuscús de cordero', 'Txipirones en su tinta', 'Cocochas al pilpil', 'Tacos de solomillo');
  for (const [q, name] of [['tartar de atun con ali oli', 'Tartare de atún con alioli'], ['cous cous de cordero', 'Cuscús de cordero'], ['cous c', 'Cuscús de cordero'], ['chipirones en su tinta', 'Txipirones en su tinta'], ['kokotxas al pil pil', 'Cocochas al pilpil'], ['kokotxas pil', 'Cocochas al pilpil']] as const) expect([q, split(all, q)]).toEqual([q, [[name], []]]);
  expect(split(menu('Tarta de queso', 'Cheesecake'), 'cheese cake')).toEqual([['Tarta de queso', 'Cheesecake'], []]);
  // «Rib» abre las costillas, y lo demás va debajo.
  for (const q of ['rib', 'rib e', 'ribeye', 'rib eye']) expect([q, find(menu('Ribeye', 'Rib eye'), q)]).toEqual([q, ['Ribeye', 'Rib eye']]);
  expect(one('Txipirones en su tinta')).toEqual(['Calamares y chipirones']);
});

test('un trozo de una grafía que se escribe separada no quita ni pone platos del ranking', () => {
  expect(split(menu('Pan de ajo', 'Ajoblanco con uvas'), 'ajo')).toEqual([['Pan de ajo'], []]);
  expect(split(menu('Cheeseburger', 'Cheesecake'), 'cheese')).toEqual([['Cheeseburger', 'Cheesecake'], []]);
  expect(split(menu('Cheese cake', 'Cheesecake'), 'cheese')).toEqual([['Cheese cake', 'Cheesecake'], []]);
  // «Gamb» y «brav» aún no nombran la familia, aunque «gambes» y «braves» sí.
  expect(split(menu('Langostinos', 'Pizza de gambas'), 'gamb')).toEqual([['Pizza de gambas'], []]);
});

test('al buscar solo sobran las palabras de cantidad, nunca las que son parte del plato', () => {
  const at = (r: string, ...names: string[]) => visit(r, { starters: names.map((n, i) => plate(n, { a: 9 - i / 9, b: 9 - i / 9 })) });
  const all = dishes(data(at('La Pizza è Bella', 'Leche frita', 'Queso frito', 'Sopa de cebolla', 'Pollo al ajillo', 'Verduras a la brasa', 'Croquetas de jamón', 'Callos')));
  for (const q of ['tres leches', '3 leches', 'cuatro quesos', '4 quesos', 'aros de cebolla', 'brocheta de pollo', 'pincho de pollo', 'tempura de verduras', 'pizza cuatro quesos', 'cazuela de pollo', 'tabla de quesos', 'surtido de quesos', 'gran pollo']) expect([q, split(all, q)]).toEqual([q, [[], []]]);
  for (const q of ['ración de croquetas', 'una ración de croquetas', '2 raciones de croquetas', 'dos raciones de croquetas', 'media de croquetas', 'media ración croquetas', 'tapa de croquetas', '1/2 croquetas', '½ ración de croquetas', 'plato de croquetas', 'un plato de croquetas']) expect([q, split(all, q)]).toEqual([q, [['Croquetas de jamón'], []]]);
  // El que sí se llama así se encuentra igual.
  for (const n of ['Tres leches', 'Pizza cuatro quesos', 'Aros de cebolla', 'Brocheta de pollo', 'Plato combinado']) expect([n, split(menu('Leche frita', 'Queso', 'Pollo', n), n)[0]]).toEqual([n, [n]]);
});

test('«con» y «sin» se contradicen al buscar', () => {
  const all = menu('Tortilla sin cebolla', 'Tortilla de patata', 'Tortilla con cebolla', 'Tortilla de patata sin cebolla con chorizo');
  for (const q of ['tortilla con cebolla', 'tortilla de patata con cebolla', 'tortilla con ceb']) expect([q, split(all, q)]).toEqual([q, [['Tortilla con cebolla'], []]]);
  expect(find(all, 'tortilla sin cebolla')).toEqual(['Tortilla sin cebolla', 'Tortilla de patata sin cebolla con chorizo']);
  expect(split(all, 'tortilla con chorizo sin cebolla')[0]).toEqual(['Tortilla de patata sin cebolla con chorizo']);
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

test('un nombre largo con muchos platos se busca al momento, por cualquier grafía de cada uno', () => {
  const long = 'Mezze de hummus, tabulé, falafel, baba ganoush, labneh, kibbeh, halloumi, tajín, cuscús, kebab y musaka';
  const all = menu(long, Array(15).fill('siu mai').join(' '), 'Yuca'), start = performance.now();
  for (const q of [long, 'hummus', 'houmous', 'tabbouleh', 'felafel', 'baba ganush', 'labne', 'kibe', 'halumi', 'tagine', 'cous cous', 'kebap', 'moussaka']) expect([q, find(all, q)]).toEqual([q, [long]]);
  for (const q of ['siu mai', 'shumai', 'shao mai']) expect(find(all, q)).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(2000);
});

test('«alla», «alle», «all’», «al», «ai», «à la» y lo que no dice nada en otros idiomas cuentan como «a la», letra a letra', () => {
  const all = menu('Espaguetis a la carbonara', 'Espaguetis carbonara', 'Spaghetti alla carbonara', 'Croquetas'), own = ['Espaguetis a la carbonara', 'Espaguetis carbonara', 'Spaghetti alla carbonara'];
  for (const join of ['alla', 'alle', 'allo', 'al', 'ai', 'agli', 'à la', 'a la', 'della', 'del', 'with', 'amb', 'ao', 'aux', 'and', 'e', 'i']) for (const q of [`spaghetti ${join} carbonara`, `espaguetis ${join} carbonara`]) for (let n = q.indexOf(' ') + 1 + join.length; n <= q.length; n++) expect([q.slice(0, n), split(all, q.slice(0, n))]).toEqual([q.slice(0, n), [own, []]]);
  const rabid = menu('Penne all’arrabbiata', 'Penne a la arrabbiata', 'Penne arrabbiata');
  for (const q of ['penne all', 'penne all’arrabbiata', 'penne all arrabbiata', 'penne arrabbiata', 'penne a la arrabbiata']) expect([q, find(rabid, q)]).toEqual([q, ['Penne all’arrabbiata', 'Penne a la arrabbiata', 'Penne arrabbiata']]);
  expect(find(menu('Pollo al ast', 'Pollastre'), 'pollo a l’ast')).toEqual(['Pollo al ast']);
  // «All» es ajo en «all i oli», y «aglio» no es «agli».
  expect(split(menu('Patatas a la oliva', 'Patatas all i oli'), 'patatas all i oli')).toEqual([['Patatas all i oli'], []]);
  expect(split(menu('Aglio e olio', 'Espaguetis aglio olio', 'Agnolotti'), 'aglio e olio')).toEqual([['Aglio e olio'], ['Espaguetis aglio olio']]);
  // Lo que acompaña no cambia la familia, se diga en el idioma que se diga.
  for (const [name, family] of [['Pulpo amb gambes', 'Pulpo'], ['Entrecot aux gambas', 'Chuletón y carnes a la brasa'], ['Pulpo with bacon', 'Pulpo'], ['Gambas alle vongole', 'Gambas y langostinos']] as const) expect([name, one(name)]).toEqual([name, [family]]);
});

test('«BBQ» y «barbacoa», «bakalao» y «bacalao», y «polpo» y «pulpo» se encuentran entre sí', () => {
  const sauce = ['Costillas BBQ', 'Pollo barbacoa', 'Pizza barbecue', 'Alitas barbeque'], all = menu(...sauce, 'Bacalao al pil pil', 'Pulpo a la brasa');
  for (const q of ['bbq', 'barb', 'barbac', 'barbacoa', 'barbecue', 'barbeque']) expect([q, find(all, q)]).toEqual([q, sauce]);
  expect([find(all, 'bakalao'), find(all, 'polpo')]).toEqual([['Bacalao al pil pil'], ['Pulpo a la brasa']]);
  // En una mexicana la barbacoa es una carne; una salsa BBQ no hace mexicano nada.
  expect([one('Tacos de atún con barbacoa'), one('Tacos de atún BBQ'), one('Polpo alla griglia'), find(menu('Pan con tomate'), 'pan tumaca')]).toEqual([['Tacos'], [], ['Pulpo'], []]);
});

test('un plato que se está escribiendo no desaparece porque otro ya coincida', () => {
  // Primero los que se vieron; después, todos los pares que empiezan igual de una lista de nombres y de palabras.
  const pairs: [string, string][] = [['Arrós negre', 'Arroz negro'], ['Helado de aceite', 'Helado de aceituna'], ['Cheesecake', 'Cheesecake de foie'], ['Costillas', 'Ribeye'], ['Queso brie', 'Brisket'], ['Dorada a la sal', 'Salsa brava'], ['Gambas al ajillo', 'Alitas'], ['Pollo con pan', 'Conejo'], ['Sopa d’all', 'Sopa de ajo'], ['Patés', 'Patatas']];
  const names = [...new Set([...PLATOS, ...GRAFIAS.map((g) => ['', g] as const)].flatMap(([, n]) => n.split('|')).flatMap((n) => [n, ...n.split(' ').filter((w) => w.length > 3)]))], groups = new Map<string, string[]>();
  for (const n of names) groups.set(norm(n).slice(0, 4), [...(groups.get(norm(n).slice(0, 4)) ?? []), n]);
  for (const g of groups.values()) if (g.length < 25) for (const a of g) for (const b of g) if (a !== b) pairs.push([a, b]);
  expect(pairs.length).toBeGreaterThan(3000);
  const alone = new Map(names.concat(pairs.slice(0, 10).flat()).map((n) => [n, menu(n)[0]!])), lost: string[] = [];
  for (const [a, b] of pairs) {
    const typed = b.toLowerCase(), all = [alone.get(a)!, alone.get(b)!], whole = new Set(searchWords(a));
    for (let n = 2; n < typed.length; n++) {
      const q = typed.slice(0, n), last = searchWords(q).at(-1);
      // Una palabra entera del otro sí deja fuera las que empiezan igual.
      if (!last || whole.has(last)) continue;
      if (!find(all, q).includes(b) && find([all[1]!], q).includes(b)) lost.push(`${q}: «${a}» esconde «${b}»`);
    }
  }
  expect(lost).toEqual([]);
});
/** Las palabras de un nombre, también en singular y en plural y en sus otras grafías. */
const searchWords = (name: string) => spellings(plain(name)).flatMap(({ text }) => text.split(' ')).flatMap((w) => [w, `${w}s`, `${w}es`, w.replace(/s$/, ''), w.replace(/es$/, '')]);

test('una sola palabra que nombra un plato dice algo aunque quede con el «en» del restaurante', () => {
  const at = (r: string, ...names: string[]) => visit(r, { starters: names.map((n, i) => plate(n, { a: 9 - i, b: 9 - i })) });
  const all = dishes(data(at('Sakura', 'Tempura de verduras', 'Ramen'), at('La Ibense', 'Cucurucho de helado', 'Horchata'), at('O Pulpo', 'Brocheta de pollo', 'Tapa de callos')));
  for (const [q, name] of [['tempura en sakura', 'Tempura de verduras'], ['tempura de sakura', 'Tempura de verduras'], ['cucurucho en la ibense', 'Cucurucho de helado'], ['brocheta en o pulpo', 'Brocheta de pollo']] as const) expect([q, split(all, q)]).toEqual([q, [[name], []]]);
  for (const q of ['brocheta de pulpo', 'tapa en sakura', 'ración en la ibense']) expect([q, split(all, q)]).toEqual([q, [[], []]]);
});

test('si hay platos que empiezan por lo escrito, los hermanos de una familia con dos nombres van debajo y sin puesto', () => {
  const all = menu('Chorizo ibérico', 'Jamón ibérico', 'Fideuá a banda', 'Arroz a banda', 'Langostinos al ajillo', 'Media ración de gambas al ajillo', 'Coulant de chocolate', 'Brownie de chocolate', 'Cheeseburger de pollo', 'Hamburguesa de pollo');
  for (const [q, own, sibling] of [['jamón ibérico', 'Jamón ibérico', 'Chorizo ibérico'], ['jamón ib', 'Jamón ibérico', 'Chorizo ibérico'], ['arroz a banda', 'Arroz a banda', 'Fideuá a banda'], ['gambas al ajillo', 'Media ración de gambas al ajillo', 'Langostinos al ajillo'], ['brownie de chocolate', 'Brownie de chocolate', 'Coulant de chocolate']] as const) expect([q, split(all, q)]).toEqual([q, [[own], [sibling]]]);
  expect(split(menu('Chorizo ibérico'), 'jamón ibérico')).toEqual([['Chorizo ibérico'], []]);
  // El nombre de la familia a secas la trae entera, y en las demás familias todos son lo buscado.
  for (const q of ['jamón', 'jamón de', 'embutidos']) expect([q, split(all, q)[0]]).toEqual([q, ['Chorizo ibérico', 'Jamón ibérico']]);
  expect(split(all, 'hamburguesa de pollo')).toEqual([['Cheeseburger de pollo', 'Hamburguesa de pollo'], []]);
});

const inKitchens = (name: string, kitchens: string[]) => kitchens.map((c) => one(name, c)?.join('+') ?? '');

test('«ham» no trae «Pan tumaca»: la «amb» catalana no es el principio de «hamburguesa»', () => {
  const all = menu('Pan tumaca', 'Pa amb tomàquet', 'Taco ambulante', 'Hamburguesa', 'Amburguesa de buey');
  for (const q of ['h', 'ham', 'hamb', 'hambu', 'hambur', 'ambur']) expect([q, find(all, q)]).toEqual([q, ['Hamburguesa', 'Amburguesa de buey']]);
  expect(find(all, 'pa amb tomaquet')).toEqual(['Pan tumaca', 'Pa amb tomàquet']);
});

test('en inglés manda el plato que va detrás de la hamburguesa', () => {
  const said: [string, string][] = [['Cheeseburger pizza', 'Pizzas'], ['Smash burger tacos', 'Tacos'], ['Smash tacos', 'Tacos'], ['Burger salad', ''], ['Cheeseburger egg rolls', ''], ['Cheeseburger gyozas', 'Gyozas y dumplings'], ['Burger croquetas', 'Croquetas'], ['Bacon cheeseburger quesadilla', 'Quesadillas'], ['Burger nachos', 'Nachos'], ['Cheeseburger hot dog', ''], ['Smash burger burrito', ''], ['Burger wrap', ''],
    ['Cheeseburger con nachos', 'Hamburguesas'], ['Burger de croquetas', 'Hamburguesas'], ['Cheeseburger y nachos', 'Hamburguesas'], ['Double smash burger', 'Hamburguesas'], ['Smash burger BBQ', 'Hamburguesas'], ['Pizza cheeseburger', 'Pizzas']];
  for (const [name, family] of said) expect([name, ...inKitchens(name, ['Bar', 'Americana', 'Hamburguesería'])]).toEqual([name, family, family, family]);
});

test('una pasta que se dice oriental se trata como los tallarines', () => {
  for (const name of ['Pasta china', 'Pasta oriental', 'Pasta oriental con gambas']) expect([name, ...inKitchens(name, ['China', 'Japonesa', 'Tailandesa', 'Bar'])]).toEqual([name, '', '', '', '']);
  for (const name of ['Pasta', 'Pasta con gambas', 'Pasta con mayonesa japonesa']) expect([name, ...inKitchens(name, ['China', 'Bar', 'Italiana'])]).toEqual([name, 'Pasta', 'Pasta', 'Pasta']);
});

test('familias de nombres extranjeros corrientes', () => {
  for (const [name, family] of [['Paneer tikka masala', 'Curry'], ['Panang curry', 'Curry'], ['Kimchi ramen', 'Ramen'], ['Ravioli di zucca', 'Pasta'], ['Tortelli di zucca', 'Pasta'], ['Pinsa', 'Pizzas'], ['Pinsa romana', 'Pizzas'], ['Ebi roll', 'Sushi'], ['Tiger roll', 'Sushi'], ['Volcano roll', 'Sushi']] as const) expect([name, ...inKitchens(name, ['Bar', 'Italiana'])]).toEqual([name, family, family]);
  expect(inKitchens('Quattro formaggi', ['Pizzería', 'Bar'])).toEqual(['Pizzas', '']);
});

test('una txuleta es un chuletón, no una chuleta; «bacalhau» es bacalao y «negre», negro', () => {
  const all = menu('Txuleta', 'Chuletón de vaca', 'Chuletas de cordero', 'Bacalhau à brás', 'Bacalao al pil pil', 'Arròs negre', 'Tarta de chocolate negro');
  expect(find(all, 'txuleta')).toEqual(find(all, 'chuletón'));
  expect(find(all, 'chuletón').slice(0, 2)).toEqual(['Txuleta', 'Chuletón de vaca']);
  expect(find(all, 'chuleta')).toEqual(['Chuletas de cordero']);
  for (const q of ['bacalao', 'bacalhau']) expect(find(all, q)).toEqual(['Bacalhau à brás', 'Bacalao al pil pil']);
  for (const q of ['negro', 'negre']) expect(find(all, q)).toEqual(['Arròs negre', 'Tarta de chocolate negro']);
});

test('«Pizza margarita» compite con una «Margarita» a secas; una pizza de anchoas no compite con unas anchoas', () => {
  const all = dishes(data(...['Margarita', 'Pizza margarita', 'Pizza margarita con búfala', 'Anchoas', 'Pizza de anchoas'].map((n, i) => visit(`R${i}`, { category: 'Pizzería', mains: [plate(n, { a: 9 - i, b: 9 - i })] })))), names = (q: string) => { const { hits, also } = searchDishes(all, q); return [hits.map((d) => d.name), also.map((d) => d.name)]; };
  for (const q of ['marg', 'margarita', 'margherita']) expect([q, names(q)]).toEqual([q, [['Margarita', 'Pizza margarita', 'Pizza margarita con búfala'], []]]);
  expect(names('anchoas')).toEqual([['Anchoas'], ['Pizza de anchoas']]);
  // Una margarita que no es una pizza no la arrastra.
  const bar = menu('Margarita', 'Pizza margarita');
  expect(searchDishes(bar, 'margarita').hits.map((d) => d.name)).toEqual(['Margarita']);
});

test('los platos se preparan una vez, aunque se descargue todo otra vez, y se busca en los de ahora', () => {
  const names = Array.from({ length: 40 }, (_, i) => `Croquetas de bacalao ${i}`), before = menu(...names), after = menu(...names), split = vi.spyOn(String.prototype, 'matchAll');
  searchDishes(before, 'croquetas');
  expect(split.mock.calls.length).toBeGreaterThanOrEqual(40);
  split.mockClear();
  const { hits } = searchDishes(after, 'croquetas de bacalao 39');
  expect(split.mock.calls.length).toBe(0);
  split.mockRestore();
  expect(hits[0]).toBe(after[39]);
});
