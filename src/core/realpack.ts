/**
 * Plantillas reales (v0.10): crea los jugadores de un club a partir de un paquete de filas
 * [dorsal, nombre, puesto, altura, país, edad, cupo, media]. El paquete incluido es el de la Liga Endesa
 * 2026-27 (src/data/acb2026.ts); también se puede importar uno propio en JSON con el mismo formato.
 *
 * Reales: nombre, dorsal, puesto, altura, país, edad y cupo de licencia.
 * Estimados (marcados en la ficha): media, atributos, potencial, peso, envergadura y mano.
 * La media del paquete se baja 2 puntos para que encaje con la escala del juego (la ACB generada ronda 61).
 */
import { ATTRS, type NewPlayer, type Pos, generatePlayer, makePotential, overall } from './attributes';
import { cupoOf } from './names';
import { Rng } from './rng';
import type { Db } from './schema';
import { insertPlayer, freeNumber } from './season';
import { ACB_ROSTERS, ACB_SOURCE, type RealRow } from '../data/acb2026';

export const REAL_OFFSET = -2;
export type RosterPack = { source: string; date: string; clubs: Record<string, RealRow[]> };
export const BUILTIN_PACK: RosterPack = { source: ACB_SOURCE.name, date: ACB_SOURCE.date, clubs: ACB_ROSTERS };

const ADJ: Record<Pos, Pos[]> = { PG: ['SG'], SG: ['PG', 'SF'], SF: ['SG', 'PF'], PF: ['SF', 'C'], C: ['PF'] };
/** Cupo de licencia ACB → cupo del juego: JFL nacional; EUR, EUR-F, FIBA-E y COT comunitario; EXT extracomunitario. */
export function licenseCupo(lic: string): 'NAC' | 'COM' | 'EXT' {
  const l = lic.toUpperCase();
  return l === 'JFL' || l === 'NAC' ? 'NAC' : l === 'EXT' ? 'EXT' : 'COM';
}
/** País + cupo: si el cupo real no es el que sale del país, se guarda pegado («CD+NAC»). */
export function nationalityWithCupo(country: string, lic: string): string {
  const c = licenseCupo(lic);
  return cupoOf(country) === c ? country : `${country}+${c}`;
}

/** Valida un paquete importado (JSON). Devuelve un mensaje de error o null. */
export function checkPack(p: unknown): string | null {
  const x = p as RosterPack;
  if (!x || typeof x !== 'object' || !x.clubs || typeof x.clubs !== 'object') return 'El fichero no tiene la forma esperada: { "source", "date", "clubs": { "RMA": [[dorsal, nombre, puesto, altura, país, edad, cupo, media], …] } }.';
  for (const [club, rows] of Object.entries(x.clubs)) {
    if (!Array.isArray(rows)) return `El club ${club} no tiene una lista de jugadores.`;
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 8) return `Un jugador de ${club} no tiene los 8 campos.`;
      if (!['PG', 'SG', 'SF', 'PF', 'C'].includes(String(r[2]))) return `Puesto no válido en ${club}: ${r[2]} (usa PG, SG, SF, PF o C).`;
      if (!(Number(r[7]) >= 30 && Number(r[7]) <= 99)) return `Media fuera de rango en ${club}: ${r[1]}.`;
    }
  }
  return null;
}

/** Crea la plantilla real de un club. Devuelve cuántos jugadores ha creado. */
export function insertRealRoster(db: Db, rng: Rng, clubId: number, rows: RealRow[], season: number, used: Set<string>, source: string): number {
  const nums = new Set<number>();
  for (const [num, name, pos, height, country, age, lic, ovr0] of rows) {
    const target = Math.max(35, Math.min(95, ovr0 + REAL_OFFSET));
    const np: NewPlayer = generatePlayer(rng, { pos, quality: target, age, season, nationality: nationalityWithCupo(country, lic), name });
    np.heightCm = height || np.heightCm;
    np.pos2 = rng.chance(0.7) ? rng.pick(ADJ[pos]) : null;
    // Ajuste fino: la media del jugador es exactamente la del paquete.
    for (let it = 0; it < 4; it++) {
      np.ovr = overall(np.attrs, np.pos1, np.heightCm);
      const d = Math.round(target - np.ovr);
      if (!d) break;
      for (const a of ATTRS) if (a.group !== 'men') np.attrs[a.key] = Math.max(1, Math.min(99, np.attrs[a.key] + d));
    }
    np.ovr = overall(np.attrs, np.pos1, np.heightCm);
    Object.assign(np, makePotential(rng, np.ovr, age));
    used.add(name);
    const number = nums.has(num) ? freeNumber(rng, nums) : (nums.add(num), num);
    const pid = insertPlayer(db, np, clubId, number, season);
    db.exec("UPDATE player SET origin = 'real', ext_ids = ?, estimated = ? WHERE id = ?", [
      JSON.stringify({ fuente: source, cupo: lic }),
      JSON.stringify(['media', 'atributos', 'potencial', 'peso', 'envergadura', 'mano']),
      pid,
    ]);
  }
  return rows.length;
}

/** Exporta las plantillas actuales de los clubes españoles en el mismo formato (para editarlas y reimportarlas). */
export function exportPack(db: Db): RosterPack {
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s ?? 2026;
  const clubs: Record<string, RealRow[]> = {};
  for (const c of db.rows<{ id: number; short: string }>("SELECT id, short FROM club WHERE country = 'ES' AND competition_id = 1 ORDER BY id")) {
    clubs[c.short] = db.rows<{ number: number | null; name: string; pos1: Pos; height_cm: number; nationality: string; birth_year: number; ovr: number }>(
      'SELECT p.number, p.name, p.pos1, p.height_cm, p.nationality, p.birth_year, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC',
      [season, c.id],
    ).map((p) => {
      const [country, forced] = p.nationality.split('+');
      const cupo = forced ?? cupoOf(country!);
      return [p.number ?? 0, p.name, p.pos1, p.height_cm, country!, season - p.birth_year, cupo === 'NAC' ? 'JFL' : cupo === 'EXT' ? 'EXT' : 'EUR', p.ovr - REAL_OFFSET];
    });
  }
  return { source: 'Exportado de Basketball Manager', date: new Date().toISOString().slice(0, 10), clubs };
}
void Rng;
