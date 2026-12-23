import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { getPlatformProxy } from 'wrangler';

let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>, db: D1Database;
const dir = mkdtempSync(`${tmpdir()}/rater-import-`);
const plate = (id: string, scores: object, o = {}) => ({ id, name: id, scores, ...o });
const legacy = (o: object = {}) => ({
  people: { a: { id: 'a', name: 'Ana', createdAt: 1 }, b: { id: 'b', name: 'Bea', createdAt: 1 } },
  visits: {
    v1: { id: 'v1', date: 1_700_000_000_000, restaurantName: 'Uno', category: 'Bar', city: 'A coruña', country: 'España', diners: ['a', 'b'], hasStarter: false, hasDessert: false, mains: [plate('m1', { a: 9 }), plate('m2', { b: 5 })], ...o },
    v2: { id: 'v2', date: 1_700_000_000_000, restaurantName: 'Dos', category: 'Bar', city: 'Isla Rara', country: 'España', diners: ['a'], hasStarter: false, hasDessert: false, mains: [plate('m3', { a: 7 })] },
  },
});
const run = (data: object, ...args: string[]) => {
  writeFileSync(`${dir}/copia.json`, JSON.stringify(data));
  const out = execFileSync('node', ['scripts/import-legacy.ts', `${dir}/copia.json`, `${dir}/out.import.sql`, '--owner=Ana', ...args], { encoding: 'utf8', stdio: 'pipe' });
  return { out, sql: readFileSync(`${dir}/out.import.sql`, 'utf8') };
};
const apply = (sql: string) => db.batch(sql.split(/;\n/).filter((s) => s.trim()).map((s) => db.prepare(s)));

beforeAll(async () => {
  proxy = await getPlatformProxy({ persist: false });
  db = proxy.env.DB;
  const sql = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  await db.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)));
});
afterAll(() => proxy.dispose());

test('repetir la copia cambia las visitas y conserva cuentas, miembros y los demás grupos', async () => {
  await apply(run(legacy()).sql);
  await apply(`INSERT INTO users VALUES ('u1', 'g1', 'x@example.com', 'Ana', 1);
INSERT INTO memberships VALUES ('fundadores', 'u1', 'owner', 1);
UPDATE people SET user_id = 'u1' WHERE id = 'a';
INSERT INTO groups (id, name, created_at) VALUES ('otro', 'Otro', 1);
INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, data, created_at, updated_at) VALUES ('p', 'otro', 'Privado', 'Bar', 'Lugo', 'España', 1, '{}', 1, 1), ('t', 'fundadores', 'De prueba', 'Bar', 'Lugo', 'España', 1, '{}', 1, 1);
INSERT INTO visit_history VALUES ('t', 1, 'create', 'u1', '{}', 1);
UPDATE visits SET deleted_at = 5 WHERE id = 'v2';`);
  // Sin --replace no toca nada.
  await expect(apply(run(legacy()).sql)).rejects.toThrow();
  const next = legacy();
  next.people.b.name = 'Beatriz';
  await apply(run(next, '--replace').sql);
  const all = async (sql: string) => (await db.prepare(sql).all()).results;
  expect(await all('SELECT id, deleted_at FROM visits ORDER BY id')).toEqual([{ id: 'p', deleted_at: null }, { id: 'v1', deleted_at: null }, { id: 'v2', deleted_at: null }]);
  expect(await all('SELECT id, name, user_id FROM people ORDER BY id')).toEqual([{ id: 'a', name: 'Ana', user_id: 'u1' }, { id: 'b', name: 'Beatriz', user_id: null }]);
  expect(await all('SELECT role FROM memberships')).toEqual([{ role: 'owner' }]);
  expect(await all('SELECT visit_id, action FROM visit_history ORDER BY visit_id')).toEqual([{ visit_id: 'v1', action: 'import' }, { visit_id: 'v2', action: 'import' }]);
  expect(await all('SELECT count(*) AS n FROM invites')).toEqual([{ n: 1 }]);
  expect(await all('PRAGMA foreign_key_check')).toEqual([]);
});

test('si cambia una nota se detiene y la enseña; solo sigue si se acepta', () => {
  const skipped = legacy({ mains: [plate('m1', { a: 9 }), plate('m2', { b: 5 }, { skipped: { b: true } })] });
  expect(() => run(skipped)).toThrow(/Uno: 7\.00 → 9\.00/);
  expect(run(skipped, '--accept-changes').out).toContain('Uno: 7.00 → 9.00');
});

test('las ciudades toman el nombre de la lista y las demás se avisan o se corrigen a mano', () => {
  const { out, sql } = run(legacy());
  expect(out).toContain('Uno: A coruña, España → A Coruña, España');
  expect(out).toContain('no están en la lista: Isla Rara, España');
  expect(sql).toContain("'A Coruña'");
  writeFileSync(`${dir}/fix.json`, JSON.stringify({ v2: { city: 'Lugo' } }));
  expect(run(legacy(), `--fix=${dir}/fix.json`).out).toContain('Dos: Isla Rara, España → Lugo, España');
  writeFileSync(`${dir}/fix.json`, JSON.stringify({ nada: { city: 'Lugo' } }));
  expect(() => run(legacy(), `--fix=${dir}/fix.json`)).toThrow(/no existen: nada/);
});
