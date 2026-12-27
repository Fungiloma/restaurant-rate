import { useState } from 'react';
import type { GroupData, InviteInfo } from '../../shared/types.ts';
import { norm, plural } from '../lib.ts';
import { go } from '../router.ts';
import { api, closeAccount, foreign, OFFLINE, openDraft, refreshMe, selectGroup, set, sync, syncNow, toast, useAction, useAsk, useStore, writes } from '../store.ts';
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
  // Lo de otra cuenta no se pierde al cerrar esta (closeAccount).
  const { me } = s, pending = s.pending.filter((p) => !foreign(s, p)), open = openDraft(s), draft = open?.by && foreign(s, open) ? null : open;
  const [busy, run] = useAction();
  const [name, setName] = useState(me?.user?.name ?? '');
  const [ask, setAsk] = useState<'out' | 'delete' | null>(null);
  if (!me?.user) return <><p className="lede">Para ver el ranking no necesitas cuenta. Entra para puntuar y tener tus propios grupos.</p><SignIn /><p className="hint">Puedes borrar la cuenta cuando quieras.</p>{data && <Data data={data} key={data.group.id} />}<Install /></>;
  const leave = (forget: boolean) => run(async () => { await closeAccount(forget, { pending, draft }); if (location.pathname === '/cuenta') go('/', true); await sync(); }, (s) => !!s.me && !s.me.user);
  // Quién más hay en cada grupo se mira en el momento.
  const askDelete = () => run(async () => { await refreshMe(); setAsk('delete'); });
  const alone = me.groups.filter((g) => g.alone).map((g) => g.name);
  return (
    <>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('PATCH', '/me', { name }); set(({ me }) => ({ me: me?.user ? { ...me, user: { ...me.user, name: name.trim() } } : me })); syncNow(); toast('Nombre guardado'); }, (s) => s.me?.user?.name === name.trim()); }}>
        <label>Tu nombre<input value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} /></label><button className="btn" disabled={busy || !name.trim() || name === me.user.name}>Guardar</button>
        <p className="hint">En cada grupo sales con tu nombre de comensal, que lo cambia quien administra el grupo.</p></form>
      <p className="hint">{me.user.email}. <a href="/privacidad"><u>Privacidad</u></a></p>
      {data && <Data data={data} key={data.group.id} />}
      <section className="block"><h2>Sesión</h2><div className="actions"><button className="btn" disabled={busy} onClick={() => (pending.length || draft ? setAsk('out') : leave(false))}>Cerrar sesión</button><button className="btn danger" disabled={busy} onClick={askDelete}>Borrar cuenta</button></div></section>
      <Install />
      {ask && <Sheet title={ask === 'out' ? '¿Cerrar sesión?' : '¿Borrar tu cuenta?'} onClose={() => setAsk(null)}>
        {pending.length > 0 && <p><strong>Perderás {plural(pending.length, 'visita')} sin subir.</strong></p>}
        {draft && <p><strong>Perderás {draft.visit.restaurant.trim() ? `el borrador de ${draft.visit.restaurant.trim()}` : 'el borrador que tienes a medias'}.</strong></p>}
        {ask === 'delete' && <p>Se borran tu correo y tus accesos. Las visitas se quedan en sus grupos con el nombre de comensal que tengas en cada uno.</p>}
        {ask === 'delete' && alone.length > 0 && <p><strong>{alone.length > 1 ? 'Estos grupos también se borran, con sus visitas, porque no hay nadie más en ellos' : 'Este grupo también se borra, con sus visitas, porque no hay nadie más en él'}: {alone.join(', ')}.</strong></p>}
        <div className="actions"><button className="btn danger" disabled={busy} onClick={() => leave(ask === 'delete')}>{ask === 'out' ? 'Cerrar sesión' : 'Borrar cuenta'}</button><button className="btn" onClick={() => setAsk(null)}>Cancelar</button></div></Sheet>}
    </>
  );
}

export function Join({ token }: { token: string }) {
  const { me } = useStore();
  const [picked, setWho] = useState<string | null>();
  const [typed, setName] = useState<string>();
  const [taken, setTaken] = useState(false);
  const [busy, run] = useAction();
  const user = me?.user, here = `/unirse/${token}`;
  const { last: info, error, waiting, again } = useAsk(`${token} ${user?.id ?? ''}`, () => api<InviteInfo>('GET', `/invites/${token}`));
  // Con la invitación ya a la vista, un corte al volver a mirarla no la quita.
  if (waiting && !info) return <Empty title={error === OFFLINE ? 'Sin conexión' : 'El servidor no responde'}><p>La invitación se abrirá sola en cuanto se pueda. No hace falta pedir otra.</p><div className="actions"><button className="btn primary" onClick={again}>Reintentar</button><button className="btn" onClick={() => go('/', true)}>Ver el ranking</button></div></Empty>;
  if (error && !waiting) return <Empty title="No se puede usar esta invitación"><p>{error}</p>{!user && <><p>Si ya la usaste tú, entra con la misma cuenta de Google.</p><SignIn /></>}<button className="btn" onClick={() => go('/', true)}>Ver el ranking</button></Empty>;
  if (!info) return <p className="hint" role="status">Abriendo la invitación…</p>;
  // Si la respuesta llega cuando ya se está en otra pantalla, no se cambia ni esa ni el grupo.
  const enter = () => { if (location.pathname !== here) { toast(`Ya estás en ${info.groupName}`); return syncNow(); } selectGroup(info.groupId); go('/', true); };
  // También cuando se aceptó y no llegó la respuesta.
  const member = info.alreadyMember || writes(me?.groups.find((g) => g.id === info.groupId));
  // Quien se llama igual que alguien sin cuenta casi siempre es esa persona: sale elegida hasta que se diga otra cosa.
  const name = typed ?? user?.name ?? '', twin = info.claimable.find((p) => norm(p.name) === norm(user?.name ?? ''));
  const who = picked === undefined ? twin?.id : picked, chosen = info.claimable.find((p) => p.id === who), clash = !who && (taken || !!twin);
  const accept = () => run(async () => {
    await api('POST', `/invites/${token}`, who ? { personId: who } : typed === undefined ? {} : { name }).catch((e) => { if (e.status === 409 && !who) setTaken(true); throw e; });
    enter();
  }, (s) => { const g = s.me?.groups.find((x) => x.id === info.groupId); return info.promotes ? g?.role === 'owner' : writes(g); });
  return (
    <div className="join">
      <img src="/icons/icon-192.png" alt="" width="72" height="72" />
      <h1>{info.groupName}</h1>
      {info.promotes ? <><p>Ya estás en este grupo. Con esta invitación pasas también a administrarlo.</p><button className="btn primary wide" disabled={busy} onClick={accept}>Administrar el grupo</button></>
        : member ? <><p>Ya estás en este grupo.{info.foreign && ` Esta invitación para administrarlo es de ${info.person}, y aquí eres otra persona: no te vale.`}</p><button className="btn primary wide" onClick={enter}>Entrar</button></>
        : !user ? <><p>{info.person ? `Hola, ${info.person}. ` : ''}Te han invitado a puntuar restaurantes en este grupo.</p><SignIn /></>
        : <>{info.claimable.length > 0 && <><p>¿Ya apareces en alguna visita? Elige tu nombre y recuperas tu historial.</p><div className="chips">{info.claimable.map((p) => <button className="chip" key={p.id} aria-pressed={who === p.id} onClick={() => setWho(who === p.id ? null : p.id)}>{p.name}</button>)}</div></>}
          {chosen && chosen === twin && <p className="hint">Hemos elegido a {chosen.name} porque se llama como tú. Si es otra persona, tócalo para quitarlo.</p>}
          {clash && !info.person && <label>Ya hay alguien con ese nombre. ¿Cómo te llamamos a ti?<input value={name} readOnly={busy} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>}
          <button className="btn primary wide" disabled={busy || (!who && !info.person && !name.trim())} onClick={accept}>{info.person ? `Unirme como ${info.person}` : chosen ? `Unirme como ${chosen.name}, con su historial` : `Unirme como ${name.trim()}${info.claimable.length ? ', alguien nuevo' : ''}`}</button>
          {!info.isPublic && <p className="hint">Las notas del grupo las ven sus miembros y los fundadores.</p>}</>}
    </div>
  );
}
