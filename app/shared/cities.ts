// Ciudades: una sola forma de escribir cada una. Sin zod ni DOM: lo usan el navegador, el servidor y el script que genera los datos.
export interface City { city: string; country: string; region: string }

/** Para comparar nombres: sin tildes, mayúsculas ni signos. */
export const cityKey = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** «Palmas» también es «Las Palmas». */
export const bare = (key: string) => key.replace(/^(a|o|as|os|el|la|las|los|l|els|les|le|il|the) (?=.{3})/, '');

/** Fila de datos: nombre, región, país y las demás formas de escribirla, ya normalizadas. */
export type CityRow = [city: string, region: string, country: string, ...aliases: string[]];
/** Una lista sin cortar tiene todo lo que empieza por ese prefijo. Si está cortada, hay otra para cada prefijo más largo. */
export const MAX_ROWS = 80;
export const MIN_QUERY = 2, MAX_PREFIX = 30;

// Se busca con cada letra: normalizar miles de nombres cada vez se notaría en un móvil.
const keys = new WeakMap<CityRow, [string, string]>();
const keyOf = (r: CityRow) => { let k = keys.get(r); if (!k) { const own = cityKey(r[0]); keys.set(r, k = [own, bare(own)]); } return k; };

/** De mejor a peor: el nombre u otra forma exacta, un nombre que empieza así, otra forma que empieza así, una palabra del nombre. Dentro, primero España y después el orden de los datos (población). */
export function searchRows(rows: readonly CityRow[], text: string, limit = 6): City[] {
  const q = cityKey(text), hits: [number, CityRow][] = [];
  if (q.length < MIN_QUERY) return [];
  for (const r of rows) {
    const [k, short] = keyOf(r), alias = (ok: (a: string) => boolean) => { for (let i = 3; i < r.length; i++) if (ok(r[i]!)) return true; return false; };
    const other = k !== q && (short === q || alias((a) => a === q)), spain = r[2] === 'España';
    const rank = k === q || other ? (spain ? Number(other) : 2) : k.startsWith(q) || short.startsWith(q) ? 3 : alias((a) => a.startsWith(q)) ? 4 : k.includes(` ${q}`) ? 5 : -1;
    if (rank >= 0) hits.push([rank, r]);
  }
  return hits.sort((a, b) => a[0] - b[0] || Number(b[1][2] === 'España') - Number(a[1][2] === 'España')).slice(0, limit).map(([, r]) => ({ city: r[0], region: r[1], country: r[2] }));
}

/** El nombre de la lista para una ciudad escrita de otra forma, o nada si no está. El nombre propio manda sobre los alternativos. */
export function canonical(rows: readonly CityRow[], city: string, country: string): City | undefined {
  const q = cityKey(city), c = cityKey(country), here = rows.filter((r) => (keyOf(r)[0] === q || r.indexOf(q, 3) > 0) && cityKey(r[2]) === c);
  const r = here.find((x) => keyOf(x)[0] === q) ?? here[0];
  return r && { city: r[0], region: r[1], country: r[2] };
}
