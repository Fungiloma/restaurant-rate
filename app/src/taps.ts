/** Un doble toque dura menos que esto; quien va rápido tarda más en ver lo que ha cambiado. */
const WINDOW = 400, NEAR = 30;
let last: { t: number; x: number; y: number; on: Element | null } | undefined;

/**
 * El segundo toque de un doble toque no pulsa lo que el primero ha puesto en ese sitio: otro paso, otra pantalla o un diálogo.
 * Repetir sobre el mismo botón sí vale, como en «Más platos». El teclado llega con `detail` 0 y nunca se frena.
 */
const control = (target: Element) => target.closest('label') ?? target.closest('button, a, input, select, textarea, [role=option]') ?? target;
/** Los deslizadores se leen sin esperar al clic, así que lo preguntan ellos. */
export const stray = (e: MouseEvent) => !!last && e.timeStamp - last.t < WINDOW && Math.hypot(e.clientX - last.x, e.clientY - last.y) < NEAR && control(e.target as Element) !== last.on;
addEventListener('click', (e) => {
  if (!e.detail) return;
  if (stray(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  last = { t: e.timeStamp, x: e.clientX, y: e.clientY, on: control(e.target as Element) };
}, true);
// Y no pone el foco en un campo de texto, que abriría el teclado.
addEventListener('mousedown', (e) => { if (stray(e)) e.preventDefault(); }, true);
// Si entre los dos toques se ha escrito algo, no era un doble toque.
for (const t of ['input', 'keydown']) addEventListener(t, () => { last = undefined; }, true);
