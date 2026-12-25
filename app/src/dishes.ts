import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';
import { clean, core, FAMILIES, familiesOf, RICE } from './families.ts';
import { spell, stem } from './foods.ts';

export interface Dish { key: string; name: string; score: number; visit: Visit; families: string[]; /** Visitas de las que es la media. */ visits: number }

/** Los que nadie ha llamado de ninguna manera: «Entrante 1», «Principal de Ana». Este último, siempre: a esa persona se le puede haber cambiado el nombre. */
const unnamed = (name: string) => !name || /^((entrante|principal|postre) \d+|principal de\b.*)$/.test(name);

/** Un plato por nombre y restaurante, con la media de todas las veces que se ha pedido. No entra lo que nadie probó. */
export function dishes({ visits }: Pick<GroupData, 'visits'>): Dish[] {
  const m = new Map<string, { plates: { name: string; score: number; visit: Visit }[]; families: Set<string> }>();
  const add = (visit: Visit, place: string, plate: Plate, main: boolean) => {
    const name = norm(plate.name), score = plateScore(plate, visit.diners);
    if (score === null || unnamed(name)) return;
    const key = `${place}|${name}`, d = m.get(key) ?? { plates: [], families: new Set<string>() };
    d.plates.push({ name: plate.name.trim(), score, visit });
    for (const f of familiesOf(name, visit.category, main)) d.families.add(f);
    m.set(key, d);
  };
  for (const v of visits) { const at = placeKey(v); for (const p of [...v.starters, ...v.desserts]) add(v, at, p, false); for (const p of v.mains) add(v, at, p, true); }
  return [...m].map(([key, { plates, families }]) => {
    const last = plates.reduce((a, b) => (b.visit.visitedAt > a.visit.visitedAt ? b : a));
    return { key, name: last.name, visit: last.visit, score: mean(plates.map((p) => p.score))!, families: [...families], visits: new Set(plates.map((p) => p.visit)).size };
  }).sort(byScore);
}

/** Familias que se pueden comparar, por estar en dos restaurantes o más. Primero las que están en más. */
export function familiesIn(all: Dish[]) {
  const places = new Map<string, Set<string>>();
  for (const d of all) for (const f of d.families) places.set(f, (places.get(f) ?? new Set()).add(placeKey(d.visit)));
  return [...places].filter(([, p]) => p.size > 1).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], 'es')).map(([label]) => label);
}

/** Una familia guardada con el nombre que tenía antes. */
export const currentFamily = (label: string) => (label === 'Arroces' ? RICE : label);

const EMPTY = 'a al con da de del di e el en la las los o por su un una unas unos y'.split(' ');
/** Las palabras que dicen algo; si no hay ninguna, todas. */
const words = (text: string) => { const all = text.split(' ').filter(Boolean), full = all.filter((w) => !EMPTY.includes(w)); return full.length ? full : all; };
const phrase = (ws: string[]) => ` ${ws.map(stem).join(' ')} `;

/** Lo que nombra una familia entera: su propio nombre, que es el de su botón, y estos otros. Lo más concreto («paella», «solomillo») no está: se busca tal cual. */
const NAMES = [...[...new Set(FAMILIES.map(({ label }) => label)), 'Carbonara', 'Curry'].map((l) => [l, l]),
  ['arroz', RICE], ['fideuá', RICE], ['burger', 'Hamburguesas'], ['🍔', 'Hamburguesas'], ['cheesecake', 'Tarta de queso'], ['tarta', 'Otras tartas', 'Tarta de queso'], ['pastel', 'Otras tartas', 'Tarta de queso'], ['tortilla española', 'Tortilla de patata'], ['bravas', 'Patatas bravas'], ['dumplings', 'Gyozas y dumplings'], ['ribs', 'Costillas'], ['wings', 'Alitas']].map(([name, ...labels]) => ({ name: phrase(words(clean(name!))), labels }));

/**
 * «Hamburguesa» encuentra también «Cheeseburger», porque nombra la familia; «carbonara» no trae las demás pastas.
 * Una palabra a medio escribir vale por las que empiezan así; si ya es la de algún plato, no («pan» no trae «Panceta»). El nombre exacto de un plato está siempre en `hits`. `hits` es lo que se busca y `also`, lo que solo lo lleva escrito («Arroz con leche»): cada lista va por nota.
 */
export function searchDishes(all: Dish[], query: string): { hits: Dish[]; also: Dish[] } {
  const list = all.map((d) => { const text = clean(d.name), raw = text.split(' '); return { d, text: ` ${text}`, said: phrase(words(text)), raw, stems: raw.map(stem) }; });
  const find = (text: string) => {
    const asked = words(text), family = NAMES.find(({ name }) => phrase(words(core(text))).startsWith(name));
    const rest = asked.filter((q) => !family?.name.includes(` ${stem(q)} `) && !(family && EMPTY.includes(q)));
    const ranked = list.map(({ d, text: name, said, raw, stems }) => {
      // «cone» no es «con», ni «verd» es «verde»: aún se está escribiendo.
      const cut = (q: string, w: string) => w === `${q}e` || (w === `${q}es` && /[^aeiou]{2}$/.test(q)) || (w !== q && EMPTY.includes(w));
      const whole = (q: string) => { const x = stem(q); return stems.some((w, i) => (w === x && !cut(q, raw[i]!)) || (x === 'maki' && w.endsWith(x))); };
      const begun = (q: string) => whole(q) || raw.some((w, i) => w.startsWith(q) || stems[i]!.startsWith(spell(q)));
      const of = family?.labels.some((l) => d.families.includes(l)), written = name.includes(` ${text}`), all = asked.every(begun);
      // Con la familia abierta, lo de fuera tiene que llevarlo escrito seguido: «Tarta de zanahoria con crema de queso» no es «tarta de queso».
      const order = [of && rest.every(whole), family ? said.includes(phrase(asked)) : asked.every(whole), of && rest.every(begun), written || (!family && all), all];
      return { d, at: order.indexOf(true), exact: said === phrase(asked), full: asked.every(whole) };
    }).filter((x) => x.at >= 0), best = Math.min(...ranked.map((x) => x.at)), first = (x: (typeof ranked)[number]) => x.at === best || x.exact;
    return { hits: ranked.filter(first).map((x) => x.d), also: ranked.filter((x) => !first(x) && x.at < 4 && (best > 1 || x.full)).map((x) => x.d) };
  };
  const text = clean(query), cut = text.lastIndexOf(' ');
  // Sin resultados se prueba sin cantidades («ración de croquetas») y sin el «de» a medio escribir («pizza d»).
  const tries = [text, core(text), ...(EMPTY.some((w) => w.startsWith(text.slice(cut + 1))) ? [text.slice(0, Math.max(0, cut))] : [])];
  for (const t of tries) { const found = t ? find(t) : null; if (found?.hits.length) return found; }
  return { hits: [], also: [] };
}

/** Un puesto por restaurante: su mejor plato y, detrás, los demás. */
export function bestByPlace(list: Dish[]) {
  const m = new Map<string, Dish[]>();
  for (const d of list) m.set(placeKey(d.visit), [...(m.get(placeKey(d.visit)) ?? []), d]);
  return [...m.values()].map(([best, ...others]) => ({ best: best!, others }));
}
