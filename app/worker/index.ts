import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { canonical, cityKey, joined, MAX_PREFIX, namesIn, searchRows, shortRows, type CityRow } from '../shared/cities.ts';
import { countryName } from '../shared/countries.ts';
import { convert, type LegacyVisit } from '../shared/legacy.ts';
import { breakdown } from '../shared/scoring.ts';
import { visitSchema, type GroupSummary, type InviteInfo, type Me, type Person, type Role, type Visit, type VisitInput } from '../shared/types.ts';
import { tidy, TRASH_PAGE } from '../shared/visit.ts';
import { currentUser, devLogin, devLoginEnabled, finishGoogle, randomToken, sha256, signOut, startGoogle, type User } from './auth.ts';

export interface App {
  Bindings: { DB: D1Database; ASSETS?: Fetcher; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; DEV_LOGIN?: string; /** Es la repetición de una petición que ha chocado con otra. */ again?: boolean };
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

/** Otra petición a la vez ha borrado la cuenta de quien escribe, o ya la ha unido al grupo con otra invitación. */
const CROSSED = /FOREIGN KEY constraint failed|UNIQUE constraint failed: people\.group_id, people\.user_id/;
app.onError(async (err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  // No se ha escrito nada: se repite una vez, y ya responde según lo que hay ahora. Si vuelve a chocar, es que era otra cosa.
  if (CROSSED.test(err.message) && c.req.method !== 'GET' && !c.env.again) return app.fetch(new Request(c.req.url, { method: c.req.method, headers: c.req.raw.headers, body: await c.req.text() }), { ...c.env, again: true });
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
      EXISTS (SELECT 1 FROM memberships m JOIN groups b ON b.id = m.group_id WHERE b.is_public = 1 AND m.user_id = ?1) AS founder,
      EXISTS (SELECT 1 FROM memberships WHERE group_id = g.id AND user_id <> ?1 AND role = 'owner') AS shared
    FROM groups g WHERE g.id = ?2 AND g.deleted_at IS NULL`)
    .bind(user?.id ?? '', groupId).first<{ id: string; name: string; is_public: number; role: 'owner' | 'member' | null; founder: number; shared: number }>();
  const role: Role | null = g?.role ?? (g?.founder ? 'founder' : g?.is_public ? 'guest' : null);
  if (!g || !role) return stop(404, 'Ese grupo no existe o ya no estás en él');
  const group: GroupSummary = { id: g.id, name: g.name, isPublic: !!g.is_public, role, ...(role === 'owner' && !!g.shared && { shared: true }) };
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

interface Access { member: boolean; owner: boolean }
const canEdit = (r: VisitRow, user: User | null, a: Access) => a.owner || (a.member && !!user && r.created_by === user.id);
const toVisit = (r: VisitRow, user: User | null, a: Access): Visit => ({
  ...(JSON.parse(r.data) as Pick<VisitInput, 'diners' | 'mainShared' | 'starters' | 'mains' | 'desserts' | 'adjustments' | 'pricePerPerson' | 'note'>),
  id: r.id, restaurant: r.restaurant, category: r.category, city: r.city, country: r.country, visitedAt: r.visited_at,
  score: r.score, version: r.version, createdBy: r.created_by, canEdit: canEdit(r, user, a),
});

async function listGroups(db: D1Database, user: User | null): Promise<GroupSummary[]> {
  const { results } = await db.prepare(`
    SELECT g.id, g.name, g.is_public, m.role, (SELECT 1 FROM memberships x JOIN groups b ON b.id = x.group_id WHERE b.is_public = 1 AND x.user_id = ?1) AS founder,
      g.is_public = 0 AND m.role IS NOT NULL AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.group_id = g.id AND x.user_id <> ?1) AS alone
    FROM groups g LEFT JOIN memberships m ON m.group_id = g.id AND m.user_id = ?1
    WHERE g.deleted_at IS NULL AND (g.is_public = 1 OR m.role IS NOT NULL OR founder = 1)`)
    .bind(user?.id ?? '').all<{ id: string; name: string; is_public: number; role: 'owner' | 'member' | null; founder: number | null; alone: number }>();
  // Primero el público y después los propios.
  results.sort((a, b) => b.is_public - a.is_public || Number(!a.role) - Number(!b.role) || byName(a, b));
  return results.map((g) => ({ id: g.id, name: g.name, isPublic: !!g.is_public, role: g.role ?? (g.founder ? 'founder' : 'guest'), ...(!!g.alone && { alone: true }) }));
}

// ── Ciudades ────────────────────────────────────────────────────────────────
const prefixesOf = (text: string) => { const q = cityKey(text); return Array.from({ length: Math.max(0, Math.min(q.length, MAX_PREFIX) - 2) }, (_, i) => q.slice(0, i + 3)); };
async function cityRows(db: D1Database, text: string): Promise<CityRow[]> {
  const prefixes = prefixesOf(text);
  if (!prefixes.length) return shortRows(text);
  const rows = await db.prepare('SELECT rows FROM cities WHERE prefix IN (SELECT value FROM json_each(?)) ORDER BY length(prefix) DESC LIMIT 1').bind(JSON.stringify(prefixes)).first<string>('rows');
  return rows ? JSON.parse(rows) : [];
}
/** Tal cual y, si es un nombre doble, cada uno por su lado: «Alicante/Alacant». Con el artículo detrás («Coruña, A»), también en su sitio. */
const spelled = (city: string) => [...new Set([city, ...namesIn(city)])];
/** Las filas de muchas ciudades con dos consultas: primero qué prefijos existen y después solo el más largo de cada una. */
async function manyCityRows(db: D1Database, cities: string[]): Promise<(city: string) => CityRow[]> {
  const inList = (xs: Iterable<string>) => JSON.stringify([...new Set(xs)]), prefixes = new Map([...new Set(cities.flatMap(spelled))].map((c) => [c, prefixesOf(c)]));
  const { results } = await db.prepare('SELECT prefix FROM cities WHERE prefix IN (SELECT value FROM json_each(?))').bind(inList([...prefixes.values()].flat())).all<{ prefix: string }>();
  const exist = new Set(results.map((r) => r.prefix)), longest = new Map([...prefixes].map(([c, ps]) => [c, ps.findLast((p) => exist.has(p)) ?? '']));
  const found = await db.prepare('SELECT prefix, rows FROM cities WHERE prefix IN (SELECT value FROM json_each(?))').bind(inList(longest.values())).all<{ prefix: string; rows: string }>();
  const rows = new Map(found.results.map((r) => [r.prefix, JSON.parse(r.rows) as CityRow[]]));
  const rowsOf = (name: string) => rows.get(longest.get(name)!) ?? shortRows(name);
  return (city) => joined(spelled(city).flatMap(rowsOf));
}
type City = Pick<VisitRow, 'city' | 'country'>;
/**
 * Con qué nombre se enseña cada ciudad: el de la lista o, si no está o hay duda, el que se escribió. El país, siempre el de la lista si se reconoce («Inglaterra», «EEUU»).
 * En la base queda siempre lo que escribió cada cual. Se decide al leer, y cada visita por separado: así un restaurante no se parte aunque sus visitas
 * lleven la ciudad escrita de varias formas, y guardar una visita no toca las demás.
 */
async function cityNames(db: D1Database, places: City[]) {
  const rowsOf = await manyCityRows(db, places.map((p) => p.city));
  return ({ city, country }: City): City => {
    const rows = rowsOf(city), hit = rows.some((r) => r[0] === city && r[2] === country) ? undefined : canonical(rows, city, country);
    return hit ? { city: hit.city, country: hit.country } : { city, country: countryName(country) };
  };
}
const sameCity = (a: City, b: City) => a.city === b.city && a.country === b.country;
/** Las visitas tal como salen de la API, por cualquier ruta. */
async function present(db: D1Database, rows: VisitRow[], user: User | null, a: Access): Promise<Visit[]> {
  const shown = await cityNames(db, rows);
  return rows.map((r) => toVisit({ ...r, ...shown(r) }, user, a));
}
app.get('/api/cities', async (c) => {
  const q = (c.req.query('q') ?? '').slice(0, 80);
  const hits = searchRows(await cityRows(c.env.DB, q), q), names = namesIn(q);
  // Un nombre doble que no está así se busca por los dos, y uno con el artículo detrás, con él delante.
  return c.json(hits.length || names[0] === q ? hits : searchRows(joined((await Promise.all(names.map((n) => cityRows(c.env.DB, n)))).flat()), q));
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
    // El público no lo hereda nadie: si no lo administra otra persona, esto falla y con ello el lote entero. Se mira en la propia escritura, por si se borran dos cuentas a la vez.
    db.prepare(`UPDATE memberships SET role = NULL WHERE user_id = ?1 AND role = 'owner' AND group_id IN (SELECT id FROM groups WHERE is_public = 1)
      AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.group_id = memberships.group_id AND x.role = 'owner' AND x.user_id <> ?1)`).bind(user.id),
    // Un grupo privado no se queda sin administrador: hereda el miembro más antiguo. Si no queda nadie, va a la papelera.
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
  ]).catch((e: Error) => { throw /NOT NULL constraint failed: memberships\.role/.test(e.message) ? new HTTPException(409, { message: 'No se ha borrado nada: nadie más administra el ranking de los fundadores. Podrás borrar tu cuenta cuando también lo administre otra persona' }) : e; });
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
    visits: await present(db, visits.results, user, a),
  });
});

app.patch('/api/groups/:gid', async (c) => {
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  const { name } = parse(nameSchema, await json(c));
  await c.env.DB.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, group.id).run();
  return c.body(null, 204);
});

// Aquí y en lo que sigue, repetir lo que ya está hecho se da por hecho: el móvil lo repite si se perdió la respuesta.
app.delete('/api/groups/:gid', async (c) => {
  // De un grupo borrado solo lo sabe quien lo administraba. A los demás se les responde como siempre.
  const gone = c.var.user && await c.env.DB.prepare("SELECT 1 FROM groups g JOIN memberships m ON m.group_id = g.id WHERE g.id = ? AND g.deleted_at IS NOT NULL AND m.user_id = ? AND m.role = 'owner'").bind(c.req.param('gid'), c.var.user.id).first();
  if (gone) return c.body(null, 204);
  const { group } = await requireOwner(c.env.DB, c.var.user, c.req.param('gid'));
  if (group.isPublic) stop(403, 'Este grupo no se puede borrar');
  await c.env.DB.prepare('UPDATE groups SET deleted_at = ? WHERE id = ?').bind(Date.now(), group.id).run();
  return c.body(null, 204);
});

app.post('/api/groups/:gid/leave', async (c) => {
  const user = need(c.var.user), gid = c.req.param('gid'), db = c.env.DB;
  const here = await db.prepare('SELECT g.is_public FROM memberships m JOIN groups g ON g.id = m.group_id AND g.deleted_at IS NULL WHERE m.group_id = ? AND m.user_id = ?').bind(gid, user.id).first<{ is_public: number }>();
  // Quien no está ya ha salido. Es la misma respuesta para un grupo ajeno y para uno que no existe.
  if (!here) return c.body(null, 204);
  if (here.is_public) stop(403, 'De este grupo no se puede salir');
  // Quien administra solo sale si queda otra persona administrando. Se mira en la propia escritura: si salen dos a la vez, la segunda se queda.
  const [left] = await db.batch([
    db.prepare("DELETE FROM memberships WHERE group_id = ?1 AND user_id = ?2 AND (role = 'member' OR EXISTS (SELECT 1 FROM memberships WHERE group_id = ?1 AND user_id <> ?2 AND role = 'owner'))").bind(gid, user.id),
    db.prepare('UPDATE people SET user_id = NULL WHERE group_id = ?1 AND user_id = ?2 AND NOT EXISTS (SELECT 1 FROM memberships WHERE group_id = ?1 AND user_id = ?2)').bind(gid, user.id),
  ]);
  if (!left!.meta.changes && await db.prepare('SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ?').bind(gid, user.id).first()) stop(400, 'Nadie más administra este grupo: bórralo en lugar de salir');
  return c.body(null, 204);
});

// ── Comensales ──────────────────────────────────────────────────────────────
app.post('/api/groups/:gid/people', async (c) => {
  const { group } = await requireMember(c.env.DB, c.var.user, c.req.param('gid'));
  const { name, id } = parse(nameSchema.extend({ id: z.uuid() }), await json(c));
  // Repetir la misma petición no es un error, aunque después se le haya cambiado el nombre y otro lleve el suyo.
  if (await c.env.DB.prepare('SELECT 1 FROM people WHERE id = ? AND group_id = ?').bind(id, group.id).first()) return c.json<Person>({ id, name, linked: false, isMe: false, active: true }, 201);
  await withFreeName(c.env.DB, group.id, name, id, async (names) => {
    const r = await c.env.DB.prepare(`INSERT INTO people (id, group_id, name, created_at) SELECT ?1, ?2, ?3, ?4 WHERE ${nobodyNew('?2', '?5', '?1')} ON CONFLICT DO NOTHING`).bind(id, group.id, name, Date.now(), names).run();
    // La misma petición, a la vez.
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
  const db = c.env.DB, pid = c.req.param('pid'), name = await db.prepare('SELECT name FROM people WHERE id = ? AND group_id = ?').bind(pid, group.id).first<string>('name') ?? stop(404, 'No existe esa persona');
  if (!active) await db.prepare('UPDATE people SET deleted_at = ? WHERE id = ? AND group_id = ?').bind(Date.now(), pid, group.id).run();
  // Con el nombre que se ha comprobado: también se le puede haber cambiado mientras.
  else await withFreeName(db, group.id, name, pid, async (names) =>
    !!(await db.prepare(`UPDATE people SET deleted_at = NULL WHERE id = ?1 AND group_id = ?2 AND name = ?4 AND ${nobodyNew('?2', '?3', '?1')}`).bind(pid, group.id, names, name).run()).meta.changes);
  return c.body(null, 204);
});

// Solo se borra a quien no sale en ninguna visita, ni siquiera en la papelera; al resto se le oculta.
app.delete('/api/groups/:gid/people/:pid', async (c) => {
  const db = c.env.DB, pid = c.req.param('pid');
  const { group } = await requireOwner(db, c.var.user, c.req.param('gid'));
  // Se mira en la propia escritura: a la vez puede estar entrando una visita suya. La otra mitad está en `seated`.
  const used = "EXISTS (SELECT 1 FROM visits, json_each(visits.data, '$.diners') d WHERE visits.group_id = ?2 AND d.value = ?1)";
  await db.batch([
    db.prepare(`DELETE FROM invites WHERE person_id = ?1 AND group_id = ?2 AND NOT ${used} AND EXISTS (SELECT 1 FROM people WHERE id = ?1 AND user_id IS NULL)`).bind(pid, group.id),
    db.prepare(`DELETE FROM people WHERE id = ?1 AND group_id = ?2 AND user_id IS NULL AND NOT ${used}`).bind(pid, group.id),
  ]);
  const left = await db.prepare(`SELECT ${used} AS used FROM people WHERE id = ?1 AND group_id = ?2`).bind(pid, group.id).first<number>('used');
  if (left !== null) stop(409, left ? 'Tiene visitas y no se puede borrar. Puedes ocultar a esta persona' : 'Tiene cuenta en el grupo y no se puede borrar');
  return c.body(null, 204);
});

// Expulsar conserva visitas y notas: la persona queda como comensal sin cuenta. Se anulan las invitaciones para que no vuelva con un enlace que ya tenga.
app.post('/api/groups/:gid/people/:pid/expel', async (c) => {
  const db = c.env.DB, pid = c.req.param('pid');
  const { group } = await requireOwner(db, c.var.user, c.req.param('gid'));
  const m = await db.prepare('SELECT p.user_id, m.role FROM people p LEFT JOIN memberships m ON m.group_id = p.group_id AND m.user_id = p.user_id WHERE p.id = ? AND p.group_id = ?').bind(pid, group.id).first<{ user_id: string | null; role: 'owner' | 'member' | null }>();
  if (!m) return stop(404, 'No existe esa persona');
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
/** SQL: desde que se leyeron esos nombres no ha aparecido ninguno más. `ids`: los que no cuentan. */
const nobodyNew = (gid: string, names: string, ids: string) => `NOT EXISTS (SELECT 1 FROM people WHERE group_id = ${gid} AND deleted_at IS NULL AND id NOT IN (${ids}) AND name NOT IN (SELECT value FROM json_each(${names})))`;
/** Comprueba el nombre y escribe. Si entre medias ha entrado alguien, `write` devuelve falso y se vuelve a mirar: dos peticiones a la vez no dejan dos comensales iguales. */
async function withFreeName(db: D1Database, gid: string, name: string, id: string, write: (names: string) => Promise<boolean>, check = requireFreeName) {
  for (let i = 0; i < 20; i++) if (await write(await check(db, gid, name, id))) return;
  stop(409, 'El grupo está cambiando. Inténtalo otra vez');
}

/**
 * Copia de esta app o de la antigua. Añade lo que falta y nunca cambia lo que ya existe, igual que hacía la v3.
 * El móvil parte las grandes (src/screens/Data.tsx), siempre con todos los comensales. `check`: dice si vale, sin guardar nada.
 */
app.post('/api/groups/:gid/import', async (c) => {
  const db = c.env.DB;
  const a = await requireMember(db, c.var.user, c.req.param('gid'));
  const file = parse(z.object({
    people: z.array(z.looseObject({ id: z.string().min(1).max(64) })).max(500),
    visits: z.array(z.looseObject({ id: z.string().min(1).max(64) })).max(2000),
    check: z.boolean().optional(),
    /** Comensales que en la copia entera solo salen en visitas borradas en la v3: en una parte suelta no se puede saber. */
    erased: z.array(z.string()).max(500).optional(),
  }), await c.req.json().catch(() => stop(400, 'El archivo no es una copia válida')));

  // Si el identificador ya es de otro grupo, se deriva uno propio y estable: repetir la importación no duplica.
  const derived = new Map(await Promise.all([...file.people, ...file.visits].map(async ({ id }) => [id, (await sha256(`${a.group.id}:${id}`)).slice(0, 32)] as const)));
  const both = (xs: { id: string }[]) => JSON.stringify(xs.flatMap((x) => [x.id, derived.get(x.id)]));
  const { results: people } = await db.prepare('SELECT id, group_id, name, deleted_at FROM people WHERE group_id = ? OR id IN (SELECT value FROM json_each(?))').bind(a.group.id, both(file.people)).all<{ id: string; group_id: string; name: string; deleted_at: number | null }>();
  const { results: rows } = await db.prepare('SELECT id, group_id, deleted_at FROM visits WHERE id IN (SELECT value FROM json_each(?))').bind(both(file.visits)).all<{ id: string; group_id: string; deleted_at: number | null }>();
  const own = (table: { id: string; group_id: string }[], id: string) => (table.some((r) => r.id === id && r.group_id !== a.group.id) ? derived.get(id)! : id);
  /** Lo que ya hay en este grupo con ese identificador o con el derivado. */
  const mine = <T extends { id: string; group_id: string }>(table: T[], id: string) => table.find((r) => r.group_id === a.group.id && (r.id === id || r.id === derived.get(id)));

  // Las que se borraron en la v3 antes de copiarla: aquí no están ni en la papelera, y un móvil atrasado aún puede tenerlas. Sin la tabla (migración 0003) no se sabe.
  const { results: erased } = await db.prepare('SELECT id FROM deleted_visits WHERE group_id = ? AND id IN (SELECT value FROM json_each(?))').bind(a.group.id, JSON.stringify(file.visits.map((v) => v.id))).all<{ id: string }>()
    .catch((e: Error) => { if (/no such table/.test(e.message)) return { results: [] }; throw e; });
  // Lo que ya está se salta sin mirar cómo viene: puede estar estropeado en la copia y arreglado aquí.
  const deleted = new Set<string>(), trashed = new Set<string>(), fresh = file.visits.filter((v) => {
    const there = mine(rows, v.id), gone = !there && erased.some((r) => r.id === v.id);
    if (there?.deleted_at) trashed.add(there.id);
    if (gone) deleted.add(v.id);
    return !there && !gone;
  });
  // De quien ya está vale el nombre de aquí. A quien no lo tiene se le trata como si faltara: solo importa si sale en una visita nueva.
  const roster = new Map(file.people.flatMap((p) => { const name = nameSchema.safeParse(p).data?.name ?? mine(people, p.id)?.name; return name ? [[p.id, { id: p.id, name }] as const] : []; }));
  const bad: string[] = [];
  const visits: VisitInput[] = [];
  const lost = 'Falta algún comensal en la copia', gone = (v: Record<string, unknown>) => Array.isArray(v.diners) && v.diners.some((d) => !roster.has(String(d)));
  for (const v of fresh) {
    try { visits.push('restaurantName' in v ? convert({ visits: { [v.id]: v as unknown as LegacyVisit }, people: Object.fromEntries(roster) })[0]!.visit : tidy(visitSchema.parse(v))); }
    catch (e) { bad.push(`«${String(v.restaurantName ?? v.restaurant ?? '') || v.id}»: ${gone(v) ? lost : (e instanceof z.ZodError && e.issues[0]?.message) || 'Datos no válidos'}`); }
  }
  const here = people.filter((p) => p.group_id === a.group.id);
  const ids = new Map<string, string>();
  // Quien solo sale en visitas borradas en la v3 se borró con ellas: no vuelve. Quien no sale en ninguna, sí entra.
  const seats = (of: boolean) => file.visits.filter((v) => deleted.has(v.id) === of).flatMap((v) => (Array.isArray(v.diners) ? v.diners.map(String) : [])), alive = new Set(seats(false)), erasedWith = new Set([...file.erased ?? [], ...seats(true)].filter((id) => !alive.has(id)));
  const now = Date.now(), sql: D1PreparedStatement[] = [], made: string[] = [];
  let newPeople = 0, newVisits = 0;
  // Cada comensal del grupo se empareja una sola vez, primero por identificador: dos que se llaman igual en la copia siguen siendo dos.
  const free = [...here];
  const take = (ok: (h: (typeof here)[number]) => boolean) => { const i = free.findIndex(ok); return i < 0 ? undefined : free.splice(i, 1)[0]; };
  const incoming = [];
  for (const p of roster.values()) incoming.push({ p, id: own(people, p.id), match: take((h) => h.id === mine(people, p.id)?.id) });
  // Después por nombre: antes el activo que el oculto, y quien en la copia está oculto elige el último y, si no está en el grupo, entra oculto.
  const hidden = new Set(file.people.filter((p) => p.active === false).map((p) => p.id));
  const names = JSON.stringify(here.filter((h) => h.deleted_at === null).map((h) => h.name)), newIds = JSON.stringify(incoming.map((x) => x.id));
  for (const { p, id, match } of incoming.sort((a, b) => Number(hidden.has(a.p.id)) - Number(hidden.has(b.p.id)))) {
    const person = match ?? take((h) => h.deleted_at === null && sameName(h.name, p.name)) ?? take((h) => sameName(h.name, p.name));
    ids.set(p.id, person?.id ?? id);
    if (person || erasedWith.has(p.id)) continue;
    sql.push(db.prepare(`INSERT INTO people (id, group_id, name, created_at, deleted_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE ?5 IS NOT NULL OR ${nobodyNew('?2', '?6', 'SELECT value FROM json_each(?7)')} ON CONFLICT DO NOTHING`).bind(id, a.group.id, p.name, now, hidden.has(p.id) ? now : null, names, newIds));
    made.push(id);
    newPeople++;
  }
  const to = (id: string) => ids.get(id)!;
  const keys = <T,>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).map(([k, x]) => [to(k), x]));
  const plate = (p: VisitInput['mains'][number]) => ({ ...p, scores: keys(p.scores), skipped: p.skipped.map(to), ...(p.dinerId ? { dinerId: to(p.dinerId) } : {}) });
  for (const v of visits) {
    const id = own(rows, v.id);
    // Repetida en la propia copia: vale la primera.
    if (rows.some((r) => r.id === id)) continue;
    rows.push({ id, group_id: a.group.id, deleted_at: null });
    if (!v.diners.every((d) => ids.has(d))) { bad.push(`«${v.restaurant}»: ${lost}`); continue; }
    const m: VisitInput = { ...v, id, diners: v.diners.map(to), starters: v.starters.map(plate), mains: v.mains.map(plate), desserts: v.desserts.map(plate), adjustments: keys(v.adjustments) };
    sql.push(insertVisit(db, a.group.id, m, a.user.id, now), history(db, id, 'import', a.user.id, now));
    made.push(id);
    newVisits++;
  }
  if (bad.length) stop(400, `No se ha importado nada. ${bad.slice(0, 5).join('. ')}${bad.length > 5 ? `. Y ${bad.length - 5} más` : ''}`);
  // Si algo no ha entrado y tampoco estaba, es que el grupo ha cambiado desde que se leyó: han eliminado a un comensal o hay otro con ese nombre.
  if (sql.length && !file.check && (await db.batch(sql)).some((r) => !r.meta.changes)
    && await db.prepare('SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (SELECT 1 FROM people WHERE id = j.value) AND NOT EXISTS (SELECT 1 FROM visits WHERE id = j.value) LIMIT 1').bind(JSON.stringify(made)).first()) stop(409, 'El grupo ha cambiado mientras se importaba. Importa otra vez la misma copia y seguirá donde estaba');
  return c.json({ people: newPeople, visits: newVisits, ...(trashed.size && { trashed: [...trashed] }), ...(deleted.size && { deleted: [...deleted] }) });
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
  const r = await db.prepare('INSERT INTO invites (token_hash, group_id, person_id, expires_at) SELECT ?1, ?2, ?3, ?4 WHERE ?3 IS NULL OR EXISTS (SELECT 1 FROM people WHERE id = ?3)').bind(await sha256(token), a.group.id, personId ?? null, Date.now() + INVITE_MS).run();
  if (!r.meta.changes) stop(404, 'No existe esa persona');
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
  const i = await db.prepare(`SELECT i.token_hash, i.group_id, i.role, i.person_id, i.used_at, g.name, g.is_public, p.name AS person, p.user_id AS person_user FROM invites i
    JOIN groups g ON g.id = i.group_id AND g.deleted_at IS NULL LEFT JOIN people p ON p.id = i.person_id
    WHERE i.token_hash = ? AND i.expires_at > ?`).bind(await sha256(token), Date.now())
    .first<{ token_hash: string; group_id: string; role: 'owner' | 'member'; person_id: string | null; used_at: number | null; name: string; is_public: number; person: string | null; person_user: string | null }>();
  return i ?? stop(410, USED);
}

app.get('/api/invites/:token', async (c) => {
  const db = c.env.DB;
  const i = await findInvite(db, c.req.param('token'));
  const claimable = i.person_id ? [] : (await db.prepare('SELECT id, name FROM people WHERE group_id = ? AND user_id IS NULL AND deleted_at IS NULL').bind(i.group_id).all<{ id: string; name: string }>()).results.sort(byName);
  const member = c.var.user && await db.prepare('SELECT role FROM memberships WHERE group_id = ? AND user_id = ?').bind(i.group_id, c.var.user.id).first<string>('role');
  // Quien ya la usó puede volver a abrirla desde otro navegador o desde la app instalada.
  if (i.used_at && !member) stop(410, USED);
  return c.json<InviteInfo>({ groupId: i.group_id, groupName: i.name, isPublic: !!i.is_public, person: i.person, claimable, alreadyMember: !!member, ...(member === 'member' && i.role === 'owner' && !i.used_at && (!i.person_id || i.person_user === c.var.user!.id ? { promotes: true } : { foreign: true })) });
});

app.post('/api/invites/:token', async (c) => {
  const user = need(c.var.user);
  const db = c.env.DB;
  const i = await findInvite(db, c.req.param('token'));
  const { personId, name = user.name } = parse(nameSchema.partial().extend({ personId: z.string().optional() }), await json(c));
  const now = Date.now();
  const role = await db.prepare('SELECT role FROM memberships WHERE group_id = ? AND user_id = ?').bind(i.group_id, user.id).first<string>('role');
  // La de administrar sube el papel de quien ya es miembro y se gasta. Quien administrara antes sigue haciéndolo, y una de miembro no baja a nadie.
  if (role === 'member' && i.role === 'owner' && !i.used_at) {
    if (i.person_id && !await db.prepare('SELECT 1 FROM people WHERE id = ? AND user_id = ?').bind(i.person_id, user.id).first()) stop(409, `Esta invitación es para ${i.person}, y en este grupo eres otra persona`);
    const [raised] = await db.batch([
      db.prepare("UPDATE memberships SET role = 'owner' WHERE group_id = ?1 AND user_id = ?2 AND EXISTS (SELECT 1 FROM invites WHERE token_hash = ?3 AND used_at IS NULL)").bind(i.group_id, user.id, i.token_hash),
      db.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(now, i.token_hash),
    ]);
    if (!raised!.meta.changes) await findInvite(db, c.req.param('token')); // anulada mientras tanto; en un doble toque ya está hecho
  }
  if (role) return c.json({ groupId: i.group_id });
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
/** SQL: toda la mesa sigue en el grupo. A alguien se le puede eliminar mientras se guarda una visita suya. */
const seated = (data: string, gid: string) => `NOT EXISTS (SELECT 1 FROM json_each(${data}, '$.diners') d WHERE NOT EXISTS (SELECT 1 FROM people WHERE id = d.value AND group_id = ${gid}))`;
const insertVisit = (db: D1Database, gid: string, v: VisitInput, userId: string, now: number) =>
  db.prepare(`INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, score, data, created_by, created_at, updated_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11 WHERE ${seated('?9', '?2')} ON CONFLICT DO NOTHING`)
    .bind(v.id, gid, ...visitFields(v), userId, now);

/** Guarda cómo ha quedado la visita, solo si la acaba de cambiar esta petición. */
const history = (db: D1Database, id: string, action: string, userId: string, at: number, save?: string) =>
  db.prepare(`INSERT INTO visit_history (visit_id, version, action, user_id, snapshot, at, save)
    SELECT id, version, ?2, ?3, json_object('restaurant', restaurant, 'category', category, 'city', city, 'country', country, 'visitedAt', visited_at, 'score', score, 'data', json(data)), ?4, ?5
    FROM visits WHERE id = ?1 AND updated_at = ?4 ON CONFLICT DO NOTHING`).bind(id, action, userId, at, save ?? null);

/**
 * En qué versión entró ya esto, si se perdió la respuesta. Lo que haya pasado después no lo convierte en un conflicto.
 * Lo dicen los identificadores del guardado (`saves`): dos guardados iguales, hechos en dos móviles, son dos. Una versión anterior de la app no los envía: ahí vale que esta misma cuenta guardara justo esto sobre esa versión, sin contar que antes hubiera pasado por la papelera.
 */
async function landed(db: D1Database, v: VisitInput, baseVersion: number, userId: string, saves?: string[]) {
  if (saves) return await db.prepare('SELECT version FROM visit_history WHERE visit_id = ? AND version > ? AND save IN (SELECT value FROM json_each(?))').bind(v.id, baseVersion, JSON.stringify(saves)).first<number>('version') ?? 0;
  const first = await db.prepare("SELECT version, action, user_id, snapshot FROM visit_history WHERE visit_id = ? AND version > ? AND action NOT IN ('delete', 'restore') ORDER BY version LIMIT 1").bind(v.id, baseVersion).first<{ version: number; action: string; user_id: string | null; snapshot: string }>();
  if (!first || first.action === 'import' || first.user_id !== userId) return 0;
  const { data, ...s } = JSON.parse(first.snapshot), [restaurant, category, , , visitedAt, , mine] = visitFields(v);
  const shown = await cityNames(db, [v, s]);
  return sameCity(shown(s), shown(v)) && JSON.stringify([s.restaurant, s.category, s.visitedAt, data]) === JSON.stringify([restaurant, category, visitedAt, JSON.parse(mine as string)]) ? first.version : 0;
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
  const body = parse(z.object({ visit: visitSchema, baseVersion: z.number().int().min(0), /** El identificador de este guardado, el último, y los de otros del mismo móvil que decían lo mismo. */ saves: z.array(z.string().max(64)).min(1).optional() }), await json(c)), { saves } = body;
  if (body.visit.id !== c.req.param('vid')) stop(400, 'El identificador no coincide');

  // Si otra petición a la vez se ha adelantado, se vuelve a mirar: puede ser esta misma visita, repetida.
  const write = async () => {
    const old = await db.prepare('SELECT * FROM visits WHERE id = ?').bind(body.visit.id).first<VisitRow>();
    const v = tidy(body.visit), fields = visitFields(v), now = Date.now();
    const shown = await cityNames(db, old ? [v, old] : [v]), answer = (r: VisitRow) => toVisit({ ...r, ...shown(r) }, a.user, a);
    if (old) {
      if (old.group_id !== a.group.id) stop(409, 'Ese identificador ya existe');
      const at = saves || old.deleted_at || old.version !== body.baseVersion + 1 ? await landed(db, v, body.baseVersion, a.user.id, saves) : 0;
      if (at) {
        const still = !old.deleted_at && await untouched(db, v.id, at, old.version);
        return c.json({ ...answer(old), ...(still ? { still } : { landed: true, at }), ...(old.deleted_at && { deleted: true }) });
      }
      if (old.deleted_at) stop(410, 'Esta visita está en la papelera');
      // Elegir el nombre con el que ya se ve la ciudad no es un cambio. Escribirla de otra forma, si no está en la lista, sí.
      const same = sameCity(shown(old), shown(v)) && [old.restaurant, old.category, v.city, v.country, old.visited_at, old.score, old.data].every((x, i) => x === fields[i]);
      if (same) {
        // Quién guardó esta versión: así el móvil distingue su propia subida, si perdió la respuesta, de un cambio ajeno que coincide. Con identificador ya se sabe que no es la suya.
        const mine = !saves && await db.prepare('SELECT 1 FROM visit_history WHERE visit_id = ? AND version = ? AND user_id = ?').bind(v.id, old.version, a.user.id).first();
        return c.json({ ...answer(old), mine: !!mine });
      }
    }
    // Después de reconocer lo que ya entró: a alguien de aquella mesa se le puede haber eliminado más tarde.
    if (!await db.prepare(`SELECT 1 WHERE ${seated('?1', '?2')}`).bind(JSON.stringify(body.visit), a.group.id).first()) stop(400, 'Hay comensales que no son del grupo');
    if (old) {
      if (!canEdit(old, a.user, a)) stop(403, 'Solo puede editarla quien la creó o quien administra el grupo');
      if (old.version !== body.baseVersion && !await untouched(db, v.id, body.baseVersion, old.version)) stop(409, 'Esta visita ha cambiado desde que la abriste');
      const [r] = await db.batch([
        db.prepare(`UPDATE visits SET restaurant = ?1, category = ?2, city = ?3, country = ?4, visited_at = ?5, score = ?6, data = ?7, version = version + 1, updated_at = ?8 WHERE id = ?9 AND version = ?10 AND deleted_at IS NULL AND ${seated('?7', 'visits.group_id')}`)
          .bind(...fields, now, v.id, old.version),
        history(db, v.id, 'update', a.user.id, now, saves?.at(-1)),
      ]);
      if (!r!.meta.changes) return;
    } else {
      // Solo pasa si se ha vuelto a importar el grupo: guardarla ahora recuperaría una visita que ya no está.
      if (body.baseVersion) stop(410, 'Esta visita ya no está en el grupo');
      const [r] = await db.batch([
        insertVisit(db, a.group.id, v, a.user.id, now),
        history(db, v.id, 'create', a.user.id, now, saves?.at(-1)),
      ]);
      if (!r!.meta.changes) return;
    }
    return c.json(answer((await rowById(db, a.group.id, v.id))!), old ? 200 : 201);
  };
  return await write() ?? await write() ?? stop(409, 'Esta visita ha cambiado desde que la abriste');
});

for (const [action, from, method] of [['delete', 'IS NULL', 'delete'], ['restore', 'IS NOT NULL', 'post']] as const) {
  app[method](`/api/groups/:gid/visits/:vid${action === 'restore' ? '/restore' : ''}`, async (c) => {
    const db = c.env.DB;
    const a = await requireMember(db, c.var.user, c.req.param('gid')!);
    const row = await rowById(db, a.group.id, c.req.param('vid')!) ?? stop(404, 'No existe esa visita');
    if (!canEdit(row, a.user, a)) stop(403, 'Solo puede hacerlo quien la creó o quien administra el grupo');
    const now = Date.now();
    // Sin mirar la versión: una edición que entre a la vez no lo impide y se conserva. Si no cambia nada es que ya estaba así.
    await db.batch([
      db.prepare(`UPDATE visits SET deleted_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND deleted_at ${from}`).bind(action === 'delete' ? now : null, now, row.id),
      history(db, row.id, action, a.user.id, now),
    ]);
    return c.body(null, 204);
  });
}

app.get('/api/groups/:gid/trash', async (c) => {
  const a = await requireMember(c.env.DB, c.var.user, c.req.param('gid'));
  const from = Math.max(0, Math.trunc(Number(c.req.query('from'))) || 0);
  // Solo lo que esta cuenta puede restaurar: lo mismo que `canEdit`. De cien en cien; `from` son las que ya se están viendo.
  const { results } = await c.env.DB.prepare('SELECT * FROM visits WHERE group_id = ?1 AND deleted_at IS NOT NULL AND (?2 OR created_by = ?3) ORDER BY deleted_at DESC, id LIMIT ?4 OFFSET ?5')
    .bind(a.group.id, Number(a.owner), a.user.id, TRASH_PAGE, from).all<VisitRow>();
  return c.json(await present(c.env.DB, results, a.user, a));
});

app.all('/api/*', (c) => c.json({ error: 'No encontrado' }, 404));

// Aquí solo llega lo que no es un fichero. Las rutas de la app reciben su página; un fichero de otra versión, un 404 que nadie debe guardar.
app.get('*', (c) => (/^\/(assets|auth)\//.test(c.req.path) || !c.env.ASSETS ? c.body(null, 404, { 'Cache-Control': 'no-store' }) : c.env.ASSETS.fetch(new Request(new URL('/', c.req.url), c.req.raw))));

export default app;
