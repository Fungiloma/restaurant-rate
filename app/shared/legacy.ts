import { visitSchema, type Plate, type VisitInput } from './types.ts';
import { tidy } from './visit.ts';

interface LegacyPlate { id: string; name?: string; scores?: Record<string, number>; skipped?: Record<string, boolean> }
export interface LegacyVisit {
  id: string; date: number; restaurantName: string; category: string; city: string; country: string; diners: string[];
  hasStarter?: boolean; hasDessert?: boolean; mainShared?: boolean; starters?: LegacyPlate[]; mains: LegacyPlate[]; desserts?: LegacyPlate[];
  adjustments?: Record<string, { service?: number; price?: number }>; pricePerPerson?: number | null; note?: string; updatedAt?: number;
}
export interface LegacyDb { visits: Record<string, LegacyVisit>; people: Record<string, { id: string; name: string; createdAt?: number }>; deleted_visits?: Record<string, unknown> }

/** Copia literal del cálculo de la v3.1 (commit 7791ef0), con sus rarezas: es la referencia de la migración. */
export function legacyScore(v: LegacyVisit, people: { id: string; name: string }[]): number {
  const get = (p: LegacyPlate, id: string) => p.scores?.[id] ?? 5;
  const avg = (p: LegacyPlate) => { const a = v.diners.filter((id) => !p.skipped?.[id]); return a.length ? a.reduce((s, id) => s + get(p, id), 0) / a.length : null; };
  const course = (ps: LegacyPlate[]) => { const xs = ps.map(avg).filter((x) => x !== null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const s = v.hasStarter !== false && v.starters?.length ? course(v.starters) : null;
  const d = v.hasDessert !== false && v.desserts?.length ? course(v.desserts) : null;
  const m = v.mainShared ? course(v.mains) ?? 5 : (() => {
    const sorted = sortedDiners(v, people);
    return v.mains.map((p, i) => (sorted[i] ? get(p, sorted[i]) : 5)).reduce((a, b) => a + b, 0) / v.mains.length;
  })();
  const wS = s === null ? 0 : d !== null ? 0.25 : 0.33;
  const wD = d === null ? 0 : s !== null ? 0.25 : 0.33;
  const adj = Object.values(v.adjustments ?? {});
  const sum = (k: 'service' | 'price') => (adj.length ? adj.reduce((t, a) => t + (a[k] ?? 0), 0) / adj.length : 0);
  return (s ?? 0) * wS + m * (1 - wS - wD) + (d ?? 0) * wD + sum('service') + sum('price');
}

const sortedDiners = (v: LegacyVisit, people: { id: string; name: string }[]) =>
  v.diners.map((id) => people.find((p) => p.id === id)).filter((p) => !!p).sort((a, b) => a.name.localeCompare(b.name, 'es')).map((p) => p.id);

/** Una lista o un elemento estropeados pasan tal cual: así el esquema dice en qué campo están. */
const each = <T,>(xs: T[] | undefined, f: (x: T, i: number) => unknown): any => (Array.isArray(xs) ? xs.map((x, i) => (x && typeof x === 'object' ? f(x, i) : x)) : xs ?? []);

/** `fixes`: campos de la visita ya convertida que sustituyen a los de la copia. Van antes de recorrerla y de validar, porque pueden ser justo lo que falla. */
export function convert(db: LegacyDb, fixes: Record<string, Partial<VisitInput>> = {}): { visit: VisitInput; legacyScore: number; updatedAt: number }[] {
  const people = Object.values(db.people);
  return Object.values(db.visits).map((v) => {
    const fix = fixes[v.id] ?? {}, diners = fix.diners ?? v.diners ?? [], mainShared = fix.mainShared ?? !!v.mainShared;
    const owners = mainShared || !Array.isArray(diners) ? [] : sortedDiners({ ...v, diners }, people);
    const plate = (p: LegacyPlate, dinerId?: string): Plate => ({
      id: p.id, name: p.name ?? '', ...(dinerId ? { dinerId } : {}), scores: p.scores ?? {}, skipped: Object.entries(p.skipped ?? {}).filter(([, x]) => x).map(([id]) => id),
    });
    const visit = tidy(visitSchema.parse({
      id: v.id, restaurant: v.restaurantName, category: v.category, city: v.city, country: v.country, visitedAt: v.date, diners, mainShared,
      starters: v.hasStarter === false ? [] : each(v.starters, (p) => plate(p)),
      mains: each(v.mains, (p, i) => plate(p, owners[i])),
      desserts: v.hasDessert === false ? [] : each(v.desserts, (p) => plate(p)),
      adjustments: Object.fromEntries(Object.entries(v.adjustments ?? {}).map(([k, a]) => [k, a && { service: a.service ?? 0, price: a.price ?? 0 }])),
      pricePerPerson: v.pricePerPerson ?? null, note: v.note ?? '', ...fix,
    }));
    // Con una lista estropeada, la v3 tampoco sabría calcularla.
    let before = NaN;
    try { before = legacyScore(v, people); } catch { /* sin nota */ }
    return { visit, legacyScore: before, updatedAt: v.updatedAt ?? visit.visitedAt };
  });
}
