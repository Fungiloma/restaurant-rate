// Convierte una copia de Firebase en SQL para D1 y comprueba que ninguna nota cambia.
// Uso: node scripts/import-legacy.ts <firebase.json> <salida.import.sql> --owner=<persona> --founders=<a,b> [--base-url=https://…] [--replace] [--accept-changes] [--fix=arreglos.json] [--own-ids=<id,id>]
// --replace vuelve a copiar todo sobre un grupo que ya existe: cambia sus visitas por las de la copia y conserva cuentas, miembros y los demás grupos. Exige --base-url, que es a donde llevan las invitaciones.
// --accept-changes sigue aunque cambie alguna nota, por ejemplo por «No probó» en un principal individual o por los ajustes de alguien que ya no está en la mesa, que aquí no cuentan. Antes las enseña.
// Lo que se ha creado o cambiado en la app nueva se pierde: antes de aplicarlo, la consulta del README dice cuánto es. Si algún comensal o visita choca con otro grupo, el SQL se para antes de tocar nada y los nombra todos.
// Las listas (--founders, --own-ids) se pueden repetir y se juntan; las demás opciones con valor, solo una vez.
// --own-ids es la salida: a esos comensales y visitas se les da otro identificador, siempre el mismo y el que les daría «Importar copia». Hay que repetirlo en cada copia posterior.
// --fix corrige datos de una visita: { "<id>": { "city": "…" } }. Se aplica antes de recorrer y validar la visita, y de comparar las notas. Las ciudades que están en la lista toman solas su nombre.
// La salida contiene datos personales e invitaciones: no se sube al repositorio.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { canonical, type CityRow } from '../shared/cities.ts';
import { knownCountry } from '../shared/countries.ts';
import { convert, type LegacyDb } from '../shared/legacy.ts';
import { breakdown } from '../shared/scoring.ts';
import { plateSchema, visitSchema, type Plate } from '../shared/types.ts';
import { CATEGORIES } from '../shared/visit.ts';

const text = { type: 'string', multiple: true } as const, flag = { type: 'boolean', default: false } as const;
const { values, positionals: [input, output, ...extra] } = parseArgs({ allowPositionals: true, options: { owner: text, name: text, founders: text, replace: flag, 'accept-changes': flag, fix: text, 'own-ids': text, 'base-url': text } });
// Un espacio detrás de una coma parte la lista en dos.
if (extra.length) throw new Error(`Sobran argumentos: ${extra.join(' ')}. Si son de una lista, va sin espacios o entre comillas`);
const twice = (['owner', 'name', 'fix', 'base-url'] as const).filter((k) => (values[k]?.length ?? 0) > 1);
if (twice.length) throw new Error(`Solo puede ir una vez: ${twice.map((k) => `--${k}`).join(', ')}`);
/** Las listas, si se repiten, se juntan. */
const all = (xs: string[] = []) => xs.flatMap((x) => x.split(',')).map((x) => x.trim()).filter(Boolean);
const o = { ...values, owner: values.owner?.[0], name: values.name?.[0] ?? 'Constitución', fix: values.fix?.[0], 'base-url': values['base-url']?.[0], founders: all(values.founders), 'own-ids': [...new Set(all(values['own-ids']))] };
if (!input || !output || !o.owner) throw new Error('Faltan argumentos');
if (o.replace && !o['base-url']) throw new Error('Con --replace hace falta --base-url: sin ella, las invitaciones llevarían a localhost');
const base = URL.canParse(o['base-url'] ?? 'http://localhost:8787') ? new URL(o['base-url'] ?? 'http://localhost:8787') : null;
if (!base || !/^https?:$/.test(base.protocol)) throw new Error('--base-url tiene que ser una dirección completa: https://…');

const db = JSON.parse(readFileSync(input, 'utf8')) as LegacyDb;
const listed = JSON.parse(readFileSync(new URL('../public/ciudades.json', import.meta.url), 'utf8')) as { countries: string[]; cities: CityRow[] };
const cities = listed.cities.map((r): CityRow => [r[0], r[1], r[2] || 'España', ...r.slice(3)]);

// ── Arreglos: solo campos de la visita y con valores que valen ──
const { id: _, ...fields } = visitSchema.shape, plates = z.array(z.strictObject(plateSchema.shape));
const fixSchema = z.record(z.string(), z.strictObject({ ...fields, category: z.enum(CATEGORIES), country: z.enum(listed.countries), starters: plates, mains: plates, desserts: plates }).partial());
const checked = fixSchema.safeParse(o.fix ? JSON.parse(readFileSync(o.fix, 'utf8')) : {});
if (!checked.success) throw new Error(`Arreglos que no valen:\n${z.prettifyError(checked.error)}`);
const fixes = checked.data;
const lost = Object.keys(fixes).filter((id) => !db.visits[id]);
if (lost.length) throw new Error(`Hay arreglos para visitas que no existen: ${lost.join(', ')}`);

// ── Comensales: uno sin nombre o sin identificador no se puede copiar ──
const nameless = Object.entries(db.people).filter(([, p]) => ![p?.id, p?.name].every((x) => typeof x === 'string' && x.trim())).map(([key, p]) => {
  const seated = Object.entries(db.visits).filter(([id, v]) => [fixes[id]?.diners ?? v?.diners].flat().some((d) => d === key || (!!d && d === p?.id))).map(([id, v]) => `${id} (${v?.restaurantName ?? 'sin nombre'})`);
  return `${key}: ${!p ? 'está vacío' : typeof p.id === 'string' && p.id.trim() ? 'no tiene nombre' : `no tiene identificador (${p.name ?? 'ni nombre'})`}. ${seated.length ? `Sale en ${seated.join('; ')}` : 'No sale en ninguna visita'}`;
});
if (nameless.length) throw new Error(`Hay ${nameless.length} comensales que no valen. Se corrigen o se quitan en "people" en la copia:\n${nameless.join('\n')}`);
/** Lo demás de la visita lo mira su esquema; estas dos fechas van tal cual a la base. */
const odd = (at: unknown) => at !== undefined && at !== null && !['number', 'string'].includes(typeof at);
const undated = Object.entries(db.people).filter(([, p]) => odd(p?.createdAt)).map(([key, p]) => `${key} (${p.name ?? 'sin nombre'}): createdAt: ${JSON.stringify(p.createdAt)}`)
  .concat(Object.entries(db.visits).filter(([, v]) => odd(v?.updatedAt)).map(([id, v]) => `${id} (${v.restaurantName ?? 'sin nombre'}): updatedAt: ${JSON.stringify(v.updatedAt)}`));
if (undated.length) throw new Error(`Hay ${undated.length} fechas que no son ni un número ni un texto. Se corrigen o se quitan en la copia:\n${undated.join('\n')}`);

// ── Visitas: si alguna no vale, se dice cuál y por qué ──
z.config(z.locales.es());
const rows: ReturnType<typeof convert> = [], wrong: string[] = [], strangers: string[] = [];
for (const [id, v] of Object.entries(db.visits)) {
  const named = `${id} (${v?.restaurantName ?? 'sin nombre'})`, diners: unknown = fixes[id]?.diners ?? v?.diners;
  const unknown = Array.isArray(diners) ? diners.filter((d) => typeof d === 'string' && !Object.values(db.people).some((p) => p?.id === d)) : [];
  if (unknown.length) strangers.push(`${named}: ${unknown.join(', ')}`);
  try { rows.push(...convert({ people: db.people, visits: { [id]: { ...v, id: v?.id ?? id } } }, fixes)); }
  catch (e) { wrong.push(`${named}: ${e instanceof z.ZodError ? e.issues.map((i) => [i.path.join('.'), i.message].filter(Boolean).join(': ')).join('; ') : (e as Error).message}`); }
}
if (strangers.length) console.log(`Hay ${strangers.length} visitas con comensales que no están en la copia. En la app saldrán como «Comensal eliminado» y esas visitas no se podrán volver a guardar mientras sigan en la mesa. Se arregla con --fix, poniendo en "diners" solo a quienes están en la copia:\n${strangers.join('\n')}`);
if (wrong.length) throw new Error(`Hay ${wrong.length} visitas que no valen. Se corrigen con --fix:\n${wrong.join('\n')}`);
const before = new Map(Object.entries(db.visits).map(([id, v]) => [id, `${v.city}, ${v.country}`]));
const unlisted = new Set<string>();
for (const { visit: v } of rows) {
  const hit = canonical(cities, v.city, v.country);
  if (hit) Object.assign(v, { city: hit.city, country: hit.country }); else unlisted.add(`${v.city}, ${v.country}`);
  if (before.get(v.id) !== `${v.city}, ${v.country}`) console.log(`${v.restaurant}: ${before.get(v.id)} → ${v.city}, ${v.country}`);
}
if (unlisted.size) console.log(`Ciudades que no están en la lista: ${[...unlisted].join('; ')}\nSe quedan como están. El README dice cómo mirar si alguna tiene otro nombre en la tabla de ciudades.`);
// Un país sin reconocer sale aparte en GeoRanking y su ciudad no se busca en la lista.
const abroad = new Map<string, string[]>();
for (const { visit: v } of rows) if (!knownCountry(v.country)) abroad.set(v.country, [...(abroad.get(v.country) ?? []), `${v.id} (${v.restaurant}, ${v.city})`]);
if (abroad.size) console.log(`Países que no se reconocen: ${abroad.size}. Se copian como están. El README dice qué hacer con ellos:\n${[...abroad].map(([c, vs]) => `«${c}»: ${vs.join('; ')}`).join('\n')}`);
const drift = rows.filter((r) => !(Math.abs((breakdown(r.visit).final ?? NaN) - r.legacyScore) <= 1e-9));
if (drift.length) {
  const list = drift.map((r) => `${r.visit.restaurant}: ${Number.isNaN(r.legacyScore) ? 'sin nota' : r.legacyScore.toFixed(2)} → ${breakdown(r.visit).final?.toFixed(2) ?? 'sin nota'}`).join('\n');
  if (!o['accept-changes']) throw new Error(`Cambian ${drift.length} notas. Si es lo esperado, repite con --accept-changes:\n${list}`);
  console.log(`Cambian ${drift.length} notas:\n${list}`);
}

// La v3 borra una visita de `visits` y la apunta en `deleted_visits`: si está en las dos, no se sabe cuál vale.
const undead = rows.filter((r) => Object.hasOwn(db.deleted_visits ?? {}, r.visit.id)).map((r) => `${r.visit.id} (${r.visit.restaurant})`);
if (undead.length) console.log(`Visitas que la v3 da por borradas y siguen en la copia: ${undead.length}. Se copian. Si alguna sobra, se quita de "visits" en la copia y se repite el script, o se borra después en la app:\n${undead.join('\n')}`);

// ── Identificadores propios para lo que choca con otro grupo ──
const G = 'fundadores', ownIds = o['own-ids'];
const unknownIds = ownIds.filter((id) => !rows.some((r) => r.visit.id === id) && !Object.values(db.people).some((p) => p.id === id));
if (unknownIds.length) console.log(`En --own-ids hay identificadores que no están en esta copia. No se usan: ${unknownIds.join(', ')}`);
/** El mismo que les daría «Importar copia» (worker/index.ts). */
const derived = (id: string) => createHash('sha256').update(`${G}:${id}`).digest('base64url').slice(0, 32), own = (id: string) => (ownIds.includes(id) ? derived(id) : id);
const keys = <T,>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).map(([k, x]) => [own(k), x]));
const plate = (p: Plate): Plate => ({ ...p, scores: keys(p.scores), skipped: p.skipped.map(own), ...(p.dinerId ? { dinerId: own(p.dinerId) } : {}) });
/** Con qué identificador venía cada visita. */
const origin = new Map(rows.map((r) => [own(r.visit.id), r.visit.id])), origins = new Set(origin.values()), source = new Map(Object.entries(db.visits).map(([id, v]) => [v?.id ?? id, v]));
for (const r of rows) { const v = r.visit; r.visit = { ...v, id: own(v.id), diners: v.diners.map(own), starters: v.starters.map(plate), mains: v.mains.map(plate), desserts: v.desserts.map(plate), adjustments: keys(v.adjustments) }; }

/** Un valor o, con `sql`, una expresión. */
type Value = string | number | null | { sql: string };
const q = (v: Value) => (v === null ? 'NULL' : typeof v === 'object' ? v.sql : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
const insert = (table: string, row: Record<string, Value>) => `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`;
const now = Date.now();
// La versión de lo copiado parte de la hora en que se aplica y es mayor que cualquiera que haya tenido el grupo. Así no se repite en otra copia, tampoco si
// entre medias se vuelve atrás la base, y una edición sin subir hecha sobre lo anterior choca en vez de pisar lo copiado.
const CLOCK = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const people = Object.values(db.people).map((p) => ({ ...p, id: own(p.id) })), fold = (name: string) => name.normalize('NFC').trim().toLowerCase();
const repeated = people.filter((p, i) => people.findIndex((x) => fold(x.name) === fold(p.name)) !== i);
if (repeated.length) throw new Error(`Hay comensales repetidos en la copia: ${repeated.map((p) => p.name).join(', ')}`);
/** Si la consulta encuentra algo, SQLite falla con ese texto y no se ejecuta nada de lo que viene detrás. */
const stopIf = (what: string, from: string) => `SELECT json_extract('{}', ${what}) FROM ${from} HAVING count(*) > 0;`;
const list = (xs: string[]) => `(${xs.map(q).join(', ')})`;
// lower() de SQLite se salta las letras con tilde.
const folded = [...'ÁÉÍÓÚÜÑÇÀÈÒÏ'].reduce((e, c) => `replace(${e}, '${c}', '${c.toLowerCase()}')`, 'lower(trim(name))');
// Al repetir la copia los comensales no se borran: así cada cuenta sigue unida al suyo.
// Lo que hay que copiar va solo en su línea: wrangler cierra el mensaje con una comilla.
const sql = [
  stopIf(`'PARADO: ya son de otro grupo ' || group_concat(what, ', ') || '. Repite el script con esta opción:' || char(10) || ${q(`--own-ids=${ownIds.map((id) => `${id},`).join('')}`)} || group_concat(id, ',') || char(10)`,
    `(SELECT id, 'el comensal ' || name AS what FROM people WHERE group_id <> ${q(G)} AND id IN ${list(people.map((p) => p.id))} UNION ALL SELECT id, 'la visita a ' || restaurant FROM visits WHERE group_id <> ${q(G)} AND id IN ${list(rows.map((r) => r.visit.id))})`),
  ...(o.replace ? [
  stopIf(`'PARADO: ya hay otros comensales activos con el mismo nombre: ' || group_concat(name, ', ') || '. Cambiales el nombre u ocultalos en la app'`, `people WHERE group_id = ${q(G)} AND deleted_at IS NULL AND id NOT IN ${list(people.map((p) => p.id))} AND ${folded} IN ${list(people.map((p) => fold(p.name)))}`),
  `UPDATE groups SET name = ${q(o.name)} WHERE id = ${q(G)};`,
  `UPDATE visits SET version = max(${CLOCK}, 1 + (SELECT max(n) FROM (SELECT version AS n FROM visits WHERE group_id = ${q(G)} UNION ALL SELECT h.version FROM visit_history h JOIN visits v ON v.id = h.visit_id WHERE v.group_id = ${q(G)}))) WHERE group_id = ${q(G)};`,
  `DELETE FROM visit_history WHERE visit_id IN (SELECT id FROM visits WHERE group_id = ${q(G)});`,
  `DELETE FROM invites WHERE group_id = ${q(G)} AND used_at IS NULL;`,
  ] : [insert('groups', { id: G, name: o.name, is_public: 1, created_at: now })]),
];
for (const p of people) sql.push(insert('people', { id: p.id, group_id: G, name: p.name, created_at: p.createdAt ?? now }).replace(/;$/, o.replace ? ' ON CONFLICT (id) DO UPDATE SET name = excluded.name, deleted_at = NULL WHERE people.group_id = excluded.group_id;' : ';'));
const version = { sql: `coalesce((SELECT max(version) FROM visits WHERE group_id = ${q(G)}), ${CLOCK})` };
const KEEP = ['restaurant', 'category', 'city', 'country', 'visited_at', 'score', 'data', 'created_at', 'updated_at'];
for (const { visit: v, updatedAt } of rows) {
  const { diners, mainShared, starters, mains, desserts, adjustments, pricePerPerson, note } = v;
  const data = JSON.stringify({ diners, mainShared, starters, mains, desserts, adjustments, pricePerPerson, note });
  const score = breakdown(v).final;
  sql.push(insert('visits', { id: v.id, group_id: G, restaurant: v.restaurant, category: v.category, city: v.city, country: v.country, visited_at: v.visitedAt, score, data, created_at: v.visitedAt, updated_at: updatedAt, version }).replace(/;$/, `${o.replace ? ` ON CONFLICT (id) DO UPDATE SET ${KEEP.map((c) => `${c} = excluded.${c}`).join(', ')}, created_by = NULL, deleted_at = NULL` : ''};`));
  sql.push(insert('visit_history', { visit_id: v.id, version, action: 'import', snapshot: JSON.stringify(source.get(origin.get(v.id)!)), at: now }));
}
// Las que no están en la copia se quitan al final: mientras tanto dicen qué versión toca.
if (o.replace) sql.push(`DELETE FROM visits WHERE group_id = ${q(G)} AND id NOT IN ${list(rows.map((r) => r.visit.id))};`);
// Las que borró la v3, para que no vuelvan con la copia de un móvil atrasado. También con el identificador propio que pudieran tener aquí. La tabla es la de `migrations/0003_deleted_visits.sql`.
const erased = Object.keys(db.deleted_visits ?? {}).filter((id) => !origins.has(id));
sql.push('CREATE TABLE IF NOT EXISTS deleted_visits (group_id TEXT NOT NULL REFERENCES groups(id), id TEXT NOT NULL, PRIMARY KEY (group_id, id)) WITHOUT ROWID;', `DELETE FROM deleted_visits WHERE group_id = ${q(G)};`);
for (const id of erased) sql.push(`INSERT OR IGNORE INTO deleted_visits (group_id, id) VALUES (${q(G)}, ${q(id)}), (${q(G)}, ${q(derived(id))});`);
if (erased.length) console.log(`Visitas borradas en la v3: ${erased.length}. No se copian, y «Importar copia» no las devolverá a este grupo.`);
/** Tal como está escrito o, si no, sin contar tildes ni mayúsculas. */
const person = (written: string) => {
  const name = written.trim(), bare = (s: string) => fold(s).normalize('NFD').replace(/\p{M}/gu, ''), exact = people.find((p) => p.name.trim() === name) ?? people.find((p) => fold(p.name) === fold(name)), like = exact ? [exact] : people.filter((p) => bare(p.name) === bare(name));
  if (like.length !== 1) throw new Error(like.length ? `Hay varios que se llaman ${name}: ${like.map((p) => p.name).join(', ')}` : `No existe ${name}`);
  return like[0]!;
};
// Una por persona. La de administrar va la primera y no se repite como miembro: entrar con esa dejaría el grupo sin nadie que lo administre.
const owner = person(o.owner), invited = new Set([owner, ...o.founders.map(person)]), links: string[] = [];
for (const p of invited) {
  const token = randomBytes(32).toString('base64url');
  sql.push(insert('invites', { token_hash: createHash('sha256').update(token).digest('base64url'), group_id: G, role: p === owner ? 'owner' : 'member', person_id: p.id, expires_at: now + 60 * 86_400_000 }));
  links.push(`${p.name} (${p === owner ? 'administra' : 'miembro'}): ${new URL(`/unirse/${token}`, base).href}`);
}
writeFileSync(output, sql.join('\n') + '\n', { mode: 0o600 });
console.log(`${rows.length} visitas y ${Object.keys(db.people).length} personas; ${drift.length} notas cambian.\nInvitaciones de fundador (personales, un uso, 60 días):\n${links.join('\n')}`);
