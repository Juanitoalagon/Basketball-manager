/** Despacho del club: entrenamiento, instalaciones, ojeadores y cantera. */
import { levelOf } from '../core/projection';
import { useState } from 'react';
import type * as Q from '../core/queries';
import type { Focus, Intensity, Training } from '../core/world';
import { STYLES, STYLE_ATTRS, STYLE_KEYS } from '../core/style';
import { call } from '../db/client';
import { Face } from './Face';
import { ATTRS } from '../core/attributes';
import { CupoSummary, CupoTag, Loading, type Nav, useData, Toast, shortName } from './kit';
import { Fold } from './shell';
import { eur } from './market';

type Office = ReturnType<typeof Q.office>;
type Msg = { ok: boolean; message: string } | null;

const FOCUS: [Focus, string, string][] = [
  ['equilibrado', 'Equilibrado', 'Un poco de todo'],
  ['tiro', 'Tiro', 'Tiro de 2 y 3, libres, sin balón'],
  ['creacion', 'Creación', 'Bote, penetración, pase, visión'],
  ['interior', 'Juego interior', 'Finalización, poste, rebote, fuerza'],
  ['defensa', 'Defensa', 'Exterior, interior, ayudas, robos, tapones'],
  ['fisico', 'Físico', 'Fuerza, velocidad, agilidad, salto, resistencia'],
  ['estilo', 'Tu estilo de juego', 'Lo que pide tu táctica (sus 3 estilos principales) y un poco del resto'],
  ...STYLE_KEYS.map((k) => {
    const names = STYLE_ATTRS[k].map((a) => ATTRS.find((x) => x.key === a)?.label.toLowerCase() ?? a);
    return [`st_${k}`, `Estilo: ${STYLES[k].label.toLowerCase()}`, `${names.join(', ')}; y un poco del resto`] as [Focus, string, string];
  }),
];
const INTENSITY: [Intensity, string, string][] = [
  ['suave', 'Suave', '×0,7 mejora · −20 % lesiones · moral +'],
  ['normal', 'Normal', 'Sin efectos añadidos'],
  ['duro', 'Duro', '×1,4 mejora · +30 % lesiones · moral −'],
];

function Level({ n, max = 5 }: { n: number; max?: number }) {
  return (
    <span className="lvl" aria-label={`Nivel ${n} de ${max}`}>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}
    </span>
  );
}

function Result({ msg }: { msg: Msg }) {
  return msg ? <p className={msg.ok ? 'ok' : 'error'}>{msg.message}</p> : null;
}

/** Suelo y techo en una frase (una sola vez si son el mismo nivel). */
function youthRange(ovr: number, pot: number): string {
  const low = (t: string) => t[0]!.toLowerCase() + t.slice(1);
  const hi = levelOf(Math.min(97, pot + 4));
  const lo = levelOf(ovr + Math.max(1, Math.round(Math.max(0, pot - ovr) * 0.3)));
  return hi === lo ? `Apunta a ${low(hi)}` : `Techo: ${low(hi)} · suelo: ${low(lo)}`;
}

export function TrainingScreen({ clubId }: { clubId: number }) {
  const { data, error, reload } = useData<Office>('office', { clubId }, [clubId]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const set = async (t: Training) => {
    setBusy(true);
    await call('setTraining', { clubId, training: t });
    setBusy(false);
    setMsg(null);
    reload();
  };
  const upgrade = async (what: 'facilities' | 'scouting') => {
    setBusy(true);
    setMsg(await call<Msg>('upgrade', { clubId, what }));
    setBusy(false);
    reload();
  };
  const t = data.training;
  return (
    <div>
      <section>
        <h3>Foco del entrenamiento</h3>
        <p className="muted small">Se nota cada semana durante la temporada y en verano: más en los jóvenes (≤ 24 años) que en los veteranos. La intensidad de cada jugador, abajo (en automático se ajusta a sus minutos y su cansancio).</p>
        <select className="wide" value={t.focus} disabled={busy} onChange={(e) => set({ ...t, focus: e.target.value as Focus })} aria-label="Foco del entrenamiento">
          {FOCUS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <p className="small">{FOCUS.find((f) => f[0] === t.focus)?.[2]}</p>
        <h3>Intensidad</h3>
        <div className="opts">
          {INTENSITY.map(([k, label, hint]) => (
            <button key={k} className={t.intensity === k ? 'on' : ''} disabled={busy} onClick={() => set({ ...t, intensity: k })} aria-pressed={t.intensity === k}>
              {label}
              <small>{hint}</small>
            </button>
          ))}
        </div>
      </section>
      <Fold title="Instalaciones y ojeadores" hint={`Entrenamiento nivel ${data.club.facilities} · ojeadores nivel ${data.club.scouting}`}>
        <p className="muted small">Caja disponible: <b>{eur(data.club.cash)}</b></p>
        <dl>
          <dt>Instalaciones de entrenamiento</dt>
          <dd>
            <Level n={data.club.facilities} /> <span className="muted small">Cada nivel por encima de 3 da +15 % al efecto del entrenamiento (y −15 % por debajo).</span>
          </dd>
          <dd className="row">
            {data.upgrade.facilities !== null ? (
              <button className="sec" disabled={busy || data.club.cash < data.upgrade.facilities} onClick={() => upgrade('facilities')}>
                Mejorar al nivel {data.club.facilities + 1} · {eur(data.upgrade.facilities)}
              </button>
            ) : (
              <span className="good">Nivel máximo</span>
            )}
          </dd>
          <dt>Ojeadores</dt>
          <dd>
            <Level n={data.club.scouting} /> <span className="muted small">El potencial que ves es una estimación: ahora con un error típico de ±{data.scoutError.toFixed(1).replace('.', ',')} puntos.</span>
          </dd>
          <dd className="row">
            {data.upgrade.scouting !== null ? (
              <button className="sec" disabled={busy || data.club.cash < data.upgrade.scouting} onClick={() => upgrade('scouting')}>
                Mejorar al nivel {data.club.scouting + 1} · {eur(data.upgrade.scouting)}
              </button>
            ) : (
              <span className="good">Nivel máximo</span>
            )}
          </dd>
        </dl>
        <Result msg={msg} />
      </Fold>
    </div>
  );
}

type TrainingOv = { slots: number; used: number; players: { id: number; name: string; pos1: string; age: number; youth: number; ovr: number; plan: string | null; nationality: string; origin: string }[] };
const GROUP_PLANS: [string, string][] = [['grupo:off', 'Ataque (todo)'], ['grupo:def', 'Defensa (todo)'], ['grupo:fis', 'Físico'], ['grupo:men', 'Mental']];
const ARQ_PLANS: [string, string][] = [['arq:tirador', 'Tirador'], ['arq:3d', '3&D'], ['arq:director', 'Director'], ['arq:anotador', 'Anotador'], ['arq:penetrador', 'Penetrador'], ['arq:defensor', 'Defensor'], ['arq:protector', 'Protector del aro'], ['arq:reboteador', 'Reboteador'], ['arq:poste', 'Poste bajo'], ['arq:abierto', 'Pívot abierto']];
const ST_PLANS: [string, string][] = STYLE_KEYS.map((k) => [`st:${k}`, `Estilo: ${STYLES[k].label.toLowerCase()}`]);
const POS_PLANS: [string, string][] = [['pos:PG', 'Aprender a jugar de base'], ['pos:SG', 'Aprender de escolta'], ['pos:SF', 'Aprender de alero'], ['pos:PF', 'Aprender de ala-pívot'], ['pos:C', 'Aprender de pívot']];
export function planLabel(plan: string | null): string {
  if (!plan) return 'Con el grupo';
  const all = [...GROUP_PLANS, ...ARQ_PLANS, ...ST_PLANS, ...POS_PLANS];
  const hit = all.find(([k]) => k === plan);
  if (hit) return hit[1];
  if (plan.startsWith('attr:')) return ATTRS.find((a) => a.key === plan.slice(5))?.label ?? plan;
  return plan;
}

/** Entrenamiento individual: un plan por jugador (plazas según las instalaciones). */
type IntOv = Record<number, { set: 'auto' | Intensity; auto: Intensity; why: string }>;
const INT_LABEL: Record<Intensity, string> = { suave: 'suave', normal: 'normal', duro: 'duro' };
export function IndividualTraining({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<TrainingOv>('training', { clubId }, [clubId]);
  const { data: ints, reload: reloadI } = useData<IntOv>('trainingIntensity', { clubId }, [clubId]);
  const [msg, setMsg] = useState<Msg>(null);
  if (!data) return <Loading error={error} />;
  const setI = async (id: number, v: string) => { await call('setPlayerIntensity', { clubId, id, v }); reloadI(); };
  const set = async (id: number, plan: string | null) => {
    setMsg(await call<Msg>('setPlan', { id, clubId, plan }));
    reload();
  };
  return (
    <>
    <Fold title="Entrenamiento individual" hint={`${data.used} de ${data.slots} plazas usadas${data.used ? ': ' + data.players.filter((p) => p.plan).map((p) => shortName(p.name)).join(', ') : ''}`}>
      <p className="muted small">Plan e intensidad de cada uno. Se nota cada semana y en verano (más en los jóvenes). En automático, entrena duro el que casi no juega y suave el que juega mucho o va muy cansado.</p>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      {data.players.map((p) => (
        <div key={p.id} className="trow">
          <span className="tap tname" onClick={() => nav.player(p.id)}>
            <b>{p.name}</b> <span className="muted small">{p.pos1} · {p.ovr} · {p.age} años{p.youth ? ' · cantera' : ''}</span>
          </span>
          <select value={p.plan ?? ''} onChange={(e) => void set(p.id, e.target.value || null)} aria-label={`Plan de ${p.name}`}>
            <option value="">Con el grupo</option>
            <optgroup label="Grupos">{GROUP_PLANS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
            <optgroup label="Arquetipo">{ARQ_PLANS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
            <optgroup label="Estilo de juego">{ST_PLANS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
            <optgroup label="Atributo concreto">{ATTRS.filter((a) => a.group !== 'men').map((a) => <option key={a.key} value={`attr:${a.key}`}>{a.label}</option>)}</optgroup>
            <optgroup label="Posición">{POS_PLANS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
          </select>
          {ints?.[p.id] && !p.youth && (
            <select value={ints[p.id]!.set} onChange={(e) => void setI(p.id, e.target.value)} aria-label={`Intensidad de ${p.name}`}>
              <option value="auto">Auto: {INT_LABEL[ints[p.id]!.auto]} ({ints[p.id]!.why})</option>
              <option value="suave">Suave</option>
              <option value="normal">Normal</option>
              <option value="duro">Duro</option>
            </select>
          )}
        </div>
      ))}
    </Fold>
    <TrainingLog clubId={clubId} nav={nav} />
    </>
  );
}

type TLog = { id: number; name: string; ovr: number; trainOvr: number; formOvr: number; points: number; gains: { label: string; n: number }[] }[];
/** v0.27: lo que llevan ganado esta temporada (entrenamiento y rendimiento). */
function TrainingLog({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data } = useData<TLog>('trainingLog', { clubId }, [clubId]);
  if (!data) return null;
  const rows = data.filter((p) => p.points || p.trainOvr || p.formOvr);
  return (
    <Fold title="Lo que llevan esta temporada" hint={rows.length ? `${rows.length} jugadores han cambiado` : 'Aún sin cambios'}>
      {rows.length === 0 ? <p className="muted small">Aún nada: el entrenamiento se nota poco a poco (sobre todo en los jóvenes) y las medias por rendimiento se revisan cada 4 semanas.</p> : (
        <ul className="plain sumlist">
          {rows.map((p) => (
            <li key={p.id} className="tap" onClick={() => nav.player(p.id)}>
              <span><b>{p.name}</b> <small className="muted">{p.gains.map((g) => `${g.label} ${g.n > 0 ? '+' : ''}${g.n}`).join(' · ')}{p.points > p.gains.reduce((a, g) => a + g.n, 0) ? ' …' : ''}</small></span>
              <b>{p.trainOvr ? `+${p.trainOvr} entreno` : ''}{p.trainOvr && p.formOvr ? ' · ' : ''}{p.formOvr ? `${p.formOvr > 0 ? '+' : ''}${p.formOvr} forma` : ''}</b>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Con el grupo mejoran los que tienen 28 años o menos y juegan. Desde los 29 hace falta un plan individual (o rendir mejor de lo esperado). Nadie pasa de su potencial entrenando. La forma puede subir o bajar la media hasta 3 puntos por temporada.</p>
    </Fold>
  );
}

export function YouthScreen({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<Office>('office', { clubId }, [clubId]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const act = async (op: 'promoteYouth' | 'releaseYouth' | 'upgradeAcademy', id: number) => {
    setBusy(true);
    setMsg(await call<Msg>(op, { clubId, id }));
    setBusy(false);
    reload();
  };
  return (
    <div>
      <section>
        <h3>Cantera · {data.academy.label.toLowerCase()} (nivel {data.academy.level})</h3>
        <p className="muted small">
          Cadetes (15-16), júniors (17-18) y vinculados (19). No cobran hasta que los subes (contrato de formación de 4 temporadas). Cada verano llegan {1 + Math.ceil(data.academy.level / 2)}; a los 20 se marchan si no los subes.
          Los comunitarios con 3 temporadas aquí cuentan como jugadores de formación (plaza de nacional).
        </p>
        {data.upgrade.academy !== null && (
          <button className="sec" disabled={busy || data.club.cash < data.upgrade.academy} onClick={() => void act('upgradeAcademy', 0)}>
            Mejorar la cantera · {eur(data.upgrade.academy)}
          </button>
        )}
        <p className="muted small">Plantilla: {data.roster}/16 · Potencial estimado con un error de ±{data.scoutError.toFixed(1).replace('.', ',')} (ojeadores nivel {data.club.scouting}).</p>
        <CupoSummary cupo={data.cupo} />
      </section>
      <Result msg={msg} />
      <section>
        {data.youth.length === 0 && <p className="muted">Ahora mismo no hay juveniles. Llegarán en la próxima pretemporada.</p>}
        {data.youth.map((y) => (
          <div key={y.id} className="youth">
            <span className="tap" onClick={() => nav.player(y.id)}>
              <Face id={y.id} nationality={y.nationality} age={y.age} colors={data.club.colors} size={44} />
            </span>
            <div className="info tap" onClick={() => nav.player(y.id)}>
              <b>{y.name}</b> <CupoTag nationality={y.nationality} />
              <div className="muted small">
                {y.category} · {y.pos1}{y.pos2 ? `/${y.pos2}` : ''} · {y.age} años · {(y.height_cm / 100).toFixed(2).replace('.', ',')} m
              </div>
              {y.ncaa && <div className="small warn">Beca de {y.ncaa}: se irá en verano si no lo subes.</div>}
              {y.toLocal !== null && <div className="muted small">{y.toLocal === 0 ? 'Ya es jugador de formación local' : `Jugador de formación local en ${y.toLocal} ${y.toLocal === 1 ? 'temporada' : 'temporadas'}`}</div>}
              <div className="small">
                Media <b>{y.ovr}</b> · Potencial <b className={y.potential_est >= 75 ? 'good' : ''}>{y.potential_est}</b>
              </div>
              <div className="muted small">{youthRange(y.ovr, y.potential_est)}</div>
            </div>
            <div className="acts">
              <button disabled={busy || data.roster >= 16} onClick={() => act('promoteYouth', y.id)}>Subir</button>
              <button className="sec" disabled={busy} onClick={() => act('releaseYouth', y.id)}>Descartar</button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
