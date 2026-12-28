import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { breakdown, plateScore } from '../../shared/scoring.ts';
import { countryName } from '../../shared/countries.ts';
import type { GroupData, Plate } from '../../shared/types.ts';
import { bestAndWorst, byDate, fmt, fmtDate, fmtDelta, fmtEuro, mean, personIn, placeKey, tone } from '../lib.ts';
import { back, focusOn, go, link } from '../router.ts';
import { api, ApiError, canUpload, claimPending, discardPending, draftOn, editDraft, forcePending, foreign, get, isFull, openDraft, pendingOf, retryPending, sameDraft, set, shows, toast, useAction, useStore, without, wrote } from '../store.ts';
import { download, Empty, Icon, Score, Sheet, useShare } from '../ui.tsx';
import { zoneOf, zoneStyle } from '../zones.ts';
import { Reveal } from './Reveal.tsx';

export function VisitDetail({ data, id }: { data: GroupData; id: string }) {
  const s = useStore();
  const [confirm, setConfirm] = useState<'delete' | 'discard' | null>(null);
  const [instead, setInstead] = useState(false);
  // Al subir lo de otra cuenta, alguien la había cambiado: puede guardarse encima.
  const [clash, setClash] = useState(false);
  const [share, shareSheet] = useShare('Enlace copiado');
  const [busy, run] = useAction();
  const pending = pendingOf(s, id), alien = !!pending && foreign(s, pending), mine = !!pending && canUpload(s, pending);
  // Lo que hay que resolver ahora mismo. Lo que llega solo va por encima, sin mover la página: dentro de ella solo está el aviso que ya había al entrar o el que se ha pedido ver, mientras diga lo mismo.
  // Si se resuelve o pasa a decir otra cosa, que llevaría otros botones, se queda su hueco.
  const dropped = alien && (s.data[data.group.id]?.visits.some((x) => x.id === id) ? 'cambios en esta visita' : 'esta visita');
  const why = alien && pending.by ? [`${pending.by.name} dejó ${dropped} sin subir en este móvil.`, `Se subirá cuando vuelva a entrar con su cuenta. ${mine ? 'También puedes subirla con la tuya.' : 'Con la tuya no se puede.'}`]
    : alien ? ['Esta visita se guardó en este móvil y no se sabe con qué cuenta.', mine ? 'Si es tuya, súbela.' : 'Con la tuya no se puede subir.']
    : pending?.error ? ['No se ha podido subir.', `${pending.error}.`] : null;
  const [told, setTold] = useState(why?.join(' ')), shown = !!why && told === why.join(' ');
  const box = useRef<HTMLDivElement>(null), tall = useRef(0);
  useLayoutEffect(() => { if (box.current) { box.current.style.minHeight = `${tall.current}px`; tall.current = Math.max(tall.current, box.current.getBoundingClientRect().height); } });
  const v = data.visits.find((x) => x.id === id);
  // Salir a media animación, con «atrás», la da por vista.
  useEffect(() => () => { if (get().reveal === id && !location.pathname.endsWith(`/${id}`)) set({ reveal: null }); }, [id]);
  if (!v) return <><header className="topbar"><button className="icon-btn" onClick={() => back()} aria-label="Volver"><Icon name="back" /></button></header><Empty title="Esta visita ya no está"><p>Puede que se haya borrado.</p><a className="btn" {...link('/')}>Ver restaurantes</a></Empty></>;

  const b = breakdown(v);
  const zone = zoneOf(v.country, v.city);
  /** Al resolver un aviso desaparece lo pulsado: el teclado y el lector siguen en el aviso, si sigue abierto, o en el título. */
  const settle = () => void setTimeout(() => { if (document.activeElement === document.body) (box.current?.querySelector<HTMLElement>('.btn') ?? document.querySelector<HTMLElement>('.hero h1'))?.focus({ preventScroll: true }); });
  const solve = (f: () => Promise<unknown>) => void run(f).then(settle);
  const claim = () => solve(() => claimPending(pending!, clash).catch((e) => { setClash(e instanceof ApiError && e.status === 409); throw e; }));
  const name = (pid: string) => personIn(data, pid).name;
  const { best, worst } = bestAndWorst([...v.starters, ...v.mains, ...v.desserts].map((p) => plateScore(p, v.diners)).filter((x) => x !== null));
  const tag = (score: number | null) => (score === null ? null : best(score) ? <span className="tag best">El mejor</span> : worst(score) && <span className="tag worst">El peor</span>);
  const others = data.visits.filter((x) => x.id !== id && placeKey(x) === placeKey(v)).sort(byDate);

  const remove = () => run(async () => {
    const told = get().draft;
    await api('DELETE', `/groups/${data.group.id}/visits/${id}`);
    setConfirm(null);
    // Lo que se haya escrito mientras respondía no se avisó de que se perdía: se queda, y al abrirlo dice que la visita está en la papelera.
    set((s) => (s.draft?.visit.id === id && sameDraft(s.draft, told) ? { draft: null } : {}));
    // Con mala red puede que ya se esté en otra pantalla.
    if (location.pathname.endsWith(`/${id}`)) go('/', true);
    wrote(data.group.id, without(id));
    toast(`Visita en la papelera. Puedes restaurarla desde Cuenta${get().gid === data.group.id ? '' : `, eligiendo ${data.group.name}`}.`);
  }, shows(data.group.id, ({ visits }) => !visits.some((x) => x.id === id)));
  const draft = openDraft(s);
  const start = () => { set({ draft: editDraft(data.group.id, v) }); go('/puntuar'); };
  // Solo cabe un borrador: el de esta visita se retoma y el de otra no se pisa sin preguntar.
  const edit = () => (!draft ? start() : draft.visit.id === id ? go('/puntuar') : setInstead(true));
  const discard = () => {
    if (get().uploading === pending!.key) return;
    setConfirm(null);
    if (!s.data[data.group.id]?.visits.some((x) => x.id === id)) go('/', true);
    discardPending(pending!);
    settle();
  };
  // Lo que se está subiendo puede entrar igual: hasta que se sepa, no se descarta.
  const sending = !!pending && s.uploading === pending.key;
  const other = `${draft?.visit.restaurant.trim() || 'otra visita'}${draft && foreign(s, draft) ? `, que dejó ${draft.by?.name ?? 'otra cuenta'} en este móvil` : ''}`;

  const Course = ({ title, plates: ps, score }: { title: string; plates: Plate[]; score: number | null }) => ps.length ? (
    <section className="course"><header><h2>{title}</h2><Score value={score} size="s" /></header>
      {ps.map((p) => (
        <article className="plate" key={p.id}>
          <header><h3>{p.name || 'Sin nombre'}{tag(plateScore(p, v.diners))}</h3>{!p.dinerId && <Score value={plateScore(p, v.diners)} size="s" />}</header>
          <ul>{(p.dinerId ? [p.dinerId] : v.diners).map((d) => {
            const skipped = p.skipped.includes(d), n = p.scores[d] ?? 5;
            return <li key={d}><span>{name(d)}</span><span className="bar" aria-hidden="true">{!skipped && <i className={tone(n)} style={{ width: `${n * 10}%` }} />}</span><b>{skipped ? 'No probó' : fmt(n)}</b></li>;
          })}</ul>
        </article>
      ))}
    </section>
  ) : null;

  return (
    <>
      {s.reveal === id && <Reveal data={data} visit={v} onClose={() => set({ reveal: null })} />}
      <div className="banner" style={zoneStyle(zone)}>
      <header className="topbar">
        <button className="icon-btn" onClick={() => back()} aria-label="Volver"><Icon name="back" /></button>
        <button className="icon-btn" onClick={() => run(() => share(location.href, `${v.restaurant}: ${fmt(v.score)}`))} aria-label="Compartir"><Icon name="share" /></button>
      </header>
      <div className="hero">
        <p>{v.category} · {v.city}{zone.name && !v.city.includes(zone.name) && zone.name !== countryName(v.country) ? `, ${zone.name}` : ''}, {countryName(v.country)}</p>
        <h1 tabIndex={-1}>{v.restaurant}</h1>
        <div className="hero-score"><Score value={b.final} size="xl" />
          <dl><div><dt>Comida</dt><dd>{fmt(b.base)}</dd></div><div><dt>Servicio</dt><dd>{fmtDelta(b.service)}</dd></div><div><dt>Precio</dt><dd>{fmtDelta(b.price)}</dd></div></dl></div>
        <p>{fmtDate(v.visitedAt)}{v.pricePerPerson !== null && ` · ${fmtEuro(v.pricePerPerson)} por persona`}</p>
        <p>{v.diners.map(name).join(', ')}</p>
      </div>
      </div>
      {pending && !shown && <div className="notice standing" role="status" hidden={!!s.toast && !(why && isFull(s))}>
        {why && isFull(s) && <>{s.toast!.text}<br /></>}        {alien ? 'Esta visita está sin subir en este móvil y no se guardó con tu cuenta.' : pending.error ? `No se ha podido subir. ${pending.error}.` : `Guardada en este móvil.${!s.me ? '' : !s.me.user ? ' Inicia sesión en Cuenta para subirla.' : s.online ? ' Subiendo…' : s.down ? ' Se subirá cuando el servidor responda.' : ' Se subirá cuando haya conexión.'}`}
        {why && <button className="text-btn" onClick={() => { setTold(why.join(' ')); focusOn('.notice.bad .btn'); setTimeout(() => box.current?.scrollIntoView({ block: 'center' })); }}>Ver qué hacer</button>}</div>}
      {told && !shown && <div className="solved" ref={box} />}
      {pending && shown && (
        <div className="notice bad" role="status" ref={box}>
          <strong>{why[0]}</strong> {why[1]}
          {alien ? <>{clash && ' La visita ha cambiado después: si guardas esta, sustituirá a la que hay ahora.'}
            <div className="actions">{mine && <button className="btn" disabled={busy} onClick={claim}>{clash ? 'Guardar esta' : 'Subir con mi cuenta'}</button>}
              <button className="btn" onClick={() => download({ people: pending.visit.diners.map((d) => personIn(data, d)), visits: [pending.visit] }, pending.visit.restaurant)}>Descargar copia</button>
              <button className="btn" disabled={sending} onClick={() => setConfirm('discard')}>Descartar</button></div></>
            : <div className="actions">{pending.status === 409 ? <button className="btn" disabled={busy} onClick={() => solve(() => forcePending(pending))}>Guardar la mía</button> : <button className="btn" disabled={busy} onClick={() => solve(() => retryPending(pending))}>Reintentar</button>}
              <button className="btn" onClick={edit}>Editar</button>
              <button className="btn" onClick={() => download({ people: pending.visit.diners.map((d) => personIn(data, d)), visits: [pending.visit] }, v.restaurant)}>Descargar copia</button>
              <button className="btn" disabled={sending} onClick={() => setConfirm('discard')}>Descartar mis cambios</button></div>}
        </div>
      )}
      {others.length > 0 && <button className="repeat" onClick={() => document.getElementById('otras')?.scrollIntoView({ behavior: 'smooth' })}><span>{others.length + 1} visitas a este sitio<small>Nota media</small></span><Score value={mean([v, ...others].map((x) => x.score).filter((x) => x !== null))} /></button>}
      <dl className="parts">{([['Entrantes', b.starters], ['Principales', b.mains], ['Postres', b.desserts]] as const).map(([t, n]) => <div key={t}><dt>{t}</dt><dd><Score value={n} size="s" /></dd></div>)}</dl>
      {v.note && <blockquote>{v.note}</blockquote>}
      <Course title="Entrantes" plates={v.starters} score={b.starters} />
      <Course title="Principales" plates={v.mains} score={b.mains} />
      <Course title="Postres" plates={v.desserts} score={b.desserts} />
      {others.length > 0 && <section className="course" id="otras"><header><h2>Otras visitas</h2></header><ul className="rows">{others.map((o) => <li key={o.id}><a className="row" {...link(`/visita/${data.group.id}/${o.id}`)}><span className="row-main"><strong>{fmtDate(o.visitedAt)}</strong><small>{o.diners.map(name).join(', ')}</small></span><Score value={o.score} /></a></li>)}</ul></section>}
      {v.canEdit && <div className="actions end">
        <button className="btn" onClick={edit}>Editar visita</button>
        {!pending || alien ? <button className="btn danger" onClick={() => setConfirm('delete')}>Borrar</button> : !shown && <button className="btn danger" disabled={sending} onClick={() => setConfirm('discard')}>Descartar</button>}
      </div>}
      {shareSheet}
      {confirm === 'delete' && <Sheet title="¿Borrar esta visita?" onClose={() => setConfirm(null)}><p>Irá a la papelera del grupo y podrás restaurarla.</p>{draft?.visit.id === id && <p><strong>Perderás los cambios que tienes a medias.</strong></p>}<div className="actions"><button className="btn danger" disabled={busy} onClick={remove}>Borrar visita</button><button className="btn" onClick={() => setConfirm(null)}>Conservar</button></div></Sheet>}
      {/* Si termina de subir con la pregunta abierta, no se quita de debajo del dedo. */}
      {confirm === 'discard' && <Sheet title={alien ? '¿Descartar esta visita sin subir?' : '¿Descartar tus cambios?'} onClose={() => setConfirm(null)}><p>{pending ? `Solo están en este móvil y no se podrán recuperar.${pending.error ? '' : ' Si ya habían llegado a subirse, seguirán en el grupo.'}` : 'Ya se han subido: no queda nada que descartar.'}</p>{pending && draft && draft === draftOn(s, pending) && <p><strong>Perderás también los cambios que tienes a medias.</strong></p>}<div className="actions"><button className="btn danger" disabled={sending || !pending} onClick={discard}>Descartar</button><button className="btn" onClick={() => setConfirm(null)}>{pending ? 'Conservar' : 'Cerrar'}</button></div></Sheet>}
      {instead && <Sheet title={draft ? 'Tienes un borrador a medias' : 'Ya no hay nada a medias'} onClose={() => setInstead(false)}><p>{draft ? `Si editas esta visita, perderás el borrador de ${other}.` : 'El borrador se ha terminado o descartado en otra pestaña.'}</p><div className="actions"><button className="btn primary" disabled={!draft} onClick={() => go('/puntuar')}>Seguir con el borrador</button><button className="btn danger" onClick={start}>Perderlo y editar esta</button></div></Sheet>}
    </>
  );
}
