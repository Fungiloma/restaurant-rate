// Genera la lista de ciudades: public/ciudades.json (España y ciudades grandes, para puntuar sin conexión) y ciudades.sql (todo el mundo, para D1).
// Uso: node scripts/cities.ts <carpeta>. Solo hace falta para actualizar los datos. La carpeta lleva, tal como se descargan:
//   cities500.json   GeoNames, dentro del paquete geonamescache de PyPI (CC BY 4.0)
//   admin1.json      regiones de GeoNames, del paquete cities.json de npm (CC BY 4.0)
//   feature.json     { geonameid: código } de barrios y lugares abandonados, del paquete all-the-cities de npm
//   spain.json, provinces.json, autonomies.json   municipios del INE, del paquete all-spanish-cities de npm (MIT)
//   ne.dbf           ne_10m_populated_places de Natural Earth, de donde sale el nombre en español (dominio público)
import { readFileSync, writeFileSync } from 'node:fs';
import { bare, cityKey, MAX_PREFIX, MAX_ROWS, type CityRow } from '../shared/cities.ts';

const dir = process.argv[2]!;
const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
interface Geo { geonameid: number; name: string; latitude: number; longitude: number; countrycode: string; population: number; admin1code: string; alternatenames: string[] }
interface Entry { name: string; region: string; country: string; cc: string; pop: number; keys: Set<string>; ine?: boolean; local?: string }

const CORE_POP = 300_000;
const countryNames = new Intl.DisplayNames('es', { type: 'region' });
const geo: Geo[] = Object.values(read('cities500.json'));
const feature: Record<string, string> = read('feature.json');
const admin1 = new Map<string, string>(read('admin1.json').map((x: { code: string; name: string }) => [x.code, x.name]));

// ── Nombre en español (Natural Earth) ──
const spanish = new Map<number, string>();
{
  const b = readFileSync(`${dir}/ne.dbf`), rows = b.readUInt32LE(4), head = b.readUInt16LE(8), size = b.readUInt16LE(10);
  const at = new Map<string, [number, number]>();
  for (let p = 32, o = 1; b[p] !== 13; p += 32) { at.set(b.subarray(p, p + 11).toString('latin1').split('\0')[0]!, [o, b[p + 16]!]); o += b[p + 16]!; }
  const field = (i: number, k: string) => { const [o, l] = at.get(k)!; return b.subarray(head + i * size + o, head + i * size + o + l).toString('utf8').trim(); };
  for (let i = 0; i < rows; i++) if (field(i, 'NAME_ES')) spanish.set(Number(field(i, 'GEONAMESID')), field(i, 'NAME_ES'));
}

// ── España: municipios del INE ──
const flip = (s: string) => s.replace(/^(.*), (.+)$/, (_, name, art) => (art.endsWith("'") ? art + name : `${art} ${name}`)).replace(/^./, (c) => c.toUpperCase());
const PROVINCE: Record<string, string> = { '03': 'Alicante', 12: 'Castellón', 46: 'Valencia' };
const provinces = new Map<string, string>(read('provinces.json').map((p: string[]) => [p[0]!, PROVINCE[p[0]!] ?? flip(p[1]!.split('/')[0]!)]));
const community = new Map<string, string>(read('provinces.json').map((p: string[]) => [p[0]!, p[2]!]));
const communities = new Map<string, string>(read('autonomies.json').map((a: string[]) => [a[0]!, a[1]!]));
// Con dos nombres oficiales se muestra el castellano, que es el idioma de la app. El INE no dice cuál es: en la Comunitat Valenciana va el segundo.
const SECOND = new Set(['Laudio', 'Erriberagoitia', 'Agurain', 'Arrasate', 'Donostia', 'Altsasu', 'Abaurregaina', 'Abaurrepea', 'Auritz', 'Olazti', 'Orreaga', 'Doneztebe', 'Urdazubi', 'Luzaide', 'Hiriberri', 'Karrantza Harana', 'Urduña']);
const FIRST = new Set(['Chilches', 'Suera']);
const RENAME: Record<string, string> = { València: 'Valencia' };
// Formas en castellano que GeoNames no trae.
const ALSO: Record<string, string> = { Terrassa: 'Tarrasa' };
const entries: Entry[] = [];
const byKey = new Map<string, Entry[]>();
for (const [code, raw] of read('spain.json') as [string, string][]) {
  const prov = code.slice(0, 2), names = raw.split('/').map(flip), second = names.length > 1 && (SECOND.has(names[0]!) || (['03', '12', '46'].includes(prov) && !FIRST.has(names[0]!)));
  const official = second ? names[1]! : names[0]!, name = RENAME[official] ?? official;
  const e: Entry = { name, region: provinces.get(prov)!, country: 'España', cc: community.get(prov)!, pop: 0, keys: new Set([official, ...names, ALSO[official] ?? ''].map(cityKey).filter(Boolean)), ine: true };
  entries.push(e);
  for (const k of new Set([cityKey(name), ...e.keys])) byKey.set(k, [...(byKey.get(k) ?? []), e]);
}

// ── Mundo: GeoNames ──
const ES_ADMIN: Record<string, string> = { 51: '01', 52: '02', 34: '03', '07': '04', 53: '05', 39: '06', 55: '07', 54: '08', 56: '09', 60: '10', 57: '11', 58: '12', 29: '13', 31: '14', 32: '15', 59: '16', 27: '17', CE: '18', ME: '19' };
const latin = /^[\p{Script=Latin}\p{M}\s'’.\-]+$/u;
const near: { e: Entry; g: Geo }[] = [], villages: { e: Entry; g: Geo }[] = [];
for (const g of geo.sort((a, b) => b.population - a.population)) {
  if (feature[g.geonameid] || /^(circo\w*scrizione|quartiere|arrondissement|sector \d)/i.test(g.name)) continue;
  // Los códigos de aeropuerto y las formas de una o dos letras solo estorban.
  const alts = g.alternatenames.filter((a) => a.length > 2 && a.length < 60 && latin.test(a) && !/^[A-Z]{3}$/.test(a));
  const keys = new Set([g.name, ...g.name.split(' / '), ...alts].map(cityKey).filter(Boolean));
  if (g.countrycode === 'ES') {
    const comm = ES_ADMIN[g.admin1code];
    const own = [cityKey(g.name), ...g.name.split(' / ').map(cityKey)];
    const pick = (ks: Iterable<string>) => { const hit = new Set([...ks].flatMap((k) => byKey.get(k) ?? []).filter((e) => e.cc === comm)); return hit.size === 1 ? [...hit][0] : undefined; };
    const e = pick(own) ?? pick(keys);
    if (e) { if (!e.pop) { e.pop = Math.max(1, g.population); near.push({ e, g }); } for (const k of keys) if (!byKey.has(k)) e.keys.add(k); continue; }
    const v: Entry = { name: g.name.split(' / ')[0]!, region: '', country: 'España', cc: comm ?? '', pop: g.population, keys };
    villages.push({ e: v, g });
    continue;
  }
  const es = spanish.get(g.geonameid);
  const name = es && keys.has(cityKey(es)) && !/[(),]/.test(es) ? es : g.name.replace(/\s*[(/].*$/, '');
  entries.push({ name, region: admin1.get(`${g.countrycode}.${g.admin1code}`) ?? '', country: countryNames.of(g.countrycode)!, cc: g.countrycode, pop: g.population, keys, local: cityKey(g.name) });
}
// Un pueblo español que no es municipio está en la provincia del municipio más cercano de su comunidad.
const dist = (a: Geo, b: Geo) => Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos(a.latitude * Math.PI / 180));
// Junto a una ciudad grande no es un pueblo, sino un barrio (0,08 grados son unos 9 km).
const big = near.filter((n) => n.e.pop >= 150_000);
for (const { e, g } of villages) {
  if (big.some((n) => dist(n.g, g) < 0.08)) continue;
  e.region = near.filter((n) => n.e.cc === e.cc).reduce((a, n) => (!a || dist(n.g, g) < dist(a.g, g) ? n : a), undefined as (typeof near)[number] | undefined)?.e.region ?? '';
  entries.push(e);
}

// ── Un nombre, un sitio: dentro de un país, el mayor se queda el nombre y los demás llevan la región ──
entries.sort((a, b) => Number(!!b.ine) - Number(!!a.ine) || b.pop - a.pop);
const taken = new Set<string>(), final: Entry[] = [];
const claim = (e: Entry, name: string) => { const k = `${cityKey(name)}|${e.country}`; if (taken.has(k)) return false; taken.add(k); e.keys.add(cityKey(e.name)); e.name = name; final.push(e); return true; };
for (const e of entries) if (!claim(e, e.name) && e.region) claim(e, `${e.name} (${e.region})`);
final.sort((a, b) => b.pop - a.pop);

const rowOf = (e: Entry): CityRow => { const own = cityKey(e.name); const ks = new Set([...e.keys].flatMap((k) => [k, bare(k)]).concat(bare(own))); ks.delete(own); // Fuera de España la región solo hace falta si va en el nombre.
  return [e.name, e.country === 'España' ? e.region : '', e.country, ...ks]; };

// ── Para el móvil: España entera y las ciudades grandes ──
const core = final.filter((e) => e.country === 'España' || e.pop >= CORE_POP);
// En el móvil sobran las formas que ya se encuentran por el nombre y, fuera de España, las que empiezan casi igual.
const slim = core.map((e) => { const r = rowOf(e), own = cityKey(e.name); if (e.country === 'España') r[2] = ''; return [...r.slice(0, 3), ...r.slice(3).filter((k) => !own.startsWith(k!) && bare(own) !== k && (!r[2] || k === e.local || k!.slice(0, 4) !== own.slice(0, 4)))]; });
// Los nombres de src/zones.ts.
const ZONE: Record<string, string> = { 'Principado de Asturias': 'Asturias', Cataluña: 'Catalunya', 'País Vasco': 'Euskadi', 'Comunidad de Madrid': 'Madrid', 'Región de Murcia': 'Murcia', 'Comunidad Foral de Navarra': 'Navarra' };
const zones = Object.fromEntries([...community].map(([p, c]) => { const n = flip(communities.get(c)!); return [provinces.get(p), ZONE[n] ?? n]; }));
const countries = [...new Set(Array.from({ length: 676 }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))).filter((c) => geo.some((g) => g.countrycode === c)).map((c) => countryNames.of(c)!))].sort((a, b) => a.localeCompare(b, 'es'));
writeFileSync('public/ciudades.json', JSON.stringify({ zones, countries, cities: slim }));

// ── Para el servidor: por cada prefijo, sus mejores filas. Solo se alarga el prefijo si la lista no cabe ──
const buckets: [string, string][] = [];
const split = (p: string, items: [string, CityRow][]) => {
  const rows = [...new Set(items.map(([, r]) => r))], full = rows.length > MAX_ROWS;
  // Lo que se llama justo así va siempre, aunque la lista esté cortada.
  const exact = full ? items.filter(([k]) => k === p).map(([, r]) => r) : [];
  const show = full ? [...new Set([...exact, ...rows])].slice(0, Math.max(MAX_ROWS, exact.length)) : rows;
  buckets.push([p, JSON.stringify(show.map((r) => [...r.slice(0, 3), ...r.slice(3).filter((k) => k!.startsWith(p))]))]);
  if (full && p.length < MAX_PREFIX) group(items.filter(([k]) => k.length > p.length), p.length + 1);
};
const group = (items: [string, CityRow][], n: number) => {
  const m = new Map<string, [string, CityRow][]>();
  for (const it of items) { const p = it[0].slice(0, n); const l = m.get(p); if (l) l.push(it); else m.set(p, [it]); }
  for (const [p, l] of m) if (!p.endsWith(' ')) split(p, l); else group(l, n + 1);
};
group(final.flatMap((e) => { const r = rowOf(e); return [...new Set([cityKey(e.name), ...r.slice(3) as string[]])].map((k): [string, CityRow] => [k, r]); }), 3);
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
const sql = ['DELETE FROM cities;'];
let batch: string[] = [], size = 0;
const flush = () => { if (batch.length) sql.push(`INSERT INTO cities (prefix, rows) VALUES ${batch.join(',')};`); batch = []; size = 0; };
for (const [p, r] of buckets) { const v = `(${q(p)},${q(r)})`; if (size + v.length > 80_000) flush(); batch.push(v); size += v.length; }
flush();
writeFileSync('ciudades.sql', sql.join('\n'));
console.log({ lugares: final.length, enElMovil: core.length, paises: countries.length, prefijos: buckets.length, mayor: Math.max(...buckets.map((b) => b[1].length)) });
