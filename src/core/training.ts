/**
 * Entrenamiento durante la temporada (v0.19). Antes el foco del equipo y los planes individuales solo se notaban en
 * la evolución de verano; ahora el 60 % de lo que dan al año se reparte semana a semana (cada lunes, 1/32 de ese
 * 60 %) y el 40 % sigue en verano. Lo que da en total al año no cambia.
 *
 * Intensidad por jugador: «auto» (por defecto) o una fija (suave, normal, duro). En automático:
 *  - quien casi no juega (menos de 12 minutos por partido en los últimos 10 días) entrena duro;
 *  - quien juega mucho (más de 28 minutos) o está muy cansado (cansancio > 0,45) entrena suave;
 *  - el resto, con la intensidad del equipo.
 * Duro: ×1,4 de mejora, +0,04 de cansancio a la semana y ×1,3 de riesgo de lesión; suave: ×0,7, recupera un 15 %
 * más de cansancio y ×0,8 de riesgo.
 */
import { type Db, getSetting, logRating, myId, setSetting } from './schema';
import { shrinkPct } from './metrics';
import { ATTRS, ATTR_KEYS, type AttrKey, type Attrs, type Pos, capToPotential, nudgeOverall, overall } from './attributes';
import { expInClub, pirContexts } from './context';
import { addNews } from './market';
import { INTENSITY, type Intensity, getTraining, trainingBonus } from './world';
import type { Tactics } from './engine';
import { individualBonus } from './club';
import { devFactor, staffOf } from './organization';
import { dateOfDay } from './calendar';
import { Rng, mixSeed } from './rng';

export type PIntensity = 'auto' | Intensity;
export const WEEK_SHARE = 0.6 / 32;
export const SUMMER_SHARE = 0.4;
/** Edad desde la que el entrenamiento de grupo ya no sube la media. */
export const NO_TEAM_GAIN = 29;

export function playerIntensities(db: Db, clubId: number): Record<number, PIntensity> {
  const v = getSetting(db, `pint.${clubId}`);
  return v ? (JSON.parse(v) as Record<number, PIntensity>) : {};
}
export function setPlayerIntensity(db: Db, clubId: number, playerId: number, v: PIntensity): void {
  const all = playerIntensities(db, clubId);
  if (v === 'auto') delete all[playerId];
  else all[playerId] = v;
  setSetting(db, `pint.${clubId}`, JSON.stringify(all));
}
/** Intensidad con la que entrena cada uno esta semana (la que se usó la última vez, para el riesgo de lesión). */
export function effectiveIntensities(db: Db, clubId: number): Record<number, Intensity> {
  const v = getSetting(db, `pint.eff.${clubId}`);
  return v ? (JSON.parse(v) as Record<number, Intensity>) : {};
}
export function autoIntensity(base: Intensity, mpg: number, fatigue: number): Intensity {
  if (fatigue > 0.45 || mpg > 28) return 'suave';
  if (mpg < 12) return 'duro';
  return base;
}

const weekOf = (iso: string) => Math.floor(Date.parse(iso) / (7 * 86_400_000) + 3 / 7); // semanas de lunes a domingo

/** Si ha empezado una semana nueva desde la última vez, entrena una semana. Devuelve si lo hizo. */
export function weeklyTraining(db: Db, season: number, day: number, seed: number): boolean {
  const iso = dateOfDay(season, day);
  if (!iso) return false;
  const wk = weekOf(iso);
  const last = Number(getSetting(db, 'train.week') ?? 0);
  if (last === 0) { setSetting(db, 'train.week', String(wk)); return false; }
  if (wk <= last) return false;
  setSetting(db, 'train.week', String(wk));
  trainOneWeek(db, season, day, seed + wk);
  // v0.27: cada 4 semanas, medias dinámicas según cómo esté rindiendo cada uno.
  if (wk % 4 === 0) dynamicRatings(db, season, day);
  // v0.29: cada 8 semanas, parte del cuerpo técnico con lo que han mejorado los tuyos entrenando.
  if (wk % 8 === 0) trainingReport(db, season);
  return true;
}

export function trainOneWeek(db: Db, season: number, day: number, seed: number): void {
  const rng = new Rng(mixSeed(seed, 9091));
  const mpg = new Map(db.rows<{ id: number; m: number }>(
    `SELECT b.player_id AS id, SUM(b.sec) / 60.0 / COUNT(*) AS m FROM game_player_box b JOIN game g ON g.id = b.game_id
     WHERE g.season = ? AND g.day > ? AND g.day <= ? GROUP BY b.player_id`,
    [season, day - 10, day],
  ).map((r) => [r.id, r.m]));
  // Las ligas de simulación rápida no guardan la hoja de cada partido: ahí todo el progreso va en verano (developAttrs). Si
  // un club no ha jugado aún (pretemporada), nadie se queda sin entrenar por no jugar.
  const inSeason = new Set(db.rows<{ id: number }>("SELECT DISTINCT player_id AS id FROM player_season_stats WHERE season = ? AND source = 'sim'", [season]).map((r) => r.id));
  const plans = new Map(db.rows<{ player_id: number; plan: string }>('SELECT player_id, plan FROM player_training').map((r) => [r.player_id, r.plan]));
  const mine = myId(db);
  const clubs = db.rows<{ id: number; facilities: number }>('SELECT id, facilities FROM club WHERE competition_id IS NOT NULL OR country <> \'US\'');
  const userClub = db.rows<{ c: number | null }>('SELECT user_club_id AS c FROM universe')[0]?.c ?? null;
  const logKey = `train.log.${season}`;
  const log = userClub ? (JSON.parse(getSetting(db, logKey) ?? '{}') as Record<number, Record<string, number>>) : {};
  for (const c of clubs) {
    const t = getTraining(db, c.id);
    const tac = t.focus === 'estilo' ? tacticsOf(db, c.id) : undefined;
    const dev = devFactor(staffOf(db, c.id));
    const manual = playerIntensities(db, c.id);
    const eff: Record<number, Intensity> = {};
    const rows = db.rows<Record<string, number | string | null>>(
      `SELECT p.id, p.pos1, p.height_cm, p.birth_year, p.potential, p.fatigue, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.club_id = ? AND p.retired = 0 AND p.injury_games = 0 AND p.id <> ?`, // v0.34: «Mi jugador» entrena por su cuenta
      [season, c.id, mine],
    );
    const week = rows.some((r) => mpg.has(Number(r.id)));
    const year = !week && rows.some((r) => inSeason.has(Number(r.id)));
    for (const r of rows) {
      const id = Number(r.id);
      const plays = week ? mpg.get(id) ?? 0 : year ? 0 : 15;
      const fat = Number(r.fatigue ?? 0);
      const m = mpg.get(id) ?? 0;
      const ii: Intensity = manual[id] && manual[id] !== 'auto' ? (manual[id] as Intensity) : autoIntensity(t.intensity, m, fat);
      eff[id] = ii;
      const age = season - Number(r.birth_year);
      const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
      const tt = { ...t, intensity: ii };
      const plan = plans.get(id);
      const only = !plan && (age >= NO_TEAM_GAIN || plays < 10);
      const team = trainingBonus(attrs, age, tt, c.facilities, rng, dev, tac, WEEK_SHARE);
      let next = only ? attrs : team;
      if (plan) next = individualBonus(next, plan, age, INTENSITY[ii].dev * (1 + 0.15 * (c.facilities - 3)) * WEEK_SHARE, rng);
      const ovr = Number(r.ovr);
      // v0.35: entrenar con el grupo sube la media hasta los 28 años y a quien juega (10 minutos o más); desde los 29, o
      // sin jugar, mantiene. Con un plan individual se mejora a cualquier edad (planAge), y jugar bien también sube.
      next = capToPotential(attrs, next, r.pos1 as Pos, Number(r.height_cm), ovr, Number(r.potential), plan ? 1 : 0);
      // v0.33: la élite apenas sube ya entrenando: con 86 o más, 1 de cada 3 semanas; con 90 o más, 1 de cada 8.
      if (ovr >= 86 && !rng.chance(ovr >= 90 ? 1 / 8 : 1 / 3)) next = attrs;
      const changed = ATTR_KEYS.filter((k) => next[k] !== attrs[k]);
      if (changed.length && c.id === userClub) {
        const g = (log[id] ??= {});
        for (const k of changed) g[k] = (g[k] ?? 0) + (next[k] - attrs[k]);
      }
      if (changed.length) {
        const nOvr = overall(next, r.pos1 as Pos, Number(r.height_cm));
        logRating(db, id, season, day, plan ? 'plan' : 'entreno', nOvr - ovr);
        if (c.id === userClub && nOvr > Number(r.ovr)) {
          const g = (log[id] ??= {});
          g.ovr = (g.ovr ?? 0) + (nOvr - Number(r.ovr));
        }
        db.exec(`UPDATE player_attributes SET ${changed.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...changed.map((k) => next[k]), nOvr, id, season]);
      }
      if (ii === 'duro') db.exec('UPDATE player SET fatigue = MIN(1, fatigue + 0.04) WHERE id = ?', [id]);
      else if (ii === 'suave' && fat > 0) db.exec('UPDATE player SET fatigue = fatigue * 0.85 WHERE id = ?', [id]);
    }
    setSetting(db, `pint.eff.${c.id}`, JSON.stringify(eff));
  }
  if (userClub) setSetting(db, logKey, JSON.stringify(log));
}

/**
 * v0.27: lo que ha dado el entrenamiento en tu plantilla esta temporada (atributos que han subido y puntos de media).
 */
export function trainingLog(db: Db, clubId: number, season: number) {
  const log = JSON.parse(getSetting(db, `train.log.${season}`) ?? '{}') as Record<number, Record<string, number>>;
  const dyn = JSON.parse(getSetting(db, `dyn.${season}`) ?? '{}') as Record<number, number>;
  const label = new Map(ATTRS.map((a) => [a.key as string, a.label]));
  return db.rows<{ id: number; name: string; ovr: number }>('SELECT p.id, p.name, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC', [season, clubId])
    .map((p) => {
      const g = log[p.id] ?? {};
      const gains = Object.entries(g).filter(([k, v]) => k !== 'ovr' && v !== 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: label.get(k) ?? k, n: v }));
      return { id: p.id, name: p.name, ovr: p.ovr, trainOvr: g.ovr ?? 0, formOvr: dyn[p.id] ?? 0, points: gains.reduce((a, x) => a + x.n, 0), gains: gains.slice(0, 4) };
    });
}

/**
 * v0.27: medias dinámicas. Cada 4 semanas se compara la valoración por minuto de la temporada (con 150 minutos o
 * más, todas las competiciones) con la que se espera de su media y puesto: objetivo = redondeo de 6·(ratio − 1)
 * (+0,4 con 23 años o menos, −0,4 con 32 o más), entre −4 y +4 en la temporada (v0.32; más allá de ±2 hacen falta 400 minutos). Si el objetivo está por encima de
 * lo que ya ha cambiado, sube 1 punto; si está por debajo, baja 1 (como mucho 1 cada 4 semanas). Si sube por encima
 * de su potencial, el potencial sube con él (explosión). Tocan los atributos que más pesan en su puesto.
 */
/**
 * v0.35: qué ha hecho mejor (o peor) de lo que dicen sus atributos. Se ordena a los jugadores de cada liga en cada
 * estadística y en el atributo que la explica: si mete triples como los 10 mejores y su nota de triple es del montón, ahí
 * está la mejora. El acierto se corrige por los tiros que lleva (con pocos, se acerca al de la liga).
 */
export const FORM_STATS: { attrs: AttrKey[]; word: string; of: (s: Row, l: { t3: number; t2: number; ft: number }) => number | null }[] = [
  { attrs: ['sht3'], word: 'triple', of: (s, l) => (s.fga3! + s.fga2! >= 40 ? shrinkPct(s.fgm3!, s.fga3!, l.t3, 70) * (0.5 + Math.min(1, (2400 * s.fga3!) / s.sec! / 8)) : null) },
  { attrs: ['fin', 'sht2'], word: 'tiro de dos', of: (s, l) => (s.fga2! >= 30 ? shrinkPct(s.fgm2!, s.fga2!, l.t2, 70) : null) },
  { attrs: ['ft'], word: 'tiros libres', of: (s, l) => (s.fta! >= 15 ? shrinkPct(s.ftm!, s.fta!, l.ft, 30) : null) },
  { attrs: ['cre', 'drive'], word: 'anotación', of: (s) => s.pts! / s.sec! },
  { attrs: ['pas', 'vis'], word: 'pase', of: (s) => s.ast! / s.sec! },
  { attrs: ['dreb', 'oreb'], word: 'rebote', of: (s) => (s.orb! + s.drb!) / s.sec! },
  { attrs: ['stl', 'ant'], word: 'robos', of: (s) => s.stl! / s.sec! },
  { attrs: ['blk', 'intim'], word: 'tapones', of: (s) => s.blk! / s.sec! },
  { attrs: ['hdl'], word: 'cuidado del balón', of: (s) => -s.tov! / Math.max(1, s.ast! + s.fga2! + s.fga3!) },
  { attrs: ['perd', 'intd'], word: 'defensa a su par', of: (s) => (s.dfga! >= 40 ? -(s.dfgm! + 25) / (s.dfga! + 55) : null) },
];
type Row = Record<string, number>;
const GAP_COLS = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'dfga', 'dfgm'];
/** Diferencia entre el puesto que ocupa en la estadística y en el atributo (de −1 a 1), por jugador. */
export function formGaps(rows: Row[]): Map<number, number[]> {
  const out = new Map<number, number[]>(rows.map((r) => [r.id!, FORM_STATS.map(() => 0)]));
  if (rows.length < 20) return out;
  const sum = (k: string) => rows.reduce((a, r) => a + r[k]!, 0);
  const l = { t3: sum('fgm3') / Math.max(1, sum('fga3')), t2: sum('fgm2') / Math.max(1, sum('fga2')), ft: sum('ftm') / Math.max(1, sum('fta')) };
  const rank = (xs: { id: number; v: number }[]) => { xs.sort((a, b) => a.v - b.v); return new Map(xs.map((x, i) => [x.id, i / Math.max(1, xs.length - 1)])); };
  FORM_STATS.forEach((f, i) => {
    const xs = rows.map((r) => ({ id: r.id!, v: f.of(r, l), a: f.attrs.reduce((s, k) => s + r[k]!, 0) / f.attrs.length })).filter((x): x is { id: number; v: number; a: number } => x.v !== null);
    const rs = rank(xs.map((x) => ({ id: x.id, v: x.v })));
    const ra = rank(xs.map((x) => ({ id: x.id, v: x.a })));
    for (const x of xs) out.get(x.id)![i] = rs.get(x.id)! - ra.get(x.id)!;
  });
  return out;
}

export function dynamicRatings(db: Db, season: number, day = 0): string[] {
  const key = `dyn.${season}`;
  const dyn = JSON.parse(getSetting(db, key) ?? '{}') as Record<number, number>;
  const userClub = db.rows<{ c: number | null }>('SELECT user_club_id AS c FROM universe')[0]?.c ?? null;
  const out: string[] = [];
  const rows = db.rows<Record<string, number | string | null>>(
    `SELECT p.id, p.name, p.club_id, p.pos1, p.height_cm, p.birth_year, p.potential, p.potential_est, st.*, a.* FROM (
       SELECT player_id, MAX(club_id) AS st_club, SUM(sec) AS sec, ${GAP_COLS.map((c) => `SUM(${c}) AS s_${c}`).join(', ')}, SUM(fga2 + fga3 + 0.44 * fta + tov) AS uso, SUM(pts + orb + drb + ast + stl + blk + fd - (fga2 + fga3 - fgm2 - fgm3) - (fta - ftm) - tov - blka - pf) AS pir
       FROM player_season_stats WHERE season = ? AND source = 'sim' GROUP BY player_id HAVING SUM(sec) >= 9000) st
     JOIN player p ON p.id = st.player_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.id <> ?`, // v0.34: «Mi jugador» mejora con sus propios puntos
    [season, season, myId(db)],
  );
  // v0.33: lo que se espera de cada uno depende también de sus compañeros y de los balones que juega (context.ts).
  const ctx = pirContexts(db, season);
  const ratioOf = (r: (typeof rows)[number]) =>
    Number(r.pir) / (Number(r.sec) / 60) / Math.max(0.05, expInClub(ctx, Number(r.club_id ?? r.st_club), Number(r.ovr), r.pos1 as Pos, Number(r.uso) / Number(r.sec)));
  // v0.34: se compara con lo que rinde de media su liga: si todos están un 5 % por encima de lo esperado, nadie sube por
  // eso (subían cientos de jugadores a la vez cada temporada).
  const compOf = new Map(db.rows<{ id: number; c: number | null }>('SELECT id, competition_id AS c FROM club').map((c) => [c.id, c.c ?? 0]));
  const lg = new Map<number, [number, number]>();
  // v0.35: en qué ha rendido por encima o por debajo de sus atributos, comparando con los de su liga.
  const groups = new Map<number, Row[]>();
  for (const r of rows) {
    const c = compOf.get(Number(r.club_id ?? r.st_club)) ?? 0;
    const o = { id: Number(r.id), sec: Number(r.sec) } as Row;
    for (const k of GAP_COLS) o[k] = Number(r[`s_${k}`]);
    for (const k of ATTR_KEYS) o[k] = Number(r[k]);
    (groups.get(c) ?? groups.set(c, []).get(c)!).push(o);
  }
  const gaps = new Map<number, number[]>();
  for (const g of groups.values()) for (const [id, v] of formGaps(g)) gaps.set(id, v);
  for (const r of rows) {
    const c = compOf.get(Number(r.club_id ?? r.st_club)) ?? 0;
    const x = lg.get(c) ?? [0, 0];
    x[0] += Math.max(0.4, Math.min(1.8, ratioOf(r))) * Number(r.sec);
    x[1] += Number(r.sec);
    lg.set(c, x);
  }
  for (const r of rows) {
    const id = Number(r.id);
    const ovr = Number(r.ovr);
    const pos = r.pos1 as Pos;
    const age = season - Number(r.birth_year);
    const l = lg.get(compOf.get(Number(r.club_id ?? r.st_club)) ?? 0);
    const ratio = ratioOf(r) / (l && l[1] > 0 ? Math.max(0.8, Math.min(1.25, l[0] / l[1])) : 1);
    // v0.30: nunca por debajo de 45 de media. v0.32: entre −4 y +4 en la temporada, pero pasar de ±2 exige un
    // rendimiento sostenido: 400 minutos o más (unos 15-20 partidos); con menos, entre −2 y +2.
    // v0.33: cuanto más arriba, más cuesta seguir subiendo: 0,15 menos por cada punto por encima de 84 (con 90, −0,9). Bajar no cuesta más.
    const raw0 = 6 * (ratio - 1) + (age <= 23 ? 0.4 : age >= 32 ? -0.4 : 0);
    const raw = raw0 > 0 ? Math.max(0, raw0 - 0.15 * Math.max(0, ovr - 84)) : raw0;
    const long = Number(r.sec) >= 24000;
    const target = Math.max(long ? -4 : -2, Math.min(long ? 4 : 2, Math.round(raw)));
    const cum = dyn[id] ?? 0;
    const dir: 1 | -1 | 0 = target > cum && ovr < 95 ? 1 : target < cum && ovr > 45 ? -1 : 0;
    if (!dir) continue;
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    const gap = gaps.get(id) ?? [];
    const best = FORM_STATS.map((f, i) => ({ f, g: (gap[i] ?? 0) * dir })).filter((x) => x.g > 0.12).sort((x, y) => y.g - x.g).slice(0, 2);
    const next = nudgeOverall(attrs, pos, Number(r.height_cm), dir, best.flatMap((x) => x.f.attrs));
    const nOvr = overall(next, pos, Number(r.height_cm));
    if (nOvr === ovr) continue;
    const changed = ATTR_KEYS.filter((k) => next[k] !== attrs[k]);
    db.exec(`UPDATE player_attributes SET ${changed.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...changed.map((k) => next[k]), nOvr, id, season]);
    if (nOvr > Number(r.potential)) db.exec('UPDATE player SET potential = ?, potential_est = MAX(potential_est, ?) WHERE id = ?', [nOvr, nOvr, id]);
    dyn[id] = cum + dir;
    const what = best.length ? best.map((x) => x.f.word).join(' y ') : null;
    logRating(db, id, season, day, 'forma', nOvr - ovr, what ?? `rinde ${dir > 0 ? 'más' : 'menos'} de lo esperado`);
    if (userClub !== null && Number(r.club_id) === userClub) {
      const txt = dir > 0
        ? `${r.name} sube a ${nOvr} de media por lo bien que está jugando${what ? `, sobre todo en ${what}` : ''} (${dyn[id] > 0 ? '+' : ''}${dyn[id]} esta temporada).`
        : `${r.name} baja a ${nOvr} de media: está rindiendo por debajo de lo esperado${what ? `, sobre todo en ${what}` : ''} (${dyn[id]} esta temporada).`;
      addNews(db, 'forma', txt, userClub, id, { type: 'player', id });
      out.push(txt);
    }
  }
  setSetting(db, key, JSON.stringify(dyn));
  return out;
}

function tacticsOf(db: Db, clubId: number): Tactics | undefined {
  const r = db.rows<{ data: string }>('SELECT data FROM tactics WHERE club_id = ?', [clubId])[0];
  return r ? (JSON.parse(r.data) as Tactics) : undefined;
}

/** Para la pantalla: intensidad elegida, la que toca en automático y por qué. */
export function intensityOverview(db: Db, clubId: number, season: number, day: number) {
  const t = getTraining(db, clubId);
  const manual = playerIntensities(db, clubId);
  const mpg = new Map(db.rows<{ id: number; m: number }>(
    `SELECT b.player_id AS id, SUM(b.sec) / 60.0 / COUNT(*) AS m FROM game_player_box b JOIN game g ON g.id = b.game_id
     WHERE g.season = ? AND g.day > ? AND g.day <= ? GROUP BY b.player_id`,
    [season, day - 10, day],
  ).map((r) => [r.id, r.m]));
  const out: Record<number, { set: PIntensity; auto: Intensity; why: string }> = {};
  for (const p of db.rows<{ id: number; fatigue: number }>('SELECT id, fatigue FROM player WHERE club_id = ? AND retired = 0', [clubId])) {
    const m = mpg.get(p.id) ?? 0;
    const a = autoIntensity(t.intensity, m, p.fatigue ?? 0);
    const why = p.fatigue > 0.45 ? 'muy cansado' : m > 28 ? `${Math.round(m)} min por partido` : m < 12 ? (m ? `solo ${Math.round(m)} min` : 'no juega') : 'como el equipo';
    out[p.id] = { set: manual[p.id] ?? 'auto', auto: a, why };
  }
  return out;
}

/** v0.29: noticia con los que más han mejorado entrenando esta temporada (atributos y media). */
export function trainingReport(db: Db, season: number): void {
  const club = db.rows<{ c: number | null }>('SELECT user_club_id AS c FROM universe')[0]?.c ?? null;
  if (!club) return;
  const top = trainingLog(db, club, season).filter((r) => r.points > 0).sort((a, b) => b.points - a.points).slice(0, 4);
  if (!top.length) return;
  const parts = top.map((r) => `${r.name} +${r.points} (${r.gains.slice(0, 2).map((g) => `${g.label.toLowerCase()} +${g.n}`).join(', ')}${r.trainOvr > 0 ? `; media +${r.trainOvr}` : ''})`);
  addNews(db, 'club', `Lo que más ha mejorado entrenando: ${parts.join('; ')}.`, club);
}
