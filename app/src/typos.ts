// Erratas corrientes en el nombre de un plato. Una regla en vez de una lista: solo se corrige hacia los nombres de `WORDS`, y solo si la palabra no existe ya.
import { KIND, stem } from './foods.ts';

/** Lo que más se escribe mal, en singular; el plural sale solo. No están las que con una letra menos son otra cosa («pollo» y «polo», «macarrones» y «macarons»). */
const WORDS = `hamburguesa pizza croqueta tortilla ensalada ensaladilla hummus empanada empanadilla quesadilla paella fideua risotto torrija tiramisu brownie solomillo chuleton entrecot costilla alita
  calamares chipirones langostino zamburina vieira mejillones ceviche brava carbonara raviolis espaguetis lasana albondiga guacamole salmorejo gazpacho ensaimada berenjena alcachofa champinones`.split(/\s+/).flatMap((w) => (/[aeo]$/.test(w) ? [w, `${w}s`] : [w]));
/** Dos palabras iguales aquí solo se distinguen en letras dobles, «b» y «v», una hache muda o una «u» tras la «q». */
export const sound = (w: string) => w.replace(/^h(?=[aeiou])/, '').replace(/v/g, 'b').replace(/q(?!u)/g, 'qu').replace(/(.)\1+/g, '$1');
/** Falta, sobra o baila una letra. Con una cambiada por otra sería fácil acertar en una palabra distinta: «Castilla» no es «costilla». */
export function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x === y || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const BY_SOUND = new Map(WORDS.map((w) => [sound(w), w])), LONG = 8;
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
