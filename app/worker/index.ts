import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { canonical, cityKey, MAX_PREFIX, searchRows, type CityRow } from '../shared/cities.ts';
import { convert, type LegacyVisit } from '../shared/legacy.ts';
import { breakdown } from '../shared/scoring.ts';
import { visitSchema, type GroupSummary, type InviteInfo, type Me, type Person, type Role, type Visit, type VisitInput } from '../shared/types.ts';
import { norm, tidy } from '../shared/visit.ts';
import { currentUser, devLogin, devLoginEnabled, finishGoogle, randomToken, sha256, signOut, startGoogle, type User } from './auth.ts';

export interface App {
  Bindings: { DB: D1Database; ASSETS?: Fetcher; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; DEV_LOGIN?: string };
  Variables: { user: User | null };
}

const INVITE_MS = 14 * 86_400_000;
const MAX_GROUPS = 20;

const stop = (status: 400 | 401 | 403 | 404 | 409 | 410, message: string): never => { throw new HTTPException(status, { message }); };
const FIELDS: Record<string, string> = {
  restaurant: 'el nombre del restaurante', category: 'la cocina', city: 'la ciudad', country: 'el país', visitedAt: 'la fecha', diners: 'los comensales', starters: 'los entrantes', mains: 'los principales',
  desserts: 'los postres', adjustments: 'el servicio y el precio', pricePerPerson: 'el precio por persona', note: 'el comentario', name: 'el nombre', people: 'los comensales', visits: 'las visitas',
};
// Mensaje para lo que el esquema no explica por sí mismo: por defecto, zod lo diría en inglés.
z.config({ customError: ({ path, input }) => {
  const field = path?.map((k) => FIELDS[String(k)]).find(Boolean);
  return !field ? 'Datos no válidos' : input === undefined || (typeof input === 'string' && !input.trim()) ? `Falta ${field}` : `Revisa ${field}`;
} });
const json = (c: Context): Promise<unknown> => c.req.json().catch(() => stop(400, 'Datos no válidos'));
const parse = <T,>(schema: z.ZodType<T>, body: unknown): T => {
  const r = schema.safeParse(body);
  return r.success ? r.data : stop(400, r.error.issues[0]?.message ?? 'Datos no válidos');
};
const nameSchema = z.object({ name: z.string().trim().min(1, 'Escribe un nombre').max(60, 'Nombre demasiado largo') });

interface VisitRow { id: string; group_id: string; restaurant: string; category: string; city: string; country: string; visited_at: number; score: number | null; data: string; version: number; created_by: string | null; deleted_at: number | null }

const app = new Hono<App>();

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Error inesperado' }, 500);
});

app.use('/api/*', (c, next) => bodyLimit({ maxSize: c.req.path.endsWith('/import') ? 8 * 1024 * 1024 : 256 * 1024 })(c, next));
app.use('/api/*', async (c, next) => {
  // Con SameSite=Lax, exigir el mismo origen cierra el CSRF restante.
  if (!['GET', 'HEAD'].includes(c.req.method) && c.req.header('origin') !== new URL(c.req.url).origin) stop(403, 'Origen no permitido');
  c.set('user', await currentUser(c));
  await next();
  c.header('Cache-Control', 'no-store');
});

app.get('/auth/google', startGoogle);
app.get('/auth/callback', finishGoogle);
app.get('/auth/dev', devLogin);
app.post('/api/logout', async (c) => { await signOut(c); return c.body(null, 204); });

/** SQLite deja al final los nombres que empiezan por tilde. */
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es');
const need = (user: User | null): User => user ?? stop(401, 'Inicia sesión para continuar');

/** Resuelve qué puede hacer el usuario en un grupo. Un grupo ajeno responde igual que uno inexistente. */
async function access(db: D1Database, user: User | null, groupId: string) {
  const g = await db.prepare(`
    SELECT g.id, g.name, g.is_public,
      (SELECT role FROM memberships WHERE group_id = g.id AND user_id = ?1) AS role,
      EXISTS (SELECT 1 FROM memberships m JOIN groups b ON b.id = m.group_id WHERE b.is_public = 1 AND m.user_id = ?1) AS founder
    FROM groups g WHERE g.id = ?2 AND g.deleted_at IS NULL`)
    .bind(user?.id ?? '', groupId).first<{ id: string; name: string; is_public: number; role: 'owner' | 'member' | null; founder: number }>();
  const role: Role | null = g?.role ?? (g?.founder ? 'founder' : g?.is_public ? 'guest' : null);
  if (!g || !role) return stop(404, 'Ese grupo no existe o ya no estás en él');
  const group: GroupSummary = { id: g.id, name: g.name, isPublic: !!g.is_public, role };
  return { group, member: role === 'owner' || role === 'member', owner: role === 'owner' };
}
async function requireMember(db: D1Database, user: User | null, groupId: string) {
  const u = need(user);
  const a = await access(db, u, groupId);
  if (!a.member) stop(403, 'Solo pueden hacerlo los miembros del grupo');
  return { ...a, user: u };
}
async function requireOwner(db: D1Database, user: User | null, groupId: string) {
  const a = await requireMember(db, user, groupId);
  if (!a.owner) stop(403, 'Solo puede hacerlo quien administra el grupo');
  return a;
}

const toVisit = (r: VisitRow, user: User | null, a: { member: boolean; owner: boolean }): Visit => ({
  ...(JSON.parse(r.data) as Pick<VisitInput, 'diners' | 'mainShared' | 'starters' | 'mains' | 'desserts' | 'adjustments' | 'pricePerPerson' | 'note'>),
  id: r.id, restaurant: r.restaurant, category: r.category, city: r.city, country: r.country, visitedAt: r.visited_at,
  score: r.score, version: r.version, createdBy: r.created_by, canEdit: a.owner || (a.member && !!user && r.created_by === user.id),
});

async function listGroups(db: D1Database, user: User | null): Promise<GroupSummary[]> {
  const { results } = await db.prepare(`
    SELECT g.id, g.name, g.is_public, m.role, (SELECT 1 FROM memberships x JOIN groups b ON b.id = x.group_id WHERE b.is_public = 1 AND x.user_id = ?1) AS founder
    FROM groups g LEFT JOIN memberships m ON m.group_id = g.id AND m.user_id = ?1
    WHERE g.deleted_at IS NULL AND (g.is_public = 1 OR m.role IS NOT NULL OR founder = 1)`)
    .bind(user?.id ?? '').all<{ id: string; name: string; is_public: number; role: 'owner' | 'member' | null; founder: number | null }>();
  // Primero el público y después los propios.
  results.sort((a, b) => b.is_public - a.is_public || Number(!a.role) - Number(!b.role) || byName(a, b));
  return results.map((g) => ({ id: g.id, name: g.name, isPublic: !!g.is_public, role: g.role ?? (g.founder ? 'founder' : 'guest') }));
}

// ── Ciudades ────────────────────────────────────────────────────────────────
const prefixesOf = (text: string) => { const q = cityKey(text); return Array.from({ length: Math.max(0, Math.min(q.length, MAX_PREFIX) - 2) }, (_, i) => q.slice(0, i + 3)); };
async function cityRows(db: D1Database, text: string): Promise<CityRow[]> {
  const prefixes = prefixesOf(text);
  if (!prefixes.length) return [];
  const rows = await db.prepare('SELECT rows FROM cities WHERE prefix IN (SELECT value FROM json_each(?)) ORDER BY length(prefix) DESC LIMIT 1').bind(JSON.stringify(prefixes)).first<string>('rows');
  return rows ? JSON.parse(rows) : [];
}
/** Las filas de muchas ciudades con dos consultas: primero qué prefijos existen y después solo el más largo de cada una. */
async function manyCityRows(db: D1Database, cities: string[]): Promise<(city: string) => CityRow[]> {
  const inList = (xs: string[]) => JSON.stringify([...new Set(xs)]);
  const { results } = await db.prepare('SELECT prefix FROM cities WHERE prefix IN (SELECT value FROM json_each(?))').bind(inList(cities.flatMap(prefixesOf))).all<{ prefix: string }>();
  const exist = new Set(results.map((r) => r.prefix)), longest = (city: string) => prefixesOf(city).findLast((p) => exist.has(p)) ?? '';
  const found = await db.prepare('SELECT prefix, rows FROM cities WHERE prefix IN (SELECT value FROM json_each(?))').bind(inList(cities.map(longest))).all<{ prefix: string; rows: string }>();
  const rows = new Map(found.results.map((r) => [r.prefix, JSON.parse(r.rows) as CityRow[]]));
  return (city) => rows.get(longest(city)) ?? [];
}
type Place = Pick<VisitRow, 'id' | 'restaurant' | 'city' | 'country'>;
type City = Pick<Place, 'city' | 'country'>;
type RowsOf = (city: string) => CityRow[];
const groupPlaces = async (db: D1Database, gid: string) => (await db.prepare('SELECT id, restaurant, city, country FROM visits WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at, id').bind(gid).all<Place>()).results;
const namesakes = (used: Place[], v: Pick<Place, 'id' | 'restaurant'>, name = norm(v.restaurant)) => used.filter((u) => u.id !== v.id && norm(u.restaurant) === name);
const written = (p: City) => `${norm(p.city)}|${norm(p.country)}`;
const listed = (rowsOf: RowsOf, p: City): City => canonical(rowsOf(p.city), p.city, p.country) ?? p;
/** Lo mismo para todas las formas de escribir una ciudad. */
const cityId = (rowsOf: RowsOf, p: City) => { const c = listed(rowsOf, p); return `${cityKey(c.city) || norm(c.city)}|${cityKey(c.country) || norm(c.country)}`; };
/**
 * Con qué ciudad se guarda una visita para que su restaurante quede en un solo sitio, aunque las copiadas lleven la ciudad escrita de otra forma.
 * Una visita nueva toma la de las demás. Una edición, también, salvo que elija el nombre de la lista o corrija uno que no está en ella: entonces lo toman todas.
 * Sin otras visitas, la que ya tenía o, si es nueva, la que use el grupo o la de la lista. `rename`: las demás que hay que cambiar.
 */
function settle<V extends Place>(v: V, rowsOf: RowsOf, used: Place[], old?: City | null) {
  const id = cityId(rowsOf, v), hit = listed(rowsOf, v), same = written(v), is = (a: City) => (b: City) => a.city === b.city && a.country === b.country;
  const twins = namesakes(used, v).filter((u) => cityId(rowsOf, u) === id), kept = old && cityId(rowsOf, old) === id ? old : undefined;
  const chosen = kept && !is(kept)(v) && is(hit)(v);
  const { city, country } = chosen ? hit : twins.find(is(hit)) ?? twins[0] ?? kept ?? used.find((u) => u.id !== v.id && written(u) === same) ?? hit;
  return { visit: { ...v, city, country }, rename: twins.filter((u) => !is({ city, country })(u)) };
}
/** Es la misma ciudad escrita de otra forma: no cuenta como un cambio de la visita, así que no toca su versión. */
const renameCity = (db: D1Database, ids: Place[], { city, country }: City) => ids.map((u) => db.prepare('UPDATE visits SET city = ?, country = ? WHERE id = ?').bind(city, country, u.id));
app.get('/api/cities', async (c) => {
  const q = (c.req.query('q') ?? '').slice(0, 80);
  return c.json(searchRows(await cityRows(c.env.DB, q), q));
});

// ── Cuenta ──────────────────────────────────────────────────────────────────
app.get('/api/me', async (c) => c.json<Me>({ user: c.var.user, groups: await listGroups(c.env.DB, c.var.user), devLogin: devLoginEnabled(c) }));

app.patch('/api/me', async (c) => {
  const user = need(c.var.user);
  const { name } = parse(nameSchema, await json(c));
  await c.env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id).run();
  return c.json({ ...user, name });
});

app.delete('/api/me', async (c) => {
  const user = need(c.var.user);
  const db = c.env.DB;
  const now = Date.now();
  await db.batch([
    // Un grupo no se queda sin administrador: hereda el miembro más antiguo. Si no queda nadie, va a la papelera.
    db.prepare(`UPDATE memberships SET role = 'owner' WHERE (group_id, user_id) IN (
      SELECT o.group_id, (SELECT m.user_id FROM memberships m WHERE m.group_id = o.group_id AND m.user_id <> ?1 ORDER BY m.created_at LIMIT 1)
      FROM memberships o WHERE o.user_id = ?1 AND o.role = 'owner'
        AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.group_id = o.group_id AND x.role = 'owner' AND x.user_id <> ?1))`).bind(user.id),
    db.prepare(`UPDATE groups SET deleted_at = ?2 WHERE is_public = 0 AND id IN (SELECT group_id FROM memberships WHERE user_id = ?1)
      AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.group_id = groups.id AND m.user_id <> ?1)`).bind(user.id, now),
    db.prepare('UPDATE people SET user_id = NULL WHERE user_id = ?').bind(user.id),
    db.prepare('UPDATE visits SET created_by = NULL WHERE created_by = ?').bind(user.id),
    db.prepare('UPDATE visit_history SET user_id = NULL WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM memberships WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
  await signOut(c);
  return c.body(null, 204);
});

// ── Grupos ──────────────────────────────────────────────────────────────────
app.post('/api/groups', async (c) => {
  const user = need(c.var.user);
  const body = parse(nameSchema.extend({ id: z.uuid().optional() }), await json(c));
  const { name } = body, db = c.env.DB;
  // El móvil repite el identificador si no le llegó la respuesta. Se deriva uno propio de cada cuenta: nunca puede coincidir con el grupo de otra.
  const id = (await sha256(`${user.id}:${body.id ?? crypto.randomUUID()}`)).slice(0, 32);
  const n = await db.prepare('SELECT count(*) AS n FROM memberships m JOIN groups g ON g.id = m.group_id AND g.deleted_at IS NULL WHERE m.user_id = ? AND m.group_id <> ?').bind(user.id, id).first<number>('n');
  if ((n ?? 0) >= MAX_GROUPS) stop(400, `Puedes estar en ${MAX_GROUPS} grupos como máximo`);
  const now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO groups (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(id, name, now),
    db.prepare("INSERT INTO memberships (group_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?) ON CONFLICT DO NOTHING").bind(id, user.id, now),
    db.prepare('INSERT INTO people (id, group_id, name, user_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(crypto.randomUUID(), id, user.name, user.id, now),
  ]);
  return c.json<GroupSummary>({ id, name, isPublic: false, role: 'owner' }, 201);
});

app.get('/api/groups/:gid', async (c) => {
  const db = c.env.DB;
  const user = c.var.user;
  const a = await access(db, user, c.req.param('gid'));
  const [people, visits] = await db.batch([
    db.prepare('SELECT id, name, user_id, deleted_at FROM people WHERE group_id = ?').bind(a.group.id),
    db.prepare('SELECT * FROM visits WHERE group_id = ? AND deleted_at IS NULL ORDER BY visited_at DESC').bind(a.group.id),
  ]) as [D1Result<{ id: string; name: string; user_id: string | null; deleted_at: number | null }>, D1Result<VisitRow>];
  return c.json({
    group: a.group,
    people: people.results.sort(byName).map((p): Person => ({ id: p.id, name: p.name, linked: !!p.user_id, isMe: !!user && p.user_id === user.id, active: p.deleted_at === null })),
    visits: visits.results.map((v) => toVisit(v, user, a)),
  });
});

app.patch('/api/groups/:gid', async (c) => {
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  const { name } = parse(nameSchema, await json(c));
  await c.env.DB.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, group.id).run();
  return c.body(null, 204);
});

app.delete('/api/groups/:gid', async (c) => {
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  if (group.isPublic) stop(403, 'Este grupo no se puede borrar');
  await c.env.DB.prepare('UPDATE groups SET deleted_at = ? WHERE id = ?').bind(Date.now(), group.id).run();
  return c.body(null, 204);
});

app.post('/api/groups/:gid/leave', async (c) => {
  const { group, owner, user } = await requireMember(c.env.DB, c.var.user, c.req.param('gid'));
  if (owner) stop(400, 'Administras este grupo: bórralo en lugar de salir');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM memberships WHERE group_id = ? AND user_id = ?').bind(group.id, user.id),
    c.env.DB.prepare('UPDATE people SET user_id = NULL WHERE group_id = ? AND user_id = ?').bind(group.id, user.id),
  ]);
  return c.body(null, 204);
});

// ── Comensales ──────────────────────────────────────────────────────────────
app.post('/api/groups/:gid/people', async (c) => {
  const { group } = await requireMember(c.env.DB, c.var.user, c.req.param('gid'));
  const { name, id } = parse(nameSchema.extend({ id: z.uuid() }), await json(c));
  await withFreeName(c.env.DB, group.id, name, id, async (names) => {
    const r = await c.env.DB.prepare(`INSERT INTO people (id, group_id, name, created_at) SELECT ?1, ?2, ?3, ?4 WHERE ${nobodyNew('?2', '?5', '?1')} ON CONFLICT DO NOTHING`).bind(id, group.id, name, Date.now(), names).run();
    // Repetir la misma petición no es un error.
    return !!r.meta.changes || !!(await c.env.DB.prepare('SELECT 1 FROM people WHERE id = ?').bind(id).first());
  });
  return c.json<Person>({ id, name, linked: false, isMe: false, active: true }, 201);
});

app.patch('/api/groups/:gid/people/:pid', async (c) => {
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  const { name } = parse(nameSchema, await json(c));
  const pid = c.req.param('pid');
  if (!(await c.env.DB.prepare('SELECT 1 FROM people WHERE id = ? AND group_id = ?').bind(pid, group.id).first())) stop(404, 'No existe esa persona');
  await withFreeName(c.env.DB, group.id, name, pid, async (names) =>
    !!(await c.env.DB.prepare(`UPDATE people SET name = ?1 WHERE id = ?2 AND group_id = ?3 AND ${nobodyNew('?3', '?4', '?2')}`).bind(name, pid, group.id, names).run()).meta.changes);
  return c.body(null, 204);
});

// Ocultar a alguien no toca sus notas: deja de salir al elegir mesa y sigue en el historial.
app.put('/api/groups/:gid/people/:pid/active', async (c) => {
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  const { active } = parse(z.object({ active: z.boolean() }), await json(c));
  if (active) {
    const name = await c.env.DB.prepare('SELECT name FROM people WHERE id = ? AND group_id = ?').bind(c.req.param('pid'), group.id).first<string>('name');
    if (name) await requireFreeName(c.env.DB, group.id, name, c.req.param('pid'));
  }
  const r = await c.env.DB.prepare('UPDATE people SET deleted_at = ? WHERE id = ? AND group_id = ?').bind(active ? null : Date.now(), c.req.param('pid'), group.id).run();
  if (!r.meta.changes) stop(404, 'No existe esa persona');
  return c.body(null, 204);
});

// Solo se borra a quien no sale en ninguna visita, ni siquiera en la papelera; al resto se le oculta.
app.delete('/api/groups/:gid/people/:pid', async (c) => {
  const db = c.env.DB, pid = c.req.param('pid');
  const { group } = await requireOwner(db, c.var.user, c.req.param('gid'));
  const used = await db.prepare("SELECT 1 FROM visits, json_each(visits.data, '$.diners') d WHERE group_id = ? AND d.value = ? LIMIT 1").bind(group.id, pid).first();
  if (used) stop(409, 'Tiene visitas y no se puede borrar. Puedes ocultar a esta persona');
  const [, r] = await db.batch([
    db.prepare('DELETE FROM invites WHERE group_id = ? AND person_id = ?').bind(group.id, pid),
    db.prepare('DELETE FROM people WHERE id = ? AND group_id = ? AND user_id IS NULL').bind(pid, group.id),
  ]);
  if (!r!.meta.changes) stop(409, 'Tiene cuenta en el grupo y no se puede borrar');
  return c.body(null, 204);
});

// Expulsar conserva visitas y notas: la persona queda como comensal sin cuenta. Se anulan las invitaciones para que no vuelva con un enlace que ya tenga.
app.post('/api/groups/:gid/people/:pid/expel', async (c) => {
  const db = c.env.DB, pid = c.req.param('pid');
  const { group } = await requireOwner(db, c.var.user, c.req.param('gid'));
  const m = await db.prepare('SELECT m.user_id, m.role FROM people p JOIN memberships m ON m.group_id = p.group_id AND m.user_id = p.user_id WHERE p.id = ? AND p.group_id = ?').bind(pid, group.id).first<{ user_id: string; role: 'owner' | 'member' }>();
  if (!m) return stop(404, 'Esa persona no tiene cuenta en el grupo');
  if (m.role === 'owner') stop(403, 'No se puede expulsar a quien administra el grupo');
  await db.batch([
    db.prepare('DELETE FROM memberships WHERE group_id = ? AND user_id = ?').bind(group.id, m.user_id),
    db.prepare('UPDATE people SET user_id = NULL WHERE group_id = ? AND user_id = ?').bind(group.id, m.user_id),
    revokeInvites(db, group.id),
  ]);
  return c.body(null, 204);
});

// Igual que en la v3: solo se ignoran las mayúsculas. lower() de SQLite no sirve porque se salta las letras con tilde.
const sameName = (a: string, b: string) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
async function activeNames(db: D1Database, gid: string, _: string, id: string) {
  const { results } = await db.prepare('SELECT name FROM people WHERE group_id = ? AND deleted_at IS NULL AND id <> ?').bind(gid, id).all<{ name: string }>();
  return JSON.stringify(results.map((p) => p.name));
}
async function requireFreeName(db: D1Database, gid: string, name: string, id: string) {
  const names = await activeNames(db, gid, name, id);
  if ((JSON.parse(names) as string[]).some((n) => sameName(n, name))) stop(409, 'Ya existe esa persona');
  return names;
}
/** SQL: desde que se leyeron esos nombres no ha aparecido ninguno más. */
const nobodyNew = (gid: string, names: string, id: string) => `NOT EXISTS (SELECT 1 FROM people WHERE group_id = ${gid} AND deleted_at IS NULL AND id <> ${id} AND name NOT IN (SELECT value FROM json_each(${names})))`;
/** Comprueba el nombre y escribe. Si entre medias ha entrado alguien, `write` devuelve falso y se vuelve a mirar: dos peticiones a la vez no dejan dos comensales iguales. */
async function withFreeName(db: D1Database, gid: string, name: string, id: string, write: (names: string) => Promise<boolean>, check = requireFreeName) {
  for (let i = 0; i < 20; i++) if (await write(await check(db, gid, name, id))) return;
  stop(409, 'El grupo está cambiando. Inténtalo otra vez');
}

/** Copia de esta app o de la antigua. Añade lo que falta y nunca cambia lo que ya existe, igual que hacía la v3. */
app.post('/api/groups/:gid/import', async (c) => {
  const db = c.env.DB;
  const a = await requireMember(db, c.var.user, c.req.param('gid'));
  const file = parse(z.object({
    people: z.array(z.object({ id: z.string().min(1).max(64), name: z.string().trim().min(1).max(60) })).max(500),
    visits: z.array(z.looseObject({ id: z.string().min(1).max(64) })).max(2000),
  }), await c.req.json().catch(() => stop(400, 'El archivo no es una copia válida')));
  const roster = Object.fromEntries(file.people.map((p) => [p.id, p]));
  const visits: VisitInput[] = [], bad: string[] = [];
  for (const v of file.visits) {
    try { visits.push('restaurantName' in v ? convert({ visits: { [v.id]: v as unknown as LegacyVisit }, people: roster })[0]!.visit : tidy(visitSchema.parse(v))); }
    catch (e) { bad.push(`«${String(v.restaurantName ?? v.restaurant ?? '') || v.id}»: ${(e instanceof z.ZodError && e.issues[0]?.message) || 'Datos no válidos'}`); }
  }
  if (bad.length) stop(400, `No se ha importado nada. ${bad.slice(0, 5).join('. ')}${bad.length > 5 ? `. Y ${bad.length - 5} más` : ''}`);

  const { results: people } = await db.prepare('SELECT id, group_id, name FROM people').all<{ id: string; group_id: string; name: string }>();
  const { results: rows } = await db.prepare('SELECT id, group_id FROM visits').all<{ id: string; group_id: string }>();
  // Si el identificador ya es de otro grupo, se deriva uno propio y estable: repetir la importación no duplica.
  const own = async (table: { id: string; group_id: string }[], id: string) => (table.some((r) => r.id === id && r.group_id !== a.group.id) ? (await sha256(`${a.group.id}:${id}`)).slice(0, 32) : id);
  const here = people.filter((p) => p.group_id === a.group.id);
  const ids = new Map<string, string>();
  const now = Date.now(), sql: D1PreparedStatement[] = [];
  let newPeople = 0, newVisits = 0;
  // Cada comensal del grupo se empareja una sola vez, primero por identificador: dos que se llaman igual en la copia siguen siendo dos.
  const free = [...here];
  const take = (ok: (h: (typeof here)[number]) => boolean) => { const i = free.findIndex(ok); return i < 0 ? undefined : free.splice(i, 1)[0]; };
  const incoming = [];
  for (const p of new Map(file.people.map((x) => [x.id, x])).values()) { const id = await own(people, p.id); incoming.push({ p, id, match: take((h) => h.id === id) }); }
  for (const { p, id, match } of incoming) {
    const person = match ?? take((h) => sameName(h.name, p.name));
    ids.set(p.id, person?.id ?? id);
    if (person) continue;
    sql.push(db.prepare('INSERT INTO people (id, group_id, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(id, a.group.id, p.name, now));
    newPeople++;
  }
  const to = (id: string) => ids.get(id) ?? stop(400, 'Falta algún comensal en la copia');
  const keys = <T,>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).map(([k, x]) => [to(k), x]));
  const plate = (p: VisitInput['mains'][number]) => ({ ...p, scores: keys(p.scores), skipped: p.skipped.map(to), ...(p.dinerId ? { dinerId: to(p.dinerId) } : {}) });
  const used = await groupPlaces(db, a.group.id), citiesOf = await manyCityRows(db, [...visits, ...used].map((v) => v.city));
  for (const raw of visits) {
    const id = await own(rows, raw.id);
    if (rows.some((r) => r.id === id)) continue;
    const { visit: v, rename } = settle({ ...raw, id }, citiesOf, used);
    for (const u of rename) Object.assign(u, { city: v.city, country: v.country });
    used.push(v);
    rows.push({ id, group_id: a.group.id });
    const m: VisitInput = { ...v, diners: v.diners.map(to), starters: v.starters.map(plate), mains: v.mains.map(plate), desserts: v.desserts.map(plate), adjustments: keys(v.adjustments) };
    sql.push(...renameCity(db, rename, v), insertVisit(db, a.group.id, m, a.user.id, now), history(db, id, 1, 'import', a.user.id, now));
    newVisits++;
  }
  if (sql.length) await db.batch(sql);
  return c.json({ people: newPeople, visits: newVisits });
});

// ── Invitaciones ────────────────────────────────────────────────────────────
app.post('/api/groups/:gid/invites', async (c) => {
  const db = c.env.DB;
  const a = await requireMember(db, c.var.user, c.req.param('gid'));
  const { personId } = parse(z.object({ personId: z.string().optional() }), await json(c));
  if (a.group.isPublic && (!a.owner || !personId)) stop(403, 'En este grupo solo se invita a una persona concreta, y lo hace quien la administra');
  if (personId) {
    const p = await db.prepare('SELECT user_id FROM people WHERE id = ? AND group_id = ? AND deleted_at IS NULL').bind(personId, a.group.id).first<{ user_id: string | null }>();
    if (!p) stop(404, 'No existe esa persona');
    if (p!.user_id) stop(409, 'Esa persona ya tiene cuenta');
  }
  const token = randomToken();
  await db.prepare('INSERT INTO invites (token_hash, group_id, person_id, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), a.group.id, personId ?? null, Date.now() + INVITE_MS).run();
  return c.json({ url: new URL(`/unirse/${token}`, c.req.url).href }, 201);
});

// Las personales ya usadas se conservan: quien entró con una puede volver a abrirla.
const revokeInvites = (db: D1Database, gid: string) => db.prepare('DELETE FROM invites WHERE group_id = ? AND used_at IS NULL').bind(gid);
app.delete('/api/groups/:gid/invites', async (c) => {
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  await revokeInvites(c.env.DB, group.id).run();
  return c.body(null, 204);
});

const bare = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const USED = 'Esta invitación ya no vale: ha caducado, se ha anulado o ya se ha usado. Pide otra.';
async function findInvite(db: D1Database, token: string) {
  const i = await db.prepare(`SELECT i.token_hash, i.group_id, i.role, i.person_id, i.used_at, g.name, g.is_public, p.name AS person FROM invites i
    JOIN groups g ON g.id = i.group_id AND g.deleted_at IS NULL LEFT JOIN people p ON p.id = i.person_id
    WHERE i.token_hash = ? AND i.expires_at > ?`).bind(await sha256(token), Date.now())
    .first<{ token_hash: string; group_id: string; role: 'owner' | 'member'; person_id: string | null; used_at: number | null; name: string; is_public: number; person: string | null }>();
  return i ?? stop(410, USED);
}

app.get('/api/invites/:token', async (c) => {
  const db = c.env.DB;
  const i = await findInvite(db, c.req.param('token'));
  const claimable = i.person_id ? [] : (await db.prepare('SELECT id, name FROM people WHERE group_id = ? AND user_id IS NULL AND deleted_at IS NULL').bind(i.group_id).all<{ id: string; name: string }>()).results.sort(byName);
  const member = c.var.user && await db.prepare('SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ?').bind(i.group_id, c.var.user.id).first();
  // Quien ya la usó puede volver a abrirla desde otro navegador o desde la app instalada.
  if (i.used_at && !member) stop(410, USED);
  return c.json<InviteInfo>({ groupId: i.group_id, groupName: i.name, isPublic: !!i.is_public, person: i.person, claimable, alreadyMember: !!member });
});

app.post('/api/invites/:token', async (c) => {
  const user = need(c.var.user);
  const db = c.env.DB;
  const i = await findInvite(db, c.req.param('token'));
  const { personId, name = user.name } = parse(nameSchema.partial().extend({ personId: z.string().optional() }), await json(c));
  const now = Date.now();
  if (await db.prepare('SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ?').bind(i.group_id, user.id).first()) return c.json({ groupId: i.group_id });
  if (i.used_at) stop(410, USED);

  const target = i.person_id ?? personId;
  // Se comprueba en la misma escritura que la invitación no se ha anulado ni usado mientras tanto.
  const valid = 'EXISTS (SELECT 1 FROM invites WHERE token_hash = ?5 AND used_at IS NULL)';
  const join = 'INSERT INTO memberships (group_id, user_id, role, created_at) SELECT ?1, ?2, ?3, ?4';
  if (!target) {
    const id = crypto.randomUUID(), free = `${valid} AND ${nobodyNew('?1', '?6', '?7')}`;
    await withFreeName(db, i.group_id, name, id, async (names) => {
      // Un doble toque llega aquí ya dentro del grupo.
      if (await db.prepare('SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ?').bind(i.group_id, user.id).first()) return true;
      // Tampoco cuentan las tildes: quien se une puede ser «Martín» y estar apuntado como «Martin».
      if ((JSON.parse(names) as string[]).some((n) => bare(n) === bare(name))) stop(409, `Ya hay alguien que se llama ${name} en el grupo. Elígelo si eres tú, o entra con otro nombre`);
      const [joined] = await db.batch([
        db.prepare(`INSERT INTO people (id, group_id, name, user_id, created_at) SELECT ?7, ?1, ?3, ?2, ?4 WHERE ${free} ON CONFLICT DO NOTHING`).bind(i.group_id, user.id, name, now, i.token_hash, names, id),
        db.prepare(`${join} WHERE EXISTS (SELECT 1 FROM people WHERE id = ?5) ON CONFLICT DO NOTHING`).bind(i.group_id, user.id, i.role, now, id),
      ]);
      if (joined!.meta.changes) return true;
      await findInvite(db, c.req.param('token')); // anulada mientras tanto
      return false;
    }, activeNames);
    return c.json({ groupId: i.group_id });
  }
  // Todo o nada: la invitación personal solo se gasta si quien la usa queda vinculado y dentro del grupo.
  const [linked] = await db.batch([
    db.prepare(`UPDATE people SET user_id = ? WHERE id = ? AND group_id = ? AND user_id IS NULL AND deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM invites WHERE token_hash = ? AND used_at IS NULL)`).bind(user.id, target, i.group_id, i.token_hash),
    db.prepare(`${join} WHERE EXISTS (SELECT 1 FROM people WHERE id = ?5 AND user_id = ?2) ON CONFLICT DO NOTHING`).bind(i.group_id, user.id, i.role, now, target),
    db.prepare('UPDATE invites SET used_at = ?1 WHERE token_hash = ?3 AND person_id IS NOT NULL AND used_at IS NULL AND EXISTS (SELECT 1 FROM people WHERE id = ?4 AND user_id = ?2)').bind(now, user.id, i.token_hash, target),
  ]);
  if (!linked!.meta.changes) {
    const p = await db.prepare('SELECT user_id, deleted_at FROM people WHERE id = ? AND group_id = ?').bind(target, i.group_id).first<{ user_id: string | null; deleted_at: number | null }>();
    // Un doble toque llega aquí con la persona ya vinculada a quien la pide.
    if (p?.user_id !== user.id && !(await db.prepare('SELECT 1 FROM invites WHERE token_hash = ? AND used_at IS NULL').bind(i.token_hash).first())) stop(410, USED);
    if (p?.user_id !== user.id) stop(409, !p ? 'No existe esa persona' : p.user_id ? 'Esa persona ya está vinculada a otra cuenta' : 'Esa persona está oculta en el grupo. Pide que la vuelvan a mostrar y abre otra vez la invitación');
  }
  return c.json({ groupId: i.group_id });
});

// ── Visitas ─────────────────────────────────────────────────────────────────
const visitFields = (v: VisitInput) => {
  const { diners, mainShared, starters, mains, desserts, adjustments, pricePerPerson, note } = v;
  return [v.restaurant, v.category, v.city, v.country, v.visitedAt, breakdown(v).final, JSON.stringify({ diners, mainShared, starters, mains, desserts, adjustments, pricePerPerson, note })];
};
const insertVisit = (db: D1Database, gid: string, v: VisitInput, userId: string, now: number) =>
  db.prepare('INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, score, data, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(v.id, gid, ...visitFields(v), userId, now, now);

const history = (db: D1Database, id: string, version: number, action: string, userId: string, at: number) =>
  db.prepare(`INSERT INTO visit_history (visit_id, version, action, user_id, snapshot, at)
    SELECT id, version, ?3, ?4, json_object('restaurant', restaurant, 'category', category, 'city', city, 'country', country, 'visitedAt', visited_at, 'score', score, 'data', json(data)), ?5
    FROM visits WHERE id = ?1 AND version = ?2 AND updated_at = ?5 ON CONFLICT DO NOTHING`).bind(id, version, action, userId, at);

/** Si esta misma cuenta ya guardó justo esto sobre esa versión y se perdió la respuesta. Lo que haya pasado después no lo convierte en un conflicto. */
async function landed(db: D1Database, v: VisitInput, baseVersion: number, userId: string) {
  const shot = await db.prepare('SELECT snapshot FROM visit_history WHERE visit_id = ? AND version = ? AND user_id = ? AND action IN (\'create\', \'update\')').bind(v.id, baseVersion + 1, userId).first<string>('snapshot');
  if (!shot) return false;
  const { data, ...s } = JSON.parse(shot), [restaurant, category, , , visitedAt, , mine] = visitFields(v);
  const rowsOf = await manyCityRows(db, [v.city, s.city]);
  return cityId(rowsOf, s) === cityId(rowsOf, v) && JSON.stringify([s.restaurant, s.category, s.visitedAt, data]) === JSON.stringify([restaurant, category, visitedAt, JSON.parse(mine as string)]);
}

/** Desde esa versión solo ha entrado y salido de la papelera: el contenido es el mismo. */
async function untouched(db: D1Database, id: string, from: number, to: number) {
  const moves = await db.prepare("SELECT count(*) AS n FROM visit_history WHERE visit_id = ? AND version > ? AND version <= ? AND action IN ('delete', 'restore')").bind(id, from, to).first<number>('n');
  return from > 0 && moves === to - from;
}

const rowById = (db: D1Database, gid: string, id: string) => db.prepare('SELECT * FROM visits WHERE id = ? AND group_id = ?').bind(id, gid).first<VisitRow>();

/** Crea o actualiza. Es idempotente: la cola del móvil puede reenviar sin duplicar ni pisar cambios ajenos. */
app.put('/api/groups/:gid/visits/:vid', async (c) => {
  const db = c.env.DB;
  const a = await requireMember(db, c.var.user, c.req.param('gid'));
  const body = parse(z.object({ visit: visitSchema, baseVersion: z.number().int().min(0) }), await json(c));
  if (body.visit.id !== c.req.param('vid')) stop(400, 'El identificador no coincide');

  const { results } = await db.prepare('SELECT id FROM people WHERE group_id = ?').bind(a.group.id).all<{ id: string }>();
  const known = new Set(results.map((p) => p.id));
  if (body.visit.diners.some((d) => !known.has(d))) stop(400, 'Hay comensales que no son del grupo');

  // Si otra petición a la vez se ha adelantado, se vuelve a mirar: puede ser esta misma visita, repetida.
  const write = async () => {
    const old = await db.prepare('SELECT * FROM visits WHERE id = ?').bind(body.visit.id).first<VisitRow>();
    const used = await groupPlaces(db, a.group.id);
    const rowsOf = await manyCityRows(db, [body.visit, ...(old ? [old] : []), ...namesakes(used, body.visit)].map((x) => x.city));
    const { visit: v, rename } = settle(tidy(body.visit), rowsOf, used, old);
    const fields = visitFields(v), now = Date.now();
    if (old) {
      if (old.group_id !== a.group.id) stop(409, 'Ese identificador ya existe');
      if ((old.deleted_at || old.version !== body.baseVersion + 1) && await landed(db, v, body.baseVersion, a.user.id)) {
        const still = !old.deleted_at && await untouched(db, v.id, body.baseVersion + 1, old.version);
        return c.json({ ...toVisit(old, a.user, a), ...(still ? { still } : { landed: true }), ...(old.deleted_at && { deleted: true }) });
      }
      if (old.deleted_at) stop(410, 'Esta visita está en la papelera');
      // En una subida repetida, la ciudad puede haberse guardado ya con la forma de las demás visitas.
      const city = old.version !== body.baseVersion && cityId(rowsOf, old) === cityId(rowsOf, v) ? v : old;
      const same = [old.restaurant, old.category, city.city, city.country, old.visited_at, old.score, old.data].every((x, i) => x === fields[i]);
      if (same) {
        // Quién guardó esta versión: así el móvil distingue su propia subida, si perdió la respuesta, de un cambio ajeno que coincide.
        const mine = await db.prepare('SELECT 1 FROM visit_history WHERE visit_id = ? AND version = ? AND user_id = ?').bind(v.id, old.version, a.user.id).first();
        return c.json({ ...toVisit(old, a.user, a), mine: !!mine });
      }
      if (!toVisit(old, a.user, a).canEdit) stop(403, 'Solo puede editarla quien la creó o quien administra el grupo');
      if (old.version !== body.baseVersion && !await untouched(db, v.id, body.baseVersion, old.version)) stop(409, 'Otra persona ha cambiado esta visita');
      const [r] = await db.batch([
        db.prepare('UPDATE visits SET restaurant = ?, category = ?, city = ?, country = ?, visited_at = ?, score = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL')
          .bind(...fields, now, v.id, old.version),
        history(db, v.id, old.version + 1, 'update', a.user.id, now),
        ...renameCity(db, rename, v),
      ]);
      if (!r!.meta.changes) return;
    } else {
      // Solo pasa si se ha vuelto a importar el grupo: guardarla ahora recuperaría una visita que ya no está.
      if (body.baseVersion) stop(410, 'Esta visita ya no está en el grupo');
      const [r] = await db.batch([
        insertVisit(db, a.group.id, v, a.user.id, now),
        history(db, v.id, 1, 'create', a.user.id, now),
        ...renameCity(db, rename, v),
      ]);
      if (!r!.meta.changes) return;
    }
    return c.json(toVisit((await rowById(db, a.group.id, v.id))!, a.user, a), old ? 200 : 201);
  };
  return await write() ?? await write() ?? stop(409, 'Otra persona ha cambiado esta visita');
});

for (const [action, from, method] of [['delete', 'IS NULL', 'delete'], ['restore', 'IS NOT NULL', 'post']] as const) {
  app[method](`/api/groups/:gid/visits/:vid${action === 'restore' ? '/restore' : ''}`, async (c) => {
    const db = c.env.DB;
    const a = await requireMember(db, c.var.user, c.req.param('gid')!);
    const row = await rowById(db, a.group.id, c.req.param('vid')!) ?? stop(404, 'No existe esa visita');
    if (!toVisit(row, a.user, a).canEdit) stop(403, 'Solo puede hacerlo quien la creó o quien administra el grupo');
    const now = Date.now(), used = action === 'restore' ? await groupPlaces(db, a.group.id) : [];
    const { visit: { city, country }, rename } = settle(row, await manyCityRows(db, [row, ...namesakes(used, row)].map((x) => x.city)), used, row);
    await db.batch([
      db.prepare(`UPDATE visits SET deleted_at = ?, city = ?, country = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at ${from}`).bind(action === 'delete' ? now : null, city, country, now, row.id, row.version),
      history(db, row.id, row.version + 1, action, a.user.id, now),
      ...renameCity(db, rename, { city, country }),
    ]);
    return c.body(null, 204);
  });
}

app.get('/api/groups/:gid/trash', async (c) => {
  const a = await requireMember(c.env.DB, c.var.user, c.req.param('gid'));
  const { results } = await c.env.DB.prepare('SELECT * FROM visits WHERE group_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100').bind(a.group.id).all<VisitRow>();
  return c.json(results.map((v) => toVisit(v, a.user, a)).filter((v) => v.canEdit));
});

app.all('/api/*', (c) => c.json({ error: 'No encontrado' }, 404));

// Aquí solo llega lo que no es un fichero. Las rutas de la app reciben su página; un fichero de otra versión, un 404 que nadie debe guardar.
app.get('*', (c) => (/^\/(assets|auth)\//.test(c.req.path) || !c.env.ASSETS ? c.body(null, 404, { 'Cache-Control': 'no-store' }) : c.env.ASSETS.fetch(new Request(new URL('/', c.req.url), c.req.raw))));

export default app;
