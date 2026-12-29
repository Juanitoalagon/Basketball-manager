/**
 * Partido en directo. El motor simula el partido entero con tus órdenes; la pantalla lo va mostrando
 * posesión a posesión. Cada orden nueva (cambio, tiempo muerto, plan de tiro) se aplica en la posesión
 * actual y el resto del partido se vuelve a simular desde ahí: lo ya jugado no cambia.
 *
 * Lo visual: una pista completa donde aparecen los tiros de los dos equipos (el último, resaltado),
 * la evolución del marcador y las caras de tus cinco en pista con su cansancio y sus faltas.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { COURT, CORNER_Y } from '../core/court';
import { type AttackPlan, type Boards, OFF_KEYS, type OffMix, isOffAuto, DEFAULT_DEFENSE, DEFAULT_TACTICS, DEF_SYS, OFF_SYS, SPACINGS, type Spacing, SUB_ROLES, type SubRole, type DefFocus, type DefSystem, type Defense, EV, type Intervention, PLAYS, type PlayKey, type Level, type OffSystem, type Pace, type Snapshot, MARKS, type MarkMode, type Special, type Tactics } from '../core/engine';
import { call } from '../db/client';
import { Face, parseColors } from './Face';
import { Loading, type Nav, Tabs, clock, f1, shortName, surnameOf, useData, usePersist, useSticky } from './kit';
import { BoardsPicker, DEF_HELP, FOCUS, OffensePicker, PACES, PRESSURE, SystemPicker, SystemStats, offWhy } from './tactics';
import { DefensePanel, MarkSelect, useDefTable } from './defense';
import { AttackCard, type AttackNow, FREE_SET, isFree, useAttackNow } from './attack';
import { type DefProposal, huntedOf } from '../core/assist';
import { type AtkSet, setOf, todayLean } from '../core/attackplan';
import { PreviewView } from './preview';
import type * as SC from '../core/scouting';
import { PlaySteps, pbpText } from './screens';
import { type LiveLine, attackAdvice, hotThree, hotTwo } from '../core/liveadvice';
import { type DefPlan, planText } from '../core/gameplan';
import { playSummary } from '../core/plays';
import { HowList, VsList, bestTarget } from './playreport';
import { Fold } from './shell';
import { teamInk } from './ink';
import { PlayCourt, hasPlay } from './playcourt';

interface Person { id: number; name: string; number: number | null; pos1: string; ovr: number; nationality: string; birth_year: number; origin: string }
interface Info {
  game: { id: number; home_id: number; away_id: number; stage: string; day: number; competition_id: number };
  userSide: 0 | 1;
  people: Person[];
  clubs: { id: number; name: string; short: string; colors: string | null }[];
  roster: [number[], number[]];
  options: number[];
  season: number;
  meta: Record<number, { atPos: number[]; arch: string; pos2: string | null; perd: number; intd: number }>;
}
interface Sim { score: [number, number]; ot: number; pbp: number[][]; timeline: Snapshot[] }

type StopCat = 'parciales' | 'faltas' | 'cuartos' | 'tiempos' | 'avisos' | 'lesiones';
/** v0.41: qué hace el ayudante con lo que está funcionando: te lo propone, lo cambia él solo o nada. */
type Adj = 'avisa' | 'solo' | 'no';
const ADJ_LABEL: [Adj, string][] = [['avisa', 'Me los propone'], ['solo', 'Los hace él'], ['no', 'Nada']];
/** Lo que propone en una parada. */
interface Prop { key: string; title: string; why: string; set?: AtkSet; plan?: DefPlan; sit?: number }
const STOP_LABEL: Record<StopCat, string> = { parciales: 'Parciales en contra o a favor', faltas: '4ª falta de los tuyos', cuartos: 'Inicio de cada cuarto', tiempos: 'Tiempos muertos', avisos: 'Avisos del ayudante', lesiones: 'Lesiones de los tuyos' };
// v0.25: los tiempos muertos ya no paran por defecto.
const DEFAULT_STOPS: Record<StopCat, boolean> = { parciales: true, faltas: true, cuartos: false, tiempos: false, avisos: true, lesiones: true };
/** Lo destacado para el relato cuando pasa rápido: triples, tapones, robos, tiempos muertos y cambios de periodo. */
function isHighlight(e: number[]): boolean {
  const t = e[0]!;
  if (t === EV.START || t === EV.END || t === EV.TIMEOUT || t === EV.INJ) return true;
  if (t === EV.MADE) return Math.floor((e[6]! % 100) / 10) === 3;
  if (t === EV.MISS) return Math.floor(e[6]! / 100) % 10 === 1;
  if (t === EV.TOV) return !!e[5];
  return false;
}
const SPEEDS: [string, string][] = [['3600', 'Lento'], ['2200', 'Normal'], ['1100', 'Rápido']];
const KIND: [keyof Tactics['shot'], string][] = [['three', 'Triples'], ['mid', 'Media'], ['paint', 'Pintura'], ['rim', 'Aro']];

/* ───────────── Pista completa ───────────── */

// Pista FIBA en decímetros: 280 × 150. El local ataca la canasta derecha y el visitante la izquierda.
const CL = 280;
const CW = 150;
const RIM_IN = -COURT.baseline; // 16 dm desde la línea de fondo
/** Coordenadas del tiro (x lateral, y desde el aro) a la pista completa. */
function toCourt(side: number, x: number, y: number): [number, number] {
  return side === 0 ? [CL - RIM_IN - y, CW / 2 + x] : [RIM_IN + y, CW / 2 - x];
}


function CourtMarks() {
  const r3 = COURT.three;
  const cy = CORNER_Y;
  const kl = COURT.ftLineY + RIM_IN; // largo de la zona: 5,8 m
  return (
    <g fill="none" stroke="var(--courtline)" strokeWidth="0.7">
      <rect x="0.5" y="0.5" width={CL - 1} height={CW - 1} />
      <line x1={CL / 2} y1="0" x2={CL / 2} y2={CW} />
      <circle cx={CL / 2} cy={CW / 2} r="18" />
      {/* Izquierda */}
      <rect x="0" y={CW / 2 - COURT.laneHalf} width={kl} height={COURT.laneHalf * 2} />
      <circle cx={kl} cy={CW / 2} r="18" />
      <path d={`M0 ${CW / 2 - COURT.corner}H${RIM_IN + cy}A${r3} ${r3} 0 0 1 ${RIM_IN + cy} ${CW / 2 + COURT.corner}H0`} />
      <path d={`M${RIM_IN} ${CW / 2 - COURT.rim}A${COURT.rim} ${COURT.rim} 0 0 1 ${RIM_IN} ${CW / 2 + COURT.rim}`} />
      <line x1={RIM_IN - 4} y1={CW / 2 - 9} x2={RIM_IN - 4} y2={CW / 2 + 9} strokeWidth="1.2" />
      <circle cx={RIM_IN} cy={CW / 2} r="2.3" stroke="#f08a3c" />
      {/* Derecha */}
      <rect x={CL - kl} y={CW / 2 - COURT.laneHalf} width={kl} height={COURT.laneHalf * 2} />
      <circle cx={CL - kl} cy={CW / 2} r="18" />
      <path d={`M${CL} ${CW / 2 - COURT.corner}H${CL - RIM_IN - cy}A${r3} ${r3} 0 0 0 ${CL - RIM_IN - cy} ${CW / 2 + COURT.corner}H${CL}`} />
      <path d={`M${CL - RIM_IN} ${CW / 2 - COURT.rim}A${COURT.rim} ${COURT.rim} 0 0 0 ${CL - RIM_IN} ${CW / 2 + COURT.rim}`} />
      <line x1={CL - RIM_IN + 4} y1={CW / 2 - 9} x2={CL - RIM_IN + 4} y2={CW / 2 + 9} strokeWidth="1.2" />
      <circle cx={CL - RIM_IN} cy={CW / 2} r="2.3" stroke="#f08a3c" />
    </g>
  );
}

const c2 = (x: number) => x.toFixed(1).replace('.', ',');
interface ShotEv { k: number; side: number; x: number; y: number; made: boolean; period: number; who: number; pts: number }

function LiveCourt({ shots, ink, period, shorts, names }: { shots: ShotEv[]; ink: [string, string]; period: number; shorts: [string, string]; names: Record<number, string> }) {
  const [scope, setScope] = useState<'q' | 'all'>('q');
  const visible = scope === 'all' ? shots : shots.filter((s) => s.period === period);
  const last = shots[shots.length - 1];
  const madePct = (side: number) => {
    const xs = visible.filter((s) => s.side === side);
    return xs.length ? `${xs.filter((s) => s.made).length}/${xs.length}` : '0/0';
  };
  return (
    <div className="court-live">
      <svg viewBox={`0 0 ${CL} ${CW}`} role="img" aria-label="Tiros del partido en la pista">
        <rect x="0" y="0" width={CL} height={CW} fill="var(--court)" rx="3" />
        <text x={CL * 0.25} y={CW / 2 + 4} textAnchor="middle" fontSize="13" fontWeight="800" fill={ink[1]} opacity="0.22">{shorts[1]}</text>
        <text x={CL * 0.75} y={CW / 2 + 4} textAnchor="middle" fontSize="13" fontWeight="800" fill={ink[0]} opacity="0.22">{shorts[0]}</text>
        <CourtMarks />
        {visible.map((s) => {
          const [cx, cy] = toCourt(s.side, s.x, s.y);
          const c = ink[s.side]!;
          return s.made
            ? <circle key={s.k} cx={cx} cy={cy} r="2.4" fill={c} stroke="rgba(0,0,0,0.55)" strokeWidth="0.5" opacity={s === last ? 1 : 0.85} />
            : <g key={s.k} stroke={c} strokeWidth="0.9" opacity={s === last ? 1 : 0.7}><line x1={cx - 1.8} y1={cy - 1.8} x2={cx + 1.8} y2={cy + 1.8} /><line x1={cx - 1.8} y1={cy + 1.8} x2={cx + 1.8} y2={cy - 1.8} /></g>;
        })}
        {last && (() => {
          const [cx, cy] = toCourt(last.side, last.x, last.y);
          const lx = Math.max(24, Math.min(CL - 24, cx));
          return (
            <g key={`p${last.k}`}>
              <circle className="pulse" cx={cx} cy={cy} r="2.4" stroke={ink[last.side]} />
              <text className="lbl" x={lx} y={cy < 14 ? cy + 11 : cy - 5} textAnchor="middle">
                {surnameOf(names[last.who] ?? '')} {last.made ? `+${last.pts}` : '✗'}
              </text>
            </g>
          );
        })()}
      </svg>
      <div className="row tight" style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <span className="small muted">● anotado · ✕ fallado · {shorts[1]} {madePct(1)} · {shorts[0]} {madePct(0)}</span>
        <Tabs<'q' | 'all'> small value={scope} onChange={setScope} options={[['q', 'Este cuarto'], ['all', 'Todo']]} />
      </div>
    </div>
  );
}

/** Evolución de la diferencia en el marcador (local − visitante) hasta la posesión actual. */
function GameFlow({ timeline, cursor, total, ink, shorts }: { timeline: Snapshot[]; cursor: number; total: number; ink: [string, string]; shorts: [string, string] }) {
  const W = 300;
  const H = 70;
  const pts = timeline.filter((t) => t.i <= cursor);
  const maxAbs = Math.max(8, ...timeline.map((t) => Math.abs(t.score[0] - t.score[1])));
  const X = (i: number) => (i / Math.max(1, total)) * W;
  const Y = (d: number) => H / 2 - (d / maxAbs) * (H / 2 - 4);
  const path = pts.map((t, k) => `${k ? 'L' : 'M'}${X(t.i).toFixed(1)} ${Y(t.score[0] - t.score[1]).toFixed(1)}`).join('');
  const qs = timeline.filter((t, k) => k > 0 && t.period !== timeline[k - 1]!.period).map((t) => t.i);
  const lastPt = pts[pts.length - 1];
  return (
    <div className="flow">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Evolución del marcador">
        <defs>
          <clipPath id="up"><rect x="0" y="0" width={W} height={H / 2} /></clipPath>
          <clipPath id="dn"><rect x="0" y={H / 2} width={W} height={H / 2} /></clipPath>
        </defs>
        {qs.map((i) => <line key={i} x1={X(i)} x2={X(i)} y1="0" y2={H} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--line-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {lastPt && (
          <>
            <path d={`${path}L${X(lastPt.i)} ${H / 2}L0 ${H / 2}Z`} fill={ink[0]} opacity="0.35" clipPath="url(#up)" />
            <path d={`${path}L${X(lastPt.i)} ${H / 2}L0 ${H / 2}Z`} fill={ink[1]} opacity="0.35" clipPath="url(#dn)" />
            <path d={path} fill="none" stroke="var(--ink)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      <div className="row tight small muted" style={{ justifyContent: 'space-between', marginTop: 0 }}>
        <span>▲ manda {shorts[0]}</span>
        <span>▼ manda {shorts[1]}</span>
      </div>
    </div>
  );
}

function Energy({ e }: { e: number }) {
  return <div className="fat"><i style={{ width: `${Math.round(e * 100)}%` }} className={e < 0.6 ? 'low' : e < 0.75 ? 'mid' : ''} /></div>;
}

/** Cara generada; los jugadores reales llevan solo su dorsal (no inventamos su aspecto). */
function PFace({ p, age, colors, size }: { p: Person; age: number; colors: string | null; size: number }) {
  if (p.origin === 'real') {
    const c = parseColors(colors);
    return <span className="face" style={{ width: size, height: size * 1.5, display: 'grid', placeItems: 'center', background: c[0], color: c[1], borderRadius: 8, fontWeight: 800 }}>{p.number ?? ''}</span>;
  }
  return <Face id={p.id} nationality={p.nationality} age={age} colors={colors} size={size} />;
}

/* ───────────── Pantalla ───────────── */

/* ───────────── Jugada animada (media pista) ───────────── */

/** Posición orientativa de cada hueco del quinteto (solo para dibujar de dónde sale el pase). */
const SLOT_XY: [number, number][] = [[75, 86], [128, 58], [22, 58], [136, 14], [96, 26]];
/** Media pista: el aro arriba. Coordenadas del tiro (x lateral, y desde el aro) → dibujo. */
const HX = (x: number) => 75 + x;
const HY = (y: number) => 16 + y;

function HalfCourt() {
  const r3 = COURT.three;
  return (
    <g fill="none" stroke="var(--courtline)" strokeWidth="0.7">
      <rect x="0.5" y="0.5" width="149" height="99" />
      <rect x={75 - COURT.laneHalf} y="0" width={COURT.laneHalf * 2} height={COURT.ftLineY + 16} />
      <circle cx="75" cy={COURT.ftLineY + 16} r="18" />
      <path d={`M${75 - COURT.corner} 0V${16 + CORNER_Y}A${r3} ${r3} 0 0 0 ${75 + COURT.corner} ${16 + CORNER_Y}V0`} />
      <path d={`M${75 - COURT.rim} 16A${COURT.rim} ${COURT.rim} 0 0 0 ${75 + COURT.rim} 16`} />
      <line x1="66" y1="12" x2="84" y2="12" strokeWidth="1.3" />
      <circle cx="75" cy="16" r="2.3" stroke="#f08a3c" strokeWidth="1" />
    </g>
  );
}

interface PlayEv { k: number; e: number[] }
/** v0.37: el último tiro o pérdida de la posesión anterior que se puede dibujar (−1 si no hay). */
function lastPlayIdx(pbp: number[][], cursor: number): number {
  for (let k = pbp.length - 1; k >= 0; k--) {
    const e = pbp[k]!;
    if (e[7]! >= cursor) continue;
    if (e[7]! < cursor - 1) return -1;
    if ((e[0] === EV.MADE || e[0] === EV.MISS || e[0] === EV.TOV) && hasPlay(e)) return k;
  }
  return -1;
}
/** La última acción, dibujada: quién tira y desde dónde, el pase si lo hubo, el defensor y el balón al aro. */
function PlayView({ ev, ink, side, people, snap, shorts }: { ev: PlayEv | null; ink: [string, string]; side: number; people: Map<number, Person>; snap: Snapshot; shorts: [string, string] }) {
  if (!ev) {
    return (
      <svg viewBox="0 0 150 100" className="playview" role="img" aria-label="Jugada">
        <rect width="150" height="100" fill="var(--court)" rx="3" />
        <HalfCourt />
        <text x="75" y="60" textAnchor="middle" className="ptxt">Pulsa «Jugar» para empezar</text>
      </svg>
    );
  }
  const e = ev.e;
  const type = e[0]!;
  const att = e[3]!;
  const color = ink[att]!;
  const dcolor = ink[1 - att]!;
  const num = (id: number) => String(people.get(id)?.number ?? '');
  const isShot = type === EV.MADE || type === EV.MISS;
  const x = isShot ? (Math.floor(e[6]! / 1000) % 1000) - 100 : 0;
  const y = isShot ? e[8] ?? 0 : 0;
  const pts = Math.floor((e[6]! % 100) / 10);
  const blocked = type === EV.MISS && Math.floor(e[6]! / 100) % 10 === 1;
  const sx = HX(x);
  const sy = HY(y);
  const passer = type === EV.MADE && e[5] ? e[5] : 0;
  const pIdx = passer ? Math.max(0, snap.court[att]!.indexOf(passer)) : 0;
  const [px, py] = SLOT_XY[pIdx] ?? SLOT_XY[0]!;
  const defId = isShot ? snap.match?.[att]?.[e[4]!] : undefined;
  const dx = sx + (75 - sx) * 0.12;
  const dy = sy + (16 - sy) * 0.18;
  const label = isShot ? (type === EV.MADE ? `+${pts}` : blocked ? 'TAPÓN' : 'FALLA') : type === EV.FT_MADE ? '+1' : type === EV.FT_MISS ? 'TL fallado' : type === EV.TOV ? 'PÉRDIDA' : type === EV.OREB ? 'REB. OF.' : type === EV.DREB ? 'REBOTE' : type === EV.FOUL ? 'FALTA' : type === EV.TIMEOUT ? 'TIEMPO MUERTO' : type === EV.ADJUST ? 'AJUSTE' : type === EV.INJ ? 'LESIÓN' : '';
  const good = type === EV.MADE || type === EV.FT_MADE;
  const k = ev.k;
  return (
    <svg viewBox="0 0 150 100" className="playview" role="img" aria-label="Última jugada">
      <rect width="150" height="100" fill="var(--court)" rx="3" />
      <HalfCourt />
      <text x="6" y="96" className="ptag" fill={color}>{shorts[att]} ataca</text>
      {isShot && (
        <g key={k}>
          {passer > 0 && (
            <>
              <circle cx={px} cy={py} r="4.2" fill={color} stroke="#000" strokeOpacity="0.4" strokeWidth="0.5" />
              <text x={px} y={py + 1.6} textAnchor="middle" className="pnum">{num(passer)}</text>
              <line x1={px} y1={py} x2={sx} y2={sy} stroke="#fff" strokeWidth="0.7" strokeDasharray="2 1.5" opacity="0.85" />
            </>
          )}
          {defId && (
            <>
              <circle cx={dx} cy={dy} r="4.2" fill={dcolor} stroke="#000" strokeOpacity="0.4" strokeWidth="0.5" />
              <text x={dx} y={dy + 1.6} textAnchor="middle" className="pnum">{num(defId)}</text>
            </>
          )}
          <circle cx={sx} cy={sy} r="5" fill={color} stroke="#fff" strokeWidth="0.8" />
          <text x={sx} y={sy + 1.8} textAnchor="middle" className="pnum">{num(e[4]!)}</text>
          <circle r="1.9" fill="#f08a3c" stroke="#5a2a0a" strokeWidth="0.4">
            <animateMotion dur="0.75s" fill="freeze" begin={passer ? '0.35s' : '0s'} path={`M${sx} ${sy} Q${(sx + 75) / 2} ${Math.min(sy, 16) - 18} ${blocked ? dx : 75} ${blocked ? dy : 16}`} />
          </circle>
        </g>
      )}
      {label && (
        <text key={`t${k}`} x="75" y={isShot && sy < 50 ? 72 : 46} textAnchor="middle" className={`pbig ${good ? 'ok' : ''}`} style={good ? { fill: color } : undefined}>
          {label}
          <animate attributeName="opacity" from="0" to="1" dur="0.3s" begin={isShot ? '0.9s' : '0s'} fill="freeze" />
        </text>
      )}
    </svg>
  );
}

/* ───────────── Estadísticas en directo ───────────── */

interface LB { pts: number; m2: number; a2: number; m3: number; a3: number; ftm: number; fta: number; orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number; sec: number }
/**
 * v0.13: qué avisos del ayudante hay en un momento (solo las claves, sin acciones). Se usa para que «Solo claves»
 * pare cuando aparece un aviso nuevo y puedas reaccionar. Mismas condiciones que los avisos de la pantalla.
 */
function warnKeys(t: Snapshot, box: Map<number, LB>, roster: [number[], number[]], side: 0 | 1, specialId: number | null, focus: string | undefined, runMin = 8): Set<string> {
  const other = (1 - side) as 0 | 1;
  const out = new Set<string>();
  const b = (id: number) => box.get(id) ?? zero();
  const sum = (ids: number[], f: (x: LB) => number) => ids.reduce((a, id) => a + f(b(id)), 0);
  for (const id of t.court[side]) {
    if ((t.energy[id] ?? 1) < 0.6) out.add(`e${id}`);
    const f = t.fouls[id] ?? 0;
    if (f >= 4 || (f >= 3 && t.period <= 2)) out.add(`f${id}`);
  }
  // v0.26: el aviso de parcial usa el mismo tamaño que elegiste en Paradas.
  if (t.run[other] >= runMin) out.add('run');
  const hot = hotOnCourt(t.court[other], box);
  if (hot !== undefined && specialId !== hot) out.add(`hot${hot}`);
  const o3 = hotThree(sum(roster[other], (x) => x.m3), sum(roster[other], (x) => x.a3));
  if (o3 && focus !== 'perimetro') out.add(o3 === 2 ? 't3+' : 't3');
  const o2a = sum(roster[other], (x) => x.a2);
  if (hotTwo(sum(roster[other], (x) => x.m2), o2a) && focus !== 'pintura') out.add('t2');
  if (sum(roster[side], (x) => x.tov) >= 10 && t.period <= 3) out.add('tov');
  return out;
}
/** v0.32: el rival en pista que está on fire (12 puntos o más con la mitad de sus tiros de campo dentro); el que más lleve. */
function hotOnCourt(court: number[], box: Map<number, LB>): number | undefined {
  let best: number | undefined;
  for (const id of court) {
    const x = box.get(id);
    if (!x) continue;
    const fga = x.a2 + x.a3;
    if (x.pts >= 12 && fga > 0 && (x.m2 + x.m3) / fga >= 0.5 && (best === undefined || x.pts > box.get(best)!.pts)) best = id;
  }
  return best;
}
/** «3/5»: triples (o tiros de dos) metidos e intentados por el rival hasta esa jugada. */
function tally(sim: Sim, upTo: number, side: number, three: boolean): string {
  let m = 0, a = 0;
  for (const e of sim.pbp) if (e[7]! < upTo && e[3] !== side && (e[0] === EV.MADE || e[0] === EV.MISS) && (Math.floor((e[6]! % 100) / 10) === 3) === three) { a++; if (e[0] === EV.MADE) m++; }
  return `${m}/${a}`;
}
const zero = (): LB => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, sec: 0 });
function liveBox(sim: Sim, cursor: number): Map<number, LB> {
  const m = new Map<number, LB>();
  const g = (id: number) => m.get(id) ?? m.set(id, zero()).get(id)!;
  for (const e of sim.pbp) {
    if (e[7]! >= cursor) break;
    const t = e[0]!;
    const three = Math.floor((e[6]! % 100) / 10) === 3;
    if (t === EV.MADE) {
      const b = g(e[4]!);
      b.pts += three ? 3 : 2;
      if (three) { b.m3++; b.a3++; } else { b.m2++; b.a2++; }
      if (e[5]) g(e[5]).ast++;
    } else if (t === EV.MISS) {
      const b = g(e[4]!);
      if (three) b.a3++; else b.a2++;
      if (Math.floor(e[6]! / 100) % 10 === 1 && e[5]) g(e[5]).blk++;
    } else if (t === EV.FT_MADE) { const b = g(e[4]!); b.pts++; b.ftm++; b.fta++; }
    else if (t === EV.FT_MISS) g(e[4]!).fta++;
    else if (t === EV.OREB) g(e[4]!).orb++;
    else if (t === EV.DREB) g(e[4]!).drb++;
    else if (t === EV.TOV) { g(e[4]!).tov++; if (e[5]) g(e[5]).stl++; }
    else if (t === EV.FOUL) g(e[4]!).pf++;
  }
  // Minutos: tiempo entre fotos de posesión consecutivas, para quien estaba en pista.
  const tl = sim.timeline;
  for (let i = 1; i < tl.length && tl[i]!.i <= cursor; i++) {
    const a = tl[i - 1]!;
    const b = tl[i]!;
    const dt = a.period === b.period ? a.clock - b.clock : a.clock;
    for (const id of [...a.court[0], ...a.court[1]]) g(id).sec += Math.max(0, dt);
  }
  return m;
}
const val = (b: LB) => b.pts + b.orb + b.drb + b.ast + b.stl + b.blk - (b.a2 - b.m2) - (b.a3 - b.m3) - (b.fta - b.ftm) - b.tov - b.pf;

/** Rachas: tiros seguidos anotados o fallados de cada jugador hasta ahora (solo tiros de campo). */
function streaks(pbp: number[][]): Map<number, number> {
  const m = new Map<number, number>();
  for (const e of pbp) {
    if (e[0] !== EV.MADE && e[0] !== EV.MISS) continue;
    const id = e[4]!;
    const cur = m.get(id) ?? 0;
    m.set(id, e[0] === EV.MADE ? (cur > 0 ? cur + 1 : 1) : cur < 0 ? cur - 1 : -1);
  }
  return m;
}

/**
 * v0.13: resumen del partido en directo: comparación de los dos equipos, quién lleva más de cada cosa,
 * quién está en racha o frío y a quién hay que vigilar (faltas y cansancio).
 */
function LiveSummary({ box, roster, people, snap, side, shorts, ink, pbp }: { box: Map<number, LB>; roster: [number[], number[]]; people: Map<number, Person>; snap: Snapshot; side: 0 | 1; shorts: [string, string]; ink: [string, string]; pbp: number[][] }) {
  const b = (id: number) => box.get(id) ?? zero();
  const sum = (ids: number[], f: (x: LB) => number) => ids.reduce((a, id) => a + f(b(id)), 0);
  // Apellido corto: el primero, pero con su partícula si la lleva (El Amin, De Colo, Van Rossom).
  const nm = (id: number) => {
    const w = (people.get(id)?.name ?? '').trim().split(/\s+/).slice(1);
    if (!w.length) return people.get(id)?.name ?? '';
    return /^(el|al|de|da|del|di|do|dos|du|la|le|van|von|der|mc|st\.?)$/i.test(w[0]!) && w[1] ? `${w[0]} ${w[1]}` : w[0]!;
  };
  const t = (ids: number[]) => {
    const fgm = sum(ids, (x) => x.m2 + x.m3), fga = sum(ids, (x) => x.a2 + x.a3);
    return {
      fg: fga ? fgm / fga : 0, fgTxt: `${fgm}/${fga}`,
      t3: sum(ids, (x) => x.a3) ? sum(ids, (x) => x.m3) / sum(ids, (x) => x.a3) : 0, t3Txt: `${sum(ids, (x) => x.m3)}/${sum(ids, (x) => x.a3)}`,
      reb: sum(ids, (x) => x.orb + x.drb), orb: sum(ids, (x) => x.orb), ast: sum(ids, (x) => x.ast), tov: sum(ids, (x) => x.tov), stl: sum(ids, (x) => x.stl + x.blk),
    };
  };
  const T = [t(roster[0]), t(roster[1])];
  const rows: { label: string; a: number; b: number; ta?: string; tb?: string; low?: boolean; pct?: boolean }[] = [
    { label: 'Tiro de campo', a: T[0]!.fg, b: T[1]!.fg, ta: T[0]!.fgTxt, tb: T[1]!.fgTxt, pct: true },
    { label: 'Triples', a: T[0]!.t3, b: T[1]!.t3, ta: T[0]!.t3Txt, tb: T[1]!.t3Txt, pct: true },
    { label: 'Rebotes', a: T[0]!.reb, b: T[1]!.reb, ta: `${T[0]!.reb} (${T[0]!.orb} of.)`, tb: `${T[1]!.reb} (${T[1]!.orb} of.)` },
    { label: 'Asistencias', a: T[0]!.ast, b: T[1]!.ast },
    { label: 'Pérdidas', a: T[0]!.tov, b: T[1]!.tov, low: true },
    { label: 'Robos y tapones', a: T[0]!.stl, b: T[1]!.stl },
  ];
  const lead = (ids: number[], f: (x: LB) => number) => {
    const id = [...ids].sort((x, y) => f(b(y)) - f(b(x)))[0];
    return id !== undefined && f(b(id)) > 0 ? { id, v: f(b(id)) } : null;
  };
  const st = streaks(pbp);
  const other = (1 - side) as 0 | 1;
  // v0.26: en vez de rachas sueltas, lo que sirve para decidir: quién te hace daño, a quién de los tuyos no le entra y quién está en riesgo.
  const danger = [...roster[other]].filter((id) => b(id).pts >= 8).sort((x, y) => b(y).pts - b(x).pts).slice(0, 2);
  const cold = [...roster[side]].filter((id) => b(id).a2 + b(id).a3 >= 5 && (b(id).m2 + b(id).m3) / (b(id).a2 + b(id).a3) < 0.3).slice(0, 2);
  const watch = snap.court[side].filter((id) => (snap.fouls[id] ?? 0) >= (snap.period <= 2 ? 3 : 4) || (snap.energy[id] ?? 1) < 0.65);
  return (
    <section className="lsum">
      <div className="lsum-head"><b style={{ color: txt(ink[0]) }}>{shorts[0]}</b><span /><b style={{ color: txt(ink[1]) }}>{shorts[1]}</b></div>
      {rows.map((r) => {
        const tot = r.a + r.b || 1;
        const better = r.a === r.b ? -1 : (r.low ? r.a < r.b : r.a > r.b) ? 0 : 1;
        return (
          <div key={r.label} className="lsum-row">
            <span className={better === 0 ? 'b' : ''}>{r.ta ?? (r.pct ? `${Math.round(r.a * 100)} %` : r.a)}{r.pct && r.ta ? <small> {Math.round(r.a * 100)} %</small> : null}</span>
            <span className="lsum-mid">
              <small>{r.label}</small>
              <span className="lsum-bar"><i style={{ width: `${(r.a / tot) * 100}%`, background: ink[0] }} /><i style={{ width: `${(r.b / tot) * 100}%`, background: ink[1] }} /></span>
            </span>
            <span className={better === 1 ? 'b' : ''}>{r.tb ?? (r.pct ? `${Math.round(r.b * 100)} %` : r.b)}{r.pct && r.tb ? <small> {Math.round(r.b * 100)} %</small> : null}</span>
          </div>
        );
      })}
      <div className="lsum-leaders">
        {([['Puntos', (x: LB) => x.pts], ['Rebotes', (x: LB) => x.orb + x.drb], ['Asist.', (x: LB) => x.ast]] as [string, (x: LB) => number][]).map(([label, f]) => {
          const a = lead(roster[0], f), c = lead(roster[1], f);
          return (
            <div key={label} className="lsum-row lead">
              <span>{a ? <>{nm(a.id)} <b>{a.v}</b></> : '—'}</span>
              <span className="lsum-mid"><small>{label}</small></span>
              <span>{c ? <>{nm(c.id)} <b>{c.v}</b></> : '—'}</span>
            </div>
          );
        })}
      </div>
      {(danger.length > 0 || cold.length > 0 || watch.length > 0) && (
        <div className="lsum-notes2 small">
          {danger.length > 0 && <div><span className="nl">Daño</span>{danger.map((id, i) => <span key={id}>{i > 0 && ' · '}<b>{nm(id)}</b> {b(id).pts} <small className="muted">({b(id).m2 + b(id).m3}/{b(id).a2 + b(id).a3}{b(id).a3 ? `, ${b(id).m3}/${b(id).a3} T3` : ''})</small>{(st.get(id) ?? 0) >= 3 ? ' ' : ''}</span>)}</div>}
          {cold.length > 0 && <div><span className="nl">Frío</span>{cold.map((id, i) => <span key={id}>{i > 0 && ' · '}<b>{nm(id)}</b> <small className="muted">{b(id).m2 + b(id).m3}/{b(id).a2 + b(id).a3}</small></span>)}</div>}
          {watch.length > 0 && <div><span className="nl">Ojo</span>{watch.map((id, i) => <span key={id}>{i > 0 && ' · '}<b>{nm(id)}</b> <small className="muted">{(snap.fouls[id] ?? 0) >= 3 ? `${snap.fouls[id]} faltas` : `energía ${Math.round((snap.energy[id] ?? 1) * 100)} %`}</small></span>)}</div>}
        </div>
      )}
    </section>
  );
}

type ScoutReport = NonNullable<ReturnType<typeof SC.scoutRival>>;
/** v0.13: sugerencias del ayudante en directo: las del informe del rival y las del momento (mano caliente). */
function LiveAdvice({ gameId, extra, disabled, onApply }: { gameId: number; extra: { text: string; advice: SC.Advice }[]; disabled: boolean; onApply: (a: SC.Advice) => void }) {
  const { data } = useData<ScoutReport | null>('scoutRival', { gameId }, [gameId]);
  const [done, setDone] = useState<Set<string>>(new Set());
  // El ataque y la defensa ya tienen aquí su propio plan, con lo que está pasando: de la previa solo se repite lo que no cambia.
  const list = [...extra, ...(data?.advice ?? []).filter((t) => t.advice.kind === 'matchup' || t.advice.kind === 'pace' || t.advice.kind === 'offense' || t.advice.kind === 'offauto')];
  if (!list.length) return null;
  return (
    <section className="report">
      <h3>El ayudante sugiere</h3>
      <ul className="plain advice">
        {list.map((a) => (
          <li key={a.text}>
            <span>{a.text}</span>
            <button className="sec" disabled={disabled || done.has(a.text)} onClick={() => { onApply(a.advice); setDone(new Set([...done, a.text])); }}>{done.has(a.text) ? '✓' : 'Aplicar'}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LiveBox({ ids, box, people, onCourt, title }: { ids: number[]; box: Map<number, LB>; people: Map<number, Person>; onCourt: number[]; title: string }) {
  const rows = ids.map((id) => ({ id, b: box.get(id) ?? zero() })).sort((x, y) => Number(onCourt.includes(y.id)) - Number(onCourt.includes(x.id)) || y.b.sec - x.b.sec);
  const tot = rows.reduce((a, r) => { for (const k of Object.keys(a) as (keyof LB)[]) a[k] += r.b[k]; return a; }, zero());
  return (
    <section>
      <h3>{title}</h3>
      <div className="tbl">
        <table className="livebox">
          <thead><tr><th className="l">Jugador</th><th>MIN</th><th>PTS</th><th>T2</th><th>T3</th><th>T1</th><th>REB</th><th>AST</th><th>ROB</th><th>TAP</th><th>PÉR</th><th>FC</th><th>VAL</th></tr></thead>
          <tbody>
            {rows.map(({ id, b }) => (
              <tr key={id} className={onCourt.includes(id) ? 'oncourt-row' : ''}>
                <td className="l">{onCourt.includes(id) ? '● ' : ''}{shortName(people.get(id)?.name ?? '')}</td>
                <td>{Math.floor(b.sec / 60)}</td><td><b>{b.pts}</b></td><td>{b.m2}/{b.a2}</td><td>{b.m3}/{b.a3}</td><td>{b.ftm}/{b.fta}</td>
                <td>{b.orb + b.drb}</td><td>{b.ast}</td><td>{b.stl}</td><td>{b.blk}</td><td>{b.tov}</td><td className={b.pf >= 4 ? 'bad' : ''}>{b.pf}</td><td>{val(b)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td className="l">Total</td><td></td><td>{tot.pts}</td><td>{tot.m2}/{tot.a2}</td><td>{tot.m3}/{tot.a3}</td><td>{tot.ftm}/{tot.fta}</td><td>{tot.orb + tot.drb}</td><td>{tot.ast}</td><td>{tot.stl}</td><td>{tot.blk}</td><td>{tot.tov}</td><td>{tot.pf}</td><td>{val(tot)}</td></tr></tfoot>
        </table>
      </div>
    </section>
  );
}

/* ───────────── Avisos del ayudante ───────────── */

interface Warn { key: string; text: string; act?: { label: string; run: () => void } }

/* ───────────── Pantalla ───────────── */

type LTab = 'jugada' | 'cambios' | 'tactica' | 'stats' | 'tiros' | 'relato' | 'previa';

/** v0.34: color de un equipo como texto: acercado al de la letra para que se lea en claro y en oscuro. */
const txt = (c: string | undefined) => (c ? `color-mix(in srgb, ${c} 55%, var(--ink))` : undefined);

/** v0.38: tocar a uno en «Jugar para»: lo pone, lo suma como segundo o lo quita. */
const pickPair = (s: AtkSet, id: number): Pick<AtkSet, 'focus' | 'focus2'> => {
  const cur = [s.focus, s.focus2].filter((x): x is number => !!x && x > 0);
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-2);
  return { focus: next[0] ?? null, focus2: next[1] ?? null };
};

export function LiveScreen({ nav, onDone }: { nav: Nav; onDone: (gameId: number) => void }) {
  const [gameId, setGameId] = useState<number | undefined>(undefined);
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [ivs, setIvs] = useState<Intervention[]>([]);
  const [sim, setSim] = useState<Sim | null>(null);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = usePersist('live.vel', '2200');
  // v0.41: dos formas de verlo, con la misma parada en los avisos: deprisa hasta lo importante o jugada a jugada.
  const [mode, setMode] = usePersist<'claves' | 'poco'>('live.modo', 'claves');
  const keyMode = mode === 'claves';
  const [adj, setAdj] = usePersist<Adj>('live.ajustes', 'avisa');
  /** Preguntando al ayudante en un repaso (el partido espera la respuesta). */
  const [asking, setAsking] = useState(false);
  const [props, setProps] = useState<{ at: number; xs: Prop[] } | null>(null);
  const asked = useRef(new Set<number>());
  const refused = useRef(new Set<string>());
  /** Avisos que ya has visto en una parada: no se repiten en la siguiente. */
  const seenWarns = useRef(new Set<string>());
  const [done, setDone] = useState<string[]>([]);
  const [showCourt, setShowCourt] = usePersist('live.court2', false);
  // v0.37: ver cada jugada en la pista: el partido espera a que acabe.
  const [watchAll, setWatchAll] = usePersist('live.watch', true);
  const [seenPlay, setSeenPlay] = useState(-1);
  const [tab, setTab] = useState<LTab>('previa');
  // v0.33: la táctica en directo, en pestañas (ataque, defensa, y planes y ayudante).
  const [tacTab, setTacTab] = useSticky<'atq' | 'def' | 'mas'>('live.tac', 'def');
  const [pick, setPick] = useState<number | null>(null);
  const [subRole, setSubRole] = useState<SubRole>('normal');
  const [tac, setTac] = useState<Tactics | null>(null);
  const [auto, setAuto] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // v0.37: consejos de ataque que ya has aplicado o quitado en este partido.
  const [tipsOff, setTipsOff] = useState<Set<string>>(new Set());
  const hideTip = (k: string) => setTipsOff((x) => new Set([...x, k]));
  // Momentos clave (v0.10): se para con 2 minutos y partido apretado, y en el último ataque.
  const [clutchStop, setClutchStop] = usePersist('live.clutch', true);
  // v0.25: las paradas y el tamaño del parcial se guardan en el dispositivo.
  const [stopsCfg, setStopsCfg] = usePersist<Record<StopCat, boolean>>('live.stops2', DEFAULT_STOPS);
  const [runStop, setRunStop] = usePersist<number>('live.runStop', 8);
  const [stop, setStop] = useState<{ from: number; at: number } | null>(null);
  const lastStop = useRef(0);
  const [moment, setMoment] = useState<string | null>(null);
  const seenMoments = useRef(new Set<string>());
  const prevCursor = useRef(0);

  useEffect(() => {
    setInfo(undefined);
    setSim(null);
    setIvs([]);
    setCursor(0);
    setPlaying(false);
    setTab('previa');
    void call<Info | null>('liveStart', { gameId }).then(async (i) => {
      setInfo(i);
      if (i) {
        const clubId = i.userSide === 0 ? i.game.home_id : i.game.away_id;
        const t = await call<Tactics>('tactics', { clubId });
        setTac({ ...DEFAULT_TACTICS, ...t, defense: { ...DEFAULT_DEFENSE, ...t.defense, mark: null, special: null, special2: null, matchups: {} } });
      }
    }).catch((e: Error) => setErr(e.message));
  }, [gameId]);
  useEffect(() => {
    seenMoments.current = new Set();
    setMoment(null);
    setStop(null);
    lastStop.current = 0;
    setProps(null);
    setAsking(false);
    asked.current = new Set();
    refused.current = new Set();
    seenWarns.current = new Set();
    setDone([]);
  }, [gameId]);
  useEffect(() => {
    const was = prevCursor.current;
    prevCursor.current = cursor;
    if (!sim || !info || !clutchStop || cursor !== was + 1 || cursor >= sim.timeline.length - 1) return;
    const t = sim.timeline[cursor]!;
    const gap = Math.abs(t.score[0] - t.score[1]);
    const k = t.period >= 4 && t.clock <= 24 && gap <= 3 ? `last-${t.period}` : t.period >= 4 && t.clock <= 120 && gap <= 5 ? `2min-${t.period}` : null;
    if (k && !seenMoments.current.has(k)) {
      seenMoments.current.add(k);
      if (k.startsWith('last')) seenMoments.current.add(`2min-${t.period}`);
      setPlaying(false);
      setMoment(k);
    }
  }, [cursor, sim, info, clutchStop]);
  useEffect(() => {
    if (!info) return;
    void call<Sim>('liveSim', { interventions: ivs }).then(setSim).catch((e: Error) => setErr(e.message));
  }, [info, ivs]);
  const defT = useDefTable(info?.game.id, tac?.defense ?? DEFAULT_DEFENSE);
  // v0.38: el segundo repasa el ataque cada 6 jugadas y siempre que paras (los datos se preparan más abajo, al pintar).
  const atkArgs = useRef<Record<string, unknown> | null>(null);
  const [later, setLater] = useState(-99);
  const [ask, setAsk] = useState('');
  const atkNow = useAttackNow(ask ? atkArgs.current : null, ask);
  useEffect(() => { setAsk(`${gameId}|${playing ? Math.floor(cursor / 6) : cursor}|${ivs.length}`); }, [gameId, cursor, playing, ivs.length]);
  const last = sim ? sim.timeline.length - 1 : 0;
  // v0.13: al llegar al final el partido se guarda solo y se abre su hoja de estadísticas.
  const auto0 = useRef<number | null>(null);
  const startRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!info || !tac || !sim || auto0.current === info.game.id) return;
    auto0.current = info.game.id;
    if (adj === 'solo' && !(tac.atkAuto && tac.defAuto)) startRef.current?.();
  }, [info, tac, sim, adj]);
  const saveRef = useRef<(() => Promise<void>) | null>(null);
  const autoSaved = useRef(false);
  useEffect(() => {
    autoSaved.current = false;
  }, [gameId]);
  useEffect(() => {
    if (!sim || last <= 0 || cursor < last || autoSaved.current) return;
    autoSaved.current = true;
    void saveRef.current?.();
  }, [cursor, last, sim]);

  // v0.20: paradas con motivo (parciales, faltas de los tuyos, cuartos, tiempos muertos, avisos del ayudante). Los
  // finales apretados no paran en cada jugada: se ven a velocidad normal (y para el «momento clave»).
  const keyInfo = useMemo(() => {
    const stop = new Map<number, { cat: StopCat; text: string }[]>();
    const slow = new Set<number>();
    /** v0.41: cuándo repasa el ayudante: al empezar cada cuarto y a la mitad (menos al final, que ya está el momento clave). */
    const checks = new Set<number>();
    if (!sim || !info) return { stop, slow, checks };
    const push = (i: number, cat: StopCat, text: string) => stop.set(i, [...(stop.get(i) ?? []), { cat, text }]);
    const sh = [info.clubs.find((c) => c.id === info.game.home_id)?.short ?? '', info.clubs.find((c) => c.id === info.game.away_id)?.short ?? ''];
    const nm = (id: number) => shortName(info.people.find((p) => p.id === id)?.name ?? '');
    const side = info.userSide;
    let prev: Snapshot | null = null;
    for (const t of sim.timeline) {
      const margin = Math.abs(t.score[0] - t.score[1]);
      if (t.period >= 4 && t.clock <= 150 && margin <= 8) slow.add(t.i);
      if (prev && t.i >= 16 && t.period <= 4 && (t.period !== prev.period || (t.clock <= 300 && prev.clock > 300))) checks.add(t.i);
      if (prev) {
        for (const s2 of [0, 1] as const) if (t.run[s2] >= runStop && prev.run[s2] < runStop) push(t.i, 'parciales', `Parcial ${t.run[s2]}-0 de ${sh[s2]}`);
        if (t.period !== prev.period) push(t.i, 'cuartos', t.period === 3 ? 'Vuelta del descanso' : t.period <= 4 ? `Empieza el ${t.period}º cuarto` : 'Empieza la prórroga');
        for (const id of t.court[side]) if ((t.fouls[id] ?? 0) >= 4 && (prev.fouls[id] ?? 0) < 4) push(t.i, 'faltas', `4ª falta de ${nm(id)}`);
      }
      prev = t;
    }
    for (const e of sim.pbp) if (e[0] === EV.TIMEOUT) push(e[7]! + 1, 'tiempos', `Tiempo muerto de ${sh[e[3]!]}${e[6] ? ' (automático)' : ''}`);
    // v0.24: lesiones durante el partido.
    for (const e of sim.pbp) if (e[0] === EV.INJ && e[3] === side) push(e[7]! + 1, 'lesiones', `${nm(e[4]!)} se ha lesionado y no puede seguir`);
    // v0.13: también para cuando el ayudante tiene un aviso nuevo.
    let before = new Set<string>();
    const said = new Set<string>(); // los avisos, una vez cada uno
    for (const t of sim.timeline) {
      if (t.i === 0) continue;
      const now = warnKeys(t, liveBox(sim, t.i), info.roster, side, tac?.defense?.special?.id ?? null, tac?.defense?.focus, runStop);
      // v0.32: solo paran los avisos que piden una decisión (nunca el cansancio), y diciendo cuál.
      for (const k of now) {
        if (before.has(k) || k.startsWith('e') || said.has(k) || (tac?.defAuto && adj === 'solo' && /^(hot|t)/.test(k))) continue;
        said.add(k === 'run' ? `run${t.i}` : k); // v0.41: cada aviso, una vez (el mismo jugador no para el partido cada vez que vuelve a pista)
        const why = k.startsWith('hot') ? `${nm(Number(k.slice(3)))} está on fire` : k.startsWith('f') ? `${nm(Number(k.slice(1)))} se carga de faltas` : k === 'run' ? 'Parcial en contra' : k === 't3' || k === 't3+' ? `El rival está acertado de tres (${tally(sim, t.i, side, true)})` : k === 't2' ? `El rival anota mucho de dos (${tally(sim, t.i, side, false)})` : k === 'tov' ? 'Demasiadas pérdidas' : '';
        if (why) { push(t.i, 'avisos', `Aviso del ayudante: ${why}`); break; }
      }
      before = now;
    }
    return { stop, slow, checks };
  }, [sim, info, tac, runStop, adj]);
  const keys = useMemo(() => new Set([...keyInfo.stop].filter(([, rs]) => rs.some((r) => stopsCfg[r.cat] ?? DEFAULT_STOPS[r.cat])).map(([i]) => i)), [keyInfo, stopsCfg]);

  useEffect(() => {
    if (!playing || !sim) return;
    if (cursor >= last) {
      setPlaying(false);
      return;
    }
    if (asking) return;
    const delay = keyMode && !keys.has(cursor + 1) && !keyInfo.slow.has(cursor + 1) ? 25 : Number(speed);
    // v0.37: viendo las jugadas en la pista, se espera a que acabe la de ahora (menos cuando se pasa rápido).
    if (showCourt && watchAll && tab === 'jugada' && delay > 25) { const k = lastPlayIdx(sim.pbp, cursor); if (k >= 0 && k !== seenPlay) return; }
    const t = setTimeout(() => {
      const nx = Math.min(last, cursor + 1);
      setCursor(nx);
      if (adj === 'avisa' && keyInfo.checks.has(nx) && !asked.current.has(nx)) { asked.current.add(nx); setAsking(true); }
      if (keys.has(nx)) {
        setPlaying(false);
        setStop({ from: lastStop.current, at: nx });
        lastStop.current = nx;
      }
    }, delay);
    return () => clearTimeout(t);
  }, [playing, cursor, sim, speed, last, keyMode, keys, keyInfo, showCourt, watchAll, seenPlay, tab, asking, adj]);
  // El ayudante contesta con el partido parado en esa jugada: si propone algo, se queda la tarjeta; si no, sigue.
  const consult = useRef<(() => Promise<Prop[]>) | null>(null);
  useEffect(() => {
    if (!asking) return;
    let alive = true;
    const at = cursor;
    void (consult.current?.() ?? Promise.resolve([])).catch(() => [] as Prop[]).then((xs) => {
      if (!alive) return;
      const fresh = xs.filter((x) => !refused.current.has(x.key));
      if (fresh.length) {
        setPlaying(false);
        setProps({ at, xs: fresh });
        setStop({ from: Math.min(lastStop.current, at), at });
        lastStop.current = at;
      }
      setAsking(false);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);

  const people = useMemo(() => new Map(info?.people.map((p) => [p.id, p]) ?? []), [info]);
  const names = useMemo(() => Object.fromEntries(info?.people.map((p) => [p.id, p.name]) ?? []), [info]);
  const box = useMemo(() => (sim ? liveBox(sim, cursor) : new Map<number, LB>()), [sim, cursor]);
  const shots = useMemo<ShotEv[]>(() => {
    const out: ShotEv[] = [];
    (sim?.pbp ?? []).forEach((e, k) => {
      if (e[7]! >= cursor || (e[0] !== EV.MADE && e[0] !== EV.MISS)) return;
      out.push({ k, side: e[3]!, x: (Math.floor(e[6]! / 1000) % 1000) - 100, y: e[8] ?? 0, made: e[0] === EV.MADE, period: e[1]!, who: e[4]!, pts: Math.floor((e[6]! % 100) / 10) });
    });
    return out;
  }, [sim, cursor]);

  if (info === undefined) return <Loading error={err} />;
  if (info === null) {
    return (
      <div>
        <button className="back" onClick={nav.back}>‹ Volver</button>
        <p className="muted">Tu equipo no juega en el próximo día de partidos.</p>
      </div>
    );
  }
  if (!sim || !tac) return <Loading error={err} />;
  const side = info.userSide;
  const other = (1 - side) as 0 | 1;
  const snap = sim.timeline[Math.min(cursor, last)]!;
  const finished = cursor >= last;
  const club = (i: 0 | 1) => info.clubs.find((c) => c.id === (i === 0 ? info.game.home_id : info.game.away_id))!;
  const ink = teamInk(club(0).colors, club(1).colors);
  const shorts: [string, string] = [club(0).short, club(1).short];
  const add = (iv: Omit<Intervention, 'at' | 'side'>) => {
    setPlaying(false);
    setIvs((xs) => [...xs, { ...(iv as Intervention), at: cursor, side }]);
  };
  const def = tac.defense!;
  // v0.36: con la defensa «Según el rival», tocar un emparejamiento no la apaga; elegir sistema, prioridad o marcaje, sí.
  const setDefense = (d: Defense, keepAuto = false) => { const a = keepAuto && !!tac.defAuto; setTac({ ...tac, defense: d, defAuto: a }); add({ kind: 'defense', defense: d, auto: a } as Intervention); };
  const setDefAuto = () => { setTac({ ...tac, defAuto: true, defense: { ...def, special: null } }); add({ kind: 'defense', defense: { ...def, special: null }, auto: true } as Intervention); };
  const handOver = () => {
    const d: Defense = { ...def, special: null };
    setTac({ ...tac, atkAuto: true, defAuto: true, defense: d });
    add({ kind: 'atkset', set: FREE_SET, auto: true } as Intervention);
    add({ kind: 'defense', defense: d, auto: true } as Intervention);
  };
  startRef.current = handOver;
  /** Órdenes que no has dado tú (las del ayudante al empezar). */
  const untouched = cursor === 0 && ivs.every((iv) => (iv.kind === 'atkset' || iv.kind === 'defense') && iv.auto);
  const setAttack = (target: AttackPlan) => putSet({ ...mySet, attack: target });
  const court = snap.court[side];
  const opp = snap.court[other];
  const pickSlot = pick !== null ? court.indexOf(pick) : -1;
  // Banquillo: si has elegido a quién cambiar, primero los de su posición (por su media en ese puesto) y luego el resto por media.
  const pickPos = pick !== null ? [people.get(pick)?.pos1, info.meta[pick]?.pos2].filter(Boolean) as string[] : [];
  const samePos = (id: number) => pickPos.includes(people.get(id)?.pos1 ?? '') || pickPos.includes(info.meta[id]?.pos2 ?? '');
  // v0.24: lesionados hasta este momento (no pueden volver a entrar).
  const injured = new Set(sim.pbp.filter((e) => e[0] === EV.INJ && e[7]! < cursor).map((e) => e[4]!));
  const isOut = (id: number) => (snap.fouls[id] ?? 0) >= 5 || injured.has(id);
  const bench = info.roster[side].filter((id) => !court.includes(id)).sort((a, b) =>
    Number(isOut(a)) - Number(isOut(b)) ||
    (pick !== null ? Number(samePos(b)) - Number(samePos(a)) : 0) ||
    (pick !== null && samePos(a) && pickSlot >= 0 ? (info.meta[b]?.atPos[pickSlot] ?? 0) - (info.meta[a]?.atPos[pickSlot] ?? 0) : 0) ||
    (people.get(b)?.ovr ?? 0) - (people.get(a)?.ovr ?? 0));
  const pbpUpTo = sim.pbp.filter((e) => e[7]! < cursor);
  // Puntos por cuarto (y prórrogas) hasta el momento que se está viendo.
  const qPts: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (const e of pbpUpTo) {
    const pts = e[0] === EV.MADE ? Math.floor((e[6]! % 100) / 10) : e[0] === EV.FT_MADE ? 1 : 0;
    if (!pts) continue;
    while (qPts.length < e[1]!) qPts.push([0, 0]);
    qPts[e[1]! - 1]![e[3]! as 0 | 1] += pts;
  }
  const lastEvIdx = (() => {
    for (let k = pbpUpTo.length - 1; k >= 0; k--) {
      const t = pbpUpTo[k]![0]!;
      if (t !== EV.START && t !== EV.END && t !== EV.SUB) return k;
    }
    return -1;
  })();
  const lastEv = lastEvIdx >= 0 ? { k: lastEvIdx, e: pbpUpTo[lastEvIdx]! } : null;
  const fastNow = keyMode && playing;
  const recent = (fastNow ? pbpUpTo.filter(isHighlight) : pbpUpTo.filter((e) => e[0] !== EV.SUB || e[3] === side)).slice(-8).reverse();
  const periodLabel = snap.period <= 4 ? `${snap.period}º C` : snap.period === 5 ? 'Prór.' : `${snap.period - 4}ª prór.`;
  const age = (p: Person) => info.season - p.birth_year;
  const myColors = club(side).colors;
  const toPeriodEnd = () => {
    const nxt = sim.timeline.find((t) => t.i > cursor && t.period > snap.period);
    setCursor(nxt ? nxt.i : last);
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await call<{ gameId: number }>('liveFinish', { interventions: ivs });
      onDone(r.gameId);
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  };
  saveRef.current = save;
  // v0.12: un cambio manual ya no apaga los automáticos.
  const doSub = (inId: number) => {
    if (pick === null) return;
    add({ kind: 'sub', in: inId, out: pick, role: subRole } as Intervention);
    setPick(null);
    setSubRole('normal');
  };
  const timeout = () => add({ kind: 'timeout' } as Intervention);
  const setFocus = (id: number | null) => putSet({ ...mySet, focus: id, focus2: null });
  const setSpacing = (sp: Spacing) => putSet({ ...mySet, spacing: sp });
  const setBoards = (b: Boards) => { setTac({ ...tac, boards: b }); add({ kind: 'boards', boards: b } as Intervention); };
  /** Un consejo del ayudante, aplicado en directo como orden del entrenador. */
  /** v0.38: poner en el partido una táctica entera (la de un plan guardado o la que queda al aplicar un consejo de la previa). */
  const loadTactics = (t: Tactics, d: Defense) => {
    const nt: Tactics = { ...t, defense: d };
    setTac(nt);
    add({ kind: 'offense', offense: nt.offense ?? 'equilibrado', pace: nt.pace ?? 'normal', auto: isOffAuto(nt) } as Intervention);
    add({ kind: 'atkset', set: setOf(nt), auto: !!nt.atkAuto } as Intervention);
    add({ kind: 'boards', boards: nt.boards ?? 'auto' } as Intervention);
    add({ kind: 'defense', defense: d, auto: !!nt.defAuto } as Intervention);
    if (nt.autoTimeout) add({ kind: 'autoTimeout', ...nt.autoTimeout } as Intervention);
  };
  const applyAdvice = (a: SC.Advice) => {
    if (a.kind === 'matchup') {
      const m = { ...(def.matchups ?? {}) };
      for (const [k, v] of Object.entries(m)) if (v === a.defender) delete m[Number(k)];
      m[a.attacker] = a.defender;
      setDefense({ ...def, matchups: m, special: a.special ? { id: a.attacker, mode: a.special } : def.special ?? null }, !a.special);
    } else if (a.kind === 'focus') setDefense({ ...def, focus: a.focus });
    else if (a.kind === 'system') setDefense({ ...def, system: a.system });
    else if (a.kind === 'defense') setDefense({ ...def, system: a.plan.system, focus: a.plan.focus, special: a.plan.special });
    else if (a.kind === 'pressure') setDefense({ ...def, pressure: a.pressure });
    else if (a.kind === 'attack') setAttack(a.target || 'auto');
    else if (a.kind === 'boards') setBoards(a.boards);
    else if (a.kind === 'offauto') { setTac({ ...tac, offAuto: true }); add({ kind: 'offense', offense: tac.offense ?? 'equilibrado', pace: tac.pace ?? 'normal', auto: true } as Intervention); }
    else if (a.kind === 'shot') putSet({ ...mySet, shot: { ...mySet.shot, [a.shot]: a.level } });
    else if (a.kind === 'atkplan') putSet(a.set);
    else if (a.kind === 'playfor') setFocus(a.target);
    else if (a.kind === 'spacing') setSpacing(a.spacing);
    else if (a.kind === 'offense') { setTac({ ...tac, offense: a.offense, offAuto: false }); add({ kind: 'offense', offense: a.offense, pace: tac.pace ?? 'normal', auto: false } as Intervention); }
    else if (a.kind === 'pace') { setTac({ ...tac, pace: a.pace }); add({ kind: 'offense', offense: tac.offense ?? 'equilibrado', pace: a.pace, auto: isOffAuto(tac) } as Intervention); }
  };
  const myMargin = snap.score[side] - snap.score[other];
  /** Decide el ayudante: perdiendo, tiempo muerto y balón a la estrella (y faltas al final); empatados o ganando, agotar posesión. */
  const assistantCall = () => {
    if (myMargin < 0) {
      if (snap.tLeft[side] > 0) timeout();
      add({ kind: 'play', play: 'estrella' } as Intervention);
      add({ kind: 'clutch', foul: false, hold: false, auto: true } as Intervention);
    } else {
      if (myMargin === 0 && snap.tLeft[side] > 0 && snap.clock <= 24) timeout();
      add({ kind: 'play', play: myMargin === 0 ? 'estrella' : 'pnr' } as Intervention);
      add({ kind: 'clutch', foul: false, hold: false, auto: true } as Intervention);
    }
  };
  /** v0.38: hasta dos rivales con marcaje especial; al poner un tercero, se quita el más antiguo. */
  const setSpecial = (id: number, mode: MarkMode | null) => {
    const rest = [def.special, def.special2].filter((x): x is Special => !!x && x.id !== id);
    const next = mode ? [...rest.slice(-1), { id, mode }] : rest;
    setDefense({ ...def, special: next[0] ?? null, special2: next[1] ?? null, mark: null });
  };

  // v0.37: lo que el segundo cambiaría del ataque, con lo visto hasta ahora (liveadvice.ts).
  const team = (ids: number[]): LiveLine => ids.reduce((a, id) => { const b = box.get(id); if (b) for (const k of ['pts', 'm2', 'a2', 'm3', 'a3', 'ftm', 'fta', 'orb', 'drb', 'tov', 'sec'] as const) a[k] += b[k]; return a; }, { pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, ftm: 0, fta: 0, orb: 0, drb: 0, tov: 0, sec: 0 });
  // v0.38: el plan de ataque es uno solo (attackplan.ts); aparte quedan el rebote, el sistema fijado a mano y el ritmo.
  const mySet = tac.atkAuto && snap.atk ? snap.atk[side] : setOf(tac);
  const sysSum = (t: Snapshot): [number, number] => { const v = t.sys?.[side] ?? []; let n = 0, p = 0; for (let k = 0; k < v.length; k += 2) { n += v[k]!; p += v[k + 1]!; } return [n, p]; };
  const sinceAt = Math.max(0, ...ivs.filter((iv) => iv.side === side && iv.at <= cursor && ['atkset', 'focus', 'attack', 'spacing', 'plan'].includes(iv.kind)).map((iv) => iv.at));
  const t0 = sysSum(sim.timeline[Math.min(sinceAt, last)]!), t1 = sysSum(snap);
  const planRun = { n: t1[0] - t0[0], pts: t1[1] - t0[1], avg: t0[0] >= 10 ? t0[1] / t0[0] : 0 };
  const mineSum = playSummary(pbpUpTo, side);
  const myTeam = team(info.roster[side]);
  atkArgs.current = finished || cursor < 16 || tac.atkAuto ? null : {
    court, opp, period: snap.period, today: todayLean(myTeam.m2, myTeam.a2, myTeam.m3, myTeam.a3),
    seen: info.roster[side].filter((id) => box.has(id)).map((id) => { const b = box.get(id)!; return [id, b.pts, b.a2 + b.a3 + 0.44 * b.fta + b.tov, b.sec]; }),
    foes: opp.map((id) => { const v = mineSum.vs.find((q) => q.id === id); return [id, snap.fouls[id] ?? 0, snap.energy[id] ?? 1, v?.n ?? 0, v?.pts ?? 0]; }),
    now: isFree(mySet) ? null : { set: mySet, n: planRun.n, pts: planRun.pts, avg: planRun.avg || 1.08 },
  };
  /** v0.41: lo que cambiaría el ayudante con lo que está funcionando (ataque, defensa y uno de los tuyos al que buscan). */
  const hisSum = playSummary(pbpUpTo, other);
  const seenOf = (ids: number[]) => ids.filter((id) => box.has(id)).map((id) => { const b = box.get(id)!; return [id, b.pts, b.a2 + b.a3 + 0.44 * b.fta + b.tov, b.sec]; });
  const nowDef = snap.defs?.[side] as DefPlan | undefined;
  consult.current = async () => {
    const out: Prop[] = [];
    const [a, d] = await Promise.all([
      atkArgs.current ? call<AttackNow | null>('attackNow', atkArgs.current) : null,
      tac.defAuto || !nowDef ? null : call<DefProposal | null>('defenseNow', { court, opp, seen: seenOf(info.roster[other]), now: { system: nowDef.system, focus: nowDef.focus, pressure: nowDef.pressure, special: nowDef.special, line: nowDef.line }, his: hisSum.how }),
    ]);
    if (a?.kind === 'cambiar') {
      if (a.set) out.push({ key: `a:${a.title}`, title: `Ataque: ${a.title ? a.title[0]!.toLowerCase() + a.title.slice(1) : ''}`, why: a.lines[0] ?? '', set: a.set });
      else out.push({ key: `a:libre${cursor}`, title: 'Ataque: quitar el plan que llevas', why: 'No está dando: que cada uno lea el partido.', set: FREE_SET });
    }
    if (d) out.push({ key: `d:${d.title}`, title: `Defensa: ${d.title[0]!.toLowerCase()}${d.title.slice(1)}`, why: d.why, plan: d.plan });
    const h = huntedOf(hisSum.vs, court);
    if (h && !d) out.push({ key: `h:${h.id}`, title: `Os buscan a ${shortName(people.get(h.id)?.name ?? '')}`, why: `${h.n} jugadas contra él y ${c2(h.pts / h.n)} puntos por jugada.`, sit: h.id });
    return out;
  };
  const doProp = (x: Prop) => {
    if (x.set) putSet(x.set);
    else if (x.plan) setDefense({ ...def, system: x.plan.system, focus: x.plan.focus, special: x.plan.special, line: x.plan.line ?? def.line });
    else if (x.sit) { setPick(x.sit); setTab('cambios'); }
    if (!x.sit) setDone((d) => [...d, x.title]);
    dropProp(x);
  };
  const dropProp = (x: Prop) => { refused.current.add(x.key); setProps((p) => (p ? { ...p, xs: p.xs.filter((q) => q.key !== x.key) } : p)); };
  /** Cerrar la parada: lo que no has contestado cuenta como un no, y los avisos ya están dados. */
  const leaveStop = () => {
    for (const x of props?.xs ?? []) refused.current.add(x.key);
    for (const w of warns) seenWarns.current.add(w.key);
    setDone([]);
    setStop(null);
  };
  /** Quién lleva los ajustes: si pasan a ser suyos, ataque y defensa van solos desde ahora; si no, se queda lo que hay puesto. */
  const chooseAdj = (v: Adj) => {
    setAdj(v);
    setProps(null);
    if (finished) return;
    if (v === 'solo') handOver();
    else if (adj === 'solo' && tac.atkAuto && tac.defAuto) {
      const d: Defense = nowDef ? { ...def, system: nowDef.system, focus: nowDef.focus, pressure: nowDef.pressure, special: nowDef.special, line: nowDef.line } : def;
      setTac({ ...tac, atkAuto: false, defAuto: false, defense: d, attack: mySet.attack, focus: mySet.focus, focus2: mySet.focus2, spacing: mySet.spacing, shot: mySet.shot });
      add({ kind: 'atkset', set: mySet, auto: false } as Intervention);
      add({ kind: 'defense', defense: d, auto: false } as Intervention);
    }
  };
  /** Pone el plan entero (y quita el automático). */
  const putSet = (x: AtkSet) => { setTac({ ...tac, atkAuto: false, attack: x.attack, focus: x.focus, focus2: x.focus2, spacing: x.spacing, shot: x.shot }); setLater(-99); add({ kind: 'atkset', set: x, auto: false } as Intervention); };
  const setAtkAuto = (on: boolean) => { setTac({ ...tac, ...(on ? {} : { attack: FREE_SET.attack, focus: null, focus2: null, spacing: FREE_SET.spacing, shot: FREE_SET.shot }), atkAuto: on }); add({ kind: 'atkset', set: FREE_SET, auto: on } as Intervention); };
  const Plan = ({ full }: { full: boolean }) => (finished ? null : <AttackCard v={!full && cursor < later + 24 ? null : atkNow} set={mySet} run={planRun} auto={!!tac.atkAuto} full={full} disabled={finished} onSet={putSet} onAuto={setAtkAuto} onLater={() => setLater(cursor)} />);
  const atkTips = finished || cursor < 20 ? [] : attackAdvice({
    mine: mineSum, me: myTeam, them: team(info.roster[other]), tac, board: snap.boards?.[side],
    system: isOffAuto(tac) || !snap.sys ? null : (() => { const k = OFF_KEYS.indexOf(tac.offense ?? 'equilibrado'); return k < 0 ? null : { label: OFF_SYS[tac.offense ?? 'equilibrado'].label, n: snap.sys![side][2 * k]!, pts: snap.sys![side][2 * k + 1]! }; })(),
  }).filter((t) => !tipsOff.has(t.key));
  const AtkTips = ({ max }: { max: number }) => atkTips.length ? (
    <section className="report atktips">
      <h3>Además</h3>
      <ul className="plain advice">
        {atkTips.slice(0, max).map((t) => (
          <li key={t.key}>
            <span>{t.text}</span>
            <span className="row tight"><button className="sec" onClick={() => { applyAdvice(t.advice); hideTip(t.key); }}>{t.button}</button><button className="link" aria-label="Quitar este consejo" onClick={() => hideTip(t.key)}>✕</button></span>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
  // Avisos del ayudante.
  const sum = (ids: number[], f: (b: LB) => number) => ids.reduce((a, id) => a + f(box.get(id) ?? zero()), 0);
  const warns: Warn[] = [];
  if (!finished && cursor > 0) {
    for (const id of court) {
      const e = snap.energy[id] ?? 1;
      // v0.25: con cambios automáticos el banquillo ya le da descanso al 55 %: solo avisa si sigue en pista muy fundido
      // (lo metiste a mano o es un final ajustado) o si los cambios los haces tú.
      if (auto ? e < 0.42 : e < 0.6) warns.push({ key: `e${id}`, text: `${shortName(people.get(id)!.name)} está fundido (energía ${Math.round(e * 100)} %).`, act: { label: 'Cambiarlo', run: () => { setPick(id); setTab('cambios'); } } });
      const f = snap.fouls[id] ?? 0;
      if (f >= 4 || (f >= 3 && snap.period <= 2)) warns.push({ key: `f${id}${f >= 4 ? '+' : ''}`, text: `${shortName(people.get(id)!.name)} tiene ${f} faltas.`, act: { label: 'Sentarlo', run: () => { setPick(id); setTab('cambios'); } } });
    }
    if (snap.run[other] >= runStop) warns.push({ key: 'run', text: `Parcial ${snap.run[other]}-0 de ${shorts[other]}.`, act: snap.tLeft[side] > 0 ? { label: `Tiempo muerto (${snap.tLeft[side]})`, run: timeout } : undefined });
    // v0.32: el que está on fire y en pista (12 o más con la mitad de tiros dentro). Si hay varios, el que más lleva.
    const hot = hotOnCourt(snap.court[other], box);
    const hb = hot !== undefined ? box.get(hot) : undefined;
    if (hot !== undefined && hb && !def.hotDouble && def.special?.id !== hot) {
      warns.push({ key: `hot${hot}`, text: `${shortName(people.get(hot)!.name)} está on fire: ${hb.pts} puntos (${hb.m2 + hb.m3}/${hb.a2 + hb.a3}).`, act: { label: '2x1 al que esté on fire', run: () => setDefense({ ...def, hotDouble: true, special: def.special?.mode === 'flotar' ? null : def.special ?? null }) } });
    }
    const o3a = sum(info.roster[other], (b) => b.a3);
    const o3m = sum(info.roster[other], (b) => b.m3);
    const o2a = sum(info.roster[other], (b) => b.a2);
    const o2m = sum(info.roster[other], (b) => b.m2);
    const hot3 = hotThree(o3m, o3a) > 0;
    const hot2 = hotTwo(o2m, o2a);
    // v0.38: si los mete uno solo, se le tapa a él en vez de abrir a todo el equipo.
    const gun = snap.court[other].map((id) => ({ id, b: box.get(id) ?? zero() })).sort((a, b) => b.b.m3 - a.b.m3)[0];
    const alone = hot3 && gun && gun.b.m3 >= 3 && gun.b.m3 >= 0.6 * o3m ? gun : null;
    // v0.25: si te anotan de todo, un solo aviso (antes saltaban los dos y uno deshacía al otro): no es cuestión de
    // a qué cerrar, sino de defender más fuerte y cortar el ritmo.
    if (hot3 && hot2) {
      if (def.pressure !== 'mas' || def.system !== 'switch') warns.push({ key: 't23', text: `${shorts[other]} anota de todo: ${o3m}/${o3a} de tres y ${o2m}/${o2a} de dos.`, act: { label: 'Presión alta y cambios', run: () => setDefense({ ...def, pressure: 'mas', system: 'switch', focus: 'equilibrada' }) } });
    } else if (alone && def.special?.id !== alone.id && def.special2?.id !== alone.id) warns.push({ key: `t3${hotThree(o3m, o3a)}`, text: `${shortName(people.get(alone.id)?.name ?? '')} lleva ${alone.b.m3}/${alone.b.a3} de tres.`, act: { label: 'Negarle el balón', run: () => setSpecial(alone.id, 'negar') } });
    else if (hot3 && !alone && def.focus !== 'perimetro') warns.push({ key: `t3${hotThree(o3m, o3a)}`, text: `${shorts[other]} mete ${o3m}/${o3a} de tres.`, act: { label: 'Salir a tiradores', run: () => setDefense({ ...def, focus: 'perimetro' }) } });
    else if (hot2 && def.focus !== 'pintura') warns.push({ key: 't2', text: `${shorts[other]} anota ${o2m}/${o2a} de dos.`, act: { label: 'Cerrar la pintura', run: () => setDefense({ ...def, focus: 'pintura' }) } });
    const myTov = sum(info.roster[side], (b) => b.tov);
    if (myTov >= 10 && snap.period <= 3) warns.push({ key: 'tov', text: `Llevas ${myTov} pérdidas: el ataque sufre.`, act: tac.pace !== 'lento' ? { label: 'Ritmo lento', run: () => { setTac({ ...tac, pace: 'lento' }); add({ kind: 'offense', offense: tac.offense ?? 'equilibrado', pace: 'lento', auto: isOffAuto(tac) } as Intervention); } } : undefined });
  }

  // v0.41: si el ataque y la defensa los lleva el ayudante, esos avisos ya son cosa suya.
  if (adj === 'solo' && tac.defAuto) for (let i = warns.length - 1; i >= 0; i--) if (/^(hot|t)/.test(warns[i]!.key)) warns.splice(i, 1);

  const tabs: [LTab, string][] = [
    ...(cursor === 0 ? [['previa', 'Previa'] as [LTab, string]] : []),
    ['jugada', 'Jugada'], ['cambios', 'Cambios'], ['tactica', 'Táctica'], ['stats', 'Estadísticas'], ['tiros', 'Tiros'], ['relato', 'Relato'],
  ];
  const curTab = tab === 'previa' && cursor > 0 ? 'jugada' : tab;
  const Card = ({ id, size, onClick, sel }: { id: number; size: number; onClick?: () => void; sel?: boolean }) => {
    const p = people.get(id)!;
    const b = box.get(id) ?? zero();
    const out = isOut(id);
    return (
      <div className={`pc ${sel ? 'sel' : ''}`} style={out ? { opacity: 0.4 } : undefined} onClick={onClick} role="button">
        {injured.has(id) && <span className="fouls bad" title="Lesionado">✚</span>}
        {!injured.has(id) && (snap.fouls[id] ?? 0) > 0 && <span className={`fouls ${(snap.fouls[id] ?? 0) >= 4 ? 'bad' : ''}`}>{snap.fouls[id]}f</span>}
        <PFace p={p} age={age(p)} colors={myColors} size={size} />
        <div className="n" title={p.name}>{surnameOf(p.name)}</div>
        <div className="muted">{p.pos1} · {p.ovr}</div>
        <div className="arch" title={info.meta[id]?.arch}>{info.meta[id]?.arch === 'Jugador de rol' ? 'De rol' : info.meta[id]?.arch ?? ''}</div>
        <div className="st"><b>{b.pts}</b>p {b.orb + b.drb}r {b.ast}a</div>
        <Energy e={snap.energy[id] ?? 1} />
      </div>
    );
  };

  return (
    <div className="live2">
      <div className={`livehead ${stop && stop.at === cursor && !finished ? 'stopped' : ''}`}>
        <div className="lh-top">
          <button className="back" onClick={() => { if (finished || untouched || confirm('Si sales ahora no se guarda nada: el partido se simulará normal al avanzar. ¿Salir?')) nav.back(); }}>‹</button>
          <div className={`lh-team ${side === 0 ? 'me' : ''}`}><span className="sw" style={{ background: ink[0] }} />{shorts[0]}<span className="tos">{'•'.repeat(snap.tLeft[0])}</span></div>
          <div className="lh-score">{snap.score[0]}<span>-</span>{snap.score[1]}</div>
          <div className={`lh-team r ${side === 1 ? 'me' : ''}`}><span className="tos">{'•'.repeat(snap.tLeft[1])}</span>{shorts[1]}<span className="sw" style={{ background: ink[1] }} /></div>
        </div>
        <div className="lh-sub">
          {finished ? 'Final' : `${periodLabel} · ${clock(snap.clock)}`} · faltas {snap.teamFouls[0]}-{snap.teamFouls[1]}
          {snap.run[0] >= 6 && <b className="runb" style={{ color: txt(ink[0]) }}> · parcial {snap.run[0]}-0</b>}
          {snap.run[1] >= 6 && <b className="runb" style={{ color: txt(ink[1]) }}> · parcial 0-{snap.run[1]}</b>}
        </div>
        <div className="lh-q" aria-label="Puntos por cuarto">
          <span className="tn"><small>&nbsp;</small><b>{shorts[0]}</b><b>{shorts[1]}</b></span>
          {qPts.map((q, i) => (
            <span key={i} className={i + 1 === snap.period && !finished ? 'cur' : ''}>
              <small>{i < 4 ? `${i + 1}C` : `P${i - 3}`}</small>
              <b>{i + 1 > snap.period ? '–' : q[0]}</b>
              <b>{i + 1 > snap.period ? '–' : q[1]}</b>
            </span>
          ))}
        </div>
        {!finished ? (
          <div className="lh-ctl">
            {([['claves', 'Hasta lo clave'], ['poco', 'Poco a poco']] as const).map(([m, l]) => (
              <button key={m} className={`playb ${playing && mode === m ? '' : 'sec'}`} aria-pressed={playing && mode === m} onClick={() => { if (playing && mode === m) setPlaying(false); else { setMode(m); leaveStop(); setPlaying(true); } }}><span aria-hidden="true">{playing && mode === m ? '❚❚' : m === 'claves' ? '▶▶' : '▶'}</span> {l}</button>
            ))}
            <details className="stopcfg">
              <summary aria-label="Ajustes del directo">⚙</summary>
              <div className="stopcfg-pop">
              <button className="sec wide" onClick={() => { setPlaying(false); setStop(null); toPeriodEnd(); }}>Saltar al final del cuarto</button>
              <label className="kmode">Cambios del ayudante{' '}
                <select value={adj} onChange={(e) => chooseAdj(e.target.value as Adj)} aria-label="Cambios del ayudante">{ADJ_LABEL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
              <b className="small">Parar con</b>
              {(Object.keys(STOP_LABEL) as StopCat[]).map((k) => (
                <label key={k} className="kmode"><input type="checkbox" checked={stopsCfg[k] ?? DEFAULT_STOPS[k]} onChange={(e) => setStopsCfg({ ...DEFAULT_STOPS, ...stopsCfg, [k]: e.target.checked })} /> {STOP_LABEL[k]}</label>
              ))}
              <label className="kmode">Parar con un parcial de{' '}
                <select value={runStop} onChange={(e) => setRunStop(Number(e.target.value))} aria-label="Tamaño del parcial">
                  {[6, 7, 8, 9, 10, 12, 14].map((n) => <option key={n} value={n}>{n}-0</option>)}
                </select>
              </label>
              <label className="kmode"><input type="checkbox" checked={clutchStop} onChange={(e) => setClutchStop(e.target.checked)} /> Momento clave en los finales</label>
              <label className="kmode">Velocidad, poco a poco{' '}
                <select value={speed} onChange={(e) => setSpeed(e.target.value)} aria-label="Velocidad">
                  {SPEEDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              </div>
            </details>
          </div>
        ) : (
          <div className="lh-ctl">
            <button disabled={saving} onClick={() => void save()}>{saving ? 'Guardando…' : 'Guardar resultado y ver la hoja'}</button>
          </div>
        )}
        {/* Un aviso cada vez y en un hueco de altura fija: así la pantalla no salta al aparecer o desaparecer. */}
        {!finished && !(stop && stop.at === cursor && !moment) && (
          <div className="warns">
            {fastNow || asking ? (
              <div className="warn-row calm"><span className="muted">Se parará cuando haya algo que decidir</span></div>
            ) : warns[0] ? (
              <div key={warns[0].key} className="warn-row">
                <span>{warns[0].text}{warns.length > 1 && <span className="muted"> (+{warns.length - 1})</span>}</span>
                {warns[0].act && <button className="sec" onClick={warns[0].act.run}>{warns[0].act.label}</button>}
              </div>
            ) : (
              <div className="warn-row calm"><span className="muted">Sin avisos del ayudante</span></div>
            )}
          </div>
        )}
        {stop && stop.at === cursor && !moment && !finished && (() => {
          const mine = props && props.at === stop.at ? props.xs : [];
          const why = (keyInfo.stop.get(stop.at) ?? []).filter((r) => stopsCfg[r.cat] ?? DEFAULT_STOPS[r.cat]);
          // El aviso entero va abajo, con su botón: arriba, solo lo que no se repite.
          // Con una propuesta de defensa sobran los avisos de cerrar o de salir: ya la tienen en cuenta.
          const news = warns.filter((w) => !seenWarns.current.has(w.key) && !(w.key.startsWith('t') && w.key !== 'tov' && mine.some((x) => x.plan))).slice(0, 2);
          const reasons = why.filter((r) => !(r.cat === 'faltas' && news.some((w) => w.key.startsWith('f')))).filter((r) => r.cat !== 'avisos' || !(news.length || mine.length || done.length)).map((r) => r.text.replace('Aviso del ayudante: ', ''));
          const evs = sim.pbp.filter((e) => e[7]! >= stop.from && e[7]! < stop.at);
          const pts: [number, number] = [0, 0];
          const by = new Map<number, number>();
          for (const e of evs) {
            const v = e[0] === EV.MADE ? Math.floor((e[6]! % 100) / 10) : e[0] === EV.FT_MADE ? 1 : 0;
            if (!v) continue;
            pts[e[3]! as 0 | 1] += v;
            by.set(e[4]!, (by.get(e[4]!) ?? 0) + v);
          }
          const best = (s2: 0 | 1) => info.roster[s2].filter((id) => by.has(id)).sort((a, b) => by.get(b)! - by.get(a)!)[0];
          const bm = best(side);
          const bo = best(other);
          return (
            <div className="stopcard">
              <div className="mhead"><b>{reasons.join(' · ') || 'Tu ayudante'}</b><button className="link close" onClick={leaveStop} aria-label="Cerrar">✕</button></div>
              <div className="small">
                Desde la última parada: <b>{shorts[side]} {pts[side]}-{pts[other]} {shorts[other]}</b>
                {bm !== undefined && <> · {shortName(people.get(bm)?.name ?? '')} {by.get(bm)}</>}
                {bo !== undefined && <span className="muted"> · {shortName(people.get(bo)?.name ?? '')} {by.get(bo)} ({shorts[other]})</span>}
              </div>
              {/* v0.23: los avisos van aquí (la barra de avisos se oculta mientras está la tarjeta), con su botón al lado. */}
              {mine.map((x) => (
                <div key={x.key} className="helpmsg">
                  <b>{x.title}</b>
                  {x.why && <span className="small">{x.why}</span>}
                  <div className="row tight"><button onClick={() => doProp(x)}>{x.sit ? 'Cambiarlo' : 'Hacerlo'}</button><button className="sec" onClick={() => dropProp(x)}>No</button></div>
                </div>
              ))}
              {mine.some((x) => x.set || x.plan) && <button className="link small" onClick={() => chooseAdj('solo')}>Que lo haga él solo desde ahora</button>}
              {done.map((d) => <p key={d} className="small good">✓ {d}</p>)}
              {news.map((w) => (
                <div key={w.key} className="warn-row">
                  <span className="small">{w.text}</span>
                  {/* v0.25: el tiempo muerto ya tiene su botón abajo: no se repite. */}
                  {w.act && !w.act.label.startsWith('Tiempo muerto') && <button className="sec" onClick={() => w.act!.run()}>{w.act.label}</button>}
                </div>
              ))}
              {/* v0.37: y lo primero que cambiaría en ataque. */}
              {atkTips[0] && !mine.length && !done.length && (
                <div className="warn-row">
                  <span className="small">{atkTips[0].text}</span>
                  <button className="sec" onClick={() => { applyAdvice(atkTips[0]!.advice); hideTip(atkTips[0]!.key); }}>{atkTips[0].button}</button>
                </div>
              )}
              <div className="row mbtns">
                {snap.tLeft[side] > 0 && <button className="sec" onClick={() => { timeout(); leaveStop(); }}>Tiempo muerto ({snap.tLeft[side]})</button>}
                <button onClick={() => { leaveStop(); setPlaying(true); }}>Seguir ▶</button>
              </div>
            </div>
          );
        })()}
        <Tabs<LTab> small value={curTab} onChange={setTab} options={tabs} />
      </div>
      {err && <p className="error">{err}</p>}
      {moment && !finished && (
        <MomentPanel
          title={moment.startsWith('last') ? 'Último ataque' : 'Momento clave'}
          situation={`Quedan ${clock(snap.clock)} y ${myMargin === 0 ? 'vais empatados' : myMargin > 0 ? `ganáis de ${myMargin}` : `perdéis de ${-myMargin}`}.`}
          timeoutsLeft={snap.tLeft[side]}
          players={court.map((id) => ({ id, name: shortName(people.get(id)?.name ?? '') }))}
          onDecide={(d) => {
            if (d.assistant) assistantCall();
            else {
              if (d.timeout) timeout();
              if (d.play) add({ kind: 'play', play: d.play, target: d.target ?? undefined } as Intervention);
              add({ kind: 'clutch', foul: d.foul, hold: d.hold } as Intervention);
            }
            setMoment(null);
            setPlaying(true);
          }}
          onSkip={() => { setMoment(null); setPlaying(true); }}
          onNever={() => { setClutchStop(false); setMoment(null); setPlaying(true); }}
        />
      )}
      {info.options.length > 1 && untouched && (
        <div className="gamepick">
          <span className="muted small">Hoy juegas {info.options.length} partidos. Elige cuál ver en directo (el otro se simula):</span>
          {info.options.map((id, n) => <button key={id} className={id === info.game.id ? '' : 'sec'} onClick={() => setGameId(id)}>{id === info.game.id ? '✓ ' : ''}Partido {n + 1}</button>)}
        </div>
      )}

      {curTab === 'previa' && <PreviewView gameId={info.game.id} nav={nav} onApplied={(t) => loadTactics(t, t.defense ?? def)} />}

      {curTab === 'jugada' && (
        <>
          <LiveSummary box={box} roster={info.roster} people={people} snap={snap} side={side} shorts={shorts} ink={ink} pbp={pbpUpTo} />
          {!playing && !(stop && stop.at === cursor) && <><Plan full={false} /><AtkTips max={1} /></>}
          {snap.defs && (() => {
            // v0.25: cómo te defiende el rival ahora mismo.
            const d = snap.defs[other];
            const bits = [planText(d, (x) => shortName(people.get(x)?.name ?? '')), d.pressure === 'mas' ? 'intensidad alta' : d.pressure === 'menos' ? 'intensidad baja' : '', d.special2 ? `${MARKS[d.special2.mode].to} ${shortName(people.get(d.special2.id)?.name ?? '')}` : ''].filter(Boolean);
            const mine = snap.defs[side]?.special;
            return (
              <>
                {snap.offs && <p className="small rivaldef"><b style={{ color: txt(ink[side]) }}>{shorts[side]}</b> ataca con: {mixText(snap.offs[side])} <span className="muted">({offWhy(snap.offs[side].why, (x) => surnameOf(people.get(x)?.name ?? ''))})</span></p>}
                {snap.offs && <p className="small rivaldef"><b style={{ color: txt(ink[other]) }}>{shorts[other]}</b> ataca con: {mixText(snap.offs[other])}</p>}
                <p className="small rivaldef"><b style={{ color: txt(ink[other]) }}>{shorts[other]}</b> te defiende: {bits.join(' · ')}</p>
                {mine?.auto && mine.mode === 'flotar' && <p className="small rivaldef">Tu ayudante flota a {shortName(people.get(mine.id)?.name ?? '')}: tira mal de fuera y su defensor ayuda dentro. <span className="muted">(Se quita en Táctica.)</span></p>}
                {def.hotDouble && <p className="small rivaldef">2x1 al que esté on fire: {mine?.auto && mine.mode === 'dos' ? `ahora a ${shortName(people.get(mine.id)?.name ?? '')}` : 'ninguno en pista ahora mismo'}. <button className="link" onClick={() => setDefense({ ...def, hotDouble: false }, true)}>Quitar</button></p>}
              </>
            );
          })()}
          {(() => {
            // v0.36: dónde se está haciendo daño cada equipo.
            const mine = playSummary(pbpUpTo, side), his = playSummary(pbpUpTo, other);
            const n = mine.how.reduce((a, h) => a + h.n, 0);
            if (n < 8) return null;
            const nm = (id: number) => surnameOf(people.get(id)?.name ?? '');
            const best = bestTarget(mine.vs, opp);
            return (
              <Fold title="Qué está funcionando" hint={best ? `Atacar a ${nm(best.id)}: ${(best.pts / best.n).toFixed(2).replace('.', ',')} puntos por jugada` : 'Puntos por jugada, según cómo se consiguen'}>
                <h4>{shorts[side]}</h4>
                <HowList s={mine} />
                <div className="muted small">A quién atacáis</div>
                <VsList vs={mine.vs} name={nm} action={(id) => !finished && opp.includes(id) ? <button className="sec" disabled={tac.attack === id} onClick={() => setAttack(id)}>{tac.attack === id ? 'Elegido' : 'Ir a por él'}</button> : null} />
                <h4>{shorts[other]}</h4>
                <HowList s={his} good={false} />
                <div className="muted small">A quién os atacan</div>
                <VsList vs={his.vs} name={nm} good={false} />
              </Fold>
            );
          })()}
          {(() => {
            // v0.16: lo que va cambiando cada equipo. v0.41: y los avisos del ayudante, para que no se pierda ninguno.
            const said = [...keyInfo.stop].filter(([i]) => i <= cursor).flatMap(([i, rs]) => rs.filter((r) => r.cat === 'avisos' || r.cat === 'faltas' || r.cat === 'lesiones').map((r) => ({ i, text: r.text.replace('Aviso del ayudante: ', '') })));
            const log = [...pbpUpTo.filter((e) => e[0] === EV.ADJUST).map((e) => ({ i: e[7]!, s: e[3]! as 0 | 1, text: pbpText(e, names) })), ...said.map((x) => ({ i: x.i, s: null, text: x.text }))].sort((a, b) => b.i - a.i).slice(0, 5);
            return log.length ? (
              <section className="adjbox">
                <h3>Avisos y cambios</h3>
                <ul className="plain small">{log.map((x, k) => { const t = sim.timeline[Math.min(x.i, last)]!; return <li key={k}>{x.s !== null && <b style={{ color: txt(ink[x.s]) }}>{shorts[x.s]} </b>}<span className="muted">{t.period <= 4 ? `${t.period}º` : 'P'} {clock(t.clock)}</span> · {x.text}</li>; })}</ul>
              </section>
            ) : null;
          })()}
          <section className="hero playbox">
            {showCourt && (() => {
              const k = lastPlayIdx(sim.pbp, cursor);
              return k >= 0 && !fastNow || k >= 0 && keyInfo.slow.has(cursor)
                ? <PlayCourt key={k} e={sim.pbp[k]!} name={(id) => surnameOf(people.get(id)?.name ?? '')} num={(id) => String(people.get(id)?.number ?? '')} colors={sim.pbp[k]![3] === 0 ? ink : [ink[1], ink[0]]} speed={speed === '1100' ? 2 : speed === '3600' ? 0.85 : 1.2} onEnd={() => setSeenPlay(k)} />
                : <PlayView ev={lastEv} ink={ink} side={side} people={people} snap={snap} shorts={shorts} />;
            })()}
            <div className="row tight">
              <button className="link small" onClick={() => setShowCourt(!showCourt)}>{showCourt ? 'Ocultar la pista' : 'Ver la jugada en la pista'}</button>
              {showCourt && <label className="chk small"><input type="checkbox" checked={watchAll} onChange={(e) => setWatchAll(e.target.checked)} /> Esperar a que acabe cada jugada</label>}
            </div>
            <p className="lastplay">{lastEv ? <><span className="muted">{clock(lastEv.e[2]!)} · {shorts[lastEv.e[3]!]}</span> {pbpText(lastEv.e, names)}</> : <span className="muted">Aún no ha empezado.</span>}</p>
            <p className="lastplay how">{lastEv ? <PlaySteps e={lastEv.e} names={names} /> : null}</p>
          </section>
          <section>
            {fastNow && <p className="muted small">Lo más destacado mientras pasa rápido</p>}
            <ul className="pbp mini">
              {recent.map((e, i) => (
                <li key={i} className={`${e[3] === 0 ? 'h' : 'a'} ${e[0] === EV.MADE || e[0] === EV.FT_MADE ? 'sc' : ''}`}>
                  <span className="t">{e[0] === EV.START || e[0] === EV.END ? '' : clock(e[2]!)}</span>
                  <span className="who" style={{ color: e[0] === EV.START || e[0] === EV.END ? undefined : txt(ink[e[3]!]) }}>{e[0] === EV.START || e[0] === EV.END ? '' : shorts[e[3]!]}</span>
                  <span className="tx">{e[0] === EV.START ? `Empieza el ${e[1]! <= 4 ? `${e[1]}º cuarto` : 'tiempo extra'}` : e[0] === EV.END ? 'Final del periodo' : pbpText(e, names)}{e[0] === EV.TIMEOUT && e[6] ? ' (automático)' : ''}</span>
                  <span className="s" />
                </li>
              ))}
            </ul>
          </section>
          <section>
            <GameFlow timeline={sim.timeline} cursor={cursor} total={last} ink={ink} shorts={shorts} />
          </section>
        </>
      )}

      {curTab === 'cambios' && (
        <section>
          <h3>En pista · {shorts[side]} {!finished && <span className="muted small">— toca a uno para cambiarlo</span>}</h3>
          <div className="oncourt">{court.map((id) => <Card key={id} id={id} size={40} sel={pick === id} onClick={() => !finished && setPick(pick === id ? null : id)} />)}</div>
          {pick !== null && !finished && (
            <div className="card">
              <p className="small">Entra por <b>{people.get(pick)?.name}</b>: primero los de su posición (por su media en ese puesto), luego el resto por media.</p>
              <div className="tabs small" role="group" aria-label="Para qué entra">
                {(Object.keys(SUB_ROLES) as SubRole[]).map((r) => <button key={r} className={subRole === r ? 'on' : ''} aria-pressed={subRole === r} onClick={() => setSubRole(r)}>{SUB_ROLES[r]}</button>)}
              </div>
              <div className="bench oncourt">
                {bench.map((id) => <Card key={id} id={id} size={34} onClick={() => !isOut(id) && doSub(id)} />)}
              </div>
              <p className="muted small">{subRole === 'normal' ? 'Juega al menos 2 minutos (salvo faltas o si se funde); luego sigue la rotación automática.' : subRole === 'def' ? 'Juega al menos 2 minutos y se encarga del atacante rival más peligroso que pueda defender. En un final igualado puede salir antes, cuando os toque atacar.' : 'Juega al menos 2 minutos y busca más el tiro. En un final igualado puede salir antes, cuando os toque defender.'} Los cambios automáticos siguen activos.</p>
            </div>
          )}
          {pick === null && !finished && (
            <>
              <h3>Banquillo</h3>
              <div className="bench oncourt">{bench.map((id) => <Card key={id} id={id} size={30} />)}</div>
            </>
          )}
          {!finished && (
            <div className="row">
              <button className="sec" disabled={snap.tLeft[side] <= 0} onClick={timeout}>Tiempo muerto ({snap.tLeft[side]})</button>
              <label className="row tight"><input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); add({ kind: 'auto', on: e.target.checked } as Intervention); }} /> Cambios automáticos</label>
            </div>
          )}
        </section>
      )}

      {curTab === 'tactica' && (
        <>
          <Tabs<'atq' | 'def' | 'mas'> value={tacTab} onChange={setTacTab} options={[['atq', 'Ataque'], ['def', 'Defensa'], ['mas', 'Planes y ayudante']]} />
          {tacTab === 'atq' && (<>
          <Plan full />
          <AtkTips max={3} />
          <Fold title="Montar el plan a mano" hint={isFree(mySet) ? 'A quién atacar, para quién jugar, espaciado y tiros' : 'Cambia cualquiera de sus piezas'}>
            <h4>Jugar para</h4>
            <p className="muted small">Uno, o dos a la vez: con dos, el bloqueo directo es entre ellos (si uno bota y el otro bloquea o se abre, mejor). También tus exteriores o tus interiores.</p>
            <div className="segs wrap">
              <button className={!mySet.focus ? 'on' : ''} disabled={finished} onClick={() => putSet({ ...mySet, focus: null, focus2: null })}>Nadie</button>
              <button className={mySet.focus === -1 ? 'on' : ''} disabled={finished} onClick={() => putSet({ ...mySet, focus: -1, focus2: null })}>Exteriores</button>
              <button className={mySet.focus === -2 ? 'on' : ''} disabled={finished} onClick={() => putSet({ ...mySet, focus: -2, focus2: null })}>Interiores</button>
              {court.map((id) => { const on = mySet.focus === id || mySet.focus2 === id; return <button key={id} className={on ? 'on' : ''} aria-pressed={on} disabled={finished} onClick={() => putSet({ ...mySet, ...pickPair(mySet, id) })}>{surnameOf(people.get(id)?.name ?? '')} <small>{box.get(id)?.pts ?? 0}p</small></button>; })}
            </div>
            {[mySet.focus, mySet.focus2].filter((id): id is number => !!id && id > 0 && !court.includes(id)).map((id) => <p key={id} className="muted small">{shortName(people.get(id)?.name ?? '')} está en el banquillo: cuando vuelva a pista, se jugará para él.</p>)}
            <h4>A quién atacar</h4>
            <div className="segs wrap">
              <button className={mySet.attack === 'auto' ? 'on' : ''} disabled={finished} onClick={() => putSet({ ...mySet, attack: 'auto' })}>Lo que vea el equipo</button>
              <button className={mySet.attack === 'libre' ? 'on' : ''} disabled={finished} onClick={() => putSet({ ...mySet, attack: 'libre' })}>Cada uno a lo suyo</button>
              {opp.map((id) => <button key={id} className={mySet.attack === id ? 'on' : ''} disabled={finished} onClick={() => putSet({ ...mySet, attack: id })}>{surnameOf(people.get(id)?.name ?? '')} <small>E{info.meta[id]?.perd ?? '—'} I{info.meta[id]?.intd ?? '—'}</small></button>)}
            </div>
            <p className="muted small">{typeof mySet.attack === 'number' ? (opp.includes(mySet.attack) ? 'Su par sube a bloquear para que tenga que defender, y quien lo tenga delante se la juega más.' : `${shortName(people.get(mySet.attack)?.name ?? '')} está sentado: cuando vuelva, iréis a por él.`) : 'E y I: su defensa exterior e interior.'}</p>
            <h4>Espaciado</h4>
            <select className="wide" aria-label="Espaciado" value={mySet.spacing} disabled={finished} onChange={(e) => putSet({ ...mySet, spacing: e.target.value as Spacing })}>
              {(Object.keys(SPACINGS) as Spacing[]).map((k) => <option key={k} value={k}>{SPACINGS[k].label}</option>)}
            </select>
            <p className="muted small">{SPACINGS[mySet.spacing].hint}.</p>
            <h4>Qué tiros buscar</h4>
            {KIND.map(([k, label]) => (
              <div key={k} className="slot">
                <span className="sl">{label}</span>
                <Tabs<Level> small value={mySet.shot[k]} onChange={(v) => putSet({ ...mySet, shot: { ...mySet.shot, [k]: v } })} options={[['menos', 'Menos'], ['normal', 'Normal'], ['mas', 'Más']]} />
              </div>
            ))}
          </Fold>
          <section>
            <h3>Sistema y ritmo</h3>
            {snap.offs && <OffNow mix={snap.offs[side]} name={(x) => surnameOf(people.get(x)?.name ?? '')} />}
            {snap.sys && <SystemStats data={snap.sys[side]} title="En este partido" />}
            <div className="slot tight"><span className="sl">Ritmo</span><Tabs<Pace> small value={tac.pace ?? 'normal'} onChange={(v) => { setTac({ ...tac, pace: v }); add({ kind: 'offense', offense: tac.offense ?? 'equilibrado', pace: v, auto: isOffAuto(tac) } as Intervention); }} options={PACES} /></div>
            <OffensePicker auto={isOffAuto(tac)} value={tac.offense ?? 'equilibrado'} onAuto={() => { setTac({ ...tac, offAuto: true }); add({ kind: 'offense', offense: tac.offense ?? 'equilibrado', pace: tac.pace ?? 'normal', auto: true } as Intervention); }} onPick={(v) => { setTac({ ...tac, offense: v, offAuto: false }); add({ kind: 'offense', offense: v, pace: tac.pace ?? 'normal', auto: false } as Intervention); }} />
          </section>
          <section>
            <h3>Rebote en ataque</h3>
            <BoardsPicker value={tac.boards ?? 'auto'} onPick={setBoards} disabled={finished} now={snap.boards?.[side]} />
          </section>
          </>)}
          {tacTab === 'def' && (<>
          <DefensePanel def={def} auto={!!tac.defAuto} table={defT} disabled={finished} shown={tac.defAuto && snap.defs ? snap.defs[side] : null} autoText={tac.defAuto && snap.defs ? `Ahora: ${planText(snap.defs[side] as DefPlan, (x) => surnameOf(people.get(x)?.name ?? ''))}` : 'Tu ayudante la elige y la repasa en cada cuarto y en los tiempos muertos'} onAuto={setDefAuto} onChange={(x) => setDefense({ ...def, ...x })}>
            <p className="muted small">{DEF_HELP}</p>
          </DefensePanel>
          <section>
            <h3>Emparejamientos y marcajes</h3>
            <p className="muted small">Quién defiende a quién (por defecto, tu mejor defensor sobre su mayor peligro) y, si quieres, un marcaje especial: hasta dos rivales a la vez. En cada defensor ves su defensa exterior (E) e interior (I); en cada marcaje, los puntos por partido que se espera que cambie.</p>
            <div className="mlist">
              {opp.map((aid) => {
                const cur = snap.match?.[other]?.[aid];
                const sp = def.special?.id === aid ? def.special.mode : def.special2?.id === aid ? def.special2.mode : null;
                return (
                  <div key={aid} className={'mrow' + (sp ? ' sp' : '')}>
                    <div className="mtop">
                      <b>{shortName(people.get(aid)?.name ?? '')}</b> <span className="muted small">{people.get(aid)?.pos1} · {info.meta[aid]?.arch} · {box.get(aid)?.pts ?? 0} pts</span>
                    </div>
                    <div className="mbot">
                      <select value={cur ?? ''} disabled={finished} onChange={(e) => {
                        const d = Number(e.target.value);
                        const m = { ...(def.matchups ?? {}) };
                        for (const [a, x] of Object.entries(m)) if (x === d) delete m[Number(a)];
                        m[aid] = d;
                        setDefense({ ...def, matchups: m }, true);
                      }}>
                        {court.map((did) => <option key={did} value={did}>{surnameOf(people.get(did)?.name ?? '')} E{info.meta[did]?.perd ?? '—'} I{info.meta[did]?.intd ?? '—'}</option>)}
                      </select>
                      <MarkSelect value={sp} delta={defT?.marks[aid]} disabled={finished} onPick={(m) => setSpecial(aid, m)} />
                    </div>
                    {sp && <p className="muted small mhint">{MARKS[sp].hint}.</p>}
                  </div>
                );
              })}
            </div>
            <label className="row tight"><input type="checkbox" checked={!!def.hotDouble} disabled={finished} onChange={(e) => setDefense({ ...def, hotDouble: e.target.checked }, true)} /> 2x1 al que esté on fire (12 o más puntos con la mitad de tiros dentro), solo mientras esté en pista</label>
            <div className="row"><button className="sec" disabled={finished} onClick={() => setDefense({ ...def, matchups: {}, special: null, special2: null, hotDouble: false })}>Todo automático</button></div>
          </section>
          </>)}
          {tacTab === 'mas' && (<>
          <section>
            <h3>Cambios con el partido en marcha</h3>
            <Tabs<Adj> small value={adj} onChange={chooseAdj} options={ADJ_LABEL} />
            <p className="muted small">{adj === 'avisa' ? 'Al empezar cada cuarto y a la mitad mira qué está funcionando; si cambiaría algo, el partido se para y te lo pregunta.' : adj === 'solo' ? 'Cambia el ataque y la defensa según lo que está funcionando, en cada cuarto, a la mitad y en los tiempos muertos. Lo que cambie sale en «Avisos y cambios».' : 'No propone cambios de plan. Los avisos de faltas, rachas y parciales siguen.'}</p>
          </section>
          <LivePresets clubId={info.userSide === 0 ? info.game.home_id : info.game.away_id} disabled={finished} onApply={(t) => {
            const d: Defense = { ...def, ...t.defense, matchups: def.matchups ?? {}, special: def.special ?? null };
            loadTactics({ ...tac, ...t }, d);
          }} />
          <LiveAdvice gameId={info.game.id} disabled={finished} extra={[]} onApply={applyAdvice} />
          <section>
            <h3>Tiempos muertos automáticos</h3>
            <label className="row tight"><input type="checkbox" checked={tac.autoTimeout?.on ?? true} onChange={(e) => { const a = { on: e.target.checked, run: tac.autoTimeout?.run ?? 8 }; setTac({ ...tac, autoTimeout: a }); add({ kind: 'autoTimeout', ...a } as Intervention); }} /> Que el ayudante los pida</label>
            <div className="slot"><span className="sl">Con un parcial de</span><Tabs<string> small value={String(tac.autoTimeout?.run ?? 8)} onChange={(v) => { const a = { on: tac.autoTimeout?.on ?? true, run: Number(v) }; setTac({ ...tac, autoTimeout: a }); add({ kind: 'autoTimeout', ...a } as Intervention); }} options={[['6', '6-0'], ['8', '8-0'], ['10', '10-0'], ['12', '12-0']]} /></div>
          </section>
          </>)}
        </>
      )}

      {curTab === 'stats' && (
        <>
          <section>
            <h3>Equipos</h3>
            {(() => {
              const t = (ids: number[]) => ({
                fg: `${sum(ids, (b) => b.m2 + b.m3)}/${sum(ids, (b) => b.a2 + b.a3)}`,
                t3: `${sum(ids, (b) => b.m3)}/${sum(ids, (b) => b.a3)}`,
                ft: `${sum(ids, (b) => b.ftm)}/${sum(ids, (b) => b.fta)}`,
                reb: sum(ids, (b) => b.orb + b.drb), orb: sum(ids, (b) => b.orb), ast: sum(ids, (b) => b.ast), tov: sum(ids, (b) => b.tov), stl: sum(ids, (b) => b.stl), blk: sum(ids, (b) => b.blk),
              });
              const a = t(info.roster[0]);
              const b = t(info.roster[1]);
              const rows: [string, string | number, string | number][] = [['Tiros de campo', a.fg, b.fg], ['Triples', a.t3, b.t3], ['Tiros libres', a.ft, b.ft], ['Rebotes (of.)', `${a.reb} (${a.orb})`, `${b.reb} (${b.orb})`], ['Asistencias', a.ast, b.ast], ['Pérdidas', a.tov, b.tov], ['Robos', a.stl, b.stl], ['Tapones', a.blk, b.blk]];
              return (
                <div className="tbl">
                  <table>
                    <thead><tr><th className="l"></th><th>{shorts[0]}</th><th>{shorts[1]}</th></tr></thead>
                    <tbody>{rows.map(([l, x, y]) => <tr key={l}><td className="l">{l}</td><td>{x}</td><td>{y}</td></tr>)}</tbody>
                  </table>
                </div>
              );
            })()}
          </section>
          <LiveBox ids={info.roster[side]} box={box} people={people} onCourt={court} title={club(side).name} />
          <LiveBox ids={info.roster[other]} box={box} people={people} onCourt={opp} title={club(other).name} />
        </>
      )}

      {curTab === 'tiros' && (
        <section>
          <LiveCourt shots={shots} ink={ink} period={snap.period} shorts={shorts} names={names} />
        </section>
      )}

      {curTab === 'relato' && (
        <section>
          <ul className="pbp">
            {[...pbpUpTo].reverse().filter((e) => e[0] !== EV.SUB || e[3] === side).map((e, i) => (
              <li key={i} className={`${e[3] === 0 ? 'h' : 'a'} ${e[0] === EV.MADE || e[0] === EV.FT_MADE ? 'sc' : ''}`}>
                <span className="t">{e[0] === EV.START || e[0] === EV.END ? '' : clock(e[2]!)}</span>
                <span className="who">{e[0] === EV.START || e[0] === EV.END ? '' : shorts[e[3]!]}</span>
                <span className="tx">{e[0] === EV.START ? `Empieza el ${e[1]! <= 4 ? `${e[1]}º cuarto` : 'tiempo extra'}` : e[0] === EV.END ? 'Final del periodo' : pbpText(e, names)}{e[0] === EV.TIMEOUT && e[6] ? ' (automático)' : ''}<PlaySteps e={e} names={names} /></span>
                <span className="s" />
              </li>
            ))}
          </ul>
          {pbpUpTo.length === 0 && <p className="muted">Aún no ha empezado.</p>}
        </section>
      )}
    </div>
  );
}
void f1;

const mixText = (m: OffMix) => m.mix.filter((x) => x[1] >= 0.12).slice(0, 2).map(([k, p]) => `${OFF_SYS[k].label.toLowerCase()}${p < 1 ? ` (${Math.round(p * 100)} %)` : ''}`).join(' y ');
function OffNow({ mix, name }: { mix: OffMix; name: (id: number) => string }) {
  return (
    <div className="offnow">
      <div className="small muted">Con los cinco de ahora</div>
      {mix.mix.map(([k, p]) => <div key={k} className="sysrow"><span>{OFF_SYS[k].label}</span><span className="track"><i style={{ width: `${Math.round(p * 100)}%` }} /></span><b>{Math.round(p * 100)} %</b></div>)}
      {mix.mix.length > 1 && <p className="small">Por qué: {offWhy(mix.why, name)}.</p>}
    </div>
  );
}

/** Planes guardados en directo: un toque cambia ataque, ritmo, plan de tiro y defensa (los emparejamientos se mantienen). */
function LivePresets({ clubId, disabled, onApply }: { clubId: number; disabled: boolean; onApply: (t: Tactics) => void }) {
  const { data } = useData<{ slot: number; name: string; tactics: Tactics }[]>('presets', { clubId }, [clubId]);
  const [cur, setCur] = useState<number | null>(null);
  if (!data || !data.length) return null;
  return (
    <section>
      <h3>Planes</h3>
      <div className="segs wrap">
        {data.map((p) => <button key={p.slot} className={cur === p.slot ? 'on' : ''} disabled={disabled} onClick={() => { setCur(p.slot); onApply(p.tactics); }}>{p.name}</button>)}
      </div>
    </section>
  );
}

/** Decisión en un final apretado: tiempo muerto, jugada (y para quién), faltas tácticas y agotar posesión. */
function MomentPanel({ title, situation, timeoutsLeft, players, onDecide, onSkip, onNever }: {
  title: string; situation: string; timeoutsLeft: number; players: { id: number; name: string }[];
  onDecide: (d: { assistant?: boolean; timeout: boolean; play: PlayKey | null; target: number | null; foul: boolean; hold: boolean }) => void; onSkip: () => void; onNever: () => void;
}) {
  // v0.19: compacto (una franja) salvo que abras «Más opciones»; se cierra con ✕ y se puede dejar de parar.
  const [open, setOpen] = useState(false);
  const [play, setPlay] = useState<PlayKey | null>('estrella');
  const [target, setTarget] = useState<number | null>(null);
  const [foul, setFoul] = useState(false);
  const [hold, setHold] = useState(false);
  return (
    <section className="moment">
      <div className="mhead"><b>{title}</b> <span className="small">{situation}</span><button className="link close" aria-label="Cerrar" onClick={onSkip}>✕</button></div>
      <div className="row mbtns">
        <button disabled={timeoutsLeft <= 0} onClick={() => onDecide({ timeout: true, play, target, foul, hold })}>Tiempo muerto ({timeoutsLeft})</button>
        <button className="sec" onClick={() => onDecide({ assistant: true, timeout: false, play: null, target: null, foul: false, hold: false })}>Ayudante</button>
        <button className="sec" onClick={() => setOpen(!open)}>{open ? 'Menos' : 'Más opciones'}</button>
      </div>
      {open && (
        <>
          <div className="slot"><span className="sl">Jugada</span>
            <select value={play ?? ''} onChange={(e) => setPlay((e.target.value || null) as PlayKey | null)} aria-label="Jugada">
              <option value="">Sin jugada: ataque normal</option>
              {(Object.keys(PLAYS) as PlayKey[]).map((k) => <option key={k} value={k}>{PLAYS[k].label}</option>)}
            </select>
          </div>
          {play && (
            <div className="slot"><span className="sl">Para</span>
              <select value={target ?? ''} onChange={(e) => setTarget(e.target.value ? Number(e.target.value) : null)} aria-label="Para quién">
                <option value="">El que mejor encaje</option>
                {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          <label className="row tight"><input type="checkbox" checked={foul} onChange={(e) => setFoul(e.target.checked)} /> Faltas en el último minuto si perdemos</label>
          <label className="row tight"><input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} /> Agotar posesión</label>
          <div className="row mbtns">
            <button className="sec" onClick={() => onDecide({ timeout: false, play, target, foul, hold })}>Aplicar sin parar</button>
            <button className="link small" onClick={onNever}>No parar más en los finales</button>
          </div>
        </>
      )}
    </section>
  );
}
