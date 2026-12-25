// Genera la lista de ciudades: public/ciudades.json (España y ciudades grandes, para puntuar sin conexión) y ciudades.sql (todo el mundo, para D1).
// Uso: node scripts/cities.ts <carpeta>. Solo hace falta para actualizar los datos. Con las mismas versiones (y Node 22, de donde salen los nombres de los países) da los mismos ficheros. La carpeta se prepara así:
//   npm init -y && npm i --ignore-scripts all-spanish-cities@2.3.0 es-atlas@0.6.0 all-the-cities@3.1.0 cities.json@1.1.67
//   pip download --no-deps geonamescache==3.0.2 && unzip -j geonamescache-*.whl geonamescache/data/cities500.json
//   curl -O https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/10m_cultural/ne_10m_populated_places.dbf
// De dónde sale cada cosa:
//   all-spanish-cities   municipios, provincias y comunidades del INE (MIT)
//   es-atlas             términos municipales del IGN, para saber en qué municipio cae cada punto (CC BY 4.0)
//   cities500.json       GeoNames, sitios de todo el mundo con coordenadas, población y otros nombres (CC BY 4.0)
//   all-the-cities       GeoNames, qué sitios son barrios o están abandonados (CC BY 4.0)
//   cities.json          GeoNames, nombres de las regiones (CC BY 4.0)
//   ne_10m_…dbf          Natural Earth, nombre en español de las ciudades del mundo (dominio público)
// Y dos ficheros que sí están en el repositorio: scripts/datos/wikipedia.json, nombres en castellano de es.wikipedia (lo hace scripts/wikipedia.ts; CC BY-SA 4.0), y scripts/datos/correcciones.ts, lo corregido a mano.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bare, cityKey, MAX_PREFIX, MAX_ROWS, type CityRow } from '../shared/cities.ts';
import { ALSO, APART, COUNTRIES, DESTINATIONS, FIRST, LOCALITIES, NAMES, SAME, SECOND, SKIP } from './datos/correcciones.ts';
import { capitals, flip, km, map, municipalities, notTowns, readJson, similar, squash, within, words, type Geo, type Point } from './lugares.ts';

const dir = resolve(process.argv[2]!), ine = `${dir}/node_modules/all-spanish-cities/dist/data`;
/** `visited`: destino muy visitado, que solo por eso va también en el móvil. `known`: ciudad grande, capital o destino elegido a mano, que va en el móvil. `sure`: nombres oficiales y en castellano. `also`: los demás de GeoNames, menos fiables. */
interface Entry { name: string; region: string; country: string; pop: number; at: Point; sure: Set<string>; also: Set<string>; code?: string; town?: string; local?: string; known?: boolean; visited?: boolean; island?: boolean }

const CORE_POP = 300_000;
/** Países a los que más se va: en el móvil van también sus ciudades de más de 100.000. */
const NEAR = /^(PT|FR|IT|MA|BE|NL|CH|AT|IE|GR)$/;
const countryNames = new Intl.DisplayNames('es', { type: 'region' });
const countryOf = (cc: string) => COUNTRIES[cc] ?? countryNames.of(cc)!;
const wiki = readJson<{ municipios: Record<string, [number, number, ...string[]]>; mundo: Record<string, string> }>('scripts/datos/wikipedia.json');
const barrios = await notTowns(dir), capital = await capitals(dir);
const geo = Object.values(readJson<Record<string, Geo>>(`${dir}/cities500.json`)).filter((g) => !barrios.has(g.geonameid) && !SKIP[g.geonameid] && !/^(circo\w*scrizione|quartiere|arrondissement|sector \d)/i.test(g.name)).sort((a, b) => b.population - a.population);
const admin1 = new Map(readJson<{ code: string; name: string }[]>(`${dir}/node_modules/cities.json/admin1.json`).map((x) => [x.code, x.name]));
const spot = (g: Geo): Point => [g.latitude, g.longitude];
const latin = /^[\p{Script=Latin}\p{M}\s'’.\-]+$/u;
const keysOf = (names: Iterable<string>) => new Set([...names].map(cityKey).filter(Boolean));
const titles = (g: Geo) => [...keysOf([g.name, ...g.name.split('/'), g.name.replace(/ \(.*/, '')])];
// Los códigos de aeropuerto y las formas de una o dos letras solo estorban.
const others = (g: Geo) => keysOf(g.alternatenames.filter((a) => a.length > 2 && a.length < 60 && latin.test(a) && !/^[A-Z]{3}$/.test(a)));

// ── Nombre en español (Natural Earth) ──
const spanish = new Map<number, { name: string; at: Point }>();
{
  const b = readFileSync(`${dir}/ne_10m_populated_places.dbf`), rows = b.readUInt32LE(4), head = b.readUInt16LE(8), size = b.readUInt16LE(10);
  const at = new Map<string, [number, number]>();
  for (let p = 32, o = 1; b[p] !== 13; p += 32) { at.set(b.subarray(p, p + 11).toString('latin1').split('\0')[0]!, [o, b[p + 16]!]); o += b[p + 16]!; }
  const field = (i: number, k: string) => { const [o, l] = at.get(k)!; return b.subarray(head + i * size + o, head + i * size + o + l).toString('utf8').trim(); };
  for (let i = 0; i < rows; i++) if (field(i, 'NAME_ES')) spanish.set(Number(field(i, 'GEONAMESID')), { name: field(i, 'NAME_ES'), at: [Number(field(i, 'LATITUDE')), Number(field(i, 'LONGITUDE'))] });
}

// ── España: municipios del INE ──
const PROVINCE: Record<string, string> = { '03': 'Alicante', 12: 'Castellón', 46: 'Valencia' };
const provinceRows = readJson<string[][]>(`${ine}/provinces.json`), communities = new Map(readJson<string[][]>(`${ine}/autonomies.json`).map((a) => [a[0]!, a[1]!]));
const provinces = new Map(provinceRows.map((p) => [p[0]!, PROVINCE[p[0]!] ?? flip(p[1]!.split('/')[0]!)]));
const provinceOf = (code: string) => provinces.get(code.slice(0, 2))!;
const ground = map(dir);
const towns = municipalities(dir).map(({ code, names }): Entry => {
  const second = names.length > 1 && (SECOND.includes(names[0]!) || (/^(03|12|46)/.test(code) && !FIRST.includes(names[0]!)));
  const [lat, lon, ...forms] = wiki.municipios[code] ?? [NaN, NaN];
  return { name: NAMES[code] ?? names[second ? 1 : 0]!, region: provinceOf(code), country: 'España', pop: 0, at: [lat, lon], sure: keysOf([...names, ...forms, ...(ALSO[code] ?? [])]), also: new Set(), code };
});
const townOf = new Map(towns.map((t) => [t.code!, t]));

// ── España: a cada municipio, su población de GeoNames ──
/** Kilómetros a partir de los cuales nunca son el mismo sitio. */
const FAR = 10;
const spain = geo.filter((g) => g.countrycode === 'ES').map((g) => ({ g, at: spot(g), home: townOf.get(ground.at(spot(g))!)!, keys: titles(g) }));
type Place = (typeof spain)[number];
/** Cuánto se parecen: 3 mismo nombre, 2 junto o separado, 1 otra grafía o una parte del nombre del municipio. La capital que se llama de otra forma (Murgia, en Zuia) es otra localidad. */
const match = (p: Place, t: Entry) => {
  const names = [cityKey(t.name), ...t.sure];
  if (p.keys.some((k) => names.includes(k))) return 3;
  if (p.keys.some((k) => names.some((n) => squash(n) === squash(k)))) return 2;
  return p.home === t && names.some((n) => within(p.keys[0]!, n) || similar(p.keys[0]!, n) || (within(n, p.keys[0]!) && !/^(puerto|port|playa|platja|estacion|cala|cases|colonia) /.test(p.keys[0]!))) ? 1 : 0;
};
const byName = new Map<string, Entry[]>();
for (const t of towns) for (const k of new Set([cityKey(t.name), ...t.sure].map(squash))) byName.set(k, [...(byName.get(k) ?? []), t]);
const distance = (p: Place, t: Entry) => (Number.isNaN(t.at[0]) ? ground.away(t.code!, p.at) ?? Infinity : km(p.at, t.at));
const pairs = spain.flatMap((p) => [...new Set([p.home, ...p.keys.flatMap((k) => byName.get(squash(k)) ?? [])])].map((t) => ({ p, t, level: match(p, t), far: distance(p, t) })))
  // En otro término municipal solo puede ser un error de coordenadas: tiene que estar pegado.
  .filter((x) => x.level && x.far < (x.p.home === x.t ? FAR : 4))
  .sort((a, b) => b.level - a.level || Number(b.p.home === b.t) - Number(a.p.home === a.t) || b.p.g.population - a.p.g.population);
const seat = new Map<Entry, Place>(), used = new Set<Place>();
/** Suma las formas de un sitio, si son otra grafía del nombre o lo contienen: GeoNames mezcla las de sus parroquias («San Juan» en Poio). */
const absorb = (e: Entry, g: Geo) => {
  const names = [cityKey(e.name), ...e.sure];
  for (const k of [...titles(g), ...others(g)]) if (names.some((n) => similar(k, n) || within(k, n) || within(n, k))) e.also.add(k);
  e.pop = Math.max(e.pop, g.population, 1);
};
for (const { p, t, level } of pairs) {
  if (used.has(p) || (seat.has(t) && (level < 2 || km(p.at, seat.get(t)!.at) > (level === 3 ? 6 : 4)))) continue;
  if (!seat.has(t)) { seat.set(t, p); if (Number.isNaN(t.at[0])) t.at = p.at; }
  used.add(p); absorb(t, p.g);
}
// GeoNames da a veces la población de un municipio a una aldea homónima lejana (Andosilla, a 22 km de Andosilla). No es otro pueblo: se aprovecha la población y se descarta el sitio.
const community = new Map(provinceRows.map((p) => [p[0]!, p[2]!])), same = (a: Entry, b: Entry) => community.get(a.code!.slice(0, 2)) === community.get(b.code!.slice(0, 2));
for (const p of spain) {
  if (used.has(p)) continue;
  if (!seat.has(p.home) && [...others(p.g)].some((k) => p.home.sure.has(k))) p.home.pop = Math.max(p.home.pop, p.g.population);
  const t = SAME[p.g.geonameid] ? townOf.get(SAME[p.g.geonameid]!) : p.keys.flatMap((k) => byName.get(squash(k)) ?? []).find((t) => t !== p.home && same(t, p.home) && match(p, t) === 3 && [undefined, 0, p.g.population].includes(seat.get(t)?.g.population));
  if (!t) continue;
  if (SAME[p.g.geonameid]) for (const k of p.keys) t.sure.add(k);
  t.pop = Math.max(t.pop, p.g.population); used.add(p);
}

// ── España: localidades que no son municipio ──
const local = (name: string, at: Point, pop: number, also: string[] = []): Entry => { const code = ground.at(at)!; return { name, region: provinceOf(code), country: 'España', pop, at, sure: keysOf([name, ...also]), also: new Set(), town: townOf.get(code)?.name }; };
const chosen = LOCALITIES.filter((l) => !l.country).map((l): Entry => ({ ...local(l.name, l.at, 1, l.also), island: l.island }));
const big = [...seat].filter(([t]) => t.pop >= 150_000), villages: Entry[] = [];
for (const p of spain) {
  if (used.has(p)) continue;
  const hit = [...chosen, ...villages].find((e) => km(e.at, p.at) < 5 && p.keys.some((k) => [...e.sure].some((n) => squash(n) === squash(k))));
  if (hit) { absorb(hit, p.g); continue; }
  // En el término de una ciudad grande y cerca de ella no es un pueblo, sino un barrio; y en Madrid, en todo el término.
  if (big.some(([t, s]) => p.home === t && (km(s.at, p.at) < 9 || t.pop > 1_000_000))) continue;
  const e = local(NAMES[p.g.geonameid] ?? p.g.name.split('/')[0]!.replace(/^./, (c) => c.toUpperCase()), p.at, p.g.population); absorb(e, p.g); villages.push(e);
}

// ── Mundo: GeoNames ──
const abroad = LOCALITIES.filter((l) => l.country).map((l): Entry => ({ name: l.name, region: l.region ?? '', country: l.country!, pop: 1, at: l.at, sure: keysOf([l.name, ...(l.also ?? [])]), also: new Set(), local: cityKey(l.name), known: true }));
const world: Entry[] = [...abroad], grid = new Map<string, Entry[]>();
const cell = (p: Point, y = 0, x = 0) => `${Math.floor(p[0] * 10) + y}|${Math.floor(p[1] * 10) + x}`;
const around = (p: Point) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].flatMap((x) => grid.get(cell(p, y, x)) ?? []));
const place = (e: Entry) => { const c = cell(e.at); grid.set(c, [...(grid.get(c) ?? []), e]); };
world.forEach(place);
for (const g of geo) {
  if (g.countrycode === 'ES') continue;
  // Algún número de Natural Earth es de otra ciudad homónima: Praga lleva el de la de Oklahoma.
  const ne = spanish.get(g.geonameid), es = ne && km(ne.at, spot(g)) < 50 ? ne.name : undefined, also = others(g), country = countryOf(g.countrycode), keys = titles(g);
  // El mismo sitio repetido con otra grafía («Zürich» junto a «Zúrich»).
  const twin = around(spot(g)).find((e) => e.country === country && km(e.at, spot(g)) < 8 && keys.some((k) => e.sure.has(k) || (e.also.has(k) && similar(k, cityKey(e.name)))));
  if (twin) { for (const k of [...keys, ...also]) twin.also.add(k); twin.pop = Math.max(twin.pop, g.population); twin.visited ||= DESTINATIONS.has(g.geonameid); continue; }
  const name = NAMES[g.geonameid] ?? wiki.mundo[g.geonameid] ?? (es && (also.has(cityKey(es)) || keys.includes(cityKey(es))) && !/[(),]/.test(es) ? es : g.name.replace(/\s*[(/,].*$/, ''));
  const e: Entry = { name, region: admin1.get(`${g.countrycode}.${g.admin1code}`) ?? '', country, pop: g.population, at: spot(g), sure: keysOf([name, g.name, ...(ALSO[g.geonameid] ?? [])]), also: new Set([...keys, ...also]), local: keys[0]!, visited: DESTINATIONS.has(g.geonameid), known: g.population >= (NEAR.test(g.countrycode) ? 100_000 : CORE_POP) || capital.has(g.geonameid) };
  world.push(e); place(e);
}

// ── Un nombre, un sitio: dentro de un país el mayor se queda el nombre y los demás llevan la región ──
const all = [...towns, ...[...chosen, ...villages, ...world].sort((a, b) => Number(!!b.island) - Number(!!a.island) || b.pop - a.pop)];
all.splice(0, towns.length, ...towns.sort((a, b) => b.pop - a.pop));
const id = (k: string, e: Entry) => `${k}|${e.country}`;
// «Frankfurt» es antes la grande, aunque se llame «Fráncfort»: la pequeña lleva la región.
const famous = new Map<string, Entry>();
for (const e of all) if (e.pop >= (e.country === 'España' ? 5000 : CORE_POP)) for (const k of e.country === 'España' ? e.sure : [...e.sure, ...e.also]) if (!famous.has(id(k, e))) famous.set(id(k, e), e);
const taken = new Map<string, Entry>(), final: Entry[] = [], lost: string[] = [];
for (const e of all) {
  const own = cityKey(e.name), star = famous.get(id(own, e)), shy = !e.code && !e.island && star && star !== e && star.pop >= 10 * e.pop;
  // Si el otro es de la misma provincia, la provincia no los distingue: va el municipio.
  const near = e.town && [star, taken.get(id(own, e))].some((x) => x && x !== e && x.region === e.region);
  const name = [...(shy ? [] : [e.name]), ...(e.region && !near ? [`${e.name} (${e.region})`] : []), ...(e.town ? [`${e.name} (${e.town})`] : [])].find((n) => !taken.has(id(cityKey(n), e)));
  if (!name) { lost.push(`${e.name}, ${e.country}`); continue; }
  e.sure.add(own); e.name = name; taken.set(id(cityKey(name), e), e); final.push(e);
}
final.sort((a, b) => b.pop - a.pop);

// ── Formas dudosas: las que también podrían ser otro sitio del país solo sirven para buscar («~») ──
const owners = new Map<string, Entry[]>();
const famed = new Set(final.filter((e) => e.country !== 'España' && e.known).map((e) => cityKey(e.name)));
// Un pueblo español no tapa a una ciudad conocida de fuera por un alias («Montreal», Mont-ral).
const hides = (e: Entry, k: string) => e.country === 'España' && k !== bare(cityKey(e.name)) && famed.has(k) && (e.pop < 20_000 || !e.sure.has(k));
const forms = (e: Entry) => { const own = cityKey(e.name), ks = new Set([bare(own), ...[...e.sure, ...e.also].flatMap((k) => [k, bare(k)])]); ks.delete(own); return [...ks].filter((k) => !hides(e, k)); };
const named = new Set(final.map((e) => cityKey(e.name)));
for (const e of final) for (const k of forms(e)) { const l = owners.get(id(k, e)); if (l) l.push(e); else owners.set(id(k, e), [e]); }
// «San Juan» también puede ser San Juan de Aznalfarache.
const starts = new Map<string, Entry[]>();
for (const e of final) if (e.country === 'España') for (const k of new Set([cityKey(e.name), ...e.sure].flatMap((n) => [n, bare(n)]).flatMap((n) => { const w = n.split(' '); return w.slice(1).map((_, i) => w.slice(0, i + 1).join(' ')); }))) starts.set(k, [...(starts.get(k) ?? []), e]);
const clear = (e: Entry, k: string) => {
  // Las formas raras de GeoNames ceden ante la ciudad que se llama así en cualquier país («Cancún» no es Changchun).
  if (taken.has(id(k, e)) || (e.country !== 'España' && !e.sure.has(k) && named.has(k))) return false;
  // El nombre a medias («Mollet») solo es de una ciudad diez veces mayor que las demás que empiezan así («Jerez»). A muchos pueblos les falta la población: uno pequeño no se compara.
  const half = [cityKey(e.name), ...e.sure].some((n) => [n, bare(n)].some((m) => m.startsWith(`${k} `)));
  if (e.country === 'España' && starts.get(k)?.some((x) => (half ? x !== e && (e.pop < 20_000 || 10 * x.pop > e.pop) : 10 * x.pop > e.pop))) return false;
  const rest = owners.get(id(k, e))!.filter((x) => x !== e);
  return rest.every((x) => (e.sure.has(k) && !x.sure.has(k)) || (e.pop >= 20_000 && e.pop >= 10 * x.pop && (e.sure.has(k) || !x.sure.has(k))));
};
// Lo que se dice para abreviar una ciudad: «Jerez», «Santa Cruz», «Las Palmas».
const GENERIC = /^(san|santa|sant|santo|villa|vila|villar|puerto|torre|castillo|castell|puebla|monte|virgen|nuestra|valle|playa)$/;
const heads = (e: Entry) => {
  const own = cityKey(e.name).split(' ');
  return e.country !== 'España' || e.pop < 5000 ? [] : own.slice(1).map((_, i) => own.slice(0, i + 1)).filter((w) => words(w.at(-1)!).length && !GENERIC.test(w.at(-1)!) && w.join('').length > 3).map((w) => w.join(' ')).filter((k) => e.pop >= 20_000 || !famed.has(k));
};
const rows = new Map(final.map((e): [Entry, CityRow] => {
  // Las que son solo el principio del nombre ya se encuentran sin ponerlas: así, al buscar, no se cuela la pequeña delante de la grande.
  const own = cityKey(e.name), short = bare(own), out = [...forms(e)].flatMap((k) => (clear(e, k) ? (k === short ? [] : [k]) : e.country === 'España' && own.startsWith(`${k} `) ? [] : [`~${k}`]));
  for (const k of heads(e)) if (k !== short && !out.includes(k) && !out.includes(`~${k}`)) out.push(`~${k}`);
  // Fuera de España la región solo hace falta si va en el nombre.
  return [e, [e.name, e.country === 'España' ? e.region : '', e.country, ...out]];
}));

// ── Comprobaciones: nada repetido al lado ──
const apart = new Set(APART.map((p) => p.map(cityKey).sort().join('|'))), twins: string[] = [];
const iberia = final.filter((e) => e.country === 'España' && !Number.isNaN(e.at[0])).sort((a, b) => a.at[0] - b.at[0]);
iberia.forEach((a, i) => {
  for (let j = i + 1; j < iberia.length && iberia[j]!.at[0] - a.at[0] < 0.045; j++) {
    const b = iberia[j]!, [x, y] = [a, b].map((e) => cityKey(e.name.replace(/ \(.*/, ''))) as [string, string];
    // Dos municipios nunca son el mismo sitio.
    if ((a.code && b.code) || km(a.at, b.at) > 5 || !(within(x, y) || within(y, x) || similar(x, y) || [...a.sure].some((k) => b.sure.has(k))) || apart.has([x, y].sort().join('|'))) continue;
    twins.push(`${a.name}${a.code ? '' : '*'} / ${b.name}${b.code ? '' : '*'} (${a.region}, ${km(a.at, b.at).toFixed(1)} km)`);
  }
});
if (twins.length) throw new Error(`Posibles repetidas. Las que sean dos sitios van a APART en scripts/datos/correcciones.ts:\n${twins.join('\n')}`);

// ── Para el móvil: España entera, las ciudades grandes y los destinos muy visitados ──
const core = final.filter((e) => e.country === 'España' || e.known || e.visited);
// Fuera de España sobran también las formas que empiezan casi igual que el nombre: ya salen al escribirlo. Las puestas a mano se quedan todas.
const byHand = keysOf(Object.values(ALSO).flat());
const slim = core.map((e) => {
  const [name, region, country, ...ks] = rows.get(e)!, own = cityKey(name);
  // Las dudosas que solo da GeoNames no renombran nada: basta con que las encuentre el servidor.
  if (country === 'España') { const short = heads(e); return [name, region, '', ...ks.filter((k) => { const x = k!.replace('~', ''); return x === k || x === bare(own) || e.sure.has(x) || short.includes(x); })]; }
  return [name, region, country, ...ks.filter((k) => { const x = k!.replace('~', ''); return x === e.local || k === `~${bare(own)}` || (x === k && byHand.has(x) && e.sure.has(x)) || (x === k && x.slice(0, 4) !== own.slice(0, 4)); })];
});
// Los nombres de src/zones.ts.
const ZONE: Record<string, string> = { 'Principado de Asturias': 'Asturias', Cataluña: 'Catalunya', 'País Vasco': 'Euskadi', 'Comunidad de Madrid': 'Madrid', 'Región de Murcia': 'Murcia', 'Comunidad Foral de Navarra': 'Navarra' };
const zones = Object.fromEntries(provinceRows.map((p) => { const n = communities.get(p[2]!)!.replace(/^(.*), (.+)$/, '$2 $1'); return [provinces.get(p[0]!), ZONE[n] ?? n]; }));
const countries = [...new Set(geo.map((g) => countryOf(g.countrycode)))].sort((a, b) => a.localeCompare(b, 'es'));
const json = JSON.stringify({ zones, countries, cities: slim });
writeFileSync('public/ciudades.json', json);

// ── Para el servidor: por cada prefijo, sus mejores filas. Solo se alarga el prefijo si la lista no cabe ──
const buckets: [string, string][] = [];
const split = (p: string, items: [string, CityRow][]) => {
  const rows = [...new Set(items.map(([, r]) => r))], full = rows.length > MAX_ROWS;
  // Lo que se llama justo así va siempre, aunque la lista esté cortada.
  const exact = full ? items.filter(([k]) => k === p).map(([, r]) => r) : [];
  const show = full ? [...new Set([...exact, ...rows])].slice(0, Math.max(MAX_ROWS, exact.length)) : rows;
  buckets.push([p, JSON.stringify(show.map((r) => [...r.slice(0, 3), ...r.slice(3).filter((k) => k!.replace('~', '').startsWith(p))]))]);
  if (full && p.length < MAX_PREFIX) group(items.filter(([k]) => k.length > p.length), p.length + 1);
};
const group = (items: [string, CityRow][], n: number) => {
  const m = new Map<string, [string, CityRow][]>();
  for (const it of items) { const p = it[0].slice(0, n); const l = m.get(p); if (l) l.push(it); else m.set(p, [it]); }
  for (const [p, l] of m) if (!p.endsWith(' ')) split(p, l); else group(l, n + 1);
};
group(final.flatMap((e) => { const r = rows.get(e)!, own = cityKey(e.name); return [...new Set([own, bare(own), ...r.slice(3).map((k) => k!.replace('~', ''))])].map((k): [string, CityRow] => [k, r]); }), 3);
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
// Se rehace la tabla: vaciarla contaría en D1 como otras tantas filas escritas.
const sql = ['DROP TABLE IF EXISTS cities;', readFileSync('migrations/0002_cities.sql', 'utf8').replace(/^--.*\n/gm, '').trim()];
let batch: string[] = [], size = 0;
const flush = () => { if (batch.length) sql.push(`INSERT INTO cities (prefix, rows) VALUES ${batch.join(',')};`); batch = []; size = 0; };
for (const [p, r] of buckets) { const v = `(${q(p)},${q(r)})`; if (size + v.length > 80_000) flush(); batch.push(v); size += v.length; }
flush();
writeFileSync('ciudades.sql', sql.join('\n'));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
console.log({ lugares: final.length, enElMovil: core.length, deEspaña: iberia.length, paises: countries.length, prefijos: buckets.length, mayor: Math.max(...buckets.map((b) => b[1].length)), sinNombre: lost.length, 'ciudades.json': sha(json), 'ciudades.sql': sha(sql.join('\n')) });
if (process.env.DEBUG) writeFileSync(process.env.DEBUG, JSON.stringify({ lost, parts: [...seat].filter(([t, p]) => match(p, t) < 2).map(([t, p]) => `${p.g.name} > ${t.name} ${distance(p, t).toFixed(1)}`), final: final.map((e) => ({ ...e, sure: [...e.sure], also: [...e.also] })), unseated: towns.filter((t) => !seat.has(t)).map((t) => `${t.name} (${t.region})`) }));
