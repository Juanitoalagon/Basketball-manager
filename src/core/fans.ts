/**
 * v0.30: ídolos de la afición y cómo reacciona la grada a las altas y bajas de tu club.
 *
 * Ídolo: 3 temporadas o más en el club (con partidos) y 18 minutos o más por partido esta temporada o la anterior.
 *  - Su tirón mediático sube 12 (más camisetas y patrocinio, ver marketing.ts).
 *  - Cada partido en casa, el ánimo de la afición sube 0,15 por ídolo (como mucho 3).
 * Si se va uno de tus ídolos (venta, intercambio o rescisión):
 *  - −10 de ánimo si seguía siendo importante;
 *  - sin enfado si ya tenía un papel residual: pedía salir, jugaba menos de 12 minutos o no estaba entre los 8 mejores.
 * Si se va un titular (24 minutos o más) con 2 temporadas o más en el club: −4.
 * Si llega alguien con más media que el mejor de tu plantilla: +4. Si vuelve un ídolo (3 temporadas antes): +3.
 */
import { type Db } from './schema';
import { addNews } from './market';

const seasonsAt = (db: Db, pid: number, club: number) =>
  Number(db.rows<{ n: number }>('SELECT COUNT(DISTINCT season) AS n FROM player_season_stats WHERE player_id = ? AND club_id = ? AND gp > 0', [pid, club])[0]?.n ?? 0);

/** Minutos por partido con ese club en una temporada (todas las competiciones). */
const mpgAt = (db: Db, pid: number, club: number, season: number) => {
  const r = db.rows<{ sec: number | null; gp: number | null }>('SELECT SUM(sec) AS sec, SUM(gp) AS gp FROM player_season_stats WHERE player_id = ? AND club_id = ? AND season = ?', [pid, club, season])[0];
  return r?.gp ? Number(r.sec ?? 0) / Number(r.gp) / 60 : 0;
};

export function isIdol(db: Db, pid: number, club: number, season: number): { idol: boolean; seasons: number; mpg: number } {
  const seasons = seasonsAt(db, pid, club);
  const mpg = Math.max(mpgAt(db, pid, club, season), mpgAt(db, pid, club, season - 1));
  return { idol: seasons >= 3 && mpg >= 18, seasons, mpg };
}

export function idolsOf(db: Db, club: number, season: number): { id: number; name: string; seasons: number }[] {
  return db.rows<{ id: number; name: string }>('SELECT id, name FROM player WHERE club_id = ? AND retired = 0', [club])
    .map((p) => ({ ...p, ...isIdol(db, p.id, club, season) }))
    .filter((p) => p.idol)
    .map((p) => ({ id: p.id, name: p.name, seasons: p.seasons }));
}

const userAndSeason = (db: Db) => db.rows<{ c: number | null; s: number }>('SELECT user_club_id AS c, game_season AS s FROM universe')[0];
const bump = (db: Db, club: number, d: number) => db.exec('UPDATE club SET fans = MAX(0, MIN(100, fans + ?)) WHERE id = ?', [d, club]);

/**
 * Llamar ANTES de mover al jugador (aún en su club de origen, con su petición de salida si la tenía).
 * Solo cuenta para tu club.
 */
export function fansOnMove(db: Db, pid: number, from: number | null, to: number | null): void {
  const u = userAndSeason(db);
  if (!u?.c || from === to) return;
  const name = db.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [pid])[0]?.name ?? '';
  if (from === u.c) {
    const p = db.rows<{ wants_out: number; ovr: number | null }>('SELECT p.wants_out, a.ovr FROM player p LEFT JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [u.s, pid])[0];
    const rank = Number(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND a.ovr > ?', [u.s, from, p?.ovr ?? 0])[0]?.n ?? 0) + 1;
    const now = mpgAt(db, pid, from, u.s);
    const info = isIdol(db, pid, from, u.s);
    const mpg = now > 0 ? now : info.mpg;
    const why = p?.wants_out ? 'pedía salir' : mpg < 12 ? 'ya apenas jugaba' : rank > 8 ? 'ya no era de los importantes' : null;
    if (info.idol) {
      if (why) addNews(db, 'club', `La afición despide con cariño a ${name}, uno de sus ídolos (${info.seasons} temporadas en el club). No hay enfado: ${why}.`, from, pid);
      else {
        bump(db, from, -10);
        addNews(db, 'club', `La grada no perdona la salida de ${name}: era su ídolo (${info.seasons} temporadas en el club) y seguía siendo importante. Ánimo de la afición −10 (va menos gente al pabellón).`, from, pid);
      }
    } else if (!why && mpg >= 24 && info.seasons >= 2) {
      bump(db, from, -4);
      addNews(db, 'club', `A la afición no le gusta perder a ${name}, que jugaba mucho. Ánimo de la afición −4.`, from, pid);
    }
  }
  if (to === u.c) {
    const o = db.rows<{ ovr: number }>('SELECT ovr FROM player_attributes WHERE player_id = ? AND season = ?', [pid, u.s])[0]?.ovr ?? 0;
    const best = Number(db.rows<{ m: number | null }>('SELECT MAX(a.ovr) AS m FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.id <> ?', [u.s, to, pid])[0]?.m ?? 99);
    const back = seasonsAt(db, pid, to) >= 3;
    if (back) { bump(db, to, 3); addNews(db, 'club', `${name} vuelve a casa y la afición lo celebra. Ánimo de la afición +3.`, to, pid); }
    else if (o > best) { bump(db, to, 4); addNews(db, 'club', `Ilusión en la grada con el fichaje de ${name}, el mejor de la plantilla. Ánimo de la afición +4.`, to, pid); }
  }
}

/** Bono de ánimo por partido en casa gracias a los ídolos (0,15 cada uno, como mucho 3). */
export function idolHomeBoost(db: Db, club: number, season: number): number {
  return 0.15 * Math.min(3, idolsOf(db, club, season).length);
}
