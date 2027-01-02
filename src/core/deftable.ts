/**
 * v0.38: lo que cabe esperar de cada defensa contra el próximo rival, en puntos por partido (menos = mejor). Sale de la cuenta de los
 * entrenadores (gameplan.ts), ajustada con partidos simulados, y se enseña junto a cada opción para que se vea si compensa.
 */
import { DEF_KEYS, type DefFocus, type DefLine, type DefSystem, type EnginePlayer, type EngineTeam, type Level, type MarkMode, ratings } from './engine';
import { type CoachMan, type DefPlan, bestDefense, expectedPoints, rotationMen } from './gameplan';
import { overall } from './attributes';
import type { Db } from './schema';
import { getUniverse, loadTeam } from './season';

export const menOf = (t: EngineTeam): CoachMan[] => rotationMen(t.players, (p: EnginePlayer) => overall(p.attrs, p.pos1, p.height_cm), (p) => ratings(p.attrs, p.height_cm, 0, p.wingspan_cm));
/** De puntos por 100 posesiones a puntos por partido (unas 73 posesiones) y con un poco de prudencia. */
export const PER_GAME = 0.73 * 0.9;
const FOCI: DefFocus[] = ['equilibrada', 'pintura', 'perimetro'];
const MODES: MarkMode[] = ['dos', 'trampa', 'poste', 'negar', 'caja', 'fisico', 'flotar'];

export interface DefTable {
  rival: string;
  /** Puntos por partido que anotarían de más (+) o de menos (−) que con lo que tienes puesto. */
  system: Record<DefSystem, number>;
  focus: Record<DefFocus, number>;
  pressure: Record<Level, number>;
  line: Record<DefLine, number>;
  /** Por rival (los ocho que más juegan) y marcaje: lo que cambia sobre tu plan sin marcajes. */
  marks: Record<number, Partial<Record<MarkMode, number>>>;
  best: { plan: DefPlan; gain: number };
}
export function defTableOf(theirs: CoachMan[], mine: CoachMan[], cur: DefPlan): Omit<DefTable, 'rival'> {
  const val = (p: DefPlan) => expectedPoints(theirs, mine, p, null) * PER_GAME;
  const bare: DefPlan = { ...cur, special: null };
  const v0 = val(bare);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const of = <K extends string>(ks: readonly K[], f: (k: K) => DefPlan) => Object.fromEntries(ks.map((k) => [k, r1(val(f(k)) - v0)])) as Record<K, number>;
  const bd = bestDefense(theirs, mine, bare, null, { base: bare.system, loyal: 0.4, keepPressure: true });
  return {
    system: of(DEF_KEYS, (system) => ({ ...bare, system })),
    focus: of(FOCI, (focus) => ({ ...bare, focus })),
    pressure: of(['menos', 'normal', 'mas'] as const, (pressure) => ({ ...bare, pressure })),
    line: of(['atras', 'media', 'toda', 'tmedia', 'ttoda'] as const, (line) => ({ ...bare, line })),
    marks: Object.fromEntries([...theirs].sort((a, b) => b.m - a.m).slice(0, 9).map((x) => [x.p.id, of(MODES, (mode) => ({ ...bare, special: { id: x.p.id, mode } }))])),
    best: { plan: bd.plan, gain: r1(bd.gain * PER_GAME) },
  };
}
export function defTable(db: Db, gameId: number, cur: DefPlan): DefTable | null {
  const u = getUniverse(db)!;
  const g = db.rows<{ home_id: number; away_id: number; competition_id: number }>('SELECT home_id, away_id, competition_id FROM game WHERE id = ?', [gameId])[0];
  const me = u.user_club_id;
  if (!g || !me) return null;
  const opp = g.home_id === me ? g.away_id : g.home_id;
  const theirs = menOf(loadTeam(db, opp, u.game_season, g.competition_id)), mine = menOf(loadTeam(db, me, u.game_season, g.competition_id));
  if (theirs.length < 5 || mine.length < 5) return null;
  return { rival: db.rows<{ s: string }>('SELECT short AS s FROM club WHERE id = ?', [opp])[0]?.s ?? '', ...defTableOf(theirs, mine, cur) };
}
