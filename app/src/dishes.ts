import type { GroupData, Plate, Visit, VisitInput } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byDate, byScore, mean, norm, placeKey } from './lib.ts';
import { clean, type Course, CURED, familiesOf, MEASURE, NO_TYPE, NUMBER, plain, RICE, TYPES } from './families.ts';
import { isFood, writings } from './foods.ts';
import { accented, proper } from './typos.ts';

export interface Dish { key: string; name: string; score: number; visit: Visit; families: string[]; /** Visitas de las que es la media. */ visits: number }

/** Los que nadie ha llamado de ninguna manera: «Entrante 1», «Principal de Ana». Este último, siempre: a esa persona se le puede haber cambiado el nombre. */
const unnamed = (name: string) => !name || /^((entrante|principal|postre) \d+|principal de\b.*)$/.test(name);

/** El tipo que alguien ha elegido a mano. Uno que ya no esté en la lista es como si no se hubiera elegido. */
export const chosen = ({ family }: Plate) => (family === NO_TYPE || TYPES.includes(family ?? '') ? family : undefined);
/** De qué familias diría la app que es. */
export const proposed = (name: string, category: string, course: Course) => (unnamed(norm(name)) ? [] : familiesOf(name, category, course));

/**
 * Un plato por nombre y restaurante, con la media de todas las veces que se ha pedido. No entra lo que nadie probó. Si su tipo se ha elegido a mano, es solo de ese: el de la última visita que lo diga.
 * A igual nota, antes el de la última visita, como los restaurantes: no depende de cómo lleguen las visitas, que cambia al subir una.
 */
export function dishes({ visits }: Pick<GroupData, 'visits'>): Dish[] {
  const m = new Map<string, { plates: { plate: Plate; score: number; visit: Visit }[]; families: Set<string> }>();
  const add = (visit: Visit, place: string, plate: Plate, course: Course) => {
    const name = norm(plate.name), score = plateScore(plate, visit.diners);
    if (score === null || unnamed(name)) return;
    const key = `${place}|${name}`, d = m.get(key) ?? { plates: [], families: new Set<string>() };
    d.plates.push({ plate, score, visit });
    for (const f of familiesOf(name, visit.category, course)) d.families.add(f);
    m.set(key, d);
  };
  for (const v of [...visits].sort(byDate)) { const at = placeKey(v); for (const p of v.starters) add(v, at, p, 'starter'); for (const p of v.desserts) add(v, at, p, 'dessert'); for (const p of v.mains) add(v, at, p, 'main'); }
  return [...m].map(([key, { plates, families }]) => {
    // La última visita va la primera.
    const { plate, visit } = plates[0]!, byHand = plates.find((p) => chosen(p.plate)), type = byHand && chosen(byHand.plate);
    return { key, name: plate.name.trim(), visit, score: mean(plates.map((p) => p.score))!, families: !type ? [...families] : type === NO_TYPE ? [] : [type], visits: new Set(plates.map((p) => p.visit)).size };
  }).sort(byScore);
}

const platesOf = (v: VisitInput) => [...v.starters, ...v.mains, ...v.desserts], split = new WeakMap<Visit[], Map<string, Visit[]>>();
/** Solo los platos que se llaman así. */
const named = <V extends VisitInput>(v: V, name: string): V => { const only = (ps: Plate[]) => ps.filter((p) => norm(p.name) === name); return { ...v, starters: only(v.starters), mains: only(v.mains), desserts: only(v.desserts) }; };
/** De las visitas a un sitio, en cuáles está cada plato, y solo con él. Se reparten una vez por lista: al puntuar se pregunta por cada plato y con cada cambio. */
function byDish(visits: Visit[]) {
  let m = split.get(visits);
  if (!m) { split.set(visits, m = new Map()); for (const v of visits) for (const name of new Set(platesOf(v).map((p) => norm(p.name)))) m.set(name, [...(m.get(name) ?? []), named(v, name)]); }
  return m;
}
/** De qué familias será en el ranking un plato de `visit` si no se le elige tipo: de la que se haya elegido para ese plato en otra visita al sitio (`others`) o en esta o, si no, de las que propone la app. */
export function automatic(others: Visit[], visit: VisitInput, plate: Plate, course: Course) {
  const name = norm(plate.name), free = (ps: Plate[]) => ps.map(({ family, ...p }) => (p.id === plate.id || !family ? p : { ...p, family })), now = named({ ...visit, starters: free(visit.starters), mains: free(visit.mains), desserts: free(visit.desserts) } as Visit, name);
  return dishes({ visits: [...byDish(others).get(name) ?? [], now] })[0]?.families ?? proposed(plate.name, visit.category, course);
}

/** Familias que se pueden comparar, por estar en dos restaurantes o más. Primero las que están en más. */
export function familiesIn(all: Dish[]) {
  const places = new Map<string, Set<string>>();
  for (const d of all) for (const f of d.families) places.set(f, (places.get(f) ?? new Set()).add(placeKey(d.visit)));
  return [...places].filter(([, p]) => p.size > 1).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], 'es')).map(([label]) => label);
}

/** Una familia guardada con el nombre que tenía antes. */
export const currentFamily = (label: string) => (label === 'Arroces' ? RICE : label === 'Jamón y cecina' ? CURED : label);

/** Las que no dicen nada, también en los idiomas de las cartas. */
const EMPTY = 'a agli ai al all alla alle allo amb and ao au aux con d da de degli dei del dell della delle dello di e el en i l la las los o por su un una unas unos with y'.split(' ');
/** Cuánto se pide, si va delante: «media ración de», «un par de». */
const AMOUNT = new RegExp(`^((${NUMBER}) )?((${MEASURE})( de)? |platos? de )+(?=\\S)`);
/** Un número suelto puede decir algo («tres leches»): solo sobra si con él no sale nada («6 croquetas»). */
const COUNT = new RegExp(`^(${NUMBER}) (de )?(?=\\S)`);
/** Guarda lo que ya se ha calculado: las palabras y los nombres se repiten, y así no se hace en cada letra que se escribe. */
const once = <T,>(f: (text: string) => T) => { const kept = new Map<string, T>(); return (text: string) => { let is = kept.get(text); if (is === undefined) kept.set(text, is = f(text)); return is; }; };
/** Una palabra en singular y en plural. */
const both = once((w) => {
  const one = [w, ...(w.length > 3 ? [w.replace(/ces$/, 'z'), w.replace(/es$/, ''), w.replace(/s$/, '')] : [])];
  return [...one, ...one.flatMap((x) => (/z$/.test(x) ? x.replace(/z$/, 'ces') : /s$/.test(x) ? [] : /[aeiou]$/.test(x) ? `${x}s` : [`${x}s`, `${x}es`]))].join(' ');
});
/** Las palabras de los botones. */
const LABELS = new Set(TYPES.flatMap((l) => clean(l).split(' ').flatMap((w) => both(w).split(' '))));
/** Todas las palabras con las que se encuentra un nombre, como está escrito y sin erratas, entre espacios. `real`: sin las que solo están detrás de un «sin». `phrases`: otras grafías de varias palabras que, sueltas, serían otra cosa y solo valen enteras: «gong bao» encuentra un «Kung pao», pero «bao» no. */
const read = once((name) => {
  const text = clean(name), all = text.split(' '), any = new Set<string>(), real = new Set<string>(), phrases: { words: string[]; without: boolean }[] = [];
  const add = (form: string, without: boolean) => { for (const w of form.split(' ')) if (w) { any.add(both(w)); if (!without) real.add(both(w)); } };
  plain(name).split(' ').forEach((w, i) => { for (const form of [w, all[i]!]) add(form, all[i - 1] === 'sin'); });
  for (const { at, form } of writings(text)) {
    const without = / sin $/.test(` ${text.slice(0, at)}`), words = form.split(' ').filter((w) => !EMPTY.includes(w));
    if (words.length > 1) phrases.push({ words: words.map((w) => ` ${both(w)} `), without });
    add(words.length > 1 ? words.filter((w) => !isFood(w) && !LABELS.has(w)).join(' ') : form, without);
  }
  return { any: ` ${[...any].join(' ')} `, real: ` ${[...real].join(' ')} `, phrases };
});
/** Con qué otras palabras se busca una familia, además de las de su botón. Lo más concreto («paella», «solomillo») no está. */
const ALSO: Record<string, string> = { [CURED]: 'charcuteria', Ensaladilla: 'rusa', Hamburguesas: 'burger', 'Tarta de queso': 'cheesecake', 'Tortilla de patata': 'española', Costillas: 'ribs', Alitas: 'wings' };
const called = once((family) => read(plain(`${family} ${ALSO[family] ?? ''}`).split(' ').filter((w) => !EMPTY.includes(w)).map(both).join(' ')));

/** Lo que cuenta de lo escrito. La última palabra puede estar a medias: si aún puede acabar en una que no dice nada, tampoco cuenta. Si no queda ninguna, cuentan todas. `having`: va detrás de un «con». */
function ask(text: string) {
  let having = false;
  const prepare = (ws: string[]) => ws.map((w, i) => { having = w === 'con' || (having && w !== 'sin'); const last = i === ws.length - 1; return { w: ` ${w}${last ? '' : ' '}`, whole: ` ${w} `, having, empty: EMPTY.some((e) => e === w || (last && e.startsWith(w))) }; });
  const full = prepare(text.replace(AMOUNT, '').split(' ')).filter((x) => !x.empty);
  return full.length ? full : prepare(text.split(' ')).map((x) => ({ ...x, having: false }));
}
/** Si lo escrito dice esas palabras: todas, o acaba en las primeras y falta seguir escribiendo. */
const says = (asked: { w: string }[], words: string[]) => words.every((x) => asked.some(({ w }) => x.includes(w)))
  || words.some((_, i) => i < asked.length && asked.slice(-i - 1).every(({ w }, k) => words[k]!.includes(w)));
function find(all: Dish[], text: string): Dish[] {
  const asked = ask(text);
  return all.filter((d) => {
    const { any, real, phrases } = read(d.name), said = [...phrases, ...d.families.flatMap((l) => called(l).phrases)].filter((p) => says(asked, p.words));
    const own = asked.map(({ w, having }) => (having ? real : any).includes(w) || said.some((p) => !(having && p.without) && p.words.some((x) => x.includes(w))) || d.families.some((l) => called(l).any.includes(w)));
    // Lo que falte puede ser del restaurante, entero, pero algo tiene que ser del plato. «Con cebolla» no lo arregla un restaurante que se llame así.
    return own.some(Boolean) && asked.every(({ whole, having }, i) => own[i] || (!(having && any.includes(whole)) && read(d.visit.restaurant).any.includes(whole)));
  });
}
/**
 * Los platos que llevan cada palabra buscada en su nombre, en el de su familia o, entera, en el del restaurante. En cualquier orden, y por nota, que es como llegan.
 * `as`: lo que se ha buscado en realidad. Solo si no hay nada se prueba a corregir las erratas de `src/typos.ts` y a quitar un número de delante, y siempre se dice.
 */
export function searchDishes(all: Dish[], query: string): { hits: Dish[]; as?: string } {
  const text = plain(query);
  if (!text) return { hits: [] };
  const right = (t: string) => t.split(' ').map(proper).join(' '), bare = text.replace(COUNT, '');
  for (const asked of new Set([text, right(text), bare, right(bare)])) {
    const hits = find(all, asked);
    if (!hits.length) continue;
    if (asked === text) return { hits };
    // Se enseña como se ha escrito, con sus tildes, salvo lo corregido.
    const words = asked.split(' '), typed = query.trim().split(/\s+/).slice(-words.length);
    return { hits, as: words.map((w, k) => (w === plain(typed[k] ?? '') ? typed[k] : accented(w))).join(' ') };
  }
  return { hits: [] };
}

/** Un puesto por restaurante: su mejor plato y, detrás, los demás. */
export function bestByPlace(list: Dish[]) {
  const m = new Map<string, Dish[]>();
  for (const d of list) m.set(placeKey(d.visit), [...(m.get(placeKey(d.visit)) ?? []), d]);
  return [...m.values()].map(([best, ...others]) => ({ best: best!, others }));
}
