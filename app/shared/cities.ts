// Ciudades: una sola forma de escribir cada una. Sin zod ni DOM: lo usan el navegador, el servidor y el script que genera los datos.
import { cityKey, countryName } from './countries.ts';

export interface City { city: string; country: string; region: string }

export { cityKey };

/** «Palmas» también es «Las Palmas». */
export const bare = (key: string) => key.replace(/^(a|o|as|os|el|la|las|los|l|els|les|le|il|the) (?=.{3})/, '');

/** Fila de datos: nombre, región, país y las demás formas de escribirla, ya normalizadas. Las que empiezan por «~» sirven para buscar, pero no para renombrar: pueden ser otro sitio. */
export type CityRow = [city: string, region: string, country: string, ...aliases: string[]];
/** Una lista sin cortar tiene todo lo que empieza por ese prefijo. Si está cortada, hay otra para cada prefijo más largo. */
export const MAX_ROWS = 80;
export const MIN_QUERY = 2, MAX_PREFIX = 30;
/** Las de la lista del móvil que se dicen con dos letras: la tabla del servidor empieza en tres. */
const SHORT: CityRow[] = [['Nueva York', '', 'Estados Unidos', 'ny'], ['Ciudad de México', '', 'México', 'df'], ['Hong Kong', '', 'Hong Kong', 'hk'], ['Ea', 'Bizkaia', 'España', 'ea']];
export const shortRows = (text: string) => SHORT.filter((r) => r[3] === cityKey(text));

// Se busca con cada letra: normalizar miles de nombres cada vez se notaría en un móvil.
interface Forms { own: string; short: string; others: string[] }
const cache = new WeakMap<CityRow, Forms>();
const formsOf = (r: CityRow) => { let f = cache.get(r); if (!f) { const own = cityKey(r[0]); cache.set(r, f = { own, short: bare(own), others: r.slice(3).map((k) => k!.replace('~', '')) }); } return f; };

/** La misma ciudad, de filas distintas, con todos sus nombres: en la tabla, cada prefijo solo trae los que empiezan por él. */
export const joined = (rows: CityRow[]): CityRow[] => { const m = new Map<string, CityRow>(); for (const [city, region, country, ...others] of rows) { const k = [city, region, country].join('|'), r = m.get(k); if (r) r.push(...others); else m.set(k, [city, region, country, ...others]); } return [...m.values()]; };
const has = (r: CityRow, q: string) => { const { own, short, others } = formsOf(r); return own === q || short === q || others.includes(q); };
const starts = (r: CityRow, q: string) => { const { own, short, others } = formsOf(r); return [own, short, ...others].some((k) => k.startsWith(q)); };

/** «Coruña, A» es «A Coruña». Lo que va tras la coma solo se adelanta si es un artículo: «Cruïlles, Monells i Sant Sadurní de l'Heura» se queda como está. */
export const flip = (s: string) => s.replace(/’/g, "'").replace(/^(.*?)(?:, *| *\()(el|la|los|las|els|les|es|sa|ses|s'|l'|n'|o|a|os|as|illes)\)?$/i, (_, name, art) => (art.endsWith("'") ? art + name : `${art} ${name}`)).replace(/^./, (c) => c.toUpperCase());
/** Los dos nombres de «Alicante/Alacant», «Elche (Elx)», «Pamplona - Iruña» o «Maó-Mahón»; si solo hay uno, ese, con el artículo en su sitio. Un guion sin espacios también es de un nombre («Vila-real»): solo separa si es el único. */
export function namesIn(text: string): string[] {
  // «Coruña (A)» no son dos nombres.
  if (/^[^/()]+\([^/()]{1,6}\)$/.test(text.trim()) && !/\($|\)$/.test(flip(text.trim()))) return [flip(text.trim())];
  const split = (by: RegExp) => text.split(by).map((s) => flip(s.trim())).filter((s) => cityKey(s)), names = split(/[/()]|\s[-–—]|[-–—]\s/), halves = names.length > 1 ? names : split(/[-–—]/);
  return halves.length === 2 ? halves : [/,/.test(text) ? flip(text.trim()) : text];
}
/** Lo escrito, para comparar. Conserva dónde se separan los dos nombres. */
export const typedKey = (text: string) => namesIn(text).map(cityKey).join('/');

/** De mejor a peor: el nombre u otra forma exacta (primero España, después Portugal, que comparte nombres con Brasil, y las dudosas al final), un nombre que empieza así, otra forma que empieza así, una palabra del nombre. Dentro, España y después el orden de los datos (población). */
export function searchRows(rows: readonly CityRow[], text: string, limit = 6): City[] {
  const q = cityKey(text), hits: [number, CityRow][] = [];
  if (!q) return [];
  for (const r of rows) {
    const { own, short, others } = formsOf(r), spain = r[2] === 'España', start = q.length >= MIN_QUERY;
    const rank = own === q ? (spain ? 0 : r[2] === 'Portugal' ? 1.5 : 2) : short === q || others.includes(q) ? (spain ? 1 : r.includes(`~${q}`) ? 3 : 2)
      : !start ? -1 : own.startsWith(q) || short.startsWith(q) ? (spain ? 4 : 6) : others.some((a) => a.startsWith(q)) ? (spain ? 5 : 6) : own.includes(` ${q}`) ? 7 : -1;
    if (rank >= 0) hits.push([rank, r]);
  }
  // Con el artículo detrás: «Coruña, A».
  const turned = flip(text.trim());
  if (cityKey(turned) !== q) { const found = searchRows(rows, turned, limit); if (found.length) return found; }
  const [one, two] = namesIn(text).map(cityKey);
  // Un nombre doble que no está así: la que se llama de las dos maneras. La segunda puede estar a medias.
  if (!hits.length && two) for (const r of rows) if (has(r, one!) && starts(r, two)) hits.push([[one, two].includes(formsOf(r).own) ? 0 : 1, r]);
  return hits.sort((a, b) => a[0] - b[0] || Number(b[1][2] === 'España') - Number(a[1][2] === 'España')).slice(0, limit).map(([, r]) => ({ city: r[0], region: r[1], country: r[2] }));
}

/**
 * El nombre de la lista para una ciudad escrita de otra forma, o nada si no está o hay duda. El nombre propio manda sobre los alternativos. El país también puede venir de otra forma («Londres, Inglaterra»).
 * Un nombre doble («Alicante/Alacant») solo vale si hay una ciudad, y solo una, que se llama de las dos maneras: «El Palmar (Murcia)» no es Murcia. Entre varias, la que lo tiene como nombre propio: «Londres (London)» no es la City.
 */
export function canonical(rows: readonly CityRow[], city: string, country: string): City | undefined {
  const c = cityKey(countryName(country)), called = (q: string) => rows.filter((r) => has(r, q) && cityKey(r[2]) === c);
  const named = (q: string) => { const here = called(q); return here.find((x) => formsOf(x).own === q) ?? here.find((x) => !x.includes(`~${q}`)); };
  const both = (a: string, b: string) => { const both = called(a).filter((r) => has(r, b)), own = both.filter((r) => [a, b].includes(formsOf(r).own)), all = own.length ? own : both; return a === b ? named(a) : all.every((r) => r[0] === all[0]![0]) ? all[0] : undefined; };
  const [one, two] = namesIn(city).map(cityKey), r = named(cityKey(city)) ?? named(cityKey(flip(city.trim()))) ?? both(one!, two ?? one!);
  return r && { city: r[0], region: r[1], country: r[2] };
}
