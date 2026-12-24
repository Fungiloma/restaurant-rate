import { useSyncExternalStore, type MouseEvent } from 'react';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
addEventListener('popstate', emit);
export const usePath = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => location.pathname);
export function go(path: string, replace = false) {
  const from = location.pathname;
  if (replace) {
    history.replaceState(history.state, '', path);
    // Si se vuelve justo a la pantalla de la que se venía, no se deja dos veces: el siguiente «Volver» no haría nada.
    if (history.state?.from === path) history.back();
  } else if (path !== from) history.pushState({ inApp: true, from }, '', path);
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
