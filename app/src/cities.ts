import { useEffect, useRef, useState } from 'react';
import { canonical, cityKey, searchRows, typedKey, type City, type CityRow } from '../shared/cities.ts';
import { countryName } from '../shared/countries.ts';
import { near } from './typos.ts';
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

const same = (a: City, b: City) => cityKey(a.city) === cityKey(b.city) && cityKey(countryName(a.country)) === cityKey(countryName(b.country));
/** Lo que llega después va detrás: lo que ya se ve no se mueve, para no elegir otra sin querer. */
export const extend = (shown: City[], more: City[]) => more.reduce((l, c) => (l.some((o) => same(o, c)) ? l : [...l, c]), shown);

/** Las que solo se distinguen de lo escrito en una letra que falta, sobra o baila: «Madird». Primero España y dentro, las más grandes. */
export function guesses(rows: readonly CityRow[], text: string, limit = 3): City[] {
  const q = cityKey(text);
  if (q.length < 5) return [];
  const close = rows.filter((r) => { const k = cityKey(r[0]); return k[0] === q[0] && near(k, q); });
  return [...close.filter((r) => r[2] === 'España'), ...close.filter((r) => r[2] !== 'España')].slice(0, limit).map(([city, region, country]) => ({ city, region, country }));
}

/** Opciones para lo escrito. Lo del móvil sale al momento y lo del servidor lo completa. `searching`: aún puede llegar algo. `guess`: no hay ninguna que se llame así y se proponen las parecidas. */
export function useCities(text: string, known: City[]) {
  const [ready, setReady] = useState(core.rows.length > 0);
  const [remote, setRemote] = useState<{ q: string; hits: City[] }>({ q: '', hits: [] });
  const seen = useRef<{ q: string; list: City[]; closed?: boolean }>({ q: '', list: [] });
  const q = typedKey(text);
  const [gaveUp, setGaveUp] = useState('');
  // Con cada letra se vuelve a intentar si la lista no llegó a cargar. Si falla o tarda, se sigue sin ella: siempre queda «No está».
  useEffect(() => {
    if (ready) return;
    let on = true;
    const stop = () => { if (on) setGaveUp(q); }, late = setTimeout(stop, 4000);
    void loadCities().then(() => (core.rows.length ? setReady(true) : stop()));
    return () => { on = false; clearTimeout(late); };
  }, [q, ready]);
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
  if (!q) return { options: [], countries: core.countries, searching: false, guess: false };
  if (seen.current.q !== q) seen.current = { q, list: [] };
  // Las que ya usa el grupo y no están en la lista también se pueden elegir.
  const own = known.map((k): CityRow => [k.city, k.region, k.country]).filter((r) => searchRows([r], text).length && !canonical(core.rows, r[0], r[2]));
  const phone = searchRows([...own, ...core.rows], text);
  const searching = (!ready && gaveUp !== q) || (q.length >= 3 && remote.q !== q);
  // Con «No está» ya a la vista no se añade nada más: se movería bajo el dedo.
  if (!seen.current.closed) seen.current = { q, list: extend(extend(seen.current.list, phone), remote.q === q ? remote.hits : []), closed: !searching };
  const guess = !searching && !seen.current.list.length;
  return { options: guess ? guesses(core.rows, text) : seen.current.list, countries: core.countries, searching, guess };
}
