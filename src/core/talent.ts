/**
 * v0.35: relevo de las estrellas. Los jugadores inventados que llegaban cada año a la universidad casi nunca pasaban de 80
 * de potencial, así que cuando se retiraban las figuras de hoy no había quien las sustituyera (en una partida de seis
 * temporadas, los menores de 23 con 80 o más de potencial bajaban de 39 a 8).
 *
 * Cada verano se mira la promoción nueva de 18-19 años y, si le falta talento, algunos de los que acaban de llegar salen
 * mejores: 8 a 11 con 80 o más de potencial, de ellos 2 a 4 con 85 o más y, uno de cada dos años, una estrella mundial (90-95).
 * Cuentan también los de instituto reales que se gradúan. No se toca a nadie que ya estuviera en la partida.
 */
import { ATTR_KEYS, type Attrs, type Pos, overall } from './attributes';
import type { Db } from './schema';
import type { Rng } from './rng';
import { addNews } from './market';
import { refit } from './worldscale';

export function talentClass(db: Db, season: number, rng: Rng): number {
  const rows = db.rows<Record<string, number | string | null>>(
    `SELECT p.id, p.name, p.pos1, p.height_cm, p.potential, c.name AS club, (SELECT COUNT(*) FROM player_attributes b WHERE b.player_id = p.id) AS n, a.*
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id
     WHERE p.retired = 0 AND p.youth = 0 AND ? - p.birth_year <= 19`, [season, season]);
  const has = (k: number) => rows.filter((r) => Number(r.potential) >= k).length;
  const want: number[] = [];
  const top = Math.max(0, (rng.chance(0.5) ? 1 : 0) - has(90));
  const high = Math.max(0, 2 + rng.int(0, 2) - has(85) - top);
  const good = Math.max(0, 8 + rng.int(0, 3) - has(80) - top - high);
  for (let i = 0; i < top; i++) want.push(90 + rng.int(0, 5));
  for (let i = 0; i < high; i++) want.push(85 + rng.int(0, 4));
  for (let i = 0; i < good; i++) want.push(80 + rng.int(0, 4));
  // Solo los recién llegados (una sola temporada en la partida), a poder ser los mejores de su promoción.
  const pool = rows.filter((r) => Number(r.n) === 1 && Number(r.potential) < 80 && r.club).sort((a, b) => Number(b.ovr) - Number(a.ovr)).slice(0, 60);
  let best: { name: string; club: string; pot: number } | null = null;
  let n = 0;
  for (const pot of want) {
    if (!pool.length) break;
    const r = pool.splice(rng.int(0, Math.min(pool.length, 24) - 1), 1)[0]!;
    const h = Number(r.height_cm);
    const target = Math.max(Number(r.ovr), Math.round(59 + (pot - 80) * 0.7 + rng.int(0, 3)));
    const a = refit(Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs, r.pos1 as Pos, h, target, new Set());
    const o = overall(a, r.pos1 as Pos, h);
    db.exec(`UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...ATTR_KEYS.map((k) => a[k]), o, Number(r.player_id), season]);
    // Los ojeadores no aciertan siempre: lo que se ve puede quedarse corto o pasarse un poco.
    db.exec('UPDATE player SET potential = ?, potential_est = ? WHERE id = ?', [pot, Math.max(o, Math.min(99, pot + rng.int(-5, 3))), Number(r.player_id)]);
    if (!best || pot > best.pot) best = { name: String(r.name), club: String(r.club), pot };
    n++;
  }
  if (best && best.pot >= 88) addNews(db, 'prensa', `${best.name} llega a ${best.club} como el mejor de su promoción: los ojeadores hablan de una futura estrella.`, null);
  return n;
}
