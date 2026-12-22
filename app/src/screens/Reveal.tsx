import { useEffect, useRef, useState } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { byScore, fmt, placeKey, places } from '../lib.ts';
import { Toast } from '../ui.tsx';
import { zoneOf, zoneStyle } from '../zones.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LINES = ['Contando los votos…', 'Deliberando…', 'Y la nota es…'];
const TOTAL = calm ? 900 : 3000;
const SPARKS = Array.from({ length: 28 }, (_, i) => ({ '--a': `${(i * 360) / 28 + (i % 3) * 5}deg`, '--d': `${130 + ((i * 47) % 110)}px`, '--s': `${6 + (i % 4) * 2}px` }) as React.CSSProperties);

/** Suspense al guardar una visita nueva: la nota no se enseña hasta el final. Tocar la pantalla la adelanta. */
export function Reveal({ data, visit, onClose }: { data: GroupData; visit: Visit; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [line, setLine] = useState(0);
  const [roll, setRoll] = useState('?');
  const [done, setDone] = useState(false);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  useEffect(() => {
    if (done) { if (!calm) navigator.vibrate?.([30, 40, 90]); return; }
    const timers = [setTimeout(() => setLine(1), TOTAL / 3), setTimeout(() => setLine(2), (TOTAL * 2) / 3), setTimeout(() => setDone(true), TOTAL)];
    const spin = calm ? undefined : setInterval(() => setRoll(fmt(Math.random() * 10)), 80);
    return () => { timers.forEach(clearTimeout); clearInterval(spin); };
  }, [done]);

  const all = places(data.visits).sort(byScore);
  const pos = all.findIndex((p) => p.key === placeKey(visit)) + 1;
  return (
    <dialog ref={ref} className="reveal" aria-label="Nota final" data-done={done} style={zoneStyle(zoneOf(visit.country, visit.city))} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={() => setDone(true)}>
      <p className="reveal-name">{visit.restaurant}</p>
      <div className="reveal-dial">
        <span className="ring" aria-hidden="true" />
        {done && !calm && <span className="sparks" aria-hidden="true">{SPARKS.map((s, i) => <i key={i} style={s} />)}</span>}
        {done ? <strong key="final">{fmt(visit.score)}</strong> : <span className="rolling" aria-hidden="true">{roll}</span>}
      </div>
      <p className="reveal-line" role="status">{done ? <><span className="sr">Nota final: {fmt(visit.score)}. </span>{pos === 1 ? 'Número 1' : `Puesto ${pos} de ${all.length}`} en {data.group.name}</> : LINES[line]}</p>
      <button className="btn" data-hidden={!done} disabled={!done} onClick={(e) => { e.stopPropagation(); onClose(); }}>Ver el detalle</button>
      <Toast />
    </dialog>
  );
}
