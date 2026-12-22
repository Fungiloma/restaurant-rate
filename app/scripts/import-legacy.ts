// Convierte una copia de Firebase en SQL para D1 y comprueba que ninguna nota cambia.
// Uso: node scripts/import-legacy.ts <firebase.json> <salida.import.sql> --owner=<persona> --founders=<a,b> [--base-url=https://…]
// La salida contiene datos personales e invitaciones: no se sube al repositorio.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { convert, type LegacyDb } from '../shared/legacy.ts';
import { breakdown } from '../shared/scoring.ts';

const { values: o, positionals: [input, output] } = parseArgs({ allowPositionals: true, options: { owner: { type: 'string' }, name: { type: 'string', default: 'El Veredicto' }, founders: { type: 'string', default: '' }, 'base-url': { type: 'string', default: 'http://localhost:8787' } } });
if (!input || !output || !o.owner) throw new Error('Faltan argumentos');

const db = JSON.parse(readFileSync(input, 'utf8')) as LegacyDb;
const rows = convert(db);
const drift = rows.filter((r) => Math.abs(breakdown(r.visit).final! - r.legacyScore) > 1e-9);
if (drift.length) throw new Error(`Cambian ${drift.length} notas: ${drift.map((r) => r.visit.restaurant).join(', ')}`);

const q = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
const insert = (table: string, row: Record<string, string | number | null>) => `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`;
const now = Date.now();
const G = 'fundadores';
const sql = [insert('groups', { id: G, name: o.name!, is_public: 1, created_at: now })];
for (const p of Object.values(db.people)) sql.push(insert('people', { id: p.id, group_id: G, name: p.name, created_at: p.createdAt ?? now }));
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
console.log(`${rows.length} visitas y ${Object.keys(db.people).length} personas; 0 notas cambian.\nInvitaciones de fundador (personales, un uso, 60 días):\n${links.join('\n')}`);
