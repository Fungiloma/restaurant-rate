import { useRef, useState, useSyncExternalStore } from 'react';
import { finished, type Kept } from './draft.ts';
import { breakdown } from '../shared/scoring.ts';
import type { GroupData, Me, Person, Plate, Visit, VisitInput } from '../shared/types.ts';

/** Visita guardada en el móvil y aún no confirmada por el servidor. */
export interface Pending {
  gid: string; visit: VisitInput; baseVersion: number; error?: string; status?: number;
  /** Lo guardado antes sobre la misma versión, que quizá se subió sin que llegara la respuesta. */
  previous?: VisitInput[];
}
export interface Draft {
  gid: string; visit: VisitInput; baseVersion: number; step: number; kept?: Kept;
  /** Al editar, cómo era la visita. Los borradores de versiones anteriores no lo traen. */
  original?: VisitInput;
}
interface State { me: Me | null; gid: string; data: Record<string, GroupData>; pending: Pending[]; draft: Draft | null; online: boolean; syncing: boolean; reveal: string | null; toast: { text: string; id: number } | null }

export const OFFLINE = 'Sin conexión. Inténtalo cuando vuelvas a tener red.';
const STALE = -1;
export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response, json: any;
  pull();
  const user = state.me?.user?.id;
  try {
    // Con mala cobertura una petición puede no responder nunca. Una copia grande tarda más en subir.
    r = await fetch('/api' + path, { method, signal: AbortSignal.timeout(path.endsWith('/import') ? 90_000 : 20_000), body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' } });
    json = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  } catch {
    throw new ApiError(0, OFFLINE);
  }
  // Si mientras tanto se ha cerrado la sesión, aquí o en otra pestaña, la respuesta es de quien ya no está.
  pull();
  if (user && user !== state.me?.user?.id) throw new ApiError(STALE, 'La sesión ha cambiado. Inténtalo otra vez.');
  if (!r.ok) throw new ApiError(r.status, json?.error ?? 'El servidor no responde. Inténtalo más tarde.');
  return json as T;
}

const KEY = 'restaurant-rater';
const PERSISTED = ['me', 'gid', 'data', 'pending', 'draft'] as const;
const empty: State = { me: null, gid: 'fundadores', data: {}, pending: [], draft: null, online: true, syncing: false, reveal: null, toast: null };

let state = empty;
/** Lo último leído o escrito en localStorage. `null`: vacío. */
let raw: string | null = null;
/** Hay cambios que no han cabido en localStorage: solo están en memoria. */
let unsaved = false;
/** Recoge lo que haya guardado otra pestaña. El grupo elegido es de cada una. */
function pull(first = false) {
  if (unsaved) return;
  try {
    const now = localStorage.getItem(KEY);
    if (now === raw) return;
    const { gid = state.gid, ...saved } = JSON.parse(now ?? '{}') as Partial<State>;
    raw = now;
    state = { ...state, me: null, data: {}, pending: [], draft: null, ...saved, gid: first ? gid : state.gid };
  } catch { /* Sin acceso o ilegible: vale lo que hay en memoria. */ }
}
pull(true);
const listeners = new Set<() => void>();
export const get = () => state;
export const useStore = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, get);

/** Lo que dependa del estado anterior se pasa como función: así se aplica sobre lo que hayan guardado las demás pestañas. */
export function set(change: Partial<State> | ((s: State) => Partial<State>)) {
  pull();
  const patch = typeof change === 'function' ? change(state) : change;
  state = { ...state, ...patch };
  if (PERSISTED.some((k) => k in patch)) {
    const next = JSON.stringify(Object.fromEntries(PERSISTED.map((k) => [k, state[k]])));
    try { localStorage.setItem(KEY, next); raw = next; unsaved = false; }
    catch { unsaved = true; if ('pending' in patch || 'draft' in patch) state = { ...state, toast: { text: 'El móvil no tiene espacio: no cierres la app sin conexión.', id: Date.now() } }; }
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

/** Como `attempt`, pero de una en una: un segundo toque mientras responde el servidor no repite la acción. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = async (f: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try { await attempt(f); } finally { running.current = false; setBusy(false); }
  };
  return [busy, run] as const;
}

const putVisit = (data: State['data'], gid: string, v: Visit) => {
  const d = data[gid];
  return d ? { ...data, [gid]: { ...d, visits: [...d.visits.filter((x) => x.id !== v.id), v] } } : data;
};

export const editDraft = (gid: string, { score: _s, version, createdBy: _c, canEdit: _e, ...visit }: Visit, step = 0): Draft => ({ gid, visit, baseVersion: version, step, original: visit });
const content = (v: VisitInput) => JSON.stringify(finished(v, String));
export const unchanged = (d: Draft) => !!d.original && content(d.visit) === content(d.original);
/** Una visita nueva tal como se abre. La hora en minutos exactos solo la deja el selector de fecha: entonces ya se ha elegido algo. */
const blank = ({ visit: v, baseVersion, original, kept }: Draft) => {
  const fresh = (ps: Plate[], name: string) => ps.length === 1 && ps[0]!.name === name && !Object.keys(ps[0]!.scores).length && !ps[0]!.skipped.length;
  return !original && !baseVersion && !kept && v.visitedAt % 60_000 !== 0 && !v.restaurant && !v.category && !v.city && !v.country && !v.note && v.pricePerPerson === null
    && !v.diners.length && !v.mainShared && !v.mains.length && !Object.keys(v.adjustments).length && fresh(v.starters, 'Entrante 1') && fresh(v.desserts, 'Postre 1');
};
/** El borrador que hay que conservar: no lo es una edición en la que no se ha cambiado nada ni una visita nueva sin nada escrito. */
export const openDraft = (s: State) => (s.draft && !unchanged(s.draft) && !blank(s.draft) ? s.draft : null);
export const isEdit = (s: State, d: Draft) => !!d.original || d.baseVersion > 0 || s.pending.some((p) => p.visit.id === d.visit.id);

/** Datos del grupo con los cambios pendientes del móvil por encima. */
export function groupView(s: State, gid: string): GroupData | null {
  const d = s.data[gid];
  if (!d) return null;
  const mine = s.pending.filter((p) => p.gid === gid);
  if (!mine.length) return d;
  const local = mine.map((p): Visit => ({ ...p.visit, score: breakdown(p.visit).final, version: p.baseVersion, createdBy: s.me?.user?.id ?? null, canEdit: true }));
  return { ...d, visits: [...d.visits.filter((v) => !mine.some((p) => p.visit.id === v.id)), ...local] };
}

/** Para poder abrir, guardar o descartar algo de un grupo que ya no está y del que no quedan datos en el móvil. */
export function orphanView(s: State, gid: string): GroupData | null {
  const visits = [...s.pending, ...(s.draft ? [s.draft] : [])].filter((p) => p.gid === gid).map((p) => p.visit);
  if (!visits.length) return null;
  const people = [...new Set(visits.flatMap((v) => v.diners))].map((id, i) => ({ id, name: `Comensal ${i + 1}`, linked: false, isMe: false, active: true }));
  return groupView({ ...s, data: { [gid]: { group: { id: gid, name: 'Grupo no disponible', isPublic: false, role: 'guest' }, people, visits: [] } } }, gid);
}

export async function refreshMe() {
  const me = await api<Me>('GET', '/me');
  const known = new Set(me.groups.map((g) => g.id));
  set((s) => {
    // Los datos de un grupo al que ya no se llega se conservan mientras quede algo suyo sin subir: traen los nombres.
    const keep = new Set([...known, ...s.pending.map((p) => p.gid), ...(s.draft ? [s.draft.gid] : [])]);
    return { me, data: Object.fromEntries(Object.entries(s.data).filter(([id]) => keep.has(id))), gid: known.has(s.gid) ? s.gid : me.groups[0]?.id ?? 'fundadores' };
  });
}
export async function loadGroup(gid: string) {
  const d = await api<GroupData>('GET', `/groups/${encodeURIComponent(gid)}`);
  set((s) => ({ data: { ...s.data, [gid]: d } }));
  return d;
}

/** Si ya había alguien con ese nombre, recarga la lista antes de decirlo para que se le vea. */
export async function addPerson(gid: string, person: { id: string; name: string }) {
  let clash: unknown;
  await api<Person>('POST', `/groups/${gid}/people`, person).catch((e) => { if (e.status !== 409) throw e; clash = e; });
  await loadGroup(gid);
  if (clash) throw clash;
}

let running: Promise<boolean> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let wait = 0;
const RETRY_MIN = 5000, RETRY_MAX = 5 * 60_000;
/** Sube lo pendiente y después baja lo nuevo. Devuelve si se ha podido actualizar. */
export const sync = (): Promise<boolean> => (running ??= (async () => {
  clearTimeout(retry);
  try {
    let result: Awaited<ReturnType<typeof run>>;
    // Lo que se guarde durante una pasada, o el grupo que se elija, se recoge en la siguiente.
    do result = await run(); while (result === 'more');
    // Un fallo no siempre viene con un aviso de corte: se reintenta solo, cada vez más espaciado.
    wait = result === 'failed' ? Math.min(RETRY_MAX, wait * 2 || RETRY_MIN) : 0;
    if (wait) retry = setTimeout(() => { if (document.visibilityState === 'visible') void sync(); }, wait);
    return result === 'done';
  } finally { running = null; }
})());
/** Al volver la red, la app o el usuario no hay que esperar lo acumulado. */
const syncNow = () => { wait = 0; void sync(); };
const nextPending = () => { pull(); return state.pending.find((p) => !p.error); };
// Otra pestaña puede haberla leído de nuevo o haberla marcado: se compara el contenido.
const sameSave = (a: Pending, b: Pending) => a.baseVersion === b.baseVersion && JSON.stringify(a.visit) === JSON.stringify(b.visit);
const transient = (e: unknown) => e instanceof ApiError && (e.status <= 0 || e.status === 408 || e.status === 429 || e.status >= 500);

/** Sube una visita. Devuelve también qué versión era la que ha aceptado el servidor. */
async function upload(p: Pending): Promise<[Pending, Visit]> {
  const put = async (visit: VisitInput) => {
    const { mine, ...v } = await api<Visit & { mine?: boolean }>('PUT', `/groups/${p.gid}/visits/${p.visit.id}`, { visit, baseVersion: p.baseVersion });
    return { v, mine };
  };
  try { return [p, (await put(p.visit)).v]; } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    // El choque puede ser con una subida anterior de este móvil, si se perdió la respuesta. Repetirla lo aclara sin cambiar nada: el servidor
    // solo la acepta si es justo lo que tiene guardado. Es la propia si es la versión siguiente a la de partida (nadie más la ha tocado) y la
    // guardó esta misma cuenta. Si no, el conflicto es real. Una visita nueva solo ha podido crearla quien tiene su identificador.
    for (const visit of p.previous ?? []) {
      const r = await put(visit).catch((x: unknown) => { if (x instanceof ApiError && [400, 409].includes(x.status)) return null; throw x; });
      if (r?.v.version === p.baseVersion + 1 && (r.mine || !p.baseVersion)) return [{ ...p, visit }, r.v];
    }
    throw e;
  }
}

async function run(): Promise<'done' | 'more' | 'failed'> {
  set({ syncing: true });
  try {
    await refreshMe();
    let session = !!state.me?.user;
    // Cada vuelta retira la visita de la cola, la marca con error o la deja sobre una versión nueva.
    for (let p; session && (p = nextPending());) {
      const tried = p;
      try {
        const [sent, v] = await upload(p);
        // Si se volvió a editar durante la subida, queda pendiente sobre la versión recién guardada.
        set((s) => ({
          data: putVisit(s.data, sent.gid, v),
          pending: s.pending.flatMap((x) => (sameSave(x, sent) ? [] : x.visit.id === v.id ? [{ ...x, baseVersion: v.version }] : [x])),
          // Lo mismo si se está editando: de lo contrario, al guardar chocaría con esta misma subida.
          ...(s.draft?.visit.id === v.id && s.draft.baseVersion === sent.baseVersion && { draft: { ...s.draft, baseVersion: v.version } }),
        }));
      } catch (e) {
        if (!(e instanceof ApiError) || transient(e)) throw e;
        if (e.status === 401) session = false;
        else set((s) => ({ pending: s.pending.map((x) => (sameSave(x, tried) ? { ...x, error: e.message, status: e.status } : x)) }));
      }
    }
    const { gid } = state;
    await loadGroup(gid);
    set({ online: true });
    return state.gid !== gid || (session && nextPending()) ? 'more' : 'done';
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === STALE) return 'more';
    if (transient(e)) set({ online: false });
    return 'failed';
  } finally {
    set({ syncing: false });
  }
}

export function saveVisit(gid: string, visit: VisitInput, baseVersion: number) {
  set((s) => {
    const old = s.pending.find((p) => p.visit.id === visit.id && p.baseVersion === baseVersion);
    return { pending: [...s.pending.filter((p) => p.visit.id !== visit.id), { gid, visit, baseVersion, ...(old && { previous: [...old.previous ?? [], old.visit] }) }], draft: null };
  });
  syncNow();
}
export const discardPending = (id: string) => { set((s) => ({ pending: s.pending.filter((p) => p.visit.id !== id) })); syncNow(); };
/** Lo que impedía subirla puede haberse arreglado fuera: otra cuenta, o una visita restaurada. */
export async function retryPending(p: Pending) {
  set((s) => ({ pending: s.pending.map((x) => (sameSave(x, p) ? { gid: p.gid, visit: p.visit, baseVersion: p.baseVersion } : x)) }));
  await sync();
}
/** Conflicto: guarda la versión del móvil sobre la última del servidor. */
export async function forcePending(p: Pending) {
  const current = (await loadGroup(p.gid)).visits.find((v) => v.id === p.visit.id);
  if (!current) throw new Error('La visita está en la papelera. Restáurala antes.');
  set((s) => ({
    pending: s.pending.map((x) => (sameSave(x, p) ? { gid: p.gid, visit: p.visit, baseVersion: current.version } : x)),
    ...(s.draft?.visit.id === p.visit.id && s.draft.baseVersion === p.baseVersion && { draft: { ...s.draft, baseVersion: current.version } }),
  }));
  await sync();
}
export function selectGroup(gid: string) {
  set({ gid });
  syncNow();
}
export function clearLocal() {
  localStorage.removeItem(KEY);
  raw = null; unsaved = false;
  state = { ...empty };
  listeners.forEach((f) => f());
}

export function startSync() {
  void sync();
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) set({}); });
  addEventListener('online', syncNow);
  addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  void navigator.storage?.persist?.();
}
