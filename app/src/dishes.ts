import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';
import { clean, core, type Course, CURED, FAMILIES, familiesOf, plain, RICE } from './families.ts';
import { KIND, spell, spellings, stem as root } from './foods.ts';
import { proper, WRITTEN } from './typos.ts';

export interface Dish { key: string; name: string; score: number; visit: Visit; families: string[]; /** Visitas de las que es la media. */ visits: number }

/** Los que nadie ha llamado de ninguna manera: «Entrante 1», «Principal de Ana». Este último, siempre: a esa persona se le puede haber cambiado el nombre. */
const unnamed = (name: string) => !name || /^((entrante|principal|postre) \d+|principal de\b.*)$/.test(name);

/** Un plato por nombre y restaurante, con la media de todas las veces que se ha pedido. No entra lo que nadie probó. */
export function dishes({ visits }: Pick<GroupData, 'visits'>): Dish[] {
  const m = new Map<string, { plates: { name: string; score: number; visit: Visit }[]; families: Set<string> }>();
  const add = (visit: Visit, place: string, plate: Plate, course: Course) => {
    const name = norm(plate.name), score = plateScore(plate, visit.diners);
    if (score === null || unnamed(name)) return;
    const key = `${place}|${name}`, d = m.get(key) ?? { plates: [], families: new Set<string>() };
    d.plates.push({ name: plate.name.trim(), score, visit });
    for (const f of familiesOf(name, visit.category, course)) d.families.add(f);
    m.set(key, d);
  };
  for (const v of visits) { const at = placeKey(v); for (const p of v.starters) add(v, at, p, 'starter'); for (const p of v.desserts) add(v, at, p, 'dessert'); for (const p of v.mains) add(v, at, p, 'main'); }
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
export const currentFamily = (label: string) => (label === 'Arroces' ? RICE : label === 'Jamón y cecina' ? CURED : label);

/** Al buscar, también lo que se escribe mal al empezar una palabra. */
const stem = (w: string) => root(spell(w));
const EMPTY = 'a agli ai al alla alle allo amb and ao au aux con da de degli dei del dell della delle dello di e el en i la las los o por su un una unas unos with y'.split(' ');
/** Las que se han quedado sin su vocal: «all’arrabbiata», «a l’ast», «confit d’ànec». «All» también es ajo («all i oli») y «d» puede estar a medio escribir. */
const CLIPPED = /\b(all(?=$| [aeou](?!li\b))|[dl](?= [aeiou]))/g;
/** Las palabras que dicen algo; si no hay ninguna, todas. */
const words = (text: string) => { const all = text.split(' ').filter(Boolean), full = text.replace(CLIPPED, '').split(' ').filter((w) => w && !EMPTY.includes(w)); return full.length ? full : all; };
const phrase = (ws: string[]) => ` ${ws.map(stem).join(' ')} `;

/** Lo que nombra una familia entera: su propio nombre, que es el de su botón, cada uno de los dos si tiene dos («Jamón y embutidos») y estos otros. Lo más concreto («paella», «solomillo») no está: se busca tal cual. */
const NAMES = [['jamon y cecina', CURED], ...[...new Set(FAMILIES.map(({ label }) => label)), 'Carbonara', 'Curry'].flatMap((l) => [...new Set([l, ...l.split(' y ')])].map((name) => [name, l])),
  ['cecina', CURED], ['charcuteria', CURED], ['burger', 'Hamburguesas'], ['🍔', 'Hamburguesas'], ['cheesecake', 'Tarta de queso'], ['tarta', 'Otras tartas', 'Tarta de queso'], ['pastel', 'Otras tartas', 'Tarta de queso'], ['tortilla española', 'Tortilla de patata'], ['bravas', 'Patatas bravas'], ['ribs', 'Costillas'], ['wings', 'Alitas']].flatMap(([name, ...labels]) => {
  const is = phrase(words(clean(name!)));
  // «Gambes» también, pero no si es el principio de otro: «gamb» aún se está escribiendo.
  return spellings(clean(name!)).map(({ text }) => phrase(words(text))).filter((n) => n === is || !is.startsWith(n.trimEnd())).map((name) => ({ name, labels }));
});

type Item = ReturnType<typeof prepare>;
/** Un plato se busca por cualquiera de sus grafías: cada una es una forma de `forms`. */
const prepare = (d: Dish) => {
  const forms = spellings(clean(d.name)).map(({ text, apart }) => {
    const raw = text.split(' '), said = phrase(words(text));
    return { text: ` ${text}`, apart, said, /** Lleva algo de comer. */ food: said.trim().split(' ').some((w) => KIND.has(w)), /** Lo que queda sin el nombre de una familia delante. */ own: NAMES.flatMap(({ name, labels }) => (said.length > name.length && said.startsWith(name) ? [{ labels, rest: said.slice(name.length - 1) }] : [])), raw, stems: raw.map(stem), starts: [...new Set([text, core(text)])].flatMap((t) => { const all = t.split(' '), full = words(t); return [{ all, stems: all.map(stem) }, { all: full, stems: full.map(stem), full: true }]; }) };
  });
  return { d, forms, written: plain(d.name).split(' '), raw: forms.flatMap((f) => f.raw), place: plain(d.visit.restaurant).split(' ') };
};
/** Solo depende del nombre del plato y del restaurante: se prepara una vez, ni en cada letra que se escribe ni tras cada descarga. */
const ready = new WeakMap<Dish, Item>(), kept = new Map<string, Item>();
const read = (d: Dish) => {
  let it = ready.get(d);
  if (!it) { const k = `${d.name}\n${d.visit.restaurant}`; it = { ...(kept.get(k) ?? prepare(d)), d }; kept.set(k, it); ready.set(d, it); }
  return it;
};
/** Lo prepara a ratos, cuando la pantalla ya se ve, para que la primera letra no espere. Devuelve cómo pararlo. */
export function warm(all: Dish[]) {
  let i = 0, timer: ReturnType<typeof setTimeout>;
  const go = () => { const end = performance.now() + 8; while (i < all.length && performance.now() < end) read(all[i++]!); if (i < all.length) timer = setTimeout(go); };
  timer = setTimeout(go, 100);
  return () => clearTimeout(timer);
}
/** `led`: de `hits`, los que empiezan por lo buscado. */
interface Found { hits: Dish[]; also: Dish[]; led: Dish[] }

const prepared = (q: string) => ({ q, x: stem(q), partial: spell(q), con: false });
/** Lo que se pregunta, preparado una vez para todos los platos. */
const ask = (text: string) => {
  const head = phrase(words(core(text))), family = NAMES.find(({ name }) => head.startsWith(name));
  // «Con cebolla» no es la cebolla de «sin cebolla».
  const having = / con (.+?)(?= sin |$)/.exec(text)?.[1]!.split(' ') ?? [], asked = words(text).map((q) => ({ ...prepared(q), con: having.includes(q) }));
  return { text, family, asked, said: phrase(words(text)), rest: asked.filter(({ q, x }) => !family?.name.includes(` ${x} `) && !(family && EMPTY.includes(q))) };
};
type Asked = ReturnType<typeof prepared>;
const NONE = 9, MISS = { at: NONE, loose: NONE, apart: '', exact: false, full: false, sure: true };
function find(list: Item[], { text, family, asked, rest, said: phrased }: ReturnType<typeof ask>): Found {
  /** Empieza por lo escrito, palabra a palabra y con la última quizá a medias, contando o no las que no dicen nada («solomillo d»). */
  const opens = ({ all, stems }: Item['forms'][number]['starts'][number], typed: Asked[]) => typed.every(({ q, x, partial }, i) => all[i] !== undefined && (all[i]!.startsWith(q) || stems[i] === x || stems[i]!.startsWith(partial)));
  const typed = text.split(' ').map(prepared), half = typed.length > 1 && EMPTY.some((w) => w.startsWith(typed.at(-1)!.q)) ? typed.slice(0, -1) : typed;
  // «cone» no es «con», ni «smashe» es «smash»: aún se está escribiendo. Lo que no dice nada tampoco es una palabra entera: el «al» de «al ajillo» no esconde las alitas, ni el «d» de «d’ànec», nada.
  const cut = (q: string, w: string) => q === `${w}e` || EMPTY.includes(w) || /^(all|[dl])$/.test(w);
  // Ni «negr» es «negre» si hay «negro», ni «pat» el singular de «patés» si hay «patatas», ni «sals» el plural de «sal» si hay «salsa»: nadie lo ha escrito así y puede acabar en otra palabra.
  const open = new Map<string, boolean>(), growing = ({ q, x }: Asked) => { let is = open.get(q); if (is === undefined) open.set(q, is = !list.some(({ raw }) => raw.includes(q)) && list.some(({ raw }) => raw.some((w) => w.startsWith(q) && stem(w) !== x))); return is; };
  const seen = list.map(({ d, forms }) => {
    const of = family?.labels.some((l) => d.families.includes(l)), each = forms.map(({ text: name, apart, said, raw, stems, starts }) => {
      const same = ({ x, partial, con }: Asked) => stems.some((w, i) => ((w === x && !cut(partial, spell(raw[i]!))) || (x === 'maki' && w.endsWith(x))) && !(con && raw[i - 1] === 'sin'));
      const whole = (a: Asked) => same(a) && !growing(a);
      const begun = (a: Asked) => raw.some((w, i) => (w.startsWith(a.q) || stems[i]!.startsWith(a.partial)) && !(a.con && raw[i - 1] === 'sin')) || same(a);
      const written = name.includes(` ${text}`), all = asked.every(begun);
      if (!of && !written && !all) return MISS;
      const full = asked.every(whole);
      // Con la familia abierta, lo de fuera tiene que llevarlo escrito seguido: «Tarta de zanahoria con crema de queso» no es «tarta de queso».
      const rank = (sure: boolean) => { const at = [of && sure && rest.every(whole), family ? full && said.includes(phrased) : sure && full, of && rest.every(begun), written || (!family && all), all].indexOf(true); return at < 0 ? NONE : at; };
      const sure = !apart || text.includes(apart), at = rank(sure);
      return { at, loose: sure ? at : rank(true), apart, exact: said === phrased, full, sure };
    });
    return { d, forms, each, at: Math.min(...each.map((f) => f.at)), exact: each.some((f) => f.exact), full: each.some((f) => f.sure && f.full) };
  }).filter((x) => x.at < NONE), best = Math.min(...seen.map((x) => x.at));
  // «Cheese» es una palabra entera de «Cheese cake». Si hay uno escrito así vale también para «Cheesecake»; si no, dejaría fuera «Cheeseburger».
  const known = new Map<string, boolean>(), apart = (part: string) => { let is = known.get(part); if (is === undefined) known.set(part, is = seen.some((x) => x.at === best && x.forms.some((f) => !f.apart && f.text.includes(` ${part}`)))); return is; };
  const ranked = seen.map((x) => { const as = x.each.find((f) => !f.sure && f.loose <= best && apart(f.apart)); return as ? { ...x, at: best, full: x.full || as.full } : x; });
  // Si solo se ha escrito el nombre de una familia y no hay ninguno, unas croquetas de jamón no compiten por el mejor jamón.
  const whole = ranked.some((x) => x.full), none = !!family && !rest.length && best > 0 && whole, first = (x: (typeof ranked)[number]) => (x.at === best && !none) || x.exact;
  const led = ranked.filter((x) => first(x) && (x.exact || (family && (!rest.length || !family.labels.some((l) => l.includes(' y ')))) || x.forms.some(({ starts }) => starts.some((s) => (s.full ? opens(s, asked) : opens(s, typed) || opens(s, half))))));
  // Si compite una «Margarita» a secas, «Pizza margarita» también: lo de delante es solo el nombre de su familia. Con un alimento no: «Pizza de anchoas» no compite con unas anchoas.
  const top = new Set(led), bare = new Map<string, string[]>();
  for (const { d, forms } of led) if (forms.every((f) => !f.food)) for (const l of d.families) { const all = bare.get(l) ?? []; bare.set(l, all); for (const f of forms) all.push(f.said); }
  const kin = (x: (typeof ranked)[number]) => first(x) && x.forms.some((f) => f.own.some(({ labels, rest }) => labels.some((l) => x.d.families.includes(l) && bare.get(l)?.some((said) => rest.startsWith(said)))));
  return { hits: ranked.filter(first).map((x) => x.d), also: ranked.filter((x) => !first(x) && x.at < 4 && (best > 1 || x.full || !whole)).map((x) => x.d), led: ranked.filter((x) => top.has(x) || (bare.size > 0 && kin(x))).map((x) => x.d) };
}
/** Si hay platos que empiezan por lo buscado, son los que compiten: «Tacos de solomillo» no le quita el puesto a un solomillo. Si no hay ninguno, todos. */
const compete = ({ hits, also, led }: Found) => (led.length ? { hits: led, also: [...also, ...hits.filter((d) => !led.includes(d))] } : { hits, also });
/** Dice algo del plato: ni «ración» ni lo que se queda en «brocheta de», si lo que falta es de comer, lo dicen. «Tempura en Sakura», sí. */
const says = (ws: string[], gone: string[]) => !ws.every((w) => EMPTY.includes(w) || /^(medi[oa]|racion(es)?|porcion(es)?|trozos?|tapas?|platos?|\d+)$/.test(w)) && !(EMPTY.includes(ws.at(-1)!) && !ws.includes('en') && gone.some((w) => KIND.has(root(w))) && words(core(`${ws.join(' ')} x`)).length === 1);
/** Cuánto se pide, que no es parte del plato. Lo demás de `LEAD` sí lo es al buscar: «tres leches», «aros de cebolla» o «brocheta de pollo» son otra cosa sin su primera palabra. */
const AMOUNT = /^((\d+|una?s?|dos|tres|cuatro) )?((medi[oa]|1 2|racion(es)?|porcion(es)?|trozos?|tapas?)( de)? |platos? de )+(?=\S)/;
/** Sin resultados se prueba sin cantidades («ración de croquetas») y sin el «de» a medio escribir («pizza d»), si aún queda algo. */
const tries = (text: string) => { const cut = text.lastIndexOf(' '); return [...new Set([text, text.replace(AMOUNT, ''), ...(EMPTY.some((w) => w.startsWith(text.slice(cut + 1))) ? [text.slice(0, Math.max(0, cut))] : [])])].filter((t) => t && (t === text || !t.split(' ').every((w) => EMPTY.includes(w)))).map(ask); };
function seek(list: Item[], asks: ReturnType<typeof tries>): Found | null {
  for (const t of asks) { const found = find(list, t); if (found?.hits.length || found?.also.length) return found; }
  return null;
}
/** «Croquetas pepe»: en cada restaurante, las palabras que lleva su nombre pueden sobrar para el plato. Se quitan las menos posibles y siempre queda alguna, porque aquí se buscan platos. `whole`: solo cuentan enteras. */
function shared(list: Item[], text: string, whole: boolean): Found {
  const all = text.split(' '), places = new Map<string, Item[]>(), hits = new Set<Dish>(), also = new Set<Dish>(), led = new Set<Dish>();
  const stems = all.map(root), ready = new Map<string, ReturnType<typeof tries>>(), asks = (t: string) => { const a = ready.get(t) ?? tries(t); ready.set(t, a); return a; };
  for (const it of list) { const k = placeKey(it.d.visit); places.set(k, [...(places.get(k) ?? []), it]); }
  for (const items of places.values()) {
    const names = items[0]!.place, spare = all.map((_, i) => i).filter((i) => !EMPTY.includes(all[i]!) && names.some((n) => root(n) === stems[i] || (!whole && n.startsWith(all[i]!)))).slice(0, 5);
    const sets = Array.from({ length: 2 ** spare.length - 1 }, (_, n) => spare.filter((_, i) => (n + 1) & (1 << i))).sort((a, b) => a.length - b.length);
    for (const drop of sets) {
      const rest = all.filter((_, i) => !drop.includes(i)), found = says(rest, drop.map((i) => all[i]!)) ? seek(items, asks(rest.join(' '))) : null;
      if (found) { found.hits.forEach((d) => hits.add(d)); found.also.forEach((d) => also.add(d)); found.led.forEach((d) => led.add(d)); break; }
    }
  }
  // `list` ya va por nota.
  const pick = (of: Set<Dish>) => list.map((x) => x.d).filter((d) => of.has(d));
  return { hits: pick(hits), also: pick(also), led: pick(led) };
}
/**
 * «Hamburguesa» encuentra también «Cheeseburger», porque nombra la familia; «carbonara» no trae las demás pastas.
 * Una palabra a medio escribir vale por las que empiezan así; si ya es la de algún plato, no («pan» no trae «Panceta»). El nombre exacto de un plato está siempre en `hits`. `hits` es lo que se busca y `also`, lo que solo lo lleva escrito («Arroz con leche»): cada lista va por nota.
 * `as`: lo que se ha buscado en realidad, si lo escrito era una errata.
 * Lo que se encuentra repartido entre el plato y el restaurante nunca cambia lo que ya sale por el nombre del plato: es el resultado si no hay otro, y si lo hay va en `also`.
 */
export function searchDishes(all: Dish[], query: string): Pick<Found, 'hits' | 'also'> & { as?: string } {
  const list = all.map(read), text = plain(query), found = lookFor(list, text);
  if (found.hits.length || found.also.length) return found;
  const fixed = respell(list, text);
  if (fixed === text) return found;
  const other = lookFor(list, fixed);
  return other.hits.length || other.also.length ? { ...other, as: accented(list, fixed) } : found;
}
function lookFor(list: Item[], text: string): Pick<Found, 'hits' | 'also'> {
  const found = seek(list, tries(text)), both = text.includes(' ') ? shared(list, text, !!found) : { hits: [], also: [], led: [] };
  const { hits, also } = compete(found ?? both), top = new Set(hits), more = new Set(found ? [...also, ...both.hits] : also);
  return { hits: list.map((x) => x.d).filter((d) => top.has(d)), also: list.map((x) => x.d).filter((d) => more.has(d) && !top.has(d)) };
}
/** Solo sin resultados: las erratas seguras de `src/typos.ts`, en palabras enteras y si nada empieza así, y lo que en un plato está escrito con una de ellas. Lo demás se busca como está escrito: es mejor no encontrar nada que enseñar otra cosa. */
const respell = (list: Item[], text: string) => {
  const begins = (of: (it: Item) => string[], q: string) => { for (const it of list) for (const w of of(it)) if (w.startsWith(q)) return w; };
  return text.split(' ').map((q) => (begins((it) => it.raw, q) || begins((it) => it.place, q) ? q : proper(begins((it) => it.written, q) ?? q))).join(' ');
};
/** Con sus tildes, si las lleva en algún sitio. */
function accented(list: Item[], text: string) {
  const all = [...list.flatMap(({ d }) => [d.name, d.visit.restaurant]), ...WRITTEN].flatMap((t) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u)), marks = new Map(all.filter((w) => norm(w) !== w).map((w) => [norm(w), w]));
  return text.split(' ').map((w) => marks.get(w) ?? w).join(' ');
}

/** Un puesto por restaurante: su mejor plato y, detrás, los demás. */
export function bestByPlace(list: Dish[]) {
  const m = new Map<string, Dish[]>();
  for (const d of list) m.set(placeKey(d.visit), [...(m.get(placeKey(d.visit)) ?? []), d]);
  return [...m.values()].map(([best, ...others]) => ({ best: best!, others }));
}
