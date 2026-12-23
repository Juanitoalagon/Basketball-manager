/**
 * v0.34: a qué jugador histórico de la NBA se parece alguien, por estilo y por lo que se espera que haga.
 *
 * Los históricos (src/data/historicos.ts) son datos reales: la media de sus tres mejores temporadas y, en nueve
 * apartados (uso, triples, tiros libres, faltas que saca, rebote de ataque y de defensa, pase, robos y tapones), a qué
 * porcentaje de la liga de su época superaba. Del jugador del juego se hace lo mismo frente a los jugadores de la NBA
 * de la partida, después de llevar sus atributos al nivel que se quiere mirar (suelo, techo o el de ahora): todos
 * suben o bajan lo mismo, así que conserva su estilo. Gana el de menor distancia en estilo, altura, puesto y nivel.
 *
 * «Lo que se espera» es la media de puntos, rebotes y asistencias de sus cinco parecidos, así que es una cifra de NBA.
 */
import { ATTR_KEYS, type Attrs, POSITIONS, type Pos } from './attributes';
import { HIST, HIST_SOURCE } from '../data/historicos';
import { ratings } from './engine';
import { NBA } from './leagues';
import type { Db } from './schema';

const FEATS = ['uso', 'tres', 'tl', 'faltas', 'reo', 'red', 'pase', 'robo', 'tapon'] as const;
type Feat = (typeof FEATS)[number];
/** Lo que más define el estilo pesa más. */
const W: Record<Feat, number> = { uso: 1.2, tres: 1.4, tl: 0.6, faltas: 0.6, reo: 0.9, red: 0.9, pase: 1.4, robo: 0.6, tapon: 1 };
/** Por debajo de este nivel no hay históricos con tres temporadas jugando de verdad en la NBA. */
export const HIST_MIN = 75;

export interface HistLike { name: string; pos: string; cm: number; from: number; to: number; level: number; pts: number; reb: number; ast: number; match: number }
export interface HistView { level: number; like: HistLike[]; expect: { pts: number; reb: number; ast: number } | null }
export interface Similar { source: string; now: HistView | null; floor: HistView | null; ceiling: HistView | null }

const HISTS = HIST.map((r) => ({
  name: r[0] as string, pos: r[1] as Pos, cm: r[2] as number, from: r[3] as number, to: r[4] as number, level: r[5] as number,
  pts: r[6] as number, reb: r[7] as number, ast: r[8] as number, f: r.slice(9) as number[],
}));

export function styleFeats(a: Attrs, h: number, w?: number): Record<Feat, number> {
  const r = ratings(a, h, 0, w);
  return { uso: r.usage, tres: r.three, tl: a.ft, faltas: r.foulDraw, reo: r.oreb, red: r.dreb, pase: 0.8 * r.pass + 0.2 * r.handle, robo: r.steal, tapon: r.rimProt };
}
type Row = Record<string, number>;
const attrsOf = (r: Row, d = 0): Attrs => Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.max(1, Math.min(99, r[k]! + d))])) as Attrs;

/** Valores de los jugadores de rotación de la NBA de la partida (los 330 mejores), de menor a mayor. */
export function nbaPool(db: Db, season: number): Record<Feat, number[]> {
  const rows = db.rows<Row>(
    'SELECT p.height_cm, p.wingspan_cm, a.* FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ? JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 ORDER BY a.ovr DESC LIMIT 330',
    [NBA, season],
  ).map((r) => styleFeats(attrsOf(r), r.height_cm!, r.wingspan_cm!));
  return Object.fromEntries(FEATS.map((f) => [f, rows.map((x) => x[f]).sort((x, y) => x - y)])) as Record<Feat, number[]>;
}
function pct(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m]! < v) lo = m + 1; else hi = m; }
  return sorted.length ? (100 * lo) / sorted.length : 50;
}

/** Los históricos más parecidos a unos percentiles, una altura, un puesto y un nivel. */
export function closest(p: Record<Feat, number>, cm: number, pos: Pos, level: number, n = 5): HistLike[] {
  const sw = FEATS.reduce((s, f) => s + W[f], 0);
  return HISTS.map((h) => {
    let d = 0;
    FEATS.forEach((f, i) => { d += W[f] * ((p[f] - h.f[i]!) / 25) ** 2; });
    const style = d / sw;
    const step = Math.abs(POSITIONS.indexOf(pos) - POSITIONS.indexOf(h.pos));
    const total = style + ((cm - h.cm) / 9) ** 2 * 0.5 + (step === 0 ? 0 : step === 1 ? 0.35 : 3) + ((level - h.level) / 2.5) ** 2 * 0.5;
    return { h, style, total };
  }).sort((x, y) => x.total - y.total).slice(0, n)
    .map(({ h, style }) => ({ name: h.name, pos: h.pos, cm: h.cm, from: h.from, to: h.to, level: h.level, pts: h.pts, reb: h.reb, ast: h.ast, match: Math.round(100 * Math.exp(-0.35 * style)) }));
}

export function similar(db: Db, id: number, floor: number | null, ceiling: number | null): Similar | null {
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (season === undefined) return null;
  const r = db.rows<Row & { pos1: Pos }>('SELECT p.height_cm, p.wingspan_cm, p.pos1, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, id])[0];
  if (!r) return null;
  if (Math.max(r.ovr!, floor ?? 0, ceiling ?? 0) < HIST_MIN) return { source: HIST_SOURCE, now: null, floor: null, ceiling: null };
  const pool = nbaPool(db, season);
  const view = (level: number | null): HistView | null => {
    if (level === null || level < HIST_MIN) return null;
    const f = styleFeats(attrsOf(r, level - r.ovr!), r.height_cm!, r.wingspan_cm!);
    const like = closest(Object.fromEntries(FEATS.map((k) => [k, pct(pool[k], f[k])])) as Record<Feat, number>, r.height_cm!, r.pos1, level);
    const m = (k: 'pts' | 'reb' | 'ast') => Math.round((10 * like.reduce((s, x) => s + x[k], 0)) / like.length) / 10;
    return { level, like, expect: { pts: m('pts'), reb: m('reb'), ast: m('ast') } };
  };
  return { source: HIST_SOURCE, now: view(r.ovr!), floor: view(floor), ceiling: view(ceiling) };
}
