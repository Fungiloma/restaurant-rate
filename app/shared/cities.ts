// Ciudades: una sola forma de escribir cada una. Sin zod ni DOM: lo usan el navegador, el servidor y el script que genera los datos.
export interface City { city: string; country: string; region: string }

/** Para comparar nombres: sin tildes, mayúsculas ni signos. */
export const cityKey = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** «Palmas» también es «Las Palmas». */
export const bare = (key: string) => key.replace(/^(a|o|as|os|el|la|las|los|l|els|les|le|il|the) (?=.{3})/, '');

/** Fila de datos: nombre, región, país y las demás formas de escribirla, ya normalizadas. Las que empiezan por «~» sirven para buscar, pero no para renombrar: pueden ser otro sitio. */
export type CityRow = [city: string, region: string, country: string, ...aliases: string[]];
/** Una lista sin cortar tiene todo lo que empieza por ese prefijo. Si está cortada, hay otra para cada prefijo más largo. */
export const MAX_ROWS = 80;
export const MIN_QUERY = 2, MAX_PREFIX = 30;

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

/** El nombre de la lista para una ciudad escrita de otra forma, o nada si no está o hay duda. El nombre propio manda sobre los alternativos. */
export function canonical(rows: readonly CityRow[], city: string, country: string): City | undefined {
  const q = cityKey(city), c = cityKey(country), here = rows.filter((r) => { const { own, short, others } = formsOf(r); return (own === q || short === q || others.includes(q)) && cityKey(r[2]) === c; });
  const r = here.find((x) => formsOf(x).own === q) ?? here.find((x) => !x.includes(`~${q}`));
  return r && { city: r[0], region: r[1], country: r[2] };
}
