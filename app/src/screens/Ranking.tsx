import { useEffect, useState, type ReactNode } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { byScore, fmt, groupBy, mean, norm, places, plural } from '../lib.ts';
import { link } from '../router.ts';
import { Empty, Icon, Score, Segmented } from '../ui.tsx';
import { zoneOf, zoneStyle, type Zone } from '../zones.ts';

type Tab = 'places' | 'areas';
interface Entry { key: string; title: string; sub: ReactNode; score: number | null; zone: Zone; href?: string; open?: () => void }

/** El color del número 1 y las medallas dependen solo de la posición: si cambia el orden, cambian con él. */
const Board = ({ items }: { items: Entry[] }) => (
  <ol className="rows board">
    {items.map((it, i) => {
      const inner = <><span className="pos">{i + 1}</span><span className="row-main"><strong>{it.title}</strong><small>{it.sub}</small></span><Score value={it.score} /></>;
      return <li key={it.key} className={i === 0 ? 'first' : undefined} style={zoneStyle(it.zone)}>{it.href ? <a className="row" {...link(it.href)}>{inner}</a> : <button className="row" onClick={it.open}>{inner}</button>}</li>;
    })}
  </ol>
);
const NONE = { zone: '', city: '', category: '' };

export function Ranking({ data }: { data: GroupData }) {
  // Lo elegido se guarda en esta entrada del historial: se recupera al volver de una ficha y no al entrar desde el menú.
  const [saved] = useState(() => (history.state?.ranking?.gid === data.group.id ? history.state.ranking : {}));
  const [tab, setTab] = useState<Tab>(saved.tab ?? 'places');
  const [country, setCountry] = useState<string>(saved.country ?? '');
  const [q, setQ] = useState<string>(saved.q ?? '');
  const [f, setF] = useState<typeof NONE>(saved.f ?? NONE);
  const [open, setOpen] = useState<boolean>(saved.open ?? false);
  useEffect(() => history.replaceState({ ...history.state, ranking: { gid: data.group.id, tab, country, q, f, open } }, ''), [tab, country, q, f, open]);
  if (!data.visits.length) return <Empty title="Todavía no hay ranking"><p>Aparecerá con el primer restaurante puntuado.</p></Empty>;

  const inZone = (v: Visit, zone = f.zone) => !zone || norm(v.country) === norm(zone) || zoneOf(v.country, v.city).name === zone;
  const labels = (vs: Visit[], by: (v: Visit) => string) => groupBy(vs, by).map((g) => g.label).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const zones = labels(data.visits, (v) => v.country).flatMap((c) => [c, ...labels(data.visits.filter((v) => norm(v.country) === norm(c)), (v) => zoneOf(v.country, v.city).name).filter((z) => norm(z) !== norm(c)).map((z) => `\u2003${z}`)]);
  const select = (key: keyof typeof NONE, label: string, options: string[]) => (
    <select value={f[key]} aria-label={label} data-on={!!f[key]} onChange={(e) => { setF({ ...f, [key]: e.target.value, ...(key === 'zone' && { city: '' }) }); if (key !== 'category') setCountry(''); }}>
      <option value="">{label}</option>{options.map((o) => <option key={o} value={o.trim()}>{o}</option>)}
    </select>
  );
  const show = (t: Tab) => { setTab(t); setCountry(''); setF(NONE); setQ(''); scrollTo(0, 0); };
  const active = Object.values(f).filter(Boolean).length + (q.trim() ? 1 : 0);
  const top = (
    <div className="rank-top">
      <Segmented label="Ver el ranking por" value={tab} options={[['places', 'Restaurantes'], ['areas', 'GeoRanking']]} onChange={show} />
      {tab === 'places' && <button className="filter-btn" aria-expanded={open} aria-controls="filtros" onClick={() => setOpen(!open)}><Icon name="filter" />Filtrar{active > 0 && <b><span className="sr">, activos: </span>{active}</b>}</button>}
    </div>
  );

  if (tab === 'areas') {
    // Medias por visita, como en la v3: un sitio con dos visitas pesa el doble.
    const area = (vs: Visit[], by: (v: Visit) => string, what: (vs: Visit[]) => string, zone: (l: string) => Zone, open: (l: string) => void) => groupBy(vs, by).map((g): Entry => ({
      key: g.label, title: g.label, zone: zone(g.label), open: () => open(g.label), score: mean(g.items.map((v) => v.score).filter((s) => s !== null)),
      sub: <>{plural(places(g.items).length, 'restaurante')} · {what(g.items)}<br />Mejor: {[...g.items].sort(byScore)[0]!.restaurant}</>,
    })).sort(byScore);
    const inside = data.visits.filter((v) => norm(v.country) === norm(country));
    return (
      <>
        {top}
        {country && <button className="crumb" onClick={() => setCountry('')}><Icon name="back" />Países</button>}
        <p className="count">{country ? `Ciudades de ${country}, por nota media` : 'Países, por nota media'}</p>
        <Board items={country
          ? area(inside, (v) => v.city, (vs) => plural(labels(vs, (v) => v.category).length, 'cocina'), (l) => zoneOf(country, l), (city) => { setTab('places'); setF({ zone: country, city, category: '' }); scrollTo(0, 0); })
          : area(data.visits, (v) => v.country, (vs) => plural(labels(vs, (v) => v.city).length, 'ciudad', 'ciudades'), (l) => zoneOf(l), (l) => { setCountry(l); scrollTo(0, 0); })} />
      </>
    );
  }

  const found = (v: Visit) => norm(q).split(/\s+/).every((w) => norm(`${v.restaurant} ${v.category} ${v.city} ${v.country}`).includes(w));
  const items = places(data.visits.filter((v) => inZone(v) && (!f.city || norm(v.city) === norm(f.city)) && (!f.category || v.category === f.category) && found(v))).sort(byScore)
    .map(({ key, latest: v, visits, score }): Entry => ({ key, title: v.restaurant, sub: `${v.category} · ${v.city}${visits.length > 1 ? ` · media de ${visits.length} visitas` : ''}`, score, zone: zoneOf(v.country, v.city), href: `/visita/${data.group.id}/${v.id}` }));
  const avg = mean(items.map((i) => i.score).filter((s) => s !== null));
  return (
    <>
      {top}
      {country && <button className="crumb" onClick={() => { setTab('areas'); setF(NONE); }}><Icon name="back" />{country}</button>}
      {open && <div className="filters" id="filtros">
        <label className="search"><Icon name="search" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar" /></label>
        <div className="filter-row">
          {select('zone', 'Zona', zones)}
          {select('city', 'Ciudad', labels(data.visits.filter((v) => inZone(v)), (v) => v.city))}
          {select('category', 'Cocina', labels(data.visits, (v) => v.category))}
        </div>
      </div>}
      <p className="count" aria-live="polite"><span>{plural(items.length, 'restaurante')}{avg !== null && `, media ${fmt(avg)}`}</span>
        {active > 0 && <button className="text-btn" onClick={() => { setF(NONE); setQ(''); setCountry(''); }}>Quitar filtros</button>}</p>
      {items.length ? <Board items={items} /> : <Empty title="Nada con esos filtros"><p>Prueba con otra zona o cocina.</p></Empty>}
    </>
  );
}
