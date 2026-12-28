import type { GroupData, Person, Visit } from '../shared/types.ts';
import { cityKey } from '../shared/cities.ts';
import { countryName } from '../shared/countries.ts';
import { norm } from '../shared/visit.ts';
export { norm };

/** A dos decimales. toFixed solo se equivoca en los empates, porque 6,925 se guarda como 6,92499…: la v3 enseñaba 6,92. */
export const round2 = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-7)) / 100;
const two = { format: (n: number) => (round2(n) || 0).toFixed(2).replace('.', ',') };
/** Una fecha imposible, que solo puede venir de fuera de la app, no deja la pantalla en blanco. */
export const dateFormat = (options: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat('es-ES', options); return (t: number) => (Number.isNaN(new Date(t).getTime()) ? 'Sin fecha' : f.format(t)); };
export const fmt = (n: number | null) => (n === null ? '–' : two.format(n));
export const fmtDelta = (n: number) => (round2(n) > 0 ? '+' : '') + two.format(n);
export const fmtDate = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
export const fmtEuro = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** Color según la nota que se ve: un 7,997 se muestra como 8,00. */
export const tone = (x: number | null, n = x === null ? null : round2(x)) => (n === null ? 'none' : n >= 8 ? 'top' : n >= 6 ? 'good' : n >= 4 ? 'meh' : 'bad');
/** A quien se ha eliminado del grupo puede seguir en una visita sin subir: tiene que verse para poder quitarlo. */
export const personIn = (data: GroupData, id: string): Person => data.people.find((p) => p.id === id) ?? { id, name: 'Comensal eliminado', linked: false, isMe: false, active: false };
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Quiénes son el mejor y el peor entre varias notas, según lo que se ve: todos los empatados, salvo que empaten todos. */
export function bestAndWorst(scores: number[]) {
  const seen = scores.map(round2), top = Math.max(...seen), low = Math.min(...seen);
  return { best: (s: number) => low < top && round2(s) === top, worst: (s: number) => scores.length > 2 && low < top && round2(s) === low };
}

export interface Place { key: string; latest: Visit; visits: Visit[]; score: number | null }
/** Con la misma fecha, siempre en el mismo orden: si no, dos sitios se cambiarían al terminar una subida. */
export const byDate = (a: Visit, b: Visit) => b.visitedAt - a.visitedAt || (a.id < b.id ? -1 : 1);
/** Para comparar países: «Escocia» y «UK» son el mismo. Lo que está sin subir o se descargó antes no ha pasado por el servidor. */
export const land = (s: string) => spot(countryName(s));
/** Para comparar ciudades y países, que cada cual puede haber escrito a su manera: tampoco cuentan los signos. */
export const spot = (s: string) => cityKey(s) || norm(s);
export const placeKey = (v: Pick<Visit, 'restaurant' | 'city' | 'country'>) => `${norm(v.restaurant)}|${spot(v.city)}|${land(v.country)}`;

/** Agrupa las visitas al mismo restaurante, sin distinguir tildes ni mayúsculas. */
export function places(visits: Visit[]): Place[] {
  const m = new Map<string, Visit[]>();
  for (const v of visits) m.set(placeKey(v), [...(m.get(placeKey(v)) ?? []), v]);
  return [...m].map(([key, vs]) => {
    vs.sort(byDate);
    return { key, latest: vs[0]!, visits: vs, score: mean(vs.map((v) => v.score).filter((s) => s !== null)) };
  }).sort((a, b) => byDate(a.latest, b.latest));
}
/** Dos medias iguales pueden diferir en el último decimal del ordenador: eso no es ir por delante. */
const exact = (score: number | null) => Math.round((score ?? -99) * 1e9);
export const byScore = <T extends { score: number | null }>(a: T, b: T) => exact(b.score) - exact(a.score);

/** Puesto del sitio en su grupo, que va por la media de sus visitas. `fresh`: es el número 1 gracias a esta visita. Sin nota no hay puesto. */
export function standing(visits: Visit[], visit: Visit) {
  const key = placeKey(visit), all = places(visits).sort(byScore), at = all.findIndex((p) => p.key === key), place = all[at];
  if (!place || place.score === null) return null;
  const before = places(visits.filter((v) => v.id !== visit.id)).sort(byScore)[0];
  return { pos: at + 1, of: all.length, visits: place.visits.length, fresh: at === 0 && all.length > 1 && before?.key !== key };
}

/** Agrupa por un texto y muestra la grafía más usada. `votes`: las que cuentan por cada elemento, si no son una. Un empate se resuelve siempre igual, vengan en el orden que vengan. */
export function groupBy<T>(items: T[], label: (t: T) => string, votes = (t: T) => [label(t)]): { label: string; items: T[] }[] {
  const m = new Map<string, { labels: Map<string, number>; items: T[] }>();
  for (const it of items) {
    const l = label(it).trim();
    const key = spot(l), g = m.get(key) ?? { labels: new Map<string, number>(), items: [] as T[] };
    for (const vote of votes(it)) g.labels.set(vote.trim(), (g.labels.get(vote.trim()) ?? 0) + 1);
    g.items.push(it);
    m.set(key, g);
  }
  return [...m.values()].map((g) => ({ label: [...g.labels].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]![0], items: g.items }));
}
