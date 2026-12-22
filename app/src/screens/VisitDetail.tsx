import { useState } from 'react';
import { breakdown, plateScore } from '../../shared/scoring.ts';
import type { GroupData, Plate, VisitInput } from '../../shared/types.ts';
import { byScore, fmt, fmtDate, fmtDelta, fmtEuro, mean, placeKey, tone } from '../lib.ts';
import { back, go, link } from '../router.ts';
import { api, discardPending, forcePending, loadGroup, set, toast, useAction, useStore, type Draft } from '../store.ts';
import { download, Empty, Icon, Score, shareLink, Sheet } from '../ui.tsx';
import { zoneOf, zoneStyle } from '../zones.ts';
import { Reveal } from './Reveal.tsx';

export function VisitDetail({ data, id }: { data: GroupData; id: string }) {
  const s = useStore();
  const [confirm, setConfirm] = useState<'delete' | 'discard' | null>(null);
  const [instead, setInstead] = useState<Draft | null>(null);
  const [busy, run] = useAction();
  const v = data.visits.find((x) => x.id === id);
  if (!v) return <><header className="topbar"><button className="icon-btn" onClick={() => back()} aria-label="Volver"><Icon name="back" /></button></header><Empty title="Esta visita ya no está"><p>Puede que se haya borrado.</p><a className="btn" {...link('/')}>Ver restaurantes</a></Empty></>;

  const b = breakdown(v);
  const zone = zoneOf(v.country, v.city);
  const pending = s.pending.find((p) => p.visit.id === id);
  const name = (pid: string) => data.people.find((p) => p.id === pid)?.name ?? 'Alguien';
  const plates = [...v.starters, ...v.mains, ...v.desserts].map((p) => ({ p, score: plateScore(p, v.diners) })).filter((x) => x.score !== null).sort(byScore);
  const best = plates.length > 1 ? plates[0]!.p.id : '';
  const worst = plates.length > 2 ? plates.at(-1)!.p.id : '';
  const others = data.visits.filter((x) => x.id !== id && placeKey(x) === placeKey(v)).sort((a, z) => z.visitedAt - a.visitedAt);

  const remove = () => run(async () => {
    await api('DELETE', `/groups/${data.group.id}/visits/${id}`);
    setConfirm(null);
    go('/', true);
    await loadGroup(data.group.id);
    toast('Visita en la papelera. Puedes restaurarla desde Cuenta.');
  });
  const start = (draft: Draft) => { set({ draft }); go('/puntuar'); };
  // Solo cabe un borrador: el de esta visita se retoma y el de otra no se pisa sin preguntar.
  const edit = (visit: VisitInput, baseVersion: number) => {
    const draft: Draft = { gid: data.group.id, visit, baseVersion, step: 0 };
    if (s.draft?.visit.id === id) go('/puntuar');
    else if (s.draft) setInstead(draft);
    else start(draft);
  };
  const discard = () => {
    setConfirm(null);
    if (!s.data[data.group.id]?.visits.some((x) => x.id === id)) go('/', true);
    discardPending(id);
  };
  const other = s.draft?.visit.restaurant.trim() || 'otra visita';
  const share = () => run(async () => { if (await shareLink(location.href, `${v.restaurant}: ${fmt(v.score)}`) === 'copied') toast('Enlace copiado'); });

  const Course = ({ title, plates: ps, score }: { title: string; plates: Plate[]; score: number | null }) => ps.length ? (
    <section className="course"><header><h2>{title}</h2><Score value={score} size="s" /></header>
      {ps.map((p) => (
        <article className="plate" key={p.id}>
          <header><h3>{p.name || 'Sin nombre'}{p.id === best && <span className="tag best">El mejor</span>}{p.id === worst && <span className="tag worst">El peor</span>}</h3>{!p.dinerId && <Score value={plateScore(p, v.diners)} size="s" />}</header>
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
        <button className="icon-btn" onClick={share} aria-label="Compartir"><Icon name="share" /></button>
      </header>
      <div className="hero">
        <p>{v.category} · {v.city}{zone.name && !v.city.includes(zone.name) && zone.name !== v.country ? `, ${zone.name}` : ''}, {v.country}</p>
        <h1>{v.restaurant}</h1>
        <div className="hero-score"><Score value={b.final} size="xl" />
          <dl><div><dt>Comida</dt><dd>{fmt(b.base)}</dd></div><div><dt>Servicio</dt><dd>{fmtDelta(b.service)}</dd></div><div><dt>Precio</dt><dd>{fmtDelta(b.price)}</dd></div></dl></div>
        <p>{fmtDate(v.visitedAt)}{v.pricePerPerson !== null && ` · ${fmtEuro(v.pricePerPerson)} por persona`}</p>
        <p>{v.diners.map(name).join(', ')}</p>
      </div>
      </div>
      {pending && (
        <div className={`notice ${pending.error ? 'bad' : ''}`} role="status">
          {pending.error ? <><strong>No se ha podido subir.</strong> {pending.error}.
            <div className="actions">{pending.status === 409 && <button className="btn" disabled={busy} onClick={() => run(() => forcePending(pending))}>Guardar la mía</button>}
              <button className="btn" onClick={() => edit(pending.visit, pending.baseVersion)}>Editar</button>
              {(pending.status === 403 || pending.status === 404) && <button className="btn" onClick={() => download({ people: data.people.filter((p) => pending.visit.diners.includes(p.id)), visits: [pending.visit] }, v.restaurant)}>Descargar copia</button>}
              <button className="btn" onClick={() => setConfirm('discard')}>Descartar mis cambios</button></div></>
            : s.me?.user ? 'Guardada en este móvil. Se subirá cuando haya conexión.' : 'Guardada en este móvil. Inicia sesión en Cuenta para subirla.'}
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
        <button className="btn" onClick={() => { const { score: _s, version, createdBy: _c, canEdit: _e, ...visit } = v; edit(visit, pending?.baseVersion ?? version); }}>Editar visita</button>
        {!pending && <button className="btn danger" onClick={() => setConfirm('delete')}>Borrar</button>}
      </div>}
      {confirm === 'delete' && <Sheet title="¿Borrar esta visita?" onClose={() => setConfirm(null)}><p>Irá a la papelera del grupo y podrás restaurarla.</p><div className="actions"><button className="btn danger" disabled={busy} onClick={remove}>Borrar visita</button><button className="btn" onClick={() => setConfirm(null)}>Conservar</button></div></Sheet>}
      {confirm === 'discard' && <Sheet title="¿Descartar tus cambios?" onClose={() => setConfirm(null)}><p>Solo están en este móvil y no se podrán recuperar.</p><div className="actions"><button className="btn danger" onClick={discard}>Descartar</button><button className="btn" onClick={() => setConfirm(null)}>Conservar</button></div></Sheet>}
      {instead && <Sheet title="Tienes un borrador a medias" onClose={() => setInstead(null)}><p>Si editas esta visita, perderás el borrador de {other}.</p><div className="actions"><button className="btn primary" onClick={() => go('/puntuar')}>Seguir con el borrador</button><button className="btn danger" onClick={() => start(instead)}>Perderlo y editar esta</button></div></Sheet>}
    </>
  );
}
