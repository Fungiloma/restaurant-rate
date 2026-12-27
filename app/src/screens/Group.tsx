import { useState } from 'react';
import type { GroupData, Person } from '../../shared/types.ts';
import { addPerson, api, byName, get, selectGroup, set, shows, syncNow, toast, useAction, writes, wrote } from '../store.ts';
import { Sheet, useShare } from '../ui.tsx';

export function Group({ data }: { data: GroupData }) {
  const { group, people } = data;
  const owner = group.role === 'owner', member = owner || group.role === 'member';
  const base = `/groups/${group.id}`;
  // Repetir tras un fallo de red envía el mismo identificador: no se crea dos veces.
  const [adding, setAdding] = useState({ id: '', name: '' });
  const [share, shareSheet] = useShare('Invitación copiada. Caduca en 14 días.', 'Invitación enviada. Caduca en 14 días.');
  const [editing, setEditing] = useState<{ id: string; name: string; active: boolean } | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<'leave' | 'delete' | null>(null);
  const [expelling, setExpelling] = useState<Person | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [busy, run] = useAction();
  /** Un cambio en la ficha de un comensal que el servidor ya ha aceptado. */
  const changed = (id: string, change: Partial<Person>) => wrote(group.id, ({ people }) => ({ people: byName(people.map((p) => (p.id === id ? { ...p, ...change } : p))) }));
  /** Ya se ve hecho en la lista. */
  const seen = (is: (p: Person) => boolean) => shows(group.id, ({ people }) => people.some(is));
  const invite = (personId?: string) => run(async () => {
    const { url } = await api<{ url: string }>('POST', `${base}/invites`, { personId });
    await share(url, `Únete a ${group.name}`);
  });
  const person = editing && people.find((p) => p.id === editing.id);
  /** Al llegar la respuesta puede haberse abierto ya la ficha de otra persona, o haberse escrito algo más en esta. */
  const done = () => setEditing((now) => (now === editing ? null : now));
  /** Ocultar a alguien o volver a mostrarlo. Se pide lo que decía el botón al abrir la ficha: si se pierde la respuesta, repetirlo no lo deshace aunque ya esté hecho. */
  const show = (p: Person, active: boolean) => run(async () => { await api('PUT', `${base}/people/${p.id}/active`, { active }); changed(p.id, { active }); setEditing((now) => (now === editing && now?.name === p.name ? null : now?.id === p.id ? { ...now, active } : now)); }, seen((x) => x.id === p.id && x.active === active));
  const used = (id: string) => data.visits.some((v) => v.diners.includes(id));
  const exit = () => run(async () => {
    await api(leaving === 'delete' ? 'DELETE' : 'POST', leaving === 'delete' ? base : `${base}/leave`);
    set(({ me }) => ({ me: me && { ...me, groups: me.groups.filter((g) => g.id !== group.id) } }));
    // Con red lenta puede haberse elegido ya otro grupo.
    if (get().gid === group.id) selectGroup('fundadores'); else syncNow();
  }, ({ me }) => !!me && !writes(me.groups.find((g) => g.id === group.id)));

  return (
    <>
      <p className="lede">{group.isPublic ? 'El ranking que manda. Lo ve cualquiera y solo puntúan los fundadores.' : group.role === 'founder' ? 'Lo ves como fundador. Solo sus miembros pueden cambiarlo.' : 'Solo lo ven sus miembros y los fundadores.'}</p>
      {member && !group.isPublic && <button className="btn primary wide" disabled={busy} onClick={() => invite()}>Invitar con un enlace</button>}

      <section className="block"><h2>Comensales</h2>
        {member && <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await addPerson(group.id, adding); setAdding((now) => (now.id === adding.id ? { id: '', name: '' } : now)); }, seen((p) => p.id === adding.id)); }}>
          <label>Añadir a alguien<input value={adding.name} maxLength={60} placeholder="Nombre" onChange={(e) => setAdding({ id: crypto.randomUUID(), name: e.target.value })} /></label><button className="btn" disabled={busy || !adding.name.trim()}>Añadir</button></form>}
        <ul className="plain">{people.filter((p) => p.active || owner).map((p) => (
          <li key={p.id} data-off={!p.active}><span>{p.name}{p.isMe && <span className="tag">Tú</span>}{!p.active && <span className="tag">Oculto</span>}</span>
            {owner ? <button className="text-btn" onClick={() => setEditing({ id: p.id, name: p.name, active: p.active })}>Gestionar<span className="sr"> a {p.name}</span></button> : <small>{p.linked ? 'Con cuenta' : ''}</small>}</li>
        ))}</ul>
      </section>

      {member && (owner || !group.isPublic) && <div className="actions end">
        {owner && <button className="btn" onClick={() => setTitle(group.name)}>Cambiar nombre</button>}
        {owner && <button className="btn" onClick={() => setRevoking(true)}>Anular invitaciones</button>}
        {!group.isPublic && (!owner || group.shared) && <button className="btn danger" onClick={() => setLeaving('leave')}>Salir del grupo</button>}
        {!group.isPublic && owner && <button className="btn danger" onClick={() => setLeaving('delete')}>Borrar grupo</button>}</div>}

      {shareSheet}
      {editing && person && <Sheet title={person.name} onClose={() => setEditing(null)}>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('PATCH', `${base}/people/${editing.id}`, { name: editing.name }); changed(person.id, { name: editing.name.trim() }); done(); }, seen((p) => p.id === editing.id && p.name === editing.name.trim())); }}>
          <label>Nombre<input value={editing.name} maxLength={60} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label><button className="btn" disabled={busy || !editing.name.trim()}>Guardar</button></form>
        <div className="actions">
          {!person.linked && editing.active && <button className="btn primary" disabled={busy} onClick={() => { void invite(person.id); setEditing(null); }}>Invitar a crear su cuenta</button>}
          <button className="btn" disabled={busy} onClick={() => show(person, !editing.active)}>{editing.active ? 'Ocultar al elegir mesa' : 'Volver a mostrar'}</button>
          {person.linked && !person.isMe && <button className="btn danger" onClick={() => { setExpelling(person); setEditing(null); }}>Expulsar del grupo</button>}
          {!person.linked && !used(person.id) && <button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('DELETE', `${base}/people/${person.id}`); wrote(group.id, ({ people }) => ({ people: people.filter((p) => p.id !== person.id) })); done(); }, shows(group.id, ({ people }) => !people.some((p) => p.id === person.id)))}>Eliminar</button>}
        </div><p className="hint">Sus notas se conservan siempre.</p></Sheet>}
      {title !== null && <Sheet title="Nombre del grupo" onClose={() => setTitle(null)}>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('PATCH', base, { name: title }); const name = title.trim(); set(({ me }) => ({ me: me && { ...me, groups: me.groups.map((g) => (g.id === group.id ? { ...g, name } : g)) } })); wrote(group.id, ({ group }) => ({ group: { ...group, name } })); setTitle((now) => (now === title ? null : now)); }, shows(group.id, ({ group }) => group.name === title.trim())); }}>
          <label>Nombre<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label><button className="btn" disabled={busy || !title.trim()}>Guardar</button></form></Sheet>}
      {expelling && <Sheet title={`¿Expulsar a ${expelling.name}?`} onClose={() => setExpelling(null)}><p>Dejará de ser miembro del grupo y no podrá puntuar en él. Sus visitas y notas se conservan. También se anulan las invitaciones que estén sin usar.</p><div className="actions"><button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('POST', `${base}/people/${expelling.id}/expel`); setExpelling((now) => (now === expelling ? null : now)); toast(`${expelling.name} ya no está en el grupo`); changed(expelling.id, { linked: false }); }, seen((p) => p.id === expelling.id && !p.linked))}>Expulsar</button><button className="btn" onClick={() => setExpelling(null)}>Cancelar</button></div></Sheet>}
      {revoking && <Sheet title="¿Anular las invitaciones?" onClose={() => setRevoking(false)}><p>Los enlaces que se hayan enviado y sigan sin usar dejarán de valer. Quien ya está en el grupo no lo nota.</p><div className="actions"><button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('DELETE', `${base}/invites`); setRevoking(false); toast('Invitaciones anuladas'); })}>Anular</button><button className="btn" onClick={() => setRevoking(false)}>Cancelar</button></div></Sheet>}
      {leaving && <Sheet title={leaving === 'delete' ? `¿Borrar ${group.name}?` : `¿Salir de ${group.name}?`} onClose={() => setLeaving(null)}><p>{leaving === 'delete' ? 'Dejará de estar disponible para todos sus miembros.' : 'Tus notas se quedan en el grupo. Para volver necesitarás otra invitación.'}</p><div className="actions"><button className="btn danger" disabled={busy} onClick={exit}>{leaving === 'delete' ? 'Borrar grupo' : 'Salir'}</button><button className="btn" onClick={() => setLeaving(null)}>Cancelar</button></div></Sheet>}
    </>
  );
}
