// Convierte una copia de Firebase en SQL para D1 y comprueba que ninguna nota cambia.
// Uso: node scripts/import-legacy.ts <firebase.json> <salida.import.sql> --owner=<persona> --founders=<a,b> [--base-url=https://…] [--replace] [--accept-changes] [--fix=arreglos.json]
// --replace vuelve a copiar todo sobre un grupo que ya existe: cambia sus visitas por las de la copia y conserva cuentas, miembros y los demás grupos.
// --accept-changes sigue aunque cambie alguna nota, por ejemplo por «No probó» en un principal individual, que aquí no cuenta. Antes las enseña.
// --fix corrige datos de una visita: { "<id>": { "city": "…" } }. Las ciudades que están en la lista toman solas su nombre.
// La salida contiene datos personales e invitaciones: no se sube al repositorio.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { canonical, type CityRow } from '../shared/cities.ts';
import { convert, type LegacyDb } from '../shared/legacy.ts';
import { breakdown } from '../shared/scoring.ts';
import type { VisitInput } from '../shared/types.ts';

const { values: o, positionals: [input, output] } = parseArgs({ allowPositionals: true, options: { owner: { type: 'string' }, name: { type: 'string', default: 'Constitución' }, founders: { type: 'string', default: '' }, replace: { type: 'boolean', default: false }, 'accept-changes': { type: 'boolean', default: false }, fix: { type: 'string' }, 'base-url': { type: 'string', default: 'http://localhost:8787' } } });
if (!input || !output || !o.owner) throw new Error('Faltan argumentos');

const db = JSON.parse(readFileSync(input, 'utf8')) as LegacyDb;
const rows = convert(db);
const drift = rows.filter((r) => Math.abs(breakdown(r.visit).final! - r.legacyScore) > 1e-9);
if (drift.length) {
  const list = drift.map((r) => `${r.visit.restaurant}: ${r.legacyScore.toFixed(2)} → ${breakdown(r.visit).final?.toFixed(2) ?? 'sin nota'}`).join('\n');
  if (!o['accept-changes']) throw new Error(`Cambian ${drift.length} notas. Si es lo esperado, repite con --accept-changes:\n${list}`);
  console.log(`Cambian ${drift.length} notas:\n${list}`);
}
const fixes = o.fix ? JSON.parse(readFileSync(o.fix, 'utf8')) as Record<string, Partial<VisitInput>> : {};
const lost = Object.keys(fixes).filter((id) => !rows.some((r) => r.visit.id === id));
if (lost.length) throw new Error(`Hay arreglos para visitas que no existen: ${lost.join(', ')}`);
const cities = (JSON.parse(readFileSync(new URL('../public/ciudades.json', import.meta.url), 'utf8')).cities as CityRow[]).map((r): CityRow => [r[0], r[1], r[2] || 'España', ...r.slice(3)]);
const unlisted = new Set<string>();
for (const { visit: v } of rows) {
  const before = `${v.city}, ${v.country}`;
  Object.assign(v, fixes[v.id]);
  const hit = canonical(cities, v.city, v.country);
  if (hit) Object.assign(v, { city: hit.city, country: hit.country }); else unlisted.add(`${v.city}, ${v.country}`);
  if (before !== `${v.city}, ${v.country}`) console.log(`${v.restaurant}: ${before} → ${v.city}, ${v.country}`);
}
if (unlisted.size) console.log(`Ciudades que no están en la lista: ${[...unlisted].join('; ')}`);

const q = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
const insert = (table: string, row: Record<string, string | number | null>) => `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`;
const now = Date.now();
const G = 'fundadores';
// Al repetir la copia los comensales no se borran: así cada cuenta sigue unida al suyo.
const sql = o.replace ? [
  `UPDATE groups SET name = ${q(o.name!)} WHERE id = ${q(G)};`,
  `DELETE FROM visit_history WHERE visit_id IN (SELECT id FROM visits WHERE group_id = ${q(G)});`,
  `DELETE FROM visits WHERE group_id = ${q(G)};`,
  `DELETE FROM invites WHERE group_id = ${q(G)} AND used_at IS NULL;`,
] : [insert('groups', { id: G, name: o.name!, is_public: 1, created_at: now })];
for (const p of Object.values(db.people)) sql.push(insert('people', { id: p.id, group_id: G, name: p.name, created_at: p.createdAt ?? now }).replace(/;$/, o.replace ? ' ON CONFLICT (id) DO UPDATE SET name = excluded.name, deleted_at = NULL;' : ';'));
for (const { visit: v, updatedAt } of rows) {
  const { diners, mainShared, starters, mains, desserts, adjustments, pricePerPerson, note } = v;
  const data = JSON.stringify({ diners, mainShared, starters, mains, desserts, adjustments, pricePerPerson, note });
  const score = breakdown(v).final;
  sql.push(insert('visits', { id: v.id, group_id: G, restaurant: v.restaurant, category: v.category, city: v.city, country: v.country, visited_at: v.visitedAt, score, data, created_at: v.visitedAt, updated_at: updatedAt }));
  sql.push(insert('visit_history', { visit_id: v.id, version: 1, action: 'import', snapshot: JSON.stringify(db.visits[v.id]), at: now }));
}
const person = (name: string) => Object.values(db.people).find((p) => p.name === name) ?? (() => { throw new Error(`No existe ${name}`); })();
const links: string[] = [];
for (const [name, role] of [[o.owner, 'owner'], ...o.founders!.split(',').filter(Boolean).map((n) => [n, 'member'])] as [string, string][]) {
  const token = randomBytes(32).toString('base64url');
  sql.push(insert('invites', { token_hash: createHash('sha256').update(token).digest('base64url'), group_id: G, role, person_id: person(name).id, expires_at: now + 60 * 86_400_000 }));
  links.push(`${name}: ${o['base-url']}/unirse/${token}`);
}
writeFileSync(output, sql.join('\n') + '\n', { mode: 0o600 });
console.log(`${rows.length} visitas y ${Object.keys(db.people).length} personas; ${drift.length} notas cambian.\nInvitaciones de fundador (personales, un uso, 60 días):\n${links.join('\n')}`);
