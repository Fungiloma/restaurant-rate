import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import app from '../worker/index.ts';
import { sha256 } from '../worker/auth.ts';
import type { GroupData, InviteInfo, Me, Person, Visit } from '../shared/types.ts';

let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
let db: D1Database;
const ORIGIN = 'http://localhost';
const TABLES = ['visit_history', 'visits', 'invites', 'people', 'memberships', 'sessions', 'groups', 'users'];

beforeAll(async () => {
  proxy = await getPlatformProxy({ persist: false });
  db = proxy.env.DB;
  const sql = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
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
  await db.prepare('INSERT INTO invites (token_hash, group_id, role, person_id, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), 'biblia', role, personId, Date.now() + 1e6).run();
  return token;
};
beforeEach(async () => {
  await db.batch(TABLES.map((t) => db.prepare(`DELETE FROM ${t}`)));
  await db.batch([
    db.prepare("INSERT INTO groups (id, name, is_public, created_at) VALUES ('biblia', 'La biblia', 1, 1)"),
    ...['p1', 'p2', 'p3'].map((p) => db.prepare("INSERT INTO people (id, group_id, name, created_at) VALUES (?, 'biblia', ?, 1)").bind(p, p)),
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

test('un invitado ve la biblia con detalle y no puede escribir', async () => {
  const v = visit(['p1', 'p3']);
  expect((await save(owner, 'biblia', v)).status).toBe(201);
  const { body } = await guest<GroupData>('GET', '/api/groups/biblia');
  expect(body.visits[0]).toMatchObject({ restaurant: 'Casa Montaña', note: 'Bien', score: 8, canEdit: false });
  expect((await save(guest, 'biblia', visit(['p1']))).status).toBe(401);
  expect((await save(ana, 'biblia', visit(['p1']))).status).toBe(403);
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
  expect((await bea<Me>('GET', '/api/me')).body.groups.map((g) => g.id)).toEqual(['biblia']);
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

test('una invitación personal solo sirve una vez y en la biblia siempre es personal', async () => {
  expect((await owner('POST', '/api/groups/biblia/invites', {})).status).toBe(403);
  expect((await founder('POST', '/api/groups/biblia/invites', { personId: 'p3' })).status).toBe(403);
  const token = new URL((await owner('POST', '/api/groups/biblia/invites', { personId: 'p3' })).body.url).pathname.split('/').pop()!;
  expect((await ana('POST', `/api/invites/${token}`, {})).status).toBe(200);
  expect((await bea('POST', `/api/invites/${token}`, {})).status).toBe(410);
});

test('reenviar la misma visita no duplica y un cambio sobre versión vieja da conflicto', async () => {
  const v = visit(['p1']);
  await save(owner, 'biblia', v);
  expect((await save(owner, 'biblia', v)).body.version).toBe(1);
  expect((await save(owner, 'biblia', { ...v, note: 'Mejor' }, 1)).body.version).toBe(2);
  expect((await save(owner, 'biblia', { ...v, note: 'Peor' }, 1)).status).toBe(409);
  expect((await guest<GroupData>('GET', '/api/groups/biblia')).body.visits[0]!.note).toBe('Mejor');
});

test('edita quien la creó o quien administra', async () => {
  const v = visit(['p2']);
  await save(founder, 'biblia', v);
  expect((await save(owner, 'biblia', { ...v, note: 'x' }, 1)).status).toBe(200);
  const w = visit(['p1']);
  await save(owner, 'biblia', w);
  expect((await save(founder, 'biblia', { ...w, note: 'x' }, 1)).status).toBe(403);
});

test('borrar va a la papelera, se restaura y queda historial', async () => {
  const v = visit(['p1']);
  await save(owner, 'biblia', v);
  expect((await owner('DELETE', `/api/groups/biblia/visits/${v.id}`)).status).toBe(204);
  expect((await guest<GroupData>('GET', '/api/groups/biblia')).body.visits).toHaveLength(0);
  expect((await save(owner, 'biblia', { ...v, note: 'zombi' }, 1)).status).toBe(410);
  expect((await owner<Visit[]>('GET', '/api/groups/biblia/trash')).body).toHaveLength(1);
  expect((await owner('POST', `/api/groups/biblia/visits/${v.id}/restore`)).status).toBe(204);
  expect((await guest<GroupData>('GET', '/api/groups/biblia')).body.visits).toHaveLength(1);
  const { results } = await db.prepare('SELECT action FROM visit_history WHERE visit_id = ? ORDER BY version').bind(v.id).all();
  expect(results.map((r) => r.action)).toEqual(['create', 'delete', 'restore']);
});

test('ocultar a una persona conserva sus notas', async () => {
  const v = visit(['p1', 'p3']);
  await save(owner, 'biblia', v);
  expect((await owner('PUT', '/api/groups/biblia/people/p3/active', { active: false })).status).toBe(204);
  const { body } = await guest<GroupData>('GET', '/api/groups/biblia');
  expect(body.people.find((p) => p.id === 'p3')).toMatchObject({ active: false });
  expect(body.visits[0]!.score).toBe(8);
});

test('rechaza datos inválidos, comensales ajenos y otros orígenes', async () => {
  expect((await save(owner, 'biblia', visit(['p1'], undefined, { restaurant: ' ' }))).status).toBe(400);
  expect((await save(owner, 'biblia', visit(['desconocido']))).status).toBe(400);
  const { gid, me } = await newGroup(ana);
  const v = visit(['p1']);
  await save(owner, 'biblia', v);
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

test('el acceso de desarrollo no existe fuera de local', async () => {
  const at = (url: string, env: object) => app.request(url, {}, { DB: db, ...env });
  expect((await at('https://app.example/auth/dev', { DEV_LOGIN: '1' })).status).toBe(404);
  expect((await at('http://localhost/auth/dev', {})).status).toBe(404);
});
