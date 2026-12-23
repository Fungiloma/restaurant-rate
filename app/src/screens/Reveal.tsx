import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { fmt, standing, tone } from '../lib.ts';
import { dishOf, MOTIFS, sceneOf, type Motif, type Scene } from '../scenes.ts';
import { Toast } from '../ui.tsx';
import { zoneOf, zoneStyle } from '../zones.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = (o: Record<string, string | number>) => o as CSSProperties;
/** Cuándo empieza cada acto: saltan los platos, se tapa la bandeja, giran las cifras y sale la nota. */
const ACTS = calm ? [0, 400, 800, 1200] : [0, 2600, 4200, 9300];
/** Lo que tarda en parar cada cifra: primero las centésimas y, muy despacio, la que importa. */
const STOPS = { cents: 1300, tenths: 2500, units: 4900 };
/** Tras salir la nota, lo que tarda el botón en responder: un doble toque para adelantarla no debe cerrarla sin verla. */
const GUARD = 700;
const VERDICT = { top: '¡Para volver mañana!', good: 'Muy digno', meh: 'Ni fu ni fa', bad: 'Con el hambre que traíamos…', none: 'Sin nota' };
const SPARKS = Array.from({ length: 28 }, (_, i) => css({ '--a': `${(i * 360) / 28 + (i % 3) * 5}deg`, '--d': `${130 + ((i * 47) % 110)}px`, '--s': `${6 + (i % 4) * 2}px` }));

/** Cifras al azar que acaban en la buena, con la penúltima lejos de ella, y cuánto dura cada una: cada vez más. */
export function spin(last: string, length: number, time: number, random = Math.random) {
  const digits: string[] = [], end = Number(last) >= 6 ? '3' : '9';
  while (digits.length < length - 2) { const x = String(Math.floor(random() * 10)); if (x !== digits.at(-1) && (digits.length < length - 3 || x !== end)) digits.push(x); }
  const weights = Array.from({ length: length - 1 }, (_, i) => 1 + 14 * (i / (length - 2)) ** 4), sum = weights.reduce((a, b) => a + b, 0);
  return { digits: [...digits, end, last], waits: weights.map((w) => (w * time) / sum) };
}

/** La cifra buena no se ve hasta el último salto. */
function Reel({ digit, length, time }: { digit: string; length: number; time: number }) {
  const [{ digits, waits }] = useState(() => spin(digit, length, time)), [at, setAt] = useState(0);
  const stopped = at === length - 1;
  useEffect(() => {
    if (stopped) { navigator.vibrate?.(25); return; }
    const t = setTimeout(() => setAt(at + 1), waits[at]);
    return () => clearTimeout(t);
  }, [at, stopped, waits]);
  return <span className="reel" data-stopped={stopped}><i key={at}>{digits[at]}</i></span>;
}

/** Las siluetas se reparten a lo ancho y salen del suelo una tras otra. El suelo se sale del dibujo para llegar a los bordes de una pantalla ancha. */
function Skyline({ scene }: { scene: Scene }) {
  const list: Motif[] = scene.motifs.map((m) => MOTIFS[m]);
  const room = 380, wide = list.reduce((a, m) => a + m.w, 0), k = Math.min(1.35, room / wide), gap = (390 - wide * k) / (list.length + 1);
  let x = 0;
  return (
    <svg className="skyline" viewBox="0 0 390 180">
      <path className="far" d="M-180 180V168Q-50 168 0 132Q50 96 104 124T214 108T318 122T390 102C402 63 450 60 500 110S600 168 700 168V180Z" />
      <g className="near">{list.map((m, i) => {
        x += gap; const at = x; x += m.w * k;
        return <g key={i} style={css({ '--i': i })}><g transform={`translate(${at} 170) scale(${k})`}><path d={m.d} />{m.l && <path className="lights" d={m.l} />}
          {m.spin && <g transform={`translate(${m.spin.join(' ')})`}><path className="sails" d="M-1.500 0L-6-32H1.500L1.500 0ZM0-1.500L32-6V1.500H0ZM1.500 0L6 32H-1.500V0ZM0 1.500L-32 6V-1.500H0Z" /></g>}</g></g>;
      })}<path d="M-2000 169H2390V180H-2000Z" /></g>
      {scene.sea && <path className="sea" d={`M-2000 180V166${'q15-8 30 0t30 0'.repeat(74)}V180Z`} />}
    </svg>
  );
}

const Cloche = () => (
  <svg className="cloche" viewBox="0 0 280 170" aria-hidden="true">
    {[96, 140, 184].map((x, i) => <path key={x} className="steam" style={css({ '--i': i })} d={`M${x} 18q-7-6 0-12t0-12`} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0" />)}
    <circle cx="140" cy="22" r="11" fill="#e3b04b" /><path d="M4 160Q8 32 140 32T276 160Z" fill="#fff8e8" /><path d="M34 140Q42 64 112 48" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" /><path d="M246 160Q244 74 176 38Q272 52 276 160Z" fill="#e8d9b8" /><rect y="156" width="280" height="14" rx="7" fill="#e3b04b" />
  </svg>
);

/** Dibujada: el emoji es de 2020 y en móviles antiguos sale un cuadrado. */
const Fly = () => (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <path d="M8 10L4 7M7 16H2M8 21L4 25M20 10L24 7M21 16H26M20 21L24 25" stroke="#1d160b" strokeWidth="1.500" strokeLinecap="round" /><ellipse cx="14" cy="17" rx="5" ry="8" fill="#1d160b" /><circle cx="14" cy="7.500" r="4" fill="#1d160b" /><circle cx="11.500" cy="6.500" r="1.800" fill="#c8321f" /><circle cx="16.500" cy="6.500" r="1.800" fill="#c8321f" />
    <path d="M13 11Q2 13 4 24Q11 23 13 11ZM15 11Q26 13 24 24Q17 23 15 11Z" fill="#fff" opacity=".7" />
  </svg>
);

/** Suspense al guardar una visita nueva: la nota no se enseña hasta el final. Tocar la pantalla la adelanta. */
export function Reveal({ data, visit, onClose }: { data: GroupData; visit: Visit; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), born = useRef(0);
  const [act, setAct] = useState(0), [ready, setReady] = useState(false);
  const done = act === 3;
  useEffect(() => { const d = ref.current!; born.current = Date.now(); d.showModal(); return () => d.close(); }, []);
  useEffect(() => {
    if (done) { if (!calm) navigator.vibrate?.([30, 40, 90]); return; }
    const t = setTimeout(() => { if (act === 0 && !calm) navigator.vibrate?.(40); setAct(act + 1); }, ACTS[act + 1]! - ACTS[act]!);
    return () => clearTimeout(t);
  }, [act, done]);

  useEffect(() => { if (!done) return; const t = setTimeout(() => setReady(true), GUARD); return () => clearTimeout(t); }, [done]);

  const zone = zoneOf(visit.country, visit.city), scene = sceneOf(zone.name), mood = tone(visit.score);
  const [units, cents] = fmt(visit.score).split(',');
  const dish = dishOf(visit.category);
  const foods = useMemo(() => [...scene.foods, dish, scene.foods[0]!, dish], [scene, dish]);
  const rain = useMemo(() => Array.from({ length: mood === 'top' ? 34 : 12 }, (_, i) => ({ food: foods[i % 4]!, style: css({ left: `${Math.random() * 96}%`, fontSize: `${1.25 + Math.random() * 1.25}rem`, '--t': `${2.2 + Math.random() * 1.8}s`, '--w': `${Math.random() * 2.2}s`, '--r': `${i % 2 ? 420 : -380}deg` }) })), [foods, mood]);
  const rank = useMemo(() => standing(data.visits, visit), [data.visits, visit]);
  const first = !!rank?.fresh && (mood === 'top' || mood === 'good');
  const party = done && !calm && (mood === 'top' || mood === 'good');
  // Un segundo toque sin querer al guardar no debe estropear la sorpresa.
  const skip = () => { if (Date.now() - born.current > 700) setAct(3); };
  return (
    <dialog ref={ref} className="reveal" aria-label="Nota final" data-act={act} data-tone={mood} style={zoneStyle(zone)} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={skip}>
      <div className="scene" aria-hidden="true">
        <span className="sun" /><Skyline scene={scene} />
        {party && <span className="rain">{rain.map((r, i) => <i key={i} style={r.style}>{r.food}</i>)}</span>}
        {done && !calm && mood === 'meh' && <span className="roller">{dish}</span>}
      </div>
      <p className="reveal-name">{visit.restaurant}<small>{visit.city}</small></p>
      <div className="stage">
        {!calm && act === 0 && foods.map((f, i) => <span key={i} className="food" aria-hidden="true" style={css({ '--i': i, '--x': `${i % 2 ? 60 : -60}vw`, '--y': `${-110 - (i % 3) * 25}px` })}><i>{f}</i></span>)}
        {!calm && act === 2 && visit.score !== null && <span className="reels" aria-hidden="true"><Reel digit={units!} length={24} time={STOPS.units} /><span>,</span><Reel digit={cents![0]!} length={18} time={STOPS.tenths} /><Reel digit={cents![1]!} length={13} time={STOPS.cents} /></span>}
        {party && <span className="sparks" aria-hidden="true">{SPARKS.map((s, i) => <i key={i} style={s} />)}</span>}
        {done && <strong>{fmt(visit.score)}</strong>}
        {done && first && <span className="crown" aria-hidden="true">👑</span>}
        {done && !calm && mood === 'bad' && <span className="fly" aria-hidden="true"><Fly /></span>}
        <span className="tray" aria-hidden="true" />
        {(calm ? !done : act < 3) && <Cloche />}
      </div>
      <p className="reveal-line" role="status">{done
        ? <span key="end"><span className="sr">Nota final: {fmt(visit.score)}. </span><b>{first ? '¡Directo al número 1!' : VERDICT[mood]}</b>{rank && `${rank.pos === 1 ? 'Número 1' : `Puesto ${rank.pos} de ${rank.of}`} en ${data.group.name}${rank.visits > 1 ? `, por la media de sus ${rank.visits} visitas` : ''}`}</span>
        : <span key={act}>{['Contando los votos…', scene.line, 'Y la nota es…'][act]}</span>}</p>
      <button className="btn" data-hidden={!done} disabled={!done} aria-disabled={!ready} onClick={(e) => { e.stopPropagation(); if (ready) onClose(); }}>Ver el detalle</button>
      <Toast />
    </dialog>
  );
}
