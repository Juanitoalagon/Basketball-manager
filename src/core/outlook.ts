/**
 * Precontratos con universitarios y jugadores NBA (v0.14).
 *
 * NCAA: se les puede ofrecer un contrato para la temporada que viene aunque les queden años de universidad (como
 * Saint-Supéry, que dejó Gonzaga por el Valencia). El acuerdo queda condicionado al draft: si sale elegido en la
 * primera ronda, se anula. Su decisión:
 *   - Proyección en el draft: puesto entre los universitarios que se presentarían este verano (los de 23 años, o
 *     de 21-22 con media 64 o más, o de 20 con 69 o más, por media + la mitad de lo que le falta para su potencial
 *     estimado; con 58 de media o menos no le elige nadie). Si la proyección le da entre los 14 primeros, solo
 *     piensa en la NBA y no escucha ofertas.
 *   - Pide más cuanto más alto sale en el draft (×1,4 en primera ronda, ×1,1 en segunda, ×0,9 sin draft) y cuanta
 *     más universidad le queda (+15 % por año: dejarla antes de tiempo hay que pagarlo). Un español al que le ofrece
 *     un club español pide un 15 % menos (vuelve a casa).
 *   - En pretemporada (antes de que empiece la NCAA) puede dejar la universidad e incorporarse ya.
 * NBA: en su último año de contrato. Si su equipo le renovaría (está entre los 7 mejores de la plantilla y tiene
 * 33 años o menos), no escucha: seguirá en la NBA. Si no, pide ×1,2 (en vez del ×1,6 de quien deja la NBA en
 * mitad de contrato); un español con un club español, un 10 % menos.
 */
import { type Db } from './schema';
import { NBA, NCAA } from './leagues';

export type OutlookKind = 'europa' | 'nba' | 'ncaa';
export interface Outlook {
  kind: OutlookKind;
  /** ¿Escucha ofertas? */
  ok: boolean;
  /** Multiplica lo que pide. */
  factor: number;
  /** Texto corto para la lista. */
  label: string;
  /** Explicación. */
  detail: string;
  /** 'draft': el acuerdo se anula si sale elegido en la primera ronda. */
  cond: 'draft' | null;
  /** Proyección en el draft (puesto) para los universitarios. */
  pick?: number | null;
  /** Años de universidad que le quedarían. */
  yearsLeft?: number;
}

/** ¿Deja la NCAA este verano por edad y nivel? (misma regla que collegeExit). */
export function leavesCollege(ageNext: number, ovr: number): boolean {
  return ageNext >= 23 || (ageNext >= 21 && ovr >= 64) || (ageNext >= 20 && ovr >= 69);
}
const draftScore = (ovr: number, pot: number) => ovr + 0.5 * (pot - ovr);

/** Puntuación de draft de los universitarios que se presentarían este verano (y los que ya tienen precontrato). */
function draftPool(db: Db, season: number): number[] {
  const pre = new Set(db.rows<{ player_id: number }>('SELECT player_id FROM precontract').map((r) => r.player_id));
  return db.rows<{ id: number; birth_year: number; ovr: number; potential_est: number }>(
    `SELECT p.id, p.birth_year, a.ovr, p.potential_est FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ?
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0`,
    [NCAA, season],
  )
    .filter((r) => r.ovr >= 58 && (leavesCollege(season + 1 - r.birth_year, r.ovr) || pre.has(r.id)))
    .map((r) => draftScore(r.ovr, r.potential_est))
    .sort((a, b) => b - a);
}

/** Para muchas consultas seguidas (recomendaciones): la tabla del draft y el séptimo de cada plantilla NBA, una vez. */
export interface OutlookCache { pool?: number[]; seventh?: Map<number, number>; buyerES?: boolean }

export function outlookOf(db: Db, playerId: number, buyer: number, season: number, cache?: OutlookCache): Outlook {
  const p = db.rows<{ club_id: number | null; comp: number | null; birth_year: number; ovr: number; potential_est: number; nationality: string; until: number | null; club: string | null }>(
    `SELECT p.club_id, c.competition_id AS comp, p.birth_year, a.ovr, p.potential_est, p.nationality, k.until, c.name AS club FROM player p
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id LEFT JOIN contract k ON k.player_id = p.id WHERE p.id = ?`,
    [season, playerId],
  )[0];
  const base: Outlook = { kind: 'europa', ok: true, factor: 1, label: '', detail: '', cond: null };
  if (!p) return { ...base, ok: false, detail: 'Jugador no encontrado.' };
  const buyerES = cache?.buyerES ?? db.rows<{ country: string | null }>('SELECT country FROM club WHERE id = ?', [buyer])[0]?.country === 'ES';
  if (cache) cache.buyerES = buyerES;
  const home = buyerES && p.nationality === 'ES';
  if (p.comp === NCAA) {
    const ageNext = season + 1 - p.birth_year;
    const leaves = leavesCollege(ageNext, p.ovr);
    const yearsLeft = leaves ? 0 : Math.max(1, 23 - ageNext);
    const sc = draftScore(p.ovr, p.potential_est);
    const pool = cache?.pool ?? draftPool(db, season);
    if (cache) cache.pool = pool;
    const pick = p.ovr < 58 ? null : pool.filter((x) => x > sc).length + 1;
    const round = pick === null || pick > 60 ? 0 : pick <= 30 ? 1 : 2;
    const draftTxt = round === 1 ? `1.ª ronda del draft (n.º ~${pick})` : round === 2 ? '2.ª ronda del draft' : 'sin draft';
    const leftTxt = yearsLeft ? `le ${yearsLeft === 1 ? 'queda 1 año' : `quedan ${yearsLeft} años`} de universidad` : 'acaba la universidad';
    if (round === 1 && pick! <= 14) {
      return { ...base, kind: 'ncaa', ok: false, factor: 1, label: `Lotería del draft (~${pick})`, detail: `Proyección: ${draftTxt}. Solo piensa en la NBA.`, cond: 'draft', pick, yearsLeft };
    }
    const factor = (round === 1 ? 1.4 : round === 2 ? 1.1 : 0.9) * (1 + 0.15 * yearsLeft) * (home ? 0.85 : 1);
    return {
      ...base, kind: 'ncaa', factor, cond: 'draft', pick, yearsLeft,
      label: `${round === 1 ? `1.ª ronda (~${pick})` : round === 2 ? '2.ª ronda' : 'Sin draft'} · ${yearsLeft ? `${yearsLeft} ${yearsLeft === 1 ? 'año' : 'años'} de NCAA` : 'último año'}`,
      detail: `Proyección: ${draftTxt}; ${leftTxt}.${yearsLeft ? ' Para dejarla antes hay que tentarle.' : ''}${home ? ' Volver a casa le atrae.' : ''} Si sale elegido en la primera ronda, el acuerdo se anula.`,
    };
  }
  if (p.comp === NBA) {
    const seventh = cache?.seventh?.get(p.club_id!) ?? db.rows<{ ovr: number }>(
      'SELECT a.ovr FROM player x JOIN player_attributes a ON a.player_id = x.id AND a.season = ? WHERE x.club_id = ? AND x.retired = 0 ORDER BY a.ovr DESC LIMIT 1 OFFSET 6',
      [season, p.club_id],
    )[0]?.ovr ?? 0;
    if (cache) (cache.seventh ??= new Map()).set(p.club_id!, seventh);
    const age = season + 1 - p.birth_year;
    const keeps = p.ovr >= seventh && age <= 33;
    if (keeps) return { ...base, kind: 'nba', ok: false, label: 'Seguirá en la NBA', detail: `${p.club ?? 'Su equipo'} cuenta con él: le renovará.` };
    return { ...base, kind: 'nba', factor: 1.2 * (home ? 0.9 : 1), label: 'Sin sitio en la NBA', detail: `${p.club ?? 'Su equipo'} no le renovará: escucha ofertas de Europa${home ? ' (y volver a casa le atrae)' : ''}.` };
  }
  return base;
}
