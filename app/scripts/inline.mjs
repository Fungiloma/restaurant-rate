// Empaqueta dist/ dentro del Worker, para desplegar desde sitios que no pueden usar la subida de assets de Cloudflare
// (por ejemplo, detrás de un proxy que reescribe Authorization). Con acceso normal basta `wrangler deploy`.
// Uso: npm run build && node scripts/inline.mjs && npx wrangler deploy -c .inline/wrangler.json
import { createHash } from 'node:crypto';
import { cpSync, globSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
rmSync('.inline', { recursive: true, force: true });
mkdirSync('.inline');
const files = globSync('**/*', { cwd: 'dist' }).filter((f) => statSync(`dist/${f}`).isFile() && f !== '_headers');
const rows = files.map((f, i) => {
  const type = TYPES[extname(f)];
  if (!type) throw new Error(`Tipo desconocido: ${f}`);
  cpSync(`dist/${f}`, `.inline/${i}.bin`);
  return { path: `/${f}`, type, etag: `"${createHash('sha256').update(readFileSync(`dist/${f}`)).digest('hex').slice(0, 20)}"`, i };
});
const rules = [];
for (const line of readFileSync('dist/_headers', 'utf8').split('\n').filter((l) => l.trim())) {
  if (!line.startsWith(' ')) rules.push([line.trim(), {}]);
  else { const at = line.indexOf(':'); rules.at(-1)[1][line.slice(0, at).trim()] = line.slice(at + 1).trim(); }
}
writeFileSync('.inline/entry.js', `${rows.map((r) => `import f${r.i} from './${r.i}.bin';`).join('\n')}
import app from '../worker/index.ts';
const files = new Map([${rows.map((r) => `[${JSON.stringify(r.path)}, [f${r.i}, ${JSON.stringify(r.type)}, ${JSON.stringify(r.etag)}]]`).join(', ')}]);
const rules = ${JSON.stringify(rules)};
export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (/^\\/(api|auth)\\//.test(pathname)) return app.fetch(request, env, ctx);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    if (pathname.startsWith('/assets/') && !files.has(pathname)) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    const [body, type, etag] = files.get(pathname) ?? files.get(pathname + '.html') ?? files.get('/index.html');
    const headers = new Headers({ 'Content-Type': type, ETag: etag, 'Cache-Control': 'public, max-age=0, must-revalidate' });
    for (const [path, set] of rules) if (path.endsWith('*') ? pathname.startsWith(path.slice(0, -1)) : pathname === path) for (const [k, v] of Object.entries(set)) headers.set(k, v);
    if (request.headers.get('If-None-Match')?.replace('W/', '') === etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : body, { headers });
  },
};
`);
const { assets: _, ...config } = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
config.d1_databases[0].migrations_dir = '../migrations';
writeFileSync('.inline/wrangler.json', JSON.stringify({ ...config, main: 'entry.js', rules: [{ type: 'Data', globs: ['*.bin'] }] }, null, 2));
console.log(`${rows.length} ficheros empaquetados`);
