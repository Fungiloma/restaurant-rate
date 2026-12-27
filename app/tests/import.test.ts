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
const HOME = '--base-url=https://app.example.com';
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
  // La consulta del README dice lo que se va a perder.
  const [query] = /(?<=```sql\n)[^`]+/.exec(readFileSync(new URL('../README.md', import.meta.url), 'utf8'))!;
  const lost = () => db.prepare(query).first();
  expect(await lost()).toEqual({ visitas_nuevas: 1, visitas_cambiadas: 0, invitaciones_sin_usar: 1, comensales_ocultos: 0 });
  // Lo metido con «Importar copia» desde la app tampoco viene de la v3, aunque ya no se sepa qué cuenta lo hizo.
  const visit = `INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, data, created_at, updated_at, version) VALUES`, shot = JSON.stringify({ restaurant: 'Traída', data: { diners: ['a'] } });
  await apply(`${visit} ('i1', 'fundadores', 'Traída', 'Bar', 'Lugo', 'España', 1, '{}', 1, 1, 1), ('i2', 'fundadores', 'Traída', 'Bar', 'Lugo', 'España', 1, '{}', 1, 1, 2);
INSERT INTO visit_history VALUES ('i1', 1, 'import', 'u1', '${shot}', 1), ('i2', 1, 'import', NULL, '${shot}', 1), ('i2', 2, 'update', NULL, '${shot}', 1);
UPDATE visits SET version = version + 1 WHERE id = 'v1';`);
  expect(await lost()).toMatchObject({ visitas_nuevas: 3, visitas_cambiadas: 1 });
  const next = legacy();
  next.people.b.name = 'Beatriz';
  await apply(run(next, '--replace', HOME).sql);
  const all = async (sql: string) => (await db.prepare(sql).all()).results;
  expect(await all('SELECT id, deleted_at FROM visits ORDER BY id')).toEqual([{ id: 'p', deleted_at: null }, { id: 'v1', deleted_at: null }, { id: 'v2', deleted_at: null }]);
  expect(await all('SELECT id, name, user_id FROM people ORDER BY id')).toEqual([{ id: 'a', name: 'Ana', user_id: 'u1' }, { id: 'b', name: 'Beatriz', user_id: null }]);
  expect(await all('SELECT role FROM memberships')).toEqual([{ role: 'owner' }]);
  expect(await all('SELECT visit_id, action FROM visit_history ORDER BY visit_id')).toEqual([{ visit_id: 'v1', action: 'import' }, { visit_id: 'v2', action: 'import' }]);
  expect(await all('SELECT count(*) AS n FROM invites')).toEqual([{ n: 1 }]);
  expect(await all('PRAGMA foreign_key_check')).toEqual([]);
});

test('una visita que no vale se nombra con su campo, y --fix la arregla', () => {
  const broken = legacy({ city: '' });
  expect(() => run(broken)).toThrow(/v1 \(Uno\): city: /);
  expect(() => run(legacy({ restaurantName: undefined, mains: undefined }))).toThrow(/v1 \(sin nombre\): restaurant: .*mains: /);
  writeFileSync(`${dir}/fix.json`, JSON.stringify({ v1: { city: 'Lugo' } }));
  expect(run(broken, `--fix=${dir}/fix.json`).sql).toContain("'Uno', 'Bar', 'Lugo'");
});

test('una lista estropeada se dice en qué visita y campo está, y --fix la arregla antes de recorrerla', () => {
  const m1 = { id: 'm1', name: 'x', dinerId: 'a', scores: { a: 9 }, skipped: [] }, m2 = { ...m1, id: 'm2', dinerId: 'b', scores: { b: 5 } };
  for (const [broken, field, fix] of [
    [{ mains: [null, plate('m2', { b: 5 })] }, 'mains.0', { mains: [m1, m2] }], [{ mains: { x: plate('m1', { a: 9 }) } }, 'mains', { mains: [m1, m2] }], [{ hasStarter: true, starters: [null] }, 'starters.0', { starters: [] }], [{ hasDessert: true, desserts: 'no' }, 'desserts', { desserts: [] }],
    [{ adjustments: { a: null } }, 'adjustments.a', { adjustments: {} }], [{ diners: { x: 'a' } }, 'diners', { diners: ['a', 'b'] }], [{ diners: [null, 'b'] }, 'diners.0', { diners: ['a', 'b'] }],
  ] as const) {
    expect(() => run(legacy(broken)), field).toThrow(new RegExp(`v1 \\(Uno\\): ${field.replace('.', '\\.')}: `));
    writeFileSync(`${dir}/fix.json`, JSON.stringify({ v1: fix }));
    expect(run(legacy(broken), `--fix=${dir}/fix.json`, '--accept-changes').out, field).toContain('2 visitas y 2 personas');
  }
  expect(() => run({ ...legacy(), visits: { v1: null } })).toThrow(/v1 \(sin nombre\): /);
});

test('un comensal nulo, sin nombre o sin identificador se nombra, con las visitas en las que sale', () => {
  const { a } = legacy().people, with_ = (b: unknown) => ({ ...legacy({ diners: ['a', 'b'] }), people: { a, b } }) as never;
  for (const [b, why] of [[null, 'está vacío'], [{ id: 'b' }, 'no tiene nombre'], [{ id: 'b', name: ' ' }, 'no tiene nombre'], [{ name: 'Bea' }, 'no tiene identificador (Bea)'], [{ id: 7, name: 'Bea' }, 'no tiene identificador (Bea)']] as const)
    expect(() => run(with_(b)), why).toThrow(new RegExp(`Hay 1 comensales que no valen[^]*b: ${why.replace(/[()]/g, '\\$&')}\\. Sale en v1 \\(Uno\\)`));
  expect(() => run({ ...legacy(), people: { ...legacy().people, z: null } } as never)).toThrow(/z: está vacío\. No sale en ninguna visita/);
});

test('avisa de los comensales que no están en la copia', () => {
  const odd = legacy({ mainShared: true, diners: ['a', 'zz'] });
  const { out } = run(odd, '--accept-changes');
  expect(out).toContain('v1 (Uno): zz');
  // Dice qué pasará y cómo evitarlo, y ese arreglo vale.
  expect(out).toMatch(/no se podrán volver a guardar.*--fix/);
  writeFileSync(`${dir}/mesa.json`, JSON.stringify({ v1: { diners: ['a'] } }));
  const fixed = run(odd, '--accept-changes', `--fix=${dir}/mesa.json`);
  expect(fixed.out).not.toContain('no están en la copia');
  expect(fixed.sql).toContain('{"diners":["a"],"mainShared":true');
  expect(run(legacy()).out).not.toContain('no están en la copia');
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

test('si un comensal, una visita o un nombre chocan se para antes de tocar nada', async () => {
  const dump = async () => JSON.stringify(await Promise.all(['groups', 'people', 'visits', 'visit_history', 'invites'].map(async (t) => (await db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()).results)));
  const copy = run(legacy(), '--replace', HOME).sql, before = await dump();
  const blocked = async (conflict: string, undo: string, why: RegExp) => {
    await apply(conflict);
    const now = await dump();
    await expect(apply(copy)).rejects.toThrow(why);
    expect(await dump()).toBe(now);
    await apply(undo);
    expect(await dump()).toBe(before);
  };
  await blocked(`UPDATE people SET group_id = 'otro' WHERE id = 'b'`, `UPDATE people SET group_id = 'fundadores' WHERE id = 'b'`, /PARADO: ya son de otro grupo el comensal Beatriz\. Repite el script con esta opción:\n--own-ids=b\n/);
  await blocked(`UPDATE visits SET group_id = 'otro' WHERE id = 'v1'`, `UPDATE visits SET group_id = 'fundadores' WHERE id = 'v1'`, /PARADO: ya son de otro grupo la visita a Uno\. Repite el script con esta opción:\n--own-ids=v1\n/);
  await blocked(`INSERT INTO people (id, group_id, name, created_at) VALUES ('n', 'fundadores', 'ANA', 1)`, `DELETE FROM people WHERE id = 'n'`, /PARADO: ya hay otros comensales activos con el mismo nombre: ANA/);
  // Oculto o en otro grupo no molesta.
  await apply(`INSERT INTO people (id, group_id, name, created_at, deleted_at) VALUES ('n', 'fundadores', 'Ana', 1, 1), ('m', 'otro', 'Ana', 1, NULL)`);
  await apply(copy);
  const accents = legacy();
  accents.people.b.name = 'Ángel';
  await apply(`INSERT INTO people (id, group_id, name, created_at) VALUES ('z', 'fundadores', 'ÁNGEL', 1)`);
  await expect(apply(run(accents, '--replace', HOME).sql)).rejects.toThrow(/mismo nombre: ÁNGEL/);
  accents.people.a.name = 'ángel';
  expect(() => run(accents, '--replace', HOME)).toThrow(/repetidos en la copia/);
});

test('los arreglos solo cambian campos que existen, con valores que valen, y antes de comparar las notas', () => {
  const fix = (o: object) => { writeFileSync(`${dir}/fix.json`, JSON.stringify({ v1: o })); return () => run(legacy(), `--fix=${dir}/fix.json`); };
  for (const bad of [{ ciudad: 'Lugo' }, { id: 'v2' }, { city: '' }, { city: 7 }, { country: 'Narnia' }, { category: 'Bares' }, { visitedAt: 'ayer' }, { diners: ['a'] }, { mains: [{ id: 'm1', name: 'x', nota: 9, scores: {}, skipped: [] }] }]) expect(fix(bad), JSON.stringify(bad)).toThrow();
  expect(fix({ ciudad: 'Lugo' })).toThrow(/ciudad/);
  expect(fix({ restaurant: 'Otro', city: 'Lugo', pricePerPerson: 20 })().sql).toContain("'Otro', 'Bar', 'Lugo'");
  // Una nota corregida también cuenta como cambio.
  expect(fix({ mains: [{ id: 'm1', name: 'x', dinerId: 'a', scores: { a: 1 }, skipped: [] }, { id: 'm2', name: 'y', dinerId: 'b', scores: { b: 5 }, skipped: [] }] })).toThrow(/Uno: 7\.00 → 3\.00/);
});

test('las visitas reemplazadas toman una versión mayor que cualquiera anterior, también al repetirlo', async () => {
  const versions = async () => (await db.prepare(`SELECT v.id, v.version, h.version AS h FROM visits v JOIN visit_history h ON h.visit_id = v.id WHERE group_id = 'fundadores' ORDER BY v.id`).all<{ id: string; version: number; h: number }>()).results;
  // Una editada varias veces y otra en la papelera, con historial por delante.
  await apply(`UPDATE visits SET version = 7 WHERE id = 'v1'; UPDATE visits SET version = 4, deleted_at = 1 WHERE id = 'v2'; INSERT INTO visit_history VALUES ('v2', 9, 'delete', NULL, '{}', 1);`.replaceAll('; ', ';\n'));
  const copy = run(legacy(), '--replace', HOME).sql;
  await apply(copy);
  const [first] = await versions(), n = first!.version;
  expect(await versions()).toEqual([{ id: 'v1', version: n, h: n }, { id: 'v2', version: n, h: n }]);
  expect(n).toBeGreaterThan(9);
  // Falta una en la copia siguiente y vuelve en la otra: tampoco repite número.
  const { visits: { v1 }, ...rest } = legacy();
  await apply(run({ ...rest, visits: { v1 } }, '--replace', HOME).sql);
  const [second] = await versions();
  expect(second!.version).toBeGreaterThan(n);
  await apply(copy);
  const [third] = await versions();
  expect(third!.version).toBeGreaterThan(second!.version);
  expect(await versions()).toEqual(['v1', 'v2'].map((id) => ({ id, version: third!.version, h: third!.version })));
  expect(await db.prepare('SELECT deleted_at, created_by FROM visits WHERE id = ?').bind('v2').first()).toEqual({ deleted_at: null, created_by: null });
});

test('volver atrás la base y copiar otra vez no repite el número de versión', async () => {
  // Como si se restaurara: la base queda como estaba antes de cada copia.
  const back = () => apply(`DELETE FROM visit_history WHERE visit_id = 'v1';\nUPDATE visits SET version = 3 WHERE group_id = 'fundadores';`);
  const version = () => db.prepare(`SELECT version FROM visits WHERE id = 'v1'`).first<number>('version');
  const seen: unknown[] = [], copy = run(legacy(), '--replace', HOME).sql;
  for (let i = 0; i < 2; i++) { await back(); await apply(copy); seen.push(await version()); }
  expect(seen[1]).toBeGreaterThan(seen[0] as number);
  expect(Number.isSafeInteger(seen[1])).toBe(true);
});

test('si varios comensales y visitas son ya de otro grupo los nombra todos, y con --own-ids se copian sin tocar los suyos', async () => {
  const clean = "DELETE FROM visit_history;\nDELETE FROM visits;\nDELETE FROM invites;\nDELETE FROM memberships;\nDELETE FROM people;\nDELETE FROM groups";
  const all = async (sql: string) => (await db.prepare(sql).all<Record<string, any>>()).results;
  const theirs = `INSERT INTO groups (id, name, created_at) VALUES ('ajeno', 'Ajeno', 1);
INSERT INTO people (id, group_id, name, created_at) VALUES ('a', 'ajeno', 'Ana', 1), ('b', 'ajeno', 'Bea', 1);
INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, data, created_at, updated_at) VALUES ('v1', 'ajeno', 'Uno', 'Bar', 'Lugo', 'España', 1, '{}', 1, 1), ('v2', 'ajeno', 'Dos', 'Bar', 'Lugo', 'España', 1, '{}', 1, 1)`;
  const mixed = legacy({ hasStarter: true, starters: [plate('e1', { a: 9 }, { skipped: { b: true } })], adjustments: { a: { service: 0.5, price: 0 }, b: { service: 0, price: 0 } } });
  // La primera copia y las siguientes.
  for (const args of [[], ['--replace', HOME]]) {
    await apply(clean); await apply(theirs);
    if (args.length) await apply(`INSERT INTO groups (id, name, is_public, created_at) VALUES ('fundadores', 'F', 1, 1)`);
    const why = await apply(run(mixed, ...args).sql).then(() => '', (e: Error) => e.message);
    for (const name of ['el comensal Ana', 'el comensal Bea', 'la visita a Uno', 'la visita a Dos']) expect(why).toContain(name);
    const [ids] = /^--own-ids=[\w,-]+$/m.exec(why)!;
    expect(ids.slice(10).split(',').sort()).toEqual(['a', 'b', 'v1', 'v2']);
    // Repetirlo da los mismos identificadores.
    for (let i = 0; i < 2; i++) await apply(run(mixed, ...(i ? ['--replace', HOME] : args), ids).sql);
    expect(await all("SELECT id, name FROM people WHERE group_id = 'ajeno' ORDER BY id")).toEqual([{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }]);
    expect(await all("SELECT id, data FROM visits WHERE group_id = 'ajeno' ORDER BY id")).toEqual([{ id: 'v1', data: '{}' }, { id: 'v2', data: '{}' }]);
    const people = await all("SELECT id, name FROM people WHERE group_id = 'fundadores' ORDER BY name"), [ana, bea] = people.map((p) => p.id);
    expect(people.map((p) => [p.name, p.id.length])).toEqual([['Ana', 32], ['Bea', 32]]);
    const visits = await all("SELECT restaurant, score, data FROM visits WHERE group_id = 'fundadores' ORDER BY restaurant DESC");
    expect(visits).toHaveLength(2);
    expect(JSON.parse(visits[0]!.data)).toMatchObject({ diners: [ana, bea], starters: [{ scores: { [ana]: 9 }, skipped: [bea] }], mains: [{ dinerId: ana, scores: { [ana]: 9 } }, { dinerId: bea, scores: { [bea]: 5 } }], adjustments: { [ana]: { service: 0.5 } } });
    // En el historial queda lo que dice la v3.
    expect(await all("SELECT json_extract(h.snapshot, '$.id') AS id FROM visit_history h JOIN visits v ON v.id = h.visit_id WHERE group_id = 'fundadores' ORDER BY 1")).toEqual([{ id: 'v1' }, { id: 'v2' }]);
    expect(await all('PRAGMA foreign_key_check')).toEqual([]);
  }
  // Lo que se quitó de la copia se avisa y no impide seguir.
  const { sql, out } = run(mixed, '--own-ids=a,nada');
  expect(out).toContain('no están en esta copia. No se usan: nada\n');
  // Solo sale en la opción que da el mensaje, que es la primera línea.
  expect(sql.split('\n').slice(1).join('\n')).not.toContain('nada');
  // Aparece otro que choca cuando ya se había pasado alguno: la opción los trae todos, y añadida tal cual a lo que ya había vale.
  await apply(clean); await apply(theirs);
  const before = ['--own-ids=a,nada', '--own-ids=v1'], why = await apply(run(mixed, ...before).sql).then(() => '', (e: Error) => e.message), [ids] = /^--own-ids=[\w,-]+$/m.exec(why)!;
  expect(ids.slice(10).split(',').sort()).toEqual(['a', 'b', 'nada', 'v1', 'v2']);
  await apply(run(mixed, ...before, ids).sql);
  expect(await all("SELECT group_id, count(*) AS n FROM visits GROUP BY 1 ORDER BY 1")).toEqual([{ group_id: 'ajeno', n: 2 }, { group_id: 'fundadores', n: 2 }]);
});

test('las listas repetidas se juntan y lo que solo puede ir una vez se dice, en vez de valer lo último', () => {
  const invited = (...args: string[]) => run(legacy(), ...args).out.match(/^.+(?= \((administra|miembro)\))/gm);
  expect(invited('--founders=Bea', '--founders=Ana')).toEqual(['Ana', 'Bea']);
  for (const [name, x] of [['owner', 'Bea'], ['name', 'Otro'], ['fix', 'x.json'], ['base-url', 'https://b.example.com']]) expect(() => run(legacy(), `--${name}=${x}`, `--${name}=${x}`)).toThrow(new RegExp(`Solo puede ir una vez: --${name}\n`));
  // «--own-ids=a, b»: lo de después del espacio también se perdía.
  expect(() => run(legacy(), '--own-ids=a,', 'b')).toThrow(/Sobran argumentos: b\./);
});

test('--replace exige una dirección para las invitaciones, y tiene que valer', () => {
  expect(() => run(legacy(), '--replace')).toThrow(/hace falta --base-url/);
  for (const bad of ['app.example.com', 'ftp://app.example.com']) expect(() => run(legacy(), '--replace', `--base-url=${bad}`)).toThrow(/dirección completa/);
  expect(run(legacy(), '--replace', `${HOME}/`).out).toMatch(/Ana \(administra\): https:\/\/app\.example\.com\/unirse\/[\w-]+/);
  expect(run(legacy()).out).toContain('http://localhost:8787/unirse/');
});

test('una visita que está también entre las borradas se copia y se avisa', () => {
  const { out, sql } = run({ ...legacy(), deleted_visits: { v2: { deletedAt: 1 }, otra: { deletedAt: 1 } } });
  expect(out).toMatch(/Visitas que la v3 da por borradas y siguen en la copia: 1\. Se copian\..*\nv2 \(Dos\)\n/s);
  expect(sql).toContain("'Dos'");
  expect(run(legacy()).out).not.toContain('borradas');
});

test('avisa de los países que no reconoce, y los escritos de otra forma toman la ciudad de la lista', () => {
  const at = (city: string, country: string) => run(legacy({ city, country }));
  const odd = at('Aldea', 'Narnia').out;
  expect(odd).toContain('Países que no se reconocen: 1.'); expect(odd).toContain('«Narnia»: v1 (Uno, Aldea)');
  const uk = at('London', 'Inglaterra');
  expect(uk.out).not.toContain('Países que no'); expect(uk.out).toContain('Uno: London, Inglaterra → Londres, Reino Unido');
  // En una ciudad que no está en la lista se copia como venía: la app lo reconoce al leer.
  const town = at('Aldea Rara', 'Holanda');
  expect(town.out).not.toContain('Países que no'); expect(town.sql).toContain("'Aldea Rara', 'Holanda'");
});

test('una invitación por persona, con la de administrar por delante y el papel junto a cada enlace', () => {
  const data = legacy(); Object.assign(data.people, { c: { id: 'c', name: 'Martín', createdAt: 1 } });
  const invites = (...args: string[]) => {
    const { out, sql } = run(data, ...args);
    return [[...sql.matchAll(/INSERT INTO invites .*?'fundadores', '(\w+)', '(\w+)'/g)].map((m) => `${m[2]} ${m[1]}`), [...out.matchAll(/^(.+): http\S+$/gm)].map((m) => m[1])];
  };
  const all = [['a owner', 'b member', 'c member'], ['Ana (administra)', 'Bea (miembro)', 'Martín (miembro)']];
  for (const names of ['Ana,Bea,Martín', 'Bea,Ana,Martín,Bea', 'bea, ana , MARTIN,Martín,Martin,']) {
    const [ids, links] = invites(`--founders=${names}`);
    expect([names, ids![0], [...ids!].sort(), [...links!].sort()]).toEqual([names, 'a owner', ...all]);
  }
  expect(() => run(data, '--founders=Berta')).toThrow(/No existe Berta/);
  // Si dos solo se distinguen por la tilde, vale el nombre exacto; sin él no se sabe quién es.
  Object.assign(data.people, { d: { id: 'd', name: 'Martin', createdAt: 1 } });
  expect(invites('--founders=Martin,Martín')[0]).toEqual(['a owner', 'd member', 'c member']);
  expect(() => run(data, '--founders=MARTÍN')).not.toThrow();
  expect(() => run(data, '--founders=màrtin')).toThrow(/Hay varios que se llaman màrtin: Martín, Martin/);
});

test('las visitas que borró la v3 quedan apuntadas, también al repetir la copia, y no cuentan como visitas', async () => {
  const listed = async () => (await db.prepare("SELECT id FROM deleted_visits WHERE group_id = 'fundadores' ORDER BY length(id), id").all<{ id: string }>()).results.map((r) => r.id);
  const copy = (...ids: string[]) => run({ ...legacy(), deleted_visits: Object.fromEntries(ids.map((id) => [id, { deletedAt: 1 }])) }, '--replace', HOME);
  const [query] = /(?<=```sql\n)[^`]+/.exec(readFileSync(new URL('../README.md', import.meta.url), 'utf8'))!;
  // Crea la tabla si la migración no se ha aplicado, y la migración vale igual después.
  await apply("DROP TABLE IF EXISTS deleted_visits;\nDELETE FROM visit_history;\nDELETE FROM visits;\nDELETE FROM invites;\nDELETE FROM memberships;\nDELETE FROM people;\nDELETE FROM groups;\nINSERT INTO groups (id, name, is_public, created_at) VALUES ('fundadores', 'F', 1, 1)");
  const { out, sql } = copy('x1', 'v2', "raro'");
  expect(out).toContain('Visitas borradas en la v3: 2. No se copian');
  await apply(sql);
  await apply(readFileSync(new URL('../migrations/0003_deleted_visits.sql', import.meta.url), 'utf8').replace(/--.*$/gm, ''));
  // La que sigue en la copia no está borrada. De cada una, también el identificador que le daría «Importar copia».
  expect((await listed()).slice(0, 2)).toEqual(['x1', "raro'"]);
  expect((await listed()).map((id) => id.length)).toEqual([2, 5, 32, 32]);
  expect((await db.prepare('SELECT count(*) AS n FROM visits WHERE group_id = ?').bind('fundadores').first())).toEqual({ n: 2 });
  expect(await db.prepare(query).first()).toMatchObject({ visitas_nuevas: 0, visitas_cambiadas: 0 });
  await apply(copy('x2').sql);
  expect((await listed()).filter((id) => id.length < 32)).toEqual(['x2']);
});

test('una fecha que no es ni un número ni un texto dice de qué visita o comensal es', () => {
  const odd = (person: unknown, visit: unknown) => { const d = legacy({ updatedAt: visit }) as any; d.people.b.createdAt = person; return () => run(d); };
  for (const bad of [{ '.sv': 'timestamp' }, true, [1]]) {
    expect(odd(1, bad)).toThrow(/v1 \(Uno\): updatedAt: /);
    expect(odd(bad, 1)).toThrow(/b \(Bea\): createdAt: /);
  }
  for (const good of [5, '5', null, undefined]) expect(odd(good, good)).not.toThrow();
});
