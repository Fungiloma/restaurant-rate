import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { GroupData, Visit, VisitInput } from '../shared/types.ts';

const KEY = 'restaurant-rater';
const person = (id: string) => ({ id, name: id, linked: false, isMe: false, active: true });
const visit = (id: string, note = ''): VisitInput => ({
  id, restaurant: 'Casa', category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: ['a'], mainShared: false, starters: [],
  mains: [{ id: 'm', name: 'Uno', dinerId: 'a', scores: { a: 7 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: null, note,
});
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Servidor mínimo. `hold` deja las peticiones que coincidan esperando hasta que se suelten. */
let down: boolean, user: object | null, puts: string[], groups: string[], saved: Map<string, { visit: VisitInput; version: number; mine?: boolean }>, hold: { match: string; go: Promise<void> } | null;
/** `busy`: responde 429 a las subidas. `clash`: ya hay un comensal con ese nombre. */
let busy: boolean, clash: boolean;
/** Las próximas subidas llegan al servidor, pero su respuesta se pierde. */
let lost: number;
/** Las pestañas de una prueba no siguen reintentando en la siguiente, por lenta que vaya la máquina. */
const timers = new Set<ReturnType<typeof setTimeout>>();
let calls: string[], disk: Map<string, string>, full: boolean, quota: number, on: Record<string, ((e: object) => void)[]>;
beforeEach(() => {
  down = false; busy = false; clash = false; lost = 0; user = { id: 'u', name: 'U', email: 'u@example.com' }; puts = []; calls = []; groups = ['g1', 'g2']; saved = new Map(); hold = null; disk = new Map(); full = false; quota = Infinity; on = {};
  const wait = setTimeout;
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number) => { const t = wait(f, ms); timers.add(t); return t; });
  const listen = (t: string, f: (e: object) => void) => (on[t] ??= []).push(f);
  vi.stubGlobal('localStorage', { get length() { return disk.size; }, key: (i: number) => [...disk.keys()][i] ?? null, getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { if (full || size() - (disk.get(k)?.length ?? 0) + v.length > quota) throw new Error('lleno'); disk.set(k, v); check(); }, removeItem: (k: string) => { disk.delete(k); check(); } });
  vi.stubGlobal('addEventListener', listen);
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: listen });
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push(`${init.method} ${path}`);
    const me = user;
    if (hold && path.includes(hold.match)) await hold.go;
    if (down) throw new TypeError('sin red');
    if (path === '/api/me') return reply(200, { user: me, groups: groups.map((id) => ({ id, name: id, isPublic: id === 'g1', role: 'member' })), devLogin: false });
    const [, , , gid = '', , vid = ''] = path.split('/');
    if (!groups.includes(gid)) return reply(404, { error: 'Ese grupo no existe o ya no estás en él' });
    if (init.method === 'DELETE') { saved.delete(vid); return new Response(null, { status: 204 }); }
    if (init.method === 'POST') return clash ? reply(409, { error: 'Ya existe esa persona' }) : reply(201, {});
    if (init.method === 'PUT') {
      if (busy) return reply(429, { error: 'Demasiadas peticiones' });
      if (!user) return reply(401, { error: 'Inicia sesión para continuar' });
      const { visit: v, baseVersion } = JSON.parse(init.body as string);
      puts.push(v.note);
      const old = saved.get(vid);
      if (old && JSON.stringify(old.visit) !== JSON.stringify(v) && old.version !== baseVersion) return reply(409, { error: 'Otra persona ha cambiado esta visita' });
      if (!old || JSON.stringify(old.visit) !== JSON.stringify(v)) saved.set(vid, { visit: v, version: (old?.version ?? 0) + 1, mine: true });
      if (lost && lost--) throw new TypeError('respuesta perdida');
      return reply(200, { ...v, score: 7, version: saved.get(vid)!.version, createdBy: 'u', canEdit: true, mine: saved.get(vid)!.mine });
    }
    return reply(200, { group: { id: gid, name: gid, isPublic: false, role: 'member' }, people: [person('a')], visits: [...saved.values()].map((s) => ({ ...s.visit, score: 7, version: s.version, createdBy: 'u', canEdit: true })) } satisfies GroupData);
  });
});
afterEach(() => { vi.useRealTimers(); timers.forEach(clearTimeout); timers.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Lo que ocupa localStorage, y algo que se mira tras cada escritura. */
const size = () => [...disk].reduce((n, [k, v]) => n + k.length + v.length, 0);
let check = () => {};
afterEach(() => { check = () => {}; });

/** Cada copia del módulo es una pestaña: comparten localStorage y nada más. */
const tab = async () => { vi.resetModules(); return import('../src/store.ts'); };
const stored = () => ({ ...JSON.parse(disk.get(KEY) ?? '{}'), draft: JSON.parse(disk.get(`${KEY}:borrador`) ?? 'null'), pending: [...disk].filter(([k]) => k.startsWith(`${KEY}:visita:`)).map(([, v]) => JSON.parse(v)).sort((a, b) => a.at - b.at) });
const holding = (match: string) => { let release!: () => void; hold = { match, go: new Promise<void>((ok) => { release = ok; }) }; return () => { hold = null; release(); }; };
const until = (f: () => unknown) => vi.waitFor(() => { if (!f()) throw new Error('aún no'); });

test('una visita guardada sin red en una pestaña la sube otra, una sola vez', async () => {
  const a = await tab(), b = await tab();
  await a.sync(); await b.sync();
  down = true;
  a.saveVisit('g1', visit('v1', 'sin red'), 0);
  await a.sync();
  down = false;
  await b.sync();
  expect(puts).toEqual(['sin red']);
  expect(stored().pending).toEqual([]);
  // La primera aún la tenía en memoria: ni la reenvía ni la vuelve a guardar.
  a.set({ gid: 'g2' });
  expect(stored().pending).toEqual([]);
  await a.sync();
  expect(puts).toEqual(['sin red']);
});

test('el borrador de una pestaña no lo borra otra, y lo terminado no vuelve', async () => {
  const a = await tab(), b = await tab();
  a.set({ draft: { gid: 'g1', visit: visit('v1', 'a medias'), baseVersion: 0, step: 2 } });
  await b.sync();
  expect(stored().draft.visit.note).toBe('a medias');
  b.saveVisit('g1', visit('v1', 'terminada'), 0);
  await b.sync();
  a.set({ gid: 'g2' });
  expect(stored().draft).toBeNull();
  expect(a.get().draft).toBeNull();
});

test('dos pestañas guardan a la vez visitas distintas y no se pierde ninguna', async () => {
  const a = await tab(), b = await tab();
  down = true;
  a.saveVisit('g1', visit('v1', 'una'), 0);
  b.saveVisit('g1', visit('v2', 'otra'), 0);
  expect(stored().pending.map((p: { visit: VisitInput }) => p.visit.note)).toEqual(['una', 'otra']);
});

test('lo que se pidió antes de una escritura de otra pestaña se vuelve a pedir, una sola vez, y no quita la visita de la vista', async () => {
  const a = await tab(), b = await tab();
  await a.sync(); await b.sync();
  // La respuesta sale del servidor antes de que llegue la visita, y tarda.
  const real = fetch; let release!: () => void, slow = true;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { const r = await real(path, init); if (slow && path === '/api/groups/g1' && init.method === 'GET') { slow = false; await new Promise<void>((ok) => { release = ok; }); } return r; });
  const late = a.loadGroup('g1');
  await until(() => release);
  b.saveVisit('g1', visit('v1', 'de la otra'), 0); await b.sync();
  calls = [];
  const seen: number[] = []; check = () => seen.push(stored().data.g1.visits.length);
  release(); await late;
  expect(seen.filter((n) => n !== 1)).toEqual([]);
  a.set({}); b.set({});
  for (const t of [a, b]) expect(t.groupView(t.get(), 'g1')!.visits.map((v) => v.id)).toEqual(['v1']);
  expect(calls).toEqual(['GET /api/groups/g1']);
  // Sin escrituras no se repite nada.
  calls = []; await Promise.all([a.loadGroup('g1'), b.loadGroup('g1')]);
  expect(calls).toHaveLength(2);
});

test('el aviso de que no hay espacio se quita cuando todo queda guardado', async () => {
  const a = await tab();
  await a.sync();
  down = true; full = true;
  a.saveVisit('g1', visit('v1'), 0);
  expect(a.get().toast?.text).toContain('no tiene espacio');
  // Otro aviso lo tapa un momento, pero sigue siendo verdad.
  a.toast('Otro'); expect(a.get().toast?.text).toBe('Otro');
  a.set({ toast: null }); expect(a.get().toast?.text).toContain('no tiene espacio');
  full = false; a.set((s) => ({ pending: s.pending }));
  expect([a.allSaved(), a.get().toast]).toEqual([true, null]);
});

test('quitar y volver a poner a un comensal no es un cambio', async () => {
  const { editDraft, unchanged } = await tab();
  const main = (d: string) => ({ id: `m${d}`, name: d, dinerId: d, scores: { [d]: 7 }, skipped: [] }), starter = { id: 'e', name: 'Pan', scores: { a: 7, b: 8, c: 6 }, skipped: ['a', 'b'] };
  const v = { ...visit('v1'), diners: ['a', 'b', 'c'], mains: ['a', 'b', 'c'].map(main), starters: [starter], adjustments: { a: { service: 0.1, price: 0 }, b: { service: 0, price: 0 } }, score: 7, version: 1, createdBy: 'u', canEdit: true } as Visit;
  const d = editDraft('g1', v), with_ = (change: Partial<VisitInput>) => unchanged({ ...d, visit: { ...d.visit, ...change } });
  expect(with_({ diners: ['b', 'c', 'a'] })).toBe(true);
  expect(with_({ diners: ['b', 'c', 'a'], starters: [{ ...starter, scores: { c: 6, b: 8, a: 7 }, skipped: ['b', 'a'] }], adjustments: { b: { service: 0, price: 0 }, a: { price: 0, service: 0.1 } } })).toBe(true);
  // Lo demás, sí.
  for (const change of [{ diners: ['b', 'c'] }, { starters: [{ ...starter, skipped: ['a'] }] }, { starters: [{ ...starter, scores: { a: 8, b: 7, c: 6 } }] }, { mains: ['b', 'a', 'c'].map((x, i) => ({ ...main(x), dinerId: ['a', 'b', 'c'][i] })) }]) expect(with_(change as never)).toBe(false);
});

test('sin espacio en el móvil lo pendiente sigue en memoria', async () => {
  const a = await tab();
  await a.sync();
  down = true; full = true;
  a.saveVisit('g1', visit('v1'), 0);
  a.set({ syncing: false });
  expect(a.get().pending).toHaveLength(1);
});

/** Las notas de lo que se recuperaría al volver a abrir la app en este momento. */
const kept = () => [...stored().pending.flatMap((p: { visit?: VisitInput }) => p.visit?.note ?? []), ...(stored().draft?.visit ? [stored().draft.visit.note] : [])];

test('con el móvil lleno, volver a guardar una visita pendiente no deja nunca las dos versiones sin guardar', async () => {
  const a = await tab();
  await a.sync();
  down = true;
  a.saveVisit('g1', visit('v1', 'primera'), 0); await a.sync();
  let least = Infinity;
  check = () => { least = Math.min(least, kept().length); };
  // No cabe ni encima de la anterior: la anterior se queda hasta que quepa.
  full = true;
  a.saveVisit('g1', visit('v1', 'segunda'), 0); await a.sync();
  expect(kept()).toEqual(['primera']);
  expect(a.get().pending).toMatchObject([{ visit: { note: 'segunda' } }]);
  expect(a.get().toast?.text).toContain('no tiene espacio');
  // Que otra pestaña guarde algo no hace que se dé por sobrante.
  full = false; quota = Infinity;
  const b = await tab();
  full = true; b.set({}); a.set({}); full = false;
  expect(kept()).toEqual(['primera']);
  a.set({ gid: 'g1' });
  expect(kept()).toEqual(['segunda']);
  // Cabe encima de la anterior, pero no además de ella.
  quota = size() + 600;
  a.saveVisit('g1', visit('v1', 'tercera'), 0); await a.sync();
  expect(kept()).toEqual(['tercera']);
  expect(a.get().pending).toMatchObject([{ visit: { note: 'tercera' } }]);
  expect(least).toBe(1);
  check = () => {};
  down = false; quota = Infinity;
  await a.sync();
  expect(saved.get('v1')).toMatchObject({ visit: { note: 'tercera' } });
  expect(stored().pending).toEqual([]);
});

test('lo que se guarda encima de una visita que se está subiendo no se da por subido', async () => {
  const a = await tab();
  await a.sync();
  const release = holding('/visits/');
  a.saveVisit('g1', visit('v1', 'primera'), 0);
  await until(() => calls.some((c) => c.startsWith('PUT')));
  quota = size() + 600;
  a.saveVisit('g1', visit('v1', 'segunda'), 0);
  expect(kept()).toEqual(['segunda']);
  release();
  await a.sync();
  expect(saved.get('v1')).toMatchObject({ version: 2, visit: { note: 'segunda' } });
  expect(a.get().pending).toEqual([]);
});

test('con el móvil lleno, el borrador no se quita hasta que la visita está guardada, y antes se sacrifica lo descargado', async () => {
  const a = await tab(), draft = (id: string, note: string) => ({ by: { id: 'u', name: 'U' }, gid: 'g1', visit: visit(id, note), baseVersion: 0, step: 5 });
  await a.sync();
  a.set({ draft: draft('v1', 'terminada') });
  down = true; full = true;
  a.saveVisit('g1', visit('v1', 'terminada'), 0); await a.sync();
  expect([stored().pending.length, stored().draft.visit.note]).toEqual([0, 'terminada']);
  // Otro borrador no ocupa su sitio mientras tanto.
  full = false; quota = 0;
  a.set({ draft: draft('v2', 'otra') });
  expect(kept()).toEqual(['terminada']);
  quota = Infinity;
  a.set({ gid: 'g1' });
  expect(kept()).toEqual(['terminada', 'otra']);
  // Los datos del grupo se vuelven a descargar; una visita sin subir, no.
  a.set({ data: { g1: { group: { id: 'g1', name: 'g1', isPublic: false, role: 'member' }, people: [], visits: [{ ...visit('x', 'z'.repeat(2000)), score: 7, version: 1, createdBy: 'u', canEdit: true }] } } });
  quota = size() + 50;
  a.saveVisit('g1', visit('v3', 'nueva'), 0);
  expect(kept().sort()).toEqual(['nueva', 'terminada']);
  expect(a.get().data.g1!.visits).toHaveLength(1);
});

test('cambiar de grupo durante una sincronización carga el nuevo', async () => {
  const a = await tab();
  a.set({ gid: 'g1' });
  const release = holding('/groups/g1');
  const done = a.sync();
  await until(() => calls.includes('GET /api/groups/g1'));
  a.selectGroup('g2');
  release();
  await done;
  expect(a.get().data.g2).toBeDefined();
});

test('editar mientras la visita se sube no choca con uno mismo', async () => {
  const a = await tab();
  await a.sync();
  const release = holding('/visits/');
  a.saveVisit('g1', visit('v1', 'primera'), 0);
  await until(() => calls.some((c) => c.startsWith('PUT')));
  a.set({ draft: { gid: 'g1', visit: visit('v1', 'segunda'), baseVersion: 0, step: 0 } });
  release();
  await a.sync();
  expect(a.get().draft!.baseVersion).toBe(1);
  a.saveVisit('g1', a.get().draft!.visit, a.get().draft!.baseVersion);
  await a.sync();
  expect(a.get().pending).toEqual([]);
  expect(saved.get('v1')).toMatchObject({ version: 2, visit: { note: 'segunda' } });
});

test('si algo falla sin aviso de corte se reintenta con esperas crecientes', async () => {
  vi.useFakeTimers();
  const a = await tab();
  await a.sync(); calls = [];
  down = true;
  a.saveVisit('g1', visit('v1'), 0);
  await vi.advanceTimersByTimeAsync(0);
  const tries = () => calls.filter((c) => c === 'GET /api/me').length;
  expect(tries()).toBe(1);
  await vi.advanceTimersByTimeAsync(5000); expect(tries()).toBe(2);
  await vi.advanceTimersByTimeAsync(9000); expect(tries()).toBe(2);
  await vi.advanceTimersByTimeAsync(1000); expect(tries()).toBe(3);
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(tries()).toBeLessThan(20);
  down = false;
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(a.get()).toMatchObject({ online: true, pending: [] });
  // Cuando todo va bien no se sigue preguntando.
  const now = calls.length;
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(calls).toHaveLength(now);
});

test('con la sesión caducada se refresca lo público y se conserva lo pendiente', async () => {
  const a = await tab();
  a.set({ gid: 'g1' });
  down = true;
  a.saveVisit('g1', visit('v1'), 0);
  await a.sync();
  expect(a.get().online).toBe(false);
  down = false; user = null;
  expect(await a.sync()).toBe(true);
  expect(a.get().online).toBe(true);
  expect(a.get().data.g1).toBeDefined();
  expect(a.get().pending).toMatchObject([{ visit: { id: 'v1' } }]);
  expect(a.get().pending[0]!.error).toBeUndefined();
});

test('una petición que no responde se corta', async () => {
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_ok, no) => init.signal?.addEventListener('abort', () => no(new Error('cortada')))));
  const a = await tab();
  // Como en iOS 15.
  vi.stubGlobal('AbortSignal', {}); vi.useFakeTimers();
  const answer = expect(a.api('GET', '/me')).rejects.toMatchObject({ status: 0 });
  await vi.advanceTimersByTimeAsync(20_000);
  await answer;
});

test('lo guardado con el formato anterior se lee, aunque su grupo ya no esté', async () => {
  disk.set(KEY, JSON.stringify({ me: { user, groups: [], devLogin: false }, gid: 'g1', data: {}, pending: [{ gid: 'fuera', visit: visit('v1', 'vieja'), baseVersion: 0 }], draft: { gid: 'fuera', visit: visit('v2'), baseVersion: 0, step: 1 } }));
  const a = await tab();
  await a.sync();
  expect(a.get().pending).toMatchObject([{ status: 404, error: 'Ese grupo no existe o ya no estás en él' }]);
  expect(a.get().draft!.visit.id).toBe('v2');
  // Queda en el formato nuevo, y otra pestaña lee lo mismo.
  expect(Object.keys(JSON.parse(disk.get(KEY)!)).sort()).toEqual(['data', 'gid', 'me']);
  expect(stored()).toMatchObject({ draft: { visit: { id: 'v2' }, by: { id: 'u' } }, pending: [{ visit: { note: 'vieja' }, by: { id: 'u' } }] });
  expect((await tab()).get()).toMatchObject({ draft: { visit: { id: 'v2' } }, pending: [{ visit: { id: 'v1' } }] });
  const view = a.orphanView(a.get(), 'fuera')!;
  expect(view.visits.map((v) => v.id)).toEqual(['v1']);
  expect(view.people.map((p) => p.name)).toEqual(['Comensal 1']);
  expect(a.orphanView(a.get(), 'g9')).toBeNull();
});

test('los datos de un grupo que desaparece se conservan mientras quede algo sin subir', async () => {
  const a = await tab();
  await a.loadGroup('g2');
  down = true;
  a.saveVisit('g2', visit('v1'), 0);
  await a.sync();
  down = false; groups = ['g1'];
  await a.sync();
  expect(a.groupView(a.get(), 'g2')!.visits).toHaveLength(1);
  a.discardPending(a.get().pending[0]!);
  await a.sync();
  expect(a.get().data.g2).toBeUndefined();
});

test('con el móvil lleno, lo que guarde otra pestaña no borra lo que solo está en memoria', async () => {
  const a = await tab(), b = await tab();
  await a.sync(); await b.sync();
  down = true; full = true;
  a.saveVisit('g1', visit('v1', 'sin sitio'), 0);
  full = false;
  b.set({ gid: 'g2' }); b.set({ draft: null });
  a.set({ syncing: false });
  expect(a.get().pending).toMatchObject([{ visit: { note: 'sin sitio' } }]);
});

test('dos pestañas con el móvil lleno y la misma visita: queda la última guardada', async () => {
  const a = await tab();
  await a.sync();
  down = true;
  a.saveVisit('g1', visit('v1', 'primera'), 0);
  const b = await tab();
  // En una no cabe nada, ni encima de la anterior; la otra sí puede escribir encima.
  full = true; a.saveVisit('g1', visit('v1', 'segunda'), 0);
  full = false; quota = size() + 600; b.saveVisit('g1', visit('v1', 'tercera'), 0);
  expect(kept()).toEqual(['tercera']);
  a.set({}); expect(a.get().pending.map((p) => p.visit.note)).toEqual(['tercera']);
  quota = Infinity; a.set({ gid: 'g1' }); b.set({ gid: 'g1' });
  expect(kept()).toEqual(['tercera']);
  expect(a.allSaved()).toBe(true);
  // Y al revés: la que no cabía es la última.
  full = true; a.saveVisit('g1', visit('v1', 'cuarta'), 0); b.set({});
  full = false; a.set({ gid: 'g1' }); b.set({});
  expect([kept(), b.get().pending.map((p) => p.visit.note)]).toEqual([['cuarta'], ['cuarta']]);
  await b.sync(); down = false; await b.sync(); a.set({});
  expect([saved.get('v1')!.visit.note, a.get().pending, stored().pending]).toEqual(['cuarta', [], []]);
});

test('dos pestañas con el móvil lleno: del borrador y de la sesión también vale lo último', async () => {
  const a = await tab(), draft = (note: string) => ({ by: { id: 'u', name: 'U' }, gid: 'g1', visit: visit('v1', note), baseVersion: 0, step: 1 });
  await a.sync(); a.set({ draft: draft('uno') });
  const b = await tab();
  full = true; a.set({ draft: draft('dos'), gid: 'g2' });
  // Que la otra no haya cambiado nada no quita lo que está solo en memoria.
  b.set({}); a.set({}); expect(a.get().draft!.visit.note).toBe('dos');
  full = false; b.set({ draft: draft('tres') });
  a.set({ gid: 'g1' }); expect([a.get().draft!.visit.note, stored().draft.visit.note]).toEqual(['tres', 'tres']);
  full = true; a.set({ gid: 'g2' }); full = false;
  b.clearLocal(); a.set({ toast: null });
  expect([a.get().me, disk.get(KEY) ? stored().me : null]).toEqual([null, null]);
});

test('los datos del grupo de un borrador se conservan aunque el grupo desaparezca', async () => {
  const a = await tab();
  await a.loadGroup('g2');
  a.set({ draft: { gid: 'g2', visit: visit('v1'), baseVersion: 0, step: 1 } });
  groups = ['g1'];
  await a.sync();
  expect(a.get().data.g2?.people).toHaveLength(1);
});

test('«Guardar la mía» deja el borrador de esa visita sobre la versión recién guardada', async () => {
  const a = await tab();
  await a.sync();
  saved.set('v1', { visit: visit('v1', 'ajena'), version: 3 });
  a.saveVisit('g1', visit('v1', 'mía'), 1);
  await a.sync();
  const [p] = a.get().pending;
  expect(p).toMatchObject({ status: 409 });
  a.set({ draft: { gid: 'g1', visit: visit('v1', 'más cambios'), baseVersion: 1, step: 0 } });
  await a.forcePending(p!);
  expect(saved.get('v1')).toMatchObject({ version: 4, visit: { note: 'mía' } });
  expect(a.get()).toMatchObject({ pending: [], draft: { baseVersion: 4 } });
});

test('si el servidor pide esperar, la visita no se da por rechazada', async () => {
  vi.useFakeTimers();
  const a = await tab();
  await a.sync();
  busy = true;
  a.saveVisit('g1', visit('v1'), 0);
  await vi.advanceTimersByTimeAsync(0);
  expect(calls.some((c) => c.startsWith('PUT'))).toBe(true);
  expect(a.get().pending[0]!.error).toBeUndefined();
  busy = false;
  await vi.advanceTimersByTimeAsync(5000);
  expect(a.get().pending).toEqual([]);
});

test('una edición sin cambios no cuenta como borrador; una de una versión anterior de la app, sí', async () => {
  const a = await tab();
  const v: Visit = { ...visit('v1', 'nota'), score: 7, version: 3, createdBy: 'u', canEdit: true };
  const draft = a.editDraft('g1', v);
  expect(draft.visit).toEqual(visit('v1', 'nota'));
  a.set({ draft });
  expect(a.openDraft(a.get())).toBeNull();
  a.set({ draft: { ...draft, visit: { ...draft.visit, note: 'otra' } } });
  expect(a.openDraft(a.get())).not.toBeNull();
  // Escribir y deshacer es no haber cambiado nada, y pasar por la mesa no cuenta aunque deje platos de más.
  const extra = { id: 'm2', name: 'x', dinerId: 'b', scores: {}, skipped: [] };
  a.set({ draft: { ...draft, visit: { ...draft.visit, mains: [...draft.visit.mains, extra] } } });
  expect(a.openDraft(a.get())).toBeNull();
  // Mover el servicio o el precio y devolverlo a cero, tampoco. Al revés, quitarlo sí.
  const tuned = (adjustments: VisitInput['adjustments']) => ({ ...draft, visit: { ...draft.visit, adjustments } });
  for (const [adjustments, kept] of [[{ a: { service: 0, price: 0 } }, false], [{ a: { service: 0.5, price: 0 } }, true], [{ a: { service: 0, price: -1 } }, true]] as const) { a.set({ draft: tuned(adjustments) }); expect([adjustments, !!a.openDraft(a.get())]).toEqual([adjustments, kept]); }
  // Cambiar solo el tipo de un plato es un cambio, y volver a «automático», no.
  const typed = (o: object) => ({ ...draft, visit: { ...draft.visit, mains: draft.visit.mains.map((m) => ({ ...m, ...o })) } });
  for (const [o, kept] of [[{ family: 'Pizzas' }, true], [{ family: 'Ninguno' }, true], [{}, false]] as const) { a.set({ draft: typed(o) }); expect([o, !!a.openDraft(a.get())]).toEqual([o, kept]); }
  a.set({ draft: { ...draft, original: tuned({ a: { service: 0.5, price: 0 } }).visit } });
  expect(a.openDraft(a.get())).not.toBeNull();
  const { original: _, ...old } = draft;
  a.set({ draft: old });
  expect(a.openDraft(a.get())).not.toBeNull();
  expect(a.isEdit(a.get(), old)).toBe(true);
  expect(a.isEdit(a.get(), { ...old, baseVersion: 0 })).toBe(false);
});

test('una visita nueva sin nada escrito no cuenta como borrador; con cualquier cambio, sí', async () => {
  const a = await tab();
  // Tal como la guardaba la versión anterior de la app.
  const plate = (name: string) => ({ id: name, name, scores: {}, skipped: [] });
  const blank: VisitInput = { id: 'n', restaurant: '', category: '', city: '', country: '', visitedAt: 1_700_000_012_345, diners: [], mainShared: false, starters: [plate('Entrante 1')], mains: [], desserts: [plate('Postre 1')], adjustments: {}, pricePerPerson: null, note: '' };
  const open = (change: Partial<VisitInput>, rest: object = {}) => { a.set({ draft: { gid: 'g1', baseVersion: 0, step: 0, visit: { ...blank, ...change }, ...rest } }); return !!a.openDraft(a.get()); };
  expect(open({})).toBe(false);
  // Elegir una fecha la deja a las dos de la tarde en punto.
  const changes: Partial<VisitInput>[] = [
    { visitedAt: new Date('2026-05-04T14:00').getTime() }, { restaurant: 'C' }, { category: 'Bar' }, { city: 'L' }, { country: 'E' }, { diners: ['a'] }, { mainShared: true }, { mains: [plate('x')] }, { note: 'x' }, { pricePerPerson: 0 },
    { adjustments: { a: { service: 0, price: 0.5 } } }, { starters: [] }, { desserts: [] }, { starters: [plate('Croquetas')] }, { desserts: [{ ...plate('Postre 1'), scores: { a: 5 } }] }, { starters: [{ ...plate('Entrante 1'), skipped: ['a'] }] }, { starters: [{ ...plate('Entrante 1'), family: 'Pizzas' }] },
  ];
  for (const c of changes) expect([c, open(c)]).toEqual([c, true]);
  expect(open({}, { kept: { spare: { starters: [plate('Croquetas')] } } })).toBe(true);
  expect(open({}, { baseVersion: 2 })).toBe(true);
});

test('una visita editada tras perderse la respuesta de su subida no choca consigo misma', async () => {
  const a = await tab();
  await a.sync();
  lost = 1;
  a.saveVisit('g1', visit('v1', 'primera'), 0);
  await a.sync();
  expect(saved.get('v1')).toMatchObject({ version: 1, visit: { note: 'primera' } });
  // Dos ediciones sin red: la que tiene el servidor no es la última que se intentó.
  down = true;
  a.saveVisit('g1', visit('v1', 'segunda'), 0); await a.sync();
  a.saveVisit('g1', visit('v1', 'tercera'), 0); await a.sync();
  down = false;
  await a.sync();
  expect(a.get().pending).toEqual([]);
  expect(saved.get('v1')).toMatchObject({ version: 2, visit: { note: 'tercera' } });
});

// «segunda» es también una versión intermedia propia: que coincida no quiere decir que nadie la haya cambiado.
test.each(['ajena', 'segunda'])('si además la ha cambiado otra persona a «%s», el conflicto se avisa y no se pisa nada', async (note) => {
  const a = await tab();
  await a.sync();
  lost = 1;
  a.saveVisit('g1', visit('v1', 'primera'), 0);
  await a.sync();
  saved.set('v1', { visit: visit('v1', note), version: 2 });
  down = true;
  a.saveVisit('g1', visit('v1', 'segunda'), 0); await a.sync();
  a.saveVisit('g1', visit('v1', 'tercera'), 0); await a.sync();
  down = false;
  await a.sync();
  expect(a.get().pending).toMatchObject([{ status: 409, visit: { note: 'tercera' } }]);
  expect(saved.get('v1')).toMatchObject({ version: 2, visit: { note } });
});

test('en una edición, que otra persona haya guardado lo mismo que una versión intermedia sigue siendo un conflicto', async () => {
  const a = await tab();
  await a.sync();
  down = true;
  a.saveVisit('g1', visit('v1', 'igual'), 1); await a.sync();
  a.saveVisit('g1', visit('v1', 'mía'), 1); await a.sync();
  saved.set('v1', { visit: visit('v1', 'igual'), version: 2 });
  down = false;
  await a.sync();
  expect(a.get().pending).toMatchObject([{ status: 409, visit: { note: 'mía' } }]);
});

test('una edición vuelta a editar tras perderse la respuesta de su subida no choca consigo misma', async () => {
  const a = await tab();
  await a.sync();
  saved.set('v1', { visit: visit('v1', 'original'), version: 4 });
  lost = 1;
  a.saveVisit('g1', visit('v1', 'primera'), 4); await a.sync();
  expect(saved.get('v1')).toMatchObject({ version: 5, visit: { note: 'primera' } });
  down = true;
  a.saveVisit('g1', visit('v1', 'segunda'), 4); await a.sync();
  a.saveVisit('g1', visit('v1', 'tercera'), 4); await a.sync();
  down = false;
  await a.sync();
  expect(a.get().pending).toEqual([]);
  expect(saved.get('v1')).toMatchObject({ version: 6, visit: { note: 'tercera' } });
  // Lo que solo sirve para aclarar el choque no se queda en los datos de la visita.
  expect(a.get().data.g1!.visits.every((v) => !('mine' in v))).toBe(true);
});

test('lo rechazado se puede reintentar cuando se arregla la causa', async () => {
  const a = await tab();
  await a.sync();
  groups = ['g1'];
  a.saveVisit('g2', visit('v1'), 2);
  await a.sync();
  expect(a.get().pending).toMatchObject([{ status: 404 }]);
  groups = ['g1', 'g2'];
  await a.sync();
  expect(a.get().pending).toHaveLength(1);
  await a.retryPending(a.get().pending[0]!);
  expect(a.get().pending).toEqual([]);
  expect(saved.has('v1')).toBe(true);
});

test.each(['/api/me', '/groups/g2'])('cerrar sesión con %s a medias no vuelve a guardar datos personales', async (path) => {
  const a = await tab(), b = await tab();
  for (const t of [a, b]) {
    t.set({ gid: 'g2' });
    await a.sync(); await b.sync();
    const release = holding(path), before = calls.length;
    const done = t.sync();
    await until(() => calls.slice(before).some((c) => c.includes(path)));
    hold = null;
    user = null; groups = ['g1'];
    // Quien cierra es siempre la primera pestaña: la petición atrasada puede ser suya o de la otra.
    a.clearLocal();
    const after = a.sync();
    if (t === b) await after;
    release();
    await done; await after;
    expect(disk.get(KEY)).not.toContain('u@example.com');
    expect(a.get().online && t.get().online).toBe(true);
    expect(Object.keys(stored().data)).not.toContain('g2');
    user = { id: 'u', name: 'U', email: 'u@example.com' }; groups = ['g1', 'g2'];
  }
});

test('si ya existe ese comensal, se recarga la lista antes de decirlo', async () => {
  const a = await tab();
  await a.sync();
  clash = true;
  await expect(a.addPerson('g2', { id: 'n', name: 'a' })).rejects.toMatchObject({ status: 409 });
  expect(a.get().data.g2!.people).toHaveLength(1);
});

/** Una pestaña que lee con retraso: lo que escribe la otra después de `freeze` no lo ve hasta `thaw`. Sus propios cambios sí. */
const lagging = () => {
  const real = localStorage, shot = new Map(disk);
  const stale = { get length() { return shot.size; }, key: (i: number) => [...shot.keys()][i] ?? null, getItem: (k: string) => shot.get(k) ?? null, setItem: (k: string, v: string) => { real.setItem(k, v); shot.set(k, v); }, removeItem: (k: string) => { real.removeItem(k); shot.delete(k); } };
  return (f: () => void) => { vi.stubGlobal('localStorage', stale); try { f(); } finally { vi.stubGlobal('localStorage', real); } };
};

test('una pestaña que lee con retraso no borra lo que otra acaba de guardar', async () => {
  const a = await tab(), b = await tab();
  await a.sync(); await b.sync();
  down = true;
  a.saveVisit('g1', visit('v0', 'cero'), 0);
  b.set({});
  let late = lagging();
  a.saveVisit('g1', visit('v1', 'recién guardada'), 0);
  a.saveVisit('g1', visit('v0', 'cero, corregida'), 0);
  a.set({ draft: { gid: 'g1', visit: visit('v3', 'a medias'), baseVersion: 0, step: 1 } });
  // La otra guarda la suya, sus datos y descarta lo que conocía, sin saber nada de lo anterior.
  late(() => { b.set({ gid: 'g2' }); b.discardPending(b.get().pending[0]!); b.saveVisit('g2', visit('v2', 'otra'), 0); });
  const notes = () => stored().pending.map((p: { visit: VisitInput }) => p.visit.note).sort();
  expect(notes()).toEqual(['cero, corregida', 'otra', 'recién guardada']);
  expect(stored().draft.visit.note).toBe('a medias');
  // Y si lo que marca o sube es una versión que la otra ya ha sustituido, vale la última.
  late = lagging();
  a.saveVisit('g1', visit('v1', 'la buena'), 0);
  late(() => b.set((s) => ({ pending: s.pending.map((p) => ({ ...p, error: 'vieja' })) })));
  expect((await tab()).get().pending.map((p) => [p.visit.id, p.visit.note]).sort()).toEqual([['v0', 'cero, corregida'], ['v1', 'la buena'], ['v2', 'otra']]);
  down = false;
  a.set((s) => ({ pending: s.pending.map(({ error: _, ...p }) => p) }));
  await a.sync();
  expect([...saved.values()].map((x) => x.visit.note).sort()).toEqual(['cero, corregida', 'la buena', 'otra']);
  expect(stored().pending).toEqual([]);
});

test('lo que guardó una cuenta no lo sube otra sin preguntar, y vuelve a subirse con la suya', async () => {
  const a = await tab(), other = { id: 'otra', name: 'Bruno', email: 'b@example.com' }, me = user;
  await a.sync();
  down = true;
  a.saveVisit('g1', visit('v1', 'de U'), 0); await a.sync();
  down = false; user = other;
  await a.sync();
  expect(puts).toEqual([]);
  expect(a.get().pending).toMatchObject([{ by: { id: 'u', name: 'U' }, visit: { note: 'de U' } }]);
  expect(a.groupView(a.get(), 'g1')!.visits).toMatchObject([{ id: 'v1', canEdit: false }]);
  // La otra cuenta guarda, sube y cierra sesión sin llevarse lo ajeno.
  a.saveVisit('g1', visit('v2', 'de Bruno'), 0); await a.sync();
  expect(puts).toEqual(['de Bruno']);
  a.clearLocal();
  expect(stored().pending).toHaveLength(1);
  user = me;
  await a.sync();
  expect(puts).toEqual(['de Bruno', 'de U']);
  expect(stored().pending).toEqual([]);
  a.clearLocal();
  expect([...disk.keys()]).toEqual([]);
});

test('lo antiguo sin dueño no se pierde ni se sube hasta que alguien dice que es suyo', async () => {
  // Así lo dejaba la versión anterior con la sesión caducada.
  disk.set(KEY, JSON.stringify({ me: { user: null, groups: [], devLogin: false }, gid: 'g1', data: {}, pending: [{ gid: 'g1', visit: visit('v1', 'antigua'), baseVersion: 0 }], draft: null }));
  const a = await tab();
  await a.sync();
  expect(puts).toEqual([]);
  expect(a.foreign(a.get(), a.get().pending[0]!)).toBe(true);
  await a.claimPending(a.get().pending[0]!);
  expect(puts).toEqual(['antigua']);
  expect(a.get().pending).toEqual([]);
});

test('subir lo de otra cuenta no cambia el dueño hasta que el servidor la acepta, y no se ofrece a quien no puede', async () => {
  const a = await tab(), other = { id: 'otra', name: 'Bruno', email: 'b@example.com' };
  await a.sync();
  down = true;
  a.saveVisit('g1', visit('v1', 'de U'), 0); a.saveVisit('g2', visit('v2', 'privada'), 0); await a.sync();
  down = false; user = other; groups = ['g1'];
  await a.sync();
  const mine = (id: string) => a.get().pending.find((p) => p.visit.id === id)!;
  expect(['v1', 'v2'].map((id) => a.canUpload(a.get(), mine(id)))).toEqual([true, false]);
  // Rechazada, o sin red: sigue siendo de quien era, y cerrar sesión no se la lleva.
  await expect(a.claimPending(mine('v2'))).rejects.toThrow('Ese grupo no existe');
  down = true; await expect(a.claimPending(mine('v1'))).rejects.toThrow('Sin conexión'); down = false;
  expect(a.get().pending.map((p) => [p.visit.id, p.by?.id, p.error])).toEqual([['v1', 'u', undefined], ['v2', 'u', undefined]]);
  await a.claimPending(mine('v1'));
  expect([puts, a.get().pending.map((p) => p.visit.id)]).toEqual([['de U'], ['v2']]);
  a.clearLocal();
  expect(stored().pending.map((p: { visit: VisitInput }) => p.visit.id)).toEqual(['v2']);
});

test('al subir lo de otra cuenta, un conflicto avisa y se puede guardar encima', async () => {
  const a = await tab();
  await a.sync();
  down = true; a.saveVisit('g1', visit('v1', 'de U'), 1); await a.sync();
  down = false; user = { id: 'otra', name: 'Bruno', email: 'b@example.com' }; saved.set('v1', { visit: visit('v1', 'ajena'), version: 3 });
  await a.sync();
  const [p] = a.get().pending;
  await expect(a.claimPending(p!)).rejects.toMatchObject({ status: 409 });
  expect(a.get().pending).toEqual([p]);
  await a.claimPending(p!, true);
  expect([a.get().pending, saved.get('v1')]).toMatchObject([[], { visit: { note: 'de U' }, version: 4 }]);
});

test('el borrador de otra cuenta solo cambia de dueño si el servidor dice que se podrá guardar', async () => {
  const a = await tab();
  await a.sync();
  a.set({ draft: { by: { id: 'u', name: 'U' }, gid: 'g2', visit: visit('v1', 'a medias'), baseVersion: 0, step: 1 } });
  user = { id: 'otra', name: 'Bruno', email: 'b@example.com' };
  await a.sync();
  // Le han echado del grupo y este móvil aún no lo sabe.
  groups = ['g1'];
  await expect(a.claimDraft()).rejects.toThrow('Con tu cuenta no se puede guardar');
  down = true; await expect(a.claimDraft()).rejects.toThrow('Sin conexión'); down = false;
  expect(a.get().draft!.by!.id).toBe('u');
  groups = ['g1', 'g2'];
  await a.claimDraft();
  expect(a.get().draft).toMatchObject({ by: { id: 'otra' }, visit: { note: 'a medias' } });
});

test('al volver a entrar, cada cuenta ve el grupo que tenía elegido', async () => {
  const me = user, other = { id: 'otra', name: 'Bruno', email: 'b@example.com' };
  let a = await tab();
  await a.sync();
  a.selectGroup('g2'); await a.sync();
  // Caduca la sesión: solo queda lo público.
  user = null; groups = ['g1']; await a.sync();
  expect(a.get().gid).toBe('g1');
  // En el mismo móvil entra otra persona, que no lo hereda.
  user = other; groups = ['g1', 'g2']; a = await tab(); await a.sync();
  expect(a.get().gid).toBe('g1');
  a.clearLocal();
  user = me; a = await tab(); await a.sync();
  expect(a.get().gid).toBe('g2');
  // Cerrándola, igual; y si ya no está en ese grupo, el primero.
  a.clearLocal(); await a.sync();
  expect(a.get().gid).toBe('g2');
  a.clearLocal(); groups = ['g1']; await a.sync();
  expect(a.get().gid).toBe('g1');
  // Al borrar la cuenta no queda nada.
  groups = ['g1', 'g2']; a.selectGroup('g2'); await a.sync(); a.clearLocal(true);
  expect([...disk.keys()]).toEqual([]);
});

test('un precio con más de dos decimales se redondea al abrir la visita, también en un borrador ya guardado', async () => {
  const v = { ...visit('v1'), pricePerPerson: 23.456 };
  let a = await tab();
  const draft = a.editDraft('g1', { ...v, score: 7, version: 1, createdBy: 'u', canEdit: true });
  expect([draft.visit.pricePerPerson, draft.original!.pricePerPerson, a.unchanged(draft)]).toEqual([23.46, 23.46, true]);
  disk.set(`${KEY}:borrador`, JSON.stringify({ ...draft, visit: v, original: v }));
  a = await tab();
  expect([a.get().draft!.visit.pricePerPerson, a.unchanged(a.get().draft!)]).toEqual([23.46, true]);
});

test('el borrador de otra cuenta, al guardarlo, sigue siendo de quien lo empezó', async () => {
  const a = await tab();
  await a.sync();
  a.set({ draft: { ...a.editDraft('g1', { ...visit('v1', 'de U'), score: 7, version: 1, createdBy: 'u', canEdit: true }) } });
  user = { id: 'otra', name: 'Bruno', email: 'b@example.com' };
  await a.sync();
  a.saveVisit('g1', visit('v1', 'terminada'), 1);
  await a.sync();
  expect(puts).toEqual([]);
  expect(a.get().pending).toMatchObject([{ by: { id: 'u' } }]);
});

test('con la sesión caducada, editar lo que está sin subir sigue siendo de quien lo guardó', async () => {
  const a = await tab(); await a.sync(); down = true; a.saveVisit('g1', visit('v1', 'sin subir'), 0); await a.sync(); down = false;
  const me = user; user = null; await a.sync();
  const edit = () => a.editDraft('g1', a.groupView(a.get(), 'g1')!.visits.find((v) => v.id === 'v1')!);
  a.set({ draft: edit() });
  expect(stored().draft.by).toEqual({ id: 'u', name: 'U' });
  // Al volver a entrar es suyo; si entra otra cuenta, no.
  user = { id: 'otra', name: 'Bruno', email: 'b@example.com' }; await a.sync();
  expect(a.foreign(a.get(), a.get().draft!)).toBe(true);
  user = me; busy = true; await a.sync();
  expect(a.foreign(a.get(), a.get().draft!)).toBe(false);
  // Con sesión, lo que se edita es de esa sesión, aunque otra cuenta tenga cambios sin subir en la misma visita.
  a.set((s) => ({ pending: s.pending.map((p) => ({ ...p, by: { id: 'z', name: 'Zoe' } })) }));
  expect(edit().by).toEqual({ id: 'u', name: 'U' });
});

test('si mi subida ya entró y otra persona la ha cambiado, se da por subida; lo que falte choca', async () => {
  const a = await tab();
  await a.sync();
  const real = fetch, landed = (deleted = false) => vi.stubGlobal('fetch', async (path: string, init: RequestInit) => (init.method === 'PUT' && JSON.parse(init.body as string).baseVersion === 0
    ? reply(200, { ...visit('v1', 'ajena'), score: 7, version: 2, createdBy: 'u', canEdit: true, landed: true, ...(deleted && { deleted }) }) : real(path, init)));
  landed();
  saved.set('v1', { visit: visit('v1', 'ajena'), version: 2 });
  a.set({ draft: { by: { id: 'u', name: 'U' }, gid: 'g1', visit: visit('v1', 'sigo editando'), baseVersion: 0, step: 0 } });
  a.set((s) => ({ pending: [...s.pending, { key: `${KEY}:visita:x`, at: 1, by: { id: 'u', name: 'U' }, gid: 'g1', visit: visit('v1', 'mía'), baseVersion: 0 }] }));
  await a.sync();
  expect(a.get().pending).toEqual([]);
  expect(a.get().data.g1!.visits).toMatchObject([{ note: 'ajena', version: 2 }]);
  // El borrador parte de lo mío, no de lo ajeno: al retomarlo se avisa y al guardarlo choca.
  expect(a.get().draft!.baseVersion).toBe(1);
  a.saveVisit('g1', visit('v1', 'sigo editando'), 1); await a.sync();
  expect(a.get().pending).toMatchObject([{ status: 409 }]);
});

test('lo que se pidió antes de un cambio no lo deshace al llegar después', async () => {
  const a = await tab();
  saved.set('v1', { visit: visit('v1'), version: 1 }); saved.set('v2', { visit: visit('v2'), version: 1 });
  await a.sync();
  const ids = () => a.get().data.g1!.visits.map((v) => v.id);
  // La lista sale del servidor con las dos y tarda en llegar; mientras, se borra una.
  const real = fetch; let free!: () => void; const gate = new Promise<void>((ok) => { free = ok; });
  let first = true;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { const r = await real(path, init); if (first && init.method === 'GET' && path.endsWith('/g1')) { first = false; await gate; } return r; });
  const loading = a.loadGroup('g1');
  await until(() => !first);
  await a.api('DELETE', '/groups/g1/visits/v1'); a.wrote('g1', a.without('v1'));
  expect(ids()).toEqual(['v2']);
  free(); await loading;
  expect(ids()).toEqual(['v2']);
});

test('si tras un cambio aceptado falla la descarga, el cambio se ve, no se da por fallido y se vuelve a pedir solo', async () => {
  vi.useFakeTimers();
  const a = await tab(); await a.sync();
  const real = fetch; let broken = true;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { if (broken && init.method === 'GET') throw new TypeError('sin red'); return real(path, init); });
  await a.addPerson('g1', { id: 'n', name: ' Nora ' });
  expect(a.get().data.g1!.people.map((p) => p.name)).toEqual(['a', 'Nora']);
  await vi.advanceTimersByTimeAsync(100);
  expect(a.get().online).toBe(false);
  broken = false; const before = calls.length;
  await vi.advanceTimersByTimeAsync(6000);
  expect(calls.slice(before)).toContain('GET /api/groups/g1');
  expect(a.get().online).toBe(true);
});

test('lo pendiente se puede descartar, pero no mientras se está subiendo', async () => {
  const a = await tab(); await a.sync();
  down = true; a.saveVisit('g1', visit('v1', 'una'), 0); await a.sync();
  const [p] = a.get().pending; expect(a.get().uploading).toBe(null);
  a.discardPending(p!); expect([a.get().pending, stored().pending]).toEqual([[], []]);
  down = false; await a.sync(); expect(puts).toEqual([]);
  // A medias de una subida no hace nada: la visita entra y sale de la cola ella sola.
  const release = holding('/visits/'); a.saveVisit('g1', visit('v2', 'dos'), 0); const [q] = a.get().pending;
  await until(() => a.get().uploading === q!.key);
  a.discardPending(q!); expect(a.get().pending).toHaveLength(1);
  release(); await until(() => !a.get().pending.length);
  expect([a.get().uploading, puts, a.get().data.g1!.visits.map((v) => v.id)]).toEqual([null, ['dos'], ['v2']]);
  // Una edición que llegó al servidor sin que se supiera: descartarla quita lo del móvil, no lo del servidor.
  lost = 1; a.saveVisit('g1', visit('v2', 'tres'), 1); await until(() => puts.length === 2 && !a.get().uploading && !a.get().syncing);
  a.discardPending(a.get().pending[0]!); await a.sync();
  expect([a.get().pending, saved.get('v2')!.visit.note, a.get().data.g1!.visits[0]!.note]).toEqual([[], 'tres', 'tres']);
});

test('un error del navegador no se enseña en inglés', async () => {
  const a = await tab();
  const said = async (f: () => unknown) => { await a.attempt(async () => f()); return a.get().toast?.text; };
  expect(await said(() => (null as unknown as { x: number }).x)).toBe('Error inesperado');
  expect(await said(() => { throw new Error('La visita está en la papelera'); })).toBe('La visita está en la papelera');
  expect(await said(() => { throw new a.ApiError(409, 'Ya existe'); })).toBe('Ya existe');
});

test('un precio a medio escribir no se pierde ni cuenta como un borrador vacío', async () => {
  const a = await tab(), v = a.editDraft('g1', { ...visit('v1'), score: 7, version: 1, createdBy: 'u', canEdit: true });
  expect(a.unchanged(v)).toBe(true);
  a.set({ draft: { ...v, price: '12,555' } });
  expect(a.openDraft(a.get())?.price).toBe('12,555');
  expect((await tab()).get().draft?.price).toBe('12,555');
});

test('el grupo de lo que se está viendo, si no es el elegido, se descarga al abrirlo, al volver y al volver la red', async () => {
  const a = await tab(); a.startSync(); await a.sync();
  await a.loadGroup('g2');
  const fresh = async (f: () => unknown, note: string) => { saved.set('v1', { visit: visit('v1', note), version: 1 }); const from = calls.length; f(); await until(() => !a.get().syncing && calls.length > from); return [a.get().gid, a.get().data.g2?.visits[0]?.note, calls.slice(from).filter((c) => c.endsWith('/g2')).length]; };
  expect(await fresh(() => a.viewGroup('g2'), 'al abrir')).toEqual(['g1', 'al abrir', 1]);
  expect(await fresh(() => on.visibilitychange![0]!({}), 'al volver a la app')).toEqual(['g1', 'al volver a la app', 1]);
  expect(await fresh(() => on.online![0]!({}), 'al volver la red')).toEqual(['g1', 'al volver la red', 1]);
  // Que a ese ya no se llegue no estropea lo demás.
  groups = ['g1'];
  expect(await fresh(() => on.online![0]!({}), 'x')).toEqual(['g1', undefined, 1]);
  expect([a.get().online, await a.sync()]).toEqual([true, true]);
  groups = ['g1', 'g2']; a.viewGroup();
  expect((await fresh(() => on.online![0]!({}), 'x'))[2]).toBe(0);
  // Lo que se abre con una descarga ya empezada entra en ella.
  const release = holding('/groups/g1'), from = calls.length; void a.sync(); await until(() => calls.length > from + 1); a.viewGroup('g2'); release();
  await until(() => a.get().data.g2?.visits[0]?.note === 'x');
});

test('si una acción falla se vuelve a mirar cómo está todo, aunque ya se estuviera descargando', async () => {
  const a = await tab(); await a.sync();
  saved.set('v1', { visit: visit('v1'), version: 1 }); await a.sync();
  const real = fetch;
  // Llega al servidor, pero no la respuesta.
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { const r = await real(path, init); if (init.method === 'DELETE') throw new TypeError('respuesta perdida'); return r; });
  expect(await a.attempt(() => a.api('DELETE', '/groups/g1/visits/v1'))).toBe(false);
  expect(a.get().toast?.text).toContain('Sin conexión');
  await until(() => !a.get().data.g1!.visits.length);
  // Lo mismo si lo rechaza porque aquí se veía algo viejo.
  vi.stubGlobal('fetch', real); saved.set('v2', { visit: visit('v2'), version: 1 }); clash = true;
  await a.attempt(() => a.api('POST', '/groups/g1/x', {})); await until(() => a.get().data.g1!.visits.length === 1);
  // La lista ya había salido del servidor cuando se pierde la respuesta: no vale.
  let free!: () => void, first = true; const gate = new Promise<void>((ok) => { free = ok; });
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { const r = await real(path, init); if (init.method === 'DELETE') throw new TypeError('respuesta perdida'); if (first && path.endsWith('/g1')) { first = false; await gate; } return r; });
  const loading = a.loadGroup('g1'); await until(() => !first);
  await expect(a.api('DELETE', '/groups/g1/visits/v2')).rejects.toThrow('Sin conexión');
  free(); expect((await loading).visits).toEqual([]);
});

test('el aviso de que no hay red se quita cuando la app ya enseña que está hecho, y no antes', async () => {
  const a = await tab(), gone = a.shows('g1', (d) => !d.visits.length); saved.set('v1', { visit: visit('v1'), version: 1 }); await a.sync();
  const real = fetch, remove = () => a.attempt(() => a.api('DELETE', '/groups/g1/visits/v1'), gone);
  // No llegó al servidor: sigue sin estar hecho, aunque ya se haya vuelto a mirar.
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { if (init.method === 'DELETE') throw new TypeError('sin red'); return real(path, init); });
  let from = calls.length; await remove(); await until(() => calls.length > from + 1 && !a.get().syncing);
  expect(a.get().toast?.text).toBe(a.OFFLINE);
  // Llegó, pero no la respuesta. Lo mismo si el servidor falla después de hacerlo.
  for (const answer of [() => { throw new TypeError('respuesta perdida'); }, () => new Response('', { status: 502 })]) {
    saved.set('v1', { visit: visit('v1'), version: 1 }); await a.sync();
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { const r = await real(path, init); return init.method === 'DELETE' ? answer() : r; });
    expect(await remove()).toBe(false);
    expect(a.get().toast).not.toBeNull();
    await until(() => gone(a.get()));
    expect(a.get().toast).toBeNull();
  }
  // Un rechazo sí hay que leerlo.
  await a.attempt(async () => { throw new a.ApiError(409, 'No se puede'); }, () => true);
  expect(a.get().toast?.text).toBe('No se puede');
});

test('si hay red y el servidor falla no se dice que no hay conexión', async () => {
  const a = await tab(), real = fetch; await a.sync();
  expect(a.get()).toMatchObject({ online: true, down: false });
  vi.stubGlobal('fetch', async () => new Response('', { status: 503 })); await a.sync();
  expect([a.get().online, a.get().down, a.trouble()]).toEqual([false, true, 'El servidor no responde. Inténtalo más tarde.']);
  vi.stubGlobal('fetch', async () => { throw new TypeError('sin red'); }); await a.sync();
  expect([a.get().online, a.get().down, a.trouble()]).toEqual([false, false, a.OFFLINE]);
  vi.stubGlobal('fetch', real); await a.sync();
  expect(a.get()).toMatchObject({ online: true, down: false });
});

/** Al cerrar sesión o borrar la cuenta: `gone`, si la petición llega; `answer`, qué pasa con la respuesta. */
type Answer = 'llega' | 'se pierde' | 'tarda';
const closingServer = (gone: boolean, answer: Answer) => {
  const real = fetch; let free = () => {};
  const slow = answer === 'tarda' ? new Promise<void>((ok) => { free = ok; }) : null;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!['/api/me', '/api/logout'].includes(path) || init.method === 'GET') return real(path, init);
    if (!user && init.method === 'DELETE') return reply(401, { error: 'Inicia sesión para continuar' });
    if (gone) user = null;
    if (slow) await slow;
    if (answer === 'se pierde' || !gone) throw new TypeError('respuesta perdida');
    return new Response(null, { status: 204 });
  });
  return { free, restore: () => vi.stubGlobal('fetch', real) };
};
const ZOE = { id: 'z', name: 'Zoe' }, ME = { id: 'u', name: 'U' };
const half = (id: string, note: string) => ({ by: ME, gid: 'g2', visit: visit(id, note), baseVersion: 0, step: 2 }) as never;

test('lo guardado o empezado después de pedir el cierre no se borra: solo lo que se avisó, y solo si llega la respuesta', async () => {
  for (const forget of [false, true]) for (const gone of [true, false]) for (const answer of ['llega', 'se pierde', 'tarda'] as const) for (const meanwhile of ['nada', 'esta', 'otra', 'recarga'] as const) {
    if (!gone && answer === 'llega') continue;
    const said = [forget ? 'borrar' : 'cerrar', gone, answer, meanwhile].join(' ');
    disk.clear(); user = { ...ME, email: 'u@example.com' }; saved.clear(); busy = true;
    const a = await tab(), b = await tab(); await a.sync(); await b.sync(); await a.loadGroup('g2');
    a.saveVisit('g1', visit('v1', 'antes'), 0); a.set({ draft: half('d1', 'borrador de antes') });
    a.set((s) => ({ pending: [...s.pending, { ...s.pending[0]!, key: `${KEY}:visita:z`, by: ZOE, visit: visit('v9', 'de Zoe') }] }));
    await a.sync();
    const server = closingServer(gone, answer), told = a.get();
    const done = a.closeAccount(forget, told).then(() => true, () => false);
    // La persona sigue: termina el borrador que tenía, con otro nombre, guarda otra visita y empieza una más.
    const on = meanwhile === 'otra' ? b : a;
    if (meanwhile !== 'nada') { on.saveVisit('g1', visit('v2', 'después'), 0); on.set({ draft: half('d1', 'borrador de después') }); }
    if (answer === 'tarda') { if (meanwhile === 'esta') await a.sync(); server.free(); }
    const c = meanwhile === 'recarga' ? await tab() : a;
    const closed = await done; await c.sync(); await b.sync();
    const wiped = closed && gone && !(answer === 'tarda' && meanwhile === 'esta');
    const after = meanwhile === 'nada' ? [] : ['después'], left = [...(wiped ? [] : ['antes']), 'de Zoe', ...after].sort();
    const draft = meanwhile !== 'nada' ? 'borrador de después' : wiped ? null : 'borrador de antes';
    expect([said, stored().pending.map((p: { visit: VisitInput }) => p.visit.note).sort(), stored().draft?.visit.note ?? null, c.get().me?.user?.id ?? null]).toEqual([said, left, draft, gone ? null : 'u']);
    expect(stored().pending.every((p: { by: object; visit: VisitInput }) => JSON.stringify(p.by) === JSON.stringify(p.visit.note === 'de Zoe' ? ZOE : ME))).toBe(true);
    // Con los nombres de su grupo, como con una sesión caducada.
    if (draft && c === a) expect([said, a.get().data.g2?.people[0]?.name]).toEqual([said, 'a']);
    // Al volver a entrar, lo que quedó suyo se sube y lo de Zoe, no.
    server.restore(); busy = false; user = { ...ME, email: 'u@example.com' };
    const d = await tab(); await d.sync();
    expect([said, d.get().pending.map((p) => p.visit.note), [...saved.keys()].sort()]).toEqual([said, ['de Zoe'], left.filter((n) => n !== 'de Zoe').map((n) => (n === 'antes' ? 'v1' : 'v2')).sort()]);
  }
});

test('tras un cierre que no llegó, una sesión que caduca mucho después tampoco se lleva nada', async () => {
  for (const forget of [false, true]) {
    disk.clear(); user = { ...ME, email: 'u@example.com' }; busy = false; saved.clear();
    const a = await tab(); await a.sync();
    const server = closingServer(false, 'se pierde');
    await expect(a.closeAccount(forget)).rejects.toThrow('Sin conexión'); await a.sync(); server.restore();
    expect(a.get().me?.user?.id).toBe('u');
    down = true; a.saveVisit('g1', visit('v1', 'mucho después'), 0); await a.sync();
    down = false; user = null; await a.sync();
    expect([a.get().me?.user, a.get().pending.map((p) => p.visit.note)]).toEqual([null, ['mucho después']]);
  }
  // Una sesión caducada no es una cuenta borrada.
  user = { ...ME, email: 'u@example.com' }; const a = await tab(); await a.sync(); down = true; a.saveVisit('g1', visit('v2', 'mía'), 0); await a.sync(); down = false; user = null;
  closingServer(true, 'llega');
  await expect(a.closeAccount(true)).rejects.toThrow('Ya no hay sesión'); await a.sync();
  expect(a.get().pending.map((p) => p.visit.note)).toContain('mía');
});

test('una edición a medias empezada tras pedir el cierre conserva la visita sin subir de la que parte', async () => {
  const a = await tab(); await a.sync(); down = true; a.saveVisit('g1', visit('v1', 'sin subir'), 0); await a.sync(); down = false;
  const server = closingServer(true, 'tarda'), told = a.get(), done = a.closeAccount(false, told);
  a.set({ draft: { ...(half('v1', 'corregida') as object), gid: 'g1' } as never }); server.free(); await done;
  expect(kept()).toEqual(['sin subir', 'corregida']);
});

/** Números al azar repetibles. */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const SEEDS = Number(process.env.SEEDS ?? 300);
test('guardar, cerrar sesión, borrar la cuenta, entrar, recargar y perder o retrasar respuestas, al azar: nada guardado desaparece sin aviso', async () => {
  let closes = 0, late = 0, wiped = 0;
  // Sin reloj: solo pasa lo que dice la prueba.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = dice(seed), pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    disk.clear(); saved.clear(); down = false; busy = false; user = { ...ME, email: 'u@example.com' };
    const real = fetch, waiting: (() => void)[] = [], log: string[] = [];
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      const fate = pick(['bien', 'bien', 'bien', 'no llega', 'se pierde', 'tarda']);
      if (fate === 'no llega' || down) throw new TypeError('sin red');
      let res: Response;
      if (path === '/api/logout') { user = null; res = new Response(null, { status: 204 }); }
      else if (path === '/api/me' && init.method === 'DELETE') { res = user ? new Response(null, { status: 204 }) : reply(401, { error: 'Inicia sesión para continuar' }); user = null; }
      else res = await real(path, init);
      if (fate === 'se pierde') throw new TypeError('respuesta perdida');
      if (fate === 'tarda') { late++; await new Promise<void>((ok) => waiting.push(ok)); }
      return res;
    });
    /** Lo guardado o escrito, y lo que se ha avisado de que se perdía. */
    const written = new Set<string>(), told = new Set<string>();
    let tabs = [await tab(), await tab()], n = 0, half: string | null = null;
    const here = () => new Set([...[...saved.values()].map((x) => x.visit.note), ...kept(), ...tabs.flatMap((t) => [...t.get().pending.map((p) => p.visit.note), ...(t.get().draft ? [t.get().draft!.visit.note] : [])])]);
    for (let i = 0; i < 40; i++) {
      const t = pick(tabs), op = pick(['guardar', 'guardar', 'escribir', 'escribir', 'cerrar', 'borrar', 'entrar', 'recargar', 'red', 'llegan', 'llegan', 'sincronizar']), id = `v${++n}`, note = `${id} ${op}`;
      // El aviso de lo que ha guardado la otra pestaña.
      t.set({});
      const by = t.get().me?.user && ME;
      if (op === 'guardar' && (by || t.get().draft)) {
        const d = t.get().draft, v = d ? { ...d.visit } : visit(id, note);
        written.add(v.note); half = null; t.saveVisit('g1', v, 0); log.push(`guardar ${v.note}`);
      } else if (op === 'escribir' && (by || t.get().draft)) {
        // El mismo borrador con otra letra más: lo anterior queda dentro de lo nuevo.
        const d = t.get().draft; if (d && half) written.delete(half);
        half = note; written.add(note); t.set({ draft: d ? { ...d, visit: { ...d.visit, note } } : { by: ME, gid: 'g1', visit: visit(id, note), baseVersion: 0, step: 1 } }); log.push(note);
      } else if (op === 'cerrar' || op === 'borrar') {
        if (!t.get().me?.user) continue;
        closes++;
        // Lo que enseña el diálogo en ese momento.
        const { pending, draft } = t.get(); for (const p of pending) told.add(p.visit.note); if (draft) told.add(draft.visit.note);
        log.push(op); void t.closeAccount(op === 'borrar', { pending, draft }).then(() => { wiped++; }, () => {});
      } else if (op === 'entrar' && !user) { user = { ...ME, email: 'u@example.com' }; tabs = tabs.map((x) => x); tabs[0] = await tab(); void tabs[0].sync(); log.push(op); }
      else if (op === 'recargar') { tabs[tabs.indexOf(t)] = await tab(); log.push(op); }
      else if (op === 'red') { down = !down; log.push(`red ${!down}`); }
      else if (op === 'llegan') { waiting.splice(0, 1 + Math.floor(r() * 3)).forEach((f) => f()); log.push(op); }
      else if (op === 'sincronizar') { t.syncNow(); log.push(op); }
      for (let k = 0; k < 4; k++) await new Promise((ok) => setImmediate(ok));
      const now = here(), lostNow = [...written].filter((x) => !now.has(x) && !told.has(x));
      expect([seed, log.join(', '), lostNow]).toEqual([seed, log.join(', '), []]);
    }
    waiting.splice(0).forEach((f) => f());
    vi.stubGlobal('fetch', real);
    // Con red y la sesión abierta, sube todo lo que no se avisó de que se perdía.
    down = false; user = { ...ME, email: 'u@example.com' };
    const last = await tab(); await last.sync();
    const up = new Set([...[...saved.values()].map((x) => x.visit.note), ...(last.get().draft ? [last.get().draft!.visit.note] : [])]);
    expect([seed, [...written].filter((x) => !up.has(x) && !told.has(x)), last.get().pending]).toEqual([seed, [], []]);
  }
  // Que de verdad ha pasado por lo que tenía que pasar.
  expect(closes).toBeGreaterThan(100); expect(late).toBeGreaterThan(100); expect(wiped).toBeGreaterThan(20);
}, 60_000);

test('lo que dejó otra versión de la app se abre arreglado, sin quitar nada, y lo que está bien no se toca', async () => {
  const good = { by: ME, gid: 'g1', visit: visit('v1', 'bien'), baseVersion: 0, step: 3 };
  disk.set(KEY, JSON.stringify({ me: null, gid: 'g1', data: { g1: { group: { id: 'g1', name: 'g1', isPublic: false, role: 'member' }, people: [person('a'), { ...person('b'), name: 'Bea' }], visits: [] } } }));
  const open = async (draft: unknown) => { disk.set(`${KEY}:borrador`, JSON.stringify(draft)); return (await tab()).get().draft; };
  expect(await open(good)).toEqual(good);
  // Quien llegó tarde a la mesa, sin principal.
  const late = await open({ ...good, visit: { ...good.visit, diners: ['a', 'b'] } });
  expect(late!.visit.mains.map((m) => [m.name, m.dinerId, m.scores])).toEqual([['Uno', 'a', { a: 7 }], ['Principal de Bea', 'b', {}]]);
  // Platos sin dueño: del que los puntuó.
  const loose = await open({ ...good, visit: { ...good.visit, diners: ['a', 'b'], mains: [{ id: 'x', name: 'De Bea', scores: { b: 9 }, skipped: [] }, { id: 'y', name: 'De A', scores: {}, skipped: [] }] } });
  expect(loose!.visit.mains.map((m) => [m.name, m.dinerId])).toEqual([['De Bea', 'b'], ['De A', 'a']]);
  // Un compartido no tiene dueño ni se queda sin platos.
  expect((await open({ ...good, visit: { ...good.visit, mainShared: true } }))!.visit.mains).toEqual([{ id: 'm', name: 'Uno', scores: { a: 7 }, skipped: [] }]);
  expect((await open({ ...good, visit: { ...good.visit, mainShared: true, mains: [] } }))!.visit.mains).toHaveLength(1);
  // Faltan campos, o son otra cosa.
  const poor = await open({ gid: 'g1', step: 9, kept: 3, price: 4, original: 'x', visit: { id: 'v1', restaurant: 'Casa', diners: ['a', null, 'a'], mains: [null, { name: 'Uno', dinerId: 'a' }], starters: 'no', adjustments: [], visitedAt: null } });
  expect(poor).toMatchObject({ step: 5, baseVersion: 0, visit: { restaurant: 'Casa', category: '', diners: ['a'], starters: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '', mains: [{ name: 'Uno', dinerId: 'a', scores: {}, skipped: [] }] } });
  // Lo que no es una visita no se enseña, pero tampoco se borra ni impide leer lo demás.
  disk.set(`${KEY}:visita:x`, JSON.stringify({ gid: 'g1', at: 1, by: ME, baseVersion: 0, visit: visit('v2', 'pendiente') })); disk.set(`${KEY}:visita:y`, '{"gid":"g1"}');
  for (const bad of [{ gid: 'g1' }, { gid: 'g1', visit: [] }, [], 5, { visit: good.visit }]) { const raw = JSON.stringify(bad); expect(await open(bad)).toBeNull(); expect([disk.get(`${KEY}:borrador`), kept().includes('pendiente')]).toEqual([raw, true]); }
  const a = await tab(); expect(a.get().pending.map((p) => p.visit.note)).toEqual(['pendiente']); expect(disk.has(`${KEY}:visita:y`)).toBe(true);
  expect(Object.keys(a.phoneCopy().movil).sort()).toEqual([...disk.keys()].sort());
});

test('descartar lo que está sin subir quita también la edición a medias de esa visita, si es de la misma cuenta', async () => {
  const a = await tab(); await a.sync(); down = true;
  const me = { id: 'u', name: 'U' }, zoe = { id: 'z', name: 'Zoe' }, draft = (id: string, by: object) => ({ by, gid: 'g1', visit: visit(id, 'a medias'), baseVersion: 0, step: 2 }) as never;
  a.saveVisit('g1', visit('v1', 'sin subir'), 0); await a.sync();
  for (const [by, id, stays] of [[me, 'v1', false], [me, 'v2', true], [zoe, 'v1', true]] as const) {
    if (!a.get().pending.length) { a.saveVisit('g1', visit('v1', 'sin subir'), 0); await a.sync(); }
    a.set({ draft: draft(id, by) });
    expect(!!a.draftOn(a.get(), a.get().pending[0]!)).toBe(!stays);
    a.discardPending(a.get().pending[0]!);
    expect([a.get().pending, !!a.get().draft, !!stored().draft]).toEqual([[], stays, stays]);
  }
});

/** La pestaña `a` sube «primera» y su respuesta se queda por el camino hasta que se suelta. Desde entonces `a` no tiene red para descargar nada. */
async function slowReply(base = 0) {
  const a = await tab(), b = await tab();
  if (base) saved.set('v1', { visit: visit('v1', 'original'), version: base });
  await a.sync(); await b.sync();
  const real = fetch; let free: (() => void) | undefined, cut = false;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (cut && init.method === 'GET') throw new TypeError('sin red');
    const r = await real(path, init);
    if (init.method === 'PUT' && !free) await new Promise<void>((ok) => { free = ok; });
    return r;
  });
  a.saveVisit('g1', visit('v1', 'primera'), base);
  await until(() => free);
  const seen = () => { a.set({}); b.set({}); return [a, b].map((t) => t.groupView(t.get(), 'g1')!.visits.map((v) => [v.note, v.version])); };
  return { a, b, seen, late: async () => { cut = true; free!(); await a.sync(); } };
}

test.each([[0, false], [4, false], [0, true], [4, true]])('la respuesta tardía de una subida (sobre la versión %i) no tapa lo que hizo después otra pestaña; borrada: %s', async (base, gone) => {
  const { b, seen, late } = await slowReply(base);
  b.saveVisit('g1', visit('v1', 'segunda'), base); await b.sync();
  if (gone) { await b.api('DELETE', '/groups/g1/visits/v1'); b.wrote('g1', b.without('v1')); await b.sync(); }
  const is = gone ? [] : [['segunda', base + 2]];
  expect(seen()).toEqual([is, is]);
  await late();
  expect(seen()).toEqual([is, is]);
  expect(stored().pending).toEqual([]);
});

test('la respuesta de una subida se ve si no hay nada posterior, también si la visita no estaba a la vista porque se acaba de restaurar', async () => {
  const { a, seen, late } = await slowReply(4);
  a.set((s) => ({ data: { ...s.data, g1: { ...s.data.g1!, visits: [] } } }));
  await late();
  expect(seen()).toEqual([[['primera', 5]], [['primera', 5]]]);
  // Lo restaurado desde la papelera tampoco tapa una versión posterior.
  const at = (note: string, version: number): Visit => ({ ...visit('v1', note), score: 7, version, createdBy: 'u', canEdit: true });
  a.wrote('g1', a.withVisit(at('de la papelera', 3)));
  expect(seen()[0]).toEqual([['primera', 5]]);
  a.wrote('g1', a.withVisit(at('nueva', 6)));
  expect(seen()[0]).toEqual([['nueva', 6]]);
  // «Está en la papelera» puede llegar cuando otra pestaña ya la ha restaurado: se ve con la versión que tenía allí. Si no, se quita.
  const gone = (version: number) => vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { if (init.method === 'GET' && path !== '/api/me') throw new TypeError('sin red'); return reply(200, init.method === 'PUT' ? { ...at('primera', version), landed: true, deleted: true } : { user, groups: [{ id: 'g1', name: 'g1', isPublic: true, role: 'member' }], devLogin: false }); });
  for (const [version, left] of [[6, [['nueva', 6]]], [7, []]] as const) { gone(version); await a.sync(); a.saveVisit('g1', visit('v1', 'primera'), 4); await a.sync(); expect([version, seen()[0]]).toEqual([version, left]); }
});

test('si se va la red mientras termina una descarga, «Sin conexión» se queda hasta que vuelva', async () => {
  const a = await tab(), fire = (e: string) => on[e]!.forEach((f) => f({}));
  a.startSync(); await until(() => a.get().me && !a.get().syncing);
  for (const match of ['/api/me', '/groups/g1']) {
    const release = holding(match), done = a.sync();
    await until(() => a.get().syncing);
    fire('offline'); release(); await done;
    expect([match, a.get().online]).toEqual([match, false]);
    fire('online'); await until(() => a.get().online && !a.get().syncing);
  }
  // Se va y vuelve durante la misma descarga.
  const release = holding('/groups/g1'), done = a.sync();
  fire('offline'); fire('online'); release(); await done;
  expect(a.get().online).toBe(true);
  // Si el navegador no avisa de que ha vuelto, basta con que la siguiente funcione.
  fire('offline'); await a.sync();
  expect(a.get().online).toBe(true);
});

test('de una copia solo se dice que una visita es distinta si se sabe seguro', async () => {
  const { differs } = await tab(), now = { ...visit('v1', 'Bien'), score: 7, version: 1, createdBy: 'u', canEdit: true } as Visit, people = [person('a')];
  const says = (change: Partial<Visit>) => differs({ ...now, ...change }, now, people);
  for (const same of [{}, { note: 'Bien  ' }, { restaurant: ' Casa' }, { mains: [{ ...now.mains[0]!, name: 'Uno ' }] }, { city: 'Lugo capital' },
    // Entró por su nombre, con otro identificador.
    { diners: ['x9'], mains: [{ ...now.mains[0]!, dinerId: 'x9', scores: { x9: 7 } }] }]) expect([same, says(same)]).toEqual([same, false]);
  for (const other of [{ note: 'Mal' }, { restaurant: 'Casa Dos' }, { mains: [{ ...now.mains[0]!, scores: { a: 8 } }] }, { pricePerPerson: 20 }, { mains: [{ ...now.mains[0]!, family: 'Pizzas' }] }]) expect([other, says(other)]).toEqual([other, true]);
});

test('al volver la red no se espera a lo que se quedó pedido: se corta y se empieza otra vez, sin duplicar', async () => {
  const a = await tab();
  a.startSync(); await until(() => a.get().online && !a.get().syncing && a.get().data.g1);
  // La subida entra, pero la respuesta no llega nunca; solo termina si se corta.
  const real = fetch;
  let stuck = 0;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const r = await real(path, init);
    if (init.method === 'PUT' && !stuck++) return new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(new Error('cortada'))));
    return r;
  });
  a.saveVisit('g1', visit('v1', 'una vez'), 0);
  await until(() => stuck);
  const start = Date.now();
  on.online![0]!({});
  await until(() => !a.get().pending.length && !a.get().syncing);
  expect(Date.now() - start).toBeLessThan(2000);
  expect([a.get().online, saved.size, saved.get('v1')!.version, puts]).toEqual([true, 1, 1, ['una vez', 'una vez']]);
});

test('si en otra pestaña se cierra la sesión o se sale del grupo que se está viendo, esta pasa al público, y al volver a entrar, a su grupo', async () => {
  const a = await tab(), b = await tab(), me = user;
  a.set({ gid: 'g2' }); b.set({ gid: 'g2' });
  b.startSync(); await a.sync(); await b.sync();
  const told = () => on.storage!.forEach((f) => f({ key: KEY })), view = () => [b.get().gid, Object.keys(b.get().data)];
  told(); expect(view()).toEqual(['g2', expect.arrayContaining(['g2'])]);
  user = null; groups = ['fundadores']; a.clearLocal(); told();
  await until(() => !!b.get().data.fundadores); expect(view()).toEqual(['fundadores', ['fundadores']]);
  user = me; groups = ['fundadores', 'g2']; await a.sync(); told();
  await until(() => b.get().gid === 'g2'); await b.sync(); expect(view()).toEqual(['g2', expect.arrayContaining(['g2'])]);
  // Salir del grupo: la otra lo quita de la lista antes de volver a descargarla.
  groups = ['fundadores']; a.set(({ me }) => ({ me: { ...me!, groups: me!.groups.filter((g) => g.id !== 'g2') } })); told();
  await until(() => b.get().gid === 'fundadores'); await b.sync(); expect(view()).toEqual(['fundadores', ['fundadores']]);
});

test('un aviso dura según lo largo que sea', async () => {
  const a = await tab();
  vi.useFakeTimers();
  a.toast('Corto'); vi.advanceTimersByTime(4100);
  expect(a.get().toast).toBeNull();
  a.toast('x'.repeat(200)); vi.advanceTimersByTime(9000);
  expect(a.get().toast).not.toBeNull();
  vi.advanceTimersByTime(9000);
  expect(a.get().toast).toBeNull();
});
