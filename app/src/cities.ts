import { useEffect, useState } from 'react';
import { canonical, cityKey, MIN_QUERY, searchRows, type City, type CityRow } from '../shared/cities.ts';
import { cityZones } from './zones.ts';

interface File { zones: Record<string, string>; countries: string[]; cities: CityRow[] }
let core: { rows: CityRow[]; countries: string[] } = { rows: [], countries: ['España'] };
let loading: Promise<void> | undefined;

/** España y las ciudades grandes del mundo, que funcionan sin conexión. El resto lo busca el servidor. */
export const loadCities = () => (loading ??= fetch('/ciudades.json').then((r) => (r.ok ? r.json() as Promise<File> : Promise.reject(new Error()))).then((f) => {
  const rows = f.cities.map((r): CityRow => [r[0], r[1], r[2] || 'España', ...r.slice(3)]);
  core = { rows, countries: f.countries };
  cityZones(new Map(rows.filter((r) => r[2] === 'España').map((r) => [cityKey(r[0]), f.zones[r[1]]!])));
}).catch(() => { loading = undefined; }));

const same = (a: City, b: City) => cityKey(a.city) === cityKey(b.city) && cityKey(a.country) === cityKey(b.country);

/** Opciones para lo escrito. Lo del móvil sale al momento y lo del servidor lo completa. */
export function useCities(text: string, known: City[]) {
  const [ready, setReady] = useState(core.rows.length > 0);
  const [remote, setRemote] = useState<{ q: string; hits: City[] }>({ q: '', hits: [] });
  const q = cityKey(text);
  useEffect(() => { void loadCities().then(() => setReady(true)); }, []);
  useEffect(() => {
    if (q.length < 3) return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/cities?q=${encodeURIComponent(q)}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() as Promise<City[]> : [])).then((hits) => setRemote({ q, hits })).catch(() => { /* sin red valen las del móvil */ });
    }, 200);
    return () => { clearTimeout(t); stop.abort(); };
  }, [q]);
  if (q.length < MIN_QUERY) return { options: [], countries: core.countries };
  const options = remote.q === q ? [...remote.hits] : [];
  // Las que ya usa el grupo y no están en la lista también se pueden elegir.
  const own = known.filter((k) => cityKey(k.city).startsWith(q) && !canonical(core.rows, k.city, k.country));
  for (const c of [...own, ...(ready ? searchRows(core.rows, text) : [])]) if (!options.some((o) => same(o, c))) options.push(c);
  const best = (c: City) => (cityKey(c.city) === q ? 0 : 1);
  return { options: options.sort((a, b) => best(a) - best(b)).slice(0, 6), countries: core.countries };
}
