import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SCORE, PRICE_MAX, SERVICE_MAX } from '../../shared/scoring.ts';
import type { GroupData, Person, Plate, VisitInput } from '../../shared/types.ts';
import type { City } from '../../shared/cities.ts';
import { CATEGORIES, readPrice, writePrice } from '../../shared/visit.ts';
import { useCities } from '../cities.ts';
import { automatic, chosen } from '../dishes.ts';
import { NO_TYPE, TYPES } from '../families.ts';
import { finished, individual, newPlate, resize, switchMains, toggleCourse, type Course, type Work } from '../draft.ts';
import { fmt, fmtDate, fmtDelta, norm, personIn, placeKey, places, plural, tone } from '../lib.ts';
import { focusOn, go, useBack } from '../router.ts';
import { addPerson, canUpload, claimDraft, editDraft, foreign, get, isEdit, openDraft, owner, sameAsBefore, saveVisit, set, shows, toast, unchanged, useAction, useStore, type Draft } from '../store.ts';
import { Icon, Segmented, Sheet, Slider, Stepper } from '../ui.tsx';

const STEPS = ['Restaurante', 'Mesa', 'Entrantes', 'Principales', 'Postres', 'Servicio y precio'];
const uid = () => crypto.randomUUID();
export const newDraft = (gid: string): Draft => ({
  by: owner(get()), gid, baseVersion: 0, step: 0,
  visit: { id: uid(), restaurant: '', category: '', city: '', country: '', visitedAt: Date.now(), diners: [], mainShared: false, starters: [newPlate('Entrante 1')], mains: [], desserts: [newPlate('Postre 1')], adjustments: {}, pricePerPerson: null, note: '' },
});
/** Qué pesa cada parte según lo que haya habido. */
const weights = (s: boolean, d: boolean) => (s && d ? '25 % entrantes, 50 % principales y 25 % postres' : s ? '33 % entrantes y 67 % principales' : d ? '67 % principales y 33 % postres' : 'solo cuentan los principales');
const isoDay = (t: number) => { const d = new Date(t); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Qué falta para pasar del paso, si falta algo. `adding`: el nombre de quien se está añadiendo a la mesa. */
function lacks(v: VisitInput, step: number, adding: string) {
  if (step === 0) {
    const missing = ([['restaurant', 'el nombre'], ['category', 'la cocina'], ['city', 'la ciudad']] as const).find(([k]) => !v[k].trim());
    return missing ? `Falta ${missing[1]}` : v.country ? '' : 'Elige la ciudad en la lista, o el país si no está';
  }
  // Añadirlo sin más podría sumar un nombre a medio escribir, y sin red no se puede.
  return step !== 1 ? '' : adding.trim() ? `«${adding.trim()}» está sin añadir. Pulsa «Añadir» o borra el nombre` : v.diners.length ? '' : 'Elige al menos a una persona';
}

/** Se elige de la lista para que cada ciudad se escriba siempre igual. Mientras no hay país, no hay ciudad elegida. */
function CityField({ city, country, known, onChange }: { city: string; country: string; known: City[]; onChange: (p: { city?: string; country?: string }) => void }) {
  const [free, setFree] = useState(false), [active, setActive] = useState(-1);
  const text = city.trim(), open = !country && !free && !!text;
  const { options, countries, searching, guess } = useCities(open ? text : '', known);
  const list = useRef<HTMLUListElement>(null), input = useRef<HTMLInputElement>(null), entering = useRef(false);
  // Lo que se escriba al entrar sustituye a la ciudad ya puesta, también si la app la rellena justo entonces. Un segundo toque deja corregir una letra.
  const replace = () => { if (country && entering.current && document.activeElement === input.current) input.current!.select(); };
  useEffect(replace, [city, country]);
  const pick = (c: City) => { setFree(false); onChange({ city: c.city, country: c.country }); };
  // «No está» va la última y solo cuando ya no puede llegar nada: si no, se movería bajo el dedo.
  const rows = open ? options.length + Number(!searching) : 0, at = active < 0 ? (guess ? rows - 1 : 0) : Math.min(active, rows - 1); // Intro nunca elige una que solo se parece.
  const choose = (i: number) => { const c = options[i]; if (c) pick(c); else if (!searching) setFree(true); };
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [active]);
  const keys = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (rows && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setActive((at + (e.key === 'ArrowDown' ? 1 : rows - 1)) % rows); }
    if (e.key === 'Enter') { e.preventDefault(); choose(at); }
  };
  return (
    <div className="city">
      <label>Ciudad<input value={city} maxLength={80} autoComplete="off" enterKeyHint="done" role="combobox" aria-expanded={rows > 0} aria-controls="cities" aria-autocomplete="list" aria-activedescendant={rows ? `city-${at}` : undefined}
        ref={input} onFocus={() => { entering.current = true; replace(); }} onClick={() => { replace(); entering.current = false; }}
        onKeyDown={keys} onChange={(e) => { entering.current = false; setActive(-1); setFree(false); onChange({ city: e.target.value, country: '' }); }} /></label>
      {country && !free && <p className="hint">{country}</p>}
      {rows > 0 && <ul id="cities" ref={list} role="listbox" aria-label="Ciudades">
        {options.map((c, i) => <li key={`${c.city}|${c.country}`} id={`city-${i}`} role="option" aria-selected={i === at} onClick={() => pick(c)}><strong>{c.city}</strong><small>{[c.region !== c.city && c.region, c.country].filter(Boolean).join(', ')}</small></li>)}
        {!searching && <li id={`city-${options.length}`} role="option" aria-selected={at === options.length} onClick={() => setFree(true)}><span>No está: usar «{text}»</span></li>}
      </ul>}
      {open && searching && <p className="hint">Buscando…</p>}
      <p className="sr" role="status">{open && !searching ? (options.length ? plural(options.length, 'ciudad', 'ciudades') : 'Ninguna ciudad') : ''}</p>
      {free && <label>País<select value={country} onChange={(e) => onChange({ country: e.target.value })}><option value="">Elige uno</option>{[...new Set([...(country ? [country] : []), ...countries])].map((c) => <option key={c}>{c}</option>)}</select></label>}
    </div>
  );
}

/** Un campo de texto, porque el de números del navegador solo entiende la coma en algunos idiomas: en inglés, «12,5» era 125. Lo que no es un precio se queda escrito y no deja guardar. */
function Price({ value, wrong, onChange }: { value: number | null; wrong?: string; onChange: (price: number | null, wrong?: string) => void }) {
  const [typed, setTyped] = useState(''), input = useRef<HTMLInputElement>(null);
  const text = wrong ?? (readPrice(typed) === value ? typed : writePrice(value)), bad = readPrice(text) === undefined;
  useEffect(() => input.current!.setCustomValidity(bad ? 'Escribe un precio de hasta 10.000 €, con dos decimales como mucho: 12,50' : ''));
  return <label>Precio por persona (€)<input ref={input} inputMode="decimal" enterKeyHint="done" autoComplete="off" maxLength={20} value={text} aria-invalid={bad} onChange={(e) => { const s = e.target.value, n = readPrice(s); setTyped(s); onChange(n ?? null, n === undefined ? s : undefined); }} /></label>;
}

/** Qué tipo de plato es: el automático, que cambia con el nombre y es el que usará el ranking, o el que se elija aquí, que se queda. Ocupa siempre lo mismo, diga lo que diga. */
function PlateType({ plate, proposal, onChange }: { plate: Plate; proposal: string[]; onChange: (p: Plate) => void }) {
  const type = chosen(plate) ?? '';
  const pick = (family: string) => { const { family: _, ...rest } = plate; onChange(family ? { ...rest, family } : rest); };
  return (
    <label className="plate-type">Tipo<select value={type} data-on={!!type} aria-label={`Tipo de plato: ${plate.name.trim() || 'Plato sin nombre'}`} onChange={(e) => pick(e.target.value)}>
      <option value="">{proposal.join(' y ') || NO_TYPE} (automático)</option>
      {[NO_TYPE, ...TYPES].map((t) => <option key={t}>{t}</option>)}
    </select></label>
  );
}

function PlateEditor({ plate, people, proposal, onChange }: { plate: Plate; people: Person[]; proposal: string[]; onChange: (p: Plate) => void }) {
  return (
    <fieldset className="plate-edit">
      <input className="plate-name" value={plate.name} maxLength={120} enterKeyHint="done" aria-label="Nombre del plato" onFocus={(e) => e.target.select()} onChange={(e) => onChange({ ...plate, name: e.target.value })} />
      <PlateType plate={plate} proposal={proposal} onChange={onChange} />
      {people.map((p) => {
        const skipped = plate.skipped.includes(p.id), n = plate.scores[p.id], what = `${plate.name.trim() || 'Plato sin nombre'}, ${p.name}`;
        const head = (seen = n) => (
          <div className="taster-head"><span>{p.name}</span>
            <button type="button" className="chip small" aria-pressed={skipped} aria-label={`No probó: ${what}`} onClick={() => onChange({ ...plate, skipped: skipped ? plate.skipped.filter((x) => x !== p.id) : [...plate.skipped, p.id] })}>No probó</button>
            <output className={seen === undefined || skipped ? 'none' : tone(seen)}>{skipped ? '–' : fmt(seen ?? DEFAULT_SCORE)}</output></div>
        );
        return (
          <div className="taster" key={p.id} data-skipped={skipped}>
            <Slider off={skipped} label={what} min={0} max={10} value={n ?? DEFAULT_SCORE} head={head} onChange={(x) => onChange({ ...plate, scores: { ...plate.scores, [p.id]: x } })} />
          </div>
        );
      })}
    </fieldset>
  );
}

/** Lo que otra cuenta dejó a medias en este móvil: sin preguntar, lo guardado quedaría a su nombre y sin subir. */
function Foreign({ draft }: { draft: Draft }) {
  const [busy, run] = useAction(), mine = canUpload(useStore(), draft);
  const edit = isEdit(get(), draft), name = (draft.original ?? draft.visit).restaurant.trim() || (edit ? 'una visita' : 'una visita sin nombre');
  return (
    <div className="rate">
      <header className="topbar"><button type="button" className="icon-btn" onClick={() => go('/', true)} aria-label="Salir"><Icon name="close" /></button></header>
      <h1>{draft.by ? `Borrador de ${draft.by.name}` : 'Borrador de otra cuenta'}</h1>
      <p>{draft.by ? `${draft.by.name} dejó a medias en este móvil ${edit ? 'la edición de ' : ''}` : `No se sabe con qué cuenta se dejó a medias en este móvil ${edit ? 'la edición de ' : ''}`}<strong>{name}</strong>. {draft.by ? 'Puede terminarlo cuando vuelva a entrar con su cuenta. ' : ''}{mine ? 'Si sigues tú, se guardará con la tuya.' : 'Con la tuya no se puede guardar.'}</p>
      <div className="actions">{mine && <button type="button" className="btn primary" disabled={busy} onClick={() => run(async () => { await claimDraft(); focusOn('.rate h1'); })}>Seguir con mi cuenta</button>}<button type="button" className="btn danger" onClick={() => { set({ draft: null }); go('/', true); }}>Descartar el borrador</button></div>
      <p className="hint">Solo cabe un borrador: para puntuar otro restaurante hay que terminar este o descartarlo. Descartado, no se puede recuperar.</p>
    </div>
  );
}

export function Rate({ data }: { data: GroupData }) {
  const s = useStore();
  const { draft } = s;
  const [leave, setLeave] = useState(false);
  const [untouched, setUntouched] = useState(0);
  const [adding, setAdding] = useState({ id: '', name: '' }), typed = useRef(adding);
  typed.current = adding;
  // Lo que se escribe aquí y salir de la pantalla no pasan por `set`, que es donde se quita un aviso que ya no es verdad.
  useEffect(() => { const look = () => { if (get().toast) set({}); }; look(); return look; }, [adding]);
  const [busy, run] = useAction();
  const heading = useRef<HTMLHeadingElement>(null), form = useRef<HTMLFormElement>(null);
  const step = draft?.step ?? 0;
  /** Quién se puede elegir, siempre en el mismo sitio: quien llega después va detrás, y a quien se quita se le deja, para no elegir a otro sin querer. */
  const seats = useRef<string[]>([]);
  useEffect(() => { form.current?.style.removeProperty('min-height'); scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, [step]);
  // Las demás visitas al sitio. La misma lista mientras no cambien, para no volver a repartir sus platos (`automatic`).
  const at = draft && placeKey(draft.visit), others = useMemo(() => data.visits.filter((x) => x.id !== draft?.visit.id && placeKey(x) === at), [data.visits, draft?.visit.id, at]);
  // La visita ha cambiado desde que se empezó a editar: sin nada escrito se abre la actual; si no, se pregunta.
  const newer = draft && isEdit(s, draft) ? data.visits.find((x) => x.id === draft.visit.id && x.version > draft.baseVersion) : undefined;
  const reopen = newer && unchanged(draft!), same = newer && !reopen && sameAsBefore(draft!, newer);
  // Está en el grupo en el servidor o aquí, sin subir. Si no, la han borrado: no se podría guardar.
  const gone = !!draft && draft.baseVersion > 0 && !!s.data[draft.gid] && !foreign(s, draft) && !data.visits.some((x) => x.id === draft.visit.id);
  // Aparece solo, quizá bajo un dedo que iba a otra cosa: sus botones esperan un poco.
  const asks = gone || (!!newer && !reopen && !same), [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(asks), asks ? 500 : 0); return () => clearTimeout(t); }, [asks]);
  const restart = () => set((s) => (newer && s.draft?.visit.id === newer.id ? { draft: { ...editDraft(s.draft.gid, newer, s.draft.step), by: s.draft.by } } : {}));
  useEffect(() => { if (reopen) restart(); else if (same) set((s) => (s.draft?.visit.id === newer.id ? { draft: { ...s.draft, baseVersion: newer.version } } : {})); }, [reopen, same]);
  // El «atrás» del móvil es el «Atrás» del formulario. Desde el primer paso sale, y el borrador se queda.
  const back = useRef(() => {});
  useBack(draft && step > 0 && !foreign(s, draft) ? () => back.current() : undefined);
  if (!draft) return null;
  if (foreign(s, draft)) return <Foreign draft={draft} />;

  const v = draft.visit;
  // Sobre el borrador más reciente, y solo si sigue siendo este: otra pestaña puede haberlo cambiado.
  const change = (f: (d: Draft) => Partial<Draft>) => set((s) => (s.draft?.visit.id === v.id ? { draft: { ...s.draft, ...f(s.draft) } } : {}));
  const patch = (p: Partial<VisitInput> | ((v: VisitInput) => Partial<VisitInput>)) => change((d) => ({ visit: { ...d.visit, ...(typeof p === 'function' ? p(d.visit) : p) } }));
  /** Cambia cuántos platos hay. La página no encoge por encima de lo que se ve: al recolocarse, el siguiente toque caería en otra cosa. */
  const rework = (f: (w: Work) => Work) => { const e = form.current!; e.style.minHeight = `${scrollY + innerHeight - e.offsetTop}px`; change(f); };
  const person = (id: string) => personIn(data, id);
  const name = (id: string) => person(id).name;
  const table = v.diners.map(person).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const edit = isEdit(s, draft), was = draft.original ?? v, detail = `/visita/${draft.gid}/${v.id}`;
  const known = places(data.visits);
  for (const id of [...data.people.filter((p) => p.active || v.diners.includes(p.id)).map((p) => p.id), ...v.diners]) if (!seats.current.includes(id)) seats.current.push(id);

  /** Al terminar de escribir un restaurante ya conocido, rellena lo que siga vacío. Hacerlo antes confundiría «Casa Paco» con «Casa». */
  const complete = () => patch((d) => {
    const hit = known.find((p) => norm(p.latest.restaurant) === norm(d.restaurant))?.latest;
    return hit ? { ...(!d.category && { category: hit.category }), ...(!d.city.trim() && { city: hit.city, country: hit.country }) } : {};
  });

  const move = (to: number) => {
    const v = get().draft?.visit ?? draft.visit;
    const lack = to > step && lacks(v, step, adding.name);
    // Se quita al corregirlo, al cambiar de paso o al salir.
    if (lack) return toast(lack, ({ draft: d }) => d?.visit.id !== v.id || d.step !== step || location.pathname !== '/puntuar' || lacks(d.visit, step, typed.current.name) !== lack);
    change((d) => ({ visit: { ...d.visit, mains: d.visit.mainShared ? (d.visit.mains.length ? d.visit.mains : [newPlate('Principal 1')]) : individual(d.visit, name) }, step: to }));
  };
  back.current = () => move(step - 1);
  const fill = (): [VisitInput, number] => {
    const w = finished(v, name);
    let n = 0;
    const plate = (p: Plate): Plate => {
      const scores = { ...p.scores };
      for (const d of p.dinerId ? [p.dinerId] : v.diners) if (scores[d] === undefined && !p.skipped.includes(d)) { scores[d] = DEFAULT_SCORE; n++; }
      return { ...p, scores };
    };
    return [{ ...w, starters: w.starters.map(plate), mains: w.mains.map(plate), desserts: w.desserts.map(plate) }, n];
  };
  const save = (force = false) => {
    const [visit, n] = fill();
    if (n && !force) return setUntouched(n);
    if (!edit) set({ reveal: visit.id });
    // Guardar sin haber cambiado nada no sube nada: sin red, podría acabar en un conflicto que no lo es.
    if (unchanged({ ...draft, visit }) && !s.pending.some((p) => p.visit.id === v.id)) set({ draft: null });
    else saveVisit(draft.gid, visit, draft.baseVersion);
    go(detail, true);
  };
  const advance = () => {
    if (!form.current!.reportValidity()) return;
    // Se cierra el teclado antes: si el botón desaparece con el foco dentro, algunos móviles dejan la página encogida.
    (document.activeElement as HTMLElement | null)?.blur();
    step < 5 ? move(step + 1) : save();
  };
  /** Al enviar se suelta el foco, así que el diálogo no sabe a qué botón devolverlo. */
  const review = () => { setUntouched(0); focusOn('.rate-foot .primary'); };
  const add = () => run(async () => {
    await addPerson(draft.gid, adding);
    // Con red lenta puede haberse borrado el nombre: queda en el grupo, pero no se sienta a quien ya no se quería. Quien sí, llega con su principal: puede que ya se esté en otro paso.
    if (typed.current.name.trim()) patch((d) => { const v = { ...d, diners: [...d.diners.filter((x) => x !== adding.id), adding.id] }; return { diners: v.diners, ...(!v.mainShared && { mains: individual(v, (id) => (id === adding.id ? adding.name.trim() : name(id))) }) }; });
    // Puede que ya se esté escribiendo el siguiente.
    setAdding((now) => (now.id === adding.id ? { id: '', name: '' } : now));
  }, shows(draft.gid, ({ people }) => people.some((p) => p.id === adding.id)));
  /** Si no se ha escrito ni cambiado nada no queda borrador, así que no hay nada que preguntar. */
  const exit = () => { if (openDraft(s)) return setLeave(true); set({ draft: null }); go(edit ? detail : '/', true); };

  const done = finished(v, name);
  const course = (key: Course, label: string, yes: string, no: string) => (
    <>
      <Segmented label={label} value={v[key].length > 0} options={[[true, yes], [false, no]]} onChange={(on) => rework((w) => toggleCourse(w, key, on, label))} />
      <p className="hint">Peso en la nota: {weights(v.starters.length > 0, v.desserts.length > 0)}.</p>
      {v[key].length > 0 && <Stepper label="Platos" value={v[key].length} onChange={(n) => rework((w) => resize(w, key, n, label))} />}
      {v[key].map((p) => <PlateEditor key={p.id} plate={p} people={table} proposal={automatic(others, done, p, key === 'starters' ? 'starter' : 'dessert')} onChange={(np) => patch((d) => ({ [key]: d[key].map((x) => (x.id === np.id ? np : x)) }))} />)}
    </>
  );
  const setMain = (np: Plate) => patch((d) => ({ mains: d.mains.map((x) => (x.id === np.id ? np : x)) }));
  const adjust = (id: string, k: 'service' | 'price', n: number) => patch((d) => ({ adjustments: { ...d.adjustments, [id]: { service: 0, price: 0, ...d.adjustments[id], [k]: n } } }));

  return (
    // Sin botón de envío, «Intro» no puede avanzar ni guardar desde un campo, lo mande como lo mande cada teclado: solo cierra el teclado.
    <form ref={form} className="rate" onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Enter' && !e.defaultPrevented && !e.nativeEvent.isComposing && (e.target as Element).matches('input:not([type=range])')) (e.target as HTMLElement).blur(); }}>
      <header className="topbar"><button type="button" className="icon-btn" onClick={exit} aria-label="Salir"><Icon name="close" /></button><span className="where">{data.group.name}</span></header>
      {edit && <p className="editing">Editas <strong>{was.restaurant}</strong>, del {fmtDate(was.visitedAt)}</p>}
      <ol className="steps" aria-label="Pasos">{STEPS.map((t, i) => <li key={t} data-done={i <= step} aria-current={i === step ? 'step' : undefined}><span className="sr">{t}</span></li>)}</ol>
      <h1 ref={heading} tabIndex={-1}>{STEPS[step]}</h1>

      {step === 0 && <>
        <label>Nombre<input value={v.restaurant} maxLength={120} list="known" autoComplete="off" enterKeyHint="done" onChange={(e) => patch({ restaurant: e.target.value })} onBlur={complete} /></label>
        <datalist id="known">{known.map((p) => <option key={p.key} value={p.latest.restaurant}>{p.latest.city}</option>)}</datalist>
        <label>Cocina<select value={v.category} onChange={(e) => patch({ category: e.target.value })}><option value="">Elige una</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <CityField city={v.city} country={v.country} known={known.map((p) => ({ city: p.latest.city, country: p.latest.country, region: '' }))} onChange={patch} />
        <label>Fecha<input type="date" required key={draft.baseVersion} defaultValue={isoDay(v.visitedAt)} min="1970-01-02" max={isoDay(Date.now())} onChange={(e) => { if (e.target.value && e.target.validity.valid && e.target.value !== isoDay(v.visitedAt)) patch({ visitedAt: new Date(`${e.target.value}T14:00`).getTime() }); }} /></label>
      </>}

      {step === 1 && <>
        <p className="hint">{v.diners.length ? plural(v.diners.length, 'comensal', 'comensales') : '¿Quién ha comido?'}</p>
        <div className="chips">{seats.current.map(person).map((p) => {
          const on = v.diners.includes(p.id);
          return <button type="button" className="chip" key={p.id} aria-pressed={on} disabled={!on && !data.people.some((x) => x.id === p.id)} onClick={() => patch((d) => ({ diners: on ? d.diners.filter((x) => x !== p.id) : [...d.diners.filter((x) => x !== p.id), p.id] }))}>{on && <Icon name="check" />}{p.name}</button>;
        })}</div>
        <div className="inline"><label>¿Falta alguien?<input value={adding.name} maxLength={60} placeholder="Nombre" onChange={(e) => setAdding({ id: uid(), name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && adding.name.trim()) { e.preventDefault(); void add(); } }} /></label><button type="button" className="btn" disabled={busy || !adding.name.trim()} onClick={add}>Añadir</button></div>
      </>}

      {step === 2 && course('starters', 'Entrante', 'Con entrantes', 'Sin entrantes')}
      {step === 3 && <>
        <Segmented label="Tipo de principales" value={v.mainShared} options={[[false, 'Uno cada uno'], [true, 'Para compartir']]} onChange={(shared) => rework((w) => switchMains(w, shared, name))} />
        {v.mainShared && <Stepper label="Platos" value={v.mains.length} onChange={(n) => rework((w) => resize(w, 'mains', n, 'Principal'))} />}
        {(v.mainShared ? v.mains : table.flatMap((p) => v.mains.find((m) => m.dinerId === p.id) ?? [])).map((p) => <PlateEditor key={p.id} plate={p} people={p.dinerId ? table.filter((x) => x.id === p.dinerId) : table} proposal={automatic(others, done, p, 'main')} onChange={setMain} />)}
      </>}
      {step === 4 && course('desserts', 'Postre', 'Con postre', 'Sin postre')}
      {step === 5 && <>
        {([['service', 'Servicio', SERVICE_MAX], ['price', 'Precio', PRICE_MAX]] as const).map(([k, title, max]) => (
          <fieldset className="plate-edit" key={k}><legend>{title}</legend><p className="hint">Suma o resta hasta {fmt(max)} puntos.</p>
            {table.map((p) => { const n = v.adjustments[p.id]?.[k] ?? 0; return <div className="taster" key={p.id}><Slider label={`${title}, ${p.name}`} min={-max} max={max} value={n} format={fmtDelta} head={(seen = n) => <div className="taster-head"><span>{p.name}</span><output className={seen > 0 ? 'top' : seen < 0 ? 'bad' : 'none'}>{fmtDelta(seen)}</output></div>} onChange={(x) => adjust(p.id, k, x)} /></div>; })}
          </fieldset>
        ))}
        <Price value={v.pricePerPerson} wrong={draft.price} onChange={(pricePerPerson, price) => change((d) => ({ visit: { ...d.visit, pricePerPerson }, price }))} />
        <label>Comentario<textarea rows={4} maxLength={4000} value={v.note} placeholder="Lo mejor, lo peor, si volveríais…" onChange={(e) => patch({ note: e.target.value })} /></label>
      </>}

      <footer className="rate-foot">
        {/* Botones nuevos en cada paso: el segundo toque de un doble toque no pulsa los del siguiente (src/taps.ts). */}
        {step > 0 && <button type="button" className="btn" key={`atras-${step}`} onClick={() => move(step - 1)}>Atrás</button>}
        <button type="button" className="btn primary" key={step} onClick={advance}>{step < 5 ? 'Siguiente' : edit ? 'Guardar cambios' : 'Descubrir la nota'}</button>
      </footer>

      {leave && <Sheet title="¿Salir sin guardar?" onClose={() => setLeave(false)}><p>Puedes dejar el borrador en este móvil y seguir luego.</p><div className="actions"><button type="button" className="btn primary" onClick={() => go('/', true)}>Dejar en borrador</button><button type="button" className="btn danger" onClick={() => { set({ draft: null }); go('/', true); }}>Descartar</button></div></Sheet>}
      {newer && asks && <Sheet title="Esta visita ha cambiado" onClose={() => go(detail, true)}><p>Se ha guardado otra versión después de que empezaras a editarla. Si guardas tus cambios, la sustituirán. Si editas la versión actual, los perderás.</p><div className="actions"><button type="button" className="btn primary" disabled={!ready} onClick={restart}>Editar la versión actual</button><button type="button" className="btn danger" disabled={!ready} onClick={() => change(() => ({ baseVersion: newer.version, original: editDraft(draft.gid, newer).visit }))}>Seguir con mis cambios</button></div></Sheet>}
      {gone && <Sheet title="Esta visita ya no está" onClose={() => go('/', true)}><p>La han borrado del grupo. Mientras siga en la papelera no se pueden guardar cambios en ella.</p><div className="actions">{unchanged(draft)
        ? <button type="button" className="btn primary" disabled={!ready} onClick={() => { set({ draft: null }); go('/', true); }}>Salir</button>
        : <><button type="button" className="btn primary" disabled={!ready} onClick={() => go('/', true)}>Dejar en borrador</button><button type="button" className="btn danger" disabled={!ready} onClick={() => { set({ draft: null }); go('/', true); }}>Descartar mis cambios</button></>}</div></Sheet>}
      {untouched > 0 && <Sheet title={`${plural(untouched, 'nota')} sin tocar`} onClose={review}><p>Contarán como un 5. Si alguien no comió un plato, marca «No probó».</p><div className="actions"><button type="button" className="btn primary" onClick={() => save(true)}>Guardar así</button><button type="button" className="btn" onClick={review}>Revisar</button></div></Sheet>}
    </form>
  );
}
