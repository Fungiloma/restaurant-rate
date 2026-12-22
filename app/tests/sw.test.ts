import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const source = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8').replace('__VERSION__', 'x').replace('__FILES__', '[]');
let onFetch: (e: object) => void;
const cached: Record<string, string> = { '/': 'app guardada', '/privacidad': 'privacidad guardada' };
const never = () => new Promise<Response>(() => {});
const load = (fetch: () => Promise<Response>) => {
  const self = { addEventListener: (t: string, f: typeof onFetch) => { if (t === 'fetch') onFetch = f; } };
  const caches = { match: async (r: string | { url: string }) => { const hit = cached[typeof r === 'string' ? r : new URL(r.url).pathname]; return hit && new Response(hit); } };
  new Function('self', 'caches', 'fetch', 'location', source)(self, caches, fetch, { origin: 'https://app.example' });
};
const open = (path: string) => { let r!: Promise<Response>; onFetch({ request: { url: `https://app.example${path}`, method: 'GET', mode: 'navigate' }, respondWith: (x: Promise<Response>) => { r = x; } }); return r.then((x) => x.text()); };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test('si la red no responde, se abre la copia guardada', async () => {
  load(never);
  const app = open('/ranking?x=1'), privacy = open('/privacidad');
  await vi.advanceTimersByTimeAsync(3000);
  expect(await Promise.race([app, 'en blanco'])).toBe('app guardada');
  expect(await privacy).toBe('privacidad guardada');
});
test('con red llega siempre la última versión', async () => {
  load(async () => new Response('app nueva'));
  expect(await open('/')).toBe('app nueva');
});
test('sin red se abre la copia sin esperar', async () => {
  load(() => Promise.reject(new TypeError('sin red')));
  expect(await open('/')).toBe('app guardada');
});
