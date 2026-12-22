// Arranque común de los recorridos en navegador: `wrangler dev` con datos inventados y Chromium.
// PORT y CONFIG (p. ej. .inline/wrangler.json) permiten lanzar varios a la vez o probar el empaquetado.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const PORT = process.env.PORT ?? '8799';
export const BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(`${tmpdir()}/rater-`);
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const config = process.env.CONFIG ? ['-c', process.env.CONFIG] : [];
const wrangler = (...a) => execFileSync('npx', ['wrangler', ...a, ...config, '--persist-to', dir], { env, stdio: 'pipe' });
const hash = (t) => createHash('sha256').update(t).digest('base64url');
writeFileSync(`${dir}/seed.sql`, readFileSync(new URL('seed.sql', import.meta.url), 'utf8').replace('HASH_ANA', hash('token-ana')).replace('HASH_BEA', hash('token-bea')));
wrangler('d1', 'migrations', 'apply', 'DB', '--local');
wrangler('d1', 'execute', 'DB', '--local', '--file', `${dir}/seed.sql`);
const server = spawn('npx', ['wrangler', 'dev', ...config, '--port', PORT, '--inspector-port', '0', '--persist-to', dir, '--var', 'DEV_LOGIN:1'], { env, stdio: 'ignore', detached: true });
const browser = await chromium.launch();
export const problems = [];

export const device = async (colorScheme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', colorScheme, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET/.test(m.text())) problems.push(m.text()); });
  return page;
};
export const a11y = async (page, where) => {
  await page.evaluate(axe);
  const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }));
  for (const v of violations) problems.push(`${where}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target).join(' ; ')}`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) problems.push(`${where}: desborda ${over}px`);
};
export const login = (page, name, path = '/') => page.goto(`${BASE}/auth/dev?name=${name}&return=${encodeURIComponent(path)}`);
export const step = async (name, f) => { const t = Date.now(); await f(); console.log(`✓ ${name} (${Date.now() - t} ms)`); };
export const next = (page) => page.click('.rate-foot .primary');
/** El servidor sigue aceptando conexiones pero no contesta, como con mala cobertura. */
export const freeze = (on) => process.kill(-server.pid, on ? 'SIGSTOP' : 'SIGCONT');

export async function run(f) {
  try {
    for (let i = 0; i < 60 && !(await fetch(BASE).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 250));
    await f();
    assert.deepEqual([...new Set(problems)], []);
    console.log('Sin errores de consola, accesibilidad ni desbordes.');
  } finally {
    await browser.close();
    process.kill(-server.pid, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
