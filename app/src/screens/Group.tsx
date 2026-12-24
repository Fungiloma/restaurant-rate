import { useState } from 'react';
import type { GroupData, Person } from '../../shared/types.ts';
import { addPerson, api, loadGroup, refreshMe, selectGroup, toast, useAction } from '../store.ts';
import { Sheet, useShare } from '../ui.tsx';

export function Group({ data }: { data: GroupData }) {
  const { group, people } = data;
  const owner = group.role === 'owner', member = owner || group.role === 'member';
  const base = `/groups/${group.id}`;
  // Repetir tras un fallo de red envía el mismo identificador: no se crea dos veces.
  const [adding, setAdding] = useState({ id: '', name: '' });
  const [share, shareSheet] = useShare('Invitación copiada. Caduca en 14 días.', 'Invitación enviada. Caduca en 14 días.');
  const [editing, setEditing] = useState<Person | null>(null);
  const [rename, setRename] = useState('');
  const [title, setTitle] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [expelling, setExpelling] = useState<Person | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [busy, run] = useAction();
  const reload = async () => { await loadGroup(group.id); };
  const invite = (personId?: string) => run(async () => {
    const { url } = await api<{ url: string }>('POST', `${base}/invites`, { personId });
    await share(url, `Únete a ${group.name}`);
  });
  /** Al llegar la respuesta puede haberse abierto ya la ficha de otra persona. */
  const done = () => setEditing((now) => (now === editing ? null : now));
  const used = (id: string) => data.visits.some((v) => v.diners.includes(id));
  const exit = () => run(async () => {
    await api(owner ? 'DELETE' : 'POST', owner ? base : `${base}/leave`);
    await refreshMe();
    selectGroup('fundadores');
  });

  return (
    <>
      <p className="lede">{group.isPublic ? 'El ranking que manda. Lo ve cualquiera y solo puntúan los fundadores.' : group.role === 'founder' ? 'Lo ves como fundador. Solo sus miembros pueden cambiarlo.' : 'Solo lo ven sus miembros y los fundadores.'}</p>
      {member && !group.isPublic && <button className="btn primary wide" disabled={busy} onClick={() => invite()}>Invitar con un enlace</button>}

      <section className="block"><h2>Comensales</h2>
        {member && <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await addPerson(group.id, adding); setAdding((now) => (now.id === adding.id ? { id: '', name: '' } : now)); }); }}>
          <label>Añadir a alguien<input value={adding.name} maxLength={60} placeholder="Nombre" onChange={(e) => setAdding({ id: crypto.randomUUID(), name: e.target.value })} /></label><button className="btn" disabled={busy || !adding.name.trim()}>Añadir</button></form>}
        <ul className="plain">{people.filter((p) => p.active || owner).map((p) => (
          <li key={p.id} data-off={!p.active}><span>{p.name}{p.isMe && <span className="tag">Tú</span>}{!p.active && <span className="tag">Oculto</span>}</span>
            {owner ? <button className="text-btn" onClick={() => { setEditing(p); setRename(p.name); }}>Gestionar<span className="sr"> a {p.name}</span></button> : <small>{p.linked ? 'Con cuenta' : ''}</small>}</li>
        ))}</ul>
      </section>

      {member && (owner || !group.isPublic) && <div className="actions end">
        {owner && <button className="btn" onClick={() => setTitle(group.name)}>Cambiar nombre</button>}
        {owner && <button className="btn" onClick={() => setRevoking(true)}>Anular invitaciones</button>}
        {!group.isPublic && <button className="btn danger" onClick={() => setLeaving(true)}>{owner ? 'Borrar grupo' : 'Salir del grupo'}</button>}</div>}

      {shareSheet}
      {editing && <Sheet title={editing.name} onClose={() => setEditing(null)}>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('PATCH', `${base}/people/${editing.id}`, { name: rename }); await reload(); done(); }); }}>
          <label>Nombre<input value={rename} maxLength={60} onChange={(e) => setRename(e.target.value)} /></label><button className="btn" disabled={busy || !rename.trim()}>Guardar</button></form>
        <div className="actions">
          {!editing.linked && editing.active && <button className="btn primary" disabled={busy} onClick={() => { void invite(editing.id); setEditing(null); }}>Invitar a crear su cuenta</button>}
          <button className="btn" disabled={busy} onClick={() => run(async () => { await api('PUT', `${base}/people/${editing.id}/active`, { active: !editing.active }); await reload(); done(); })}>{editing.active ? 'Ocultar al elegir mesa' : 'Volver a mostrar'}</button>
          {editing.linked && !editing.isMe && <button className="btn danger" onClick={() => { setExpelling(editing); setEditing(null); }}>Expulsar del grupo</button>}
          {!editing.linked && !used(editing.id) && <button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('DELETE', `${base}/people/${editing.id}`); await reload(); done(); })}>Eliminar</button>}
        </div><p className="hint">Sus notas se conservan siempre.</p></Sheet>}
      {title !== null && <Sheet title="Nombre del grupo" onClose={() => setTitle(null)}>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('PATCH', base, { name: title }); await refreshMe(); await reload(); setTitle((now) => (now === title ? null : now)); }); }}>
          <label>Nombre<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label><button className="btn" disabled={busy || !title.trim()}>Guardar</button></form></Sheet>}
      {expelling && <Sheet title={`¿Expulsar a ${expelling.name}?`} onClose={() => setExpelling(null)}><p>Dejará de ser miembro del grupo y no podrá puntuar en él. Sus visitas y notas se conservan. También se anulan las invitaciones que estén sin usar.</p><div className="actions"><button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('POST', `${base}/people/${expelling.id}/expel`); setExpelling((now) => (now === expelling ? null : now)); toast(`${expelling.name} ya no está en el grupo`); await reload(); })}>Expulsar</button><button className="btn" onClick={() => setExpelling(null)}>Cancelar</button></div></Sheet>}
      {revoking && <Sheet title="¿Anular las invitaciones?" onClose={() => setRevoking(false)}><p>Los enlaces que se hayan enviado y sigan sin usar dejarán de valer. Quien ya está en el grupo no lo nota.</p><div className="actions"><button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('DELETE', `${base}/invites`); setRevoking(false); toast('Invitaciones anuladas'); })}>Anular</button><button className="btn" onClick={() => setRevoking(false)}>Cancelar</button></div></Sheet>}
      {leaving && <Sheet title={owner ? `¿Borrar ${group.name}?` : `¿Salir de ${group.name}?`} onClose={() => setLeaving(false)}><p>{owner ? 'Dejará de estar disponible para todos sus miembros.' : 'Tus notas se quedan en el grupo. Para volver necesitarás otra invitación.'}</p><div className="actions"><button className="btn danger" disabled={busy} onClick={exit}>{owner ? 'Borrar grupo' : 'Salir'}</button><button className="btn" onClick={() => setLeaving(false)}>Cancelar</button></div></Sheet>}
    </>
  );
}
