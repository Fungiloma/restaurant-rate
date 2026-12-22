import { useState } from 'react';
import { plateScore } from '../../shared/scoring.ts';
import type { GroupData, Visit } from '../../shared/types.ts';
import { byScore, fmt, groupBy, mean, norm, places, plural } from '../lib.ts';
import { link } from '../router.ts';
import { Empty, Icon, Score, Segmented } from '../ui.tsx';
import { zoneOf, zoneStyle, type Zone } from '../zones.ts';

type Tab = 'places' | 'plates' | 'people';
interface Entry { key: string; title: string; sub: string; score: number | null; zone?: Zone; href?: string }

const Board = ({ items }: { items: Entry[] }) => (
  <ol className="rows board">
    {items.map((it, i) => {
      const inner = <><span className="pos">{i + 1}</span><span className="row-main"><strong>{it.title}</strong><small>{it.sub}</small></span><Score value={it.score} /></>;
      return <li key={it.key} className={i === 0 ? 'first' : undefined} style={zoneStyle(it.zone ?? zoneOf(''))}>{it.href ? <a className="row" {...link(it.href)}>{inner}</a> : <div className="row">{inner}</div>}</li>;
    })}
  </ol>
);
const dishes = (v: Visit) => [...v.starters, ...v.mains, ...v.desserts];
const NONE = { zone: '', city: '', category: '' };

export function Ranking({ data }: { data: GroupData }) {
  const [tab, setTab] = useState<Tab>('places');
  const [q, setQ] = useState('');
  const [f, setF] = useState(NONE);
  if (!data.visits.length) return <Empty title="Todavía no hay ranking"><p>Aparecerá con el primer restaurante puntuado.</p></Empty>;

  const inZone = (v: Visit, zone = f.zone) => !zone || norm(v.country) === norm(zone) || zoneOf(v.country, v.city).name === zone;
  const visits = data.visits.filter((v) => inZone(v) && (!f.city || norm(v.city) === norm(f.city)) && (!f.category || v.category === f.category));
  const found = (text: string) => norm(q).split(/\s+/).every((w) => norm(text).includes(w));
  const labels = (vs: Visit[], by: (v: Visit) => string) => groupBy(vs, by).map((g) => g.label).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const zones = labels(data.visits, (v) => v.country).flatMap((c) => [c, ...labels(data.visits.filter((v) => norm(v.country) === norm(c)), (v) => zoneOf(v.country, v.city).name).filter((z) => norm(z) !== norm(c)).map((z) => `\u2003${z}`)]);
  const select = (key: keyof typeof NONE, label: string, options: string[]) => (
    <select value={f[key]} aria-label={label} data-on={!!f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value, ...(key === 'zone' && { city: '' }) })}>
      <option value="">{label}</option>{options.map((o) => <option key={o} value={o.trim()}>{o}</option>)}
    </select>
  );

  const href = (v: Visit) => `/visita/${data.group.id}/${v.id}`;
  const filtered = Object.values(f).some(Boolean) || !!q.trim();
  let items: Entry[];
  if (tab === 'places') items = places(visits).filter(({ latest: v }) => found(`${v.restaurant} ${v.category} ${v.city} ${v.country}`)).sort(byScore)
    .map((p) => ({ key: p.key, title: p.latest.restaurant, sub: `${p.latest.category} · ${p.latest.city}`, score: p.score, zone: zoneOf(p.latest.country, p.latest.city), href: href(p.latest) }));
  else if (tab === 'plates') items = visits.flatMap((v) => dishes(v)
    .filter((p) => p.name && !/^(entrante|principal|postre)( \d+| de .+)?$/i.test(p.name) && found(`${p.name} ${v.restaurant}`))
    .map((p): Entry => ({ key: `${v.id}/${p.id}`, title: p.name, sub: v.restaurant, score: plateScore(p, v.diners), zone: zoneOf(v.country, v.city), href: href(v) }))).sort(byScore).slice(0, 50);
  else items = data.people.filter((p) => found(p.name)).flatMap((person): Entry[] => {
    const vs = visits.filter((v) => v.diners.includes(person.id));
    const given = vs.flatMap((v) => dishes(v).filter((p) => p.scores[person.id] !== undefined && !p.skipped.includes(person.id)).map((p) => p.scores[person.id]!));
    return given.length ? [{ key: person.id, title: person.name, sub: `${plural(vs.length, 'visita')} · ${plural(given.length, 'plato')}`, score: mean(given) }] : [];
  }).sort(byScore);
  const avg = mean(items.map((i) => i.score).filter((s) => s !== null));
  const clear = () => { setF(NONE); setQ(''); };

  return (
    <>
      <Segmented label="Ver ranking de" value={tab} options={[['places', 'Sitios'], ['plates', 'Platos'], ['people', 'Personas']]} onChange={setTab} />
      <div className="filters">
        <label className="search"><Icon name="search" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar" /></label>
        <div className="filter-row">
          {select('zone', 'Zona', zones)}
          {select('city', 'Ciudad', labels(data.visits.filter((v) => inZone(v)), (v) => v.city))}
          {select('category', 'Cocina', labels(data.visits, (v) => v.category))}
        </div>
      </div>
      <p className="count" aria-live="polite">
        <span>{tab === 'places' ? `${plural(items.length, 'restaurante')}${avg === null ? '' : `, media ${fmt(avg)}`}` : tab === 'plates' ? 'Los 50 mejores platos' : 'Nota media que pone cada persona'}</span>
        {filtered && <button className="text-btn" onClick={clear}>Quitar filtros</button>}
      </p>
      {items.length ? <Board items={items} /> : <Empty title="Nada con esos filtros"><p>Prueba con otra zona o cocina.</p></Empty>}
    </>
  );
}
