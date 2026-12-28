import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { finished, mend, mendKept, type Kept } from './draft.ts';
import { breakdown } from '../shared/scoring.ts';
import type { GroupData, GroupSummary, Me, Person, Plate, Visit, VisitInput } from '../shared/types.ts';
import { cents } from '../shared/visit.ts';

export interface Owner { id: string; name: string }
/** Visita guardada en el móvil y aún no confirmada por el servidor. */
export interface Pending {
  gid: string; visit: VisitInput; baseVersion: number; error?: string; status?: number;
  /** Dónde está en localStorage y cuándo se guardó. */
  key: string; at: number;
  /** La cuenta que la guardó. Falta en lo guardado por versiones anteriores con la sesión caducada. */
  by?: Owner;
  /** Identifica este guardado: así el servidor lo reconoce si se repite. Falta en lo guardado por versiones anteriores. */
  save?: string;
  /** Lo guardado antes sobre la misma versión, que quizá se subió sin que llegara la respuesta. */
  previous?: Saving[];
}
type Saving = VisitInput & { save?: string };
export interface Draft {
  by?: Owner; gid: string; visit: VisitInput; baseVersion: number; step: number; kept?: Kept;
  /** Al editar, cómo era la visita. Los borradores de versiones anteriores no lo traen. */
  original?: VisitInput;
  /** Lo escrito en el precio, mientras no sea un precio. */
  price?: string;
}
/** `uploading`: la clave de lo que se está subiendo ahora mismo. `working`: lo que se avisa mientras dura algo largo. */
interface State { uploading: string | null; working: string | null; me: Me | null; gid: string; data: Record<string, GroupData>; pending: Pending[]; draft: Draft | null; online: boolean; syncing: boolean; reveal: string | null; toast: { text: string; id: number; /** Ya no es verdad: se quita sin esperar. */ over?: (s: State) => boolean } | null;
  /** No se ha podido conectar, pero porque el servidor falla: el móvil tiene red. */ down: boolean }

export const OFFLINE = 'Sin conexión. Inténtalo cuando vuelvas a tener red.', DOWN = 'El servidor no responde. Inténtalo más tarde.';
/** Por qué no se ha podido actualizar. */
export const trouble = () => (state.down ? DOWN : OFFLINE);
const FULL = 'El móvil no tiene espacio: no cierres la app sin conexión.';
const STALE = -1;
export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
/** Cuántas escrituras ha aceptado el servidor, o puede haber aceptado: si no llega la respuesta no se sabe. */
let written = 0;
/** Cambia con cada escritura de cualquier pestaña. Sin sitio para guardarlo, cada una sabe solo de las suyas. */
const WRITES = 'restaurant-rater:escrituras';
const lastWrite = () => { try { return `${written} ${localStorage.getItem(WRITES)}`; } catch { return `${written}`; } };
const countWrite = () => { written++; try { localStorage.setItem(WRITES, crypto.randomUUID()); } catch { /* Lleno o sin acceso. */ } };
/** Ni AbortSignal.timeout ni AbortSignal.any existen en iOS 15. */
const timeout = (ms: number, cut?: AbortSignal) => { const c = new AbortController(), stop = () => c.abort(); setTimeout(stop, ms); if (cut?.aborted) stop(); cut?.addEventListener('abort', stop); return c.signal; };
/** `cut`: para darla por perdida antes de tiempo. */
export async function api<T>(method: string, path: string, body?: unknown, cut?: AbortSignal): Promise<T> {
  let r: Response, json: any;
  const before = lastWrite();
  pull();
  const user = state.me?.user?.id;
  try {
    // Con mala cobertura una petición puede no responder nunca. Una copia grande tarda más en subir.
    r = await fetch('/api' + path, { method, signal: timeout(path.endsWith('/import') ? 90_000 : 20_000, cut), body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' } });
    json = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  } catch {
    if (method !== 'GET') countWrite();
    throw new ApiError(0, OFFLINE);
  }
  // Si mientras tanto se ha cerrado la sesión, aquí o en otra pestaña, la respuesta es de quien ya no está.
  pull();
  if (user && user !== state.me?.user?.id) throw new ApiError(STALE, 'La sesión ha cambiado. Inténtalo otra vez.');
  if (method !== 'GET' && (r.ok || r.status >= 500)) countWrite();
  if (!r.ok) throw new ApiError(r.status, json?.error ?? DOWN);
  // Lo que se pidió antes de una escritura, de esta pestaña o de otra, puede venir sin ella, y taparía lo que ya se ve: se pide otra vez.
  else if (method === 'GET' && lastWrite() !== before) return api<T>(method, path, undefined, cut);
  return json as T;
}

/**
 * Cada visita pendiente y el borrador van en su propia clave. Una pestaña puede leer con retraso lo que otra acaba de escribir:
 * si compartieran clave, al guardar lo suyo borraría lo de la otra. Aquí solo se escribe lo que cambia y solo se borra lo que se conoce.
 */
const KEY = 'restaurant-rater', DRAFT = `${KEY}:borrador`, SAVE = `${KEY}:visita:`, GROUPS = `${KEY}:grupos`;
const SHARED = ['me', 'gid', 'data'] as const;
const empty: State = { uploading: null, working: null, me: null, gid: 'fundadores', data: {}, pending: [], draft: null, online: true, syncing: false, reveal: null, toast: null, down: false };

let state = empty;
/** Lo último leído o escrito en cada clave. */
let seen = new Map<string, string>();
/** Claves que no han cabido en localStorage: lo bueno está solo en memoria. */
const unsaved = new Set<string>();
/** Lo ya sustituido que sigue en localStorage, por clave, hasta que quepa la visita (su identificador) que lo sustituye. */
const held = new Map<string, string>();
/** Se está avisando de que no hay sitio. Dura lo que haga falta, así que si a la vez hay algo que resolver se dicen juntos. */
export const isFull = (s: State) => s.toast?.text === FULL;
/** Nada de lo escrito está solo en memoria. */
export const allSaved = () => ![...unsaved].some((k) => k !== KEY);
const waits = (id: string) => state.pending.some((p) => p.visit.id === id && unsaved.has(p.key));

const onDisk = () => {
  const now = new Map<string, string>();
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k === KEY || k === DRAFT || k.startsWith(SAVE)) now.set(k, localStorage.getItem(k)!); }
  return now;
};
/** Todo lo de la app que hay en el móvil, tal cual, y lo que solo está en memoria: para poder guardarlo aunque una pantalla falle. */
export const phoneCopy = () => ({ movil: Object.fromEntries([...onDisk()].map(([k, raw]) => [k, parse(raw) ?? raw])), memoria: { pending: state.pending, draft: state.draft } });
/** Algo ilegible en una clave no impide leer las demás. */
const parse = <T,>(raw: string | undefined): T | undefined => { try { return raw === undefined ? undefined : JSON.parse(raw); } catch { return undefined; } };
/** Si cabe. Si no, lo que hubiera en esa clave sigue ahí. */
function fits(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  try { localStorage.setItem(key, raw); seen.set(key, raw); unsaved.delete(key); return true; } catch { return false; }
}
const write = (key: string, value: unknown) => fits(key, value) || (unsaved.add(key), false);
const drop = (key: string) => { localStorage.removeItem(key); seen.delete(key); unsaved.delete(key); held.delete(key); };
const shared = () => Object.fromEntries(SHARED.map((k) => [k, state[k]]));
/** Sin sitio, se quita antes lo que se puede volver a descargar. */
const make = (key: string, value: unknown) => write(key, value) || (write(KEY, { ...shared(), data: {} }) && write(key, value));

/** De cada visita vale lo último que haya guardado cada cuenta. */
const latest = (all: Pending[]) => all.sort((a, b) => a.at - b.at).filter((p, i) => !all.some((x, j) => j > i && x.visit.id === p.visit.id && x.by?.id === p.by?.id));

/** Lo leído del móvil puede ser de otra versión de la app: se arregla al leerlo. Lo que ni así se entiende sigue guardado, pero no se enseña. */
const nameIn = (gid: string) => (id: string) => { const people = state.data?.[gid]?.people; return Array.isArray(people) ? people.find((p) => p.id === id)?.name : undefined; };
const savedVisit = (raw: unknown, gid: string) => { const v = mend(raw, nameIn(gid)); return v && cents(v); };
const by = (raw: unknown) => { const o = raw as Owner | undefined; return typeof o?.id === 'string' ? { id: o.id, name: String(o.name ?? '') } : undefined; };
function readDraft(raw: Partial<Draft> | null | undefined): Draft | null {
  const gid = raw?.gid, visit = typeof gid === 'string' ? savedVisit(raw!.visit, gid) : null;
  if (!raw || !gid || !visit) return null;
  const { original, kept, price, step, baseVersion } = raw, was = original && savedVisit(original, gid);
  return { by: by(raw.by), gid, visit, baseVersion: Number(baseVersion) || 0, step: Math.min(5, Math.max(0, Math.trunc(Number(step)) || 0)), kept: mendKept(kept), ...(was && { original: was }), ...(typeof price === 'string' && { price }) };
}
function readPending(raw: Partial<Pending> | null | undefined, key: string): Pending | null {
  const visit = raw && typeof raw.gid === 'string' ? mend(raw.visit, nameIn(raw.gid)) : null;
  return !raw || !visit ? null : { ...(raw as Pending), key, at: Number(raw.at) || 0, visit, by: by(raw.by), baseVersion: Number(raw.baseVersion) || 0 };
}

/** Hasta esta versión todo iba en una sola clave. Lo pendiente y el borrador son de la cuenta que estuviera abierta. */
function migrate(old: { me?: Me | null; pending?: Omit<Pending, 'key' | 'at'>[]; draft?: Draft | null }) {
  const by = old.me?.user ? { id: old.me.user.id, name: old.me.user.name } : undefined;
  const pending = (Array.isArray(old.pending) ? old.pending : []).flatMap((p) => readPending({ by, ...p, at: 0 }, `${SAVE}${p?.visit?.id}`) ?? []);
  const draft = !state.draft && old.draft ? readDraft({ by, ...old.draft }) : null;
  if (!pending.length && !draft) return;
  state = { ...state, draft: draft ?? state.draft, pending: latest([...state.pending.filter((p) => !pending.some((x) => x.key === p.key)), ...pending]) };
  const save = () => [...pending.map((p) => write(p.key, p)), !draft || write(DRAFT, draft)].every(Boolean);
  // Sin sitio, se quita antes lo que se puede volver a descargar.
  if (!save()) { write(KEY, { ...shared(), data: {} }); save(); }
  write(KEY, shared());
}

/** Recoge lo que haya guardado otra pestaña. El grupo elegido es de cada una. */
function pull(first = false) {
  try {
    // Lo que ha escrito otra pestaña es posterior a lo que aquí no cupo. Que falte algo que aquí no cupo no dice nada.
    const now = onDisk(), changed = (k: string) => now.get(k) !== seen.get(k) && (now.has(k) || !unsaved.has(k)), before = seen;
    let old: Parameters<typeof migrate>[0] | undefined;
    // Con la misma cuenta, lo descargado que no cupo es mejor que lo que haya: la otra pestaña puede haberlo quitado para hacer sitio.
    if (now.get(KEY) !== seen.get(KEY) && !(unsaved.has(KEY) && state.me?.user?.id === parse<Partial<State>>(now.get(KEY))?.me?.user?.id)) {
      unsaved.delete(KEY);
      const { gid = state.gid, pending, draft, ...saved } = parse<Partial<State>>(now.get(KEY)) ?? {};
      state = { ...state, me: null, data: {}, ...saved, gid: first ? gid : state.gid };
      old = { me: state.me, pending, draft };
    }
    if (changed(DRAFT)) { unsaved.delete(DRAFT); state = { ...state, draft: readDraft(parse(now.get(DRAFT))) }; }
    if ([...now.keys()].some((k) => k.startsWith(SAVE) && changed(k)) || state.pending.some((p) => changed(p.key))) {
      const kept = new Map(state.pending.map((p) => [p.key, p]));
      const read = [...now].flatMap(([k, raw]) => {
        if (!k.startsWith(SAVE)) return [];
        if (kept.has(k) && raw === before.get(k)) return [kept.get(k)!];
        return readPending(parse(raw), k) ?? [];
      });
      state = { ...state, pending: latest([...state.pending.filter((p) => unsaved.has(p.key)), ...read]) };
      for (const k of unsaved) if (k.startsWith(SAVE) && !state.pending.some((p) => p.key === k)) unsaved.delete(k);
      // Lo que ya tiene una versión posterior no hace falta.
      for (const p of read) if (!state.pending.includes(p)) { if (waits(p.visit.id)) held.set(p.key, p.visit.id); else { localStorage.removeItem(p.key); now.delete(p.key); } }
    }
    seen = now;
    if (old) migrate(old);
  } catch { /* Sin acceso: vale lo que hay en memoria. */ }
}
pull(true);
const listeners = new Set<() => void>();
export const get = () => state;
export const useStore = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, get);

/** Guarda una visita. Si no cabe, se escribe encima de la que sustituye: así hay siempre una de las dos. */
function writePending(p: Pending) {
  if (write(p.key, p)) return;
  const old = [...held].find(([k, id]) => id === p.visit.id && k !== DRAFT && seen.has(k))?.[0], over = old && { ...p, key: old };
  if (!over || !fits(over.key, over)) return void make(p.key, p);
  held.delete(over.key); unsaved.delete(p.key);
  state = { ...state, pending: state.pending.map((x) => (x === p ? over : x)) };
}

/** Lo que dependa del estado anterior se pasa como función: así se aplica sobre lo que hayan guardado las demás pestañas. */
export function set(change: Partial<State> | ((s: State) => Partial<State>)) {
  pull();
  const patch = typeof change === 'function' ? change(state) : change, before = state;
  state = { ...state, ...patch };
  // Primero la visita y después lo que la sustituye: si la app se cierra a medias, sobra algo pero no falta.
  const todo = new Set(unsaved), whole = seen.get(KEY);
  for (const p of state.pending) if (!before.pending.includes(p)) todo.add(p.key);
  if (state.draft && state.draft !== before.draft) todo.add(DRAFT);
  if (SHARED.some((k) => k in patch)) todo.add(KEY);
  if (todo.size > unsaved.size || SHARED.some((k) => k in patch) || 'pending' in patch || 'draft' in patch) {
    for (const p of before.pending) if (!state.pending.some((x) => x.key === p.key)) held.set(p.key, p.visit.id);
    if (before.draft && before.draft.visit.id !== state.draft?.visit.id) { if (seen.has(DRAFT)) held.set(DRAFT, before.draft.visit.id); else unsaved.delete(DRAFT); }
    for (const p of state.pending) if (todo.has(p.key)) writePending(p);
    try {
      for (const [key, id] of held) if (!waits(id)) { if (key === DRAFT ? state.draft : state.pending.some((p) => p.key === key)) held.delete(key); else drop(key); }
      // El borrador de una visita terminada que no cabe es lo único que queda de ella: el siguiente espera en memoria.
      if (state.draft && todo.has(DRAFT)) { if (held.has(DRAFT)) unsaved.add(DRAFT); else make(DRAFT, state.draft); }
      if (todo.has(KEY) || seen.get(KEY) !== whole) write(KEY, shared());
    } catch { /* Sin acceso a localStorage: solo hay memoria. */ }
    if (('pending' in patch || 'draft' in patch) && !allSaved()) state = { ...state, toast: { text: FULL, id: Date.now(), over: allSaved } };
  }
  if (state.toast?.over?.(state)) state = { ...state, toast: null };
  // Lo tapó otro aviso y sigue siendo verdad.
  if (!state.toast && !allSaved()) state = { ...state, toast: { text: FULL, id: Date.now(), over: allSaved } };
  listeners.forEach((f) => f());
}
/** Un aviso largo dura más: hay que poder leerlo. `over`: cuándo deja de ser verdad; se mira con cada cambio, y si ya no lo es no llega a salir. */
export function toast(text: string, over?: (s: State) => boolean) {
  const id = Date.now();
  set({ toast: { text, id, over } });
  setTimeout(() => { if (state.toast?.id === id) set({ toast: null }); }, Math.max(4000, text.length * 65));
}
/**
 * Ejecuta una acción y muestra su error, si lo hay. Los del navegador están en inglés y no dicen nada a quien usa la app.
 * Si ha fallado la red o el servidor puede haberse hecho igual: `done` dice si ya se ve hecho, y entonces el aviso sobra. Si la rechaza el servidor es que aquí se veía algo que ya no es así: se mira otra vez.
 */
export async function attempt(f: () => Promise<unknown>, done?: (s: State) => boolean): Promise<boolean> {
  // Si ya se veía así antes de pedirlo, no dice que se haya hecho.
  const already = done?.(state);
  try { await f(); return true; } catch (e) {
    toast(e instanceof ApiError || (e as Error)?.constructor === Error ? (e as Error).message : 'Error inesperado', !already && e instanceof ApiError && (!e.status || e.status >= 500) ? done : undefined);
    // Lo que ya se estuviera descargando pudo salir antes.
    if (e instanceof ApiError) void Promise.resolve(running).then(syncNow);
    return false;
  }
}

/** El botón o formulario que se está pulsando. */
const pressed = () => { const t = globalThis.event?.target; return t instanceof Element ? t.closest('button, form') : null; };
/** Como `attempt`, pero de una en una: un segundo toque mientras responde el servidor no repite la acción. Si al repetirla en el mismo sitio funciona, se quita el aviso de que había fallado; si lo que sale bien es otra cosa, no. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false), failed = useRef<{ id?: number; from: Element | null }>({ from: null });
  const run = async (f: () => Promise<unknown>, done?: (s: State) => boolean) => {
    if (running.current) return;
    const from = pressed();
    running.current = true; setBusy(true);
    try { if (!await attempt(f, done)) failed.current = { id: state.toast?.id, from }; else if (state.toast && state.toast.id === failed.current.id && from === failed.current.from) set({ toast: null }); } finally { running.current = false; setBusy(false); }
  };
  return [busy, run] as const;
}

/**
 * Lo que una pantalla pide sola al abrirse. Un corte de red no es una respuesta: se repite al volver la red o la app y, por si no avisan, cada vez más espaciado.
 * `what`: qué se pide; si cambia, se pide lo nuevo, y con `null` no hay nada que pedir. `done`: ya ha llegado. `waiting`: ha fallado y se volverá a intentar.
 * `last`: lo último que llegó, que sigue a la vista mientras se vuelve a pedir.
 */
export function useAsk<T>(what: string | null, ask: () => Promise<T>) {
  const [{ done, last, error }, setState] = useState<{ done?: boolean; last?: T; error?: Error }>({}), again = useRef(() => {});
  useEffect(() => {
    setState(({ last }) => ({ last }));
    if (what === null) return;
    let live = true, busy = false, pause = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { live = false; clearTimeout(timer); removeEventListener('online', go); document.removeEventListener('visibilitychange', back); };
    const go = async () => {
      if (busy || !live) return;
      busy = true; clearTimeout(timer);
      try { const last = await ask(); if (live) setState({ done: true, last }); stop(); } catch (e) {
        if (!live) return;
        setState(({ last }) => ({ last, error: e as Error }));
        if (!transient(e)) return stop();
        timer = setTimeout(go, pause = Math.min(RETRY_MAX, pause * 2 || RETRY_MIN));
      } finally { busy = false; }
    };
    const back = () => { if (document.visibilityState === 'visible') void go(); };
    addEventListener('online', go); document.addEventListener('visibilitychange', back);
    again.current = () => void go();
    void go();
    return stop;
  }, [what]);
  return { done, last, error: error?.message ?? '', waiting: !!error && transient(error), again: () => again.current() };
}

/** El servidor ya ha aceptado un cambio: se ve al momento y, aparte, se descarga lo nuevo. Si eso falla no ha fallado la acción, y se reintenta solo. */
export function wrote(gid: string, change: (d: GroupData) => Partial<GroupData>) {
  set((s) => (s.data[gid] ? { data: { ...s.data, [gid]: { ...s.data[gid], ...change(s.data[gid]) } } } : {}));
  syncNow();
}
/** En el orden en que los da el servidor. */
export const byName = (people: Person[]) => people.sort((a, b) => a.name.localeCompare(b.name, 'es'));
/** Un cambio en un grupo ya se ve hecho aquí (`attempt`). */
export const shows = (gid: string, is: (d: GroupData) => boolean) => ({ data }: State) => !!data[gid] && is(data[gid]);
export const without = (id: string) => ({ visits }: GroupData) => ({ visits: visits.filter((x) => x.id !== id) });
/** Una respuesta que llega tarde no tapa otra versión posterior, que pudo subir o descargar otra pestaña. */
export const withVisit = (v: Visit) => ({ visits }: GroupData) => ({ visits: visits.some((x) => x.id === v.id && x.version > v.version) ? visits : [...visits.filter((x) => x.id !== v.id), v] });

export const owner = (s: State): Owner | undefined => (s.me?.user ? { id: s.me.user.id, name: s.me.user.name } : undefined);
/** Con la sesión caducada, una edición es de quien guardó lo que está sin subir. */
export const editDraft = (gid: string, { score: _s, version, createdBy: _c, canEdit: _e, ...v }: Visit, step = 0): Draft => { const visit = cents(v); return { by: owner(state) ?? pendingOf(state, v.id)?.by, gid, visit, baseVersion: version, step, original: visit }; };
/** Lo que dice una visita: ni el orden de la mesa, ni en el que se ha tocado cada cosa, ni un ajuste a cero son un cambio. */
const content = (v: VisitInput) => JSON.stringify(finished({ ...v, diners: [...v.diners].sort() }, String), (k, x) => (k === 'skipped' ? [...x].sort() : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => k !== 'adjustments' || Object.values(y as object).some(Boolean)).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const unchanged = (d: Draft) => !!d.original && !d.price && content(d.visit) === content(d.original);
/** La visita tiene ya otra versión, pero dice lo mismo que al empezar a editarla: ha pasado por la papelera. */
export const sameAsBefore = (d: Draft, now: Visit) => !!d.original && content(editDraft(d.gid, now).visit) === content(d.original);
/**
 * Una visita de una copia no dice lo mismo que la que hay. Si no se sabe con seguridad, no: la copia puede venir estropeada, un comensal que no está en el grupo pudo entrar con otro identificador
 * y la ciudad se enseña con el nombre de la lista, que puede no ser el que tenía. Los espacios de los extremos los quita el servidor.
 */
export const differs = (copy: Visit, now: Visit, people: Person[]) => {
  const said = (v: Visit) => content(JSON.parse(JSON.stringify({ ...editDraft('', v).visit, city: '', country: '' }), (_, x) => (typeof x === 'string' ? x.trim() : x)));
  try { return copy.diners.every((d) => people.some((p) => p.id === d)) && said(copy) !== said(now); } catch { return false; }
};
/** Una visita nueva tal como se abre. La hora en minutos exactos solo la deja el selector de fecha: entonces ya se ha elegido algo. */
const blank = ({ visit: v, baseVersion, original, kept, price }: Draft) => {
  const fresh = (ps: Plate[], name: string) => ps.length === 1 && ps[0]!.name === name && !Object.keys(ps[0]!.scores).length && !ps[0]!.skipped.length && !ps[0]!.family;
  return !original && !baseVersion && !kept && !price && v.visitedAt % 60_000 !== 0 && !v.restaurant && !v.category && !v.city && !v.country && !v.note && v.pricePerPerson === null
    && !v.diners.length && !v.mainShared && !v.mains.length && !Object.keys(v.adjustments).length && fresh(v.starters, 'Entrante 1') && fresh(v.desserts, 'Postre 1');
};
/** El borrador que hay que conservar: no lo es una edición en la que no se ha cambiado nada ni una visita nueva sin nada escrito. */
export const openDraft = (s: State) => (s.draft && !unchanged(s.draft) && !blank(s.draft) ? s.draft : null);
export const isEdit = (s: State, d: Draft) => !!d.original || d.baseVersion > 0 || s.pending.some((p) => p.visit.id === d.visit.id);

/** Quien puede puntuar en el grupo. */
export const writes = (g?: GroupSummary) => g?.role === 'owner' || g?.role === 'member';
/** La cuenta de ahora podría subirla: escribe en su grupo y, si es una edición, la visita sigue ahí y puede cambiarla. */
export const canUpload = (s: State, { gid, visit, baseVersion }: Pick<Pending, 'gid' | 'visit' | 'baseVersion'>) => {
  const now = s.data[gid], there = now?.visits.find((v) => v.id === visit.id);
  return writes(s.me?.groups.find((g) => g.id === gid)) && (there ? there.canEdit : !now || !baseVersion);
};
/** La guardó otra cuenta en este móvil, o no se sabe cuál: no se sube con la de ahora sin preguntar. */
export const foreign = (s: State, p: Pick<Pending, 'by'>) => !!s.me?.user && p.by?.id !== s.me.user.id;
/** Lo pendiente de una visita. Antes lo propio. */
export const pendingOf = (s: State, id: string) => { const all = s.pending.filter((p) => p.visit.id === id); return all.find((p) => !foreign(s, p)) ?? all[0]; };

/** Datos del grupo con los cambios pendientes del móvil por encima. */
export function groupView(s: State, gid: string): GroupData | null {
  const d = s.data[gid];
  if (!d) return null;
  // De otra cuenta solo se enseña lo que no está en el servidor: sus cambios no tapan la visita que ven los demás.
  const ids = new Set(d.visits.map((v) => v.id)), mine = s.pending.filter((p) => p.gid === gid && pendingOf(s, p.visit.id) === p && !(foreign(s, p) && ids.has(p.visit.id)));
  if (!mine.length) return d;
  const local = mine.map((p): Visit => ({ ...p.visit, score: breakdown(p.visit).final, version: p.baseVersion, createdBy: p.by?.id ?? null, canEdit: !foreign(s, p) }));
  return { ...d, visits: [...d.visits.filter((v) => !mine.some((p) => p.visit.id === v.id)), ...local] };
}

/** Para poder abrir, guardar o descartar algo de un grupo que ya no está y del que no quedan datos en el móvil. */
export function orphanView(s: State, gid: string): GroupData | null {
  const visits = [...s.pending, ...(s.draft ? [s.draft] : [])].filter((p) => p.gid === gid).map((p) => p.visit);
  if (!visits.length) return null;
  const people = [...new Set(visits.flatMap((v) => v.diners))].map((id, i) => ({ id, name: `Comensal ${i + 1}`, linked: false, isMe: false, active: true }));
  return groupView({ ...s, data: { [gid]: { group: { id: gid, name: 'Grupo no disponible', isPublic: false, role: 'guest' }, people, visits: [] } } }, gid);
}

/** El grupo que veía cada cuenta, para cuando vuelva a entrar. El primero de la lista sale solo. */
const keptGroups = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(GROUPS)!) ?? {}; } catch { return {}; } };
function keepGroup(s: State, forget = false) {
  const id = s.me?.user?.id;
  if (!id) return;
  const { [id]: _, ...rest } = keptGroups(), all = forget || s.gid === s.me!.groups[0]?.id ? rest : { ...rest, [id]: s.gid };
  try { if (Object.keys(all).length) localStorage.setItem(GROUPS, JSON.stringify(all)); else localStorage.removeItem(GROUPS); } catch { /* Sin sitio, se elige otra vez. */ }
}
/** La cuenta con la que esta pestaña eligió su grupo. Al leer lo de otra puede cambiar la de `state` sin que aquí se haya mirado cuál le toca. */
let account = state.me?.user?.id;
export async function refreshMe(cut?: AbortSignal) {
  const me = await api<Me>('GET', '/me', undefined, cut);
  const known = new Set(me.groups.map((g) => g.id));
  set((s) => {
    // Los datos de un grupo al que ya no se llega se conservan mientras quede algo suyo sin subir: traen los nombres.
    const keep = new Set([...known, ...s.pending.map((p) => p.gid), ...(s.draft ? [s.draft.gid] : [])]);
    const old = s.me?.user?.id, now = me.user?.id;
    // Si la sesión la acaba de abrir otra ventana, el grupo que hay aquí no es el suyo: una respuesta de antes de entrar borraría el que se recuerda.
    if (old !== now && account === old) keepGroup(s);
    const gid = [(old !== now || !account) && now && keptGroups()[now], s.gid, me.groups[0]?.id].find((id) => id && known.has(id)) || 'fundadores';
    account = now;
    return { me, data: Object.fromEntries(Object.entries(s.data).filter(([id]) => keep.has(id))), gid };
  });
}
export async function loadGroup(gid: string, cut?: AbortSignal) {
  const d = await api<GroupData>('GET', `/groups/${encodeURIComponent(gid)}`, undefined, cut);
  set((s) => ({ data: { ...s.data, [gid]: d } }));
  return d;
}

/** Si ya había alguien con ese nombre, recarga la lista antes de decirlo para que se le vea. */
export async function addPerson(gid: string, person: { id: string; name: string }) {
  await api('POST', `/groups/${gid}/people`, person).catch(async (e) => { if (e.status === 409) await loadGroup(gid).catch(() => {}); throw e; });
  const added: Person = { id: person.id, name: person.name.trim(), linked: false, isMe: false, active: true };
  wrote(gid, ({ people }) => ({ people: byName([...people.filter((p) => p.id !== added.id), added]) }));
}

let running: Promise<boolean> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let wait = 0;
/** Se ha ido la red después de empezar la pasada en marcha: que termine una descarga no dice que haya vuelto. */
let away = false;
/** El grupo de la visita o del borrador que se está viendo, si no es el elegido: también hay que tenerlo al día. */
let viewed: string | undefined;
export function viewGroup(gid?: string) {
  viewed = gid;
  if (gid) syncNow();
}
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
export const syncNow = () => { wait = 0; void sync(); };
const nextPending = () => { pull(); return state.pending.find((p) => !p.error && !foreign(state, p)); };
// Otra pestaña puede haberla leído de nuevo o haberla marcado: la clave y la hora dicen si es lo mismo que se guardó.
const sameSave = (a: Pending, b: Pending) => a.key === b.key && a.at === b.at && a.baseVersion === b.baseVersion;
const transient = (e: unknown) => e instanceof ApiError && (e.status <= 0 || e.status === 408 || e.status === 429 || e.status >= 500);

/** `landed`: ya había entrado en una subida anterior, en la versión `at`, y después ha cambiado; la visita es la de ahora. `deleted`: además está en la papelera. `still`: ya había entrado y sigue igual, aunque haya pasado por la papelera. */
type Saved = Visit & { mine?: boolean; landed?: boolean; at?: number; deleted?: boolean; still?: boolean };
/** Sube una visita. `all`: el servidor tiene lo último que se guardó y no hay nada más que subir. */
async function upload(p: Pending, cut?: AbortSignal): Promise<{ v: Saved; all: boolean }> {
  set({ uploading: p.key });
  const last: Saving = { ...p.visit, save: p.save }, text = ({ save: _, ...visit }: Saving) => JSON.stringify(visit);
  const put = (x: Saving) => {
    // Volver a guardar lo mismo no es otra cosa: vale que haya entrado cualquiera de las veces. Si alguna es de una versión anterior, sin identificador, se envía como lo hacía ella.
    const saves = [...p.previous ?? [], last].filter((y) => text(y) === text(x)).map((y) => y.save), { save: _, ...visit } = x;
    return api<Saved>('PUT', `/groups/${p.gid}/visits/${p.visit.id}`, { visit, baseVersion: p.baseVersion, ...(saves.every(Boolean) && { saves }) }, cut);
  };
  try {
    const v = await put(last);
    // Lo mismo que ya había: se ha deshecho una edición cuya respuesta se perdió, y que aún podría llegar y taparlo. Se guarda antes, y encima lo de ahora.
    // Se prueba con todas: las que son iguales a lo de ahora no cambian nada, y otra puede haber llegado mientras tanto. Si ninguna entra, es que ya no puede. Que otra persona haya guardado justo lo mismo no es que haya entrado.
    if (v.mine !== undefined) for (const lost of [...p.previous ?? []].reverse()) {
      const now = await put(lost).catch((x: unknown) => { if (transient(x) || (x as ApiError).status === 401) throw x; return v; });
      if (now.version > v.version && now.mine !== false) return { v: now, all: false };
    }
    return { v, all: true };
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    // El choque puede ser con una subida anterior de este móvil, si se perdió la respuesta. Repetirla lo aclara sin cambiar nada: el servidor
    // reconoce su identificador (`still`). Sin él solo la acepta si es justo lo que tiene guardado, y es la propia si es la versión siguiente a la de
    // partida (nadie más la ha tocado) y la guardó esta misma cuenta. Si no, el conflicto es real. Una visita nueva solo ha podido crearla quien tiene su identificador.
    for (const visit of p.previous ?? []) {
      const v = await put(visit).catch((x: unknown) => { if (x instanceof ApiError && [400, 409].includes(x.status)) return null; throw x; });
      if (v && (v.still || (!v.landed && v.version === p.baseVersion + 1 && (v.mine || !p.baseVersion)))) return { v, all: false };
    }
    throw e;
  } finally { set({ uploading: null }); }
}

/** El servidor la tiene: sale de la cola. */
function accept(tried: Pending, { v: { mine: _m, still: _s, landed, at = tried.baseVersion + 1, deleted, ...v }, all }: Awaited<ReturnType<typeof upload>>) {
  // Si otra persona la ha cambiado después de entrar la mía, lo que falte por subir parte de la mía: así salta el conflicto.
  const base = landed ? at : v.version, same = (x: { visit: VisitInput; baseVersion: number; by?: Owner }) => x.visit.id === v.id && x.baseVersion === tried.baseVersion && x.by?.id === tried.by?.id;
  // Si se volvió a editar durante la subida, queda pendiente sobre la versión recién guardada.
  set((s) => {
    const d = s.data[tried.gid], there = d?.visits.find((x) => x.id === v.id);
    // La respuesta llega tarde: hay otra versión posterior o, si no está a la vista ni en la cola, otra pestaña ya la subió y después se ha borrado. Lo que se restaura se ve con la versión que tenía en la papelera.
    const late = there ? there.version > v.version || (!!deleted && there.version === v.version) : !s.pending.some((p) => p.visit.id === v.id);
    return {
      ...(d && !late && { data: { ...s.data, [tried.gid]: { ...d, ...(deleted ? without(v.id) : withVisit(v))(d) } } }),
      pending: s.pending.flatMap((x) => (all && sameSave(x, tried) ? [] : same(x) ? [{ ...x, baseVersion: base }] : [x])),
      // Lo mismo si se está editando: de lo contrario, al guardar chocaría con esta misma subida.
      ...(s.draft && same({ by: tried.by, ...s.draft }) && { draft: { ...s.draft, baseVersion: base } }),
    };
  });
}

/** Corta la pasada en marcha y empieza otra: lo que quedó pedido sin red puede no responder nunca. Una subida cortada pudo entrar; repetirla no duplica. */
let restart = () => {};
async function run(): Promise<'done' | 'more' | 'failed'> {
  const cutter = new AbortController(), cut = cutter.signal;
  restart = () => cutter.abort();
  away = false;
  set({ syncing: true });
  try {
    await refreshMe(cut);
    let session = !!state.me?.user;
    // Cada vuelta retira la visita de la cola, la marca con error o la deja sobre una versión nueva.
    for (let p; session && (p = nextPending());) {
      const tried = p;
      try {
        accept(tried, await upload(tried, cut));
      } catch (e) {
        if (!(e instanceof ApiError) || transient(e)) throw e;
        if (e.status === 401) session = false;
        else set((s) => ({ pending: s.pending.map((x) => (sameSave(x, tried) ? { ...x, error: e.message, status: e.status } : x)) }));
      }
    }
    const { gid } = state;
    await loadGroup(gid, cut);
    const other = viewed === gid ? undefined : viewed;
    // Si a ese ya no se llega, lo demás está al día: la pantalla que lo enseña lo dice.
    if (other) await loadGroup(other, cut).catch((e) => { if (transient(e)) throw e; });
    set({ online: !away, down: false });
    return state.gid !== gid || (viewed && ![gid, other].includes(viewed)) || (session && nextPending()) ? 'more' : 'done';
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === STALE || cut.aborted) return 'more';
    if (transient(e)) set({ online: false, down: e.status > 0 });
    return 'failed';
  } finally {
    set({ syncing: false });
  }
}

export function saveVisit(gid: string, visit: VisitInput, baseVersion: number) {
  set((s) => {
    const draft = s.draft?.visit.id === visit.id ? s.draft : null, by = draft?.by ?? pendingOf(s, visit.id)?.by ?? owner(s);
    const same = (p: Pending) => p.visit.id === visit.id && p.by?.id === by?.id;
    const old = s.pending.find((p) => same(p) && p.baseVersion === baseVersion);
    const at = Math.max(Date.now(), ...s.pending.map((p) => p.at + 1));
    return { pending: [...s.pending.filter((p) => !same(p)), { key: `${SAVE}${crypto.randomUUID()}`, at, by, gid, visit, baseVersion, save: crypto.randomUUID(), ...(old && { previous: [...old.previous ?? [], { ...old.visit, save: old.save }] }) }], draft: null };
  });
  syncNow();
}
/** La edición a medias de esa misma visita, de la misma cuenta: parte de lo que está sin subir y sin ello no se sostiene. */
export const draftOn = (s: State, p: Pending) => (s.draft?.visit.id === p.visit.id && s.draft.by?.id === p.by?.id ? s.draft : null);
/** Ni a medias de una subida, que podría entrar igual, ni lo que ya no está en la cola. Lo que hubiera llegado al servidor sigue allí. */
export const discardPending = (p: Pending) => { if (state.uploading === p.key) return; set((s) => ({ pending: s.pending.filter((x) => x.key !== p.key), ...(draftOn(s, p) && { draft: null }) })); syncNow(); };
/** Lo que impedía subirla puede haberse arreglado fuera: otra cuenta, o una visita restaurada. */
export async function retryPending(p: Pending) {
  set((s) => ({ pending: s.pending.map((x) => { if (!sameSave(x, p)) return x; const { error: _e, status: _s, ...rest } = x; return rest; }) }));
  await sync();
}
/**
 * La guardó otra cuenta, o no se sabe cuál, y quien está ahora ha dicho que la sube con la suya. Sigue siendo de quien era hasta que el servidor la acepta.
 * `force`: encima de lo que haya cambiado otra persona.
 */
export async function claimPending(p: Pending, force = false) {
  const now = force ? (await loadGroup(p.gid)).visits.find((v) => v.id === p.visit.id) : undefined;
  if (force && !now) throw new Error('La visita está en la papelera. Restáurala antes.');
  const { previous: _, ...rest } = p;
  // Encima de lo de otra persona es otro guardado: aquel pudo entrar antes.
  if (now) accept(p, await upload({ ...rest, save: crypto.randomUUID(), baseVersion: now.version }));
  else {
    // Lo que perdió quien la guardó también podría llegar después: si ha habido que subirlo antes, falta lo de ahora.
    const first = await upload(p);
    accept(p, first);
    if (!first.all) { const again = { ...rest, baseVersion: first.v.version }; accept(again, await upload(again)); }
  }
  await sync();
}
/** El borrador lo dejó otra cuenta, o no se sabe cuál, y quien está ahora ha dicho que sigue con la suya. Antes se comprueba que podrá guardarlo. */
export async function claimDraft() {
  const { draft } = state;
  if (!draft) return;
  await refreshMe();
  if (writes(state.me?.groups.find((g) => g.id === draft.gid))) await loadGroup(draft.gid);
  if (!canUpload(state, draft)) throw new Error('Con tu cuenta no se puede guardar');
  set((s) => (s.draft?.visit.id === draft.visit.id ? { draft: { ...s.draft, by: owner(s) } } : {}));
}
/** Conflicto: guarda la versión del móvil sobre la última del servidor. */
export async function forcePending(p: Pending) {
  const current = (await loadGroup(p.gid)).visits.find((v) => v.id === p.visit.id);
  if (!current) throw new Error('La visita está en la papelera. Restáurala antes.');
  set((s) => ({
    pending: s.pending.map((x) => (sameSave(x, p) ? { key: x.key, at: x.at, by: x.by, gid: p.gid, visit: p.visit, baseVersion: current.version, save: crypto.randomUUID() } : x)),
    ...(s.draft?.visit.id === p.visit.id && s.draft.baseVersion === p.baseVersion && { draft: { ...s.draft, baseVersion: current.version } }),
  }));
  await sync();
}
export function selectGroup(gid: string) {
  set({ gid });
  syncNow();
}
/** Lo que hay sin subir y a medias en un momento dado. */
export type Unsent = Pick<State, 'pending' | 'draft'>;
/** El mismo borrador, sin nada escrito después. */
export const sameDraft = (a: Draft | null, b: Draft | null) => JSON.stringify(a) === JSON.stringify(b);
/**
 * Al cerrar sesión se borra todo salvo lo que dejó sin subir otra cuenta y cuál era su grupo, que con `forget` también.
 * De lo propio solo se va lo de `told`, que es lo que la persona sabe que pierde: lo que haya guardado o escrito después se queda a su nombre, como con una sesión caducada.
 */
export function clearLocal(forget = false, told: Unsent = state) {
  pull();
  const id = state.me?.user?.id, own = (p: Pick<Pending, 'by'>) => id === undefined || !p.by || p.by.id === id;
  keepGroup(state, forget);
  const draft = state.draft && own(state.draft) && (sameDraft(state.draft, told.draft) || !openDraft(state)) ? null : state.draft;
  // Una edición a medias parte de lo que está sin subir: si se queda, se queda con ello.
  const pending = state.pending.filter((p) => !own(p) || !told.pending.some((x) => sameSave(x, p)) || (draft && draftOn(state, p)));
  const waiting = (key: string) => held.has(key) && pending.some((p) => p.visit.id === held.get(key));
  for (const k of [KEY, DRAFT, WRITES, ...state.pending.map((p) => p.key), ...held.keys()]) if (!(k === DRAFT ? draft : pending.some((p) => p.key === k)) && !waiting(k)) drop(k);
  // Los nombres de los comensales de lo que se queda.
  const mine = [...pending, ...(draft ? [draft] : [])].filter(own).map((p) => p.gid);
  state = { ...empty, pending, draft, data: Object.fromEntries(Object.entries(state.data).filter(([gid]) => mine.includes(gid))) };
  if (mine.length) set({ data: state.data }); else listeners.forEach((f) => f());
}
/**
 * Cierra la sesión o, con `forget`, borra la cuenta. `told`: lo que se ha avisado de que se pierde.
 * Solo se borra algo del móvil si llega la respuesta. Si se pierde, o si mientras tanto se ha visto que ya no hay sesión, es como si hubiera caducado: todo se queda.
 */
export async function closeAccount(forget: boolean, told: Unsent = state) {
  const id = state.me?.user?.id;
  if (!id) return;
  try { await api(forget ? 'DELETE' : 'POST', forget ? '/me' : '/logout'); } catch (e) {
    if (state.me?.user?.id !== id) return;
    // Sin sesión no se puede saber si es que la primera vez llegó.
    if (e instanceof ApiError && e.status === 401) throw new ApiError(401, 'Ya no hay sesión. Si acabas de borrar la cuenta, está borrada; si no, entra y repítelo.');
    throw e;
  }
  clearLocal(forget, told);
}

export function startSync() {
  void sync();
  addEventListener('storage', (e) => {
    if (e.key && !e.key.startsWith(KEY)) return;
    set({});
    // En otra pestaña se ha entrado, cerrado la sesión, borrado la cuenta o salido del grupo elegido aquí: se pasa a uno que se pueda ver. Lo que ya se estuviera descargando pudo salir antes.
    if ((state.me?.user && !account) || !state.me?.groups.some((g) => g.id === state.gid)) void Promise.resolve(running).then(syncNow);
  });
  addEventListener('online', () => { away = false; restart(); syncNow(); });
  addEventListener('offline', () => { away = true; set({ online: false, down: false }); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  void navigator.storage?.persist?.();
}
