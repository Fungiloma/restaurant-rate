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
  return hits.sort((a, b) => a[0] - b[0] || Number(b[1][2] === 'España') - Number(a[1][2] === 'España')).slice(0, limit).map(([, r]) => ({ city: r[0], region: r[1], country: r[2] }));
}

/** El nombre de la lista para una ciudad escrita de otra forma, o nada si no está o hay duda. El nombre propio manda sobre los alternativos. El país también puede venir de otra forma («Londres, Inglaterra»). */
export function canonical(rows: readonly CityRow[], city: string, country: string): City | undefined {
  const q = cityKey(city), c = cityKey(countryName(country)), here = rows.filter((r) => { const { own, short, others } = formsOf(r); return (own === q || short === q || others.includes(q)) && cityKey(r[2]) === c; });
  const r = here.find((x) => formsOf(x).own === q) ?? here.find((x) => !x.includes(`~${q}`));
  return r && { city: r[0], region: r[1], country: r[2] };
}
