// Para el build si en lo que llega al navegador hay algo que impida arrancar en iOS 15.4, el más antiguo que vale. El compilador traduce la sintaxis, pero no las expresiones regulares ni lo que falta en el navegador.
// Por debajo de 15.4 faltan crypto.randomUUID, <dialog> y Array.at.
import { globSync, readFileSync } from 'node:fs';
const NEWER = [
  ['(?<= o (?<! en una expresión regular (iOS 16.4)', /\(\?<[=!]/],
  ['bloque static en una clase (iOS 16.4)', /\bstatic\s*\{/],
  ['AbortSignal.timeout o any (iOS 16 y 17.4)', /AbortSignal\.(timeout|any)\b/],
  ['copias de lista: toSorted, toReversed, toSpliced, with (iOS 16)', /\.to(Sorted|Reversed|Spliced)\(/],
  ['Object.groupBy, Promise.withResolvers o Promise.try (iOS 17.4 y 18.2)', /\b(Object|Map)\.groupBy\b|Promise\.(withResolvers|try)\b/],
  ['CSS light-dark() sin traducir (iOS 17.5)', /light-dark\(/],
];
const found = globSync('dist/**/*.{js,css}', { cwd: new URL('..', import.meta.url) }).flatMap((f) => {
  const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  return NEWER.flatMap(([what, is]) => { const at = text.search(is); return at < 0 ? [] : [`${f}: ${what}: …${text.slice(Math.max(0, at - 30), at + 40)}…`]; });
});
if (found.length) { console.error(`No arrancaría o se vería mal en iPhone antiguos:\n${found.join('\n')}`); process.exit(1); }
