/**
 * Calendario de la temporada. Cada «día» del juego es una fecha real y ningún club juega dos veces el mismo día:
 *  - Liga (ACB y Primera FEB): sábados, 34 jornadas desde el primer sábado de octubre.
 *  - Europa: miércoles de las semanas impares 1-27 (14 jornadas de grupos); cuartos, semifinales y final
 *    los miércoles de las semanas 30, 32 y 33.
 *  - Copa del Rey: una semana propia tras la jornada 17 (sin liga ese fin de semana): cuartos el jueves,
 *    semifinales el sábado y final el domingo.
 *  - Playoffs ACB: desde el martes siguiente a la última jornada, un partido cada dos días.
 */
import { type Db, getSetting, setSetting } from './schema';
import { NBAE, NBAE_START } from './nbaeurope';

export type SlotKind = 'liga' | 'euro' | 'copa' | 'euroko' | 'playoffs' | 'fiba';
export interface Slot { day: number; date: string; kind: SlotKind; round: number }
/** v0.17: días de cada competición europea con el formato real (ver europe.ts). */
export interface EuroDays {
  /** groups[r] = día de la jornada r de la (primera) fase de grupos o liga regular. */
  groups: number[];
  /** Segunda fase de grupos (BCL: grupos de octavos), groups2[r] con r desde 1. */
  groups2: number[];
  /** ko[k] = días de la ronda k de eliminatorias (partido g de la serie el día ko[k][g]). */
  ko: number[][];
}
export interface SeasonCalendar {
  slots: Slot[];
  /** v0.19: días de los parones de selecciones (vacío si no hay). */
  fiba?: number[];
  /** v0.17: formato europeo real (null en temporadas con el formato antiguo). */
  v3: Record<number, EuroDays> | null;
  /** league[r] = día de la jornada r (1-34). */
  league: number[];
  /** euro[k] = día de la jornada k de grupos (1-14). */
  euro: number[];
  copa: number[];
  euroKo: number[];
  playoffs: number[];
}

export const LEAGUE_ROUNDS = 34;
export const EURO_ROUNDS = 14;
const EURO_WEEKS = Array.from({ length: EURO_ROUNDS }, (_, i) => 2 * i + 1); // 1, 3, … 27
const EURO_KO_WEEKS = [30, 32, 33];
const COPA_AFTER = 17;

const cache = new Map<string, SeasonCalendar>();
/** v0.19: el primer parón de selecciones, tras la jornada 8 (finales de noviembre). */
const FIBA_AFTER = 8;
/** v0.17: primera temporada con el formato europeo real (las anteriores de una partida guardada siguen como estaban). */
let V3_FROM = Infinity;
export function setEuroV3From(season: number): void { V3_FROM = season; }
/** v0.19: primera temporada con parones de selecciones (ventanas FIBA) en el calendario. */
let FIBA_FROM = Infinity;
export function setFibaFrom(season: number): void { FIBA_FROM = season; }
export function fibaPauses(season: number): boolean { return season >= FIBA_FROM; }
export function euroV3(season: number): boolean { return season >= V3_FROM; }

function firstSaturdayOfOctober(year: number): Date {
  const d = new Date(Date.UTC(year, 9, 1));
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export function seasonCalendar(season: number): SeasonCalendar {
  const v3 = euroV3(season);
  const ck = `${season}|${v3 ? 3 : 2}|${fibaPauses(season) ? 'f' : ''}`;
  const hit = cache.get(ck);
  if (hit) return hit;
  if (v3) {
    const cal = calendarV3(season);
    cache.set(ck, cal);
    return cal;
  }
  const raw: { date: Date; kind: SlotKind; round: number }[] = [];
  let sat = firstSaturdayOfOctober(season);
  for (let w = 1; w <= LEAGUE_ROUNDS; w++) {
    const ek = EURO_WEEKS.indexOf(w);
    if (ek >= 0) raw.push({ date: plus(sat, -3), kind: 'euro', round: ek + 1 });
    const ko = EURO_KO_WEEKS.indexOf(w);
    if (ko >= 0) raw.push({ date: plus(sat, -3), kind: 'euroko', round: ko + 1 });
    raw.push({ date: sat, kind: 'liga', round: w });
    sat = plus(sat, 7);
    if (w === COPA_AFTER) {
      // Semana de la Copa: no hay liga ese fin de semana.
      raw.push({ date: plus(sat, -2), kind: 'copa', round: 1 });
      raw.push({ date: sat, kind: 'copa', round: 2 });
      raw.push({ date: plus(sat, 1), kind: 'copa', round: 3 });
      sat = plus(sat, 7);
    }
  }
  // Playoffs: hasta 13 partidos (3 + 5 + 5), uno cada dos días.
  const lastSat = plus(sat, -7);
  for (let i = 0; i < 16; i++) raw.push({ date: plus(lastSat, 3 + 2 * i), kind: 'playoffs', round: i + 1 });
  raw.sort((a, b) => a.date.getTime() - b.date.getTime());
  const slots = raw.map((s, i) => ({ day: i + 1, date: iso(s.date), kind: s.kind, round: s.round }));
  const pick = (k: SlotKind) => slots.filter((s) => s.kind === k).sort((a, b) => a.round - b.round).map((s) => s.day);
  const cal: SeasonCalendar = { slots, v3: null, league: [0, ...pick('liga')], euro: [0, ...pick('euro')], copa: pick('copa'), euroKo: pick('euroko'), playoffs: pick('playoffs') };
  cache.set(ck, cal);
  return cal;
}

/**
 * v0.17: calendario con el formato europeo real de 2026-27 (semana w = la de la jornada w de liga, del martes al
 * sábado; la semana de la Copa no tiene Europa):
 *  - EuroLeague: liga de 20 a doble vuelta (38 jornadas): martes de las semanas 1-28 y 10 jueves (semanas dobles);
 *    play-in martes y jueves de la semana 29; cuartos al mejor de 5 (semanas 30-32); Final Four: semifinales el
 *    jueves de la semana 33 y final el domingo.
 *  - EuroCup: 4 grupos de 8 a doble vuelta (14 jornadas, miércoles de las semanas impares 1-27); octavos, cuartos,
 *    semifinales y final al mejor de 3 (miércoles y lunes desde la semana 28).
 *  - Champions League: 8 grupos de 4 (6 jornadas, martes de octubre a diciembre); play-in al mejor de 3 (enero);
 *    grupos de octavos (4 de 4, 6 jornadas, de enero a marzo); cuartos al mejor de 3; Final Four (semana 32).
 */
function calendarV3(season: number): SeasonCalendar {
  type Tag = { comp: number; part: 'g' | 'g2' | 'ko'; round: number; game: number };
  const byDate = new Map<string, { date: Date; kind: SlotKind; round: number; tags: Tag[] }>();
  const add = (date: Date, kind: SlotKind, round: number, tag?: Tag) => {
    const k = iso(date);
    const cur = byDate.get(k);
    if (cur) { if (tag) cur.tags.push(tag); if (kind === 'liga' || kind === 'copa' || kind === 'playoffs') { cur.kind = kind; cur.round = round; } return; }
    byDate.set(k, { date, kind, round, tags: tag ? [tag] : [] });
  };
  const satOf: Date[] = [];
  let sat = firstSaturdayOfOctober(season);
  // v0.19: parones de selecciones (ventanas FIBA de noviembre y de febrero, tras la Copa): una semana sin liga ni Europa.
  const fiba = fibaPauses(season);
  let fibaN = 0;
  for (let w = 1; w <= LEAGUE_ROUNDS; w++) {
    satOf[w] = sat;
    add(sat, 'liga', w);
    sat = plus(sat, 7);
    if (fiba && w === FIBA_AFTER) { add(plus(sat, -2), 'fiba', ++fibaN); sat = plus(sat, 7); }
    if (w === COPA_AFTER) {
      add(plus(sat, -2), 'copa', 1);
      add(sat, 'copa', 2);
      add(plus(sat, 1), 'copa', 3);
      sat = plus(sat, 7);
      if (fiba) { add(plus(sat, -2), 'fiba', ++fibaN); sat = plus(sat, 7); }
    }
  }
  const lastSat = plus(sat, -7);
  for (let i = 0; i < 16; i++) add(plus(lastSat, 3 + 2 * i), 'playoffs', i + 1);
  const D = (w: number, off: number) => plus(satOf[w]!, off);
  const TUE = -4, WED = -3, THU = -2, SUN = 1, MON = 2;
  // EuroLeague.
  const elDays: Date[] = [];
  const doubles = [2, 4, 6, 9, 12, 15, 19, 22, 25, 27];
  for (let w = 1; w <= 28; w++) { elDays.push(D(w, TUE)); if (doubles.includes(w)) elDays.push(D(w, THU)); }
  elDays.forEach((d, i) => add(d, 'euro', i + 1, { comp: 4, part: 'g', round: i + 1, game: 0 }));
  const elKo: Date[][] = [[D(29, TUE)], [D(29, THU)], [D(30, TUE), D(30, THU), D(31, TUE), D(31, THU), D(32, TUE)], [D(33, THU)], [D(33, SUN)]];
  // EuroCup.
  for (let r = 1; r <= 14; r++) add(D(2 * r - 1, WED), 'euro', r, { comp: 5, part: 'g', round: r, game: 0 });
  const ecSeq = [D(28, WED), D(28, MON), D(29, WED), D(29, MON), D(30, WED), D(30, MON), D(31, WED), D(31, MON), D(32, WED), D(32, MON), D(33, WED), D(33, MON)];
  const ecKo = [0, 1, 2, 3].map((k) => ecSeq.slice(3 * k, 3 * k + 3));
  // Champions League.
  [1, 2, 4, 6, 8, 10].forEach((w, i) => add(D(w, TUE), 'euro', i + 1, { comp: 6, part: 'g', round: i + 1, game: 0 }));
  [15, 16, 18, 19, 21, 22].forEach((w, i) => add(D(w, TUE), 'euro', i + 7, { comp: 6, part: 'g2', round: i + 7, game: 0 }));
  const bclKo: Date[][] = [[D(12, TUE), D(13, TUE), D(14, TUE)], [D(24, TUE), D(25, TUE), D(26, TUE)], [D(32, -1)], [D(32, SUN)]];
  const ko: Record<number, Date[][]> = { 4: elKo, 5: ecKo, 6: bclKo };
  // v0.21: NBA Europe (desde 2030): 30 jornadas en los días de la EuroLeague, cuartos al mejor de 5 y Final Four.
  if (season >= NBAE_START) {
    elDays.slice(0, 30).forEach((d, i) => add(d, 'euro', i + 1, { comp: NBAE, part: 'g', round: i + 1, game: 0 }));
    ko[NBAE] = [elKo[2]!, elKo[3]!, elKo[4]!];
  }
  for (const [comp, rounds] of Object.entries(ko)) rounds.forEach((days, k) => days.forEach((d, g) => add(d, 'euroko', k + 1, { comp: Number(comp), part: 'ko', round: k + 1, game: g })));
  const raw = [...byDate.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
  const slots = raw.map((s, i) => ({ day: i + 1, date: iso(s.date), kind: s.kind, round: s.round }));
  const pick = (k: SlotKind) => slots.filter((s) => s.kind === k).sort((a, b) => a.round - b.round).map((s) => s.day);
  const v3: Record<number, EuroDays> = {};
  for (const comp of season >= NBAE_START ? [4, 5, 6, NBAE] : [4, 5, 6]) {
    const e: EuroDays = { groups: [0], groups2: [], ko: [] };
    raw.forEach((s, i) => {
      for (const t of s.tags) {
        if (t.comp !== comp) continue;
        if (t.part === 'g') e.groups[t.round] = i + 1;
        else if (t.part === 'g2') e.groups2[t.round] = i + 1;
        else (e.ko[t.round - 1] ??= [])[t.game] = i + 1;
      }
    });
    v3[comp] = e;
  }
  return { slots, v3, league: [0, ...pick('liga')], euro: [0], copa: pick('copa'), euroKo: [], playoffs: pick('playoffs'), fiba: pick('fiba') };
}

export function dateOfDay(season: number, day: number): string | null {
  return seasonCalendar(season).slots[day - 1]?.date ?? null;
}

/** Última jornada de liga ya jugada (0 en pretemporada). */
export function leagueRoundPlayed(db: Db, season: number): number {
  return Number(db.rows<{ r: number | null }>("SELECT MAX(round) AS r FROM game WHERE season = ? AND competition_id = 1 AND stage = 'regular' AND status = 'jugado'", [season])[0]?.r ?? 0);
}

/** Siguiente día de una eliminatoria después de `day`. */
export function nextKoDay(season: number, comp: number, day: number): number {
  const cal = seasonCalendar(season);
  if (cal.v3 && comp >= 4) return cal.v3[comp]!.ko.flat().sort((a, b) => a - b).find((d) => d > day) ?? day + 1;
  const list = comp === 3 ? cal.copa : comp >= 4 ? cal.euroKo : cal.playoffs;
  return list.find((d) => d > day) ?? day + 1;
}

/**
 * Partidas de versiones anteriores: el calendario viejo ponía Europa y liga el mismo día.
 * Se recolocan los partidos de la temporada en curso con el calendario nuevo (el orden se conserva).
 */
export function migrateCalendar(db: Db): void {
  if (getSetting(db, 'calendar') === '2') return;
  const u = db.rows<{ game_season: number }>('SELECT game_season FROM universe')[0];
  if (!u) {
    setSetting(db, 'calendar', '2');
    return;
  }
  const season = u.game_season;
  const cal = seasonCalendar(season);
  const map = (stage: string, day: number, round: number | null): number => {
    if (stage === 'regular') return cal.league[Math.min(LEAGUE_ROUNDS, round ?? day)] ?? day;
    if (stage === 'grupos') return cal.euro[Math.min(EURO_ROUNDS, Math.max(1, Math.round(day / 2)))] ?? day;
    if (stage === 'copa') return cal.copa[Math.min(2, Math.max(0, day - 18))] ?? day;
    if (stage === 'eliminatoria') return cal.euroKo[day <= 30 ? 0 : day <= 32 ? 1 : 2] ?? day;
    return cal.playoffs[Math.max(0, day - 35)] ?? day; // playoffs
  };
  for (const g of db.rows<{ id: number; stage: string; day: number; round: number | null }>('SELECT id, stage, day, round FROM game WHERE season = ?', [season])) {
    const nd = map(g.stage, g.day, g.round);
    const round = g.stage === 'grupos' ? Math.max(1, Math.round(g.day / 2)) : g.round;
    db.exec('UPDATE game SET day = ?, round = ? WHERE id = ?', [nd, round, g.id]);
  }
  const played = db.rows<{ d: number | null }>("SELECT MAX(day) AS d FROM game WHERE season = ? AND status = 'jugado'", [season])[0]?.d ?? 0;
  db.exec('UPDATE universe SET game_day = ?', [played ?? 0]);
  setSetting(db, 'calendar', '2');
}
