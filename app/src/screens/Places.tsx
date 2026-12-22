import { useState } from 'react';
import type { GroupData } from '../../shared/types.ts';
import { byScore, fmtDate, groupBy, norm, places, plural } from '../lib.ts';
import { link } from '../router.ts';
import { useStore } from '../store.ts';
import { zoneOf, zoneStyle } from '../zones.ts';
import { Empty, Icon, Score, Segmented } from '../ui.tsx';

export function Places({ data }: { data: GroupData }) {
  const { pending } = useStore();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'date' | 'score'>('date');
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('');
  const all = places(data.visits);
  const shown = all.filter(({ latest: v }) =>
    (!category || v.category === category) && (!city || norm(v.city) === norm(city)) && norm(q).split(/\s+/).every((w) => norm(`${v.restaurant} ${v.category} ${v.city} ${v.country}`).includes(w)));
  if (sort === 'score') shown.sort(byScore);
  const options = (f: (p: (typeof all)[number]) => string) => groupBy(all, f).map((g) => g.label).sort((a, b) => a.localeCompare(b, 'es'));

  if (!all.length) return <Empty title="Aún no hay restaurantes"><p>{['owner', 'member'].includes(data.group.role) ? 'Pulsa + después de vuestra próxima comida y puntuad plato a plato.' : 'Cuando el grupo puntúe el primero, aparecerá aquí.'}</p></Empty>;
  return (
    <>
      <div className="filters">
        <label className="search"><Icon name="search" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar restaurante, ciudad…" aria-label="Buscar" /></label>
        <div className="filter-row">
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Cocina" data-on={!!category}><option value="">Cocina</option>{options((p) => p.latest.category).map((o) => <option key={o}>{o}</option>)}</select>
          <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="Ciudad" data-on={!!city}><option value="">Ciudad</option>{options((p) => p.latest.city).map((o) => <option key={o}>{o}</option>)}</select>
          <Segmented label="Ordenar" value={sort} options={[['date', 'Recientes'], ['score', 'Mejor nota']]} onChange={setSort} />
        </div>
      </div>
      <p className="count" aria-live="polite">{plural(shown.length, 'restaurante')}</p>
      {!shown.length && <Empty title="Nada con esos filtros"><button className="btn" onClick={() => { setQ(''); setCategory(''); setCity(''); }}>Quitar filtros</button></Empty>}
      <ul className="rows places">
        {shown.map(({ key, latest: v, visits, score }, i) => {
          const zone = zoneOf(v.country, v.city);
          return <li key={key} className={i === 0 ? `first ${zone.pattern}` : ''} style={zoneStyle(zone)}><a className="row" {...link(`/visita/${data.group.id}/${v.id}`)}>
            <span className="row-main"><strong>{v.restaurant}</strong><small>{v.category} · {v.city}</small>
              <small>{fmtDate(v.visitedAt)}{visits.length > 1 && ` · ${visits.length} visitas`}{pending.some((p) => p.visit.id === v.id) && <em className="tag">Sin subir</em>}</small></span>
            <Score value={score} />
          </a></li>;
        })}
      </ul>
    </>
  );
}
