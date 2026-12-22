import { useEffect, useState } from 'react';
import type { GroupData, InviteInfo } from '../../shared/types.ts';
import { plural } from '../lib.ts';
import { go } from '../router.ts';
import { api, clearLocal, openDraft, refreshMe, selectGroup, sync, toast, useAction, useStore } from '../store.ts';
import { Empty, Sheet } from '../ui.tsx';
import { Data } from './Data.tsx';

export function SignIn({ to = location.pathname }: { to?: string }) {
  const { me } = useStore();
  const q = `return=${encodeURIComponent(to)}`;
  return (
    <div className="signin">
      <a className="btn primary wide" href={`/auth/google?${q}`}>Continuar con Google</a>
      <p className="hint">Solo guardamos tu nombre y tu correo. <a href="/privacidad"><u>Privacidad</u></a></p>
      {me?.devLogin && <form action="/auth/dev" className="inline"><input type="hidden" name="return" value={to} /><label>Acceso de desarrollo<input name="name" defaultValue="Prueba" /></label><button className="btn">Entrar</button></form>}
    </div>
  );
}

const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const Install = () => (installed ? null : <p className="hint">Para instalarla, ábrela en Chrome (Android) o Safari (iPhone) y elige «Añadir a pantalla de inicio».</p>);

export function Account({ data }: { data: GroupData | null }) {
  const s = useStore();
  const { me, pending } = s, draft = openDraft(s);
  const [busy, run] = useAction();
  const [name, setName] = useState(me?.user?.name ?? '');
  const [ask, setAsk] = useState<'out' | 'delete' | null>(null);
  if (!me?.user) return <><p className="lede">Para ver el ranking no necesitas cuenta. Entra para puntuar y tener tus propios grupos.</p><SignIn /><p className="hint">Puedes borrar la cuenta cuando quieras.</p>{data && <Data data={data} key={data.group.id} />}<Install /></>;
  const leave = (method: string, path: string) => run(async () => { await api(method, path); clearLocal(); go('/', true); await sync(); });
  return (
    <>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('PATCH', '/me', { name }); await refreshMe(); toast('Nombre guardado'); }); }}>
        <label>Tu nombre<input value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} /></label><button className="btn" disabled={busy || !name.trim() || name === me.user.name}>Guardar</button></form>
      <p className="hint">{me.user.email}. <a href="/privacidad"><u>Privacidad</u></a></p>
      {data && <Data data={data} key={data.group.id} />}
      <section className="block"><h2>Sesión</h2><div className="actions"><button className="btn" disabled={busy} onClick={() => (pending.length || draft ? setAsk('out') : leave('POST', '/logout'))}>Cerrar sesión</button><button className="btn danger" onClick={() => setAsk('delete')}>Borrar cuenta</button></div></section>
      <Install />
      {ask && <Sheet title={ask === 'out' ? '¿Cerrar sesión?' : '¿Borrar tu cuenta?'} onClose={() => setAsk(null)}>
        {pending.length > 0 && <p><strong>Perderás {plural(pending.length, 'visita')} sin subir.</strong></p>}
        {draft && <p><strong>Perderás {draft.visit.restaurant.trim() ? `el borrador de ${draft.visit.restaurant.trim()}` : 'el borrador que tienes a medias'}.</strong></p>}
        {ask === 'delete' && <p>Se borran tu correo y tus accesos. Las visitas se quedan en sus grupos con el nombre de comensal que tengas en cada uno.</p>}
        <div className="actions"><button className="btn danger" disabled={busy} onClick={() => leave(ask === 'out' ? 'POST' : 'DELETE', ask === 'out' ? '/logout' : '/me')}>{ask === 'out' ? 'Cerrar sesión' : 'Borrar cuenta'}</button><button className="btn" onClick={() => setAsk(null)}>Cancelar</button></div></Sheet>}
    </>
  );
}

export function Join({ token }: { token: string }) {
  const { me } = useStore();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [error, setError] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [busy, run] = useAction();
  const user = me?.user;
  useEffect(() => { api<InviteInfo>('GET', `/invites/${token}`).then((i) => { setInfo(i); setError(''); }, (e: Error) => setError(e.message)); }, [token, user?.id]);
  if (error) return <Empty title="No se puede usar esta invitación"><p>{error}</p>{!user && <><p>Si ya la usaste tú, entra con la misma cuenta de Google.</p><SignIn /></>}<button className="btn" onClick={() => go('/', true)}>Ver el ranking</button></Empty>;
  if (!info) return <p className="hint" role="status">Abriendo la invitación…</p>;
  const enter = () => { selectGroup(info.groupId); go('/', true); };
  const accept = () => run(async () => { await api('POST', `/invites/${token}`, who ? { personId: who } : {}); await refreshMe(); enter(); });
  return (
    <div className="join">
      <img src="/icons/icon-192.png" alt="" width="72" height="72" />
      <h1>{info.groupName}</h1>
      {info.alreadyMember ? <><p>Ya estás en este grupo.</p><button className="btn primary wide" onClick={enter}>Entrar</button></>
        : !user ? <><p>{info.person ? `Hola, ${info.person}. ` : ''}Te han invitado a puntuar restaurantes en este grupo.</p><SignIn /></>
        : <>{info.claimable.length > 0 && <><p>¿Ya apareces en alguna visita? Elige tu nombre y recuperas tu historial.</p><div className="chips">{info.claimable.map((p) => <button className="chip" key={p.id} aria-pressed={who === p.id} onClick={() => setWho(who === p.id ? null : p.id)}>{p.name}</button>)}</div></>}
          <button className="btn primary wide" disabled={busy} onClick={accept}>{info.person || who ? `Unirme como ${info.person ?? info.claimable.find((p) => p.id === who)!.name}` : `Unirme como ${user.name}`}</button>
          {!info.isPublic && <p className="hint">Las notas del grupo las ven sus miembros y los fundadores.</p>}</>}
    </div>
  );
}
