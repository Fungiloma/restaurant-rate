// Erratas corrientes en el nombre de un plato. Una regla en vez de una lista: solo se corrige hacia los nombres de `WORDS`, y solo si la palabra no existe ya.
import { norm } from '../shared/visit.ts';
import { KIND, stem } from './foods.ts';

/** Lo que más se escribe mal, en singular; el plural sale solo. No están las que con una letra menos son otra cosa («pollo» y «polo», «macarrones» y «macarons»). */
const WRITTEN = `hamburguesa pizza croqueta tortilla ensalada ensaladilla hummus empanada empanadilla quesadilla paella fideuá risotto torrija tiramisú brownie cheesecake solomillo chuletón entrecot costilla alita
  calamares chipirones langostino zamburiña vieira mejillones ceviche brava carbonara raviolis espaguetis lasaña albóndiga guacamole salmorejo gazpacho ensaimada berenjena alcachofa champiñones huevo`.split(/\s+/).flatMap((w) => (/[aeo]$/.test(w) ? [w, `${w}s`] : [w]));
const WORDS = WRITTEN.map(norm);
/** Dos palabras iguales aquí solo se distinguen en letras dobles, «b» y «v», «ll» e «y» entre vocales, una hache muda o una «u» tras la «q». */
const sound = (w: string) => w.replace(/^h(?=[aeiou])/, '').replace(/v/g, 'b').replace(/([aeiou])y(?=[aeiou])/g, '$1l').replace(/q(?!u)/g, 'qu').replace(/(.)\1+/g, '$1');
/** Falta, sobra o baila una letra. Con una cambiada por otra sería fácil acertar en una palabra distinta: «Castilla» no es «costilla». */
export function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x === y || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** Al final, las que no siguen la regla. */
const BY_SOUND = new Map([...WORDS.map((w) => [sound(w), w] as const), ['crocreta', 'croqueta'], ['crocretas', 'croquetas'], ['cocreta', 'croqueta'], ['cocretas', 'croquetas'], ['bacalo', 'bacalao']]), LONG = 8;
const cache = new Map<string, string>();
/** La palabra bien escrita, si es una errata segura; si no, la misma. */
export function proper(w: string): string {
  let is = cache.get(w);
  if (is === undefined) {
    const s = sound(w);
    is = w.length < 4 || KIND.has(stem(w)) ? w : BY_SOUND.get(s) ?? (w.length >= LONG ? WORDS.find((x) => x[0] === w[0] && x.length >= LONG && near(sound(x), s)) : undefined) ?? w;
    cache.set(w, is);
  }
  return is;
}
/** Con sus tildes, para enseñarla. */
export const accented = (w: string) => WRITTEN[WORDS.indexOf(w)] ?? w;
