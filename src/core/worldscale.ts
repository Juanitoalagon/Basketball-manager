/**
 * v0.35: escala mundial de atributos. «El 99 es el mejor del mundo en ese aspecto, y a partir de ahí todos los demás».
 *
 * 1. Lo que vale cada uno en cada aspecto (en puntos de siempre):
 *    · jugadores reales con estadísticas de la temporada 2026-27 (NBA, y desde la v0.39 ACB, FEB, Europa, NCAA y Liga U): el puesto
 *      que ocupan en la estadística que mide ese aspecto (triples, libres, rebotes, asistencias, robos, tapones y puntos
 *      por 36 minutos), con más peso cuanto más han jugado; las de Europa se rebajan por el nivel de la liga;
 *    · el resto: lo normal para su media y su puesto más lo que le distingue (recortado un poco: antes mandaba la suerte).
 * 2. Se ordena a todos y cada puesto de la lista recibe su nota (RANKS): 1.º 99, 12.º 94, 50.º 90, 220.º 83…
 * 3. Se mueven los demás atributos hasta que la media queda como estaba.
 *
 * Se hace una sola vez (al crear la partida o al abrir una anterior). Después cada uno evoluciona por su cuenta; arriba
 * cuesta más subir (attributes.ts, SCALE), así que los 90 siguen siendo pocos.
 */
import { ACB_ROSTERS, type RealProf, type RealRow, USER_TWEAKS } from '../data/acb2026';
import { WORLD_ROSTERS } from '../data/world2026';
import { REVIEW_V039 } from '../data/review039';
import { ATTRS, ATTR_KEYS, type AttrKey, type Attrs, HEIGHT_MEAN, PROFILE, type Pos, compress, expand, overall, overallManual } from './attributes';
import { type Db, getSetting, setSetting } from './schema';

/** Nota que recibe cada puesto de la clasificación mundial de un atributo (entre medias, interpolando). */
export const RANKS: readonly [number, number][] = [[1, 99], [3, 98], [6, 96], [12, 94], [25, 92], [50, 90], [110, 87], [220, 83], [400, 79], [650, 75], [900, 72]];
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/* ───────────── Estadísticas reales ───────────── */

type Stat = 'p' | 'r' | 'a' | 's' | 'b' | 't3' | 'ft';
export const STAT_OF: Partial<Record<AttrKey, { stat: Stat; w: number }>> = {
  sht3: { stat: 't3', w: 0.6 }, ft: { stat: 'ft', w: 0.85 }, dreb: { stat: 'r', w: 0.7 }, oreb: { stat: 'r', w: 0.5 },
  pas: { stat: 'a', w: 0.7 }, vis: { stat: 'a', w: 0.65 }, stl: { stat: 's', w: 0.7 }, ant: { stat: 's', w: 0.45 },
  blk: { stat: 'b', w: 0.8 }, intim: { stat: 'b', w: 0.65 }, cre: { stat: 'p', w: 0.55 }, drive: { stat: 'p', w: 0.3 }, fin: { stat: 'p', w: 0.25 }, sht2: { stat: 'p', w: 0.25 },
};
/** Cuánto vale una estadística de la Euroliga o la Eurocup llevada a la NBA. */
const EURO: Record<Stat, number> = { p: 0.8, r: 0.88, a: 0.85, s: 0.85, b: 0.8, t3: 0.96, ft: 1 };
/** Puntos de siempre según el % de la NBA al que supera. */
const CURVE: readonly [number, number][] = [[0, 40], [10, 50], [25, 59], [50, 69], [75, 79], [90, 90], [97, 100], [100, 110]];
export function lerpTable(t: readonly [number, number][], x: number): number {
  if (x <= t[0]![0]) return t[0]![1];
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1]!;
    const b = t[i]!;
    if (x <= b[0]) return a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  }
  return t[t.length - 1]![1];
}
/** Pocos tiros pesan poco: el acierto se acerca al de la liga según lo que ha jugado (como en el resto de la app). */
const shrunk = (p: RealProf, s: Stat, mean: number): number | null => {
  const v = p[s];
  if (v === null || v === undefined) return s === 't3' ? mean - 0.09 : null;
  return s === 't3' || s === 'ft' ? mean + (v - mean) * clamp(0.35 + 0.65 * p.w, 0, 1) : v;
};
export interface RealSkill { ovr: number; w: number; raw: Partial<Record<AttrKey, number>> }
let cache: Map<string, RealSkill> | null = null;
/** Lo que dicen las estadísticas reales de cada jugador, en puntos de siempre. */
export function realSkills(): Map<string, RealSkill> {
  if (cache) return cache;
  const rows: { r: RealRow; p: RealProf; nba: boolean }[] = [];
  const add = (packs: Record<string, RealRow[]>, isNba: (c: string) => boolean) => {
    for (const [club, rs] of Object.entries(packs)) for (const r of rs) if (r[10]) rows.push({ r, p: r[10] as RealProf, nba: isNba(club) });
  };
  const NBA = new Set(['ATL', 'BOS', 'BKN', 'CHA', 'CHI', 'CLE', 'DAL', 'DEN', 'DET', 'GSW', 'HOU', 'IND', 'LAC', 'LAL', 'MEM', 'MIA', 'MKE', 'MIN', 'NOP', 'NYK', 'OKC', 'ORL', 'PHI', 'PHX', 'POR', 'SAC', 'SPU', 'TOR', 'UTA', 'WAS']);
  add(ACB_ROSTERS, () => false);
  add(WORLD_ROSTERS, (c) => NBA.has(c));
  const ref = rows.filter((x) => x.nba && x.p.w >= 0.5);
  const mean = { t3: 0.355, ft: 0.78 } as Partial<Record<Stat, number>>;
  const sorted = Object.fromEntries((['p', 'r', 'a', 's', 'b', 't3', 'ft'] as Stat[]).map((s) => [s, ref.map((x) => shrunk(x.p, s, mean[s] ?? 0)).filter((v): v is number => v !== null).sort((a, b) => a - b)])) as Record<Stat, number[]>;
  const pct = (s: Stat, v: number) => { const xs = sorted[s]; let n = 0; for (const x of xs) n += x < v ? 1 : x === v ? 0.5 : 0; return (100 * n) / Math.max(1, xs.length); };
  cache = new Map();
  for (const { r, p, nba } of rows) {
    const raw: RealSkill['raw'] = {};
    for (const [k, d] of Object.entries(STAT_OF) as [AttrKey, { stat: Stat; w: number }][]) {
      const v = shrunk(p, d.stat, mean[d.stat] ?? 0);
      if (v !== null) raw[k] = lerpTable(CURVE, pct(d.stat, v * (nba ? 1 : EURO[d.stat])));
    }
    const old = cache.get(r[1]);
    if (!old || old.w < p.w) cache.set(r[1], { ovr: r[7], w: clamp(p.w, 0, 1), raw });
  }
  // v0.39: ACB, Primera FEB, Europa, NCAA y Liga U ya vienen con su nivel en cada aspecto (data/review039.ts).
  for (const [name, v] of REVIEW_V039) {
    const raw: RealSkill['raw'] = {};
    for (const [k, d] of Object.entries(STAT_OF) as [AttrKey, { stat: Stat; w: number }][]) { const x = v[d.stat]; if (x !== null) raw[k] = x; }
    cache.set(name, { ovr: v.ovr, w: v.w, raw });
  }
  return cache;
}

/* ───────────── Reparto ───────────── */

const HB = (pos: Pos, h: number) => (h - HEIGHT_MEAN[pos]) * 0.35;
const MENTAL = new Set(ATTRS.filter((a) => a.group === 'men').map((a) => a.key as AttrKey));
const SPLIT = ATTR_KEYS.filter((k) => !MENTAL.has(k) && k !== 'sta');
const DEFENCE = new Set<AttrKey>(['perd', 'pnr', 'hlpd', 'intd']);
const PHYS = new Set<AttrKey>(['spd', 'agi', 'jmp']);
export interface ScaleRow { id: number; name: string; real: boolean; pos: Pos; h: number; age: number; ovr: number; attrs: Attrs; ranked: boolean }

/** Valor de cada atributo antes de ordenar. `old`: las notas vienen de la escala anterior a la 0.35. */
export function latent(r: ScaleRow, old: boolean, yearsSince = 0): Record<string, number> {
  const out: Record<string, number> = {};
  const lvl = r.ovr - HB(r.pos, r.h);
  const sk = r.real ? realSkills().get(r.name) : undefined;
  const decay = 0.85 ** yearsSince;
  for (const k of SPLIT) {
    const prof = PROFILE[r.pos][k] ?? 0;
    const a = r.attrs[k];
    let raw = expand(a);
    // En la escala anterior, a partir de 88 lo que se espera de cada puesto se descontaba cada vez menos.
    if (old) raw = prof > 0 && a > 88 ? a + (prof * 0.9 * (a - 88)) / 11 : a;
    const phys = k === 'spd' || k === 'agi' || k === 'jmp';
    const exp = lvl + prof;
    let v = exp + (raw - exp) * 0.75;
    if (phys && r.real) {
      // Lo atlético depende de la edad y del cuerpo, no de lo bueno que sea (Jokić no salta como el que más). Sin dato
      // propio, se estima con lo que hace en la pista: tapones y puntos para el salto, robos y puntos para la velocidad.
      const s1 = sk ? ((k === 'jmp' ? sk.raw.blk! : sk.raw.stl!) - 69) * 0.1 + (sk.raw.cre! - 69) * 0.07 : 0;
      v = 0.75 * lvl + 0.25 * 66 - (k === 'jmp' ? 3 : 0) + prof + (raw - exp) * 0.5 + s1 - Math.max(0, r.age - 27) * 1.2 - (k === 'jmp' ? 0 : Math.max(0, r.h - 194) * 0.35);
    }
    // Sin estadísticas de tiros defendidos, la defensa de los reales se inclina hacia lo que dicen sus robos y tapones.
    if (sk && DEFENCE.has(k)) v += clamp((sk.raw.stl! + sk.raw.blk!) / 2 - lvl, -36, 12) * 0.6;
    // Lo que el usuario indicó a mano (USER_TWEAKS) manda sobre la estadística.
    const byHand = r.real ? USER_TWEAKS[r.name]?.attrs?.[k] : undefined;
    if (byHand !== undefined) v = raw + clamp(byHand, -2, 5);
    const s = sk?.raw[k];
    if (s !== undefined && sk && byHand === undefined) {
      const w = STAT_OF[k]!.w * (0.35 + 0.65 * sk.w) * decay;
      v = v * (1 - w) + (s + (r.ovr - sk.ovr) * 0.6) * w;
    }
    out[k] = v;
  }
  return out;
}
/** Mueve los atributos (menos los de cabeza y los fijados) lo mismo hasta que la media queda en `target`. */
export function refit(a: Attrs, pos: Pos, h: number, target: number, keep: ReadonlySet<string>, real = false): Attrs {
  // Lo que tiene un dato real detrás (o depende del cuerpo) se mueve menos que lo que es solo estimado.
  const f = (k: AttrKey) => (!real ? 1 : PHYS.has(k) ? 0.12 : DEFENCE.has(k) ? 0.35 : STAT_OF[k] ? 1.1 - 0.7 * STAT_OF[k]!.w : 1);
  // Al subir, lo que no es propio de su puesto apenas se mueve: un base de 1,88 no gana poste ni rebote para cuadrar la media.
  const up = (k: AttrKey) => { const x = PROFILE[pos][k] ?? 0; return real && STAT_OF[k] ? 1 : x <= -10 ? 0.08 : x <= -5 ? 0.45 : 1; };
  const at = (d: number): Attrs => {
    const o = { ...a };
    for (const k of SPLIT) if (!keep.has(k)) o[k] = clamp(Math.round(compress(expand(a[k]) + d * f(k) * (d > 0 ? up(k) : 1))), 5, 98);
    return o;
  };
  let lo = -40;
  let hi = 40;
  let best = a;
  let err = Math.abs(overall(a, pos, h) - target);
  for (let i = 0; i < 14 && err > 0; i++) {
    const m = (lo + hi) / 2;
    const x = at(m);
    const v = overall(x, pos, h);
    if (Math.abs(v - target) < err) { err = Math.abs(v - target); best = x; }
    if (v < target) lo = m; else hi = m;
  }
  return best;
}
export function scaleWorld(rows: ScaleRow[], old: boolean, yearsSince = 0): void {
  const L = rows.map((r) => latent(r, old, yearsSince));
  const target = rows.map((r) => r.ovr);
  for (const [i, r] of rows.entries()) for (const k of SPLIT) r.attrs[k] = clamp(L[i]![k]!, 1, 130);
  // Dos vueltas: ordenar y poner nota, y reajustar la media sin tocar a los mejores de cada aspecto.
  for (let turn = 0; turn < 2; turn++) {
    const keep = rows.map((r) => new Set<string>(!old && r.real ? Object.keys(USER_TWEAKS[r.name]?.attrs ?? {}) : []));
    for (const k of SPLIT) {
      const val = (i: number) => (turn ? expand(rows[i]!.attrs[k]) + 0.02 * L[i]![k]! : L[i]![k]!);
      const order = rows.map((_, i) => i).filter((i) => rows[i]!.ranked).sort((x, y) => val(y) - val(x));
      const kn = RANKS.map(([n, t]) => [val(order[Math.min(order.length, n) - 1]!), t] as [number, number]).reverse();
      const low = kn[0]!;
      rows.forEach((r, i) => {
        const v = val(i);
        // Por debajo del último escalón la nota es la de siempre, uniéndose poco a poco.
        const x = v >= low[0] ? lerpTable(kn, v) : v - (low[0] - low[1]) * clamp((v - 40) / Math.max(1, low[0] - 40), 0, 1);
        const n = clamp(Math.round(r.ranked ? x : Math.min(x, 97)), 5, 99);
        r.attrs[k] = n;
        if (n >= 94) keep[i]!.add(k);
      });
    }
    rows.forEach((r, i) => { r.attrs = refit(r.attrs, r.pos, r.h, target[i]!, keep[i]!, r.real); });
  }
}

/** Media dada a cada jugador real en los datos de 2026-27 (las revisadas a mano mandan). */
function declared(custom: boolean): Map<string, number> {
  const out = new Map<string, number>();
  for (const packs of [WORLD_ROSTERS, ACB_ROSTERS]) for (const rs of Object.values(packs)) for (const r of rs) out.set(r[1], r[7]);
  if (!custom) for (const [name, v] of REVIEW_V039) out.set(name, v.ovr); // v0.39: la revisión manda
  return out;
}
const KEY = 'scale.v035';
/** Marca una partida creada ya con la escala nueva en el generador. */
/** ¿Se pueden comparar los atributos de esas dos temporadas? No, si entre medias cambió la escala. */
export function sameScale(db: Db, from: number, to: number): boolean {
  const s = Number(getSetting(db, KEY) ?? 1);
  return !(from < s && to >= s && s > 1);
}
export const markNewScale = (db: Db) => setSetting(db, `${KEY}.gen`, '1');
/** Una sola vez por partida. Devuelve cuántos jugadores ha recolocado. */
export function applyWorldScale(db: Db): number {
  if (getSetting(db, KEY)) return 0;
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (season === undefined) return 0;
  const old = !getSetting(db, `${KEY}.gen`);
  const given = old ? null : declared(!!getSetting(db, 'pack.custom'));
  // En una partida nueva la media es la de los datos o, en los inventados, la de la fórmula de manual (los otros papeles no la hinchan).
  const goal = (r: Record<string, number | string | null>): number => {
    const g = String(r.origin ?? '').startsWith('real') ? given!.get(String(r.name)) : undefined;
    return g !== undefined && Math.abs(g - Number(r.ovr)) <= 6 ? g : overallManual(r as unknown as Attrs, r.pos1 as Pos, Number(r.height_cm));
  };
  const rows = db.rows<Record<string, number | string | null>>(
    'SELECT p.id, p.name, p.origin, p.pos1, p.height_cm, p.birth_year, p.youth, p.retired, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired <> 1', [season],
  ).map((r): ScaleRow => ({
    id: Number(r.id), name: String(r.name), real: String(r.origin ?? '').startsWith('real'), pos: r.pos1 as Pos, h: Number(r.height_cm), age: season - Number(r.birth_year),
    ovr: old ? Number(r.ovr) : goal(r),
    ranked: !Number(r.youth ?? 0) && Number(r.retired) === 0, attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs,
  }));
  if (rows.length) {
    scaleWorld(rows, old, season - 2026);
    const sql = `UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`;
    for (const r of rows) db.exec(sql, [...ATTR_KEYS.map((k) => r.attrs[k]), overall(r.attrs, r.pos, r.h), r.id, season]);
  }
  setSetting(db, KEY, old ? String(season) : '1'); // en una partida anterior, la temporada en la que cambió la escala
  return rows.length;
}

/** Cuántos caben en cada nota de arriba: un 99, tres con 98 o más… */
export const TOP: readonly [number, number][] = [[1, 99], [3, 98], [7, 97], [13, 96], [25, 95]];
/**
 * Cada verano: arriba no caben todos. En cada aspecto el 99 es para el mejor (si llega a 95) y los siguientes bajan un
 * escalón si ha entrado gente por delante. La media de cada uno se queda como estaba. Devuelve cuántas notas cambian.
 */
export function rankTop(db: Db, season: number): number {
  const rows = db.rows<Record<string, number | string>>(
    `SELECT p.id AS pid, p.pos1, p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.youth = 0 AND p.id IS NOT ? AND MAX(${SPLIT.map((k) => `a.${k}`).join(', ')}) >= 95`, [season, Number(getSetting(db, 'mj.pid') ?? 0) || null],
  ).map((r) => ({ id: Number(r.pid), pos: r.pos1 as Pos, h: Number(r.height_cm), ovr: Number(r.ovr), attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs, touched: new Set<string>() }));
  let n = 0;
  for (const k of SPLIT) {
    const xs = rows.filter((r) => r.attrs[k] >= 95).sort((a, b) => b.attrs[k] - a.attrs[k] || b.ovr - a.ovr || a.id - b.id);
    xs.forEach((r, i) => {
      const top = TOP.find(([m]) => i < m)?.[1] ?? 94;
      const v = i === 0 ? 99 : Math.min(r.attrs[k], top);
      if (v !== r.attrs[k]) { r.attrs[k] = v; r.touched.add(k); n++; }
    });
    for (const r of xs) if (r.attrs[k] >= 94) r.touched.add(k);
  }
  const sql = `UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`;
  for (const r of rows) {
    if (!r.touched.size) continue;
    let a = r.attrs;
    // El hueco se cubre con lo que no está entre lo mejor del mundo (como mucho hasta 94).
    if (overall(a, r.pos, r.h) !== r.ovr) {
      a = refit(a, r.pos, r.h, r.ovr, r.touched);
      for (const k of SPLIT) if (!r.touched.has(k)) a[k] = Math.min(a[k], Math.max(94, r.attrs[k]));
    }
    db.exec(sql, [...ATTR_KEYS.map((k) => a[k]), overall(a, r.pos, r.h), r.id, season]);
  }
  return n;
}
