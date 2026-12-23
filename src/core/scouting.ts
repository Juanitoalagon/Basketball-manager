/**
 * Informe del rival, quintetos con +/- y planes tácticos guardados (v0.9).
 *
 * Informe: su sistema de ataque y defensa, su ritmo, su jugador más peligroso (más puntos por partido, o más media
 * si aún no han jugado) y cuánto tiran de tres frente a la media de su liga. Consejos del ayudante, cada uno
 * con un botón para aplicarlo a tus tácticas:
 *  - Emparejamiento: tu mejor defensor exterior (0,7·defensa exterior + 0,3·agilidad) o interior
 *    (0,6·defensa interior + 0,4·tapón) sobre su peligro; con 15 o más puntos por partido, negarle el balón,
 *    y con 20 o más, 2 contra 1.
 *  - Prioridad: si tiran de tres 4 puntos más que la liga, salir a tiradores; 4 menos, cerrar la pintura.
 *  - Sistema defensivo: el que mejor suma encaje con tu plantilla y efecto contra su ataque (tabla VS).
 */
import { isOffAuto, DEF_C, DEF_SYS, type DefFocus, type DefSystem, OFF_C, OFF_SYS, type OffSystem, type Pace, SPACINGS, type Spacing, type Tactics, VS, defFitOf, fitBonus, offFitOf } from './engine';
import { POSITIONS, overallAt } from './attributes';
import { type Db, bumpRevision, getSetting, setSetting, transaction } from './schema';
import { getUniverse, loadTeam } from './season';
import { compOfClub, playerLines, tactics } from './queries';
import { archetype } from './archetype';
import type { Attrs, Pos } from './attributes';

export type Advice =
  | { kind: 'matchup'; attacker: number; defender: number; special: 'negar' | 'dos' | null }
  | { kind: 'focus'; focus: DefFocus }
  | { kind: 'system'; system: DefSystem }
  | { kind: 'playfor'; target: number }
  | { kind: 'spacing'; spacing: Spacing }
  | { kind: 'offense'; offense: OffSystem }
  | { kind: 'pace'; pace: Pace };

export function scoutRival(db: Db, gameId: number) {
  const u = getUniverse(db)!;
  const g = db.rows<{ home_id: number; away_id: number; competition_id: number }>('SELECT home_id, away_id, competition_id FROM game WHERE id = ?', [gameId])[0];
  if (!g || !u.user_club_id) return null;
  const me = u.user_club_id;
  const opp = g.home_id === me ? g.away_id : g.home_id;
  const season = u.game_season;
  const oppT = tactics(db, opp);
  const comp = compOfClub(db, opp);
  const theirTeam = loadTeam(db, opp, season, g.competition_id);
  const myTeam = loadTeam(db, me, season, g.competition_id);
  // Su peligro.
  const lines = playerLines(db, season, comp, 'regular', opp);
  const ids = new Set(theirTeam.players.map((p) => p.id));
  const scorers = lines.filter((l) => ids.has(l.id) && l.gp >= 2).sort((a, b) => b.pts / b.gp - a.pts / a.gp);
  const byOvr = [...theirTeam.players].sort((a, b) => ovrOf(db, b.id, season) - ovrOf(db, a.id, season));
  const dangerId = scorers[0]?.id ?? byOvr[0]?.id;
  if (!dangerId) return null;
  const danger = theirTeam.players.find((p) => p.id === dangerId)!;
  const ppg = scorers[0] ? scorers[0].pts / scorers[0].gp : null;
  const name = (id: number) => db.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [id])[0]?.name ?? '';
  // Tiro de tres: su porcentaje de triples sobre el total de tiros frente a la liga.
  const share = (rows: { fga2: number; fga3: number }[]) => {
    const a = rows.reduce((s, r) => s + r.fga2 + r.fga3, 0);
    return a ? rows.reduce((s, r) => s + r.fga3, 0) / a : null;
  };
  const all = playerLines(db, season, comp, 'regular');
  const theirs = share(all.filter((l) => l.club_id === opp));
  const league = share(all);
  // v0.16: y su acierto: si tiran mucho de tres pero lo meten poco, no compensa vaciar la pintura por ellos.
  const pct3 = (rows: { fgm3: number; fga3: number }[]) => { const a = rows.reduce((s, r) => s + r.fga3, 0); return a >= 30 ? rows.reduce((s, r) => s + r.fgm3, 0) / a : null; };
  const theirsPct = pct3(all.filter((l) => l.club_id === opp));
  const leaguePct = pct3(all);
  // Mi mejor defensor para su peligro (entre mis 8 de más media).
  const perimeter = ['PG', 'SG', 'SF'].includes(danger.pos1);
  const mine = [...myTeam.players].sort((a, b) => ovrOf(db, b.id, season) - ovrOf(db, a.id, season)).slice(0, 8);
  const score = (a: Attrs) => (perimeter ? 0.7 * a.perd + 0.3 * a.agi : 0.6 * a.intd + 0.4 * a.blk);
  const stopper = [...mine].sort((a, b) => score(b.attrs) - score(a.attrs))[0];
  const special: 'negar' | 'dos' | null = ppg === null ? null : ppg >= 20 ? 'dos' : ppg >= 15 ? 'negar' : null;
  const advice: { text: string; advice: Advice }[] = [];
  // v0.18: lo que ya tienes puesto (emparejamiento, ayuda o foco defensivo) no se vuelve a sugerir.
  const myD: Partial<NonNullable<Tactics['defense']>> = tactics(db, me).defense ?? {};
  const special0 = ppg === null ? null : ppg >= 20 ? 'dos' : ppg >= 15 ? 'negar' : null;
  const matchDone = !!stopper && myD.matchups?.[danger.id] === stopper.id && (!special0 || (myD.special?.id === danger.id && myD.special?.mode === special0));
  if (stopper && !matchDone) {
    advice.push({
      text: `Pon a ${name(stopper.id)} (${perimeter ? `defensa exterior ${stopper.attrs.perd}` : `defensa interior ${stopper.attrs.intd}`}) encima de ${name(danger.id)}${special === 'dos' ? ' y hazle 2 contra 1' : special === 'negar' ? ' y que le niegue el balón' : ''}.`,
      advice: { kind: 'matchup', attacker: danger.id, defender: stopper.id, special },
    });
  }
  const badShooters = theirsPct !== null && leaguePct !== null && theirsPct < leaguePct - 0.03;
  if (theirs !== null && league !== null && Math.abs(theirs - league) >= 0.04 && !(theirs > league && badShooters) && myD.focus !== (theirs > league ? 'perimetro' : 'pintura')) {
    const focus: DefFocus = theirs > league ? 'perimetro' : 'pintura';
    advice.push({
      text: focus === 'perimetro'
        ? `Tiran mucho de tres (${Math.round(theirs * 100)} % de sus tiros; la liga, ${Math.round(league * 100)} %)${theirsPct !== null ? ` y meten el ${Math.round(theirsPct * 100)} %${leaguePct !== null ? ` (la liga, ${Math.round(leaguePct * 100)} %)` : ''}` : ''}: sal a los tiradores.`
        : `Apenas tiran de tres (${Math.round(theirs * 100)} % de sus tiros; la liga, ${Math.round(league * 100)} %)${theirsPct !== null ? ` y meten el ${Math.round(theirsPct * 100)} %${leaguePct !== null ? ` (la liga, ${Math.round(leaguePct * 100)} %)` : ''}` : ''}: cierra la pintura.`,
      advice: { kind: 'focus', focus },
    });
  }
  // Sistema defensivo contra su ataque.
  const off = (oppT.offense ?? 'equilibrado') as OffSystem;
  const five = mine.slice(0, 5);
  const sysScore = (s: DefSystem) => {
    const vs = VS[off]?.[s];
    const make = vs?.make ? Object.values(vs.make).reduce((a, b) => a + (b ?? 0), 0) / 4 : 0;
    return fitBonus(defFitOf(five, s), DEF_C[s]) - make + (vs?.tov ?? 0) * 0.5;
  };
  const best = (Object.keys(DEF_SYS) as DefSystem[]).sort((a, b) => sysScore(b) - sysScore(a))[0]!;
  const cur = (tactics(db, me).defense?.system ?? 'individual') as DefSystem;
  if (best !== cur && sysScore(best) - sysScore(cur) > 0.01) {
    advice.push({ text: `Contra su ${OFF_SYS[off].label.toLowerCase()}, te conviene defender en ${DEF_SYS[best].label}.`, advice: { kind: 'system', system: best } });
  }
  // v0.13: consejos de ataque.
  const myT = tactics(db, me);
  const theirTop = [...theirTeam.players].sort((a, b) => ovrOf(db, b.id, season) - ovrOf(db, a.id, season)).slice(0, 8);
  // Jugar para: el puesto donde mi mejor jugador natural saca más ventaja a su mejor jugador de ese puesto.
  let edgeBest: { mine: (typeof mine)[number]; theirs: (typeof theirTop)[number]; edge: number; pos: string } | null = null;
  for (const pos of POSITIONS) {
    const m = mine.filter((p) => p.pos1 === pos || p.pos2 === pos).sort((a, b) => overallAt(b.attrs, b, pos) - overallAt(a.attrs, a, pos))[0];
    const t = theirTop.filter((p) => p.pos1 === pos || p.pos2 === pos).sort((a, b) => overallAt(b.attrs, b, pos) - overallAt(a.attrs, a, pos))[0];
    if (!m || !t) continue;
    const inside = pos === 'PF' || pos === 'C';
    const edge = overallAt(m.attrs, m, pos) - overallAt(t.attrs, t, pos) + (inside ? 0.3 * (m.height_cm - t.height_cm) : 0.15 * (m.attrs.spd + m.attrs.agi - t.attrs.spd - t.attrs.agi) / 2);
    if (edge >= 5 && (!edgeBest || edge > edgeBest.edge)) edgeBest = { mine: m, theirs: t, edge, pos };
  }
  if (edgeBest && myT.focus !== edgeBest.mine.id) {
    advice.push({ text: `En ${edgeBest.pos} les sacas ventaja: ${name(edgeBest.mine.id)} contra ${name(edgeBest.theirs.id)}. Que el ataque pase por él.`, advice: { kind: 'playfor', target: edgeBest.mine.id } });
  }
  // Espaciado según mis tiradores y mis interiores.
  const myFive = mine.slice(0, 5);
  const shooters = mine.filter((p) => p.attrs.sht3 >= 68).length;
  const bigShooter = myFive.some((p) => (p.pos1 === 'C' || p.pos1 === 'PF') && p.attrs.sht3 >= 62);
  const myBigs = mine.filter((p) => p.pos1 === 'C' || p.pos1 === 'PF').slice(0, 3);
  const theirBigs = theirTop.filter((p) => p.pos1 === 'C' || p.pos1 === 'PF').slice(0, 3);
  const bigEdge = myBigs.length && theirBigs.length ? avg(myBigs, (p) => p.height_cm + 0.3 * p.attrs.post + 0.2 * p.attrs.oreb) - avg(theirBigs, (p) => p.height_cm + 0.3 * p.attrs.intd + 0.2 * p.attrs.dreb) : 0;
  const insideBigs = myFive.filter((p) => (p.pos1 === 'C' || p.pos1 === 'PF') && p.attrs.sht3 < 62).length;
  const spacing: Spacing = bigEdge >= 6 ? 'grandes' : bigShooter && shooters >= 3 ? 'cinco' : insideBigs === 1 && shooters >= 3 ? 'cuatro' : shooters >= 3 ? 'esquinas' : 'normal';
  // Con «según quién esté en pista» el espaciado ya se adapta solo.
  if (spacing !== 'normal' && (myT.spacing ?? 'auto') !== 'auto' && myT.spacing !== spacing) {
    advice.push({
      text: spacing === 'grandes' ? `Tus interiores son más grandes que los suyos: juega con ${SPACINGS.grandes.label.toLowerCase()}.`
        : spacing === 'cinco' ? `Tienes tiradores y un interior que tira: ${SPACINGS.cinco.label.toLowerCase()} para vaciar la pintura.`
        : spacing === 'cuatro' ? `Tienes ${shooters} tiradores y un pívot de dentro: ${SPACINGS.cuatro.label.toLowerCase()}.`
        : `Tienes ${shooters} buenos tiradores: ponlos en las esquinas para abrir la pista.`,
      advice: { kind: 'spacing', spacing },
    });
  }
  // Sistema de ataque que mejor encaja con mi plantilla contra su defensa.
  const theirDef = (oppT.defense?.system ?? 'individual') as DefSystem;
  const offScore = (o: OffSystem) => fitBonus(offFitOf(myFive, o), OFF_C[o]) + (VS[o]?.[theirDef]?.make ? Object.values(VS[o]![theirDef]!.make!).reduce((a, b) => a + (b ?? 0), 0) / 4 : 0) - (VS[o]?.[theirDef]?.tov ?? 0) * 0.5;
  const bestOff = (Object.keys(OFF_SYS) as OffSystem[]).sort((a, b) => offScore(b) - offScore(a))[0]!;
  const curOff = (myT.offense ?? 'equilibrado') as OffSystem;
  if (!isOffAuto(myT) && bestOff !== curOff && offScore(bestOff) - offScore(curOff) > 0.01) {
    advice.push({ text: `En ataque, tu plantilla encaja mejor con ${OFF_SYS[bestOff].label} contra su ${DEF_SYS[theirDef].label.toLowerCase()}.`, advice: { kind: 'offense', offense: bestOff } });
  }
  // Ritmo: más rápidos y con más banquillo, correr; más lentos, jugar en estático.
  const speed = (ps: typeof mine) => avg(ps, (p) => (p.attrs.spd + p.attrs.sta) / 2);
  const dSpeed = speed(mine) - speed(theirTop);
  const pace: Pace = dSpeed >= 4 ? 'rapido' : dSpeed <= -4 ? 'lento' : 'normal';
  if (pace !== (myT.pace ?? 'normal') && pace !== 'normal') {
    advice.push({ text: pace === 'rapido' ? 'Sois más rápidos y con más fondo: sube el ritmo.' : 'Son más rápidos que vosotros: baja el ritmo y juega en estático.', advice: { kind: 'pace', pace } });
  }
  return {
    opp, oppName: db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [opp])[0]?.name ?? '',
    offense: `${OFF_SYS[off].label} (se adapta a su quinteto)`, defense: DEF_SYS[(oppT.defense?.system ?? 'individual') as DefSystem].label, pace: oppT.pace ?? 'normal',
    danger: { id: danger.id, name: name(danger.id), pos: danger.pos1, ppg, archetype: archetype(danger.attrs, danger.pos1 as Pos, danger.height_cm).label },
    three: theirs, leagueThree: league, threePct: theirsPct, leagueThreePct: leaguePct,
    advice,
  };
}

const avg = <T>(xs: T[], f: (x: T) => number) => (xs.length ? xs.reduce((a, x) => a + f(x), 0) / xs.length : 0);
function ovrOf(db: Db, id: number, season: number): number {
  return db.rows<{ ovr: number }>('SELECT ovr FROM player_attributes WHERE player_id = ? AND season = ?', [id, season])[0]?.ovr ?? 0;
}

function saveTactics(db: Db, clubId: number, t: Tactics) {
  db.exec('INSERT OR REPLACE INTO tactics (club_id, data) VALUES (?,?)', [clubId, JSON.stringify(t)]);
}

/** Aplica un consejo a las tácticas guardadas del club. */
const ADVICE_PATHS: Record<Advice['kind'], string[]> = {
  matchup: ['defense.matchups', 'defense.special'], focus: ['defense.focus'], system: ['defense.system'],
  playfor: ['focus'], spacing: ['spacing'], offense: ['offense'], pace: ['pace'],
};
type OnceEntry = { path: string; old: unknown; now: unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getPath = (t: any, path: string): unknown => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), t);
function adviceOnce(db: Db, clubId: number): OnceEntry[] {
  const v = getSetting(db, `adviceOnce.${clubId}`);
  return v ? (JSON.parse(v) as OnceEntry[]) : [];
}
/** Después de tu partido: deshace lo aplicado desde el informe (si no lo has vuelto a cambiar tú a mano). */
export function revertAdviceOnce(db: Db, clubId: number): void {
  const once = adviceOnce(db, clubId);
  if (!once.length) return;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = tactics(db, clubId) as any;
  const out = { ...t, defense: { ...(t.defense ?? {}) } };
  for (const e of once) {
    if (JSON.stringify(getPath(out, e.path) ?? null) !== JSON.stringify(e.now ?? null)) continue;
    const [a, b] = e.path.split('.') as [string, string | undefined];
    if (b) out[a][b] = e.old ?? null;
    else out[a] = e.old ?? null;
  }
  saveTactics(db, clubId, out as Tactics);
  setSetting(db, `adviceOnce.${clubId}`, '[]');
}

export function applyAdvice(db: Db, clubId: number, a: Advice): Tactics {
  return transaction(db, () => {
    const t = tactics(db, clubId);
    const d = { ...t.defense! };
    if (a.kind === 'matchup') {
      const m = { ...(d.matchups ?? {}) };
      for (const [k, v] of Object.entries(m)) if (v === a.defender) delete m[Number(k)];
      m[a.attacker] = a.defender;
      d.matchups = m;
      d.special = a.special ? { id: a.attacker, mode: a.special } : d.special ?? null;
    } else if (a.kind === 'focus') d.focus = a.focus;
    else if (a.kind === 'system') d.system = a.system;
    const out: Tactics = { ...t, defense: d };
    if (a.kind === 'playfor') out.focus = a.target;
    else if (a.kind === 'spacing') out.spacing = a.spacing;
    else if (a.kind === 'offense') { out.offense = a.offense; out.offAuto = false; }
    else if (a.kind === 'pace') out.pace = a.pace;
    // v0.18.1: lo que aplicas desde el informe del ayudante vale solo para el próximo partido (luego vuelve lo de antes).
    const once = adviceOnce(db, clubId);
    for (const path of ADVICE_PATHS[a.kind]) {
      const prev = once.find((x) => x.path === path);
      const nv = getPath(out, path);
      if (prev) prev.now = nv;
      else once.push({ path, old: getPath(t, path), now: nv });
    }
    setSetting(db, `adviceOnce.${clubId}`, JSON.stringify(once));
    saveTactics(db, clubId, out);
    bumpRevision(db);
    return out;
  });
}

/* ───────────── Quintetos ───────────── */

export function lineupUnits(db: Db, clubId: number, season: number) {
  const all = db.rows<{ sec: number; pf: number; pa: number }>('SELECT sec, pf, pa FROM lineup_unit WHERE season = ? AND club_id = ?', [season, clubId]);
  const S = all.reduce((a, r) => a + r.sec, 0);
  // v0.16: +/- del equipo por cada 40 minutos, para comparar cada quinteto con lo que hace el equipo (si el equipo
  // pierde, todos los quintetos salen en negativo; lo que importa es si uno es mejor o peor que los demás).
  const team40 = S > 0 ? (all.reduce((a, r) => a + r.pf - r.pa, 0) * 2400) / S : 0;
  const rows = db.rows<{ five: string; sec: number; pf: number; pa: number; games: number }>('SELECT five, sec, pf, pa, games FROM lineup_unit WHERE season = ? AND club_id = ? AND sec >= 120 ORDER BY sec DESC LIMIT 60', [season, clubId]);
  const ids = [...new Set(rows.flatMap((r) => r.five.split(',').map(Number)))];
  const names = new Map(ids.length ? db.rows<{ id: number; name: string; pos1: string; club_id: number | null }>(`SELECT id, name, pos1, club_id FROM player WHERE id IN (${ids.join(',')})`).map((p) => [p.id, p]) : []);
  return rows.map((r) => {
    const net40 = ((r.pf - r.pa) * 2400) / r.sec;
    return {
      ...r,
      players: r.five.split(',').map(Number).map((id) => ({ id, name: names.get(id)?.name ?? '?', pos1: names.get(id)?.pos1 ?? '', here: names.get(id)?.club_id === clubId })),
      /** +/- por cada 40 minutos que juegan juntos. */
      net40,
      /** v0.16: frente al equipo (por 40 minutos) y si siguen los cinco en el club. */
      rel40: net40 - team40,
      current: r.five.split(',').every((id) => names.get(Number(id))?.club_id === clubId),
    };
  });
}

/**
 * v0.16: lo que suma cada jugador por los quintetos en que juega: la media (por minutos) del +/- por 40 de esos
 * quintetos menos el del equipo, con más peso cuantos más minutos llevan juntos (minutos / (minutos + 120)). Solo
 * quintetos de 10 minutos o más con los cinco aún en el club. Sirve para que el quinteto titular automático tenga
 * en cuenta los cincos que funcionan.
 */
export function unitBonusOf(db: Db, clubId: number, season: number): Map<number, number> {
  const out = new Map<number, number>();
  const units = lineupUnits(db, clubId, season).filter((u) => u.current && u.sec >= 600);
  const acc = new Map<number, [number, number]>();
  for (const u of units) {
    const sh = u.rel40 * (u.sec / (u.sec + 7200));
    for (const p of u.players) {
      const a = acc.get(p.id) ?? [0, 0];
      a[0] += sh * u.sec;
      a[1] += u.sec;
      acc.set(p.id, a);
    }
  }
  for (const [id, [x, w]] of acc) out.set(id, Math.round((x / w) * 10) / 10);
  return out;
}

/* ───────────── Planes tácticos guardados ───────────── */

export const PRESET_SLOTS = 3;
export function presets(db: Db, clubId: number) {
  return db.rows<{ slot: number; name: string; tactics: string }>('SELECT slot, name, tactics FROM tactic_preset WHERE club_id = ? ORDER BY slot', [clubId]).map((p) => ({ slot: p.slot, name: p.name, tactics: JSON.parse(p.tactics) as Tactics }));
}
/** Guarda las tácticas actuales (sin emparejamientos, que dependen del rival) con un nombre. */
export function savePreset(db: Db, clubId: number, slot: number, name: string, t: Tactics) {
  const clean: Tactics = { ...t, defense: { ...t.defense!, matchups: {}, special: null } };
  transaction(db, () => {
    db.exec('INSERT OR REPLACE INTO tactic_preset (club_id, slot, name, tactics) VALUES (?,?,?,?)', [clubId, Math.max(0, Math.min(PRESET_SLOTS - 1, slot)), name.trim().slice(0, 24) || `Plan ${slot + 1}`, JSON.stringify(clean)]);
    bumpRevision(db);
  });
  return presets(db, clubId);
}
export function deletePreset(db: Db, clubId: number, slot: number) {
  db.exec('DELETE FROM tactic_preset WHERE club_id = ? AND slot = ?', [clubId, slot]);
  return presets(db, clubId);
}
/** Aplica un plan guardado (conserva los emparejamientos y el marcaje especial actuales). */
export function applyPreset(db: Db, clubId: number, slot: number): Tactics | null {
  const p = presets(db, clubId).find((x) => x.slot === slot);
  if (!p) return null;
  const cur = tactics(db, clubId);
  const out: Tactics = { ...cur, ...p.tactics, defense: { ...cur.defense!, ...p.tactics.defense, matchups: cur.defense?.matchups ?? {}, special: cur.defense?.special ?? null } };
  transaction(db, () => {
    saveTactics(db, clubId, out);
    bumpRevision(db);
  });
  return out;
}
