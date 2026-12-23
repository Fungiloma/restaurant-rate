// Lo que comparten cities.ts y wikipedia.ts: leer las fuentes, situar un punto en su municipio y comparar nombres.
import { readFileSync } from 'node:fs';
import { cityKey } from '../shared/cities.ts';

export type Point = [lat: number, lon: number];
export interface Geo { geonameid: number; name: string; latitude: number; longitude: number; countrycode: string; population: number; admin1code: string; alternatenames: string[] }
/** Municipio del INE: código de cinco cifras y sus nombres oficiales. */
export interface Ine { code: string; names: string[] }

export const readJson = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
export const km = (a: Point, b: Point) => 111.2 * Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180));

/** «Coruña, A» es «A Coruña». Lo que va tras la coma solo se adelanta si es un artículo: «Cruïlles, Monells i Sant Sadurní de l'Heura» se queda como está. */
export const flip = (s: string) => s.replace(/^(.*), (el|la|los|las|els|les|es|sa|ses|s'|l'|n'|o|a|os|as|illes)$/i, (_, name, art) => (art.endsWith("'") ? art + name : `${art} ${name}`)).replace(/^./, (c) => c.toUpperCase());

export const municipalities = (dir: string): Ine[] => readJson<[string, string][]>(`${dir}/node_modules/all-spanish-cities/dist/data/cities.json`)
  .map(([code, raw]) => ({ code: code.slice(0, 5), names: raw.split('/').map(flip) }));

/** Números de GeoNames de los sitios de esas clases. */
const ofKind = async (dir: string, kind: RegExp) => {
  const { default: all } = await import(`${dir}/node_modules/all-the-cities/index.js`) as { default: { cityId: number; featureCode: string }[] };
  return new Set(all.filter((c) => kind.test(c.featureCode)).map((c) => c.cityId));
};
/** Barrios y lugares abandonados. */
export const notTowns = (dir: string) => ofKind(dir, /^PPL[XQHW]$/);
export const capitals = (dir: string) => ofKind(dir, /^PPLC$/);

type Ring = Point[];
/** Términos municipales del IGN. `at` da el código del que contiene el punto, o del más cercano si cae en el mar o en una raya. */
export function map(dir: string) {
  const t = readJson<{ transform: { scale: Point; translate: Point }; arcs: Point[][]; objects: { municipalities: { geometries: { id: string; type: string; arcs: number[][] | number[][][] }[] } } }>(`${dir}/node_modules/es-atlas/es/municipalities.json`);
  const arcs = t.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]): Point => [(y += dy) * t.transform.scale[1] + t.transform.translate[1], (x += dx) * t.transform.scale[0] + t.transform.translate[0]]); });
  const ring = (ids: number[]): Ring => ids.flatMap((i) => (i < 0 ? [...arcs[~i]!].reverse() : arcs[i]!));
  const shapes = t.objects.municipalities.geometries.filter((g) => Number(g.id.slice(0, 2)) <= 52).map((g) => {
    const rings = (g.type === 'Polygon' ? g.arcs as number[][] : (g.arcs as number[][][]).flat()).map(ring), all = rings.flat();
    const lat = all.map((p) => p[0]), lon = all.map((p) => p[1]);
    return { code: g.id, rings, box: [Math.min(...lat), Math.max(...lat), Math.min(...lon), Math.max(...lon)] as const };
  });
  const byCode = new Map(shapes.map((s) => [s.code, s]));
  const inside = (rings: Ring[], [y, x]: Point) => rings.reduce((odd, r) => {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i]![0] > y) !== (r[j]![0] > y) && x < (r[j]![1] - r[i]![1]) * (y - r[i]![0]) / (r[j]![0] - r[i]![0]) + r[i]![1]) odd = !odd;
    return odd;
  }, false);
  const away = (s: (typeof shapes)[number], p: Point) => (inside(s.rings, p) ? 0 : Math.min(...s.rings.flat().map((q) => km(p, q))));
  return {
    at: (p: Point) => {
      const near = shapes.filter(({ box: b }) => p[0] > b[0] - 0.05 && p[0] < b[1] + 0.05 && p[1] > b[2] - 0.05 && p[1] < b[3] + 0.05);
      return (near.find((s) => inside(s.rings, p)) ?? near.map((s) => [away(s, p), s] as const).sort((a, b) => a[0] - b[0])[0]?.[1])?.code;
    },
    /** Kilómetros del punto al término municipal; nada si no hay plano. */
    away: (code: string, p: Point) => { const s = byCode.get(code); return s && away(s, p); },
  };
}

/** Palabras con significado: sin artículos ni preposiciones. */
export const words = (key: string) => key.split(' ').filter((w) => !/^(a|o|as|os|el|la|los|las|els|les|es|sa|ses|l|s|n|d|de|del|do|da|dos|das|dels|des|i|y|e|en|the|le|du)$/.test(w));
export const squash = (key: string) => words(key).join('') || key.replaceAll(' ', '');
const edits = (a: string, b: string) => {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + Number(a[i - 1] !== b[j - 1]))); prev = row; }
  return prev[b.length]!;
};
/** Las palabras de `a` están en `b`, seguidas y en el mismo orden. */
export const within = (a: string, b: string) => { const x = words(a).join(' '); return !!x && ` ${words(b).join(' ')} `.includes(` ${x} `); };
/** Otra grafía del mismo nombre («Sanjenjo», «Sanxenxo»), no otro nombre («San Juan», «Poio»). */
export const similar = (a: string, b: string) => { const x = squash(a), y = squash(b); return edits(x, y) / Math.max(x.length, y.length) <= 0.34; };
export const plain = (title: string) => title.replace(/\s*[(,].*$/, '').trim();
export const key = cityKey;
