import { useState } from 'react';
import type { GroupData, Person, Visit } from '../../shared/types.ts';
import { fmtDate, plural } from '../lib.ts';
import { api, attempt, loadGroup, refreshMe, selectGroup, sync, toast } from '../store.ts';
import { Score, Sheet, shareLink } from '../ui.tsx';

export function Group({ data }: { data: GroupData }) {
  const { group, people } = data;
  const owner = group.role === 'owner', member = owner || group.role === 'member';
  const base = `/groups/${group.id}`;
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Person | null>(null);
  const [rename, setRename] = useState('');
  const [trash, setTrash] = useState<Visit[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  const reload = async () => { await loadGroup(group.id); };
  const invite = (personId?: string) => attempt(async () => {
    const { url } = await api<{ url: string }>('POST', `${base}/invites`, { personId });
    const r = await shareLink(url, `Únete a ${group.name}`);
    if (r !== 'cancelled') toast(r === 'copied' ? 'Invitación copiada. Caduca en 14 días.' : 'Invitación enviada. Caduca en 14 días.');
  });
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
  const used = (id: string) => data.visits.some((v) => v.diners.includes(id));
  const exit = () => attempt(async () => {
    await api(owner ? 'DELETE' : 'POST', owner ? base : `${base}/leave`);
    await refreshMe();
    selectGroup('fundadores');
  });

  return (
    <>
      <p className="lede">{group.isPublic ? 'El ranking que manda. Lo ve cualquiera y solo puntúan los fundadores.' : group.role === 'founder' ? 'Lo ves como fundador. Solo sus miembros pueden cambiarlo.' : 'Solo lo ven sus miembros y los fundadores.'}</p>
      {member && !group.isPublic && <button className="btn primary wide" onClick={() => invite()}>Invitar con un enlace</button>}

      <section className="block"><h2>Comensales</h2>
        <ul className="plain">{people.filter((p) => p.active || owner).map((p) => (
          <li key={p.id} data-off={!p.active}><span>{p.name}{p.isMe && <span className="tag">Tú</span>}{!p.active && <span className="tag">Oculto</span>}</span>
            {owner ? <button className="text-btn" onClick={() => { setEditing(p); setRename(p.name); }}>Gestionar<span className="sr"> a {p.name}</span></button> : <small>{p.linked ? 'Con cuenta' : ''}</small>}</li>
        ))}</ul>
        {member && <form className="inline" onSubmit={(e) => { e.preventDefault(); void attempt(async () => { await api('POST', `${base}/people`, { id: crypto.randomUUID(), name }); setName(''); await reload(); }); }}>
          <label>Añadir a alguien<input value={name} maxLength={60} placeholder="Nombre" onChange={(e) => setName(e.target.value)} /></label><button className="btn" disabled={!name.trim()}>Añadir</button></form>}
      </section>

      <section className="block"><h2>Datos</h2><div className="actions">
        <button className="btn" onClick={() => sync().then(() => toast('Actualizado'))}>Actualizar</button>
        <button className="btn" onClick={download}>Descargar copia</button>
        {member && <label className="btn file">Importar copia<input type="file" accept=".json,application/json" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>}
        {member && <button className="btn" onClick={() => attempt(async () => setTrash(await api('GET', `${base}/trash`)))}>Papelera</button>}
        {member && !group.isPublic && <button className="btn danger" onClick={() => setLeaving(true)}>{owner ? 'Borrar grupo' : 'Salir del grupo'}</button>}
      </div></section>

      {editing && <Sheet title={editing.name} onClose={() => setEditing(null)}>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void attempt(async () => { await api('PATCH', `${base}/people/${editing.id}`, { name: rename }); await reload(); setEditing(null); }); }}>
          <label>Nombre<input value={rename} maxLength={60} onChange={(e) => setRename(e.target.value)} /></label><button className="btn">Guardar</button></form>
        <div className="actions">
          {!editing.linked && editing.active && <button className="btn primary" onClick={() => { void invite(editing.id); setEditing(null); }}>Invitar a crear su cuenta</button>}
          <button className="btn" onClick={() => attempt(async () => { await api('PUT', `${base}/people/${editing.id}/active`, { active: !editing.active }); await reload(); setEditing(null); })}>{editing.active ? 'Ocultar al elegir mesa' : 'Volver a mostrar'}</button>
          {!editing.linked && !used(editing.id) && <button className="btn danger" onClick={() => attempt(async () => { await api('DELETE', `${base}/people/${editing.id}`); await reload(); setEditing(null); })}>Eliminar</button>}
        </div><p className="hint">Sus notas se conservan siempre.</p></Sheet>}
      {trash && <Sheet title="Papelera" onClose={() => setTrash(null)}>{trash.length ? <ul className="plain">{trash.map((v) => <li key={v.id}><span>{v.restaurant}<small>{fmtDate(v.visitedAt)}</small></span><Score value={v.score} size="s" /><button className="text-btn" onClick={() => attempt(async () => { await api('POST', `${base}/visits/${v.id}/restore`); setTrash(trash.filter((x) => x.id !== v.id)); await reload(); toast('Visita restaurada'); })}>Restaurar</button></li>)}</ul> : <p>No hay nada que puedas restaurar.</p>}</Sheet>}
      {leaving && <Sheet title={owner ? `¿Borrar ${group.name}?` : `¿Salir de ${group.name}?`} onClose={() => setLeaving(false)}><p>{owner ? 'Dejará de estar disponible para todos sus miembros.' : 'Tus notas se quedan en el grupo. Para volver necesitarás otra invitación.'}</p><div className="actions"><button className="btn danger" onClick={exit}>{owner ? 'Borrar grupo' : 'Salir'}</button><button className="btn" onClick={() => setLeaving(false)}>Cancelar</button></div></Sheet>}
    </>
  );
}
