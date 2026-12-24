/** v0.34 «Mi jugador»: creación, inicio, portada, mejoras, contratos y vida fuera de la pista. */
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ATTRS, type AttrKey, type Pos, POSITIONS, POS_LABEL } from '../core/attributes';
import { BLOCK_ATTRS, BLOCK_KEYS, BUILDS, BUILD_POINTS, type BuildKey, HEIGHTS, TALENTS, type TalentKey, buildAttrs, upgradeCost } from '../core/mybuild';
import { AGENTS, type AgentKey, GOODS } from '../core/mydata';
import type { CareerView, Offer } from '../core/myplayer';
import { type BlockKey, blockScore, gradeOf } from '../core/profile';
import { COUNTRY_LABEL } from '../core/names';
import { call, cancelLoad, setProgressListener } from '../db/client';
import type { LoadProgress } from '../db/protocol';
import { Face } from './Face';
import { ActionsEditor } from './actions';
import { applyLook, clubAccent } from './look';
import { HistCard, ProfileStrip } from './profile';
import { type Nav, Loading, Tabs, Toast, f1, notifyChange, seasonLabel, useChangeTick, useData, useSticky } from './kit';
import { eur } from './market';
import { ovrClass } from './screens';
import { SubNav } from './shell';
import { MatchScreen } from './mymatch';
import { TendencyEditor } from './tactics';

type Res = { ok: boolean; message: string };
export const BLOCK_LABEL: Record<BlockKey, string> = { tiro: 'Tiro', crea: 'Creación', dentro: 'Juego interior', def: 'Defensa', fis: 'Físico', men: 'Cabeza' };
const LABEL = Object.fromEntries(ATTRS.map((a) => [a.key, a.label])) as Record<AttrKey, string>;
const cls = (v: number) => (v >= 80 ? 'a4' : v >= 65 ? 'a3' : v >= 50 ? 'a2' : v >= 35 ? 'a1' : 'a0');
const meters = (cm: number) => `${(cm / 100).toFixed(2).replace('.', ',')} m`;
const dec = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1).replace('.', ','));
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/* ───────────── Crear ───────────── */

const COUNTRIES = Object.entries(COUNTRY_LABEL).filter(([k]) => /^[A-Z]{2}$/.test(k) && k !== 'UE').sort((a, b) => (a[0] === 'ES' ? -1 : b[0] === 'ES' ? 1 : a[1].localeCompare(b[1], 'es')));

export function CareerCreate({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', nationality: 'ES', age: 16 as 16 | 17, hand: 'R' as 'R' | 'L', pos: 'SG' as Pos, pos2: '' as Pos | '', height: HEIGHTS.SG[2], wingspan: HEIGHTS.SG[2] + 6, build: 'anotador' as BuildKey, talent: 'gran' as TalentKey });
  const [pts, setPts] = useState<Partial<Record<BlockKey, number>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const setPos = (pos: Pos) => {
    const h = HEIGHTS[pos][2];
    up({ pos, height: h, wingspan: h + 6, pos2: f.pos2 === pos ? '' : f.pos2, build: BUILDS.find((b) => b.key === f.build)?.pos.includes(pos) ? f.build : BUILDS.find((b) => b.pos.includes(pos))!.key });
  };
  const used = BLOCK_KEYS.reduce((s, k) => s + (pts[k] ?? 0), 0);
  const left = BUILD_POINTS - used;
  const t = TALENTS[f.talent];
  const ovr = t.ovr[f.age - 16]!;
  const attrs = useMemo(() => buildAttrs({ pos: f.pos, height: f.height, wingspan: f.wingspan, build: f.build, points: pts, target: ovr }), [f, pts, ovr]);
  const best = [...ATTRS].filter((a) => a.group !== 'men').sort((a, b) => attrs[b.key] - attrs[a.key]).slice(0, 4);
  const go = async () => {
    setBusy(true); setErr(null);
    try { await call('careerCreate', { ...f, pos2: f.pos2 || null, points: pts }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="mkplayer">
      <h1>Crea tu jugador</h1>
      <div className="mkbar" aria-live="polite">
        <div className="keyline"><b className={`ovr big ${ovrClass(ovr)}`}>{ovr}</b><span className="muted small">potencial ~{t.pot} · {f.age} años · {meters(f.height)}</span></div>
        <div className="grades">{BLOCK_KEYS.map((k) => { const v = blockScore(attrs, k); return <span key={k}><b className={`gr ${cls(v)}`}>{gradeOf(v)}</b><small>{BLOCK_LABEL[k]}</small></span>; })}</div>
      </div>
      <section>
        <h3>Quién es</h3>
        <label className="field">Nombre y apellido <input value={f.name} maxLength={32} onChange={(e) => up({ name: e.target.value })} placeholder="Como saldrá en la camiseta" /></label>
        <label className="field">País <select value={f.nationality} onChange={(e) => up({ nationality: e.target.value })}>{COUNTRIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <div className="slot"><span>Edad</span><Tabs<string> small value={String(f.age)} onChange={(v) => up({ age: Number(v) as 16 | 17 })} options={[['16', '16 años'], ['17', '17 años']]} /></div>
        <div className="slot"><span>Mano</span><Tabs<'R' | 'L'> small value={f.hand} onChange={(v) => up({ hand: v })} options={[['R', 'Diestro'], ['L', 'Zurdo']]} /></div>
      </section>
      <section>
        <h3>Puesto y cuerpo</h3>
        <Tabs<Pos> small value={f.pos} onChange={setPos} options={POSITIONS.map((p) => [p, POS_LABEL[p]])} />
        <label className="field">Segundo puesto <select value={f.pos2} onChange={(e) => up({ pos2: e.target.value as Pos | '' })}><option value="">Ninguno</option>{POSITIONS.filter((p) => Math.abs(POSITIONS.indexOf(p) - POSITIONS.indexOf(f.pos)) === 1).map((p) => <option key={p} value={p}>{POS_LABEL[p]}</option>)}</select></label>
        <label className="rng">Altura de mayor <b>{meters(f.height)}</b><input type="range" min={HEIGHTS[f.pos][0]} max={HEIGHTS[f.pos][1]} value={f.height} onChange={(e) => { const h = Number(e.target.value); up({ height: h, wingspan: h + (f.wingspan - f.height) }); }} /></label>
        <label className="rng">Envergadura <b>{meters(f.wingspan)}</b><input type="range" min={f.height - 3} max={f.height + 16} value={f.wingspan} onChange={(e) => up({ wingspan: Number(e.target.value) })} /></label>
        <p className="muted small">Más alto y largo: más tapones y rebotes, menos velocidad y bote.</p>
      </section>
      <section>
        <h3>Estilo de juego</h3>
        <div className="opts">{BUILDS.filter((b) => b.pos.includes(f.pos)).map((b) => <button key={b.key} className={f.build === b.key ? 'on' : ''} aria-pressed={f.build === b.key} onClick={() => up({ build: b.key })}>{b.label}<small>{b.hint}</small></button>)}</div>
      </section>
      <section>
        <h3>Reparte tus puntos <span className={left ? 'warn' : 'muted'}>· {left === 1 ? 'queda 1' : `quedan ${left}`}</span></h3>
        <p className="small">Puedes quitar de un bloque para cargar otro (hasta −4). La media de salida no cambia: esto decide cómo juega.</p>
        <ul className="plain blockpts">
          {BLOCK_KEYS.map((k) => (
            <li key={k}><span>{BLOCK_LABEL[k]}</span>
              <span className="stepper"><button className="sec" aria-label={`Quitar de ${BLOCK_LABEL[k]}`} disabled={(pts[k] ?? 0) <= -4} onClick={() => setPts({ ...pts, [k]: (pts[k] ?? 0) - 1 })}>−</button><b>{(pts[k] ?? 0) > 0 ? '+' : ''}{pts[k] ?? 0}</b><button className="sec" aria-label={`Añadir a ${BLOCK_LABEL[k]}`} disabled={left <= 0 || (pts[k] ?? 0) >= 8} onClick={() => setPts({ ...pts, [k]: (pts[k] ?? 0) + 1 })}>+</button></span>
            </li>
          ))}
        </ul>
        <p className="small">Lo mejor que tendrá: {best.map((a) => `${LABEL[a.key].toLowerCase()} ${attrs[a.key]}`).join(', ')}.</p>
      </section>
      <section>
        <h3>De dónde sale</h3>
        <div className="opts">{(Object.keys(TALENTS) as TalentKey[]).map((k) => <button key={k} className={f.talent === k ? 'on' : ''} aria-pressed={f.talent === k} onClick={() => up({ talent: k })}>{TALENTS[k].label}<small>Media {TALENTS[k].ovr[f.age - 16]}, potencial ~{TALENTS[k].pot}. {TALENTS[k].hint}</small></button>)}</div>
      </section>
      {err && <p className="error">{err}</p>}
      <div className="row"><button disabled={busy || f.name.trim().length < 3 || left !== 0} onClick={() => void go()}>{busy ? 'Un momento…' : left !== 0 ? `Reparte ${left} ${left === 1 ? 'punto' : 'puntos'} más` : 'Crear y ver quién te quiere'}</button></div>
    </main>
  );
}

/* ───────────── Dónde empieza ───────────── */

function OfferCard({ o, advised, children }: { o: Offer; advised?: boolean; children: ReactNode }) {
  return (
    <li className={`offcard ${advised ? 'adv' : ''}`}>
      <div className="offtop"><div><b>{o.name}</b><small className="muted">{o.compName}{o.level ? ` · media ${Math.round(o.level)}` : ''}</small></div>{o.tag && <span className="chip">{o.tag}</span>}</div>
      <div className="offnums">
        <span><b>{o.role}</b><small>{o.kind === 'instituto' || o.kind === 'cantera' ? 'papel' : `${o.rank}.º del equipo`}</small></span>
        <span><b>{o.minutes}</b><small>min/partido</small></span>
        <span><b>{o.kind === 'club' ? eur(o.salary) : '—'}</b><small>{o.kind === 'club' ? `× ${o.years} ${o.years === 1 ? 'año' : 'años'}` : o.kind === 'ncaa' ? 'beca' : 'sin sueldo'}</small></span>
      </div>
      {o.why && <p className="small">{o.why}</p>}
      {advised && <p className="small good">Es la que elegiría tu agente.</p>}
      <div className="row">{children}</div>
    </li>
  );
}
type ChoiceKind = 'cantera' | 'feb' | 'acb' | 'ncaa' | 'instituto';
const PATHS: [ChoiceKind, string, string][] = [
  ['cantera', 'Cantera', 'Júniors y vinculado: minutos asegurados y el primer equipo cerca'],
  ['feb', 'Primera FEB', 'Profesional ya, contra hombres. Tú decides si estás listo'],
  ['acb', 'Primer equipo ACB', 'Lo más alto en España; al principio casi no jugarás'],
  ['ncaa', 'NCAA', 'Universidad en Estados Unidos: escaparate del draft'],
  ['instituto', 'Instituto en EE. UU.', 'Un año o dos para hacerte un nombre antes de la NCAA'],
];
function CareerStart({ v, onDone }: { v: CareerView; onDone: () => void }) {
  const [mode, setMode] = useState<'ofertas' | 'yo'>('ofertas');
  const [kind, setKind] = useState<ChoiceKind>('cantera');
  const { data } = useData<Offer[]>('careerChoices', { kind }, [kind]);
  const [busy, setBusy] = useState(false);
  const start = async (offer: Offer) => { setBusy(true); try { await call('careerStart', { offer }); notifyChange(); onDone(); } finally { setBusy(false); } };
  return (
    <div>
      <h1>¿Dónde empieza {v.name.split(' ')[0]}?</h1>
      <Tabs<'ofertas' | 'yo'> value={mode} onChange={setMode} options={[['ofertas', `Te quieren (${v.offers.length})`], ['yo', 'Lo elijo yo']]} />
      {mode === 'ofertas' ? (
        <>
          <p className="small">Estos son los que han llamado a casa. No hay una buena y las demás malas: jugar mucho hace crecer; un sitio grande abre puertas.</p>
          <ul className="plain offlist">{v.offers.map((o) => <OfferCard key={o.id} o={o}><button disabled={busy} onClick={() => void start(o)}>Empezar aquí</button></OfferCard>)}</ul>
        </>
      ) : (
        <>
          <div className="opts">{PATHS.map(([k, l, h]) => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}<small>{h}</small></button>)}</div>
          {data ? <ul className="plain offlist">{data.map((o) => <OfferCard key={o.id} o={o}><button className="sec" disabled={busy} onClick={() => void start(o)}>Empezar aquí</button></OfferCard>)}</ul> : <Loading />}
        </>
      )}
    </div>
  );
}

/* ───────────── Portada ───────────── */

const METERS: [keyof CareerView['meters'], string, string][] = [
  ['trust', 'Entrenador', 'Su confianza te da o te quita minutos'], ['mates', 'Vestuario', 'Empuja tu moral'], ['morale', 'Moral', 'Rindes más o menos'], ['energy', 'Energía', 'Cansado rindes peor y te lesionas más'], ['fame', 'Fama', 'Patrocinios y ofertas'],
];
function Meters({ v }: { v: CareerView }) {
  return <div className="meters">{METERS.map(([k, l, h]) => <div key={k} title={h}><span>{l}</span><i><em className={cls(v.meters[k])} style={{ width: `${v.meters[k]}%` }} /></i><b>{v.meters[k]}</b></div>)}</div>;
}
function Story({ v, reload }: { v: CareerView; reload: () => void }) {
  if (!v.story) return null;
  return <section className="story"><h3>{v.story.title}</h3>{v.story.lines.map((l, i) => <p key={i}>{l}</p>)}<button onClick={async () => { await call('careerStorySeen'); reload(); }}>Seguir</button></section>;
}
function EventCard({ v, reload, onResult }: { v: CareerView; reload: () => void; onResult: (r: { title: string; text: string }) => void }) {
  const [busy, setBusy] = useState(false);
  if (!v.event) return null;
  return (
    <section className="story">
      <h3>{v.event.title}</h3>
      <p>{v.event.text}</p>
      <div className="choices">{v.event.options.map((o, i) => <button key={i} className="sec" disabled={busy} onClick={async () => { setBusy(true); try { onResult(await call('careerDecide', { option: i })); reload(); } finally { setBusy(false); } }}>{o.label}<small className="fxline">{o.fx}</small><small>{o.hint}{o.risk ? ` · ${o.risk} % de que salga mal` : ''}</small></button>)}</div>
    </section>
  );
}
function useAct(reload: () => void) {
  const [msg, setMsg] = useState<Res | null>(null);
  const run = async (op: string, args?: Record<string, unknown>) => { try { const r = await call<Res>(op, args); setMsg(r); reload(); notifyChange(); return r; } catch (e) { setMsg({ ok: false, message: (e as Error).message }); return null; } };
  return { msg, run };
}

function OffersPanel({ v, reload }: { v: CareerView; reload: () => void }) {
  const { msg, run } = useAct(reload);
  if (!v.offers.length) return msg ? <Toast text={msg.message} ok={msg.ok} /> : null;
  return (
    <section>
      <h3>{v.offersNow ? 'Tienes que decidir' : `Ofertas para ${seasonLabel(v.season + 1)}`}</h3>
      <p className="small">{v.advice.text}</p>
      <Toast text={msg?.message} ok={msg?.ok} />
      <ul className="plain offlist">
        {v.offers.map((o) => {
          const on = !!v.nextPlace && v.nextPlace.club === o.club && v.nextPlace.kind === o.kind && v.nextPlace.name === o.name;
          return (
            <OfferCard key={o.id} o={o} advised={v.advice.id === o.id}>
              <button className={on ? 'sec on' : ''} onClick={() => void run('careerAccept', { id: o.id })}>{on ? 'Elegida' : o.now ? 'Aceptar' : 'Elegir'}</button>
              {o.kind === 'club' && !o.haggled && !o.loan && <button className="sec" onClick={() => void run('careerHaggle', { id: o.id })}>Pedir más</button>}
              {o.haggled && <small className="muted">Ya has negociado</small>}
            </OfferCard>
          );
        })}
      </ul>
      {v.offersNow && <div className="row"><button className="sec" onClick={() => void run('careerReject')}>Quedarme como estoy</button></div>}
    </section>
  );
}
function DraftPanel({ v, reload }: { v: CareerView; reload: () => void }) {
  const { msg, run } = useAct(reload);
  const d = v.draft;
  if (!d.can || !d.stock) return null;
  return (
    <section>
      <h3>Draft de la NBA</h3>
      <p>Los ojeadores te sitúan {d.stock.from > 60 ? 'fuera de las 60 elecciones' : `entre el ${d.stock.from} y el ${Math.min(60, d.stock.to)}`}{d.stock.from <= 14 ? ', zona de lotería' : d.stock.from <= 30 ? ', primera ronda' : d.stock.from <= 60 ? ', segunda ronda' : ''}.</p>
      <label className="row tight"><input type="checkbox" checked={d.declared} onChange={(e) => void run('careerDraft', { declare: e.target.checked, firstOnly: d.firstOnly })} /> Presentarme este año (solo se puede una vez)</label>
      {d.declared && <label className="row tight"><input type="checkbox" checked={d.firstOnly} onChange={(e) => void run('careerDraft', { declare: true, firstOnly: e.target.checked })} /> Si salgo en segunda ronda, sigo con mi plan B{v.nextPlace ? ` (${v.nextPlace.name})` : ': elige una oferta abajo'}</label>}
      {d.declared && d.work < 3 && <button className="sec" onClick={() => void run('careerDraftWork')}>Preparar una prueba con una franquicia (6 puntos)</button>}
      <Toast text={msg?.message} ok={msg?.ok} />
    </section>
  );
}

export type Step = 'partido' | 'semana' | 'mes' | 'fin' | 'grande';
export interface CareerAdv { busy: boolean; progress: LoadProgress | null; err: string | null; note: string | null; go: (s: Step) => Promise<void>; season: () => Promise<void>; play: () => Promise<void> }
export function useCareerAdvance(onChanged: () => void): CareerAdv {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const running = useRef(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setErr(null); setNote(null); setProgress(null); setProgressListener(setProgress);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setProgressListener(null); running.current = false; setBusy(false); setProgress(null); notifyChange(); onChanged(); }
  };
  return { busy, progress, err, note, go: (step) => run(() => call('careerAdvance', { step })), season: () => run(() => call('careerSeason')), play: () => run(async () => { const r = await call<{ state: string }>('careerPlay'); if (r.state === 'jugado') setNote('Esta vez no has tenido minutos para decidir nada: el partido se ha jugado sin ti o casi. Gánate al entrenador o mejora para entrar en la rotación.'); }) };
}

function GameRow({ g, nav }: { g: CareerView['games'][number]; nav: Nav }) {
  return (
    <li className="tap" onClick={() => nav.game(g.id)}>
      <span className="muted">{day(g.date)}</span>
      <span>{g.home ? 'vs' : 'en'} {g.rival}<small className={g.win ? 'good' : 'bad'}> {g.win ? 'G' : 'P'} {g.score}</small></span>
      <span>{g.line ? <><b>{g.pts}</b> pts · {g.reb} r · {g.ast} a <small className="muted">{g.min}′</small></> : <span className="muted">No jugaste</span>}</span>
      {g.grade !== null ? <b className={`ovr ${g.grade >= 7.5 ? 'o4' : g.grade >= 6.3 ? 'o3' : g.grade >= 5.2 ? 'o2' : 'o1'}`}>{dec(g.grade)}</b> : <span />}
    </li>
  );
}

export function CareerHome({ v, adv, nav, reload }: { v: CareerView; adv: CareerAdv; nav: Nav; reload: () => void }) {
  const [res0, setRes0] = useState<{ title: string; text: string; at: string } | null>(null);
  // El resultado de la última decisión se quita solo al avanzar.
  const res = res0 && res0.at === v.date ? res0 : null;
  const setRes = (r: { title: string; text: string } | null) => setRes0(r && { ...r, at: v.date });
  const [tab, setTab] = useSticky<HomeTab>('mj.home', 'temporada');
  const { msg, run } = useAct(reload);
  if (v.start) return <CareerStart v={v} onDone={reload} />;
  if (v.ended) return <CareerEnd v={v} reload={reload} nav={nav} />;
  const summer = v.phase === 'fin';
  const wait = !!v.story || !!v.event || v.offersNow;
  const f = v.form;
  return (
    <div>
      {adv.err && <p className="error">{adv.err}</p>}
      {adv.note && <section className="story done"><p>{adv.note}</p></section>}
      <Story v={v} reload={reload} />
      {!v.story && <EventCard v={v} reload={reload} onResult={setRes} />}
      {res && !v.event && <section className="story done"><h3>{res.title}</h3><p>{res.text}</p><button className="link" onClick={() => setRes(null)}>Vale</button></section>}
      {!v.story && v.offersNow && <OffersPanel v={v} reload={reload} />}
      {v.match && !v.story && <MatchScreen onEnd={() => { reload(); notifyChange(); }} />}
      <section className="mjhero" style={{ '--pa': clubAccent(v.club?.colors ?? null) ?? '#3a4353' } as CSSProperties}>
        <Face id={v.pid} nationality={v.nationality} age={v.age} colors={v.club?.colors ?? null} size={104} />
        <div>
          <span className="muted tap" onClick={() => v.club && nav.club(v.club.id)}>{v.place.name}{v.club ? ` · ${v.place.kind === 'cantera' ? 'cantera' : v.club.compName}` : ''}</span>
          <h2>{v.name}</h2>
          <div className="mj-num">
            <div><b className={`ovr big ${ovrClass(v.ovr)}`}>{v.ovr}</b><small>techo ~{v.pot}</small></div>
            <div><b>{v.pos1}{v.pos2 ? `/${v.pos2}` : ''}</b><small>{v.age} años</small></div>
            <div><b>{v.legacy.value}</b><small>legado</small></div>
          </div>
          {v.role && <p className="small" style={{ margin: '8px 0 0' }}>{v.role.role} <span className="muted">· {v.role.rank}.º de la plantilla, ~{v.role.minutes} min</span></p>}
          {v.injury && <p className="small warn" style={{ margin: '6px 0 0' }}>Lesionado: {v.injury.text.toLowerCase()} ({v.injury.games} {v.injury.games === 1 ? 'partido' : 'partidos'}).</p>}
        </div>
      </section>
      {!summer && (
        <section className="nextgame">
          <div className="ng-t">
            {v.next?.big && <span className="big">{v.next.big}</span>}
            {v.next ? <><b>{v.next.home ? 'Contra' : 'En la pista de'} {v.next.rival}</b><span>{v.next.date ? day(v.next.date) : ''} · {v.next.comp}</span></>
              : <><b>{v.place.kind === 'cantera' ? 'Júniors y vinculado' : v.place.kind === 'instituto' ? 'Circuito de institutos' : 'Tu equipo ha terminado'}</b><span>{v.place.kind === 'club' || v.place.kind === 'ncaa' ? 'El resto del mundo sigue jugando.' : 'Un partido por semana.'}</span></>}
          </div>
          <div className="ps-act">
            <button disabled={adv.busy || wait || !!v.injury || (!v.next && v.place.kind !== 'cantera' && v.place.kind !== 'instituto')} onClick={() => void adv.play()}>{adv.busy ? 'Un momento…' : 'Jugar partido'}</button>
            <button className="sec" disabled={adv.busy || wait} onClick={() => void adv.go('partido')}>Simular</button>
            <div className="ps-skip" role="group" aria-label="Avanzar más">
              <span>Avanzar</span>
              {v.next && <button className="sec" disabled={adv.busy || wait} onClick={() => void adv.go('grande')}>Al próximo grande</button>}
              <button className="sec" disabled={adv.busy || wait} onClick={() => void adv.go('mes')}>Un mes</button>
              <button className="sec" disabled={adv.busy || wait} onClick={() => void adv.go('fin')}>Final</button>
            </div>
          </div>
          {v.playedByHand === 0 && <p className="small" style={{ padding: '0 14px 12px', margin: 0 }}>Al jugar decides tú las jugadas importantes: cambian el resultado, tus números y en qué mejoras.</p>}
        </section>
      )}
      {summer && (
        <>
          <DraftPanel v={v} reload={reload} />
          <section>
            <h3>El verano</h3>
            {v.bound && !v.nextPlace && <p>Tienes contrato con <b>{v.place.back?.name ?? v.place.name}</b> hasta {seasonLabel(v.place.back?.until ?? v.place.until)}.</p>}
            {v.nextPlace && <p>La temporada que viene: <b>{v.nextPlace.name}</b>{v.nextPlace.salary ? ` · ${eur(v.nextPlace.salary)}` : ''}.</p>}
            {!v.nextPlace && !v.bound && <p className="warn">Elige una oferta{v.draft.can ? ' o preséntate al draft' : ''} para poder empezar.</p>}
            <div className="row">
              <button disabled={adv.busy || (!v.nextPlace && !v.bound && !v.draft.declared)} onClick={() => void adv.season()}>{adv.busy ? 'Pasando el verano…' : `Empezar ${seasonLabel(v.season + 1)}`}</button>
              {v.canAsk && !v.nextPlace && <button className="sec" onClick={() => void run('careerAskOut', { how: 'traspaso' })}>Pedir salir</button>}
              {v.canRetire && <button className="sec" onClick={() => { if (confirm('¿Retirarte ahora? No hay vuelta atrás.')) void run('careerRetire'); }}>Retirarme</button>}
            </div>
            <Toast text={msg?.message} ok={msg?.ok} />
          </section>
          <OffersPanel v={v} reload={reload} />
        </>
      )}
      {v.sponsorOffer && <section className="card"><h3>{v.sponsorOffer.name} quiere patrocinarte</h3><p>{eur(v.sponsorOffer.perYear)} al año durante {v.sponsorOffer.years} {v.sponsorOffer.years === 1 ? 'temporada' : 'temporadas'}{v.sponsor ? `. Sustituye a ${v.sponsor.name} (${eur(v.sponsor.perYear)})` : ''}.</p><div className="row"><button onClick={async () => { await call('careerSponsor', { ok: true }); reload(); }}>Firmar</button><button className="sec" onClick={async () => { await call('careerSponsor', { ok: false }); reload(); }}>No, gracias</button></div></section>}
      {v.xp >= 3 && !v.auto && <button className="xpcta" onClick={() => nav.tab?.('squad')}><b>{dec(Math.floor(v.xp * 2) / 2)}</b> puntos de mejora sin gastar<span>Mejorar ›</span></button>}
      <SubNav<HomeTab> value={tab} onChange={setTab} options={[['temporada', 'Temporada', 'liga'], ['camino', 'Rival y meta', 'historia'], ['estado', 'Estado', 'perfil'], ['diario', 'Diario', 'prensa']]} />
      {tab === 'temporada' && <>
      <section>
        <h3>Temporada {seasonLabel(v.season)}</h3>
        {f ? <div className="kpis"><div><div className="kv">{f1(f.pts)}</div><div className="kk">PTS</div></div><div><div className="kv">{f1(f.reb)}</div><div className="kk">REB</div></div><div><div className="kv">{f1(f.ast)}</div><div className="kk">AST</div></div><div><div className="kv">{f1(f.min)}</div><div className="kk">MIN</div></div><div><div className="kv">{f1(f.stl)}</div><div className="kk">ROB</div></div><div><div className="kv">{f1(f.blk)}</div><div className="kk">TAP</div></div><div><div className="kv">{f.gp}</div><div className="kk">PJ</div></div><div><div className="kv">{f.grade === null ? '—' : f1(f.grade)}</div><div className="kk">NOTA</div></div></div> : <p className="muted">Todavía no has jugado.</p>}
        {v.games.length > 0 && <ul className="plain mygames">{v.games.map((g) => <GameRow key={g.id} g={g} nav={nav} />)}</ul>}
        {v.junior.length > 0 && <ul className="plain mygames">{v.junior.map((g, i) => <li key={i}><span className="muted">{day(g.date)}</span><span>{g.rival}<small className={g.win ? 'good' : 'bad'}> {g.win ? 'G' : 'P'}</small></span><span><b>{g.pts}</b> pts · {g.reb} r · {g.ast} a <small className="muted">{g.min}′</small></span><b className={`ovr ${g.grade >= 7.5 ? 'o4' : g.grade >= 6.3 ? 'o3' : g.grade >= 5.2 ? 'o2' : 'o1'}`}>{dec(g.grade)}</b></li>)}</ul>}
        {v.dnp >= 3 && <p className="small warn">Llevas {v.dnp} partidos seguidos sin jugar.</p>}
      </section>
      <section>
        <h3>Objetivos</h3>
        <ul className="plain goals">{v.goals.map((g) => <li key={g.key}><span>{g.label} <small className="muted">+{g.xp} puntos{g.money ? ` y ${eur(g.money)}` : ''}</small></span><b className={g.done || g.value + 0.049 >= g.target ? 'good' : ''}>{dec(g.value)} / {dec(g.target)}</b></li>)}</ul>
        {!summer && <p className="muted small">Los de promedio se miran al acabar la temporada, con 12 partidos o más.</p>}
      </section>
      </>}
      {tab === 'camino' && <Road v={v} nav={nav} reload={reload} />}
      {tab === 'estado' && <section><h3>Cómo estás</h3><Meters v={v} /><ul className="plain small">{METERS.map(([k, l, h]) => <li key={k}><b>{l}.</b> {h}.</li>)}</ul></section>}
      {tab === 'diario' && <>{!v.offers.length && <section><h3>Tu agente</h3><p>{v.advice.text}</p></section>}<section><h3>Últimas noticias</h3>{v.log.length ? <Diary v={v} n={12} /> : <p className="muted">Aún no hay nada que contar.</p>}</section></>}
    </div>
  );
}
type HomeTab = 'temporada' | 'camino' | 'estado' | 'diario';

/** v0.35: con quién te mides, qué persigues y qué vas dejando. */
function Road({ v, nav, reload }: { v: CareerView; nav: Nav; reload: () => void }) {
  const n = v.nemesis;
  const m = v.meta;
  const L = v.legacy;
  const [pick, setPick] = useState(false);
  const choose = async (key: string) => { await call('careerMeta', { key }); setPick(false); reload(); };
  return (
    <>
      {n && (
        <section>
          <h3>Tu rival de generación</h3>
          <div className="riv">
            <div><b>{v.name}</b><small>{v.club?.name ?? v.place.name}</small></div>
            <div className="rv">{n.w}–{n.l}<small>duelos</small></div>
            <div className="tap" onClick={() => nav.player(n.id)}><b>{n.name} ›</b><small>{n.club ?? (n.retired ? 'Instituto' : 'Sin equipo')}</small></div>
          </div>
          <div className="tbl"><table><thead><tr><th className="l">Esta temporada</th><th>Tú</th><th>{n.name.split(' ').slice(-1)[0]}</th></tr></thead><tbody>
            <tr><td className="l">Media</td><td><b>{v.ovr}</b></td><td>{n.ovr}</td></tr>
            {(['pts', 'reb', 'ast'] as const).map((k) => <tr key={k}><td className="l">{{ pts: 'Puntos', reb: 'Rebotes', ast: 'Asistencias' }[k]}</td><td>{n.mine ? f1(n.mine[k]) : v.form ? f1(v.form[k]) : '—'}</td><td>{n.line ? f1(n.line[k]) : '—'}</td></tr>)}
            <tr><td className="l">Legado</td><td><b className={n.ahead ? 'good' : ''}>{L.value}</b></td><td>{n.legacy}</td></tr>
          </tbody></table></div>
        </section>
      )}
      <section>
        <h3>Tu meta</h3>
        {m.current && !pick ? (
          <>
            <div className="legrow"><b>{m.current.label}</b><span>{String(m.current.v).replace('.', ',')} de {m.current.t} {m.current.unit}</span></div>
            <div className="pbar"><i style={{ width: `${Math.min(100, (100 * m.current.v) / m.current.t)}%` }} /></div>
            <p className="muted small">{m.current.hint}. Al cumplirla: 10 puntos de mejora y fama. <button className="link" onClick={() => setPick(true)}>Cambiar de meta</button></p>
          </>
        ) : (
          <><p>¿Qué quieres que se recuerde de ti?</p><div className="metas">{m.options.map((o) => <button key={o.key} onClick={() => void choose(o.key)}>{o.label}<small>{o.hint}</small></button>)}</div></>
        )}
        {m.done.length > 0 && <p className="small good">{m.done.map((x) => `${x.label} (${seasonLabel(x.season)})`).join(' · ')}</p>}
      </section>
      <section>
        <h3>Tu legado</h3>
        <div className="legrow"><b>{L.label}</b><span>{L.value} puntos</span></div>
        {L.next && <><div className="pbar"><i style={{ width: `${Math.max(2, (100 * (L.value - L.from)) / (L.to - L.from))}%` }} /></div><p className="muted small">Siguiente: {L.next.toLowerCase()}, con {L.to}. Suma cada temporada buena (más cuanto mejor es la liga), los premios y los títulos.</p></>}
      </section>
    </>
  );
}
function Diary({ v, n }: { v: CareerView; n: number }) {
  return <ul className="plain diary">{v.log.slice(0, n).map((l, i) => <li key={i}><span className="muted">{day(l.d)} {l.s !== v.season || Number(l.d.slice(0, 4)) !== v.season ? l.d.slice(0, 4) : ''}</span><span>{l.t}</span></li>)}</ul>;
}

/* ───────────── Mejorar ───────────── */

export function CareerPlayer({ v, nav, reload }: { v: CareerView; nav: Nav; reload: () => void }) {
  const [tab, setTab] = useSticky<'mejora' | 'perfil' | 'juego'>('mj.player', 'mejora');
  const [open, setOpen] = useSticky<BlockKey | null>('mj.block', 'tiro');
  const { msg, run } = useAct(reload);
  if (v.start) return <p className="muted">Primero elige dónde empieza tu carrera, en Inicio.</p>;
  const plan = (focus: string, load: string) => void run('careerPlan', { focus, load });
  return (
    <div>
      <SubNav<typeof tab> value={tab} onChange={setTab} options={[['mejora', 'Mejorar', 'mejora'], ['perfil', 'Perfil', 'perfil'], ['juego', 'Cómo juegas', 'juego']]} />
      {tab === 'mejora' && (
        <>
          <section>
            <div className="xphead"><div><b>{dec(Math.floor(v.xp * 10) / 10)}</b><small>puntos de mejora</small></div><div><b className={`ovr ${ovrClass(v.ovr)}`}>{v.ovr}</b><small>media (techo ~{v.pot})</small></div><button disabled={v.xp < 0.5 || !!v.ended} onClick={() => void run('careerSpendAuto')}>Repartir solo</button></div>
            <p className="small muted">Ganas unos {dec(v.xpWeek)} por semana: más con minutos, carga alta y equipo propio; menos con la edad y cerca de tu techo.</p>
            <label className="row tight small"><input type="checkbox" checked={v.auto} onChange={(e) => void run('careerAuto', { on: e.target.checked })} /> Repartirlos siempre solos, en lo que diga el plan</label>
            <Toast text={msg?.message} ok={msg?.ok} />
          </section>
          <section>
            <h3>Plan de trabajo</h3>
            <div className="slot"><span>Bloque</span><select value={v.focus} onChange={(e) => plan(e.target.value, v.load)} aria-label="Bloque que entrenas"><option value="todo">Todo por igual (+10 % de puntos)</option>{BLOCK_KEYS.map((k) => <option key={k} value={k}>{BLOCK_LABEL[k]} (cuesta la mitad)</option>)}</select></div>
            <div className="slot"><span>Carga</span><Tabs<string> small value={v.load} onChange={(l) => plan(v.focus, l)} options={[['suave', 'Suave'], ['normal', 'Normal'], ['duro', 'Dura']]} /></div>
            <p className="small muted">Suave: descansas y ganas un 30 % menos. Dura: un 35 % más, pero llegas cansado a los partidos.</p>
          </section>
          <div className="pblocks">
            {BLOCK_KEYS.map((k) => {
              const s = blockScore(v.attrs, k);
              const on = open === k;
              return (
                <div key={k} className={on ? 'on' : ''}>
                  <button className="pb" aria-expanded={on} onClick={() => setOpen(on ? null : k)}><b className={`gr ${cls(s)}`}>{gradeOf(s)}</b><span className="pbt"><b>{BLOCK_LABEL[k]}</b>{v.focus === k && <small className="good">Lo estás entrenando: mitad de precio</small>}</span><span className="pbv"><b>{s}</b></span></button>
                  {on && <div className="pbd">{BLOCK_ATTRS[k].map((a) => {
                    const val = v.attrs[a];
                    const cost = upgradeCost(val, v.focus === k);
                    return <div key={a} className="attr up"><span className="an">{LABEL[a]}</span><span className="ab"><span className={cls(val)} style={{ width: `${val}%` }} /></span><span className="av">{val}</span>{a === 'exp' ? <small className="muted">jugando</small> : <button className="sec" disabled={v.xp + 1e-6 < cost || val >= 99 || !!v.ended} aria-label={`Subir ${LABEL[a]} por ${dec(cost)} puntos`} onClick={() => void run('careerSpend', { attr: a })}>+1 <small>{dec(cost)}</small></button>}</div>;
                  })}</div>}
                </div>
              );
            })}
          </div>
        </>
      )}
      {tab === 'perfil' && <section><ProfileStrip key={v.ovr} id={v.pid} onOpen={() => setTab('mejora')} /><HistCard id={v.pid} /><div className="row"><button className="sec" onClick={() => nav.player(v.pid)}>Ver ficha completa</button></div></section>}
      {tab === 'juego' && <><section><h3>Qué buscas en ataque</h3><ActionsEditor id={v.pid} /></section><TendencyEditor id={v.pid} attrs={v.attrs} /></>}
    </div>
  );
}

/* ───────────── Carrera: contrato, agente, palmarés ───────────── */

export function CareerPath({ v, reload, nav }: { v: CareerView; reload: () => void; nav: Nav }) {
  const { msg, run } = useAct(reload);
  const [tab, setTab] = useSticky<'contrato' | 'historia'>('mj.path', 'contrato');
  if (v.start) return <p className="muted">Primero elige dónde empieza tu carrera, en Inicio.</p>;
  const p = v.place;
  return (
    <div>
      <SubNav<typeof tab> value={tab} onChange={setTab} options={[['contrato', 'Contrato y agente', 'contrato'], ['historia', 'Tu historia', 'historia']]} />
      {tab === 'contrato' ? (
        <>
          <section>
            <h3>{p.name}</h3>
            <dl>
              <dt>Situación</dt><dd>{p.kind === 'cantera' ? 'Jugador de cantera, sin contrato profesional' : p.kind === 'instituto' ? 'Instituto en Estados Unidos' : p.kind === 'ncaa' ? 'Universitario con beca' : `${eur(p.salary)} por temporada, hasta ${seasonLabel(p.until)}`}{p.back ? v.club?.compName === 'NBA G League' ? ` · contrato con ${p.back.name}` : ` · cedido por ${p.back.name}` : ''}</dd>
              {v.role && <><dt>Papel</dt><dd>{v.role.role}: {v.role.rank}.º de la plantilla, unos {v.role.minutes} minutos por nivel</dd></>}
              {v.nextPlace && <><dt>Próxima temporada</dt><dd>{v.nextPlace.name}</dd></>}
              {v.draft.pick && <><dt>Draft</dt><dd>Número {v.draft.pick.pick} de {v.draft.pick.season} · {v.draft.pick.club}</dd></>}
            </dl>
            {v.canAsk && !v.offersNow && <div className="row"><button className="sec" onClick={() => void run('careerAskOut', { how: 'traspaso' })}>Pedir el traspaso</button>{v.phase !== 'fin' && v.age <= 23 && <button className="sec" onClick={() => void run('careerAskOut', { how: 'cesion' })}>Pedir una cesión</button>}</div>}
            {v.canAsk && !v.offersNow && <p className="small muted">Pedir salir le sienta mal al entrenador, salga o no. Una vez por temporada.</p>}
            <Toast text={msg?.message} ok={msg?.ok} />
          </section>
          {v.offers.length > 0 && <OffersPanel v={v} reload={reload} />}
          <section>
            <h3>Tu agente</h3>
            <p>{v.advice.text}</p>
            <div className="opts">{AGENTS.map((a) => <button key={a.key} className={v.agent === a.key ? 'on' : ''} aria-pressed={v.agent === a.key} onClick={() => void run('careerAgent', { key: a.key as AgentKey })}>{a.name} · {a.label}<small>{a.hint}. Comisión: {Math.round(a.fee * 100)} %</small></button>)}</div>
          </section>
        </>
      ) : (
        <>
          <section>
            <h3>En números</h3>
            <div className="kpis"><div><div className="kv">{v.totals.gp}</div><div className="kk">PJ</div></div><div><div className="kv">{v.totals.pts.toLocaleString('es-ES')}</div><div className="kk">PUNTOS</div></div><div><div className="kv">{v.totals.reb.toLocaleString('es-ES')}</div><div className="kk">REB</div></div><div><div className="kv">{v.totals.ast.toLocaleString('es-ES')}</div><div className="kk">AST</div></div></div>
            {v.nt && <p className="small">Selección: {v.nt.g} partidos, {f1(v.nt.pts)} puntos.</p>}
            <div className="row"><button className="sec" onClick={() => nav.player(v.pid)}>Temporada a temporada</button></div>
            {v.juniors.length > 0 && <div className="tbl"><table><thead><tr><th className="l">Formación</th><th>PJ</th><th>PTS</th><th>REB</th><th>AST</th><th>NOTA</th></tr></thead><tbody>{v.juniors.map((j) => <tr key={`${j.season}${j.team}`}><td className="l">{seasonLabel(j.season)} {j.team.replace(/ \(.*/, '')}</td><td>{j.gp}</td><td>{f1(j.pts / j.gp)}</td><td>{f1(j.reb / j.gp)}</td><td>{f1(j.ast / j.gp)}</td><td>{f1(j.grade / j.gp)}</td></tr>)}</tbody></table></div>}
          </section>
          <section><h3>Premios</h3>{v.awards.length ? <ul className="plain">{v.awards.map((a, i) => <li key={i}>{a.text} <span className="muted">{seasonLabel(a.season)}</span></li>)}</ul> : <p className="muted">Aún ninguno.</p>}</section>
          <section><h3>Diario</h3><Diary v={v} n={90} /></section>
        </>
      )}
    </div>
  );
}

/* ───────────── Vida ───────────── */

const GROUPS: [string, string][] = [['equipo', 'Tu equipo de trabajo'], ['casa', 'Casa'], ['coche', 'Coche'], ['negocio', 'Negocios'], ['causa', 'Causas']];
export function CareerLife({ v, reload, data }: { v: CareerView; reload: () => void; data: ReactNode }) {
  const [tab, setTab] = useSticky<'dinero' | 'partida'>('mj.life', 'dinero');
  const { msg, run } = useAct(reload);
  return (
    <div>
      <SubNav<typeof tab> value={tab} onChange={setTab} options={[['dinero', 'Dinero y vida', 'dinero'], ['partida', 'Ajustes', 'datos']]} />
      {tab === 'partida' ? data : (
        <>
          <section>
            <h3>{eur(v.money)} <small className="muted">en el banco</small></h3>
            <dl>
              <dt>Sueldo limpio al año</dt><dd>{eur(v.net.salary)} <span className="muted">tras impuestos y agente</span></dd>
              <dt>Patrocinio limpio al año</dt><dd>{v.sponsor ? `${eur(v.net.sponsor)} · ${v.sponsor.name}, hasta ${seasonLabel(v.sponsor.until)}` : 'Ninguno'}</dd>
              <dt>Gastos fijos al año</dt><dd>{eur(Math.max(0, v.net.upkeep))}</dd>
              <dt>Ganado en tu carrera</dt><dd>{eur(v.earned)}</dd>
            </dl>
            <Toast text={msg?.message} ok={msg?.ok} />
          </section>
          {GROUPS.map(([g, title]) => (
            <section key={g}>
              <h3>{title}</h3>
              <ul className="plain goods">
                {GOODS.filter((x) => x.group === g).map((x) => {
                  const own = v.goods.includes(x.key);
                  const no = !!x.minFame && v.meters.fame < x.minFame;
                  return (
                    <li key={x.key} className={own ? 'on' : ''}>
                      <div><b>{x.label}</b><small>{x.hint}</small><small className="muted">{x.price ? eur(x.price) : ''}{x.price && x.upkeep > 0 ? ' + ' : ''}{x.upkeep > 0 ? `${eur(x.upkeep)} al año` : ''}{no ? ` · fama ${x.minFame}` : ''}</small></div>
                      {own ? (x.key === 'padres' || x.key === 'fundacion' ? <span className="good small">Hecho</span> : <button className="sec" onClick={() => void run('careerSell', { key: x.key })}>{x.price ? 'Vender' : 'Dejar'}</button>) : <button disabled={no || v.money < (x.price || x.upkeep / 4) || v.start} onClick={() => void run('careerBuy', { key: x.key })}>{x.price ? 'Comprar' : 'Contratar'}</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

/* ───────────── Retirado ───────────── */

function CareerEnd({ v, reload, nav }: { v: CareerView; reload: () => void; nav: Nav }) {
  const { data } = useData<{ id: number; name: string; competition_id: number; level: number }[]>('clubs', null, []);
  const [open, setOpen] = useState(false);
  const { msg, run } = useAct(reload);
  return (
    <div>
      <section className="story">
        <h3>{v.name} cuelga las zapatillas</h3>
        <p>{v.ended!.age} años, {v.totals.gp} partidos, {v.totals.pts.toLocaleString('es-ES')} puntos y {v.awards.length} {v.awards.length === 1 ? 'premio' : 'premios'}. Ganó {eur(v.earned)}.</p>
        <div className="row"><button className="sec" onClick={() => nav.player(v.pid)}>Ver toda su carrera</button><button onClick={() => setOpen(!open)}>Pasar a los despachos</button></div>
        <Toast text={msg?.message} ok={msg?.ok} />
      </section>
      {open && data && <section><h3>¿Qué club vas a dirigir?</h3><ul className="plain clubs">{data.filter((c) => c.competition_id <= 2).map((c) => <li key={c.id}><div><b>{c.name}</b><div className="muted small">{c.competition_id === 1 ? 'Liga ACB' : 'Primera FEB'} · nivel {c.level}</div></div><button onClick={async () => { const r = await run('careerToManager', { clubId: c.id }); if (r?.ok) reload(); }}>Elegir</button></li>)}</ul></section>}
      <section><h3>Diario</h3><Diary v={v} n={90} /></section>
    </div>
  );
}

/* ───────────── Cabecera ───────────── */

export function CareerBar({ v, adv, onHome }: { v: CareerView; adv: CareerAdv; onHome: () => void }) {
  useEffect(() => { applyLook(v.club?.colors ?? null); }, [v.club?.colors]);
  const wait = v.start || !!v.story || !!v.event || v.offersNow || v.phase === 'fin' || !!v.ended;
  return (
    <header className="topbar">
      <span className="tap" onClick={onHome}><Face id={v.pid} nationality={v.nationality} age={v.age} colors={v.club?.colors ?? null} size={34} /></span>
      <div className="who tap" onClick={onHome}><h1>{v.name}</h1><div>{adv.busy ? `Simulando${adv.progress ? ` · día ${adv.progress.day}` : ''}` : v.start ? 'Elige dónde empiezas' : v.ended ? 'Retirado' : `${v.place.name} · ${v.phase === 'fin' ? `verano de ${v.season + 1}` : day(v.date)}`}</div></div>
      {adv.busy ? <button className="go sec" onClick={cancelLoad}>Detener</button> : wait ? <button className="go sec" onClick={onHome}>{v.event || v.story || v.offersNow ? 'Decidir' : 'Inicio'}</button> : <button className="go" onClick={() => { onHome(); void adv.play(); }}>Jugar</button>}
    </header>
  );
}

export function useCareer(on: boolean, stamp: string): { v: CareerView | null; reload: () => void } {
  const tick = useChangeTick();
  const { data, reload } = useData<CareerView | null>('career', null, [on, stamp, tick]);
  return { v: on ? data : null, reload };
}
