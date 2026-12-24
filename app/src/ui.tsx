import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { fmt, tone } from './lib.ts';
import { toast, useStore } from './store.ts';

const PATHS = {
  list: 'M4 6h16M4 12h16M4 18h10', rank: 'M5 20v-7M12 20V4M19 20v-11', plus: 'M12 5v14M5 12h14', group: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.4a3.5 3.5 0 0 1 0 6.2M18 14.6c2.1.8 3.5 2.7 3.5 5.4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5', back: 'M15 5l-7 7 7 7', down: 'M6 9l6 6 6-6', close: 'M6 6l12 12M18 6L6 18', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  filter: 'M4 7h16M7 12h10M10 17h4', minus: 'M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', share: 'M12 15V4M8 7.5L12 3.5l4 4M5 13v6.5h14V13',
} as const;
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export const Score = ({ value, size = 'm' }: { value: number | null; size?: 's' | 'm' | 'xl' }) => <span className={`score ${size} ${tone(value)}`}>{fmt(value)}</span>;

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h2>{title}</h2>{children}</div>;

/** Un diálogo modal tapa lo que queda fuera, así que cada uno lleva el suyo. */
export function Toast() {
  const { toast } = useStore();
  return <div className="toast" role="status" aria-live="polite">{toast && <span key={toast.id}>{toast.text}</span>}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Se cierra antes de quitarlo de la página: si no, el navegador no devuelve el foco a lo que lo abrió.
  useLayoutEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-body">
        <header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button></header>
        {children}
      </div>
      <Toast />
    </dialog>
  );
}

export function Segmented<T extends string | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function Stepper({ label, value, min = 1, max = 40, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper"><span>{label}</span>
      <button type="button" className="round" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Menos: ${label}`}><Icon name="minus" /></button>
      <output>{value}</output>
      <button type="button" className="round" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`Más: ${label}`}><Icon name="plus" /></button>
    </div>
  );
}

const STEP = 0.05;
export function Slider({ label, value, min, max, onChange, format = fmt }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; format?: (n: number) => string }) {
  const put = (n: number) => onChange(Math.min(max, Math.max(min, Math.round(n * 100) / 100)));
  return (
    <div className="slider">
      <button type="button" className="round" onClick={() => put(value - STEP)} aria-label={`Bajar ${label}`}><Icon name="minus" /></button>
      <input type="range" style={{ '--p': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} min={min} max={max} step={STEP} value={value} aria-label={label} aria-valuetext={format(value)} onChange={(e) => put(e.target.valueAsNumber)} />
      <button type="button" className="round" onClick={() => put(value + STEP)} aria-label={`Subir ${label}`}><Icon name="plus" /></button>
    </div>
  );
}

async function shareLink(url: string, title: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(url); return 'copied'; } catch { return 'failed'; }
}

/**
 * Comparte o copia un enlace y lo confirma con esos textos. Si el navegador no deja, lo enseña para copiarlo a mano.
 * Safari lo rechaza cuando el servidor tarda desde el toque: el botón de esa hoja vuelve a intentarlo con uno reciente.
 */
export function useShare(copied: string, shared = '') {
  const [shown, setShown] = useState<{ url: string; title: string } | null>(null);
  const share = async (url: string, title: string) => {
    const r = await shareLink(url, title);
    if (r === 'failed') return setShown({ url, title });
    if (r === 'cancelled') return;
    setShown(null);
    const text = r === 'copied' ? copied : shared;
    if (text) toast(text);
  };
  return [share, shown && (
    <Sheet title="Copia el enlace" onClose={() => setShown(null)}>
      <label>El navegador no ha dejado compartirlo<input readOnly value={shown.url} onFocus={(e) => e.target.select()} /></label>
      <div className="actions"><button type="button" className="btn primary" onClick={() => void share(shown.url, shown.title)}>Compartir</button></div>
    </Sheet>
  )] as const;
}

export function download(data: unknown, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `${name}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
