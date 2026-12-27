import { useState } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { TRASH_PAGE } from '../../shared/visit.ts';
import { fmtDate, plural } from '../lib.ts';
import { api, differs, get, set, shows, sync, syncNow, toast, trouble, useAction, withVisit, wrote } from '../store.ts';
import { download, Score, Sheet } from '../ui.tsx';

/** Visitas por petición al importar: cada una puede gastar 10 ms de CPU y validar 100 los agota. */
const PART = 25;

/** Copias y papelera del grupo que se está viendo. */
export function Data({ data }: { data: GroupData }) {
  const { group } = data;
  const member = group.role === 'owner' || group.role === 'member';
  const base = `/groups/${group.id}`;
  const [trash, setTrash] = useState<Visit[] | null>(null), [older, setOlder] = useState(false);
  const [busy, run] = useAction();
  const openTrash = (seen: Visit[] = []) => run(async () => {
    const page = await api<Visit[]>('GET', `${base}/trash?from=${seen.length}`);
    // Con red lenta puede haberse cerrado la papelera mientras tanto.
    setTrash((now) => (seen.length ? now && [...now, ...page.filter((v) => !now.some((x) => x.id === v.id))] : page));
    setOlder(page.length === TRASH_PAGE);
  });
  const upload = (file?: File) => file && run(async () => {
    let copy: { people?: unknown; visits?: unknown } | null = null;
    try { copy = JSON.parse(await file.text()); } catch { /* No es un JSON. */ }
    if (!Array.isArray(copy?.people) || !Array.isArray(copy.visits)) throw new Error('El archivo no es una copia válida');
    // Una copia grande no cabe en una petición del plan gratuito: va por partes. Antes de guardar la primera se comprueban todas.
    const { people, visits } = copy, parts = visits.length > PART ? Array.from({ length: Math.ceil(visits.length / PART) }, (_, i) => visits.slice(i * PART, (i + 1) * PART)) : [visits];
    let erased: string[] = [];
    const send = (visits: unknown, check?: boolean) => api<{ visits: number; people: number; trashed?: string[]; deleted?: string[] }>('POST', `${base}/import`, { people, visits, check, erased });
    const r = { visits: 0, people: 0 }, trashed = new Set<string>(), deleted = new Set<string>();
    set({ working: 'Importando. No cierres la app.' });
    try {
      if (parts.length > 1) {
        const gone = new Set<string>(), seats = (of: boolean) => (visits as Visit[]).filter((v) => gone.has(v?.id) === of).flatMap((v) => (Array.isArray(v?.diners) ? v.diners.map(String) : []));
        for (const p of parts) (await send(p, true)).deleted?.forEach((id) => gone.add(id));
        // Quien solo sale en visitas que no vuelven, y puede ir en otra parte, tampoco vuelve.
        const alive = new Set(seats(false)); erased = [...new Set(seats(true))].filter((id) => !alive.has(id));
      }
      for (const [i, p] of parts.entries()) {
        const done = await send(p).catch((e: Error) => { if (!i) throw e; syncNow(); throw new Error(`Solo ha entrado una parte: al menos ${plural(r.visits, 'visita')}. Importa otra vez la misma copia y seguirá donde estaba.`); });
        r.visits += done.visits; r.people += done.people; done.trashed?.forEach((id) => trashed.add(id)); done.deleted?.forEach((id) => deleted.add(id));
      }
    } finally { set({ working: null }); }
    syncNow();
    // De una copia de la v3 no se sabe aquí: sus visitas tienen otra forma.
    const changed = new Set((visits as Visit[]).filter((v) => { const now = data.visits.find((x) => x.id === v?.id); return now && !('restaurantName' in v) && differs(v, now, data.people); }).map((v) => v.id)).size;
    const notes = [trashed.size && `${plural(trashed.size, 'visita')} de la copia ${trashed.size === 1 ? 'está' : 'están'} en la papelera`, deleted.size && `${plural(deleted.size, 'visita')} de la copia se ${deleted.size === 1 ? 'borró' : 'borraron'} en la app anterior y no ${deleted.size === 1 ? 'vuelve' : 'vuelven'}`, changed && `${plural(changed, 'visita')} de la copia ${changed === 1 ? 'es distinta y no se ha' : 'son distintas y no se han'} cambiado`].filter(Boolean);
    const news = r.visits || r.people ? `Añadido: ${plural(r.visits, 'visita')} y ${plural(r.people, 'comensal', 'comensales')}` : notes.length ? 'No hay nada nuevo' : 'Ya lo tenías todo';
    toast([news, ...notes].join('. '));
  });
  return (
    <section className="block"><h2>Datos de {group.name}</h2><div className="actions">
      <button className="btn" disabled={busy} onClick={() => run(async () => { if (await sync()) toast('Actualizado'); else toast(trouble(), get().online ? undefined : (s) => s.online); })}>Actualizar</button>
      <button className="btn" onClick={() => download(data, group.name)}>Descargar copia</button>
      {member && <label className="btn file">Importar copia<input type="file" disabled={busy} accept=".json,application/json" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>}
      {member && <button className="btn" disabled={busy} onClick={() => openTrash()}>Papelera</button>}
    </div>
      {trash && <Sheet title="Papelera" onClose={() => setTrash(null)}>{trash.length ? <ul className="plain">{trash.map((v) => <li key={v.id}><span>{v.restaurant}<small>{fmtDate(v.visitedAt)}</small></span><Score value={v.score} size="s" /><button className="text-btn" disabled={busy} onClick={() => run(async () => { await api('POST', `${base}/visits/${v.id}/restore`); setTrash((now) => now && now.filter((x) => x.id !== v.id)); wrote(group.id, withVisit(v)); toast('Visita restaurada'); }, shows(group.id, ({ visits }) => visits.some((x) => x.id === v.id)))}>Restaurar</button></li>)}</ul> : <p>No hay nada {older ? 'más a la vista' : 'que puedas restaurar'}.</p>}
        {older && <button className="btn wide" disabled={busy} onClick={() => openTrash(trash)}>Ver más antiguas</button>}</Sheet>}
    </section>
  );
}
