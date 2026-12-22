// Prueba database.rules.json contra el emulador de Realtime Database.
// Uso: RTDB_EMULATOR=127.0.0.1:9000 node --test tests/database-rules.test.mjs
// SEED (opcional): ruta a una copia real; comprueba que cada registro sigue siendo escribible.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const host = process.env.RTDB_EMULATOR ?? '127.0.0.1:9000';
assert.match(host, /^(127\.0\.0\.1|localhost):\d+$/, 'solo emulador local');
const url = (p) => `http://${host}/${p}.json?ns=rules-test`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const token = (email) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
  iss: 'https://securetoken.google.com/rules-test', aud: 'rules-test', sub: email, user_id: email,
  iat: now, exp: now + 3600, auth_time: now, email, firebase: { sign_in_provider: 'password' },
})}.`;
const GROUP = token('rater@restaurantrater.com');
const OTHER = token('otra@example.com');
// Los tokens van en ?auth=: en el emulador, "Authorization: Bearer" da permisos de administrador y se salta las reglas.
const call = async (method, path, body, auth) => (await fetch(url(path) + (auth && auth !== 'owner' ? `&auth=${auth}` : ''), {
  method,
  headers: auth === 'owner' ? { Authorization: 'Bearer owner' } : {},
  body: body === undefined ? undefined : JSON.stringify(body),
})).status;

const person = { id: 'p1', name: 'Ana', createdAt: 1 };
const visit = { id: 'v1', date: 1, restaurantName: 'Bar', diners: ['p1'], mains: [{ id: 'm', name: 'x', scores: { p1: 7 } }] };
const seed = process.env.SEED ? JSON.parse(readFileSync(process.env.SEED)) : { visits: { v1: visit }, people: { p1: person }, deleted_visits: { d1: { deletedAt: 1 } } };

before(async () => {
  const rules = readFileSync(new URL('../database.rules.json', import.meta.url));
  const r = await fetch(url('.settings/rules'), { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: rules });
  assert.equal(r.status, 200, await r.text());
  assert.equal(await call('PUT', '', seed, 'owner'), 200);
});

test('lectura publica', async () => assert.equal(await call('GET', ''), 200));

test('la cuenta del grupo puede reescribir todos los registros existentes', async () => {
  for (const store of ['visits', 'people', 'deleted_visits'])
    for (const [id, v] of Object.entries(seed[store])) assert.equal(await call('PUT', `${store}/${id}`, v, GROUP), 200, `${store}/${id}`);
});

test('la cuenta del grupo puede crear y borrar una visita', async () => {
  assert.equal(await call('PUT', 'visits/nueva', { ...visit, id: 'nueva' }, GROUP), 200);
  assert.equal(await call('DELETE', 'visits/nueva', undefined, GROUP), 200);
  assert.equal(await call('PUT', 'deleted_visits/nueva', { deletedAt: 2 }, GROUP), 200);
});

test('ni anonimos ni otras cuentas pueden escribir', async () => {
  for (const auth of [undefined, OTHER]) {
    assert.equal(await call('PUT', 'visits/x', { ...visit, id: 'x' }, auth), 401);
    assert.equal(await call('DELETE', `visits/${Object.keys(seed.visits)[0]}`, undefined, auth), 401);
  }
});

test('nadie puede borrar en bloque', async () => {
  for (const p of ['', 'visits', 'people', 'deleted_visits', 'groups']) assert.equal(await call('DELETE', p, undefined, GROUP), 401, p || '/');
});

test('se rechazan registros incompletos o con id distinto', async () => {
  assert.equal(await call('PUT', 'visits/x', { id: 'x' }, GROUP), 401);
  assert.equal(await call('PUT', 'visits/x', visit, GROUP), 401);
});
