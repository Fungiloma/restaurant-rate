import type { GroupData } from '../../shared/types.ts';
import { groupBy, places, plural } from '../lib.ts';
import { link } from '../router.ts';
import { useStore } from '../store.ts';
import { zoneOf, zoneStyle } from '../zones.ts';
import { Empty, Score } from '../ui.tsx';

const month = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
const day = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' });

/** Diario: del último sitio al primero. Ordenar por nota y filtrar es cosa del ranking. */
export function Places({ data }: { data: GroupData }) {
  const { pending } = useStore();
  const all = places(data.visits);
  if (!all.length) return <Empty title="Aún no hay restaurantes"><p>{['owner', 'member'].includes(data.group.role) ? 'Pulsa + después de vuestra próxima comida y puntuad plato a plato.' : 'Cuando el grupo puntúe el primero, aparecerá aquí.'}</p></Empty>;
  return <div className="diary"><p className="lede">{plural(all.length, 'restaurante puntuado', 'restaurantes puntuados')}</p>{groupBy(all, (p) => month.format(p.latest.visitedAt).replace(' de ', ' ')).map((g) => (
    <section key={g.label}>
      <h2 className="month">{g.label}</h2>
      <ul className="rows">{g.items.map(({ key, latest: v, visits, score }) => (
        <li key={key} style={zoneStyle(zoneOf(v.country, v.city))}><a className="row" {...link(`/visita/${data.group.id}/${v.id}`)}>
          <span className="row-main"><strong>{v.restaurant}</strong>
            <small>{v.category} · {v.city}</small>
            <small>{day.format(v.visitedAt)} · {visits.length > 1 ? `${visits.length} visitas, nota media` : plural(v.diners.length, 'comensal', 'comensales')}{pending.some((p) => p.visit.id === v.id) && <em className="tag">Sin subir</em>}</small></span>
          <Score value={score} />
        </a></li>
      ))}</ul>
    </section>
  ))}</div>;
}
