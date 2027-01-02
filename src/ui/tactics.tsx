import { CoachControl, whoOf, whoPatch } from './coachctl';
import { useCoachName } from './coachname';
import { ATTRS, type AttrKey, type Attrs } from '../core/attributes';
/**
 * Tácticas de equipo (plan de tiro y defensa) y tendencias de cada jugador.
 * Lo de equipo se ajusta en Equipo › Tácticas; lo de cada jugador, en su ficha › Tendencias.
 */
import { useEffect, useState } from 'react';
import { BOARDS, type Boards, DEFAULT_DEFENSE, DEFAULT_TACTICS, DEF_SYS, OFF_KEYS, OFF_SYS, type OffMix, isOffAuto, SPACINGS, type Spacing, type DefFocus, type DefSystem, type Defense, type Level, type OffSystem, type Pace, TEND_INFO, TEND_KEYS, type Tactics, type TendKey } from '../core/engine';
import { call } from '../db/client';
import { Loading, type Nav, Tabs, useData, Toast, notifyChange, usePersist, useSticky } from './kit';
import { Fold } from './shell';
import { RivalReport } from './preview';
import { TeamActions } from './actions';
import { DefensePanel, Delta, useDefTable } from './defense';

export const LEVELS: [Level, string][] = [['menos', 'Menos'], ['normal', 'Normal'], ['mas', 'Más']];
const KIND_LABEL: Record<string, string> = { rim: 'Cerca del aro', paint: 'Pintura', mid: 'Media distancia', three: 'Triples' };
export const PRESSURE: [Level, string][] = [['menos', 'Baja'], ['normal', 'Normal'], ['mas', 'Alta']];
export const FOCUS: [DefFocus, string][] = [['equilibrada', 'Equilibrada'], ['pintura', 'Pintura'], ['perimetro', 'Tiradores']];
export const DEF_HELP =
  'Intensidad alta: más pérdidas del rival, pero más faltas y más cansancio. Pintura: os cerráis dentro; el rival entra menos y acierta menos cerca del aro, pero tira más triples y más liberado. Tiradores: lo contrario.';

export const PACES: [Pace, string][] = [['lento', 'Lento'], ['normal', 'Normal'], ['rapido', 'Rápido']];
type Fits = { off: { key: OffSystem; fit: number }[]; def: { key: DefSystem; fit: number }[] };
/** Encaje de tu plantilla con un sistema, en palabras. */
export function fitLabel(f: number | undefined) {
  if (f === undefined) return '';
  return f >= 6 ? 'encaja muy bien' : f >= 2 ? 'encaja' : f > -3 ? 'normal' : f > -8 ? 'encaja poco' : 'no encaja';
}
const fitClass = (f: number | undefined) => (f === undefined ? '' : f >= 2 ? 'good' : f > -3 ? '' : 'bad');

/** Encaje en una palabra, para los botones pequeños. */
const fitShort = (f: number) => (f >= 6 ? 'muy bien' : f >= 2 ? 'encaja' : f > -3 ? 'normal' : f > -8 ? 'poco' : 'no encaja');
/**
 * Selector de sistema con su encaje con tu plantilla. v0.36: botones de una línea; la explicación solo del elegido, y la
 * de todos si se pide.
 */
export function SystemPicker<T extends string>({ value, onChange, table, fits, delta }: { value: T; onChange: (v: T) => void; table: Record<T, { label: string; hint: string }>; fits?: { key: T; fit: number }[]; /** v0.38: puntos por partido que cambiaría contra el próximo rival. */ delta?: Record<T, number> }) {
  const [all, setAll] = usePersist('sys.hints', false);
  return (
    <>
      <div className={`opts sys ${all ? '' : 'mini'}`}>
        {(Object.keys(table) as T[]).map((k) => {
          const f = fits?.find((x) => x.key === k)?.fit;
          return (
            <button key={k} className={value === k ? 'on' : ''} aria-pressed={value === k} title={table[k].hint} onClick={() => onChange(k)}>
              <span>{table[k].label.replace(/ \(.*\)$| rápida$/, '')}</span>
              {delta ? value !== k && <Delta v={delta[k]} /> : k !== 'equilibrado' && f !== undefined && fitShort(f) !== 'normal' && <small className={fitClass(f)}>{fitShort(f)}</small>}
              {all && <small className="hint">{table[k].hint}</small>}
            </button>
          );
        })}
      </div>
      <p className="syshint small">{value && !all ? <span className="muted">{table[value]?.hint}. </span> : null}<button className="link" onClick={() => setAll(!all)}>{all ? 'Ocultar explicaciones' : 'Qué hace cada una'}</button></p>
    </>
  );
}

/** v0.33: por qué ese quinteto juega así. */
export function offWhy(w: OffMix['why'], name: (id: number) => string, short = false): string {
  const a = w.a ? name(w.a) : '';
  const b = w.b ? name(w.b) : '';
  switch (w.k) {
    case 'poste': return short ? `balones a ${a}` : `${a} le puede a ${b || 'su par'} cerca del aro`;
    case 'tiradores': return `${w.n} tiradores en pista: se abre el campo`;
    case 'pnr': return `${a} con el balón y ${b} bloqueando y yendo al aro`;
    case 'pop': return `${a} con el balón y ${b} abriéndose para tirar`;
    case 'iso': return `${a} tiene ventaja contra ${b || 'su par'}`;
    case 'correr': return 'quinteto rápido: correr';
    case 'pase': return 'todos pasan y se mueven';
    default: return 'sin una ventaja clara: cada uno a lo suyo';
  }
}
/** v0.33: elegir entre «según el quinteto» y un sistema fijo. */
/** v0.37: cuántos van al rebote en ataque. En directo dice además qué se está haciendo y con qué ventaja. */
export function BoardsPicker({ value, onPick, disabled, now }: { value: Boards; onPick: (v: Boards) => void; disabled?: boolean; now?: { edge: number; now: -1 | 0 | 1 } }) {
  const doing = now ? (now.now > 0 ? 'cargáis el rebote' : now.now < 0 ? 'volvéis a defender' : 'van los de siempre') : '';
  const edge = now ? (now.edge >= 4 ? 'reboteáis mejor que ellos' : now.edge <= -4 ? 'ellos rebotean mejor' : 'parejos en el rebote') : '';
  return (
    <>
      <button className={`autoatk ${value === 'auto' ? 'on' : ''}`} aria-pressed={value === 'auto'} disabled={disabled} onClick={() => onPick('auto')}>{BOARDS.auto.label}<small>{now ? `Ahora, con estos cinco: ${doing} (${edge})` : BOARDS.auto.hint}</small></button>
      <div className="segs three">
        {(['volver', 'normal', 'cargar'] as const).map((k) => <button key={k} className={value === k ? 'on' : ''} aria-pressed={value === k} disabled={disabled} onClick={() => onPick(k)}>{BOARDS[k].label}</button>)}
      </div>
      <p className="muted small">{value === 'auto' ? 'Cargar da más segundas opciones, sobre todo si reboteáis mejor que ellos; a cambio os corren más.' : `${BOARDS[value].hint}.`}{now && value !== 'auto' ? ` Con estos cinco, ${edge}.` : ''}</p>
    </>
  );
}
export function OffensePicker({ auto, value, onAuto, onPick, fits }: { auto: boolean; value: OffSystem; onAuto: () => void; onPick: (v: OffSystem) => void; fits?: { key: OffSystem; fit: number }[] }) {
  return (
    <>
      <button className={`autoatk ${auto ? 'on' : ''}`} aria-pressed={auto} onClick={onAuto}>Según el quinteto<small>Busca la ventaja de los cinco en pista contra los cinco del rival</small></button>
      <SystemPicker<OffSystem> value={(auto ? '' : value) as OffSystem} onChange={onPick} table={OFF_SYS} fits={fits} />
    </>
  );
}
/** v0.33: qué da cada sistema (posesiones y puntos por posesión). */
export function SystemStats({ data, title }: { data: number[]; title: string }) {
  const rows = OFF_KEYS.map((k, i) => ({ k, n: data[2 * i] ?? 0, p: data[2 * i + 1] ?? 0 })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.n));
  return (
    <div className="sysstats">
      <div className="small muted">{title}</div>
      {rows.map((r) => <div key={r.k} className="sysrow"><span>{OFF_SYS[r.k].label}</span><span className="track"><i style={{ width: `${(100 * r.n) / max}%` }} /></span><span className="muted">{r.n}</span><b className={r.n >= 6 ? (r.p / r.n >= 1.12 ? 'good' : r.p / r.n < 0.95 ? 'bad' : '') : 'muted'}>{(r.p / r.n).toFixed(2).replace('.', ',')}</b></div>)}
      <div className="small muted">Posesiones y puntos por posesión</div>
    </div>
  );
}

type Preset = { slot: number; name: string; tactics: Tactics };
/** Hasta tres planes con nombre («contra grandes», «cerrar partido»…) que se aplican con un toque. */
export function PresetsPanel({ clubId, current, onApplied }: { clubId: number; current: Tactics; onApplied: (t: Tactics) => void }) {
  const { data, reload } = useData<Preset[]>('presets', { clubId }, [clubId]);
  const [name, setName] = useState('');
  const [slot, setSlot] = useState(0);
  if (!data) return null;
  const free = [0, 1, 2].find((k) => !data.some((p) => p.slot === k)) ?? slot;
  return (
    <section className="presets">
      <h3>Planes guardados</h3>
      {data.length === 0 && <p className="muted small">Guarda tus tácticas como un plan con nombre para cambiarlas de golpe, también durante el partido en directo.</p>}
      <ul className="plain">
        {data.map((p) => (
          <li key={p.slot} className="row tight" style={{ justifyContent: 'space-between' }}>
            <span><b>{p.name}</b> <span className="muted small">{isOffAuto(p.tactics) ? 'Según el quinteto' : OFF_SYS[p.tactics.offense ?? 'equilibrado'].label} · {DEF_SYS[p.tactics.defense?.system ?? 'individual'].label}</span></span>
            <span className="row tight">
              <button onClick={async () => { const t = await call<Tactics | null>('applyPreset', { clubId, slot: p.slot }); if (t) onApplied(t); }}>Aplicar</button>
              <button className="sec" aria-label={`Borrar ${p.name}`} onClick={async () => { await call('deletePreset', { clubId, slot: p.slot }); reload(); }}>✕</button>
            </span>
          </li>
        ))}
      </ul>
      <div className="row tight">
        <input type="text" placeholder="Nombre del plan" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} aria-label="Nombre del plan" style={{ flex: 1, marginTop: 0 }} />
        {data.length >= 3 && (
          <select value={slot} onChange={(e) => setSlot(Number(e.target.value))} aria-label="Sustituir">
            {data.map((p) => <option key={p.slot} value={p.slot}>Sustituir «{p.name}»</option>)}
          </select>
        )}
        <button className="sec" onClick={async () => { await call('savePreset', { clubId, slot: data.length >= 3 ? slot : free, name: name || `Plan ${free + 1}`, tactics: current }); setName(''); reload(); }}>Guardar lo actual</button>
      </div>
    </section>
  );
}

export function TacticsEditor({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<Tactics>('tactics', { clubId }, [clubId]);
  const fits = useData<Fits>('fits', { clubId }, [clubId]);
  const roster = useData<{ id: number; name: string; pos1: string; ovr: number }[]>('lineup', { clubId }, [clubId]);
  const next = useData<{ game: { id: number } } | null>('preview', {}, []);
  const sysSeason = useData<number[] | null>('sysStats', { clubId }, [clubId]);
  const [t, setT] = useState<Tactics | null>(null);
  const atkId = typeof t?.attack === 'number' ? t.attack : 0;
  const atk = useData<{ id: number; name: string }[]>('names', { ids: atkId ? [atkId] : [] }, [atkId]);
  const defT = useDefTable(next.data?.game?.id, t?.defense ?? DEFAULT_DEFENSE);
  const [msg, setMsg] = useState<string | null>(null);
  const co = useCoachName();
  const [sub, setSub] = useSticky<'atq' | 'def' | 'mas'>('tac.sub', 'atq');
  useEffect(() => {
    if (data) setT({ ...DEFAULT_TACTICS, ...data, defense: { ...DEFAULT_DEFENSE, ...data.defense, mark: null } });
  }, [data]);
  if (!data || !t) return <Loading error={error} />;
  const def = t.defense!;
  const up = (x: Partial<Tactics>) => { setT({ ...t, ...x }); setMsg(null); };
  const save = async (v: Tactics) => {
    await call('setTactics', { clubId, tactics: { ...v, defense: { ...v.defense!, mark: null, special: data.defense?.special ?? null, matchups: data.defense?.matchups ?? {} } } });
    setMsg('Guardado. Se aplica desde el próximo partido; en directo puedes cambiarlo cuando quieras.');
    reload();
  };
  const who = whoOf(t);
  const manual = (
    <>
      <Tabs<'atq' | 'def' | 'mas'> value={sub} onChange={setSub} options={[['atq', 'Ataque'], ['def', 'Defensa'], ['mas', 'Planes y minutos']]} />
      {sub === 'atq' && (<>
      <section>
        <h3>Sistema de ataque</h3>
        <OffensePicker auto={isOffAuto(t)} value={t.offense ?? 'equilibrado'} onAuto={() => up({ offAuto: true })} onPick={(v) => up({ offense: v, offAuto: false })} fits={fits.data?.off} />
        {sysSeason.data && <SystemStats data={sysSeason.data} title="Esta temporada" />}
        <div className="slot tight">
          <span className="sl">Ritmo</span>
          <Tabs<Pace> small value={t.pace ?? 'normal'} onChange={(v) => up({ pace: v })} options={PACES} />
        </div>
        <p className="muted small">El encaje compara a tu mejor quinteto con lo que pide cada sistema. Un sistema que encaja mejora el acierto (hasta un 4 %); uno que no encaja, lo empeora. Ritmo rápido: más posesiones y contraataques; lento: menos posesiones, útil contra rivales mejores.</p>
      </section>
      <section>
        <h3>Plan de ataque</h3>
        <button className={`autoatk ${t.atkAuto ? 'on' : ''}`} aria-pressed={!!t.atkAuto} onClick={() => up({ atkAuto: !t.atkAuto })}>Que lo lleve {co.short}<small>Por dónde atacar, con quién y contra quién: lo elige para cada partido y lo repasa en cada cuarto y tiempo muerto</small></button>
        {t.atkAuto && <p className="muted small">Lo demás (a quién atacar, para quién jugar, espaciado y tiros) lo decide él. En directo ves qué ha puesto y puedes volver a mandar tú.</p>}
      </section>
      {!t.atkAuto && <section>
        <h3>A quién atacar</h3>
        <div className="segs wrap">
          <button className={(t.attack ?? 'auto') === 'auto' ? 'on' : ''} onClick={() => up({ attack: 'auto' })}>Lo que vea el equipo</button>
          <button className={t.attack === 'libre' ? 'on' : ''} onClick={() => up({ attack: 'libre' })}>Cada uno a lo suyo</button>
          {typeof t.attack === 'number' && <button className="on" onClick={() => up({ attack: 'auto' })}>A por {atk.data?.find((x) => x.id === t.attack)?.name ?? 'un rival'} ✕</button>}
        </div>
        <p className="muted small">{t.attack === 'libre' ? 'Nadie busca al defensor flojo ni el lado débil del rival a propósito.' : typeof t.attack === 'number' ? 'Solo en el próximo partido: su par sube a bloquear para que tenga que defender, y quien lo tenga delante se la juega más.' : 'Buscan al defensor flojo del rival y el tiro que peor defiende. Cuanto más listos sean los que están en pista, mejor lo ven. En la previa y en directo puedes elegir a uno concreto.'}</p>
      </section>}
      <section>
        <h3>Rebote en ataque</h3>
        <BoardsPicker value={t.boards ?? 'auto'} onPick={(v) => up({ boards: v })} />
      </section>
      {!t.atkAuto && <section>
        <h3>Espaciado y para quién jugar</h3>
        <select className="wide" aria-label="Espaciado" value={t.spacing ?? 'auto'} onChange={(e) => up({ spacing: e.target.value as Spacing })}>
          {(Object.keys(SPACINGS) as Spacing[]).map((k) => <option key={k} value={k}>{SPACINGS[k].label}</option>)}
        </select>
        <p className="muted small">{SPACINGS[t.spacing ?? 'auto'].hint}.</p>
        <div className="slot">
          <span className="sl">Jugar para</span>
          <select value={t.focus ?? ''} onChange={(e) => up({ focus: e.target.value ? Number(e.target.value) : null, focus2: null })}>
            <option value="">Nadie en especial</option>
            <option value="-1">Los exteriores (bases, escoltas y aleros)</option>
            <option value="-2">Los interiores (ala-pívots y pívots)</option>
            {(roster.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.pos1} · {p.ovr}</option>)}
          </select>
        </div>
        {(t.focus ?? 0) > 0 && (
          <div className="slot">
            <span className="sl">Y con él</span>
            <select value={t.focus2 ?? ''} onChange={(e) => up({ focus2: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Nadie más</option>
              {(roster.data ?? []).filter((p) => p.id !== t.focus).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.pos1} · {p.ovr}</option>)}
            </select>
          </div>
        )}
        {t.focus ? <label className="row tight small"><input type="checkbox" checked={!!t.focusOnce} onChange={(e) => up({ focusOnce: e.target.checked })} /> Solo para el próximo partido</label> : null}
        <p className="muted small">Más balones para ese jugador, sin cambiar sus tendencias. Con dos, juegan el bloqueo directo entre ellos (mejor si uno bota y el otro bloquea o se abre). Lo que elijas en directo vale solo para ese partido; aquí vale para todos, salvo que marques «Solo para el próximo partido».</p>
      </section>}
      {!t.atkAuto && <Fold title="Plan de tiro del equipo" hint={(['three', 'mid', 'paint', 'rim'] as const).filter((k) => t.shot[k] !== 'normal').map((k) => `${KIND_LABEL[k]}: ${t.shot[k] === 'mas' ? 'más' : 'menos'}`).join(' · ') || 'Todo normal'}>
        {(['three', 'mid', 'paint', 'rim'] as const).map((k) => (
          <div key={k} className="slot">
            <span className="sl">{KIND_LABEL[k]}</span>
            <Tabs<Level> small value={t.shot[k]} onChange={(v) => up({ shot: { ...t.shot, [k]: v } })} options={LEVELS} />
          </div>
        ))}
        <p className="muted small">Afecta a todos: buscar más un tipo de tiro aumenta su volumen y baja algo su acierto (son tiros más forzados); buscar menos, lo contrario. Para un jugador concreto, usa sus tendencias.</p>
      </Fold>}
      <Fold title="Qué hace cada uno en ataque" hint="Las tres acciones preferidas de cada jugador">
        <p className="muted small">Tres acciones por jugador, en orden de preferencia. En verde, las que encajan con tu sistema de ataque (y tu espaciado, si lo fijas); en rojo, las que tu sistema frena. Con ✎, las que has elegido tú (el resto, automáticas).{(t.offense ?? 'equilibrado') === 'equilibrado' && (t.spacing ?? 'auto') === 'auto' ? ' Con ataque equilibrado y espaciado automático ninguna está favorecida: elige un sistema para ver cuáles le encajan.' : ''} Cuánto usa cada una cambia en cada posesión según el partido.</p>
        <TeamActions clubId={clubId} nav={nav} />
      </Fold>
      </>)}
      {sub === 'def' && (<>
      <DefensePanel def={def} auto={!!t.defAuto} table={defT} fits={fits.data?.def} autoText={`${co.Short} la elige para cada partido y la repasa en cada cuarto y tiempo muerto, como los rivales`} onAuto={() => up({ defAuto: true })} onChange={(x) => up({ defAuto: false, defense: { ...def, ...x } })}>
        <p className="muted small">{DEF_HELP} Los emparejamientos y los marcajes especiales (2x1, trampas tras bloqueo, caja y uno…) se eligen en el partido en directo, en la pestaña Táctica.</p>
      </DefensePanel>
      </>)}
      {sub === 'mas' && (<>
      <PresetsPanel clubId={clubId} current={t} onApplied={(x) => { setT({ ...DEFAULT_TACTICS, ...x, defense: { ...DEFAULT_DEFENSE, ...x.defense, mark: null } }); setMsg('Plan aplicado y guardado.'); }} />
      <section>
        <h3>Marcajes, finales y minutos</h3>
        <label className="row tight"><input type="checkbox" checked={t.assistant ?? true} onChange={(e) => up({ assistant: e.target.checked })} /> Que lleve el marcaje especial desde el descanso y los finales (faltas para parar el reloj, última posesión)</label>
        <label className="row tight"><input type="checkbox" checked={t.autoFloat ?? true} onChange={(e) => up({ autoFloat: e.target.checked })} /> Flotar solo a los malos tiradores rivales (si no hay otro marcaje especial)</label>
        <label className="row tight"><input type="checkbox" checked={t.loadMgmt ?? true} onChange={(e) => up({ loadMgmt: e.target.checked })} /> Gestión de cargas: contra rivales claramente peores, descansan los que llegan cansados</label>
        <label className="row tight">Minutos de los suplentes{' '}
          <select value={t.bench ?? 'facil'} onChange={(e) => up({ bench: e.target.value as 'normal' | 'facil' | 'siempre' })} aria-label="Minutos de los suplentes">
            <option value="facil">Más en partidos fáciles</option>
            <option value="siempre">Más en todos los partidos</option>
            <option value="normal">Como siempre</option>
          </select>
        </label>
        <p className="muted small">En playoffs, eliminatorias y la Copa los mejores juegan más (salvo con «más en todos»). Si fijas minutos a mano en la rotación, mandan los tuyos.</p>
        <p className="muted small">Niega el balón o hace un 2 contra 1 a quien más daño os hace, si compensa. Lo que elijas tú en directo manda. Para que también elija el sistema, usa «Según el rival» en Defensa.</p>
      </section>
      <section>
        <h3>Tiempos muertos automáticos</h3>
        <label className="row tight"><input type="checkbox" checked={t.autoTimeout?.on ?? true} onChange={(e) => up({ autoTimeout: { run: t.autoTimeout?.run ?? 8, on: e.target.checked } })} /> Que {co.short} pida tiempo muerto</label>
        <div className="slot">
          <span className="sl">Si el rival hace un parcial de</span>
          <Tabs<string> small value={String(t.autoTimeout?.run ?? 8)} onChange={(v) => up({ autoTimeout: { on: t.autoTimeout?.on ?? true, run: Number(v) } })} options={[['6', '6-0'], ['8', '8-0'], ['10', '10-0'], ['12', '12-0']]} />
        </div>
        <p className="muted small">También lo pide si tus cinco están fundidos. Un tiempo muerto corta la racha del rival, da algo de aire y unas posesiones de concentración. FIBA: 2 en la primera parte, 3 en la segunda y 1 por prórroga.</p>
      </section>
      </>)}
      <div className="row">
        <button onClick={() => void save(t)}>Guardar</button>
        <button className="sec" onClick={() => { setT(DEFAULT_TACTICS); void save(DEFAULT_TACTICS); }}>Restablecer</button>
      </div>
    </>
  );
  return (
    <div>
      <Toast text={msg} />
      <CoachControl t={t} onPick={(w) => { const v = { ...t, ...whoPatch(t, w) }; setT(v); void save(v).then(notifyChange); }} />
      {next.data?.game && <RivalReport gameId={next.data.game.id} nav={nav} onApplied={(x) => setT({ ...DEFAULT_TACTICS, ...x, defense: { ...DEFAULT_DEFENSE, ...x.defense, mark: null } })} />}
      {who === 'el' ? <Fold title="Cambiar algo a mano" hint={`Ahora lo lleva todo ${co.short}`}>{manual}</Fold> : manual}
    </div>
  );
}

type TendData = { natural: Record<TendKey, number>; override: Partial<Record<TendKey, number>>; editable: boolean };

function tendClass(v: number) {
  return v >= 80 ? 'a4' : v >= 65 ? 'a3' : v >= 45 ? 'a2' : v >= 25 ? 'a1' : 'a0';
}

/** Tendencias 1-99 de un jugador; las de los tuyos se pueden ajustar. */
/** Atributos que alimentan cada tendencia (se muestran para decidir con criterio). */
const TEND_ATTRS: Record<TendKey, AttrKey[]> = {
  uso: ['cre', 'drive', 'sht3', 'post'], tres: ['sht3', 'offb'], media: ['sht2', 'cre'], aro: ['drive', 'fin', 'jmp', 'str'],
  poste: ['post', 'str', 'fin'], bote: ['cre', 'hdl'], contacto: ['drive', 'fin', 'str'], pase: ['pas', 'vis'], riesgo: ['vis', 'disc'], defensa: ['perd', 'intd', 'agi', 'spd'], robo: ['stl', 'ant'],
  tapon: ['blk', 'intim', 'intd'], rebote: ['oreb', 'jmp', 'str'],
};
const TEND_GROUPS: [string, TendKey[]][] = [
  ['Cuando tiene el balón', ['uso', 'tres', 'media', 'aro', 'poste', 'bote', 'contacto']],
  ['Al pasar', ['pase', 'riesgo']],
  ['Defensa y rebote', ['defensa', 'robo', 'tapon', 'rebote']],
];
const ATTR_LABEL = Object.fromEntries(ATTRS.map((a) => [a.key, a.label])) as Record<AttrKey, string>;

/** Lo que más y lo que menos busca, en una frase. */
function tendText(val: (k: TendKey) => number): string {
  const word: Partial<Record<TendKey, string>> = { tres: 'el triple', media: 'la media distancia', aro: 'atacar el aro', poste: 'el poste', bote: 'el tiro tras bote', contacto: 'el contacto', pase: 'el pase' };
  const ks = (Object.keys(word) as TendKey[]).sort((a, b) => val(b) - val(a));
  const no = ks.filter((k) => val(k) < 35).slice(-2);
  return `Busca sobre todo ${word[ks[0]!]} y ${word[ks[1]!]}${no.length ? `; casi nunca ${no.map((k) => word[k]).join(' ni ')}` : ''}.`;
}

export function TendencyEditor({ id, attrs, onSaved }: { id: number; attrs?: Attrs; onSaved?: () => void }) {
  const { data, error, reload } = useData<TendData>('tendencies', { id }, [id]);
  const [vals, setVals] = useState<Partial<Record<TendKey, number>>>({});
  const [editing, setEditing] = useState<TendKey | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (data) setVals({ ...data.override });
  }, [data]);
  if (!data) return <Loading error={error} />;
  const val = (k: TendKey) => vals[k] ?? data.natural[k];
  const dirty = TEND_KEYS.some((k) => (vals[k] ?? null) !== (data.override[k] ?? null));
  const save = async (v: Partial<Record<TendKey, number | null>>) => {
    await call('setTendencies', { id, values: v });
    setMsg('Guardado. Se nota desde el próximo partido.');
    setEditing(null);
    reload();
    onSaved?.();
  };
  const bump = (k: TendKey, d: number) => {
    setVals({ ...vals, [k]: Math.max(1, Math.min(99, val(k) + d)) });
    setMsg(null);
  };
  return (
    <section>
      <p className="muted small">
        De 1 a 99: con qué frecuencia busca cada cosa. Las naturales salen de sus atributos (debajo de cada una).
        {data.editable ? ' Toca «Ajustar» para cambiar una; forzar a alguien a hacer lo que no le sale empeora su acierto.' : ' Solo puedes ajustar las de tus jugadores.'}
      </p>
      <Toast text={msg} />
      <p className="tendsum">{tendText(val)}</p>
      {TEND_GROUPS.map(([title, keys]) => (
      <div key={title} className="tendg">
      <h4>{title}</h4>
      {keys.map((k) => {
        const v = val(k);
        const nat = data.natural[k];
        const changed = v !== nat;
        return (
          <div key={k} className={`tend ${editing === k ? 'editing' : ''}`}>
            <div className="tl">
              <span title={TEND_INFO[k].hint}>{TEND_INFO[k].label}</span>
              <span>
                {changed && <span className="muted small">natural {nat} → </span>}
                <b className={`av ${tendClass(v)}`}>{v}</b>
              </span>
            </div>
            <div className="bar nat">
              <i style={{ width: `${v}%` }} />
              <em style={{ left: `${nat}%` }} title={`Natural: ${nat}`} />
            </div>
            {attrs && (
              <div className="tattrs">
                {TEND_ATTRS[k].map((a) => <span key={a}>{ATTR_LABEL[a]} <b className={`av ${tendClass(attrs[a])}`}>{attrs[a]}</b></span>)}
              </div>
            )}
            {data.editable && (editing === k ? (
              <div className="stepper">
                <button className="sec" onClick={() => bump(k, -5)}>−5</button>
                <button className="sec" onClick={() => bump(k, -1)}>−1</button>
                <b>{v}</b>
                <button className="sec" onClick={() => bump(k, 1)}>+1</button>
                <button className="sec" onClick={() => bump(k, 5)}>+5</button>
                <button className="sec" onClick={() => { setVals({ ...vals, [k]: nat }); setMsg(null); }}>Natural</button>
              </div>
            ) : (
              <button className="linkbtn" onClick={() => setEditing(k)}>Ajustar</button>
            ))}
          </div>
        );
      })}
      </div>
      ))}
      {data.editable && (
        <div className="row">
          <button disabled={!dirty} onClick={() => void save(Object.fromEntries(TEND_KEYS.map((k) => [k, vals[k] ?? null])))}>Guardar tendencias</button>
          <button className="sec" onClick={() => { setVals({}); void save(Object.fromEntries(TEND_KEYS.map((k) => [k, null]))); }}>Todas a las naturales</button>
        </div>
      )}
    </section>
  );
}
