import { useEffect, useRef, useState } from 'react';
import { canonical, cityKey, searchRows, type City, type CityRow } from '../shared/cities.ts';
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
/** Lo que llega después va detrás: lo que ya se ve no se mueve, para no elegir otra sin querer. */
export const extend = (shown: City[], more: City[]) => more.reduce((l, c) => (l.some((o) => same(o, c)) ? l : [...l, c]), shown);

/** Opciones para lo escrito. Lo del móvil sale al momento y lo del servidor lo completa. `searching`: aún puede llegar algo. */
export function useCities(text: string, known: City[]) {
  const [ready, setReady] = useState(core.rows.length > 0);
  const [remote, setRemote] = useState<{ q: string; hits: City[] }>({ q: '', hits: [] });
  const seen = useRef<{ q: string; list: City[] }>({ q: '', list: [] });
  const q = cityKey(text);
  // Con cada letra se vuelve a intentar si la lista no llegó a cargar.
  useEffect(() => { if (!ready) void loadCities().then(() => setReady(core.rows.length > 0)); }, [q, ready]);
  useEffect(() => {
    if (q.length < 3) return;
    const stop = new AbortController(), done = (hits: City[]) => { if (!stop.signal.aborted) setRemote({ q, hits }); };
    const t = setTimeout(() => {
      fetch(`/api/cities?q=${encodeURIComponent(q)}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() as Promise<City[]> : [])).then(done).catch(() => done([])); // sin red valen las del móvil
    }, 200);
    // Con mala cobertura no se espera más.
    const late = setTimeout(() => { done([]); stop.abort(); }, 4000);
    return () => { clearTimeout(t); clearTimeout(late); stop.abort(); };
  }, [q]);
  if (!q) return { options: [], countries: core.countries, searching: false };
  if (seen.current.q !== q) seen.current = { q, list: [] };
  // Las que ya usa el grupo y no están en la lista también se pueden elegir.
  const own = known.map((k): CityRow => [k.city, k.region, k.country]).filter((r) => searchRows([r], text).length && !canonical(core.rows, r[0], r[2]));
  const phone = searchRows([...own, ...core.rows], text);
  const list = extend(extend(seen.current.list, phone), remote.q === q ? remote.hits : []);
  seen.current.list = list;
  return { options: list, countries: core.countries, searching: q.length >= 3 && remote.q !== q };
}
