import { useSyncExternalStore } from 'react';
import type { Kept } from './draft.ts';
import { breakdown } from '../shared/scoring.ts';
import type { GroupData, Me, Visit, VisitInput } from '../shared/types.ts';

/** Visita guardada en el móvil y aún no confirmada por el servidor. */
export interface Pending { gid: string; visit: VisitInput; baseVersion: number; error?: string; status?: number }
export interface Draft { gid: string; visit: VisitInput; baseVersion: number; step: number; kept?: Kept }
interface State { me: Me | null; gid: string; data: Record<string, GroupData>; pending: Pending[]; draft: Draft | null; online: boolean; syncing: boolean; reveal: string | null; toast: { text: string; id: number } | null }

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api' + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' } });
  } catch {
    throw new ApiError(0, 'Sin conexión. Inténtalo cuando vuelvas a tener red.');
  }
  const json = r.headers.get('content-type')?.includes('json') ? await r.json() as any : null;
  if (!r.ok) throw new ApiError(r.status, json?.error ?? 'El servidor no responde. Inténtalo más tarde.');
  return json as T;
}

const KEY = 'restaurant-rater';
const PERSISTED = ['me', 'gid', 'data', 'pending', 'draft'] as const;
const empty: State = { me: null, gid: 'fundadores', data: {}, pending: [], draft: null, online: true, syncing: false, reveal: null, toast: null };
const load = (): State => {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return empty; }
};

let state = load();
const listeners = new Set<() => void>();
export const get = () => state;
export const useStore = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, get);

export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  if (PERSISTED.some((k) => k in patch)) {
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(PERSISTED.map((k) => [k, state[k]])))); }
    catch { if ('pending' in patch || 'draft' in patch) state = { ...state, toast: { text: 'El móvil no tiene espacio: no cierres la app sin conexión.', id: Date.now() } }; }
  }
  listeners.forEach((f) => f());
}
export function toast(text: string) {
  const id = Date.now();
  set({ toast: { text, id } });
  setTimeout(() => { if (state.toast?.id === id) set({ toast: null }); }, 4000);
}
/** Ejecuta una acción y muestra su error, si lo hay. */
export async function attempt(f: () => Promise<unknown>): Promise<boolean> {
  try { await f(); return true; } catch (e) { toast(e instanceof Error ? e.message : 'Error inesperado'); return false; }
}

const putVisit = (gid: string, v: Visit) => {
  const d = state.data[gid];
  return d ? { ...state.data, [gid]: { ...d, visits: [...d.visits.filter((x) => x.id !== v.id), v] } } : state.data;
};

/** Datos del grupo con los cambios pendientes del móvil por encima. */
export function groupView(s: State, gid: string): GroupData | null {
  const d = s.data[gid];
  if (!d) return null;
  const mine = s.pending.filter((p) => p.gid === gid);
  if (!mine.length) return d;
  const local = mine.map((p): Visit => ({ ...p.visit, score: breakdown(p.visit).final, version: p.baseVersion, createdBy: s.me?.user?.id ?? null, canEdit: true }));
  return { ...d, visits: [...d.visits.filter((v) => !mine.some((p) => p.visit.id === v.id)), ...local] };
}

export async function refreshMe() {
  const me = await api<Me>('GET', '/me');
  const known = new Set(me.groups.map((g) => g.id));
  const data = Object.fromEntries(Object.entries(state.data).filter(([id]) => known.has(id)));
  set({ me, data, gid: known.has(state.gid) ? state.gid : me.groups[0]?.id ?? 'fundadores' });
}
export async function loadGroup(gid: string) {
  const d = await api<GroupData>('GET', `/groups/${encodeURIComponent(gid)}`);
  set({ data: { ...state.data, [gid]: d } });
  return d;
}

let running: Promise<void> | null = null;
/** Sube lo pendiente y después baja lo nuevo. Un fallo en una visita no bloquea a las demás. */
export const sync = (): Promise<void> => (running ??= (async () => {
  try {
    // Lo que se guarde durante una pasada se recoge en la siguiente.
    while (await run() && nextPending());
  } finally { running = null; }
})());
const nextPending = () => state.pending.find((p) => !p.error);

/** Devuelve false si no tiene sentido seguir intentándolo ahora (sin red o sin sesión). */
async function run(): Promise<boolean> {
  set({ syncing: true });
  try {
    await refreshMe();
    // Cada vuelta retira la visita de la cola, la marca con error o la deja sobre una versión nueva.
    for (let p; (p = nextPending());) {
      const sent = p;
      try {
        const v = await api<Visit>('PUT', `/groups/${p.gid}/visits/${p.visit.id}`, { visit: p.visit, baseVersion: p.baseVersion });
        // Si se volvió a editar durante la subida, queda pendiente sobre la versión recién guardada.
        set({ data: putVisit(p.gid, v), pending: state.pending.flatMap((x) => (x === sent ? [] : x.visit.id === v.id ? [{ ...x, baseVersion: v.version }] : [x])) });
      } catch (e) {
        if (!(e instanceof ApiError) || e.status === 0 || e.status === 401 || e.status >= 500) throw e;
        set({ pending: state.pending.map((x) => (x === sent ? { ...x, error: e.message, status: e.status } : x)) });
      }
    }
    await loadGroup(state.gid);
    set({ online: true });
    return true;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) set({ online: false });
    else if (!(e instanceof ApiError && e.status === 401)) throw e;
    return false;
  } finally {
    set({ syncing: false });
  }
}

export function saveVisit(gid: string, visit: VisitInput, baseVersion: number) {
  set({ pending: [...state.pending.filter((p) => p.visit.id !== visit.id), { gid, visit, baseVersion }], draft: null });
  void sync();
}
export const discardPending = (id: string) => { set({ pending: state.pending.filter((p) => p.visit.id !== id) }); void sync(); };
/** Conflicto: guarda la versión del móvil sobre la última del servidor. */
export async function forcePending(p: Pending) {
  const current = (await loadGroup(p.gid)).visits.find((v) => v.id === p.visit.id);
  if (!current) throw new Error('La visita está en la papelera. Restáurala antes.');
  set({ pending: state.pending.map((x) => (x.visit.id === p.visit.id ? { gid: p.gid, visit: p.visit, baseVersion: current.version } : x)) });
  await sync();
}
export function selectGroup(gid: string) {
  set({ gid });
  void sync();
}
export function clearLocal() {
  localStorage.removeItem(KEY);
  state = { ...empty };
  listeners.forEach((f) => f());
}

export function startSync() {
  void sync();
  addEventListener('online', () => void sync());
  addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync(); });
  void navigator.storage?.persist?.();
}
