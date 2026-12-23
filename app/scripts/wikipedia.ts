// Descarga de es.wikipedia los nombres en castellano que no traen el INE ni GeoNames y los deja en scripts/datos/wikipedia.json, que sí se sube.
// Uso: node scripts/wikipedia.ts <carpeta>, la misma de scripts/cities.ts. Solo hace falta para actualizarlos: el fichero subido basta para generar las ciudades.
// Cada nombre se da por bueno solo si las coordenadas del artículo caen en el sitio. Lo descargado queda en <carpeta>/wikipedia.json, así que se puede cortar y seguir.
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { capitals, km, map, municipalities, notTowns, plain, readJson, similar, key, type Geo, type Point } from './lugares.ts';

const dir = resolve(process.argv[2]!);
interface Page { t: string; at?: Point; dis?: 1; red: string[] }
const store = `${dir}/wikipedia.json`;
const pages: Record<string, Page | null> = existsSync(store) ? readJson(store) : {};
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

interface Reply { error?: unknown; continue?: Record<string, string>; query: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages: { title: string; missing?: boolean; coordinates?: { lat: number; lon: number }[]; pageprops?: { disambiguation?: string }; redirects?: { title: string }[] }[] } }
/** De una en una y esperando lo que pida el servidor. */
async function ask(params: Record<string, string>): Promise<Reply> {
  for (;;) {
    const r = await fetch(`https://es.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', maxlag: '5', ...params })}`, { headers: { 'User-Agent': 'city-list-builder/1.0' } }).catch(() => null);
    const body = r?.ok ? await r.json() as Reply : undefined;
    await sleep(body && !body.error ? 0.4 : (Number(r?.headers.get('retry-after')) || 5) + 1);
    if (body && !body.error) return body;
  }
}
async function load(titles: string[]) {
  const todo = [...new Set(titles)].filter((t) => !(t in pages));
  for (let i = 0; i < todo.length; i += 50) {
    const group = todo.slice(i, i + 50), found = new Map<string, Page>(), via = new Map<string, string>();
    for (let more: Record<string, string> | undefined = {}; more;) {
      const r = await ask({ titles: group.join('|'), redirects: '1', prop: 'coordinates|pageprops|redirects', ppprop: 'disambiguation', colimit: 'max', rdlimit: 'max', rdnamespace: '0', ...more });
      for (const x of [...(r.query.normalized ?? []), ...(r.query.redirects ?? [])]) via.set(x.from, x.to);
      for (const p of r.query.pages) {
        if (p.missing) continue;
        const o: Page = found.get(p.title) ?? { t: p.title, red: [] };
        if (p.coordinates) o.at = [p.coordinates[0]!.lat, p.coordinates[0]!.lon];
        if (p.pageprops?.disambiguation !== undefined) o.dis = 1;
        o.red.push(...(p.redirects ?? []).map((x) => x.title));
        found.set(p.title, o);
      }
      more = r.continue;
    }
    for (const t of group) { let x = t; for (let n = 0; n < 4 && via.has(x); n++) x = via.get(x)!; pages[t] = found.get(x) ?? null; }
    writeFileSync(store, JSON.stringify(pages));
    console.log(`${Math.min(i + 50, todo.length)} de ${todo.length}`);
  }
}

// ── Municipios: por su nombre oficial y, si es ambiguo, con la provincia ──
const PROVINCES: Record<string, string[]> = { '01': ['Álava'], '03': ['Alicante'], '07': ['Baleares', 'Islas Baleares', 'Mallorca'], '08': ['Barcelona'], 12: ['Castellón'], 15: ['La Coruña', 'A Coruña'], 17: ['Gerona', 'Girona'], 20: ['Guipúzcoa'], 25: ['Lérida', 'Lleida'], 26: ['La Rioja'], 30: ['Murcia'], 31: ['Navarra'], 32: ['Orense', 'Ourense'], 33: ['Asturias'], 35: ['Las Palmas', 'Gran Canaria'], 36: ['Pontevedra'], 38: ['Tenerife', 'Santa Cruz de Tenerife'], 39: ['Cantabria'], 46: ['Valencia'], 48: ['Vizcaya'] };
const provinces = new Map(readJson<string[][]>(`${dir}/node_modules/all-spanish-cities/dist/data/provinces.json`).map((p) => [p[0]!, p[1]!]));
const ground = map(dir), towns = municipalities(dir);
const at = (code: string, title: string) => { const p = pages[title]; return p?.at && !p.dis && (ground.away(code, p.at) ?? 0) < 3 ? p : undefined; };
const longer = (code: string, names: string[]) => names.flatMap((n) => [n, plain(pages[n]?.t ?? n)]).flatMap((n) => [...(PROVINCES[code.slice(0, 2)] ?? [provinces.get(code.slice(0, 2))!]), 'España'].map((p) => `${n} (${p})`));
await load(towns.flatMap((m) => m.names));
await load(towns.filter((m) => !m.names.some((n) => at(m.code, n))).flatMap((m) => longer(m.code, m.names)));
const spain: Record<string, (string | number)[]> = {};
for (const { code, names } of towns) {
  const hits = [...new Set([...names, ...longer(code, names)].map((t) => at(code, t)).filter((p) => !!p))];
  if (!hits.length) continue;
  const titles = hits.map((p) => plain(p.t)), forms = new Map([...names, ...titles].map((n) => [key(n), n]));
  // Una redirección puede ser una aldea del municipio o el gentilicio: solo vale si es otra grafía del nombre.
  const people = (n: string) => /(eñ[oa]|ense)s?$/i.test(n);
  for (const f of hits.flatMap((p) => p.red).flatMap((r) => plain(r).split(' / '))) if (f.length > 2 && (!people(f) || titles.some(people)) && !forms.has(key(f)) && [...names, ...titles].some((n) => similar(key(f), key(n)))) forms.set(key(f), f);
  const own = new Set(names.map(key));
  // Las coordenadas son las de la población, no las del centro del término.
  spain[code] = [...hits[0]!.at!.map((x) => Math.round(x * 1000) / 1000), ...[...forms].filter(([k]) => k && !own.has(k)).map(([, f]) => f)];
}

// ── Mundo: capitales, ciudades grandes y las medianas de los países a los que más se va ──
const NEAR = new Set(['PT', 'FR', 'IT', 'DE', 'BE', 'NL', 'CH', 'AT', 'GB', 'IE', 'GR', 'MA', 'HR', 'AD', 'CZ', 'DK', 'SE', 'NO', 'PL', 'HU', 'TR']);
const out = await notTowns(dir), capital = await capitals(dir);
const country = new Intl.DisplayNames('es', { type: 'region' });
const cities = Object.values(readJson<Record<string, Geo>>(`${dir}/cities500.json`)).filter((g) => g.countrycode !== 'ES' && !out.has(g.geonameid) && (capital.has(g.geonameid) || g.population >= (NEAR.has(g.countrycode) ? 20_000 : 300_000))).sort((a, b) => b.population - a.population);
const spot = (g: Geo, t: string) => { const p = pages[t]; return p?.at && !p.dis && km(p.at, [g.latitude, g.longitude]) < 25 ? p : undefined; };
const again = (g: Geo) => [`${g.name} (${country.of(g.countrycode)})`, `Ciudad de ${g.name}`];
await load(cities.map((g) => g.name));
await load(cities.filter((g) => (g.population >= 300_000 || capital.has(g.geonameid)) && !spot(g, g.name)).flatMap(again));
// El artículo puede ser de una división administrativa con el mismo centro.
const AREA = /^(Distrito|Estado|Provincia|Prefectura|Municipio|Parroquia|Condado|Cantón|Gobernación|Departamento|Región|Área|Comuna|Aeropuerto|Estación|Universidad|Batalla|Historia|Arquidiócesis|Diócesis) | [IVX]+$/;
const world: Record<string, string> = {};
for (const g of cities) { const p = [g.name, ...again(g)].map((t) => spot(g, t)).find((x) => !!x); if (p && plain(p.t) !== g.name && !AREA.test(p.t)) world[g.geonameid] = plain(p.t); }

const line = (o: Record<string, unknown>) => Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n');
writeFileSync('scripts/datos/wikipedia.json', `{"municipios":{\n${line(spain)}\n},"mundo":{\n${line(world)}\n}}\n`);
console.log({ municipios: Object.keys(spain).length, mundo: Object.keys(world).length });
