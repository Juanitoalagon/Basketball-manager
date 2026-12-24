/**
 * v0.33: las estrellas no se quedan sin equipo.
 *
 * Antes, un club de la IA solo fichaba agentes libres si le faltaban jugadores (menos de 12) y si el sueldo cabía en lo
 * que le sobraba: Wembanyama (99) acabó contrato, su franquicia no podía pagarle con la plantilla ya llena y se quedó
 * libre toda la temporada. Ahora, por orden de media, cada agente libre recibe ofertas de los clubes de la IA a los que
 * mejora (sería de sus 8 mejores): el club hace sitio cortando a los que no juegan (del 9.º hacia abajo, hasta 3) y, si
 * no llega, ofrece lo que tiene (al menos el 60 % de lo que pide). El jugador elige el mejor destino.
 * La NBA puede pasarse un 15 % de su presupuesto (impuesto de lujo).
 */
import { type Db, myId } from './schema';
import { getUniverse, freeNumber } from './season';
import { NBA, NCAA, GLEAGUE } from './leagues';
import { MIN_SALARY, addNews, askSalary, econOf, eur, faWaitFactor, payroll } from './market';
import { cupoAllowsIn } from './world';
import { cupoOf, CUPO_RULES } from './names';
import { Rng } from './rng';
import { addValue } from './squadfit';

interface P { id: number; name: string; ovr: number; age: number; pot: number; morale: number; nat: string; pos: string; salary: number; keep: boolean }
interface C { id: number; name: string; comp: number | null; rep: number; budget: number; pay: number; es: boolean; ps: P[] }
const LUXURY = 1.15;

const man = (p: P) => ({ pos1: p.pos, ovr: p.ovr });
export function freeAgencyRound(db: Db, season: number, userClub: number | null, rng: Rng, opt: { max: number; minOvr: number }): string[] {
  const u = getUniverse(db)!;
  const day = u.game_season === season ? u.game_day : 0;
  const wait = faWaitFactor(db, season);
  const out: string[] = [];
  const toP = (r: Record<string, unknown>): P => ({ id: Number(r.id), name: String(r.name), ovr: Number(r.ovr), age: season - Number(r.birth_year), pot: Number(r.potential_est), morale: Number(r.morale), nat: String(r.nationality), pos: String(r.pos1), salary: Number(r.salary ?? 0), keep: Number(r.keep ?? 0) > 0 });
  const free = db.rows<Record<string, unknown>>(
    `SELECT p.id, p.name, p.birth_year, p.potential_est, p.morale, p.nationality, p.pos1, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 AND a.ovr >= ? AND p.id NOT IN (SELECT player_id FROM precontract)`,
    [season, opt.minOvr],
  ).map(toP);
  if (!free.length) return out;
  const clubs = new Map<number, C>();
  for (const c of db.rows<{ id: number; name: string; comp: number | null; rep: number; budget: number; country: string }>(
    'SELECT id, name, competition_id AS comp, reputation AS rep, budget, country FROM club WHERE budget > 0 AND id IS NOT ?', [userClub])) {
    if (c.comp === NCAA || c.comp === GLEAGUE) continue;
    clubs.set(c.id, { id: c.id, name: c.name, comp: c.comp, rep: c.rep, budget: c.budget, pay: payroll(db, c.id), es: c.country === 'ES', ps: [] });
  }
  // No se corta a los cedidos, a los recién drafteados ni a los que acaban de firmar esta temporada.
  for (const r of db.rows<Record<string, unknown>>(
    `SELECT p.id, p.club_id, p.name, p.birth_year, p.potential_est, p.morale, p.nationality, p.pos1, a.ovr, k.salary,
       (p.id = ${myId(db)} OR p.id IN (SELECT player_id FROM loan) OR p.id IN (SELECT player_id FROM draft_pick WHERE season = ? AND pick <= 30)) AS keep
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN contract k ON k.player_id = p.id WHERE p.club_id IS NOT NULL AND p.retired = 0`,
    [season, season],
  )) clubs.get(Number(r.club_id))?.ps.push(toP(r));
  for (const c of clubs.values()) c.ps.sort((a, b) => b.ovr - a.ovr);
  const worth = (p: P) => p.ovr + (p.age <= 23 ? 0.3 * Math.max(0, p.pot - p.ovr) : 0);
  const skip = new Set<number>();
  let signed = 0;
  while (signed < opt.max) {
    const fa = free.filter((p) => !skip.has(p.id)).sort((a, b) => worth(b) - worth(a) || a.id - b.id)[0];
    if (!fa) break;
    skip.add(fa.id);
    const ask = Math.round((askSalary({ ovr: fa.ovr, age: fa.age, potential_est: fa.pot, morale: Math.max(50, fa.morale) }) * wait) / 5_000) * 5_000;
    let best: { c: C; cuts: P[]; offer: number; score: number } | null = null;
    for (const c of clubs.values()) {
      const eighth = c.ps[7]?.ovr ?? 0;
      if (fa.ovr < eighth + 1) continue;
      if (c.ps.filter((p) => p.pos === fa.pos && p.ovr >= fa.ovr).length >= 3) continue;
      if (c.es && cupoAllowsIn(db, c.id, fa.nat)) continue;
      const cap = c.budget * (c.comp === NBA ? LUXURY : 1);
      const cuts: P[] = [];
      let room = cap - c.pay;
      let size = c.ps.length;
      let nac = c.ps.filter((p) => cupoOf(p.nat) === 'NAC').length;
      const bench = c.ps.slice(8).filter((p) => !p.keep && p.ovr < fa.ovr - 1).sort((a, b) => b.salary - a.salary);
      while (cuts.length < 3 && bench.length && (room < ask || size >= 15)) {
        const p = bench.shift()!;
        if (c.es && cupoOf(p.nat) === 'NAC') { if (nac <= CUPO_RULES.minNac) continue; nac--; }
        cuts.push(p); room += p.salary; size--;
      }
      if (size >= 15) continue;
      const offer = Math.min(ask, Math.floor(room / 5_000) * 5_000);
      if (offer < Math.max(MIN_SALARY, ask * 0.6)) continue;
      // Elige por el nivel del club (la NBA, por encima), lo que le pagan y el sitio que tendría.
      const score = c.rep + (c.comp === NBA ? 25 : 0) + 30 * (offer / ask) + Math.min(14, 1.6 * addValue(c.ps.filter((p) => !cuts.includes(p)).map(man), man(fa))) + rng.next() * 6;
      if (!best || score > best.score) best = { c, cuts, offer, score };
    }
    if (!best) continue;
    const { c, cuts, offer } = best;
    for (const p of cuts) {
      db.exec('DELETE FROM contract WHERE player_id = ?', [p.id]);
      db.exec('DELETE FROM lineup WHERE player_id = ?', [p.id]);
      db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [p.id]);
      db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,NULL,0,NULL,NULL,'rescision')", [season, day, p.id, c.id]);
      c.ps.splice(c.ps.indexOf(p), 1);
      c.pay -= p.salary;
      if (p.ovr >= opt.minOvr) free.push(p);
    }
    const until = season + (fa.ovr >= 85 ? rng.int(1, 3) : rng.int(0, 2));
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [c.id]).map((x) => x.number));
    db.exec('UPDATE player SET club_id = ?, number = ?, morale = MAX(morale, 65) WHERE id = ?', [c.id, freeNumber(rng, nums), fa.id]);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [fa.id, c.id, offer, until]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,NULL,?,0,?,?,'libre')", [season, day, fa.id, c.id, offer, until]);
    c.ps.push({ ...fa, salary: offer, keep: true });
    c.ps.sort((a, b) => b.ovr - a.ovr);
    c.pay += offer;
    signed++;
    out.push(`${fa.name} (${fa.ovr}) → ${c.name}`);
    if (fa.ovr >= 86) addNews(db, 'prensa', `✍ ${fa.name} firma con ${c.name}.`, null, fa.id, { type: 'player', id: fa.id });
  }
  return out;
}

/**
 * v0.34: nadie de nivel muy superior se queda años en un equipo pequeño. Si un jugador de un club de la IA es 9 puntos
 * o más mejor que los 8 mejores de su equipo, otro club con sitio en el equipo, sueldo y caja paga su cláusula (o su
 * valor +15 % si no tiene). Había un 88 y un 85 en Primera FEB con sueldos de 400.000 €.
 */
export function poachRound(db: Db, season: number, userClub: number | null, rng: Rng, max: number): string[] {
  const u = getUniverse(db)!;
  const day = u.game_season === season ? u.game_day : 0;
  const out: string[] = [];
  const top = new Map(db.rows<{ c: number; m: number }>(
    `SELECT c, AVG(ovr) AS m FROM (SELECT p.club_id AS c, a.ovr, ROW_NUMBER() OVER (PARTITION BY p.club_id ORDER BY a.ovr DESC) AS rn FROM player p
       JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id IS NOT NULL AND p.retired = 0 AND p.youth = 0) WHERE rn <= 8 GROUP BY c`, [season]).map((r) => [r.c, r.m]));
  const cands = db.rows<{ id: number; name: string; ovr: number; club_id: number; pos1: string; nationality: string; clause: number | null }>(
    `SELECT p.id, p.name, a.ovr, p.club_id, p.pos1, p.nationality, k.clause FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN club c ON c.id = p.club_id JOIN contract k ON k.player_id = p.id
     WHERE p.retired = 0 AND p.id <> ${myId(db)} AND p.club_id IS NOT ? AND c.competition_id NOT IN (${NBA}, ${NCAA}, ${GLEAGUE}) AND a.ovr >= 70 AND p.id NOT IN (SELECT player_id FROM loan) AND p.id NOT IN (SELECT player_id FROM precontract)
       AND NOT EXISTS (SELECT 1 FROM transfer t WHERE t.player_id = p.id AND t.season = ? AND t.kind IN ('traspaso', 'libre', 'cambio')) ORDER BY a.ovr DESC`, [season, userClub ?? -1, season])
    .filter((p) => p.ovr >= (top.get(p.club_id) ?? 99) + 9);
  const clubs = db.rows<{ id: number; name: string; rep: number; budget: number; cash: number; country: string; comp: number | null }>(
    `SELECT id, name, reputation AS rep, budget, cash, country, competition_id AS comp FROM club WHERE budget > 0 AND id IS NOT ? AND (competition_id IS NULL OR competition_id NOT IN (${NCAA}, ${GLEAGUE}))`, [userClub ?? -1]);
  for (const p of cands) {
    if (out.length >= max) break;
    const from = clubs.find((c) => c.id === p.club_id);
    if (!from) continue;
    const e = econOf(db, p.id);
    const fee = p.clause ?? Math.round((e.value * 1.15) / 10_000) * 10_000;
    const ask = Math.max(MIN_SALARY, Math.round(askSalary(e.econ) / 5_000) * 5_000);
    const best = clubs
      .filter((c) => c.id !== from.id && c.rep > from.rep && c.cash >= fee && (top.get(c.id) ?? 0) <= p.ovr - 1 && (top.get(c.id) ?? 0) >= (top.get(from.id) ?? 0) + 4)
      .sort((a, b) => b.rep - a.rep + (rng.next() - 0.5) * 20)
      .find((c) => payroll(db, c.id) + ask <= c.budget * 1.05 && db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n < 15 && !(c.country === 'ES' && cupoAllowsIn(db, c.id, p.nationality)));
    if (!best) continue;
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [best.id]).map((x) => x.number));
    const until = season + rng.int(1, 3);
    db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [fee, from.id]);
    db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [fee, best.id]);
    from.cash += fee;
    best.cash -= fee;
    db.exec('DELETE FROM lineup WHERE player_id = ?', [p.id]);
    db.exec('UPDATE player SET club_id = ?, number = ?, morale = MAX(morale, 70), wants_out = 0, unhappy = 0, listed = 0 WHERE id = ?', [best.id, freeNumber(rng, nums), p.id]);
    db.exec('UPDATE contract SET club_id = ?, salary = MAX(salary, ?), until = ? WHERE player_id = ?', [best.id, ask, until, p.id]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,?,?,'traspaso')", [season, day, p.id, from.id, best.id, fee, ask, until]);
    out.push(`${p.name} (${p.ovr}): ${from.name} → ${best.name}`);
    if (p.ovr >= 74) addNews(db, 'prensa', `${best.name} paga ${eur(fee)} por ${p.name} (${from.name}).`, null, p.id, { type: 'player', id: p.id });
  }
  return out;
}
