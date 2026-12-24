import { useEffect, useRef, useSyncExternalStore, type MouseEvent } from 'react';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
/** La pantalla que se ve y su sitio en el historial. Al atender un «atrás» sin salir, la dirección cambia un instante y vuelve. */
let path = location.pathname;
const index = (): number => history.state?.n ?? 0;
let at = index(), returning = false;
/** Quienes atienden el «atrás» del móvil, el último primero. Las hojas van detrás del formulario, que puede montarse a la vez que la suya. */
const blockers: { run: () => void }[] = [];
addEventListener('popstate', () => {
  const away = at - index(), top = blockers.at(-1);
  // Se vuelve a la entrada en la que se estaba y, ya en ella, se hace lo que toque. Así no hacen falta entradas de más, que habría que deshacer al salir.
  if (away && (returning || (away > 0 && top))) { returning = true; history.go(away); return; }
  if (returning) { returning = false; top?.run(); return; }
  path = location.pathname; at = index();
  emit();
});
export function useBack(run: (() => void) | undefined, sheet = false) {
  const last = useRef(run), on = !!run;
  useEffect(() => { last.current = run; });
  useEffect(() => {
    if (!on) return;
    const me = { run: () => last.current?.() };
    blockers[sheet ? 'push' : 'unshift'](me);
    return () => { blockers.splice(blockers.indexOf(me), 1); };
  }, [on]);
}
export const usePath = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => path);
export function go(to: string, replace = false) {
  const from = location.pathname;
  if (replace) {
    history.replaceState(history.state, '', to);
    // Si se vuelve justo a la pantalla de la que se venía, no se deja dos veces: el siguiente «Volver» no haría nada.
    if (history.state?.from === to) { at--; history.back(); }
  } else if (to !== from) history.pushState({ inApp: true, from, n: ++at }, '', to);
  path = to;
  scrollTo(0, 0);
  emit();
}
/** Vuelve a la pantalla anterior o, si se entró por un enlace directo, a `fallback`. */
export const back = (fallback = '/') => (history.state?.inApp ? history.back() : go(fallback, true));
/** Cuando lo pulsado desaparece, el teclado y el lector siguen en lo que lo sustituye. */
export const focusOn = (selector: string) => void setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
/** Un `%` mal escrito en la dirección no debe dejar la página en blanco. */
export const segments = (path: string) => path.split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
export const link = (path: string) => ({
  href: path,
  onClick: (e: MouseEvent) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); go(path); } },
});
