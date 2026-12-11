/**
 * Personalidad de los jugadores (v0.20). Rasgos simulados por el juego (no proceden de ninguna fuente real, tampoco en
 * los jugadores reales), que se descubren poco a poco:
 *  - lider: +3 de química si está entre los 8 de más media (máximo +6 por club); su moral cae algo menos.
 *  - profesional: mejora un 15 % más al año; la moral le cae un 40 % menos.
 *  - poco trabajador (vago): mejora un 15 % menos.
 *  - conflictivo: −4 de química si está entre los 8 de más media; cuando está descontento la moral le cae un 50 % más.
 *  - ambicioso: las derrotas le bajan más la moral (×1,5) y las victorias le suben más.
 *  - leal: al renovar pide un 12 % menos.
 *  - mercenario: pide un 12 % más (al fichar y al renovar).
 *  - frío en los finales (frio): +3 % de acierto en los 2 últimos minutos con el partido a 5 o menos.
 *  - se encoge en los finales (nervioso): −3 % en esos mismos momentos.
 * Cada jugador tiene de 0 a 2 rasgos (sale de su id, siempre el mismo). Se descubren: uno al ojearlo; en tu club, un 5 %
 * por partido jugado por cada rasgo que falte, y todos tras una temporada entera contigo.
 */
import { type Db } from './schema';
import { mixSeed, Rng } from './rng';

export type Trait = 'lider' | 'profesional' | 'vago' | 'conflictivo' | 'ambicioso' | 'leal' | 'mercenario' | 'frio' | 'nervioso';
export const TRAIT_INFO: Record<Trait, { label: string; good: boolean; text: string }> = {
  lider: { label: 'Líder', good: true, text: 'Mejora la química del vestuario.' },
  profesional: { label: 'Profesional', good: true, text: 'Mejora más cada temporada y lleva mejor los malos momentos.' },
  vago: { label: 'Poco trabajador', good: false, text: 'Mejora menos de lo que podría.' },
  conflictivo: { label: 'Conflictivo', good: false, text: 'Resta química y se enfada más cuando no está contento.' },
  ambicioso: { label: 'Ambicioso', good: true, text: 'Le afectan más las victorias y las derrotas.' },
  leal: { label: 'Leal', good: true, text: 'Pide menos para renovar.' },
  mercenario: { label: 'Mercenario', good: false, text: 'Pide más dinero para firmar y renovar.' },
  frio: { label: 'Frío en los finales', good: true, text: 'Acierta más en los finales apretados.' },
  nervioso: { label: 'Se encoge en los finales', good: false, text: 'Acierta menos en los finales apretados.' },
};
const ALL: Trait[] = ['lider', 'profesional', 'vago', 'conflictivo', 'ambicioso', 'leal', 'mercenario', 'frio', 'nervioso'];
const PROB: Record<Trait, number> = { lider: 0.08, profesional: 0.12, vago: 0.08, conflictivo: 0.06, ambicioso: 0.1, leal: 0.08, mercenario: 0.08, frio: 0.07, nervioso: 0.07 };
const CLASH: [Trait, Trait][] = [['profesional', 'vago'], ['leal', 'mercenario'], ['frio', 'nervioso'], ['lider', 'conflictivo']];

export function traitsFor(id: number): Trait[] {
  const rng = new Rng(mixSeed(id, 4242));
  const out: Trait[] = [];
  for (const t of rng.shuffle([...ALL])) {
    if (out.length >= 2) break;
    if (CLASH.some(([a, b]) => (a === t && out.includes(b)) || (b === t && out.includes(a)))) continue;
    if (rng.chance(PROB[t])) out.push(t);
  }
  return out;
}
export function parseTraits(s: string | null | undefined): Trait[] {
  if (!s) return [];
  try {
    return (JSON.parse(s) as Trait[]).filter((t) => t in TRAIT_INFO);
  } catch {
    return [];
  }
}
export const hasTrait = (s: string | null | undefined, t: Trait) => parseTraits(s).includes(t);

/** Da rasgos a los que aún no tienen (partidas antiguas, jugadores nuevos). */
export function assignTraits(db: Db): void {
  const rows = db.rows<{ id: number }>('SELECT id FROM player WHERE traits IS NULL');
  if (!rows.length) return;
  const st = db.prepare('UPDATE player SET traits = ? WHERE id = ?');
  try {
    for (const r of rows) st.run([JSON.stringify(traitsFor(r.id)), r.id]);
  } finally {
    st.finalize();
  }
}

/** Multiplicador de la mejora anual. */
export const workEthic = (s: string | null | undefined) => (hasTrait(s, 'profesional') ? 1.15 : hasTrait(s, 'vago') ? 0.85 : 1);
/** Multiplicador del sueldo pedido. */
export const traitSalaryF = (s: string | null | undefined, renewal: boolean) => (hasTrait(s, 'mercenario') ? 1.12 : 1) * (renewal && hasTrait(s, 'leal') ? 0.88 : 1);
/** +1 frío, −1 se encoge, 0 normal. */
export const clutchOf = (s: string | null | undefined) => (hasTrait(s, 'frio') ? 1 : hasTrait(s, 'nervioso') ? -1 : 0);
/** Cambio de química por los rasgos de los 8 de más media. */
export function chemistryTraits(list: (string | null)[]): number {
  const lid = list.filter((s) => hasTrait(s, 'lider')).length;
  const con = list.filter((s) => hasTrait(s, 'conflictivo')).length;
  return Math.min(6, 3 * lid) - 4 * con;
}
/** Ajuste de un cambio de moral según el carácter. */
export function moraleDelta(s: string | null | undefined, delta: number, result: number): number {
  let d = delta;
  if (hasTrait(s, 'ambicioso')) d += result * 0.5;
  if (d < 0) {
    if (hasTrait(s, 'profesional')) d *= 0.6;
    else if (hasTrait(s, 'lider')) d *= 0.8;
    if (hasTrait(s, 'conflictivo')) d *= 1.5;
  }
  return d;
}

/** Rasgos que ve el usuario (los ya descubiertos) y cuántos faltan. */
export function knownTraits(s: string | null | undefined, known: number) {
  const all = parseTraits(s);
  const k = Math.min(all.length, known);
  // No se dice cuántos faltan (eso ya sería información): solo si ya se le conoce del todo (una temporada contigo).
  return { known: all.slice(0, k).map((t) => ({ key: t, ...TRAIT_INFO[t] })), full: known >= 9 };
}
/** Tras cada partido del usuario: un 5 % por rasgo que falte de descubrir de cada jugador que ha jugado. */
export function revealAfterGame(db: Db, clubId: number, playerIds: number[], seed: number): void {
  if (!playerIds.length) return;
  const rows = db.rows<{ id: number; traits: string | null; traits_known: number }>(`SELECT id, traits, traits_known FROM player WHERE club_id = ? AND id IN (${playerIds.join(',')})`, [clubId]);
  const rng = new Rng(seed);
  for (const r of rows) {
    const n = parseTraits(r.traits).length;
    if (r.traits_known < n && rng.chance(0.05 * (n - r.traits_known))) db.exec('UPDATE player SET traits_known = traits_known + 1 WHERE id = ?', [r.id]);
  }
}
/** Al empezar temporada: los que pasaron la temporada entera en tu club, todo a la vista. */
export function revealSeason(db: Db, clubId: number, oldSeason: number): void {
  db.exec(
    `UPDATE player SET traits_known = 9 WHERE club_id = ? AND id IN (SELECT player_id FROM player_season_stats WHERE season = ? AND club_id = ? AND gp >= 20)`,
    [clubId, oldSeason, clubId],
  );
}
export function revealOne(db: Db, playerId: number): void {
  db.exec('UPDATE player SET traits_known = MAX(traits_known, 1) WHERE id = ?', [playerId]);
}
