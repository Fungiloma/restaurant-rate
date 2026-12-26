import { useRef } from 'react';
import type { GroupData } from '../../shared/types.ts';
import { dateFormat, groupBy, places, plural } from '../lib.ts';
import { link } from '../router.ts';
import { useStore } from '../store.ts';
import { zoneOf, zoneStyle } from '../zones.ts';
import { Empty, Score } from '../ui.tsx';

const month = dateFormat({ month: 'long', year: 'numeric' });
const day = dateFormat({ weekday: 'short', day: 'numeric' });

/** Diario: del último sitio al primero. Ordenar por nota y filtrar es cosa del ranking. */
export function Places({ data }: { data: GroupData }) {
  const { pending } = useStore();
  /** Dónde ha salido «Sin subir»: al quitarse deja su hueco, porque en una pantalla estrecha ocupa una línea y la lista se movería. */
  const marked = useRef(new Set<string>());
  const mark = (key: string, on: boolean) => { if (on) marked.current.add(key); return marked.current.has(key) && <em className="tag" style={on ? undefined : { visibility: 'hidden' }}>Sin subir</em>; };
  const all = places(data.visits);
  if (!all.length) return <Empty title="Aún no hay restaurantes"><p>{['owner', 'member'].includes(data.group.role) ? 'Pulsa + después de vuestra próxima comida y puntuad plato a plato.' : 'Cuando el grupo puntúe el primero, aparecerá aquí.'}</p></Empty>;
  return <div className="diary"><p className="lede">{plural(all.length, 'restaurante puntuado', 'restaurantes puntuados')}</p>{groupBy(all, (p) => month(p.latest.visitedAt).replace(' de ', ' ')).map((g) => (
    <section key={g.label}>
      <h2 className="month">{g.label}</h2>
      <ul className="rows">{g.items.map(({ key, latest: v, visits, score }) => (
        <li key={key} style={zoneStyle(zoneOf(v.country, v.city))}><a className="row" {...link(`/visita/${data.group.id}/${v.id}`)}>
          <span className="row-main"><strong>{v.restaurant}</strong>
            <small>{v.category} · {v.city}</small>
            <small>{day(v.visitedAt)} · {visits.length > 1 ? `${visits.length} visitas, nota media` : plural(v.diners.length, 'comensal', 'comensales')}{mark(key, pending.some((p) => visits.some((x) => x.id === p.visit.id)))}</small></span>
          <Score value={score} />
        </a></li>
      ))}</ul>
    </section>
  ))}</div>;
}
