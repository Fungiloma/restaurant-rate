import { useState } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { fmtDate, plural } from '../lib.ts';
import { api, OFFLINE, set, sync, syncNow, toast, useAction, wrote } from '../store.ts';
import { download, Score, Sheet } from '../ui.tsx';

/** Visitas por petición al importar: cada una puede gastar 10 ms de CPU y validar 100 los agota. */
const PART = 25;

/** Copias y papelera del grupo que se está viendo. */
export function Data({ data }: { data: GroupData }) {
  const { group } = data;
  const member = group.role === 'owner' || group.role === 'member';
  const base = `/groups/${group.id}`;
  const [trash, setTrash] = useState<Visit[] | null>(null);
  const [busy, run] = useAction();
  const upload = (file?: File) => file && run(async () => {
    let copy: { people?: unknown; visits?: unknown } | null = null;
    try { copy = JSON.parse(await file.text()); } catch { /* No es un JSON. */ }
    if (!Array.isArray(copy?.people) || !Array.isArray(copy.visits)) throw new Error('El archivo no es una copia válida');
    // Una copia grande no cabe en una petición del plan gratuito: va por partes. Antes de guardar la primera se comprueban todas.
    const { people, visits } = copy, parts = visits.length > PART ? Array.from({ length: Math.ceil(visits.length / PART) }, (_, i) => visits.slice(i * PART, (i + 1) * PART)) : [visits];
    const send = (visits: unknown, check?: boolean) => api<{ visits: number; people: number; trashed?: string[] }>('POST', `${base}/import`, { people, visits, check });
    const r = { visits: 0, people: 0 }, trashed = new Set<string>();
    set({ working: 'Importando. No cierres la app.' });
    try {
      if (parts.length > 1) for (const p of parts) await send(p, true);
      for (const [i, p] of parts.entries()) {
        const done = await send(p).catch((e: Error) => { if (!i) throw e; syncNow(); throw new Error(`Solo ha entrado una parte: ${plural(r.visits, 'visita')}. Importa otra vez la misma copia y seguirá donde estaba.`); });
        r.visits += done.visits; r.people += done.people; done.trashed?.forEach((id) => trashed.add(id));
      }
    } finally { set({ working: null }); }
    syncNow();
    const bin = trashed.size ? `${plural(trashed.size, 'visita')} de la copia ${trashed.size === 1 ? 'está' : 'están'} en la papelera` : '';
    toast(r.visits || r.people ? `Añadido: ${plural(r.visits, 'visita')} y ${plural(r.people, 'comensal', 'comensales')}${bin && `. ${bin}`}` : bin ? `No hay nada nuevo. ${bin}` : 'Ya lo tenías todo');
  });
  return (
    <section className="block"><h2>Datos de {group.name}</h2><div className="actions">
      <button className="btn" disabled={busy} onClick={() => run(async () => toast(await sync() ? 'Actualizado' : OFFLINE))}>Actualizar</button>
      <button className="btn" onClick={() => download(data, group.name)}>Descargar copia</button>
      {member && <label className="btn file">Importar copia<input type="file" disabled={busy} accept=".json,application/json" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>}
      {member && <button className="btn" disabled={busy} onClick={() => run(async () => setTrash(await api('GET', `${base}/trash`)))}>Papelera</button>}
    </div>
      {trash && <Sheet title="Papelera" onClose={() => setTrash(null)}>{trash.length ? <ul className="plain">{trash.map((v) => <li key={v.id}><span>{v.restaurant}<small>{fmtDate(v.visitedAt)}</small></span><Score value={v.score} size="s" /><button className="text-btn" disabled={busy} onClick={() => run(async () => { await api('POST', `${base}/visits/${v.id}/restore`); setTrash((now) => now && now.filter((x) => x.id !== v.id)); wrote(group.id, ({ visits }) => ({ visits: [...visits.filter((x) => x.id !== v.id), v] })); toast('Visita restaurada'); })}>Restaurar</button></li>)}</ul> : <p>No hay nada que puedas restaurar.</p>}</Sheet>}
    </section>
  );
}
