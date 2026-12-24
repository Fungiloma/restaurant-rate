// Genera dist/sw.js con la lista de ficheros y una versión derivada de su contenido. Las pruebas le pasan otra carpeta y otra plantilla.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [dir, template = new URL('../src/sw.js', import.meta.url)] = process.argv.slice(2);
const dist = dir ? pathToFileURL(`${dir}/`) : new URL('../dist/', import.meta.url);
const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll('//', '/').slice(dist.pathname.length))
  .filter((f) => !['sw.js', '_headers', 'icons/icon-512.png', 'icons/icon-maskable-512.png'].includes(f) && !/(latin-ext|vietnamese).*woff2$/.test(f)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(new URL(f, dist)));
const version = hash.digest('hex').slice(0, 12);
const sw = readFileSync(template, 'utf8')
  .replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files.map((f) => (f === 'index.html' ? '/' : `/${f.replace(/\.html$/, '')}`))));
writeFileSync(new URL('sw.js', dist), sw);
console.log(`sw.js ${version}: ${files.length} ficheros`);
