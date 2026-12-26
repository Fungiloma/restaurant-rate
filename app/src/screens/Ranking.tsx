import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { bestByPlace, currentFamily, dishes, familiesIn, searchDishes, warm, type Dish } from '../dishes.ts';
import { countryName } from '../../shared/countries.ts';
import { byScore, fmt, groupBy, land, mean, norm, placeKey, places, plural, spot, type Place } from '../lib.ts';
import { focusOn, link, useBack } from '../router.ts';
import { Empty, Icon, Score, Segmented } from '../ui.tsx';
import { zoneOf, zoneStyle, type Zone } from '../zones.ts';

type Tab = 'places' | 'dishes' | 'areas';
/** Sin buscar nada, la lista de platos empieza por los mejores. */
const SHORT = 30;
interface Entry { key: string; title: string; sub: ReactNode; score: number | null; zone: Zone; href?: string; open?: () => void }

/** El color del número 1 y las medallas dependen solo de la posición: si cambia el orden, cambian con él. Lo que no tiene nota va al final y sin puesto. */
const Board = ({ items, plain }: { items: Entry[]; plain?: boolean }) => (
  <ol className="rows board">
    {items.map((it, i) => {
      const inner = <>{!plain && it.score !== null && <span className="pos">{i + 1}</span>}<span className="row-main"><strong>{it.title}</strong><small>{it.sub}</small></span><Score value={it.score} /></>;
      return <li key={it.key} className={i === 0 && !plain && it.score !== null ? 'first' : undefined} style={zoneStyle(it.zone)}>{it.href ? <a className="row" {...link(it.href)}>{inner}</a> : <button className="row" onClick={it.open}>{inner}</button>}</li>;
    })}
  </ol>
);
/** Si no cabe, se corta la ciudad; de cuántas visitas es la media pasa, si hace falta, a otra línea, sin el punto delante. */
const About = ({ what, city, visits }: { what: string; city: string; visits: number }) => <span className="about"><span>{what}</span><span><i> · </i>{city}</span>{visits > 1 && <span><i> · </i>media de {visits} visitas</span>}</span>;
const nameOf = (v: Visit) => countryName(v.country);
const NONE = { zone: '', city: '', category: '' };

export function Ranking({ data }: { data: GroupData }) {
  // Lo elegido se guarda en esta entrada del historial: se recupera al volver de una ficha y no al entrar desde el menú.
  const [saved] = useState(() => (history.state?.ranking?.gid === data.group.id ? history.state.ranking : {}));
  const [tab, setTab] = useState<Tab>(saved.tab ?? 'places');
  const [country, setCountry] = useState<string>(saved.country ?? '');
  const [q, setQ] = useState<string>(saved.q ?? '');
  const [f, setF] = useState<typeof NONE>(saved.f ?? NONE);
  const [family, setFamily] = useState<string>(currentFamily(saved.family ?? ''));
  const [all, setAll] = useState<boolean>(saved.all ?? false);
  const [open, setOpen] = useState<boolean>(saved.open ?? false);
  useEffect(() => history.replaceState({ ...history.state, ranking: { gid: data.group.id, tab, country, q, f, open, family, all } }, ''), [tab, country, q, f, open, family, all]);
  const menu = useMemo(() => (tab === 'dishes' ? dishes(data) : []), [data, tab]);
  useEffect(() => warm(menu), [menu]);
  // Todo va por restaurante, con la media de sus visitas, y en este orden: países, ciudades, «Mejor» y lista cuadran entre sí.
  const board = useMemo(() => places(data.visits).sort(byScore), [data]);
  // Al volver de una ficha, la familia elegida puede quedar fuera de su fila.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (chip) row.current!.scrollLeft += chip.getBoundingClientRect().left - row.current!.getBoundingClientRect().left - (row.current!.clientWidth - chip.offsetWidth) / 2;
  }, [tab]);
  // De las ciudades se sale a los países y, de los sitios de una ciudad, a sus ciudades: lo mismo con el botón de arriba que con el «atrás» del móvil.
  const up = () => { if (tab === 'areas') { setCountry(''); focusOn('.board .row'); } else { setTab('areas'); setF(NONE); focusOn('.crumb'); } };
  useBack(country ? up : undefined);
  if (!data.visits.length) return <Empty title="Todavía no hay ranking"><p>Aparecerá con el primer restaurante puntuado.</p></Empty>;

  // Si es un país del grupo, manda su nombre.
  const nation = data.visits.some((v) => land(v.country) === land(f.zone));
  const inZone = (v: Visit) => !f.zone || (nation ? land(v.country) === land(f.zone) : zoneOf(v.country, v.city).name === f.zone);
  const labels = (vs: Visit[], by: (v: Visit) => string) => groupBy(vs, by).map((g) => g.label).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const zones = labels(data.visits, nameOf).flatMap((c) => [c, ...labels(data.visits.filter((v) => land(v.country) === land(c)), (v) => zoneOf(v.country, v.city).name).filter((z) => spot(z) !== spot(c)).map((z) => `\u2003${z}`)]);
  const select = (key: keyof typeof NONE, label: string, all: string[]) => {
    // Lo elegido se enseña siempre, aunque ya no quede ninguna visita así o ahora se escriba de otra forma.
    const like = key === 'zone' ? land : spot, same = all.find((o) => like(o) === like(f[key])), options = f[key] && !same ? [...all, f[key]] : all;
    return <select value={same?.trim() ?? f[key]} aria-label={label} data-on={!!f[key]} onChange={(e) => { setF({ ...f, [key]: e.target.value, ...(key === 'zone' && { city: '' }) }); if (key !== 'category') setCountry(''); }}>
      <option value="">{label}</option>{options.map((o) => <option key={o} value={o.trim()}>{o}</option>)}
    </select>;
  };
  const show = (t: Tab) => { setTab(t); setCountry(''); setF(NONE); setQ(''); setFamily(''); setAll(false); scrollTo(0, 0); };
  const chosen = Object.values(f).filter(Boolean).length, active = chosen + (tab === 'places' && q.trim() ? 1 : 0);
  const top = (
    <div className="rank-top">
      <Segmented label="Ver el ranking por" value={tab} options={[['places', 'Restaurantes'], ['dishes', 'Platos'], ['areas', 'GeoRanking']]} onChange={show} />
      {tab !== 'areas' && (tab === 'places' || menu.length > 0) && <button className="filter-btn" aria-expanded={open} aria-controls="filtros" onClick={() => setOpen(!open)}><Icon name="filter" /><span className="sr">Filtrar</span>{active > 0 && <b><span className="sr">, activos: </span>{active}</b>}</button>}
    </div>
  );

  // Se filtran sitios enteros: su nota no cambia aunque solo una de sus visitas sea de esa cocina.
  const fits = (v: Visit) => inZone(v) && (!f.city || spot(v.city) === spot(f.city)) && (!f.category || spot(v.category) === spot(f.category));
  const shown = board.filter((p) => p.visits.some(fits));
  const selects = (
    <div className="filter-row">
      {select('zone', 'Zona', zones)}
      {select('city', 'Ciudad', labels(data.visits.filter((v) => inZone(v)), (v) => v.city))}
      {select('category', 'Cocina', labels(data.visits, (v) => v.category))}
    </div>
  );
  /** El botón pulsado desaparece: el foco pasa al de filtrar en vez de perderse. */
  const reset = () => { setF(NONE); setQ(''); focusOn('.filter-btn'); };
  const search = (what: string) => <label className="search"><Icon name="search" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={what} aria-label={what} /></label>;

  if (tab === 'dishes') {
    if (!menu.length) return <>{top}<Empty title="Aún no hay platos con nombre"><p>Al puntuar, cambia «Entrante 1» o «Principal de…» por el nombre del plato y aparecerá aquí.</p></Empty></>;
    const here = new Set(shown.map((p) => p.key)), list = chosen ? menu.filter((d) => here.has(placeKey(d.visit))) : menu;
    const asked = q.trim() ? searchDishes(list, q) : null, hits = asked ? asked.hits : family ? list.filter((d) => d.families.includes(family)) : null;
    const entry = (d: Dish, others: Dish[] = []): Entry => ({
      key: d.key, title: d.name, score: d.score, zone: zoneOf(d.visit.country, d.visit.city), href: `/visita/${data.group.id}/${d.visit.id}`,
      sub: <><About what={d.visit.restaurant} city={d.visit.city} visits={d.visits} />{others.length > 0 && <span className="also">También: {others.slice(0, 3).map((o) => `${o.name} (${fmt(o.score)})`).join(', ')}{others.length > 3 && ` y ${others.length - 3} más`}</span>}</>,
    });
    const items = hits ? bestByPlace(hits).map(({ best, others }) => entry(best, others)) : list.slice(0, all ? undefined : SHORT).map((d) => entry(d));
    return (
      <>
        {top}
        <div className="filters" id="filtros">{search('Buscar un plato')}{open && selects}</div>
        <div className="families" ref={row} role="group" aria-label="Tipos de plato">{familiesIn(menu).map((l) => <button key={l} className="chip" aria-pressed={!q.trim() && family === l} onClick={() => { setQ(''); setFamily(family === l && !q.trim() ? '' : l); }}>{l}</button>)}</div>
        <p className="count" aria-live="polite"><span>{asked?.as && `Resultados de "${asked.as}". `}{hits ? (!items.length && asked?.also.length ? 'Ninguno para el ranking' : `${plural(items.length, 'restaurante')}, por su mejor plato`) : `Los mejores platos, de ${list.length}`}</span>
          {(chosen > 0 || hits) && <button className="text-btn" onClick={() => { reset(); setFamily(''); }}>Quitar filtros</button>}</p>
        {items.length ? <Board items={items} /> : !asked?.also.length && <Empty title="Ningún plato así"><p>Prueba con otro nombre o quita los filtros.</p></Empty>}
        {!!asked?.also.length && <><h2 className="also-title">{items.length ? 'También lo llevan en el nombre' : 'Lo llevan en el nombre'}</h2><Board plain items={asked.also.map((d) => entry(d))} /></>}
        {!hits && list.length > items.length && <button className="btn wide" onClick={() => { setAll(true); focusOn(`.board li:nth-child(${SHORT + 1}) .row`); }}>Ver los {list.length}</button>}
      </>
    );
  }

  if (tab === 'areas') {
    const area = (ps: Place[], by: (v: Visit) => string, what: (vs: Visit[]) => string, zone: (l: string) => Zone, open: (l: string) => void) => groupBy(ps, (p) => by(p.latest), (p) => p.visits.map(by)).map((g): Entry => ({
      key: g.label, title: g.label, zone: zone(g.label), open: () => { open(g.label); scrollTo(0, 0); focusOn('.crumb'); }, score: mean(g.items.map((p) => p.score).filter((s) => s !== null)),
      sub: <><span className="line">{plural(g.items.length, 'restaurante')} · {what(g.items.flatMap((p) => p.visits))}</span><span className="line">Mejor: {g.items[0]!.latest.restaurant}</span></>,
    })).sort(byScore);
    const inside = board.filter((p) => land(p.latest.country) === land(country));
    return (
      <>
        {top}
        {country && <button className="crumb" onClick={up}><Icon name="back" />Países</button>}
        <p className="count">{country ? `Ciudades de ${country}, por nota media` : 'Países, por nota media'}</p>
        <Board items={country
          ? area(inside, (v) => v.city, (vs) => plural(labels(vs, (v) => v.category).length, 'cocina'), (l) => zoneOf(country, l), (city) => { setTab('places'); setF({ zone: country, city, category: '' }); })
          : area(board, nameOf, (vs) => plural(labels(vs, (v) => v.city).length, 'ciudad', 'ciudades'), (l) => zoneOf(l), setCountry)} />
      </>
    );
  }

  const found = (v: Visit) => norm(q).split(/\s+/).every((w) => norm(`${v.restaurant} ${v.category} ${v.city} ${nameOf(v)}`).includes(w));
  const items = shown.filter((p) => p.visits.some(found))
    .map(({ key, latest: v, visits, score }): Entry => ({ key, title: v.restaurant, sub: <About what={f.category || v.category} city={v.city} visits={visits.length} />, score, zone: zoneOf(v.country, v.city), href: `/visita/${data.group.id}/${v.id}` }));
  const avg = mean(items.map((i) => i.score).filter((s) => s !== null));
  return (
    <>
      {top}
      {country && <button className="crumb" onClick={up}><Icon name="back" />{country}</button>}
      {open && <div className="filters" id="filtros">
        {search('Buscar')}
        {selects}
      </div>}
      <p className="count" aria-live="polite"><span>{plural(items.length, 'restaurante')}{avg !== null && `, media ${fmt(avg)}`}</span>
        {active > 0 && <button className="text-btn" onClick={() => { reset(); setCountry(''); }}>Quitar filtros</button>}</p>
      {items.length ? <Board items={items} /> : <Empty title="Nada con esos filtros"><p>Prueba con otra zona o cocina.</p></Empty>}
    </>
  );
}
