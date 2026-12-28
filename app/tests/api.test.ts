import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import app from '../worker/index.ts';
import { placeKey, places } from '../src/lib.ts';
import { sha256 } from '../worker/auth.ts';
import type { GroupData, InviteInfo, Me, Person, Visit } from '../shared/types.ts';
import { cityKey } from '../shared/cities.ts';
import { norm } from '../shared/visit.ts';

let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
let db: D1Database;
const ORIGIN = 'http://localhost';
const TABLES = ['deleted_visits', 'visit_history', 'visits', 'invites', 'people', 'memberships', 'sessions', 'groups', 'users'];

beforeAll(async () => {
  proxy = await getPlatformProxy({ persist: false });
  db = proxy.env.DB;
  const sql = ['0001_init', '0002_cities', '0003_deleted_visits', '0004_saves'].map((f) => readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), 'utf8')).join('\n').replace(/--.*$/gm, '');
  await db.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)));
});
afterAll(() => proxy.dispose());

type Client = ReturnType<typeof client>;
const client = (cookie = '') => async <T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await app.request(ORIGIN + path, { method, headers: { origin: ORIGIN, cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }, { DB: db, DEV_LOGIN: '1' });
  const text = await r.text();
  return { status: r.status, body: (text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T, res: r };
};
const login = async (name: string) => client((await client()('GET', `/auth/dev?name=${name}`)).res.headers.get('set-cookie')!.split(';')[0]!);
const guest = client();

let owner: Client, founder: Client, ana: Client, bea: Client;
const invite = async (role: string, personId: string) => {
  const token = `t-${personId}`;
  await db.prepare('INSERT INTO invites (token_hash, group_id, role, person_id, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), 'fundadores', role, personId, Date.now() + 1e6).run();
  return token;
};
beforeEach(async () => {
  await db.batch(TABLES.map((t) => db.prepare(`DELETE FROM ${t}`)));
  await db.batch([
    db.prepare("INSERT INTO groups (id, name, is_public, created_at) VALUES ('fundadores', 'Constitución', 1, 1)"),
    ...['p1', 'p2', 'p3'].map((p) => db.prepare("INSERT INTO people (id, group_id, name, created_at) VALUES (?, 'fundadores', ?, 1)").bind(p, p)),
  ]);
  [owner, founder, ana, bea] = await Promise.all(['Owner', 'Founder', 'Ana', 'Bea'].map(login)) as [Client, Client, Client, Client];
  await owner('POST', `/api/invites/${await invite('owner', 'p1')}`, {});
  await founder('POST', `/api/invites/${await invite('member', 'p2')}`, {});
});

const visit = (people: string[], id = crypto.randomUUID() as string, o: object = {}) => ({
  id, restaurant: 'Casa Montaña', category: 'Española', city: 'Valencia', country: 'España', visitedAt: 1_700_000_000_000, diners: people, mainShared: false, starters: [],
  mains: people.map((p) => ({ id: `m-${p}`, name: 'Arroz', dinerId: p, scores: { [p]: 8 }, skipped: [] })), desserts: [], adjustments: {}, pricePerPerson: 30, note: 'Bien', ...o,
});
const save = (who: Client, gid: string, v: ReturnType<typeof visit>, baseVersion = 0) => who<Visit & { error?: string }>('PUT', `/api/groups/${gid}/visits/${v.id}`, { visit: v, baseVersion });
const newGroup = async (who: Client) => {
  const { body: g } = await who('POST', '/api/groups', { name: 'Cuadrilla' });
  const { body: d } = await who<GroupData>('GET', `/api/groups/${g.id}`);
  return { gid: g.id as string, me: d.people[0]!.id };
};
const link = async (who: Client, gid: string) => new URL((await who('POST', `/api/groups/${gid}/invites`, {})).body.url).pathname.split('/').pop()!;

test('un invitado ve el ranking de los fundadores con detalle y no puede escribir', async () => {
  const v = visit(['p1', 'p3']);
  expect((await save(owner, 'fundadores', v)).status).toBe(201);
  const { body } = await guest<GroupData>('GET', '/api/groups/fundadores');
  expect(body.visits[0]).toMatchObject({ restaurant: 'Casa Montaña', note: 'Bien', score: 8, canEdit: false });
  expect((await save(guest, 'fundadores', visit(['p1']))).status).toBe(401);
  expect((await save(ana, 'fundadores', visit(['p1']))).status).toBe(403);
});

test('un grupo privado solo lo ven sus miembros y los fundadores, que no pueden escribir en él', async () => {
  const { gid, me } = await newGroup(ana);
  const v = visit([me]);
  await save(ana, gid, v);
  expect((await guest('GET', `/api/groups/${gid}`)).status).toBe(404);
  expect((await bea('GET', `/api/groups/${gid}`)).status).toBe(404);
  const seen = await founder<GroupData>('GET', `/api/groups/${gid}`);
  expect(seen.body.group.role).toBe('founder');
  expect(seen.body.visits[0]!.note).toBe('Bien');
  expect((await save(founder, gid, visit([me]))).status).toBe(403);
  expect((await founder('DELETE', `/api/groups/${gid}/visits/${v.id}`)).status).toBe(403);
  expect((await founder('POST', `/api/groups/${gid}/invites`, {})).status).toBe(403);
  expect((await bea<Me>('GET', '/api/me')).body.groups.map((g) => g.id)).toEqual(['fundadores']);
  expect((await founder<Me>('GET', '/api/me')).body.groups).toHaveLength(2);
});

test('unirse con enlace vincula al comensal que ya existía', async () => {
  const { gid } = await newGroup(ana);
  const pid = crypto.randomUUID();
  await ana('POST', `/api/groups/${gid}/people`, { id: pid, name: 'Bea' });
  const token = await link(ana, gid);
  expect((await guest<InviteInfo>('GET', `/api/invites/${token}`)).body.claimable.map((p) => p.name)).toEqual(['Bea']);
  expect((await guest('POST', `/api/invites/${token}`, {})).status).toBe(401);
  expect((await bea('POST', `/api/invites/${token}`, { personId: pid })).status).toBe(200);
  const { body } = await bea<GroupData>('GET', `/api/groups/${gid}`);
  expect(body.people.find((p: Person) => p.id === pid)).toMatchObject({ isMe: true, linked: true });
  expect((await owner('POST', `/api/invites/${token}`, { personId: pid })).status).toBe(409);
});

test('una invitación personal solo sirve una vez y en el de los fundadores siempre es personal', async () => {
  expect((await owner('POST', '/api/groups/fundadores/invites', {})).status).toBe(403);
  expect((await founder('POST', '/api/groups/fundadores/invites', { personId: 'p3' })).status).toBe(403);
  const token = new URL((await owner('POST', '/api/groups/fundadores/invites', { personId: 'p3' })).body.url).pathname.split('/').pop()!;
  expect((await ana('POST', `/api/invites/${token}`, {})).status).toBe(200);
  expect((await bea('POST', `/api/invites/${token}`, {})).status).toBe(410);
  expect((await bea('GET', `/api/invites/${token}`)).status).toBe(410);
  expect((await guest('GET', `/api/invites/${token}`)).status).toBe(410);
  // Quien la usó puede reabrirla (otro navegador, app instalada) y sigue dentro.
  expect((await ana<InviteInfo>('GET', `/api/invites/${token}`)).body.alreadyMember).toBe(true);
  expect((await ana('POST', `/api/invites/${token}`, {})).status).toBe(200);
});

test('reenviar la misma visita no duplica y un cambio sobre versión vieja da conflicto', async () => {
  const v = visit(['p1']);
  await save(owner, 'fundadores', v);
  expect((await save(owner, 'fundadores', v)).body.version).toBe(1);
  expect((await save(owner, 'fundadores', { ...v, note: 'Mejor' }, 1)).body.version).toBe(2);
  expect((await save(owner, 'fundadores', { ...v, note: 'Peor' }, 1)).status).toBe(409);
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits[0]!.note).toBe('Mejor');
});

test('cambiar solo el tipo de un plato es un cambio: crea versión, entra en conflictos y va en el historial y en las copias, sin mover la nota', async () => {
  const v = visit(['p1']), as = (family?: string) => ({ ...v, mains: v.mains.map((m) => ({ ...m, ...(family !== undefined && { family }) })) }), last = async () => (await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits[0]!;
  await save(owner, 'fundadores', v);
  const plain = await last();
  expect((await save(owner, 'fundadores', as('Pizzas'), 1)).body).toMatchObject({ version: 2, score: plain.score, mains: [{ family: 'Pizzas' }] });
  // Repetirla no crea otra; otro tipo sobre la versión vieja choca.
  expect((await save(owner, 'fundadores', as('Pizzas'), 1)).body.version).toBe(2);
  expect((await save(owner, 'fundadores', as('Tacos'), 1)).status).toBe(409);
  // Uno que ya no esté en la lista vale; uno vacío o que no es un texto corto, no.
  expect((await save(owner, 'fundadores', as('Tipo antiguo'), 2)).body.version).toBe(3);
  for (const bad of ['', 'x'.repeat(41), 5 as unknown as string]) expect((await save(owner, 'fundadores', as(bad), 3)).status).toBe(400);
  // Volver a «automático» lo quita: queda igual que antes de tener tipo.
  expect((await save(owner, 'fundadores', v, 3)).body.version).toBe(4);
  expect((await last()).mains).toEqual(plain.mains);
  expect((await save(owner, 'fundadores', as('Ninguno'), 4)).body.version).toBe(5);
  const { results } = await db.prepare("SELECT json_extract(snapshot, '$.data.mains[0].family') AS family FROM visit_history WHERE visit_id = ? ORDER BY version").bind(v.id).all();
  expect(results.map((r) => r.family)).toEqual([null, 'Pizzas', 'Tipo antiguo', null, 'Ninguno']);
  const { gid } = await newGroup(ana), copy = (await guest<GroupData>('GET', '/api/groups/fundadores')).body;
  expect((await ana('POST', `/api/groups/${gid}/import`, { people: copy.people, visits: copy.visits })).body.visits).toBe(1);
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.visits[0]!.mains[0]!.family).toBe('Ninguno');
});

test('edita quien la creó o quien administra', async () => {
  const v = visit(['p2']);
  await save(founder, 'fundadores', v);
  expect((await save(owner, 'fundadores', { ...v, note: 'x' }, 1)).status).toBe(200);
  const w = visit(['p1']);
  await save(owner, 'fundadores', w);
  expect((await save(founder, 'fundadores', { ...w, note: 'x' }, 1)).status).toBe(403);
});

test('borrar va a la papelera, se restaura y queda historial', async () => {
  const v = visit(['p1']);
  await save(owner, 'fundadores', v);
  expect((await owner('DELETE', `/api/groups/fundadores/visits/${v.id}`)).status).toBe(204);
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits).toHaveLength(0);
  expect((await save(owner, 'fundadores', { ...v, note: 'zombi' }, 1)).status).toBe(410);
  expect((await owner<Visit[]>('GET', '/api/groups/fundadores/trash')).body).toHaveLength(1);
  expect((await owner('POST', `/api/groups/fundadores/visits/${v.id}/restore`)).status).toBe(204);
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits).toHaveLength(1);
  const { results } = await db.prepare('SELECT action FROM visit_history WHERE visit_id = ? ORDER BY version').bind(v.id).all();
  expect(results.map((r) => r.action)).toEqual(['create', 'delete', 'restore']);
});

test('ocultar a una persona conserva sus notas', async () => {
  const v = visit(['p1', 'p3']);
  await save(owner, 'fundadores', v);
  expect((await owner('PUT', '/api/groups/fundadores/people/p3/active', { active: false })).status).toBe(204);
  const { body } = await guest<GroupData>('GET', '/api/groups/fundadores');
  expect(body.people.find((p) => p.id === 'p3')).toMatchObject({ active: false });
  expect(body.visits[0]!.score).toBe(8);
});

test('rechaza datos inválidos, comensales ajenos y otros orígenes', async () => {
  expect((await save(owner, 'fundadores', visit(['p1'], undefined, { restaurant: ' ' }))).status).toBe(400);
  expect((await save(owner, 'fundadores', visit(['desconocido']))).status).toBe(400);
  const { gid, me } = await newGroup(ana);
  const v = visit(['p1']);
  await save(owner, 'fundadores', v);
  expect((await save(ana, gid, visit([me], v.id))).status).toBe(409);
  expect((await owner('POST', '/api/groups', { name: 'x' }, { origin: 'https://malo.example' })).status).toBe(403);
});

test('borrar la cuenta conserva las visitas y traspasa el grupo', async () => {
  const { gid, me } = await newGroup(ana);
  await save(ana, gid, visit([me]));
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  const solo = await newGroup(ana);
  expect((await ana('DELETE', '/api/me')).status).toBe(204);
  expect((await ana<Me>('GET', '/api/me')).body.user).toBeNull();
  const { body } = await bea<GroupData>('GET', `/api/groups/${gid}`);
  expect(body.group.role).toBe('owner');
  expect(body.visits).toHaveLength(1);
  expect(body.people.find((p) => p.id === me)).toMatchObject({ linked: false });
  expect((await founder('GET', `/api/groups/${solo.gid}`)).status).toBe(404);
});

test('el grupo público no se queda sin quien lo administre, tampoco si se borran dos cuentas a la vez', async () => {
  const everything = async () => JSON.stringify((await db.batch(TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`)))).map((r) => r.results));
  const { gid } = await newGroup(owner);
  await save(owner, 'fundadores', visit(['p1']));
  const before = await everything();
  // Hay otro miembro, pero no administra.
  expect(await owner('DELETE', '/api/me')).toMatchObject({ status: 409, body: { error: expect.stringContaining('nadie más administra') } });
  expect(await everything()).toBe(before);
  expect((await owner<Me>('GET', '/api/me')).body.user).not.toBeNull();
  await db.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = 'fundadores'").run();
  // La otra persona se borra justo antes de que escriba esta, o las dos a la vez: siempre queda una.
  expect((await amid(() => founder('DELETE', '/api/me'), () => owner('DELETE', '/api/me'))).status).toBe(409);
  await ana('POST', `/api/invites/${await invite('owner', 'p3')}`, {});
  expect((await Promise.all([owner('DELETE', '/api/me'), ana('DELETE', '/api/me')])).map((r) => r.status).sort()).toEqual([204, 409]);
  expect(await db.prepare("SELECT count(*) AS n FROM memberships WHERE group_id = 'fundadores' AND role = 'owner'").first('n')).toBe(1);
  expect((await db.prepare('SELECT deleted_at IS NULL AS live FROM groups WHERE id = ?').bind(gid).first('live'))).toBe((await owner<Me>('GET', '/api/me')).body.user ? 1 : 0);
});

test('el acceso de desarrollo no existe fuera de local', async () => {
  const at = (url: string, env: object) => app.request(url, {}, { DB: db, ...env });
  expect((await at('https://app.example/auth/dev', { DEV_LOGIN: '1' })).status).toBe(404);
  expect((await at('http://localhost/auth/dev', {})).status).toBe(404);
});

test('importar una copia antigua añade lo que falta, con las mismas notas y sin pisar nada', async () => {
  const copy = {
    people: [{ id: 'p1', name: 'p1' }, { id: 'x9', name: 'Zoe' }],
    visits: [{ id: 'old1', date: 1_600_000_000_000, restaurantName: 'Casa Vieja', category: 'Bar', city: 'Lugo', country: 'España', diners: ['p1', 'x9'], mains: [{ id: 'a', name: 'A', scores: { p1: 9 } }, { id: 'b', name: 'B', scores: { x9: 6 } }], adjustments: { p1: { service: 0.5 }, x9: { service: 0.5 } } }],
  };
  expect((await ana('POST', '/api/groups/fundadores/import', copy)).status).toBe(403);
  expect((await owner('POST', '/api/groups/fundadores/import', copy)).body).toEqual({ people: 1, visits: 1 });
  const v = (await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits[0]!;
  expect(v.score).toBeCloseTo(8);
  const { version, score: _s, createdBy: _c, canEdit: _e, ...input } = v;
  await save(owner, 'fundadores', { ...input, note: 'editada' } as ReturnType<typeof visit>, version);
  expect((await owner('POST', '/api/groups/fundadores/import', copy)).body).toEqual({ people: 0, visits: 0 });
  const after = (await guest<GroupData>('GET', '/api/groups/fundadores')).body;
  expect(after.visits[0]!.note).toBe('editada');
  // La copia que descarga la app nueva se puede llevar a otro grupo sin chocar con el original.
  const { gid } = await newGroup(ana);
  expect((await ana('POST', `/api/groups/${gid}/import`, after)).body.visits).toBe(1);
  expect((await ana('POST', `/api/groups/${gid}/import`, after)).body).toEqual({ people: 0, visits: 0 });
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.visits[0]!.score).toBeCloseTo(8);
  expect((await owner('POST', '/api/groups/fundadores/import', { people: [], visits: [{ id: 'z' }] })).status).toBe(400);
});

test('solo se elimina a un comensal que no sale en ninguna visita', async () => {
  await save(owner, 'fundadores', visit(['p1', 'p3']));
  expect((await owner('DELETE', '/api/groups/fundadores/people/p3')).status).toBe(409);
  const id = crypto.randomUUID();
  await owner('POST', '/api/groups/fundadores/people', { id, name: 'Nadie' });
  expect((await founder('DELETE', `/api/groups/fundadores/people/${id}`)).status).toBe(403);
  expect((await owner('DELETE', `/api/groups/fundadores/people/${id}`)).status).toBe(204);
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.people.map((p) => p.id)).not.toContain(id);
});

test('tampoco se elimina a quien solo sale en una visita de la papelera', async () => {
  const v = visit(['p1', 'p3']);
  await save(owner, 'fundadores', v);
  await owner('DELETE', `/api/groups/fundadores/visits/${v.id}`);
  expect((await owner('DELETE', '/api/groups/fundadores/people/p3')).status).toBe(409);
  await owner('POST', `/api/groups/fundadores/visits/${v.id}/restore`);
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.people.map((p) => p.id)).toContain('p3');
});

test('repetir la creación de un grupo o de un comensal no los duplica ni toca los de otros', async () => {
  const id: string = crypto.randomUUID(), create = (who: Client, name = 'Martes', key = id) => who('POST', '/api/groups', { id: key, name });
  const first = await create(ana), again = await create(ana);
  expect([first.status, again.status]).toEqual([201, 201]);
  expect(again.body).toEqual(first.body);
  const gid = first.body.id as string;
  expect((await ana<Me>('GET', '/api/me')).body.groups.filter((g) => !g.isPublic)).toHaveLength(1);
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people).toHaveLength(1);
  // Otra cuenta con el mismo identificador crea el suyo: ni entra en el ajeno ni nota que existe.
  const other = await create(bea);
  expect(other.status).toBe(201);
  expect(other.body.id).not.toBe(gid);
  expect((await bea('GET', `/api/groups/${gid}`)).status).toBe(404);
  expect((await create(bea, 'Martes', gid)).status).toBe(400);
  // Repetirlo en el límite de grupos tampoco falla.
  for (let i = 0; i < 19; i++) await create(ana, `G${i}`, crypto.randomUUID());
  expect((await create(ana)).status).toBe(201);
  expect((await create(ana, 'De más', crypto.randomUUID())).status).toBe(400);
  // Un grupo borrado deja sitio.
  const spare = (await ana<Me>('GET', '/api/me')).body.groups.find((g) => g.name === 'G3')!.id;
  await ana('DELETE', `/api/groups/${spare}`);
  expect((await create(ana, 'En su lugar', crypto.randomUUID())).status).toBe(201);

  const person = { id: crypto.randomUUID(), name: 'Zoe' }, add = (p: object) => ana('POST', `/api/groups/${gid}/people`, p);
  expect([(await add(person)).status, (await add(person)).status, (await add({ ...person, id: crypto.randomUUID() })).status]).toEqual([201, 201, 409]);
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.map((p) => p.name)).toEqual(['Ana', 'Zoe']);
});

test('comensales y grupos salen en orden alfabético español, también los que empiezan por tilde', async () => {
  const { gid } = await newGroup(ana);
  const names = ['Zoe', 'Óscar', 'nuria', 'Ñaki', 'Álvaro', 'Pablo', 'Bea'];
  for (const name of names) expect((await ana('POST', `/api/groups/${gid}/people`, { id: crypto.randomUUID(), name })).status).toBe(201);
  const sorted = ['Álvaro', 'Ana', 'Bea', 'nuria', 'Ñaki', 'Óscar', 'Pablo', 'Zoe'];
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.map((p) => p.name)).toEqual(sorted);
  expect((await guest<InviteInfo>('GET', `/api/invites/${await link(ana, gid)}`)).body.claimable.map((p) => p.name)).toEqual(sorted.filter((n) => n !== 'Ana'));
  for (const name of ['Zamora', 'Ávila', 'Burgos']) await ana('POST', '/api/groups', { name });
  for (const name of ['Úbeda', 'Alba']) await founder('POST', '/api/groups', { name });
  // Primero el público, después los propios y al final los que se ven como fundador.
  expect((await founder<Me>('GET', '/api/me')).body.groups.map((g) => g.name)).toEqual(['Constitución', 'Alba', 'Úbeda', 'Ávila', 'Burgos', 'Cuadrilla', 'Zamora']);
});

test('solo quien administra un grupo puede cambiarle el nombre', async () => {
  const { gid } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  const rename = async (who: Client, id = gid, name = 'Otro') => (await who('PATCH', `/api/groups/${id}`, { name })).status;
  const name = async () => (await ana<GroupData>('GET', `/api/groups/${gid}`)).body.group.name;
  // Un invitado, un miembro, un fundador que solo lo ve y alguien de fuera.
  expect([await rename(guest), await rename(bea), await rename(founder), await rename(ana, 'fundadores'), await rename(await login('Mar'))]).toEqual([401, 403, 403, 403, 404]);
  expect([await rename(ana, gid, '  '), await name()]).toEqual([400, 'Cuadrilla']);
  expect([await rename(ana, gid, ' La cuadrilla '), await name()]).toEqual([204, 'La cuadrilla']);
  expect(await rename(founder, 'fundadores')).toBe(403);
  expect(await rename(owner, 'fundadores')).toBe(204);
});

// ── Acceso con Google simulado ──────────────────────────────────────────────
afterEach(() => { vi.unstubAllGlobals(); });
const GOOGLE = { GOOGLE_CLIENT_ID: 'cliente', GOOGLE_CLIENT_SECRET: 'secreto' };
/** Va a Google y vuelve. `claims` y `back` alteran lo que respondería Google. */
const google = async (o: { claims?: object; state?: string; to?: string } = {}) => {
  const env = { DB: db, ...GOOGLE };
  const out = await app.request(`${ORIGIN}/auth/google?return=${encodeURIComponent(o.to ?? '/grupo')}`, {}, env);
  const ask = new URL(out.headers.get('location')!).searchParams;
  const flow = out.headers.get('set-cookie')!.split(';')[0]!;
  const sent: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    sent.push(init.body as URLSearchParams);
    const claims = { iss: 'https://accounts.google.com', aud: 'cliente', exp: Date.now() / 1000 + 60, nonce: ask.get('nonce'), email_verified: true, sub: 'g-1', email: 'nora@example.com', given_name: 'Nora', ...o.claims };
    return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` });
  });
  const r = await app.request(`${ORIGIN}/auth/callback?code=c&state=${o.state ?? ask.get('state')}`, { headers: { cookie: flow } }, env);
  const session = r.headers.getSetCookie().find((c) => c.startsWith('__Host-session='))?.split(';')[0];
  return { ask, sent, session, to: new URL(r.headers.get('location')!, ORIGIN).href };
};

test('entrar con Google crea la cuenta, abre sesión y vuelve a donde se estaba', async () => {
  const r = await google();
  expect(r.to).toBe(`${ORIGIN}/grupo`);
  expect((await client(r.session)<Me>('GET', '/api/me')).body.user).toMatchObject({ name: 'Nora', email: 'nora@example.com' });
  expect(r.ask.get('code_challenge')).toBe(await sha256(r.sent[0]!.get('code_verifier')!));
});

test('no se abre sesión si la respuesta de Google no es la de esta petición', async () => {
  for (const o of [{ state: 'otro' }, ...[{ nonce: 'otro' }, { nonce: undefined }, { aud: 'otra' }, { iss: 'https://otro.example' }, { exp: Date.now() / 1000 - 60 }, { email_verified: false }].map((claims) => ({ claims }))]) {
    const r = await google(o);
    expect(r.session, JSON.stringify(o)).toBeUndefined();
    expect(r.to).toBe(`${ORIGIN}/?error=login`);
  }
});

test('después de entrar nunca se sale de la app', async () => {
  for (const to of ['https://otro.example', '//otro.example', '/\\otro.example', '/\t/otro.example', '\t//otro.example', '/.//otro.example', 'javascript:alert(1)', 'http://']) {
    expect(new URL((await google({ to })).to).origin, JSON.stringify(to)).toBe(ORIGIN);
    const dev = await guest('GET', `/auth/dev?name=Eva&return=${encodeURIComponent(to)}`);
    expect(new URL(dev.res.headers.get('location')!, ORIGIN).origin, JSON.stringify(to)).toBe(ORIGIN);
  }
  expect((await google({ to: '/visita/g/v?x=1' })).to).toBe(`${ORIGIN}/visita/g/v?x=1`);
});

test('una sesión caducada no vale', async () => {
  expect((await ana<Me>('GET', '/api/me')).body.user).not.toBeNull();
  await db.prepare('UPDATE sessions SET expires_at = ?').bind(Date.now() - 1).run();
  expect((await ana<Me>('GET', '/api/me')).body.user).toBeNull();
  expect((await ana('POST', '/api/groups', { name: 'x' })).status).toBe(401);
});

// ── Permisos ────────────────────────────────────────────────────────────────
test('la sesión se renueva con el uso, como mucho una vez al día', async () => {
  const ends = () => db.prepare("SELECT expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.name = 'Ana'").first<number>('expires_at');
  const DAY = 86_400_000, first = (await ends())!;
  expect((await ana('GET', '/api/me')).res.headers.get('set-cookie')).toBeNull();
  expect(await ends()).toBe(first);
  await db.prepare('UPDATE sessions SET expires_at = ?').bind(Date.now() + 5 * DAY).run();
  expect((await ana('GET', '/api/me')).res.headers.get('set-cookie')).toMatch(/^__Host-session=.*Max-Age=15552000.*HttpOnly; Secure; SameSite=Lax/);
  expect(await ends()).toBeGreaterThan(Date.now() + 179 * DAY);
  // Al cerrarla no revive, y una caducada no se renueva.
  await db.prepare('UPDATE sessions SET expires_at = ?').bind(Date.now() + 5 * DAY).run();
  expect((await ana('POST', '/api/logout')).res.headers.get('set-cookie')).toMatch(/^__Host-session=; Max-Age=0/);
  expect((await ana<Me>('GET', '/api/me')).body.user).toBeNull();
  await db.prepare('UPDATE sessions SET expires_at = 1').run();
  expect((await bea('GET', '/api/me')).res.headers.get('set-cookie')).toBeNull();
});

test('un precio importado con más de dos decimales se redondea, sea la copia de la v3 o de esta app', async () => {
  const old = { id: 'e1', date: 1_600_000_000_000, restaurantName: 'Uno', category: 'Bar', city: 'Lugo', country: 'España', diners: ['p1'], mains: [{ id: 'a', name: 'A', scores: { p1: 9 } }], pricePerPerson: 23.4567 };
  await owner('POST', '/api/groups/fundadores/import', { people: [{ id: 'p1', name: 'p1' }], visits: [old, visit(['p1'], 'e2', { pricePerPerson: 33.333333 })] });
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits.map((v) => [v.id, v.pricePerPerson]).sort()).toEqual([['e1', 23.46], ['e2', 33.33]]);
});

test('una invitación caducada no vale', async () => {
  const { gid } = await newGroup(ana);
  const token = await link(ana, gid);
  await db.prepare('UPDATE invites SET expires_at = ? WHERE group_id = ?').bind(Date.now() - 1, gid).run();
  expect((await bea('GET', `/api/invites/${token}`)).status).toBe(410);
  expect((await bea('POST', `/api/invites/${token}`, {})).status).toBe(410);
  expect((await bea('GET', `/api/groups/${gid}`)).status).toBe(404);
});

test('la papelera es de los miembros, y cada uno restaura lo suyo', async () => {
  const v = visit(['p1']);
  await save(owner, 'fundadores', v);
  await owner('DELETE', `/api/groups/fundadores/visits/${v.id}`);
  const restore = (who: Client) => who('POST', `/api/groups/fundadores/visits/${v.id}/restore`);
  expect((await guest('GET', '/api/groups/fundadores/trash')).status).toBe(401);
  expect((await ana('GET', '/api/groups/fundadores/trash')).status).toBe(403);
  expect((await founder<Visit[]>('GET', '/api/groups/fundadores/trash')).body).toEqual([]);
  expect((await guest('POST', `/api/groups/fundadores/visits/${v.id}/restore`)).status).toBe(401);
  expect((await ana('POST', `/api/groups/fundadores/visits/${v.id}/restore`)).status).toBe(403);
  expect((await restore(founder)).status).toBe(403);
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits).toHaveLength(0);
  expect((await restore(owner)).status).toBe(204);
});

test('solo quien administra cambia el nombre de un comensal', async () => {
  const rename = (who: Client) => who('PATCH', '/api/groups/fundadores/people/p3', { name: 'Nuevo' });
  for (const [who, status] of [[guest, 401], [ana, 403], [founder, 403], [owner, 204]] as const) expect((await rename(who)).status).toBe(status);
});

// ── Comensales e invitaciones ───────────────────────────────────────────────
test('no hay dos comensales que solo se distingan por las mayúsculas, tampoco al unirse', async () => {
  const add = (name: string) => owner('POST', '/api/groups/fundadores/people', { id: crypto.randomUUID(), name });
  expect((await add('Ángel')).status).toBe(201);
  expect((await add('ángel')).status).toBe(409);
  expect((await add('A\u0301NGEL')).status).toBe(409);
  expect((await owner('PATCH', '/api/groups/fundadores/people/p3', { name: 'ÁNGEL' })).status).toBe(409);
  expect((await owner('PATCH', '/api/groups/fundadores/people/p3', { name: 'P3' })).status).toBe(204);
  const { gid } = await newGroup(ana);
  await ana('POST', `/api/groups/${gid}/people`, { id: crypto.randomUUID(), name: 'Bea' });
  const token = await link(ana, gid), names = async () => (await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.map((p) => p.name);
  const join = await bea('POST', `/api/invites/${token}`, {});
  expect([join.status, join.body.error]).toEqual([409, 'Ya hay alguien que se llama Bea en el grupo. Elígelo si eres tú, o entra con otro nombre']);
  expect((await bea('POST', `/api/invites/${token}`, { name: 'BÉA' })).status).toBe(409);
  expect(await names()).toEqual(['Ana', 'Bea']);
  expect((await bea('POST', `/api/invites/${token}`, { name: 'Bea G.' })).status).toBe(200);
  expect(await names()).toEqual(['Ana', 'Bea', 'Bea G.']);
  // A la vez tampoco: ni al añadir, ni al cambiar el nombre, ni al unirse.
  const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
  for (const id of [first, second]) await ana('POST', `/api/groups/${gid}/people`, { id, name: id.slice(0, 8) });
  await Promise.all([first, second].map((id) => ana('PATCH', `/api/groups/${gid}/people/${id}`, { name: 'Leo' })));
  await Promise.all([0, 1, 2].map(() => ana('POST', `/api/groups/${gid}/people`, { id: crypto.randomUUID(), name: 'Zoe' })));
  await Promise.all([owner, founder].map((who) => who('POST', `/api/invites/${token}`, { name: 'Sam' })));
  // Con nombres distintos entran todos: que el grupo cambie mientras tanto no es un error.
  const crowd = await Promise.all(['Mar', 'Luz', 'Sol', 'Paz'].map(async (n) => (await login(n))('POST', `/api/invites/${token}`, {})));
  expect(crowd.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  for (const name of ['Leo', 'Zoe', 'Sam']) expect([name, (await names()).filter((n) => n === name).length]).toEqual([name, 1]);
});

test('si no se puede usar una invitación personal, no se gasta', async () => {
  const token = await invite('member', 'p3');
  const use = () => ana('POST', `/api/invites/${token}`, {});
  await owner('PUT', '/api/groups/fundadores/people/p3/active', { active: false });
  const hidden = await use();
  expect(hidden.status).toBe(409);
  expect(hidden.body.error).toMatch(/oculta/);
  await owner('PUT', '/api/groups/fundadores/people/p3/active', { active: true });
  // Un fallo a mitad (aquí, un vínculo que ya existía) lo deshace todo.
  const { user } = (await ana<Me>('GET', '/api/me')).body;
  await db.prepare("INSERT INTO people (id, group_id, name, user_id, created_at) VALUES ('px', 'fundadores', 'x', ?, 1)").bind(user!.id).run();
  expect((await use()).status).toBe(500);
  expect(await db.prepare("SELECT used_at FROM invites WHERE person_id = 'p3'").first('used_at')).toBeNull();
  await db.prepare("DELETE FROM people WHERE id = 'px'").run();
  expect((await Promise.all([use(), use()])).map((r) => r.status)).toEqual([200, 200]);
  expect((await ana<GroupData>('GET', '/api/groups/fundadores')).body.group.role).toBe('member');
  expect((await bea('POST', `/api/invites/${token}`, {})).status).toBe(410);
});

test('dos personas que abren a la vez la misma invitación personal: solo entra una', async () => {
  const token = await invite('member', 'p3');
  const r = await Promise.all([ana, bea].map((who) => who('POST', `/api/invites/${token}`, {})));
  expect(r.filter((x) => x.status === 200)).toHaveLength(1);
  expect(await db.prepare("SELECT count(*) AS n FROM memberships WHERE group_id = 'fundadores'").first('n')).toBe(3);
});

// ── Importar y mensajes ─────────────────────────────────────────────────────
test('dos comensales con el mismo nombre en la copia siguen siendo dos', async () => {
  const { gid, me } = await newGroup(ana);
  const copy = { people: [{ id: 'x1', name: 'Ana' }, { id: 'x2', name: 'ana' }], visits: [visit(['x1', 'x2'], 'doble')] };
  expect((await ana('POST', `/api/groups/${gid}/import`, copy)).body).toEqual({ people: 1, visits: 1 });
  const [v] = (await ana<GroupData>('GET', `/api/groups/${gid}`)).body.visits;
  expect(v!.diners).toEqual([me, 'x2']);
  expect((await save(ana, gid, { ...visit([me, 'x2'], 'doble'), note: 'editada' }, 1)).status).toBe(200);
  expect((await ana('POST', `/api/groups/${gid}/import`, copy)).body).toEqual({ people: 0, visits: 0 });
});

test('si una visita de la copia no vale, se dice cuál y no se importa nada', async () => {
  const old = (id: string, restaurantName: string, o: object = {}) => ({ id, date: 1_600_000_000_000, restaurantName, category: 'Bar', city: 'Lugo', country: 'España', diners: ['p1'], mains: [{ id: 'a', name: 'A', scores: { p1: 9 } }], ...o });
  const r = await owner('POST', '/api/groups/fundadores/import', { people: [{ id: 'p1', name: 'p1' }], visits: [old('o1', 'Buena'), old('o2', 'Casa Coja', { city: undefined }), old('o3', 'Otra', { country: '' }), old('o4', 'Rota', { mains: undefined })] });
  expect(r.status).toBe(400);
  expect(r.body.error).toBe('No se ha importado nada. «Casa Coja»: Falta la ciudad. «Otra»: Falta el país. «Rota»: Revisa los principales');
  expect((await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits).toEqual([]);
});

test('los datos mal formados dan 400 y se explican en español', async () => {
  const error = async (o: object) => (await save(owner, 'fundadores', visit(['p1'], undefined, o))).body.error;
  expect(await error({ restaurant: ' ' })).toBe('Falta el nombre del restaurante');
  expect(await error({ visitedAt: -1 })).toBe('Revisa la fecha');
  expect(await error({ pricePerPerson: 1e9 })).toBe('Revisa el precio por persona');
  expect(await error({ starters: [{ id: 'x', name: 'x', scores: { p1: 11 }, skipped: [] }] })).toBe('Revisa los entrantes');
  expect(await error({ diners: ['p1', 'p1'] })).toBe('Hay comensales repetidos');
  expect((await owner('PATCH', '/api/me', { name: '' })).body.error).toBe('Escribe un nombre');
  expect((await owner('PATCH', '/api/me', {})).body.error).toBe('Falta el nombre');
  const cookie = (await client()('GET', '/auth/dev?name=Owner')).res.headers.get('set-cookie')!.split(';')[0]!;
  for (const [method, path] of [['PATCH', '/api/me'], ['POST', '/api/groups'], ['POST', '/api/groups/fundadores/people'], ['PUT', '/api/groups/fundadores/visits/x'], ['POST', '/api/groups/fundadores/import']] as const) {
    const r = await app.request(ORIGIN + path, { method, headers: { origin: ORIGIN, cookie }, body: '{mal' }, { DB: db, DEV_LOGIN: '1' });
    expect([path, r.status]).toEqual([path, 400]);
  }
});

test('expulsar quita el acceso, conserva las notas y no deja volver con un enlace antiguo', async () => {
  const { gid, me } = await newGroup(ana);
  const token = await link(ana, gid);
  await bea('POST', `/api/invites/${token}`, {});
  const pid = (await bea<GroupData>('GET', `/api/groups/${gid}`)).body.people.find((p) => p.isMe)!.id;
  const v = visit([me, pid]);
  await save(bea, gid, v);
  const spare = await link(bea, gid);
  const expel = (who: Client, id: string) => who('POST', `/api/groups/${gid}/people/${id}/expel`);

  expect((await expel(bea, me)).status).toBe(403);
  expect((await expel(founder, pid)).status).toBe(403);
  expect((await expel(owner, pid)).status).toBe(403);
  expect((await expel(ana, me)).status).toBe(403);
  expect((await ana('POST', `/api/groups/${gid}/people/p2/expel`)).status).toBe(404);

  expect((await expel(ana, pid)).status).toBe(204);
  expect((await bea('GET', `/api/groups/${gid}`)).status).toBe(404);
  expect((await save(bea, gid, visit([pid]))).status).toBe(404);
  for (const t of [token, spare]) expect((await bea('POST', `/api/invites/${t}`, {})).status).toBe(410);
  const { body } = await ana<GroupData>('GET', `/api/groups/${gid}`);
  expect(body.visits[0]).toMatchObject({ id: v.id, score: 8, diners: [me, pid] });
  expect(body.people.find((p) => p.id === pid)).toMatchObject({ linked: false, active: true });
  expect((await expel(ana, pid)).status).toBe(204);

  // Con una invitación nueva recupera su sitio.
  expect((await bea('POST', `/api/invites/${await link(ana, gid)}`, { personId: pid })).status).toBe(200);
  expect((await bea<GroupData>('GET', `/api/groups/${gid}`)).body.visits[0]!.canEdit).toBe(true);
});

test('en el grupo público, a quien se expulsa sigue viéndolo pero no puntúa ni ve otros grupos', async () => {
  const { gid } = await newGroup(ana);
  expect((await founder('GET', `/api/groups/${gid}`)).status).toBe(200);
  expect((await owner('POST', '/api/groups/fundadores/people/p2/expel')).status).toBe(204);
  expect((await founder<GroupData>('GET', '/api/groups/fundadores')).body.group.role).toBe('guest');
  expect((await save(founder, 'fundadores', visit(['p1']))).status).toBe(403);
  expect((await founder('GET', `/api/groups/${gid}`)).status).toBe(404);
  expect((await founder('POST', '/api/invites/t-p2', {})).status).toBe(410);
});

test('anular invitaciones: solo quien administra, solo en su grupo y sin afectar a quien ya entró', async () => {
  const { gid } = await newGroup(ana), { gid: other } = await newGroup(owner);
  const token = await link(ana, gid), elsewhere = await link(owner, other), personal = await invite('member', 'p3');
  await bea('POST', `/api/invites/${token}`, {});
  for (const who of [bea, founder, guest]) expect([401, 403]).toContain((await who('DELETE', `/api/groups/${gid}/invites`)).status);
  expect((await guest('GET', `/api/invites/${token}`)).status).toBe(200);
  expect((await ana('DELETE', `/api/groups/${gid}/invites`)).status).toBe(204);
  expect((await guest('GET', `/api/invites/${token}`)).status).toBe(410);
  expect((await founder('POST', `/api/invites/${token}`, {})).status).toBe(410);
  expect((await bea('GET', `/api/groups/${gid}`)).status).toBe(200);
  for (const t of [elsewhere, personal]) expect((await guest('GET', `/api/invites/${t}`)).status).toBe(200);
  // La personal ya usada sigue sirviendo a quien entró con ella para abrirla en otro navegador.
  expect((await owner('DELETE', '/api/groups/fundadores/invites')).status).toBe(204);
  expect((await guest('GET', `/api/invites/${personal}`)).status).toBe(410);
  expect((await founder<InviteInfo>('GET', '/api/invites/t-p2')).body.alreadyMember).toBe(true);
});

test('si la invitación se anula mientras se acepta, no se entra y se dice que ya no vale', async () => {
  const { gid } = await newGroup(ana);
  const pid = crypto.randomUUID();
  await ana('POST', `/api/groups/${gid}/people`, { id: pid, name: 'Zoe' });
  const real = db;
  // Se anula después de leerla y justo antes de escribir.
  const during = async (f: () => Promise<{ status: number; body: any }>) => {
    let pending = true;
    db = new Proxy(real, { get: (t, k) => (k === 'batch' && pending ? async (s: D1PreparedStatement[]) => { pending = false; await t.prepare('DELETE FROM invites WHERE group_id = ?').bind(gid).run(); return t.batch(s); } : (t as any)[k].bind(t)) });
    try { return await f(); } finally { db = real; }
  };
  for (const body of [{}, { personId: pid }]) {
    const token = await link(ana, gid);
    const r = await during(() => bea('POST', `/api/invites/${token}`, body));
    expect([body, r.status]).toEqual([body, 410]);
    expect(r.body.error).toMatch(/^Esta invitación ya no vale/);
  }
  expect((await bea('GET', `/api/groups/${gid}`)).status).toBe(404);
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.map((p) => [p.name, p.linked])).toEqual([['Ana', true], ['Zoe', false]]);
  // Un doble toque sin elegir nombre entra una vez, sin error ni comensal repetido.
  const token = await link(ana, gid);
  expect((await Promise.all([0, 1].map(() => bea('POST', `/api/invites/${token}`, {})))).map((r) => r.status)).toEqual([200, 200]);
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.map((p) => p.name)).toEqual(['Ana', 'Bea', 'Zoe']);
});

test('a quien se expulsa, un grupo ajeno y uno inexistente le responden exactamente igual', async () => {
  const { gid } = await newGroup(ana), { gid: foreign } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  const pid = (await bea<GroupData>('GET', `/api/groups/${gid}`)).body.people.find((p) => p.isMe)!.id;
  await ana('POST', `/api/groups/${gid}/people/${pid}/expel`);
  for (const g of [gid, foreign, 'no-existe']) for (const r of [await bea('GET', `/api/groups/${g}`), await save(bea, g, visit([pid])), await guest('GET', `/api/groups/${g}`)]) {
    expect([r.status, r.body]).toEqual([404, { error: 'Ese grupo no existe o ya no estás en él' }]);
  }
});

// ── El móvil contra el servidor real: una edición cuya respuesta se pierde ──
type Input = ReturnType<typeof visit>;
/** El móvil de Ana edita dos veces la visita. `arrives`: la primera subida llega aunque se pierda la respuesta. `meanwhile`: lo que pasa antes de volver a tener red. */
const editTwice = async (arrives: boolean, meanwhile: (o: { gid: string; v: Input; first: Input; other: Client }) => Promise<unknown>) => {
  const { gid, me } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  // Bea administra, así que puede cambiar la visita de Ana.
  await db.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = ?").bind(gid).run();
  const v = visit([me]), first = { ...v, note: 'Primera' }, second = { ...v, note: 'Segunda' };
  await save(ana, gid, v);
  const base = (await save(ana, gid, { ...v, note: 'Con historia' }, 1)).body.version;

  let net: 'ok' | 'lost' | 'down' = 'ok';
  const disk = new Map<string, string>();
  vi.stubGlobal('localStorage', { get length() { return disk.size; }, key: (i: number) => [...disk.keys()][i] ?? null, getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, x: string) => disk.set(k, x), removeItem: (k: string) => disk.delete(k) });
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (net === 'down') throw new TypeError('sin red');
    const r = await ana(init.method!, path, init.body ? JSON.parse(init.body as string) : undefined);
    if (net === 'lost' && init.method === 'PUT') throw new TypeError('respuesta perdida');
    return Response.json(r.body, { status: r.status });
  });
  vi.resetModules();
  const phone = await import('../src/store.ts');
  await phone.sync();
  net = arrives ? 'lost' : 'down';
  phone.saveVisit(gid, first, base); await phone.sync();
  net = 'down';
  phone.saveVisit(gid, second, base); await phone.sync();
  await meanwhile({ gid, v, first, other: bea });
  net = 'ok';
  await phone.sync();
  const row = await db.prepare('SELECT data, version FROM visits WHERE id = ?').bind(v.id).first<{ data: string; version: number }>();
  return { base, version: row!.version, note: JSON.parse(row!.data).note, pending: phone.get().pending.map((p) => [p.status, p.visit.note]) };
};

const binned = async ({ gid, v, other }: { gid: string; v: Input; other: Client }) => { await other('DELETE', `/api/groups/${gid}/visits/${v.id}`); await other('POST', `/api/groups/${gid}/visits/${v.id}/restore`); };
test.each([[true, 6], [false, 5]])('pasar por la papelera y volver sin cambios no es un conflicto (mi subida había entrado: %s)', async (arrives, version) => {
  expect(await editTwice(arrives, binned)).toEqual({ base: 2, version, note: 'Segunda', pending: [] });
});

test('volver a editar una visita tras perderse la respuesta la sube sin avisar de un conflicto', async () => {
  const r = await editTwice(true, async () => {});
  expect(r).toEqual({ base: 2, version: 4, note: 'Segunda', pending: [] });
});

test.each<[string, boolean, number, (o: { gid: string; v: Input; first: Input; other: Client }) => Promise<unknown>]>([
  ['lo cambia después de mi subida', true, 409, ({ gid, first, other }) => save(other, gid, { ...first, note: 'Ajena' }, 3)],
  ['lo cambia y lo deja como estaba', true, 409, async ({ gid, first, other }) => { await save(other, gid, { ...first, note: 'Ajena' }, 3); await save(other, gid, first, 4); }],
  ['lo cambia sin que mi subida llegara', false, 409, ({ gid, v, other }) => save(other, gid, { ...v, note: 'Ajena' }, 2)],
  ['guarda justo lo mismo que yo, sin que mi subida llegara', false, 409, ({ gid, first, other }) => save(other, gid, first, 2)],
  ['la manda a la papelera', true, 410, ({ gid, v, other }) => other('DELETE', `/api/groups/${gid}/visits/${v.id}`)],
  ['la manda a la papelera sin que mi subida llegara', false, 410, ({ gid, v, other }) => other('DELETE', `/api/groups/${gid}/visits/${v.id}`)],
  ['la cambia, la borra y la restaura', true, 409, async (o) => { await save(o.other, o.gid, { ...o.first, note: 'Ajena' }, 3); await binned(o); }],
  ['la borra, la restaura y la cambia', false, 409, async (o) => { await binned(o); await save(o.other, o.gid, { ...o.v, note: 'Ajena' }, 4); }],
])('si otra persona %s, se avisa siempre y no se pisa nada', async (_, arrives, status, meanwhile) => {
  let before = '';
  const r = await editTwice(arrives, async (o) => { await meanwhile(o); before = JSON.stringify(await db.prepare('SELECT * FROM visits WHERE id = ?').bind(o.v.id).first()); });
  expect(r.pending).toEqual([[status, 'Segunda']]);
  expect(before).toContain(`"version":${r.version}`);
  expect(r.note).not.toBe('Segunda');
});

test('si mi subida ya entró, que otra persona la cambie o la borre después no es un conflicto', async () => {
  const { gid, me } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  await db.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = ?").bind(gid).run();
  const v = visit([me]), edited = { ...v, note: 'Mía' };
  await save(ana, gid, v);
  await save(bea, gid, { ...v, note: 'Ajena' }, 1);
  // La creación se repite: ya está, y responde con lo que hay ahora.
  expect(await save(ana, gid, v)).toMatchObject({ status: 200, body: { note: 'Ajena', version: 2, landed: true } });
  // Lo mismo con una edición.
  await save(ana, gid, edited, 2);
  await save(bea, gid, { ...v, note: 'Otra' }, 3);
  expect(await save(ana, gid, edited, 2)).toMatchObject({ status: 200, body: { note: 'Otra', version: 4, landed: true } });
  // Algo que no llegó a entrar, o que envía otra cuenta, sí choca.
  expect((await save(ana, gid, { ...v, note: 'Nunca entró' }, 2)).status).toBe(409);
  expect((await save(bea, gid, edited, 2)).status).toBe(409);
  await bea('DELETE', `/api/groups/${gid}/visits/${v.id}`);
  expect(await save(ana, gid, edited, 2)).toMatchObject({ status: 200, body: { landed: true, deleted: true } });
  expect((await save(ana, gid, { ...v, note: 'Nunca entró' }, 2)).status).toBe(410);
  // Editar algo que ya no existe no lo vuelve a crear.
  expect((await save(ana, gid, visit([me]), 3)).status).toBe(410);
});

test('las ciudades se buscan por prefijo y lo escrito a mano se guarda con el nombre de la lista', async () => {
  const rows = [['Turín', '', 'Italia', 'torino', 'turin'], ['Turis', 'Valencia', 'España', 'torino falso']];
  await db.batch([['tor', rows], ['mux', [['Muxía', 'A Coruña', 'España', 'mugia']]], ['qua', [['Quart', 'Girona', 'España'], ['Quart de Poblet', 'Valencia', 'España']]]]
    .map(([p, r]) => db.prepare('INSERT OR REPLACE INTO cities (prefix, rows) VALUES (?, ?)').bind(p as string, JSON.stringify(r))));
  expect((await guest('GET', '/api/cities?q=Torino')).body[0]).toEqual({ city: 'Turín', region: '', country: 'Italia' });
  expect((await guest('GET', '/api/cities?q=to')).body).toEqual([]);
  expect((await guest('GET', '/api/cities')).body).toEqual([]);
  const put = async (city: string, country: string) => { const v = visit(['p1'], undefined, { city, country }); const r = await save(owner, 'fundadores', v); expect((await save(owner, 'fundadores', v)).status).toBe(200); return [r.body.city, r.body.country, r.body.version]; };
  expect(await put('torino', 'italia')).toEqual(['Turín', 'Italia', 1]);
  expect(await put('MUXIA', 'España')).toEqual(['Muxía', 'España', 1]);
  // Otro país, un nombre a medias o algo que no está se respetan.
  expect(await put('Torino', 'Argentina')).toEqual(['Torino', 'Argentina', 1]);
  expect(await put('Quart de Pob', 'España')).toEqual(['Quart de Pob', 'España', 1]);
  expect(await put('Menorca', 'España')).toEqual(['Menorca', 'España', 1]);
  // Importar una copia, de la v3 o de esta app, hace lo mismo.
  const old = (id: string, city: string, country: string) => ({ id, date: 1_600_000_000_000, restaurantName: id, category: 'Bar', city, country, diners: ['p1'], mains: [{ id: 'a', name: 'A', scores: { p1: 9 } }] });
  const copy = { people: [{ id: 'p1', name: 'p1' }], visits: [old('i1', 'MUXIA', 'España'), old('i2', 'TORINO', 'Italia'), old('i3', 'Lejos', 'España'), visit(['p1'], 'i4', { city: 'muxia' }), old('i5', 'O', 'España')] };
  expect((await owner('POST', '/api/groups/fundadores/import', copy)).body).toEqual({ people: 0, visits: 5 });
  const { visits } = (await guest<GroupData>('GET', '/api/groups/fundadores')).body;
  expect(copy.visits.map((v) => visits.find((x) => x.id === v.id)!.city)).toEqual(['Muxía', 'Turín', 'Lejos', 'Muxía', 'O']);
});

/** Una visita como la deja el script, que no conoce la tabla de ciudades: la ciudad está como se escribió. */
const copied = (id: string, restaurant: string, city: string, country = 'España') => db.prepare("INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, score, data, created_at, updated_at, version) VALUES (?, 'fundadores', ?, 'Bar', ?, ?, 1, 8, ?, 1, 1, 7)")
  .bind(id, restaurant, city, country, JSON.stringify({ diners: ['p1'], mainShared: false, starters: [], mains: [], desserts: [], adjustments: {}, pricePerPerson: null, note: '' }));
const cityTable = (...rows: [string, unknown[]][]) => db.batch(rows.map(([p, r]) => db.prepare('INSERT OR REPLACE INTO cities (prefix, rows) VALUES (?, ?)').bind(p, JSON.stringify(r))));
const all = async () => (await guest<GroupData>('GET', '/api/groups/fundadores')).body.visits;
/** Hace `other` justo antes de que `f` escriba. */
const amid = async <T,>(other: () => Promise<unknown>, f: () => Promise<T>) => {
  const real = db;
  db = new Proxy(real, { get: (t, k) => (k === 'batch' ? async (s: D1PreparedStatement[]) => { db = real; await other(); return t.batch(s); } : (t as any)[k].bind(t)) });
  try { return await f(); } finally { db = real; }
};
/** Lo que hay guardado, tal cual. */
const stored = async () => Object.fromEntries((await db.prepare('SELECT id, city, country, version FROM visits').all<{ id: string; city: string; country: string; version: number }>()).results.map(({ id, ...r }) => [id, r]));

test('la ciudad se enseña siempre con el nombre de la lista, y guardar una visita no toca las demás', async () => {
  await cityTable(['vil', [['Villar del Río', 'Soria', 'España', 'villar', 'villar del rio soria', '~villarejo']]], ['tor', [['Turín', '', 'Italia', 'torino']]]);
  await db.batch([...['a1', 'a2'].map((id) => copied(id, 'Casa Uno', 'Villar')), copied('x1', 'Casa Uno', 'Villarejo'), copied('x2', 'Casa Uno', 'Villar', 'Italia'), copied('t1', 'Trattoria', 'Torino', 'Italia')]);
  const cities = async () => Object.fromEntries((await all()).map((v) => [v.id, v.city]));
  const edit = (id: string, restaurant: string, o: object, base = 7) => save(owner, 'fundadores', visit(['p1'], id, { restaurant, ...o }), base);
  // Lo dudoso y lo de otro país siguen siendo otro sitio.
  expect(await cities()).toEqual({ a1: 'Villar del Río', a2: 'Villar del Río', x1: 'Villarejo', x2: 'Villar', t1: 'Turín' });
  const before = await stored();
  for (const city of ['Villar', 'Villar del Río']) for (const status of [201, 200]) expect((await save(owner, 'fundadores', visit(['p1'], `n-${city}`, { restaurant: 'Casa Uno', city })))).toMatchObject({ status, body: { city: 'Villar del Río', version: 1 } });
  // Con el nombre que ya se veía o con el de antes, editar no cambia la ciudad; repetirlo no choca aunque después la toque otra persona.
  for (const _ of [1, 2]) expect((await edit('a1', 'Casa Uno', { city: 'Villar del Río' })).body).toMatchObject({ city: 'Villar del Río', version: 8 });
  expect((await edit('a2', 'Casa Uno', { city: 'Villar' })).body).toMatchObject({ city: 'Villar del Río', version: 8 });
  expect((await edit('a1', 'Casa Uno', { city: 'Villar del Río', note: 'Después' }, 8)).body.version).toBe(9);
  expect((await edit('a1', 'Casa Uno', { city: 'Villar del Río' })).body).toMatchObject({ landed: true, version: 9 });
  // Una edición rechazada no cambia nada.
  expect((await edit('a2', 'Casa Uno', { city: 'Villar del Río', note: 'Tarde' }, 3)).status).toBe(409);
  const after = await stored();
  for (const id of ['x1', 'x2', 't1']) expect(after[id]).toEqual(before[id]);
  expect(after.a2).toEqual({ city: 'Villar', country: 'España', version: 8 });
  // En la papelera, igual.
  await owner('DELETE', '/api/groups/fundadores/visits/t1');
  expect((await owner<Visit[]>('GET', '/api/groups/fundadores/trash')).body.map((v) => v.city)).toEqual(['Turín']);
  await owner('POST', '/api/groups/fundadores/visits/t1/restore');
  expect((await cities()).t1).toBe('Turín');
});

test('una ciudad con sus dos nombres se ve, se agrupa y se busca como la de la lista, sin cambiar lo guardado', async () => {
  // Como en la tabla de verdad: cada prefijo solo trae los nombres que empiezan por él.
  await cityTable(['elc', [['Elche', 'Alicante', 'España'], ['Elche de la Sierra', 'Albacete', 'España']]], ['elx', [['Elche', 'Alicante', 'España', 'elx']]], ['san', [['San Pedro', 'Murcia', 'España']]], ['a co', [['A Coruña', 'A Coruña', 'España']]]);
  await db.batch([copied('c1', 'Casa Dos', 'A Coruña'), copied('c2', 'Casa Dos', 'Coruña, A')]);
  expect((await all()).map((v) => v.city)).toEqual(['A Coruña', 'A Coruña']);
  expect((await guest('GET', `/api/cities?q=${encodeURIComponent('Coruña, A')}`)).body[0]?.city).toBe('A Coruña');
  await db.batch([db.prepare("DELETE FROM visits WHERE id IN ('c1', 'c2')")]);
  const forms = ['Elche', 'Elche/Elx', 'Elx / Elche', 'Elche (Elx)', 'Elche - Elx', 'Elx-Elche'];
  await db.batch(forms.map((city, i) => copied(`e${i}`, 'Casa Uno', city)));
  const before = await stored();
  expect((await all()).map((v) => v.city)).toEqual(forms.map(() => 'Elche'));
  expect(places(await all())).toHaveLength(1);
  expect(await stored()).toEqual(before);
  for (const q of ['elche/elx', 'Elx (Elche)', 'Elx - Elche']) expect([q, (await guest('GET', `/api/cities?q=${encodeURIComponent(q)}`)).body[0]?.city]).toEqual([q, 'Elche']);
  expect((await save(owner, 'fundadores', visit(['p1'], undefined, { city: 'Elche/San Pedro' }))).body.city).toBe('Elche/San Pedro');
});

test('una ciudad que no está en la lista: corregirla vale, y una edición atrasada de otra visita no la deshace', async () => {
  await db.batch([copied('l1', 'Casa Uno', 'VILA-LEJOS'), copied('l2', 'Casa Uno', 'VILA-LEJOS')]);
  const edit = (id: string, city: string, o: object = {}, base = 7) => save(owner, 'fundadores', visit(['p1'], id, { restaurant: 'Casa Uno', city, ...o }), base);
  expect((await edit('l1', 'Vila Lejos')).body).toMatchObject({ city: 'Vila Lejos', version: 8 });
  expect((await edit('l2', 'VILA-LEJOS', { note: 'Atrasada' })).status).toBe(200);
  expect((await all()).map((v) => `${v.id} ${v.city}`).sort()).toEqual(['l1 Vila Lejos', 'l2 VILA-LEJOS']);
  // Escritas de dos formas, siguen siendo un solo restaurante.
  expect(places(await all())).toHaveLength(1);
  // Solo cambiar cómo está escrita también se guarda.
  expect((await edit('l1', 'Vila-Lejos', {}, 8)).body).toMatchObject({ city: 'Vila-Lejos', version: 9 });
  // Aunque se perdiera la respuesta de la edición anterior: choca y, al repetir aquella, el móvil sabe que era suya y sube esta encima.
  for (const country of ['España', 'Narnía']) {
    const id = `t-${country}`;
    await copied(id, 'Casa Dos', 'Aldea', country).run();
    const send = (city: string, base: number, land = country) => edit(id, city, { restaurant: 'Casa Dos', country: land }, base);
    expect((await send('Aldea Fría', 7)).body.version).toBe(8);
    for (const [city, land] of [['aldea fria', country], ['Aldea-Fría', country], ...(country === 'España' ? [] : [['Aldea Fría', 'Narnia']])] as const) expect([city, (await send(city, 7, land)).status]).toEqual([city, 409]);
    expect(await send('Aldea Fría', 7)).toMatchObject({ status: 200, body: { version: 8, mine: true } });
    expect((await send('Aldea Fria', 8)).body).toMatchObject({ city: 'Aldea Fria', version: 9 });
    // Tampoco se da por subida si después ha habido otra versión.
    expect((await send('ALDEA FRIA', 7)).status).toBe(409);
    expect(await send('Aldea Fría', 7)).toMatchObject({ status: 200, body: { version: 9, landed: true } });
  }
});

test('con operaciones al azar y a la vez, cada restaurante queda en un sitio por ciudad, dos distintos nunca se juntan y nadie toca lo ajeno', async () => {
  await cityTable(['alt', [['Altamira', 'Soria', 'España', 'alta', 'alta mira'], ['Altamira', '', 'Italia', 'alta']]], ['bre', [['Breda', 'Girona', 'España', 'breda la vella', '~brea'], ['Brea', 'Zaragoza', 'España']]]);
  // Todas las formas de cada ciudad. La última no está en la tabla.
  const CITIES = [['Altamira', 'Alta', 'ALTA MIRA', 'alta-mira'], ['Breda', 'Breda la Vella'], ['Brea'], ['Muy Lejos', 'MUY LEJOS', 'muy-lejos']].map((f) => f.map((city) => ({ city, country: 'España' }))).concat([['Altamira', 'alta'].map((city) => ({ city, country: 'Italia' }))]);
  let seed = 7;
  const r = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); }, pick = <T,>(xs: readonly T[]) => xs[r(xs.length)]!;
  const NAMES = ['Casa Uno', 'casa  uno', 'Bar Dos'], people = [{ id: 'p1', name: 'p1' }];
  /** Lo que tiene que haber: dónde está cada visita, con qué nombre, su versión y si está en la papelera. */
  const truth = new Map<string, { at: number; name: string; version: number; bin?: boolean }>();
  await db.batch(Array.from({ length: 8 }, (_, i) => { const at = r(CITIES.length), c = pick(CITIES[at]!), name = pick(NAMES); truth.set(`s${i}`, { at, name, version: 7 }); return copied(`s${i}`, name, c.city, c.country); }));
  const check = async (what: string) => {
    const visits = await all(), forms = new Map<string, Set<string>>(), spots = new Map<string, Set<string>>();
    for (const v of visits) { const t = truth.get(v.id)!, spot = `${norm(t.name)}|${t.at}`, key = placeKey(v); forms.set(spot, (forms.get(spot) ?? new Set()).add(key)); spots.set(key, (spots.get(key) ?? new Set()).add(spot)); }
    expect([what, [...forms.values(), ...spots.values()].filter((x) => x.size > 1)]).toEqual([what, []]);
    expect([what, Object.fromEntries(visits.map((v) => [v.id, v.version]))]).toEqual([what, Object.fromEntries([...truth].filter(([, t]) => !t.bin).map(([id, t]) => [id, t.version]))]);
    return new Map(visits.map((v) => [v.id, v]));
  };
  let shown = await check('al empezar');
  for (let i = 0; i < 40; i++) {
    const before = await stored(), busy = new Set<string>();
    const ops = Array.from({ length: 1 + r(4) }, (_, n) => {
      const free = [...truth].filter(([id]) => !busy.has(id)), alive = free.filter(([, t]) => !t.bin), binned = free.filter(([, t]) => t.bin), op = r(10), at = r(CITIES.length), name = pick(NAMES), fresh = `n${i}-${n}`;
      if (op < 3 || !alive.length) {
        const v = visit(['p1'], fresh, { restaurant: name, ...pick(CITIES[at]!) });
        busy.add(fresh); truth.set(fresh, { at, name, version: 1 });
        return async () => expect([(await save(owner, 'fundadores', v)).status, (await save(owner, 'fundadores', v)).status]).toEqual([201, 200]);
      }
      if (op < 7) {
        const [id, t] = pick(alive), was = shown.get(id), keep = !!r(2), base = t.version;
        // Sin tocar la ciudad va la que se veía.
        const city = keep && was ? { city: was.city, country: was.country } : pick(CITIES[at]!), v = visit(['p1'], id, { restaurant: name, ...city, note: `${i}` });
        busy.add(id); truth.set(id, { at: keep && was ? t.at : at, name, version: base + 1 });
        return async () => {
          const [a, b] = [await save(owner, 'fundadores', v, base), await save(owner, 'fundadores', v, base)];
          expect([i, a.status, b.status, b.body.version, b.body.city]).toEqual([i, 200, 200, base + 1, a.body.city]);
          if (keep && was) expect([i, a.body.city]).toEqual([i, was.city]);
        };
      }
      if (op < 9) {
        const [id, t] = pick(op < 8 || !binned.length ? alive : binned);
        busy.add(id); truth.set(id, { ...t, bin: !t.bin, version: t.version + 1 });
        return async () => expect((await (t.bin ? owner('POST', `/api/groups/fundadores/visits/${id}/restore`) : owner('DELETE', `/api/groups/fundadores/visits/${id}`))).status).toBe(204);
      }
      const visits = [0, 1].map((k) => { const id = `${fresh}-${k}`, at = r(CITIES.length), name = pick(NAMES); busy.add(id); truth.set(id, { at, name, version: 1 }); return visit(['p1'], id, { restaurant: name, ...pick(CITIES[at]!) }); });
      return async () => expect((await owner('POST', '/api/groups/fundadores/import', { people, visits })).body.visits).toBe(2);
    });
    await Promise.all(ops.map((f) => f()));
    shown = await check(`${i}: ${[...busy]}`);
    const after = await stored();
    for (const [id, row] of Object.entries(before)) if (!busy.has(id)) expect([i, id, after[id]]).toEqual([i, id, row]);
  }
}, 60_000);

test('borrar o restaurar a la vez que entra una edición se hace, y la edición no se pierde', async () => {
  const v = visit(['p1']), path = `/api/groups/fundadores/visits/${v.id}`;
  await save(owner, 'fundadores', v);
  expect((await amid(() => save(owner, 'fundadores', { ...v, note: 'A la vez' }, 1), () => owner('DELETE', path))).status).toBe(204);
  expect(await all()).toEqual([]);
  const { body: [gone] } = await owner<Visit[]>('GET', '/api/groups/fundadores/trash');
  expect(gone).toMatchObject({ note: 'A la vez', version: 3 });
  // Dos personas a la vez: queda hecho una sola vez.
  expect((await amid(() => owner('POST', `${path}/restore`), () => owner('POST', `${path}/restore`))).status).toBe(204);
  expect(await all()).toMatchObject([{ note: 'A la vez', version: 4 }]);
  const { results } = await db.prepare('SELECT version, action FROM visit_history WHERE visit_id = ? ORDER BY version').bind(v.id).all();
  expect(results).toEqual(['create', 'update', 'delete', 'restore'].map((action, i) => ({ version: i + 1, action })));
});

test('una fecha imposible no se guarda ni se importa', async () => {
  for (const visitedAt of [9e15, 1e300, 0, 1.5]) expect(await save(owner, 'fundadores', visit(['p1'], undefined, { visitedAt }))).toMatchObject({ status: 400, body: { error: 'Revisa la fecha' } });
  expect((await owner('POST', '/api/groups/fundadores/import', { people: [{ id: 'p1', name: 'p1' }], visits: [visit(['p1'], 'f1', { restaurant: 'Casa Lejana', visitedAt: 9e15 })] })).body.error).toBe('No se ha importado nada. «Casa Lejana»: Revisa la fecha');
});

test('al importar se dice qué visitas de la copia están en la papelera, y no se tocan', async () => {
  const people = [{ id: 'p1', name: 'p1' }], visits = ['t1', 't2', 't3'].map((id) => visit(['p1'], id)), send = (who: Client, gid: string, body = visits) => who('POST', `/api/groups/${gid}/import`, { people, visits: body });
  expect((await send(owner, 'fundadores')).body).toEqual({ people: 0, visits: 3 });
  await owner('DELETE', '/api/groups/fundadores/visits/t1'); await owner('DELETE', '/api/groups/fundadores/visits/t2');
  // Repetida en la copia cuenta una vez.
  expect((await send(owner, 'fundadores', [...visits, visits[0]!])).body).toEqual({ people: 0, visits: 0, trashed: ['t1', 't2'] });
  expect((await owner('GET', '/api/groups/fundadores')).body.visits.map((v: Visit) => v.id)).toEqual(['t3']);
  // En otro grupo son otras, con su propio identificador y su propia papelera.
  const { gid } = await newGroup(ana);
  expect((await send(ana, gid)).body).toMatchObject({ visits: 3 });
  const [first] = (await ana('GET', `/api/groups/${gid}`)).body.visits;
  await ana('DELETE', `/api/groups/${gid}/visits/${first.id}`);
  expect((await send(ana, gid)).body).toEqual({ people: 0, visits: 0, trashed: [first.id] });
});

test('al importar, si falta un comensal se dice en qué visita', async () => {
  const old = { id: 'o1', date: 1_600_000_000_000, restaurantName: 'De la v3', category: 'Bar', city: 'Lugo', country: 'España', diners: ['p1', 'x'], mains: [{ id: 'a', name: 'A', scores: {} }, { id: 'b', name: 'B', scores: {} }] };
  const people = [{ id: 'p1', name: 'p1' }], send = (...visits: object[]) => owner('POST', '/api/groups/fundadores/import', { people, visits });
  expect((await send(visit(['p1'], 'o0', { restaurant: 'Bien' }), old, visit(['p1', 'x'], 'o2', { restaurant: 'Casa Coja' }))).body.error).toBe('No se ha importado nada. «De la v3»: Falta algún comensal en la copia. «Casa Coja»: Falta algún comensal en la copia');
  expect(await all()).toEqual([]);
  // Una que ya está no se vuelve a mirar.
  await owner('POST', '/api/groups/fundadores/import', { people: [...people, { id: 'x', name: 'Xan' }], visits: [visit(['p1', 'x'], 'o2')] });
  expect((await send(visit(['p1', 'x'], 'o2'))).body).toEqual({ people: 0, visits: 0 });
});

test('una copia por partes queda igual que de una vez, y comprobarla no guarda nada', async () => {
  // «ana» y «Ana» son dos personas; una ya está en el grupo con otro identificador.
  await owner('POST', '/api/groups/fundadores/people', { id: crypto.randomUUID(), name: 'Ana' });
  const people = [{ id: 'y1', name: 'Ana' }, { id: 'y2', name: 'ana' }, { id: 'y3', name: 'Leo' }], visits = Array.from({ length: 6 }, (_, i) => visit([people[i % 3]!.id, people[(i + 1) % 3]!.id], `c${i}`));
  const send = (visits: object[], check?: boolean) => owner('POST', '/api/groups/fundadores/import', { people, visits, check });
  const names = async (gid = 'fundadores') => { const { body } = await owner<GroupData>('GET', `/api/groups/${gid}`), name = new Map(body.people.map((p) => [p.id, p.name])); return body.visits.map((v) => `${v.id.slice(0, 2)} ${v.diners.map((d) => name.get(d))} ${v.score}`).sort(); };
  const before = JSON.stringify((await db.prepare('SELECT * FROM people').all()).results);
  expect((await send(visits, true)).body).toEqual({ people: 2, visits: 6 });
  expect([await all(), JSON.stringify((await db.prepare('SELECT * FROM people').all()).results)]).toEqual([[], before]);
  const parts = [visits.slice(0, 2), visits.slice(2, 4), visits.slice(4)];
  expect((await Promise.all([await send(parts[0]!), await send(parts[1]!), await send(parts[2]!)])).map((r) => r.body)).toEqual([{ people: 2, visits: 2 }, { people: 0, visits: 2 }, { people: 0, visits: 2 }]);
  const inParts = await names();
  expect((await send(visits)).body).toEqual({ people: 0, visits: 0 });
  await db.batch(['DELETE FROM visit_history', 'DELETE FROM visits', "DELETE FROM people WHERE id LIKE 'y%'"].map((q) => db.prepare(q)));
  expect((await send(visits)).body).toEqual({ people: 2, visits: 6 });
  expect(await names()).toEqual(inParts);
});

test('importar cientos de visitas cabe en las consultas del plan gratuito', async () => {
  const people = [{ id: 'p1', name: 'p1' }], visits = Array.from({ length: 300 }, (_, i) => visit(['p1'], `m${i}`, { city: `Pueblo ${i}` }));
  const real = db; let queries = 0;
  // Cuentan las consultas; un lote es una sola.
  const count = (s: any): any => new Proxy(s, { get: (t, k) => (k === 'bind' ? (...a: unknown[]) => count(t.bind(...a)) : ['first', 'all', 'run'].includes(k as string) ? (...a: unknown[]) => { queries++; return t[k](...a); } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  db = new Proxy(real, { get: (t, k) => (k === 'prepare' ? (q: string) => count(t.prepare(q)) : k === 'batch' ? () => { queries++; return Promise.resolve([]); } : (t as any)[k].bind(t)) });
  try { expect((await owner('POST', '/api/groups/fundadores/import', { people, visits })).body).toEqual({ people: 0, visits: 300 }); } finally { db = real; }
  expect(queries).toBeLessThan(15);
});

test('la misma subida varias veces a la vez se guarda una vez y las demás responden como un reintento', async () => {
  const v = visit(['p1']), six = (f: () => Promise<{ status: number; body: any }>) => Promise.all(Array.from({ length: 6 }, f));
  const rows = async () => (await db.prepare('SELECT count(*) AS n FROM visit_history WHERE visit_id = ?').bind(v.id).first<number>('n'));
  const made = await six(() => save(owner, 'fundadores', v));
  expect(made.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
  expect(new Set(made.map((r) => r.body.version))).toEqual(new Set([1]));
  expect(await rows()).toBe(1);
  // Una edición, igual.
  const changed = await six(() => save(owner, 'fundadores', { ...v, note: 'Otra' }, 1));
  expect(changed.map((r) => [r.status, r.body.version])).toEqual(Array(6).fill([200, 2]));
  expect(await rows()).toBe(2);
  // Dos ediciones distintas a la vez, no: una entra y la otra avisa.
  const clash = await Promise.all(['A', 'B'].map((note) => save(owner, 'fundadores', { ...v, note }, 2)));
  expect(clash.map((r) => r.status).sort()).toEqual([200, 409]);
  // Ni la misma copia importada dos veces a la vez.
  const copy = { people: [{ id: 'q1', name: 'Quique' }], visits: [visit(['q1'], 'copia')] };
  expect((await six(() => owner('POST', '/api/groups/fundadores/import', copy))).map((r) => r.status)).toEqual(Array(6).fill(200));
  expect((await all()).filter((x) => x.id === 'copia')).toHaveLength(1);
});

test('volver a mostrar a alguien no deja dos comensales con el mismo nombre', async () => {
  const active = (id: string, on: boolean) => owner('PUT', `/api/groups/fundadores/people/${id}/active`, { active: on });
  await active('p3', false);
  await owner('POST', '/api/groups/fundadores/people', { id: crypto.randomUUID(), name: 'P3' });
  expect((await active('p3', true)).status).toBe(409);
  await owner('PATCH', '/api/groups/fundadores/people/p3', { name: 'Otro' });
  expect((await active('p3', true)).status).toBe(204);
});

test('repetir lo que ya está hecho se da por hecho, y a quien no tiene permiso se le responde como siempre', async () => {
  const { gid } = await newGroup(ana), stranger = await login('Zoe');
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  await founder('POST', `/api/invites/${await link(ana, gid)}`, {});
  const people = async () => (await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people;
  const pid = (await people()).find((p) => p.name === 'Bea')!.id, id = crypto.randomUUID(), none = crypto.randomUUID();
  await ana('POST', `/api/groups/${gid}/people`, { id, name: 'Nadie' });
  const twice = async (who: Client, method: string, path: string, body?: object) => [(await who(method, path, body)).status, (await who(method, path, body)).status];
  // Eliminar a un comensal. Con cuenta, sigue sin poderse.
  expect(await twice(ana, 'DELETE', `/api/groups/${gid}/people/${id}`)).toEqual([204, 204]);
  expect((await ana('DELETE', `/api/groups/${gid}/people/${pid}`)).status).toBe(409);
  // Expulsar. La repetición también anula las invitaciones, como dice el aviso, y quien administra sigue a salvo.
  expect((await ana('POST', `/api/groups/${gid}/people/${pid}/expel`)).status).toBe(204);
  const token = await link(ana, gid);
  expect((await ana('POST', `/api/groups/${gid}/people/${pid}/expel`)).status).toBe(204);
  expect((await guest('GET', `/api/invites/${token}`)).status).toBe(410);
  expect((await ana('POST', `/api/groups/${gid}/people/${none}/expel`)).status).toBe(404);
  // Salir, también quien después sigue viendo el grupo por ser fundador. A quien nunca ha estado se le responde igual que si no existe.
  expect(await twice(founder, 'POST', `/api/groups/${gid}/leave`)).toEqual([204, 204]);
  for (const g of [gid, 'no-existe']) for (const who of [bea, stranger]) expect(await twice(who, 'POST', `/api/groups/${g}/leave`)).toEqual([204, 204]);
  expect((await guest('POST', `/api/groups/${gid}/leave`)).status).toBe(401);
  expect((await ana('POST', `/api/groups/${gid}/leave`)).status).toBe(400);
  expect((await people()).map((p) => [p.name, p.linked])).toEqual([['Ana', true], ['Bea', false], ['Founder', false]]);
  // Borrar el grupo: solo a quien lo administraba se le dice que ya está. Los demás no distinguen borrado, ajeno e inexistente.
  await bea('POST', `/api/invites/${await link(ana, gid)}`, { personId: pid });
  expect((await bea('DELETE', `/api/groups/${gid}`)).status).toBe(403);
  expect(await twice(ana, 'DELETE', `/api/groups/${gid}`)).toEqual([204, 204]);
  for (const who of [bea, stranger, founder]) for (const g of [gid, 'no-existe']) expect(await who('DELETE', `/api/groups/${g}`)).toMatchObject({ status: 404, body: { error: 'Ese grupo no existe o ya no estás en él' } });
  expect((await guest('DELETE', `/api/groups/${gid}`)).status).toBe(401);
  expect((await ana<Me>('GET', '/api/me')).body.groups.map((g) => g.id)).toEqual(['fundadores']);
});

test('se dice en qué grupos solo está esa persona, que son los que se borran con su cuenta', async () => {
  const { gid } = await newGroup(ana), { gid: shared } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, shared)}`, {});
  const alone = async (who: Client) => (await who<Me>('GET', '/api/me')).body.groups.filter((g) => g.alone).map((g) => g.id);
  expect(await alone(ana)).toEqual([gid]);
  for (const who of [bea, founder, owner, guest]) expect(await alone(who)).toEqual([]);
  // El de los fundadores no se borra nunca, aunque solo quede una persona.
  await founder('DELETE', '/api/me');
  expect(await alone(owner)).toEqual([]);
  await ana('DELETE', '/api/me');
  expect((await owner('GET', `/api/groups/${gid}`)).status).toBe(404);
  expect((await bea('GET', `/api/groups/${shared}`)).status).toBe(200);
});

test('al importar, lo que ya está en el grupo se salta aunque venga estropeado; una visita nueva que no vale, no', async () => {
  const people = [{ id: 'x1', name: 'Uno' }, { id: 'x2', name: 'Dos' }], copy = ['i1', 'i2', 'i3'].map((id) => visit(['x1', 'x2'], id));
  const send = (who: Client, gid: string, visits: object[], more: object = {}) => who('POST', `/api/groups/${gid}/import`, { people, visits, ...more });
  // El mismo fichero en dos grupos: en el segundo, todo lleva el identificador derivado.
  await send(owner, 'fundadores', copy);
  const { gid } = await newGroup(ana);
  await send(ana, gid, copy);
  const broken = [{ ...copy[0], city: '' }, { id: 'i2', date: 'x', restaurantName: 'De la v3', diners: ['nadie'] }, { id: 'i3' }], fine = visit(['x1'], 'i4');
  for (const [who, g] of [[owner, 'fundadores'], [ana, gid]] as const) {
    const [first] = (await who<GroupData>('GET', `/api/groups/${g}`)).body.visits.filter((v) => v.id === 'i1' || g === gid);
    await who('DELETE', `/api/groups/${g}/visits/${first!.id}`);
    const before = await db.prepare('SELECT id, data, version FROM visits WHERE group_id = ? ORDER BY id').bind(g).all();
    expect((await send(who, g, [...broken, fine], { check: true })).body).toEqual({ people: 0, visits: 1, trashed: [first!.id] });
    // Tampoco importan los comensales que ya no estén en la copia, ni uno sin nombre, si solo salen en lo que se salta.
    expect((await send(who, g, broken, { people: [{ id: 'x1', name: '' }, { id: 'otro' }] })).body).toEqual({ people: 0, visits: 0, trashed: [first!.id] });
    // Una nueva que no vale sigue parando todo, y también si falta alguien.
    expect((await send(who, g, [...broken, fine, { ...copy[0], id: 'i5', city: '' }])).body.error).toBe('No se ha importado nada. «Casa Montaña»: Falta la ciudad');
    expect((await send(who, g, [...broken, fine, visit(['x1', 'otro'], 'i6')], { people: [...people, { id: 'otro' }] })).body.error).toBe('No se ha importado nada. «Casa Montaña»: Falta algún comensal en la copia');
    expect((await send(who, g, [...broken, fine])).body).toMatchObject({ people: 0, visits: 1 });
    expect((await db.prepare("SELECT id, data, version FROM visits WHERE group_id = ? AND json_array_length(data, '$.diners') = 2 ORDER BY id").bind(g).all()).results).toEqual(before.results);
  }
  // Una visita repetida en la copia vale o no vale igual vaya junta o por partes.
  expect((await send(owner, 'fundadores', [visit(['x1'], 'i7'), { id: 'i7' }])).status).toBe(400);
  // La derivada sigue siendo la misma aunque el identificador original quede libre.
  await db.batch(['DELETE FROM visit_history', "DELETE FROM visits WHERE group_id = 'fundadores'"].map((q) => db.prepare(q)));
  expect((await send(ana, gid, copy)).body).toMatchObject({ people: 0, visits: 0 });
});

test('un conflicto no dice que ha sido otra persona: puede ser la misma', async () => {
  const v = visit(['p1']);
  await save(owner, 'fundadores', v); await save(owner, 'fundadores', { ...v, note: 'Entró y se descartó' }, 1);
  expect(await save(owner, 'fundadores', { ...v, note: 'Otra vez' }, 1)).toMatchObject({ status: 409, body: { error: 'Esta visita ha cambiado desde que la abriste' } });
});

test('un país escrito de otra forma no parte un restaurante ni sale aparte, y en la base queda lo que se escribió', async () => {
  await cityTable(['lon', [['Londres', '', 'Reino Unido', 'london']]], ['nue', [['Nueva York', '', 'Estados Unidos', 'new york']]]);
  const written: [string, string][] = [['Londres', 'Reino Unido'], ['Londres', 'Inglaterra'], ['London', 'UK'], ['Nueva York', 'EEUU'], ['Nueva York', 'EE.UU.'], ['nueva york', 'Estados Unidos de América'], ['Aldea Rara', 'Holanda'], ['aldea rara', 'Países Bajos'], ['Otra Aldea', 'Narnia']];
  await db.batch(written.map(([city, country], i) => copied(`c${i}`, 'Casa', city, country)));
  const shown = await all();
  expect(places(shown)).toHaveLength(4);
  expect([...new Set(shown.map((v) => `${v.city}, ${v.country}`))].sort()).toEqual(['Aldea Rara, Países Bajos', 'Londres, Reino Unido', 'Nueva York, Estados Unidos', 'Otra Aldea, Narnia', 'aldea rara, Países Bajos']);
  // Guardarla con el nombre con el que ya se ve no es un cambio, y una edición de verdad no choca.
  const old = shown.find((v) => v.id === 'c1')!, { score: _s, version, createdBy: _c, canEdit: _e, ...v } = old;
  const full = { ...v, mains: [{ id: 'm', name: 'Pastel', dinerId: 'p1', scores: { p1: 8 }, skipped: [] }] };
  expect((await owner('PUT', '/api/groups/fundadores/visits/c1', { visit: full, baseVersion: version })).body).toMatchObject({ version: version + 1, city: 'Londres', country: 'Reino Unido' });
  expect((await owner('PUT', '/api/groups/fundadores/visits/c1', { visit: { ...full, country: 'Inglaterra' }, baseVersion: version + 1 })).body.version).toBe(version + 1);
  const { results } = await db.prepare("SELECT country FROM visits WHERE id <> 'c1' ORDER BY id").all();
  expect(results.map((r) => r.country)).toEqual(written.filter((_, i) => i !== 1).map(([, c]) => c));
});

test('al importar, las notas van al comensal activo con ese nombre antes que al oculto, y primero manda el identificador', async () => {
  const { gid, me } = await newGroup(ana), ids = ['oculta', 'activa', 'sola'].map(() => crypto.randomUUID()) as [string, string, string];
  // La oculta es anterior: salía la primera.
  await db.batch([[ids[0], 'Rosa', 5], [ids[1], 'rosa', null], [ids[2], 'Nora', 5]].map(([id, name, gone], i) => db.prepare('INSERT INTO people (id, group_id, name, created_at, deleted_at) VALUES (?, ?, ?, ?, ?)').bind(id, gid, name, i, gone)));
  const copy = (people: object[], v: string, diner: string) => ana('POST', `/api/groups/${gid}/import`, { people, visits: [visit([diner], v)] });
  const diners = async (id: string) => (await ana<GroupData>('GET', `/api/groups/${gid}`)).body.visits.find((v) => v.id === id)!.diners;
  await copy([{ id: 'x', name: 'Rosa' }], 'i1', 'x'); expect(await diners('i1')).toEqual([ids[1]]);
  await copy([{ id: 'y', name: 'Nora' }], 'i2', 'y'); expect(await diners('i2')).toEqual([ids[2]]);
  await copy([{ id: ids[0], name: 'Rosa' }], 'i3', ids[0]); expect(await diners('i3')).toEqual([ids[0]]);
  // Dos que se llaman igual en la copia: la oculta de la copia es la oculta de aquí, venga en el orden que venga.
  await copy([{ id: 'o', name: 'Rosa', active: false }, { id: 'a', name: 'Rosa', active: true }], 'i4', 'a'); expect(await diners('i4')).toEqual([ids[1]]);
  expect((await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.map((p) => p.id).sort()).toEqual([me, ...ids].sort());
});

test('al importar, quien venía oculto entra oculto y quien ya estaba en el grupo no cambia', async () => {
  const { gid, me } = await newGroup(ana), send = (gid: string, body: object) => ana('POST', `/api/groups/${gid}/import`, body), names = async () => (await ana<GroupData>('GET', `/api/groups/${gid}`)).body.people.filter((p) => p.id !== me).map((p) => [p.name, p.active]).sort();
  const [o, a, n] = [0, 1, 2].map(() => crypto.randomUUID()) as [string, string, string];
  const copy = { people: [{ id: o, name: 'Rosa', active: false }, { id: a, name: 'Rosa', active: true }, { id: n, name: 'Nora', active: false }], visits: [visit([o, a], crypto.randomUUID())] };
  expect((await send(gid, copy)).body).toEqual({ people: 3, visits: 1 });
  expect(await names()).toEqual([['Nora', false], ['Rosa', false], ['Rosa', true]]);
  expect((await send(gid, copy)).body).toEqual({ people: 0, visits: 0 });
  // Ni se oculta a quien aquí se ve ni al revés.
  await ana('PUT', `/api/groups/${gid}/people/${n}/active`, { active: true });
  await send(gid, { people: [{ id: a, name: 'Rosa', active: false }, { id: n, name: 'Nora', active: false }, { id: o, name: 'Rosa', active: true }], visits: [] });
  expect(await names()).toEqual([['Nora', true], ['Rosa', false], ['Rosa', true]]);
});

test('en la papelera cada cual ve todo lo que puede restaurar, aunque haya cientos de otros más recientes', async () => {
  const { gid, me } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  const mine = visit([me], 'de-bea'); await save(bea, gid, mine); await bea('DELETE', `/api/groups/${gid}/visits/de-bea`);
  const row = await db.prepare("SELECT * FROM visits WHERE id = 'de-bea'").first<Record<string, unknown>>(), who = (await ana<Me>('GET', '/api/me')).body.user!.id, cols = Object.keys(row!);
  await db.batch(Array.from({ length: 230 }, (_, i) => db.prepare(`INSERT INTO visits (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => (c === 'id' ? `a${i}` : c === 'created_by' ? who : c === 'deleted_at' ? Date.now() + 1000 + (i >> 2) : row![c])))));
  const trash = async (c: Client, from = '') => (await c<Visit[]>('GET', `/api/groups/${gid}/trash${from}`)).body.map((v) => v.id);
  expect(await trash(bea)).toEqual(['de-bea']);
  // Quien administra las ve todas, de cien en cien y sin repetir.
  const pages = [await trash(ana), await trash(ana, '?from=100'), await trash(ana, '?from=200'), await trash(ana, '?from=231')];
  expect(pages.map((p) => p.length)).toEqual([100, 100, 31, 0]);
  expect(new Set(pages.flat()).size).toBe(231);
  for (const bad of ['?from=-5', '?from=x', '?from=']) expect(await trash(ana, bad)).toEqual(pages[0]);
});

test('eliminar a un comensal a la vez que se guarda, se cambia o se importa una visita suya no deja a nadie que no existe', async () => {
  const add = async (name: string) => { const id = crypto.randomUUID(); await owner('POST', '/api/groups/fundadores/people', { id, name }); return id; };
  const remove = (id: string) => owner('DELETE', `/api/groups/fundadores/people/${id}`), exists = async (id: string) => !!(await db.prepare('SELECT 1 FROM people WHERE id = ?').bind(id).first());
  const ghosts = () => db.prepare("SELECT count(*) AS n FROM visits v, json_each(v.data, '$.diners') d WHERE NOT EXISTS (SELECT 1 FROM people WHERE id = d.value AND group_id = v.group_id)").first<number>('n');
  // La visita entra después de pedir que se elimine: gana la visita, y sus invitaciones siguen.
  let zoe = await add('Zoe');
  await owner('POST', '/api/groups/fundadores/invites', { personId: zoe });
  expect(await amid(() => save(owner, 'fundadores', visit(['p1', zoe])), () => remove(zoe))).toMatchObject({ status: 409, body: { error: expect.stringContaining('Tiene visitas') } });
  expect([await exists(zoe), await db.prepare('SELECT count(*) AS n FROM invites WHERE person_id = ?').bind(zoe).first('n')]).toEqual([true, 1]);
  // Al revés: se elimina mientras se guarda una visita nueva o se le añade a una que ya estaba.
  const v = visit(['p1']);
  await save(owner, 'fundadores', v);
  for (const [id, base] of [[crypto.randomUUID(), 0], [v.id, 1]] as const) {
    zoe = await add(`Zoe ${base}`);
    expect(await amid(() => remove(zoe), () => save(owner, 'fundadores', visit(['p1', zoe], id), base))).toMatchObject({ status: 400, body: { error: 'Hay comensales que no son del grupo' } });
    expect(await exists(zoe)).toBe(false);
  }
  expect((await db.prepare('SELECT version FROM visits WHERE id = ?').bind(v.id).first<number>('version'))).toBe(1);
  // Al importar se dice, y al repetirlo entra con quien falta.
  zoe = await add('Zoe 2');
  const copy = { people: [{ id: 'p1', name: 'p1' }, { id: zoe, name: 'Zoe 2' }], visits: [visit(['p1'], 'imp1'), visit(['p1', zoe], 'imp2')] };
  expect(await amid(() => remove(zoe), () => owner('POST', '/api/groups/fundadores/import', copy))).toMatchObject({ status: 409, body: { error: expect.stringContaining('Importa otra vez') } });
  expect(await ghosts()).toBe(0);
  expect((await owner('POST', '/api/groups/fundadores/import', copy)).body).toEqual({ people: 1, visits: 1 });
  expect([await ghosts(), (await db.prepare('PRAGMA foreign_key_check').all()).results]).toEqual([0, []]);
});

test('a la vez que entra alguien con el mismo nombre, ni volver a mostrar ni importar dejan dos iguales', async () => {
  const add = (name: string) => owner('POST', '/api/groups/fundadores/people', { id: crypto.randomUUID(), name }), active = async (name: string) => (await guest<GroupData>('GET', '/api/groups/fundadores')).body.people.filter((p) => p.active && p.name === name).length;
  await owner('PUT', '/api/groups/fundadores/people/p3/active', { active: false });
  const real = db;
  /** Hace `other` justo antes de escribir en `people`. */
  const before = async <T,>(other: () => Promise<unknown>, f: () => Promise<T>) => {
    db = new Proxy(real, { get: (t, k) => (k === 'prepare' ? (q: string) => { const s = t.prepare(q); return !/^UPDATE people SET deleted_at/.test(q) ? s : { bind: (...a: unknown[]) => ({ run: async () => { db = real; await other(); return s.bind(...a).run(); } }) }; } : (t as any)[k].bind(t)) });
    try { return await f(); } finally { db = real; }
  };
  const show = () => owner('PUT', '/api/groups/fundadores/people/p3/active', { active: true });
  expect((await before(() => add('p3'), show)).status).toBe(409);
  expect(await active('p3')).toBe(1);
  // Que entre otra persona no lo impide.
  await owner('PATCH', '/api/groups/fundadores/people/p3', { name: 'Leo' });
  expect((await before(() => add('Mar'), show)).status).toBe(204);
  expect([await active('Leo'), (await show()).status, (await owner('PUT', '/api/groups/fundadores/people/nadie/active', { active: true })).status]).toEqual([1, 204, 404]);
  const copy = { people: [{ id: 'z1', name: 'Zoe' }, { id: 'y1', name: 'Yago' }], visits: [visit(['z1', 'y1'], 'zv')] };
  expect((await amid(() => add('Zoe'), () => owner('POST', '/api/groups/fundadores/import', copy))).status).toBe(409);
  expect((await owner('POST', '/api/groups/fundadores/import', copy)).status).toBe(200);
  expect([await active('Zoe'), await active('Yago'), (await all()).filter((v) => v.id === 'zv').length]).toEqual([1, 1, 1]);
});

test('las siglas de dos letras se reconocen igual que en la lista del móvil', async () => {
  const list = (JSON.parse(readFileSync(new URL('../public/ciudades.json', import.meta.url), 'utf8')) as { cities: string[][] }).cities;
  const short = list.flatMap(([city, , country, ...forms]) => [city!, ...forms].filter((f) => cityKey(f!).length < 3).map((f) => ({ said: f!, city: city!, country: country || 'España' })));
  expect(short.map((s) => s.said).sort()).toEqual(['Ea', 'df', 'hk', 'ny']);
  // La tabla empieza en tres letras y en cada fila solo lleva las formas que empiezan así.
  await cityTable(['nue', [['Nueva York', '', 'Estados Unidos', 'nueva york city']]]);
  for (const { said, city, country } of short) {
    expect((await guest('GET', `/api/cities?q=${said.toUpperCase()}`)).body).toMatchObject([{ city, country }]);
    for (const form of [said.toUpperCase(), city]) expect((await save(owner, 'fundadores', visit(['p1'], undefined, { restaurant: `En ${city}`, city: form, country }))).body.city).toBe(city);
    expect((await save(owner, 'fundadores', visit(['p1'], undefined, { city: said, country: 'Francia' }))).body.city).toBe(said);
  }
  expect(places((await all()).filter((v) => v.restaurant.startsWith('En ')))).toHaveLength(short.length);
});

test('lo que ya entró se reconoce aunque después se haya eliminado a alguien de aquella mesa', async () => {
  const { gid, me } = await newGroup(bea), extra = crypto.randomUUID();
  await bea('POST', `/api/groups/${gid}/people`, { id: extra, name: 'De paso' });
  await ana('POST', `/api/invites/${await link(bea, gid)}`, {});
  for (const bin of [false, true]) {
    const v = visit([me, extra]);
    expect((await save(ana, gid, v)).res.status).toBe(201);
    // Su respuesta se pierde, y mientras tanto otra persona quita a «De paso» de la mesa y lo elimina.
    expect((await save(bea, gid, visit([me], v.id), 1)).res.status).toBe(200);
    expect((await bea('DELETE', `/api/groups/${gid}/people/${extra}`)).res.status).toBe(204);
    if (bin) await bea('DELETE', `/api/groups/${gid}/visits/${v.id}`);
    const again = await save(ana, gid, v);
    expect([again.res.status, again.body]).toMatchObject([200, { landed: true, version: bin ? 3 : 2, diners: [me] }]);
    // Lo que no había entrado sí se rechaza, y a otra persona no se le reconoce.
    for (const [who, x, base] of [[ana, visit([me, extra]), 0], [ana, { ...v, restaurant: 'Otro' }, 0], [bea, v, 0]] as const) expect((await save(who, gid, x, base)).res.status).toBeGreaterThanOrEqual(400);
    await bea('POST', `/api/groups/${gid}/people`, { id: extra, name: 'De paso' });
  }
});

test('repetir el alta de un comensal que ya entró no falla aunque después le hayan cambiado el nombre y haya otro que se llame así', async () => {
  const { gid } = await newGroup(bea), id = crypto.randomUUID(), add = () => bea('POST', `/api/groups/${gid}/people`, { id, name: 'Lucas' });
  await add();
  await bea('PATCH', `/api/groups/${gid}/people/${id}`, { name: 'Lucas Uno' });
  await bea('POST', `/api/groups/${gid}/people`, { id: crypto.randomUUID(), name: 'Lucas' });
  expect((await add()).res.status).toBe(201);
});

test('cada guardado se reconoce por su identificador: uno igual hecho en otro móvil de la misma cuenta es otro, y choca si la visita ha cambiado', async () => {
  const { gid, me } = await newGroup(ana), v = visit([me]), put = (note: string, baseVersion: number, ...saves: string[]) => ana('PUT', `/api/groups/${gid}/visits/${v.id}`, { visit: { ...v, note }, baseVersion, saves });
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  expect((await put('Bien', 0, 'uno')).status).toBe(201);
  expect(await put('Bien', 0, 'uno')).toMatchObject({ status: 200, body: { version: 1, still: true } });
  // El segundo móvil guarda «Igual» y después «Otra»; el primero tenía «Igual» sin subir sobre la versión 1.
  expect((await put('Igual', 1, 'dos')).body.version).toBe(2);
  expect(await put('Igual', 1, 'tres')).toMatchObject({ status: 200, body: { version: 2, mine: false } });
  expect((await put('Otra', 2, 'cuatro')).body.version).toBe(3);
  expect((await put('Igual', 1, 'tres')).status).toBe(409);
  // Lo suyo, aunque haya cambiado o esté en la papelera, se da por subido. También si ha guardado lo mismo dos veces.
  expect(await put('Igual', 1, 'dos')).toMatchObject({ status: 200, body: { note: 'Otra', version: 3, landed: true, at: 2 } });
  expect(await put('Igual', 1, 'dos', 'cinco')).toMatchObject({ status: 200, body: { landed: true, at: 2 } });
  // Entró en la 2: no dice nada de lo que se guarde sobre ella.
  expect((await put('Igual', 2, 'dos', 'cinco')).status).toBe(409);
  await ana('DELETE', `/api/groups/${gid}/visits/${v.id}`);
  expect(await put('Otra', 2, 'cuatro')).toMatchObject({ status: 200, body: { landed: true, deleted: true } });
  expect((await put('Otra', 2, 'seis')).status).toBe(410);
  // Una versión anterior de la app no lo envía: se mira la cuenta y el contenido, como siempre.
  expect(await save(ana, gid, { ...v, note: 'Igual' }, 1)).toMatchObject({ status: 200, body: { landed: true, at: 2 } });
});

test('una edición que ya entró se reconoce al repetirla aunque antes hubiera pasado por la papelera', async () => {
  const { gid, me } = await newGroup(ana);
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  await db.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = ?").bind(gid).run();
  const v = visit([me]), mine = { ...v, note: 'Mía' };
  await save(ana, gid, v);
  await binned({ gid, v: v as Input, other: bea });
  // Se edita desde la versión 1 y entra como la 4; se pierde la respuesta y se repite.
  expect((await save(ana, gid, mine, 1)).body.version).toBe(4);
  expect(await save(ana, gid, mine, 1)).toMatchObject({ status: 200, body: { note: 'Mía', version: 4, still: true } });
  await binned({ gid, v: v as Input, other: bea });
  expect(await save(ana, gid, mine, 1)).toMatchObject({ status: 200, body: { version: 6, still: true } });
  await save(bea, gid, { ...v, note: 'Ajena' }, 6);
  expect(await save(ana, gid, mine, 1)).toMatchObject({ status: 200, body: { note: 'Ajena', landed: true, at: 4 } });
  await bea('DELETE', `/api/groups/${gid}/visits/${v.id}`);
  expect(await save(ana, gid, mine, 1)).toMatchObject({ status: 200, body: { landed: true, deleted: true } });
  // Lo que no entró, o lo guardó otra cuenta, sigue chocando.
  expect((await save(ana, gid, { ...v, note: 'Nunca entró' }, 1)).status).toBe(410);
  expect((await save(bea, gid, mine, 1)).status).toBe(410);
});

test('deshacer una edición no se pierde si la primera petición llega más tarde que la que la deshace', async () => {
  const { gid, me } = await newGroup(ana), v = visit([me]);
  await save(ana, gid, v);
  const late: (() => Promise<unknown>)[] = [], disk = new Map<string, string>();
  vi.stubGlobal('localStorage', { get length() { return disk.size; }, key: (i: number) => [...disk.keys()][i] ?? null, getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, x: string) => disk.set(k, x), removeItem: (k: string) => disk.delete(k) });
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  let stuck = true;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const send = () => ana(init.method!, path, init.body ? JSON.parse(init.body as string) : undefined);
    if (stuck && init.method === 'PUT') { late.push(send); throw new TypeError('sin respuesta'); }
    const r = await send();
    return Response.json(r.body, { status: r.status });
  });
  vi.resetModules();
  const phone = await import('../src/store.ts'), row = () => db.prepare("SELECT version, json_extract(data, '$.note') AS note FROM visits WHERE id = ?").bind(v.id).first();
  await phone.sync();
  phone.saveVisit(gid, { ...v, note: 'Me equivoqué' }, 1); await phone.sync();
  stuck = false;
  phone.saveVisit(gid, v, 1); await phone.sync();
  expect(phone.get().pending).toEqual([]);
  for (const send of late) await send();
  expect(await row()).toEqual({ version: 3, note: 'Bien' });
  // Guardar sin cambios, sin nada perdido antes, no crea versiones.
  phone.saveVisit(gid, v, 3); await phone.sync();
  expect([await row(), phone.get().pending]).toEqual([{ version: 3, note: 'Bien' }, []]);
});

test('la invitación de administrar sube el papel de quien ya es miembro y se gasta; ninguna lo baja', async () => {
  const roles = async () => (await db.prepare("SELECT p.id, m.role FROM memberships m JOIN people p ON p.user_id = m.user_id AND p.group_id = m.group_id WHERE m.group_id = 'fundadores' ORDER BY p.id").all()).results.map((r) => `${r.id} ${r.role}`);
  const again = async (role: string, person: string, name: string) => { await db.prepare('INSERT INTO invites (token_hash, group_id, role, person_id, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(name), 'fundadores', role, person, Date.now() + 1e6).run(); return name; };
  const token = await again('owner', 'p2', 'sube');
  expect((await founder<InviteInfo>('GET', `/api/invites/${token}`)).body).toMatchObject({ alreadyMember: true, promotes: true });
  // De otra persona no vale, y no se gasta. Se dice antes de intentarlo.
  const other = await again('owner', 'p3', 'ajena'), seen = (await founder<InviteInfo>('GET', `/api/invites/${other}`)).body;
  expect([seen.person, seen.alreadyMember, seen.promotes, seen.foreign]).toEqual(['p3', true, undefined, true]);
  expect(await founder('POST', `/api/invites/${other}`, {})).toMatchObject({ status: 409, body: { error: 'Esta invitación es para p3, y en este grupo eres otra persona' } });
  expect(await roles()).toEqual(['p1 owner', 'p2 member']);
  // Un doble toque.
  expect((await Promise.all([1, 2].map(() => founder('POST', `/api/invites/${token}`, {})))).map((r) => r.status)).toEqual([200, 200]);
  expect(await roles()).toEqual(['p1 owner', 'p2 owner']);
  expect((await founder<InviteInfo>('GET', `/api/invites/${token}`)).body.promotes).toBeUndefined();
  expect((await ana('POST', `/api/invites/${token}`, {})).status).toBe(410);
  // Una de miembro no baja a quien administra.
  expect((await owner('POST', `/api/invites/${await again('member', 'p1', 'baja')}`, {})).status).toBe(200);
  expect(await roles()).toEqual(['p1 owner', 'p2 owner']);
  expect((await ana('POST', `/api/invites/${other}`, {})).status).toBe(200);
});

test('una visita que se borró en la v3 no vuelve con una copia atrasada, y se dice; en otro grupo entra', async () => {
  const people = [{ id: 'p1', name: 'p1' }], visits = ['viva', 'borrada'].map((id) => visit(['p1'], id)), send = (who: Client, gid: string, more = {}) => who('POST', `/api/groups/${gid}/import`, { people, visits, ...more });
  await db.prepare("INSERT INTO deleted_visits VALUES ('fundadores', 'borrada')").run();
  expect((await send(owner, 'fundadores', { check: true })).body).toMatchObject({ deleted: ['borrada'] });
  expect((await send(owner, 'fundadores')).body).toEqual({ people: 0, visits: 1, deleted: ['borrada'] });
  expect((await owner('GET', '/api/groups/fundadores')).body.visits.map((v: Visit) => v.id)).toEqual(['viva']);
  expect((await owner('GET', '/api/groups/fundadores/trash')).body).toEqual([]);
  const { gid } = await newGroup(ana);
  expect((await send(ana, gid)).body).toMatchObject({ visits: 2 });
  // Sin la migración aplicada, como antes.
  await db.prepare('ALTER TABLE deleted_visits RENAME TO aparte').run();
  try { expect((await send(owner, 'fundadores')).body).toEqual({ people: 0, visits: 1 }); } finally { await db.prepare('ALTER TABLE aparte RENAME TO deleted_visits').run(); }
});

test('quien solo sale en visitas borradas en la v3 no vuelve con la copia; quien no sale en ninguna, sí', async () => {
  await db.prepare("INSERT INTO deleted_visits VALUES ('fundadores', 'borrada')").run();
  const people = ['solo', 'ambas', 'nunca'].map((id) => ({ id, name: `Persona ${id}` })), dead = visit(['solo', 'ambas'], 'borrada'), live = visit(['ambas'], 'viva'), send = (visits: object[], more = {}) => owner('POST', '/api/groups/fundadores/import', { people, visits, ...more });
  const there = async () => (await owner<GroupData>('GET', '/api/groups/fundadores')).body.people.map((p) => p.id).filter((id) => !/^p\d$/.test(id)).sort();
  // Por partes, el móvil dice quién solo sale en las borradas de las demás.
  expect((await send([live], { erased: ['solo'] })).body).toEqual({ people: 2, visits: 1 });
  expect(await there()).toEqual(['ambas', 'nunca']);
  expect((await send([dead, live])).body).toEqual({ people: 0, visits: 0, deleted: ['borrada'] });
  expect(await there()).toEqual(['ambas', 'nunca']);
});

test('quien administra puede salir si queda otra persona administrando, y nunca se quedan sin nadie', async () => {
  const { gid } = await newGroup(ana), leave = (who: Client) => who('POST', `/api/groups/${gid}/leave`), owners = () => db.prepare("SELECT count(*) AS n FROM memberships WHERE group_id = ? AND role = 'owner'").bind(gid).first<number>('n'), group = async () => (await ana<GroupData>('GET', `/api/groups/${gid}`)).body;
  await bea('POST', `/api/invites/${await link(ana, gid)}`, {});
  expect((await group()).group.shared).toBeUndefined();
  expect((await leave(ana)).status).toBe(400);
  expect((await group()).people.find((p) => p.isMe)).toBeTruthy();
  await db.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = ?").bind(gid).run();
  expect((await group()).group.shared).toBe(true);
  // Las dos a la vez: sale una.
  expect((await Promise.all([leave(ana), leave(bea)])).map((r) => r.status).sort()).toEqual([204, 400]);
  expect(await owners()).toBe(1);
  const { results } = await db.prepare('SELECT user_id FROM people WHERE group_id = ? AND user_id IS NOT NULL').bind(gid).all();
  expect(results).toHaveLength(1);
});

test('lo que coincide con el borrado de su propia cuenta responde que no hay sesión, y no un error', async () => {
  const token = await link(ana, (await newGroup(ana)).gid), forP3 = await invite('member', 'p3');
  const writes: ((who: Client) => ReturnType<Client>)[] = [
    (who) => who('POST', '/api/groups', { name: 'Otro' }),
    (who) => who('POST', `/api/invites/${token}`, {}),
    (who) => who('POST', `/api/invites/${forP3}`, {}),
  ];
  for (const write of writes) {
    const who = await login('Fugaz');
    expect(await amid(() => who('DELETE', '/api/me'), () => write(who))).toMatchObject({ status: 401, body: { error: 'Inicia sesión para continuar' } });
  }
  // Con visitas: guardar, cambiar, borrar e importar.
  const v = visit(['p1']);
  for (const write of [
    (who: Client) => save(who, 'fundadores', visit(['p1'])), (who: Client) => save(who, 'fundadores', { ...v, note: 'Otra' }, 1), (who: Client) => who('DELETE', `/api/groups/fundadores/visits/${v.id}`),
    (who: Client) => who('POST', '/api/groups/fundadores/import', { people: [{ id: 'p1', name: 'p1' }], visits: [visit(['p1'])] }),
  ]) {
    const who = await login('Fugaz');
    await db.batch(['visit_history', 'visits'].map((t) => db.prepare(`DELETE FROM ${t}`)));
    await db.prepare("INSERT INTO memberships (group_id, user_id, role, created_at) SELECT 'fundadores', id, 'member', 1 FROM users WHERE name = 'Fugaz'").run();
    await save(who, 'fundadores', v);
    expect((await amid(() => who('DELETE', '/api/me'), () => write(who))).status).toBe(401);
    expect((await db.prepare('SELECT count(*) AS n FROM visits').first('n'))).toBe(1);
  }
  expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
});

test('dos invitaciones distintas del mismo grupo aceptadas a la vez por la misma cuenta se dan por hechas', async () => {
  const a = await invite('member', 'p3');
  await db.prepare("INSERT INTO people (id, group_id, name, created_at) VALUES ('p4', 'fundadores', 'p4', 1)").run();
  const c = await invite('member', 'p4');
  expect(await amid(() => bea('POST', `/api/invites/${a}`, {}), () => bea('POST', `/api/invites/${c}`, {}))).toMatchObject({ status: 200, body: { groupId: 'fundadores' } });
  expect(await db.prepare("SELECT group_concat(id) AS ids FROM people WHERE group_id = 'fundadores' AND user_id = (SELECT id FROM users WHERE name = 'Bea')").first('ids')).toBe('p3');
  // La otra no se gasta.
  expect(await db.prepare("SELECT used_at FROM invites WHERE person_id = 'p4'").first('used_at')).toBe(null);
});

test('un choque de claves que no es ninguno de esos sigue siendo un error inesperado', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {}), real = db;
  for (const text of ['FOREIGN KEY constraint failed', 'UNIQUE constraint failed: people.group_id, people.user_id', 'UNIQUE constraint failed: visits.id']) {
    db = new Proxy(real, { get: (t, k) => (k === 'batch' ? async () => { throw new Error(text); } : (t as any)[k].bind(t)) });
    try { expect((await ana('POST', '/api/groups', { name: 'Otro' })).status).toBe(500); } finally { db = real; }
  }
  expect(quiet).toHaveBeenCalledTimes(3); quiet.mockRestore();
});

test('el grupo público no se deja, como en la pantalla', async () => {
  for (const who of [owner, founder]) expect(await who('POST', '/api/groups/fundadores/leave')).toMatchObject({ status: 403 });
  expect(await db.prepare("SELECT count(*) AS n FROM memberships WHERE group_id = 'fundadores'").first('n')).toBe(2);
  expect((await ana('POST', '/api/groups/fundadores/leave')).status).toBe(204);
});
