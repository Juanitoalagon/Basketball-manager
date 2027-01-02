/**
 * Ingresos por resultados (v0.9): taquilla en cada partido en casa, patrocinio al final de la temporada
 * según cómo haya ido y gastos fijos del club. Todo se mide sobre el presupuesto base del club (B, lo que
 * le da la directiva sin la caja que se haya pasado a salarios), así un club grande ingresa más.
 *
 *   ocupación = 0,5 + 0,2·(reputación − 60)/30 + 0,35·(% victorias − 0,5) + 0,05·(reputación rival − 60)/30   (entre 0,3 y 1)
 *   taquilla  = B · 0,0095 · ocupación / 0,7 · fase   (playoffs ×1,4, cruces europeos ×1,5, Europa ×1,1, Copa ×0,6 a cada uno)
 *   patrocinio = B · (0,06 + 0,10 · % victorias de la temporada)
 *   gastos     = B · 0,26 + cuerpo técnico (B · 0,015 por cada nivel por encima de 3, sumando los tres puestos)
 */
import type { Db } from './schema';
import { pullOf } from './rivalry';
import { cashReason } from './schema';
import { sponsorIncome } from './sponsors';
import { clubMarketing } from './marketing';
import { coachExtraCost } from './coaches';
import { type ArenaInfo, arenaAuto, arenaCost, arenaOf, expandArena, gateAdjust, staffExtraCost, staffOf, upgradeVip, vipCost } from './organization';
import { addNews } from './market';
import { namingIncome } from './investors';

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const STAGE: Record<string, number> = { regular: 1, grupos: 1.1, grupos_el: 0.5, playoffs: 1.4, eliminatoria: 1.5, copa: 0.6 };

export function winPct(db: Db, clubId: number, season: number): number {
  const r = db.rows<{ w: number | null; n: number }>(
    `SELECT SUM(CASE WHEN (home_id = ? AND home_pts > away_pts) OR (away_id = ? AND away_pts > home_pts) THEN 1 ELSE 0 END) AS w, COUNT(*) AS n
     FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?)`,
    [clubId, clubId, season, clubId, clubId],
  )[0]!;
  return r.n ? Number(r.w ?? 0) / r.n : 0.5;
}

interface ClubEcon { id: number; reputation: number; base: number }
function clubEcon(db: Db, id: number): ClubEcon {
  const c = db.rows<{ reputation: number; budget: number; budget_extra: number }>('SELECT reputation, budget, budget_extra FROM club WHERE id = ?', [id])[0];
  return { id, reputation: c?.reputation ?? 60, base: Math.max(0, (c?.budget ?? 0) - (c?.budget_extra ?? 0)) };
}

/** Taquilla de un partido para el club local (en la Copa, sede neutral: se reparte entre los dos). */
export function gateFor(db: Db, season: number, homeId: number, awayId: number, stage: string): { home: number; away: number } {
  // v0.43: el rival, la racha y la rivalidad mueven la demanda de cada partido (rivalry.ts).
  const h = clubEcon(db, homeId);
  const a = clubEcon(db, awayId);
  const one = (c: ClubEcon, opp: ClubEcon) => {
    if (c.base <= 0) return 0;
    // v0.24: la demanda puede pasar de 1 (te quedas sin entradas); el aforo decide cuánta gente entra.
    const base = clamp(0.5 + (0.2 * (c.reputation - 60)) / 30 + 0.35 * (winPct(db, c.id, season) - 0.5) + pullOf(db, season, c.id, opp.id, opp.reputation), 0.3, 1.6);
    // v0.10: pabellón, precio de las entradas y afición.
    const g = gateAdjust(arenaOf(db, c.id), base);
    return Math.round((c.base * 0.0095 * g.fill * g.mult) / 0.7 * (STAGE[stage] ?? 1) / 1000) * 1000;
  };
  if (stage === 'copa') return { home: one(h, a), away: one(a, h) };
  return { home: one(h, a), away: 0 };
}

/** Suma la taquilla a la caja y al acumulado de la temporada. */
export function creditGate(db: Db, season: number, homeId: number, awayId: number, stage: string): void {
  const g = gateFor(db, season, homeId, awayId, stage);
  cashReason(db, 'Taquilla');
  if (g.home) db.exec('UPDATE club SET cash = cash + ?, gate = gate + ? WHERE id = ?', [g.home, g.home, homeId]);
  if (g.away) db.exec('UPDATE club SET cash = cash + ?, gate = gate + ? WHERE id = ?', [g.away, g.away, awayId]);
}

/** Patrocinio y gastos fijos de la temporada (se cobran y pagan al cerrarla). */
export function seasonIncome(db: Db, clubId: number, season: number, base: number): { sponsor: number; merch: number; costs: number; winPct: number } {
  const wp = winPct(db, clubId, season);
  if (base <= 0) return { sponsor: 0, merch: 0, costs: 0, winPct: wp };
  // Gastos fijos: un 26 % del presupuesto más el cuerpo técnico (v0.10).
  // v0.17: con acuerdos de patrocinio firmados, cobras lo que dicen (ver sponsors.ts).
  const deals = sponsorIncome(db, clubId, season, base, wp);
  // v0.21: el tirón mediático de los jugadores (camisetas y patrocinio extra, ver marketing.ts).
  const merch = Math.round(clubMarketing(db, clubId, season).total / 1000) * 1000;
  return { sponsor: (deals ?? Math.round((base * (0.06 + 0.1 * wp)) / 1000) * 1000) + merch + namingIncome(db, clubId, season), merch, costs: Math.round((base * 0.26 + staffExtraCost(staffOf(db, clubId), base) + coachExtraCost(db, clubId, base)) / 1000) * 1000, winPct: wp };
}

/**
 * v0.24: cómo va el pabellón: demanda de entradas, gente que entra, taquilla por partido y lo que darían las obras
 * (cuánto más al año y en cuántas temporadas se pagan). Con un rival medio (reputación 60) y la fase regular.
 */
export function arenaOutlook(db: Db, clubId: number, season: number) {
  const c = clubEcon(db, clubId);
  if (c.base <= 0) return null;
  const a = arenaOf(db, clubId);
  const baseFill = clamp(0.5 + (0.2 * (c.reputation - 60)) / 30 + 0.35 * (winPct(db, clubId, season) - 0.5), 0.3, 1.6);
  const per = (x: ArenaInfo) => {
    const g = gateAdjust(x, baseFill);
    return { gate: Math.round((c.base * 0.0095 * g.fill * g.mult) / 0.7 / 1000) * 1000, fill: g.fill, demand: g.demand, ticket: g.ticket };
  };
  const now = per(a);
  const homeGames = Math.max(15, Number(db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND home_id = ? AND stage IN ('regular', 'grupos', 'playoffs')", [season, clubId])[0]?.n ?? 17));
  const expand = a.arena < 5 ? (() => {
    const gain = (per({ ...a, arena: a.arena + 1 }).gate - now.gate) * homeGames;
    const cost = arenaCost(a.arena, c.base);
    return { cost, gain, payback: gain > 0 ? cost / gain : null };
  })() : null;
  const vip = a.vip < 3 ? (() => {
    const gain = (per({ ...a, vip: a.vip + 1 }).gate - now.gate) * homeGames;
    const cost = vipCost(a.vip, c.base);
    return { cost, gain, payback: gain > 0 ? cost / gain : null };
  })() : null;
  return { ...now, capacity: 0.6 + 0.15 * a.arena, homeGames, perSeason: now.gate * homeGames, expand, vip };
}

/**
 * v0.24: obras automáticas al acabar la temporada (clubes de la IA y el tuyo si el club gestiona el pabellón): se
 * amplía si se pagaría en 6 temporadas o menos y hay en caja 1,5 veces lo que cuesta; si no, palcos en 5 temporadas.
 */
export function autoArenas(db: Db, season: number, userClub: number | null): string[] {
  const out: string[] = [];
  for (const { id } of db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id IN (1, 2)')) {
    const o = arenaOutlook(db, id, season);
    if (!o) continue;
    if (id === userClub && !arenaAuto(db)) {
      // v0.27: sin gestión automática, el club te avisa si una obra se pagaría sola en 8 temporadas o menos.
      const best = [o.expand && { what: 'ampliar el pabellón', ...o.expand }, o.vip && { what: 'mejorar palcos y servicios', ...o.vip }]
        .filter((x): x is NonNullable<typeof x> & { what: string } => !!x && x.payback !== null && x.payback <= 8)
        .sort((a, b) => (a.payback ?? 99) - (b.payback ?? 99))[0];
      if (best) {
        const msg = `El director general propone ${best.what}: cuesta ${(best.cost / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€ y dejaría unos ${Math.round(best.gain / 1000)} mil € más por temporada (se paga en ${Math.round(best.payback ?? 0)} temporadas). Está en Club › Finanzas › Obras.`;
        addNews(db, 'finanzas', msg, id, null, { type: 'club' });
        out.push(msg);
      }
      continue;
    }
    const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [id])[0]!.cash;
    const pick = o.expand && o.expand.payback !== null && o.expand.payback <= 6 && cash >= o.expand.cost * 1.5 ? 'expand'
      : o.vip && o.vip.payback !== null && o.vip.payback <= 5 && cash >= o.vip.cost * 1.5 ? 'vip' : null;
    if (!pick) continue;
    const r = pick === 'expand' ? expandArena(db, id) : upgradeVip(db, id);
    if (r.ok && id === userClub) {
      const msg = `El club hace obras en el pabellón: ${r.message} (gestión automática; puedes apagarla en Club › Organización).`;
      addNews(db, 'finanzas', msg, id, null, { type: 'club' });
      out.push(msg);
    }
  }
  return out;
}
