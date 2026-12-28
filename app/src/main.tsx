import '@fontsource-variable/bricolage-grotesque/index.css';
import './styles.css';
import './taps.ts';
import { Component, StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { GroupSummary } from '../shared/types.ts';
import { focusOn, go, link, segments, usePath } from './router.ts';
import { Account, Join, SignIn } from './screens/Account.tsx';
import { Group } from './screens/Group.tsx';
import { Places } from './screens/Places.tsx';
import { newDraft, Rate } from './screens/Rate.tsx';
import { Ranking } from './screens/Ranking.tsx';
import { VisitDetail } from './screens/VisitDetail.tsx';
import { loadCities } from './cities.ts';
import { allSaved, api, foreign, get, groupView, isEdit, isFull, loadGroup, OFFLINE, openDraft, orphanView, phoneCopy, sameDraft, selectGroup, set, startSync, sync, syncNow, toast, trouble, useAction, useAsk, useStore, viewGroup, writes } from './store.ts';
import { download, Empty, Icon, Sheet, Toast } from './ui.tsx';

const ROLE: Record<GroupSummary['role'], string> = { owner: 'Lo administras', member: 'Eres miembro', founder: 'Lo ves como fundador', guest: 'Pública' };

function Groups({ onClose }: { onClose: () => void }) {
  const { me, gid } = useStore();
  // Repetir tras un fallo de red envía el mismo identificador: no se crean dos grupos.
  const [form, setForm] = useState({ id: '', name: '' }), latest = useRef(form);
  latest.current = form;
  const [busy, run] = useAction();
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const pick = (id: string) => { selectGroup(id); onClose(); };
  return (
    <Sheet title="Grupos" onClose={onClose}>
      <ul className="plain">{me?.groups.map((g) => <li key={g.id}><button className="pick" aria-current={g.id === gid} onClick={() => pick(g.id)}><span>{g.name}<small>{ROLE[g.role]}</small></span>{g.id === gid && <Icon name="check" />}</button></li>)}</ul>
      {me?.user ? <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => {
        const before = get().gid, g = await api<GroupSummary>('POST', '/groups', form);
        set(({ me }) => ({ me: me && { ...me, groups: [...me.groups.filter((x) => x.id !== g.id), g] } }));
        // Con red lenta puede haberse elegido ya otro grupo, o haberse ido a otra cosa.
        if (!here.current || get().gid !== before) { toast(`Grupo creado: ${g.name}`); return syncNow(); }
        // Si mientras tanto se ha escrito otro nombre, la hoja sigue abierta con él.
        if (latest.current === form) pick(g.id); else selectGroup(g.id);
      }, (s) => !!s.me?.groups.some((g) => g.name === form.name.trim() && !me.groups.some((x) => x.id === g.id))); }}>
        <label>Crear un grupo privado<input value={form.name} maxLength={60} placeholder="Nombre del grupo" onChange={(e) => setForm({ id: crypto.randomUUID(), name: e.target.value })} /></label><button className="btn" disabled={busy || !form.name.trim()}>Crear</button>
        <p className="hint">Lo verán sus miembros y los fundadores.</p></form>
        : <><p>Entra para crear tu propio grupo.</p><SignIn /></>}
    </Sheet>
  );
}

const TABS = [['/', 'Sitios', 'list'], ['/ranking', 'Ranking', 'rank'], ['/grupo', 'Grupo', 'group'], ['/cuenta', 'Cuenta', 'user']] as const;

/** Algo de lo que habla un aviso: una visita, un borrador. */
interface Item { key: string; text: string; to?: string }

function App() {
  const s = useStore();
  const path = usePath();
  const [groups, setGroups] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [other, setOther] = useState(false);
  const [, section, a = '', b = ''] = segments(path);
  const gid = section === 'visita' ? a : section === 'puntuar' && s.draft ? s.draft.gid : s.gid;
  const visit = section === 'visita';
  // La misma mientras no cambien los datos: hay cálculos que se guardan por ella.
  const known = useMemo(() => groupView(s, gid), [s.data, s.pending, s.me, gid]);
  const data = known ?? (visit || section === 'puntuar' ? orphanView(s, gid) : null);
  const loaded = !!s.data[gid];
  const missing = visit && !!data && !data.visits.some((v) => v.id === b);
  // Un enlace compartido puede apuntar a un grupo, o a una visita, que aún no está en este móvil. Con otra cuenta se vuelve a pedir.
  const wanted = (loaded ? missing : gid !== s.gid) ? `${gid} ${path} ${s.me?.user?.id ?? ''}` : null;
  const { done: asked, error: failed, waiting: retrying, again } = useAsk(wanted, () => loadGroup(gid));
  // El elegido se descarga siempre. El de lo que se está viendo, si es otro, al abrirlo y mientras se vea.
  useEffect(() => viewGroup(gid !== s.gid ? gid : undefined), [gid, path, s.gid]);
  useEffect(() => { if (section === 'puntuar' && !s.draft) go('/', true); }, [section, s.draft]);
  // Ninguna hoja se queda tapando otra pantalla.
  useEffect(() => { setGroups(false); setSignIn(false); setOther(false); }, [path]);
  useEffect(() => { if (new URLSearchParams(location.search).get('error')) { toast('No se ha podido iniciar sesión. Inténtalo otra vez.'); history.replaceState(null, '', path); } }, []);

  const [starting, setStarting] = useState(false);
  const start = async (discard = false) => {
    setOther(false);
    // Con mala cobertura se puede pulsar antes de saber quién eres o qué grupo es: primero se carga.
    // Se puntúa en el grupo que se está viendo, que en una visita puede no ser el elegido.
    const target = () => (visit ? a : get().gid);
    // Se ha dicho que se descarta el que había, no otro que haya empezado después otra pestaña.
    const told = discard ? get().draft : null, kept = () => { const d = openDraft(get()); return told && sameDraft(d, told) ? null : d; };
    let error = OFFLINE;
    if (!kept() && (!get().me || !get().data[target()])) {
      setStarting(true); toast('Cargando…');
      if (await sync() && !get().data[target()]) await loadGroup(target()).catch((e: Error) => { error = e.message; }); else error = trouble();
      setStarting(false); set({ toast: null });
      // Mientras tanto, la persona se ha ido a otra cosa: no se le abre el formulario encima.
      if (location.pathname !== path || document.querySelector('dialog[open]')) return;
    }
    const now = get(), group = now.data[target()]?.group;
    const draft = kept();
    // De otra cuenta, lo pregunta la propia pantalla.
    if (draft && isEdit(now, draft) && !foreign(now, draft)) return setOther(true);
    if (!draft) {
      if (now.me && !now.me.user) return setSignIn(true);
      if (!group) return toast(error, (s) => !!s.data[target()]);
      let gid = target();
      if (!writes(group)) {
        const own = (now.me?.groups ?? []).filter(writes), [only] = own, what = own.length ? 'Cambia a uno de tus grupos arriba.' : 'Crea tu grupo arriba.';
        // Con un solo grupo suyo no hay nada que elegir.
        if (own.length !== 1) return toast(group.isPublic ? `En ${group.name} solo puntúan los fundadores. ${what}` : `Solo puntúan los miembros del grupo. ${what}`, (s) => s.gid !== now.gid);
        gid = only!.id;
        if (!now.data[gid]) {
          const chosen = now.gid;
          setStarting(true);
          const loaded = await loadGroup(gid).then(() => true, (e: Error) => { toast(e.message, (s) => !!s.data[gid]); return false; });
          setStarting(false);
          if (!loaded || get().gid !== chosen || location.pathname !== path || document.querySelector('dialog[open]')) return;
        }
        selectGroup(gid);
        toast(`Puntúas en ${only!.name}`);
      }
      set({ draft: newDraft(gid) });
    }
    go('/puntuar');
  };
  const waiting = retrying ? <Empty title={failed === OFFLINE ? 'Sin conexión' : 'El servidor no responde'}><p>Esto no está guardado en el móvil. Se abrirá solo en cuanto se pueda.</p><div className="actions"><button className="btn primary" onClick={again}>Reintentar</button><a className="btn" {...link('/')}>Ver restaurantes</a></div></Empty>
    : failed ? <Empty title="No se puede abrir"><p>{failed}</p>{s.online && s.me && !s.me.user && <><p>Si es de un grupo privado, entra con tu cuenta.</p><SignIn /></>}<a className="btn" {...link('/')}>Ver restaurantes</a></Empty>
    : !s.online ? <Empty title={s.down ? 'El servidor no responde' : 'Sin conexión'}><p>Esto no está guardado en el móvil. Vuelve a intentarlo {s.down ? 'más tarde' : 'con red'}.</p></Empty> : <p className="hint" role="status">Cargando…</p>;

  const full = section === 'puntuar' || section === 'unirse';
  let view;
  if (section === 'unirse') view = <Join token={a} key={a} />;
  else if (section === 'cuenta') view = <Account data={data} key={s.me?.user?.id} />;
  else if (!data || (missing && !asked)) view = waiting;
  else if (section === 'puntuar') view = <Rate data={data} />;
  else if (section === 'visita') view = <VisitDetail data={data} id={b} key={b} />;
  else if (section === 'ranking') view = <Ranking data={data} key={gid} />;
  else if (section === 'grupo') view = <Group data={data} key={gid} />;
  else view = <Places data={data} key={gid} />;

  const draft = openDraft(s);
  const draftName = draft && ((draft.original ?? draft.visit).restaurant.trim() || (isEdit(s, draft) ? 'una visita' : 'Visita'));
  const tab = TABS.find(([p]) => p === path);
  const title = visit ? data?.visits.find((v) => v.id === b)?.restaurant : section === 'puntuar' ? 'Puntuar' : section === 'unirse' ? 'Invitación' : tab && path !== '/' ? tab[1] : '';
  useEffect(() => { document.title = [title, 'Restaurant Rater'].filter(Boolean).join(' - '); }, [title]);
  // Al cambiar de pantalla, el lector anuncia la nueva y el tabulador empieza por ella. Al acabar la nota final, también.
  const moved = useRef(false), revealing = !!s.reveal;
  useEffect(() => {
    const h1 = moved.current && document.querySelector<HTMLElement>('main h1');
    moved.current = true;
    if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
  }, [path, revealing, !title]);
  const alien = s.pending.filter((p) => foreign(s, p)), own = s.pending.filter((p) => !foreign(s, p)), stuck = own.filter((p) => p.error);
  const sending = own.length > 0 && !stuck.length && !!s.me?.user;
  const standing = !s.online ? `${s.down ? 'El servidor no responde' : 'Sin conexión'}. Ves los últimos datos guardados.${sending ? ` Las visitas sin subir se subirán cuando ${s.down ? 'responda' : 'haya conexión'}.` : ''}` : sending && 'Subiendo visitas guardadas en este móvil…';
  const whose = draft && foreign(s, draft) ? `, ${draft.by ? `de ${draft.by.name}` : 'de otra cuenta'}` : '';
  const visits = (ps: typeof own): Item[] => ps.map((p) => ({ key: p.key, text: p.visit.restaurant, to: `/visita/${p.gid}/${p.visit.id}` }));
  /** Lo que hay que decir ahora mismo. */
  const notes: { kind: string; now: Item[]; short: string; more?: string }[] = [
    { kind: 'ajenas', now: visits(alien), short: 'En este móvil hay visitas sin subir que no se guardaron con tu cuenta.', more: 'Ábrelas para decidir qué hacer.' },
    { kind: 'paradas', now: visits(stuck), short: 'Hay visitas que no se han podido subir.', more: 'Ábrelas para resolverlo.' },
    { kind: 'sesion', now: !stuck.length && own.length > 0 && s.me && !s.me.user ? [{ key: 'sesion', text: '' }] : [], short: 'Inicia sesión para subir las visitas guardadas en este móvil.' },
    { kind: 'borrador', now: path === '/' && draft ? [{ key: draft.visit.id, text: `${isEdit(s, draft) ? `Edición de ${draftName}` : draftName} a medias${whose}` }] : [], short: `Hay un borrador a medias${whose}.` },
  ];
  // Qué avisos tienen sitio en la página: los que había al entrar, o al pedir verlos. El que llega después va por encima. El que deja de ser verdad deja su hueco hasta salir: nada se mueve bajo el dedo.
  // Aquí solo se guarda el sitio: lo que se lee sale siempre de `notes`. Mientras no se sabe nada de la cuenta, ninguno es definitivo.
  const placed = useRef<{ path: string; known: boolean; at: Record<string, Item[]> }>(undefined), place = () => { placed.current = { path, known: !!s.me, at: Object.fromEntries(notes.map((n) => [n.kind, n.now])) }; };
  if (placed.current?.path !== path || !placed.current.known) place();
  const { at } = placed.current!, late = tab ? notes.filter((n) => n.now.some((x) => !at[n.kind]!.some((w) => w.key === x.key))) : [];
  // Un borrador cuyo texto de ahora no cabe donde estaba cuenta como nuevo.
  const fit = useRef<HTMLElement>(null);
  useLayoutEffect(() => { const was = fit.current?.nextElementSibling as HTMLElement | null | undefined; if (was && fit.current!.offsetHeight > was.offsetHeight) { at.borrador![0]!.key = ''; set({}); } });
  const hole = (on: unknown) => (on ? undefined : { visibility: 'hidden' } as const);
  const board = tab && notes.map(({ kind, now, short, more }) => {
    const was = at[kind]!, live = was.map((w) => now.find((x) => x.key === w.key)), id = `aviso-${kind}`, [first] = was;
    if (!first) return null;
    if (kind === 'borrador') return <button className="notice draft" key={kind} id={id} style={hole(live[0])} onClick={() => go('/puntuar')}><span><strong><span ref={fit}>{(live[0] ?? first).text}</span>{live[0] && live[0].text !== first.text && <span style={hole(false)}>{first.text}</span>}</strong></span>Continuar</button>;
    return <div className={more ? 'notice bad' : 'notice'} key={kind} id={id} role="status" tabIndex={-1} style={hole(live.some(Boolean))}>{short} {more}{more && <div className="actions">{was.map((w, i) => <a className="btn" key={w.key} style={live[i] ? undefined : hole(false)} {...link(w.to!)}>{w.text}</a>)}</div>}</div>;
  });
  return (
    <div className="app" data-full={full}>
      <main>
        {tab && <header className="title">
          <h1>{path === '/' ? 'Restaurantes' : tab[1]}</h1>
          {path !== '/cuenta' && <button className="switcher" onClick={() => setGroups(true)} aria-label={`Cambiar de grupo. Actual: ${data?.group.name ?? ''}`}><span>{data?.group.name ?? 'Grupos'}</span><Icon name="down" /></button>}
        </header>}
        {/* Va y viene solo: por encima, sin empujar la lista que se está tocando. */}
        {tab && (late.length > 0 || standing) && <div className="notice standing" role="status" hidden={(!!s.toast && !(late.length && isFull(s))) || !!s.working}>{late.length ? <>{isFull(s) && <>{s.toast!.text}<br /></>}{late[0]!.short} <button className="text-btn" onClick={() => { place(); set({}); scrollTo(0, 0); focusOn(`#aviso-${late[0]!.kind}`); }}>Ver</button></> : standing}</div>}
        {board}
        {view}
      </main>
      {!full && <nav className="tabs" aria-label="Principal">
        {TABS.slice(0, 2).map(([p, t, i]) => <a key={p} {...link(p)} aria-current={p === path ? 'page' : undefined}><Icon name={i} />{t}</a>)}
        <button className="add" onClick={() => { if (!starting) void start(); }} aria-busy={starting} aria-label="Puntuar un restaurante"><Icon name="plus" /></button>
        {TABS.slice(2).map(([p, t, i]) => <a key={p} {...link(p)} aria-current={p === path ? 'page' : undefined}><Icon name={i} />{t}</a>)}
      </nav>}
      {groups && <Groups onClose={() => setGroups(false)} />}
      {signIn && !s.me?.user && <Sheet title="Entra para puntuar" onClose={() => setSignIn(false)}><p>Solo la primera vez en este móvil.</p><SignIn /></Sheet>}
      {/* Si otra pestaña termina o descarta el borrador con la pregunta abierta, no se quita de debajo del dedo. */}
      {other && !whose && <Sheet title={draft ? `Estás editando ${draftName}` : 'Ya no hay nada a medias'} onClose={() => setOther(false)}><p>{draft ? 'Si puntúas otro restaurante, perderás los cambios que no has guardado.' : 'El borrador se ha terminado o descartado en otra pestaña.'}</p><div className="actions"><button className="btn primary" disabled={!draft} onClick={() => { setOther(false); go('/puntuar'); }}>Seguir editando</button><button className="btn danger" onClick={() => void start(true)}>Puntuar otro restaurante</button></div></Sheet>}
      <Toast />
    </div>
  );
}

/** Si una pantalla falla, en vez de quedarse en blanco: se puede volver a abrir por la portada y guardar fuera lo que hay en el móvil. No borra nada. */
class Rescue extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main><div className="empty" role="alert"><h1>Algo ha fallado</h1><p>Lo que tienes en este móvil sigue guardado. Vuelve a cargar la app y, si se repite, descarga una copia y envíasela a quien la lleva.</p>
        <button className="btn primary" onClick={() => location.assign('/')}>Volver a cargar</button>
        <button className="btn" onClick={() => download(phoneCopy(), 'Restaurant Rater, copia del móvil')}>Descargar lo que hay en el móvil</button></div></main>
    );
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Rescue><App /></Rescue></StrictMode>);
startSync();
// Con la lista cargada, el color de cada ciudad española es el de su comunidad.
const colors = () => void loadCities().then(() => set({}));
colors(); addEventListener('online', colors);
// Cierra el teclado antes de enviar: si el botón se desactiva con el foco dentro, algunos móviles dejan la página encogida.
addEventListener('submit', () => (document.activeElement as HTMLElement | null)?.blur(), true);
// La versión nueva se abre cuando el service worker la tiene entera. A quien ya tiene la app abierta se le cambia al dejarla en segundo plano, y nunca con algo a medias.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const sw = navigator.serviceWorker;
  let first = !sw.controller, ready = false;
  const swap = () => { if (ready && document.hidden && /^\/(ranking|visita\/.*)?$/.test(location.pathname) && !document.querySelector('dialog[open]') && !get().syncing && !get().working && allSaved()) location.reload(); };
  sw.addEventListener('controllerchange', () => { ready = !first; first = false; swap(); });
  // Una app instalada puede pasar días abierta sin que el navegador mire si hay otra versión.
  void sw.register('/sw.js').then((r) => document.addEventListener('visibilitychange', () => { if (document.hidden) swap(); else void r.update().catch(() => {}); }), () => {});
}
