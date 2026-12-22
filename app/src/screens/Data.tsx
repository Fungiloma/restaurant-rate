import { useState } from 'react';
import type { GroupData, Visit } from '../../shared/types.ts';
import { fmtDate, plural } from '../lib.ts';
import { api, attempt, loadGroup, sync, toast } from '../store.ts';
import { Score, Sheet } from '../ui.tsx';

/** Copias y papelera del grupo que se está viendo. */
export function Data({ data }: { data: GroupData }) {
  const { group } = data;
  const member = group.role === 'owner' || group.role === 'member';
  const base = `/groups/${group.id}`;
  const [trash, setTrash] = useState<Visit[] | null>(null);
  const reload = () => loadGroup(group.id);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `${group.name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const upload = (file?: File) => file && attempt(async () => {
    let copy: { people?: unknown; visits?: unknown };
    try { copy = JSON.parse(await file.text()); } catch { throw new Error('El archivo no es una copia válida'); }
    const r = await api<{ visits: number; people: number }>('POST', `${base}/import`, { people: copy.people, visits: copy.visits });
    await reload();
    toast(r.visits || r.people ? `Añadido: ${plural(r.visits, 'visita')} y ${plural(r.people, 'comensal', 'comensales')}` : 'Ya lo tenías todo');
  });
  return (
    <section className="block"><h2>Datos de {group.name}</h2><div className="actions">
      <button className="btn" onClick={() => sync().then(() => toast('Actualizado'))}>Actualizar</button>
      <button className="btn" onClick={download}>Descargar copia</button>
      {member && <label className="btn file">Importar copia<input type="file" accept=".json,application/json" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>}
      {member && <button className="btn" onClick={() => attempt(async () => setTrash(await api('GET', `${base}/trash`)))}>Papelera</button>}
    </div>
      {trash && <Sheet title="Papelera" onClose={() => setTrash(null)}>{trash.length ? <ul className="plain">{trash.map((v) => <li key={v.id}><span>{v.restaurant}<small>{fmtDate(v.visitedAt)}</small></span><Score value={v.score} size="s" /><button className="text-btn" onClick={() => attempt(async () => { await api('POST', `${base}/visits/${v.id}/restore`); setTrash(trash.filter((x) => x.id !== v.id)); await reload(); toast('Visita restaurada'); })}>Restaurar</button></li>)}</ul> : <p>No hay nada que puedas restaurar.</p>}</Sheet>}
    </section>
  );
}
