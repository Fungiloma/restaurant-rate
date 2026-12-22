import { useState } from 'react';
import { plateScore } from '../../shared/scoring.ts';
import type { GroupData, Visit } from '../../shared/types.ts';
import { byScore, groupBy, mean, places, plural } from '../lib.ts';
import { link } from '../router.ts';
import { Empty, Icon, Score, Segmented } from '../ui.tsx';
import { zoneOf, zoneStyle, type Zone } from '../zones.ts';

type Tab = 'places' | 'areas' | 'plates' | 'people';
interface Entry { key: string; title: string; sub: string; score: number | null; zone?: Zone; href?: string; open?: () => void }

const Board = ({ items }: { items: Entry[] }) => (
  <ol className="rows board">
    {items.map((it, i) => {
      const inner = <><span className="pos">{i + 1}</span><span className="row-main"><strong>{it.title}</strong><small>{it.sub}</small></span><Score value={it.score} /></>;
      return <li key={it.key} className={i === 0 ? `first ${it.zone?.pattern ?? 'tile'}` : ''} style={zoneStyle(it.zone ?? zoneOf(''))}>{it.href ? <a className="row" {...link(it.href)}>{inner}</a> : it.open ? <button className="row" onClick={it.open}>{inner}</button> : <div className="row">{inner}</div>}</li>;
    })}
  </ol>
);

export function Ranking({ data }: { data: GroupData }) {
  const [tab, setTab] = useState<Tab>('places');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  if (!data.visits.length) return <Empty title="Todavía no hay ranking"><p>Aparecerá con el primer restaurante puntuado.</p></Empty>;
  const href = (v: Visit) => `/visita/${data.group.id}/${v.id}`;
  const all = places(data.visits);
  const placeRows = (ps: typeof all): Entry[] => [...ps].sort(byScore).map((p) => ({ key: p.key, title: p.latest.restaurant, sub: `${p.latest.category} · ${p.latest.city}`, score: p.score, zone: zoneOf(p.latest.country, p.latest.city), href: href(p.latest) }));

  let items: Entry[];
  let up: (() => void) | null = null;
  if (tab === 'places') items = placeRows(all);
  else if (tab === 'areas') {
    const countries = groupBy(all, (p) => p.latest.country);
    const area = (gs: typeof countries, open: (l: string) => void, zone: (l: string) => Zone) => gs.map((g): Entry => ({
      key: g.label, title: g.label, sub: `${plural(g.items.length, 'restaurante')} · mejor: ${[...g.items].sort(byScore)[0]!.latest.restaurant}`, score: mean(g.items.map((p) => p.score).filter((s) => s !== null)), zone: zone(g.label), open: () => open(g.label) })).sort(byScore);
    const cities = groupBy(countries.find((g) => g.label === country)?.items ?? [], (p) => p.latest.city);
    if (city) { items = placeRows(cities.find((g) => g.label === city)?.items ?? []); up = () => setCity(''); }
    else if (country) { items = area(cities, setCity, (l) => zoneOf(country, l)); up = () => setCountry(''); }
    else items = area(countries, setCountry, (l) => zoneOf(l));
  } else if (tab === 'plates') {
    items = data.visits.flatMap((v) => [...v.starters, ...v.mains, ...v.desserts]
      .filter((p) => p.name && !/^(entrante|principal|postre)( \d+| de .+)?$/i.test(p.name))
      .map((p): Entry => ({ key: `${v.id}/${p.id}`, title: p.name, sub: v.restaurant, score: plateScore(p, v.diners), zone: zoneOf(v.country, v.city), href: href(v) }))).sort(byScore).slice(0, 50);
  } else {
    items = data.people.flatMap((person): Entry[] => {
      const vs = data.visits.filter((v) => v.diners.includes(person.id));
      const given = vs.flatMap((v) => [...v.starters, ...v.mains, ...v.desserts].filter((p) => p.scores[person.id] !== undefined && !p.skipped.includes(person.id)).map((p) => p.scores[person.id]!));
      return given.length ? [{ key: person.id, title: person.name, sub: `${plural(vs.length, 'visita')} · ${plural(given.length, 'plato')}`, score: mean(given) }] : [];
    }).sort(byScore);
  }
  return (
    <>
      <Segmented label="Ver ranking de" value={tab} options={[['places', 'Sitios'], ['areas', 'Zonas'], ['plates', 'Platos'], ['people', 'Personas']]} onChange={(t) => { setTab(t); setCountry(''); setCity(''); }} />
      {up && <button className="crumb" onClick={up}><Icon name="back" />{city ? country : 'Países'}</button>}
      {tab === 'people' && <p className="hint">Nota media que pone cada uno. Abajo, los más duros.</p>}
      {tab === 'plates' && <p className="hint">Los 50 mejores platos entre quienes los probaron.</p>}
      <Board items={items} />
    </>
  );
}
