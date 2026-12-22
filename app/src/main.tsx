import '@fontsource-variable/bricolage-grotesque/index.css';
import './styles.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { GroupSummary } from '../shared/types.ts';
import { go, link, usePath } from './router.ts';
import { Account, Join, SignIn } from './screens/Account.tsx';
import { Group } from './screens/Group.tsx';
import { Places } from './screens/Places.tsx';
import { newDraft, Rate } from './screens/Rate.tsx';
import { Ranking } from './screens/Ranking.tsx';
import { VisitDetail } from './screens/VisitDetail.tsx';
import { api, attempt, groupView, loadGroup, refreshMe, selectGroup, set, startSync, toast, useStore } from './store.ts';
import { Empty, Icon, Sheet } from './ui.tsx';

const ROLE: Record<GroupSummary['role'], string> = { owner: 'Lo administras', member: 'Eres miembro', founder: 'Lo ves como fundador', guest: 'Pública' };

function Groups({ onClose }: { onClose: () => void }) {
  const { me, gid } = useStore();
  const [name, setName] = useState('');
  const pick = (id: string) => { selectGroup(id); onClose(); };
  return (
    <Sheet title="Grupos" onClose={onClose}>
      <ul className="plain">{me?.groups.map((g) => <li key={g.id}><button className="pick" aria-current={g.id === gid} onClick={() => pick(g.id)}><span>{g.name}<small>{ROLE[g.role]}</small></span>{g.id === gid && <Icon name="check" />}</button></li>)}</ul>
      {me?.user ? <form className="inline" onSubmit={(e) => { e.preventDefault(); void attempt(async () => { const g = await api<GroupSummary>('POST', '/groups', { name }); await refreshMe(); pick(g.id); }); }}>
        <label>Crear un grupo privado<input value={name} maxLength={60} placeholder="Nombre del grupo" onChange={(e) => setName(e.target.value)} /></label><button className="btn" disabled={!name.trim()}>Crear</button>
        <p className="hint">Lo verán sus miembros y los fundadores de la biblia.</p></form>
        : <><p>Entra para crear tu propio grupo.</p><SignIn /></>}
    </Sheet>
  );
}

const TABS = [['/', 'Sitios', 'list'], ['/ranking', 'Ranking', 'rank'], ['/grupo', 'Grupo', 'group'], ['/cuenta', 'Cuenta', 'user']] as const;

function App() {
  const s = useStore();
  const path = usePath();
  const [groups, setGroups] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [, section, a = '', b = ''] = path.split('/').map(decodeURIComponent);
  const gid = section === 'visita' ? a : section === 'puntuar' && s.draft ? s.draft.gid : s.gid;
  const data = groupView(s, gid);
  const [failed, setFailed] = useState('');

  // Los enlaces compartidos pueden apuntar a un grupo que aún no está en este móvil.
  useEffect(() => {
    setFailed('');
    if (gid !== s.gid && !s.data[gid]) loadGroup(gid).catch((e: Error) => setFailed(e.message));
  }, [gid]);
  useEffect(() => { if (section === 'puntuar' && !s.draft) go('/', true); }, [section, s.draft]);
  useEffect(() => { if (new URLSearchParams(location.search).get('error')) { toast('No se ha podido iniciar sesión. Inténtalo otra vez.'); history.replaceState(null, '', path); } }, []);

  const canWrite = data && ['owner', 'member'].includes(data.group.role);
  const start = () => {
    if (!s.me?.user && !s.draft) return setSignIn(true);
    if (!s.draft) { if (!canWrite) return toast(s.gid === 'biblia' ? 'En la biblia solo puntúan los fundadores. Crea tu grupo arriba.' : 'Solo puntúan los miembros del grupo'); set({ draft: newDraft(s.gid) }); }
    go('/puntuar');
  };
  const waiting = failed ? <Empty title="No se puede abrir"><p>{failed}</p><a className="btn" {...link('/')}>Ver restaurantes</a></Empty>
    : !s.online ? <Empty title="Sin conexión"><p>Este grupo no está guardado en el móvil. Vuelve a intentarlo con red.</p></Empty> : <p className="hint" role="status">Cargando…</p>;

  const full = section === 'puntuar' || section === 'unirse';
  let view;
  if (section === 'unirse') view = <Join token={a} />;
  else if (section === 'cuenta') view = <Account key={s.me?.user?.id} />;
  else if (!data) view = waiting;
  else if (section === 'puntuar') view = <Rate data={data} />;
  else if (section === 'visita') view = <VisitDetail data={data} id={b} key={b} />;
  else if (section === 'ranking') view = <Ranking data={data} key={gid} />;
  else if (section === 'grupo') view = <Group data={data} key={gid} />;
  else view = <Places data={data} key={gid} />;

  const tab = TABS.find(([p]) => p === path);
  const stuck = s.pending.filter((p) => p.error).length;
  return (
    <div className="app" data-full={full}>
      <main>
        {tab && <header className="title">
          <h1>{path === '/' && <img src="/icons/logo.svg" alt="" />}{path === '/' ? 'Restaurantes' : tab[1]}</h1>
          {path !== '/cuenta' && <button className="switcher" onClick={() => setGroups(true)} aria-label={`Cambiar de grupo. Actual: ${data?.group.name ?? ''}`}>{data?.group.name ?? 'Grupos'}<Icon name="down" /></button>}
        </header>}
        {tab && !s.online && <p className="notice" role="status">Sin conexión. Ves los últimos datos guardados.</p>}
        {tab && s.pending.length > 0 && <p className={`notice ${stuck ? 'bad' : ''}`} role="status">{stuck ? 'Hay visitas que no se han podido subir. Ábrelas para resolverlo.' : s.me?.user ? 'Subiendo visitas guardadas en este móvil…' : 'Inicia sesión para subir las visitas guardadas en este móvil.'}</p>}
        {path === '/' && s.draft && <button className="notice draft" onClick={() => go('/puntuar')}><span><strong>{s.draft.visit.restaurant || 'Visita'} a medias</strong></span>Continuar</button>}
        {view}
      </main>
      {!full && <nav className="tabs" aria-label="Principal">
        {TABS.slice(0, 2).map(([p, t, i]) => <a key={p} {...link(p)} aria-current={p === path ? 'page' : undefined}><Icon name={i} />{t}</a>)}
        <button className="add" onClick={start} aria-label="Puntuar un restaurante"><Icon name="plus" /></button>
        {TABS.slice(2).map(([p, t, i]) => <a key={p} {...link(p)} aria-current={p === path ? 'page' : undefined}><Icon name={i} />{t}</a>)}
      </nav>}
      {groups && <Groups onClose={() => setGroups(false)} />}
      {signIn && <Sheet title="Entra para puntuar" onClose={() => setSignIn(false)}><p>Solo la primera vez en este móvil.</p><SignIn /></Sheet>}
      <div className="toast" role="status" aria-live="polite">{s.toast && <span key={s.toast.id}>{s.toast.text}</span>}</div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
startSync();
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
