import type { Plate, VisitInput } from '../shared/types.ts';
import { FAMILY_MAX, tidy } from '../shared/visit.ts';
import { norm } from './lib.ts';

/** Lo que deja de verse al cambiar de opción mientras se puntúa. Se recupera al volver atrás y nunca se envía al servidor. */
export interface Kept {
  spare?: Partial<Record<List, Plate[]>>;
  /** Cuántos platos había al marcar «Sin entrantes» o «Sin postre». */
  count?: Partial<Record<Course, number>>;
  mains?: { own?: Plate[]; shared?: Plate[] };
  /** Cómo quedó cada lista al convertirla: si sigue igual, nadie la ha tocado y se puede volver a convertir. */
  seed?: { own?: string; shared?: string };
}
export type Course = 'starters' | 'desserts';
type List = Course | 'mains';
export interface Work { visit: VisitInput; kept?: Kept }
type Name = (dinerId: string) => string;

export const newPlate = (name: string, dinerId?: string): Plate => ({ id: crypto.randomUUID(), name, scores: {}, skipped: [], ...(dinerId ? { dinerId } : {}) });
const autoName = (dinerId: string, name: Name) => `Principal de ${name(dinerId)}`;
/** Lo ha escrito alguien: ni está vacío ni es el nombre que pone la app. */
const ownName = (n: string, v: VisitInput, name: Name) => !!n.trim() && !/^Principal \d+$/.test(n) && !v.diners.some((d) => autoName(d, name) === n);
const touched = (p: Plate, v: VisitInput, name: Name) => ownName(p.name, v, name) || Object.keys(p.scores).length > 0 || p.skipped.length > 0 || !!p.family;

/** Un principal por comensal. Conserva también el de quien se haya quitado de la mesa, por si vuelve. */
export const individual = (v: VisitInput, name: Name): Plate[] => [
  ...v.diners.map((d) => v.mains.find((m) => m.dinerId === d) ?? newPlate(autoName(d, name), d)),
  ...v.mains.filter((m) => m.dinerId && !v.diners.includes(m.dinerId)),
];

export function resize({ visit, kept = {} }: Work, key: List, n: number, label: string): Work {
  const list = visit[key], spare = kept.spare?.[key] ?? [], more = Math.max(0, n - list.length);
  const back = spare.slice(0, more);
  const next = [...list.slice(0, n), ...back, ...Array.from({ length: more - back.length }, (_, i) => newPlate(`${label} ${list.length + back.length + i + 1}`))];
  return { visit: { ...visit, [key]: next }, kept: { ...kept, spare: { ...kept.spare, [key]: [...list.slice(n), ...spare.slice(back.length)] } } };
}

export function toggleCourse(w: Work, key: Course, on: boolean, label: string): Work {
  if (on === w.visit[key].length > 0) return w;
  const next = resize(w, key, on ? w.kept?.count?.[key] ?? 1 : 0, label);
  return on ? next : { ...next, kept: { ...next.kept, count: { ...next.kept?.count, [key]: w.visit[key].length } } };
}

/** De individual a compartir: el mismo plato pedido por varios se une en uno. */
function toShared(v: VisitInput, name: Name): Plate[] {
  const out: Plate[] = [];
  for (const p of v.mains.filter((m) => m.dinerId && v.diners.includes(m.dinerId) && touched(m, v, name))) {
    const same = ownName(p.name, v, name) && out.find((x) => norm(x.name) === norm(p.name));
    if (same) { Object.assign(same.scores, p.scores); same.skipped.push(...p.skipped); if (p.family) same.family ??= p.family; }
    else out.push({ ...newPlate(ownName(p.name, v, name) ? p.name : `Principal ${out.length + 1}`), scores: { ...p.scores }, skipped: [...p.skipped], ...(p.family && { family: p.family }) });
  }
  while (out.length < 2) out.push(newPlate(`Principal ${out.length + 1}`));
  return out;
}
/** De compartir a individual: el primer plato para el primer comensal, y así. */
const toOwn = (v: VisitInput, name: Name): Plate[] => v.diners.map((d, i) => {
  const p = v.mains[i], own = newPlate(p && ownName(p.name, v, name) ? p.name : autoName(d, name), d);
  return p ? { ...own, scores: p.scores[d] === undefined ? {} : { [d]: p.scores[d] }, skipped: p.skipped.filter((x) => x === d), ...(p.family && { family: p.family }) } : own;
});

export function switchMains({ visit, kept = {} }: Work, shared: boolean, name: Name): Work {
  if (shared === visit.mainShared) return { visit, kept };
  const from = shared ? 'own' : 'shared', to = shared ? 'shared' : 'own';
  const saved = kept.mains?.[to];
  const reuse = saved?.some((p) => touched(p, visit, name)) && JSON.stringify(saved) !== kept.seed?.[to];
  const mains = reuse ? saved! : shared ? toShared(visit, name) : toOwn(visit, name);
  return {
    visit: { ...visit, mainShared: shared, mains: shared ? mains : individual({ ...visit, mains }, name) },
    kept: { ...kept, mains: { ...kept.mains, [from]: visit.mains }, seed: { ...kept.seed, ...(reuse ? {} : { [to]: JSON.stringify(mains) }) } },
  };
}

/** Lo que se guarda de verdad: sin platos ni notas de quien no está en la mesa. */
export const finished = (v: VisitInput, name: Name): VisitInput =>
  tidy({ ...v, mains: v.mainShared ? v.mains : individual(v, name).filter((m) => v.diners.includes(m.dinerId!)) });

const isMap = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const string = (x: unknown) => (typeof x === 'string' ? x : '');
const strings = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((s) => typeof s === 'string'))] : []);
const plates = (x: unknown): Plate[] => (Array.isArray(x) ? x.filter(isMap).map(({ family, ...p }) => ({ ...p, id: string(p.id) || crypto.randomUUID(), name: string(p.name), scores: isMap(p.scores) ? p.scores : {}, skipped: strings(p.skipped), ...(string(family).trim() && family.length <= FAMILY_MAX && { family }) })) : []);
/**
 * Una visita leída del móvil, que puede haber dejado así otra versión de la app: con lo que esperan las pantallas y un principal por comensal. No quita nada de lo escrito.
 * Si ya estaba bien es la misma, sin tocar. Sin identificador no es una visita.
 */
export function mend(raw: unknown, name: (dinerId: string) => string | undefined): VisitInput | null {
  if (!isMap(raw) || !string(raw.id)) return null;
  const v = {
    ...raw, id: raw.id, restaurant: string(raw.restaurant), category: string(raw.category), city: string(raw.city), country: string(raw.country), visitedAt: Number.isFinite(raw.visitedAt) ? raw.visitedAt : Date.now(),
    diners: strings(raw.diners), mainShared: raw.mainShared === true, starters: plates(raw.starters), mains: plates(raw.mains), desserts: plates(raw.desserts),
    adjustments: isMap(raw.adjustments) ? raw.adjustments : {}, pricePerPerson: Number.isFinite(raw.pricePerPerson) ? raw.pricePerPerson : null, note: string(raw.note),
  } as VisitInput;
  if (v.mainShared) v.mains = v.mains.length ? v.mains.map(({ dinerId: _, ...p }) => p) : [newPlate('Principal 1')];
  else {
    const seated = (d: string) => v.mains.some((m) => m.dinerId === d), give = (d: string, own?: Plate) => { if (own) v.mains = v.mains.map((m) => (m === own ? { ...m, dinerId: d } : m)); };
    // Un principal sin dueño es de quien lo puntuó o, si no se sabe, del primero que no tenga.
    for (const d of v.diners) if (!seated(d)) give(d, v.mains.find((m) => !m.dinerId && d in m.scores));
    for (const d of v.diners) if (!seated(d)) give(d, v.mains.find((m) => !m.dinerId));
    v.mains = [...v.mains, ...v.diners.filter((d) => !seated(d)).map((d) => { const who = name(d); return newPlate(who === undefined ? `Principal ${v.diners.indexOf(d) + 1}` : `Principal de ${who}`, d); })];
  }
  return JSON.stringify(v) === JSON.stringify(raw) ? (raw as VisitInput) : v;
}
/** Lo mismo con lo que se guarda aparte por si se vuelve atrás. */
export function mendKept(raw: unknown): Kept | undefined {
  if (!isMap(raw)) return undefined;
  const lists = (x: unknown) => (isMap(x) ? Object.fromEntries(Object.entries(x).filter(([, l]) => Array.isArray(l)).map(([k, l]) => [k, plates(l)])) : undefined);
  const { spare, mains, count, seed } = raw;
  return { ...(isMap(spare) && { spare: lists(spare) }), ...(isMap(count) && { count }), ...(isMap(mains) && { mains: lists(mains) }), ...(isMap(seed) && { seed }) } as Kept;
}
