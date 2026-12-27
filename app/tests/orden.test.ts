import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import app from '../worker/index.ts';
import { sha256 } from '../worker/auth.ts';
import type { Visit, VisitInput } from '../shared/types.ts';

// El móvil y el servidor de verdad. La base es SQLite en memoria en vez de la D1 local, que es el mismo motor pero diez veces más lenta: aquí hacen falta muchas secuencias.
const { DatabaseSync: Sqlite } = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: typeof DatabaseSync };
const lite = new Sqlite(':memory:');
for (const f of ['0001_init', '0002_cities', '0003_deleted_visits']) lite.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), 'utf8'));
const prepare = (sql: string, args: any[] = []): any => ({
  bind: (...xs: any[]) => prepare(sql, xs),
  first: async (col?: string) => { const r = lite.prepare(sql).get(...args) as any; return r ? (col ? r[col] : { ...r }) : null; },
  all: async () => ({ results: lite.prepare(sql).all(...args) }),
  /** Lo que hace cada una dentro de un lote. */
  exec: () => (/^\s*SELECT/.test(sql) ? { results: lite.prepare(sql).all(...args), meta: { changes: 0 } } : { meta: { changes: Number(lite.prepare(sql).run(...args).changes) } }),
  run: async () => prepare(sql, args).exec(),
});
const DB = { prepare, batch: async (all: ReturnType<typeof prepare>[]) => { lite.exec('BEGIN'); try { const r = all.map((s) => s.exec()); lite.exec('COMMIT'); return r; } catch (e) { lite.exec('ROLLBACK'); throw e; } } } as unknown as D1Database;
lite.exec(`INSERT INTO users VALUES ('u', 's', 'ana@example.com', 'Ana', 1); INSERT INTO sessions VALUES ('${await sha256('ana')}', 'u', ${Date.now() + 200 * 86_400_000});
  INSERT INTO groups (id, name, is_public, created_at) VALUES ('g', 'Grupo', 0, 1); INSERT INTO memberships VALUES ('g', 'u', 'owner', 1); INSERT INTO people (id, group_id, name, user_id, created_at) VALUES ('p', 'g', 'Ana', 'u', 1)`);
const ORIGIN = 'http://localhost', gid = 'g', me = 'p';
const ana = async <T = any>(method: string, path: string, body?: unknown) => {
  const r = await app.request(ORIGIN + path, { method, headers: { origin: ORIGIN, cookie: '__Host-session=ana' }, body: body === undefined ? undefined : JSON.stringify(body) }, { DB });
  return { status: r.status, body: (r.headers.get('content-type')?.includes('json') ? await r.json() : null) as T };
};

test('editar la nota o solo el tipo de un plato, deshacer y volver a guardar, con peticiones perdidas que llegan en cualquier orden: queda siempre lo último que se guardó', async () => {
  let seed = 11;
  const r = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); };
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  /** Lo que ha salido del móvil y aún no ha llegado. */
  let late: (() => Promise<unknown>)[] = [], net: 'ok' | 'mixed' | 'down' = 'ok';
  /** La primera secuencia va dictada: «B» se queda por el camino y llega entre las dos peticiones con las que se deshace «C», que no llegó a salir. */
  const nets: ('mixed' | 'down')[] = ['mixed', 'down', 'mixed'], plan = [0, 5, 4];
  const arrive = async () => { if (late.length) await late.splice(r(late.length), 1)[0]!(); };
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const send = () => ana(init.method!, path, init.body ? JSON.parse(init.body as string) : undefined);
    if (net === 'down') throw new TypeError('sin red');
    if (net === 'mixed' && init.method === 'PUT') {
      const luck = plan.shift() ?? r(6);
      if (luck < 2) { late.push(send); throw new TypeError('sin respuesta'); }
      if (luck === 2) { await send(); throw new TypeError('respuesta perdida'); }
      if (luck < 5) await arrive();
    }
    const { body, status } = await send();
    return Response.json(body, { status });
  });
  // Primero, las que se saben difíciles; después, al azar. «p»: pasa por la papelera; «P»: además, el móvil la ve con la versión que tenía en ella.
  const known = ['BAA', 'BCA', 'BABA', 'BCAA', 'BCBAA', 'BBAA', 'PBA', 'PBAA', 'pBAA', 'BpAA', 'BAPA'].flatMap((x) => Array.from({ length: 18 }, () => x)), random = Array.from({ length: 200 }, () => Array.from({ length: 2 + r(5) }, () => 'AAABBCpP'[r(8)]).join(''));
  const disk = new Map<string, string>();
  vi.stubGlobal('localStorage', { get length() { return disk.size; }, key: (i: number) => [...disk.keys()][i] ?? null, getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, x: string) => disk.set(k, x), removeItem: (k: string) => disk.delete(k) });
  vi.resetModules();
  const phone = await import('../src/store.ts');
  phone.set({ gid });
  /** En la mitad de las secuencias no se cambia la nota sino el tipo del plato: «A» es automático, sin el campo. */
  const TYPE: Record<string, string | undefined> = { B: 'Pizzas', C: 'Ninguno' };
  for (const [n, seq] of ['BCA', ...known, ...random].entries()) {
    const byType = n % 2 === 1, read = (d: VisitInput) => (byType ? Object.keys(TYPE).find((k) => TYPE[k] === d.mains[0]!.family) ?? ('family' in d.mains[0]! ? '?' : 'A') : d.note);
    const write = (d: VisitInput, c: string): VisitInput => { if (!byType) return { ...d, note: c }; const { family: _, ...m } = d.mains[0]!; return { ...d, mains: [TYPE[c] ? { ...m, family: TYPE[c] } : m] }; };
    const v = { id: crypto.randomUUID(), restaurant: 'Casa', category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: [me], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Arroz', dinerId: me, scores: { [me]: 8 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: 30, note: 'A' } satisfies VisitInput, at = `/api/groups/${gid}/visits/${v.id}`, note = async () => { const d = JSON.parse(await DB.prepare('SELECT data FROM visits WHERE id = ?').bind(v.id).first('data') as string) as VisitInput; return read(d); };
    net = 'ok'; late = [];
    await ana('PUT', at, { visit: v, baseVersion: 0 }); await phone.sync();
    for (const c of seq) {
      if (c === 'p' || c === 'P') {
        await ana('DELETE', at);
        const row = (await ana<Visit[]>('GET', `/api/groups/${gid}/trash`)).body.find((x) => x.id === v.id)!;
        await ana('POST', `${at}/restore`);
        if (c === 'P' && !phone.get().pending.length) { net = 'down'; phone.wrote(gid, phone.withVisit(row)); await phone.sync(); }
        continue;
      }
      // Como en la pantalla: se edita sobre lo que se ve.
      const seen = phone.groupView(phone.get(), gid)!.visits.find((x) => x.id === v.id)!, { score: _s, version, createdBy: _c, canEdit: _e, ...now } = seen;
      net = nets.shift() ?? (r(2) ? 'mixed' : 'down');
      if (read(now) !== c || phone.get().pending.length) phone.saveVisit(gid, write(now, c), version);
      await phone.sync();
      if (!plan.length && !r(3)) await arrive();
    }
    const last = [...seq].reverse().find((c) => /[ABC]/.test(c)) ?? 'A';
    net = 'ok'; await phone.sync();
    expect([n, seq, phone.get().pending.map((p) => p.error), await note()]).toEqual([n, seq, [], last]);
    while (late.length) await arrive();
    expect([n, seq, 'tras llegar lo perdido', await note()]).toEqual([n, seq, 'tras llegar lo perdido', last]);
    lite.exec('DELETE FROM visit_history; DELETE FROM visits');
  }
});

test('si lo deshecho lo sube otra cuenta con la suya, lo que perdió la primera tampoco vuelve', async () => {
  lite.exec(`INSERT INTO users VALUES ('u2', 's2', 'bea@example.com', 'Bea', 1); INSERT INTO sessions VALUES ('${await sha256('bea')}', 'u2', ${Date.now() + 200 * 86_400_000}); INSERT INTO memberships VALUES ('g', 'u2', 'owner', 1)`);
  const disk = new Map<string, string>(), late: (() => Promise<unknown>)[] = [];
  vi.stubGlobal('localStorage', { get length() { return disk.size; }, key: (i: number) => [...disk.keys()][i] ?? null, getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, x: string) => disk.set(k, x), removeItem: (k: string) => disk.delete(k) });
  let who = 'ana', stuck = false;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const cookie = `__Host-session=${who}`, send = async () => app.request(ORIGIN + path, { method: init.method!, headers: { origin: ORIGIN, cookie }, body: init.body as string }, { DB });
    if (stuck && init.method === 'PUT') { late.push(send); throw new TypeError('sin respuesta'); }
    return send();
  });
  vi.resetModules();
  const phone = await import('../src/store.ts'), v: VisitInput = { id: 'compartida', restaurant: 'Casa', category: 'Bar', city: 'Lugo', country: 'España', visitedAt: 1, diners: [me], mainShared: false, starters: [], mains: [{ id: 'm', name: 'Arroz', dinerId: me, scores: { [me]: 8 }, skipped: [] }], desserts: [], adjustments: {}, pricePerPerson: 30, note: 'A' };
  await ana('PUT', `/api/groups/g/visits/${v.id}`, { visit: v, baseVersion: 0 });
  phone.set({ gid }); await phone.sync();
  stuck = true;
  phone.saveVisit(gid, { ...v, note: 'B' }, 1); await phone.sync();
  phone.saveVisit(gid, v, 1); await phone.sync();
  stuck = false; who = 'bea';
  await phone.sync();
  await phone.claimPending(phone.get().pending[0]!);
  expect(phone.get().pending).toEqual([]);
  for (const send of late) await send();
  expect((await ana<{ visits: Visit[] }>('GET', '/api/groups/g')).body.visits.map((x) => x.note)).toEqual(['A']);
});
