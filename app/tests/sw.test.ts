import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const template = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8');
const APP = 'https://app.example', path = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, APP).pathname;
type Net = (path: string) => Response | Promise<Response>;
/** Un móvil: sus cachés duran de una versión a otra. */
function phone() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    const c = stores.get(name) ?? new Map<string, Response>(); stores.set(name, c);
    return { match: async (r: string | { url: string }) => c.get(path(r))?.clone(), put: async (r: string | { url: string }, x: Response) => void c.set(path(r), x.clone()) };
  };
  const caches = { open, keys: async () => [...stores.keys()], delete: async (k: string) => stores.delete(k), match: async (r: string | { url: string }) => { for (const k of stores.keys()) { const hit = await (await open(k)).match(r); if (hit) return hit; } } };
  const worker = (version: string, net: Net) => {
    const on: Record<string, (e: object) => void> = {}, log: string[] = [];
    const self = { addEventListener: (t: string, f: (e: object) => void) => { on[t] = f; }, skipWaiting: async () => void log.push('lista'), clients: { claim: async () => {} } };
    const source = template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(['/', '/privacidad', `/assets/${version}.js`, '/assets/letra.woff2']));
    new Function('self', 'caches', 'fetch', 'location', 'Request', source)(self, caches, async (r: string | { url: string }) => { log.push(path(r)); return net(path(r)); }, { origin: APP }, class { url: string; constructor(u: string) { this.url = u; } });
    const event = async (t: string) => { let p: unknown; on[t]!({ waitUntil: (x: unknown) => { p = x; } }); await p; };
    const get = async (url: string, mode = 'navigate') => { let r: Promise<Response> | undefined; on.fetch!({ request: { url: APP + url, method: 'GET', mode }, respondWith: (x: Promise<Response>) => { r = x; } }); return r && (await r).text(); };
    return { log, get, install: () => event('install'), activate: () => event('activate') };
  };
  return { stores, worker };
}
const html = (v: string) => `<script src="/assets/${v}.js">`;
const serve = (v: string): Net => (p) => new Response(p === '/' ? html(v) : `${p} de ${v}`);
const never: Net = () => new Promise<Response>(() => {});

test('la app se abre de la copia guardada sin esperar a la red', async () => {
  const p = phone(), one = p.worker('1', serve('1'));
  await one.install(); await one.activate();
  const later = p.worker('1', never);
  expect(await later.get('/visita/a/b?x=1')).toBe(html('1'));
  expect(await later.get('/privacidad')).toBe('/privacidad de 1');
  expect(await later.get('/assets/1.js', 'cors')).toBe('/assets/1.js de 1');
  expect([await later.get('/api/me', 'cors'), await later.get('/auth/google')]).toEqual([undefined, undefined]);
});

test('una versión que no llega entera, o con el HTML de otra, no se instala; lo que ya bajó no se repite', async () => {
  const p = phone(), one = p.worker('1', serve('1'));
  await one.install(); await one.activate();
  const cut = p.worker('2', (f) => (f === '/privacidad' ? Promise.reject(new Error('sin red')) : serve('2')(f)));
  await expect(cut.install()).rejects.toThrow('sin red'); expect(cut.log).not.toContain('lista');
  const mixed = p.worker('2', serve('3'));
  await expect(mixed.install()).rejects.toThrow('otra versión');
  const missing = p.worker('2', (f) => (f === '/' ? new Response('', { status: 404 }) : serve('2')(f)));
  await expect(missing.install()).rejects.toThrow('404');
  const two = p.worker('2', serve('2'));
  await two.install(); expect(two.log).toEqual(['/', '/privacidad', 'lista']);
  await two.activate(); expect(await two.get('/')).toBe(html('2'));
});

test('al activarse guarda la última versión completa anterior y borra el resto, sin tocar las cachés ajenas', async () => {
  const p = phone(); p.stores.set('otra-app', new Map());
  for (const v of ['1', '2']) { const w = p.worker(v, serve(v)); await w.install(); await w.activate(); }
  await p.worker('3', (f) => (f === '/' ? Promise.reject(new Error('sin red')) : serve('3')(f))).install().catch(() => {});
  const four = p.worker('4', serve('4')); await four.install(); await four.activate();
  expect([...p.stores.keys()]).toEqual(['otra-app', 'restaurant-rater-2', 'restaurant-rater-4']);
  // Una pantalla de la anterior que aún estaba cargando.
  expect(await p.worker('4', never).get('/assets/2.js', 'cors')).toBe('/assets/2.js de 2');
  // También si lo que faltó por llegar no fue el HTML, sea de esta versión de la app o de una que no apuntaba si estaba entera.
  await p.worker('5', (f) => (f === '/privacidad' ? Promise.reject(new Error('sin red')) : serve('5')(f))).install().catch(() => {});
  p.stores.set('restaurant-rater-6', new Map([['/', new Response(html('6'))], ['/assets/6.js', new Response('')]]));
  const seven = p.worker('7', serve('7')); await seven.install(); await seven.activate();
  expect([...p.stores.keys()]).toEqual(['otra-app', 'restaurant-rater-4', 'restaurant-rater-7']);
  expect(await p.worker('7', never).get('/assets/4.js', 'cors')).toBe('/assets/4.js de 4');
});

test('la última completa se reconoce aunque sea de una versión que no lo apuntaba', async () => {
  const p = phone();
  p.stores.set('restaurant-rater-1', new Map([['/', new Response(html('1'))], ['/privacidad', new Response('')], ['/assets/1.js', new Response('uno')]]));
  p.stores.set('restaurant-rater-2', new Map([['/', new Response(html('2'))], ['/privacidad', new Response('')]]));
  const three = p.worker('3', serve('3')); await three.install(); await three.activate();
  expect([...p.stores.keys()]).toEqual(['restaurant-rater-1', 'restaurant-rater-3']);
});
