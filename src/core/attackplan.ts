/**
 * v0.38: el plan de ataque del segundo entrenador. Antes daba consejos sueltos (atacar a uno, jugar para otro, tirar más de tres…) que se
 * podían contradecir. Ahora sale UN plan con sus piezas encajadas: por dónde se ataca, con quién y contra quién.
 *  - Por dónde: hacia dentro o abriéndose, según dónde defienden peor (attributes y, si se sabe, lo que les han metido esta temporada)
 *    y para qué sirven los tuyos.
 *  - Con quién: el que está mejor hoy o tiene ventaja con su par; si hay dos, juego de dos entre ellos.
 *  - Contra quién: el que peor defiende el bloqueo o el que está cargado de faltas, si no choca con lo anterior.
 * Con el partido en marcha se mantiene el plan: solo propone cambiarlo si otro gana con claridad o el de ahora no está funcionando.
 * Lo usan el directo, la previa y, con menos acierto, los entrenadores rivales. Ver FORMULAS.md, «El plan de ataque».
 */
import { type AttackPlan, type Level, type Spacing, type Tactics, FOCUS_IN } from './engine';
import { APPROACH_DEF, APPROACH_OWN, approachOf, defShape } from './counters';
import { type CoachMan, atkShape } from './gameplan';
import { actionFit } from './actions';

export interface AtkSet { attack: AttackPlan; focus: number | null; focus2: number | null; spacing: Spacing; shot: Tactics['shot'] }
export type Way = 'dentro' | 'abiertos' | null;
export interface AtkIdea {
  set: AtkSet; way: Way; who: number[]; prey: number | null;
  /** Puntos por 100 ataques que se esperan frente a no tocar nada. */
  gain: number;
  /** De qué sale: por dónde, con quién y contra quién (puntos de cada parte) y los datos para explicarlo. */
  parts: { way: number; who: number; prey: number };
  def: { out: number; in: number }; shooters: number;
}
export interface AtkFoe { fouls?: number; energy?: number; /** Jugadas en que le habéis atacado y puntos que sacasteis. */ n?: number; pts?: number }
/** Lo que se sabe de cada uno durante el partido. */
export interface AtkSeen { pts: number; uses: number; sec: number }
export interface AtkInput {
  mine: CoachMan[]; theirs: CoachMan[];
  seen?: Map<number, AtkSeen>; foes?: Map<number, AtkFoe>;
  /** Los que están en pista ahora (solo se propone a ellos). */ court?: Set<number>; oppCourt?: Set<number>;
  /** Lo que les meten esta temporada frente a la liga: + si les hacen más daño desde fuera que desde dentro (puntos por tiro). */ allowed?: number;
  /** Lo que os entra hoy: puntos por triple menos puntos por tiro de dos, con lo que pesa la muestra (0 = lo normal). */ today?: number;
  /** Rato que lleva puesto el plan de ahora y cómo va: jugadas y puntos. */ now?: { set: AtkSet; n: number; pts: number; avg: number } | null;
  period?: number;
}
const NORMAL: Tactics['shot'] = { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' };
export const FREE: AtkSet = { attack: 'auto', focus: null, focus2: null, spacing: 'auto', shot: NORMAL };
const big = (x: CoachMan) => x.p.pos1 === 'PF' || x.p.pos1 === 'C';
const wavg = (xs: CoachMan[], f: (x: CoachMan) => number) => { let a = 0, b = 0; for (const x of xs) { a += x.m * f(x); b += x.m; } return b ? a / b : 0; };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const fits = new WeakMap<object, ReturnType<typeof actionFit>>();
const fitOf = (x: CoachMan) => { let v = fits.get(x.p); if (!v) fits.set(x.p, (v = actionFit(x.p.attrs, x.p.height_cm))); return v; };
/** De logit a puntos por 100 ataques: medido con partidos (en papel serían el doble: el rival se ajusta, hay contraataques y quien va por delante baja). */
const PTS = 13;

/** Cómo está hoy: puntos por jugada frente a lo normal, con prudencia si ha tirado poco (0,1 ≈ un par de canastas de más). */
export const heatOf = (s: AtkSeen | undefined): number => (!s || s.uses < 3 ? 0 : clamp((s.pts / s.uses - 1.05) * (s.uses / (s.uses + 7)), -0.4, 0.55));

const approach = (set: AtkSet, one?: CoachMan) => approachOf({ focus: set.focus === FOCUS_IN ? 'in' : one && !set.focus2 ? (big(one) && one.r.three < 62 ? 'big' : 'small') : null, shot: set.shot, spacing: set.spacing, offense: null });
/** Los cinco que más van a jugar (o los que están en pista) de un equipo. */
const five = (xs: CoachMan[], on?: Set<number>) => { const c = on ? xs.filter((x) => on.has(x.p.id)) : []; return c.length === 5 ? c : [...xs].sort((a, b) => b.m - a.m).slice(0, 5); };
/** Forma de la defensa contando a los que rotan. */
export function defLean(theirs: CoachMan[], on?: Set<number>): number {
  const top = [...theirs].sort((a, b) => b.m - a.m);
  const bench = top.slice(3, 8);
  return on ? 0.7 * defShape(five(theirs, on)) + 0.3 * (bench.length === 5 ? defShape(bench) : 0) : bench.length === 5 ? 0.62 * defShape(top.slice(0, 5)) + 0.38 * defShape(bench) : defShape(top.slice(0, 5));
}
export function attackIdeas(x: AtkInput): AtkIdea[] {
  const { mine, theirs } = x;
  if (mine.length < 5 || theirs.length < 5) return [];
  const pool = x.court ? mine.filter((m) => x.court!.has(m.p.id)) : [...mine].sort((a, b) => b.m - a.m).slice(0, 7);
  const foes = x.oppCourt ? theirs.filter((m) => x.oppCourt!.has(m.p.id)) : [...theirs].sort((a, b) => b.m - a.m).slice(0, 7);
  if (pool.length < 5 || foes.length < 5) return [];
  const lean = clamp(defLean(theirs, x.oppCourt) - 6 * (x.allowed ?? 0) - 3 * (x.today ?? 0), -2.6, 2.6);
  const own = atkShape(mine).out;
  const wayPts = (a: number) => PTS * a * (APPROACH_DEF * lean - APPROACH_OWN * own);
  const shooters = five(mine, x.court).filter((m) => m.r.three >= 62).length;
  const bigThree = five(mine, x.court).some((m) => big(m) && m.r.three >= 55);
  const heat = (m: CoachMan) => heatOf(x.seen?.get(m.p.id));
  const perD = wavg(theirs, (m) => m.r.perD);
  const def = { out: Math.round(perD), in: Math.round(0.6 * Math.max(...five(theirs, x.oppCourt).map((m) => m.r.rimProt)) + 0.4 * wavg(theirs, (m) => m.r.intD)) };
  const level = wavg(pool, (m) => Math.max(m.r.three, m.r.rim, m.r.post));
  /** Lo bien que lo hace cada uno para lo que son sus compañeros, y lo que lleva hoy. */
  const quality = (m: CoachMan) => 0.025 * clamp(0.5 * (Math.max(m.r.three, m.r.rim, m.r.post) - level) + 0.25 * (m.r.usage - 60), -10, 14) + 7 * heat(m);

  // Con quién.
  type Who = { ids: number[]; pts: number; kind: 'uno' | 'dos'; inside: boolean };
  const whos: Who[] = [];
  for (const m of pool) if (heat(m) > 0.04 || (!x.seen && quality(m) > 0.22)) whos.push({ ids: [m.p.id], pts: quality(m) - 0.15, kind: 'uno', inside: big(m) && m.r.three < 62 });
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = pool[i]!, b = pool[j]!;
    const [h, s] = fitOf(a).pnr >= fitOf(b).pnr ? [a, b] : [b, a];
    const fit = clamp((fitOf(h).pnr + Math.max(fitOf(s).continuacion, fitOf(s).pop) - 138) / 20, -0.6, 1.2);
    if (fit < 0) continue;
    // En directo solo se propone si los dos lo están haciendo bien; antes del partido, si se entienden de verdad.
    if (x.seen ? heat(a) < 0.03 || heat(b) < 0.03 : fit < 0.45) continue;
    const roller = big(s) && s.r.three < 58;
    whos.push({ ids: [h.p.id, s.p.id], pts: 0.9 * fit + 0.62 * (quality(a) + quality(b)) - 0.35, kind: 'dos', inside: roller });
  }
  // Contra quién: el que peor defiende el bloqueo para lo que son los suyos, el cargado de faltas o el fundido.
  const preys: { id: number; pts: number }[] = foes.map((m) => {
    const gap = perD - m.r.perD - (big(m) ? 7 : 0); // un interior siempre defiende peor fuera: solo cuenta lo que pasa de lo normal
    const f = x.foes?.get(m.p.id);
    const foul = f && ((f.fouls ?? 0) >= 4 || ((f.fouls ?? 0) >= 3 && (x.period ?? 4) <= 2)) ? 0.8 + 0.2 * ((f.fouls ?? 3) - 3) : 0;
    const tired = f && (f.energy ?? 1) < 0.5 ? 0.6 : 0;
    // Lo que ya le estáis sacando cuando le atacáis.
    const hurt = f?.n && f.n >= 4 ? clamp(3.2 * ((f.pts ?? 0) / f.n - 1.05) * (f.n / (f.n + 8)), -1, 1.2) : 0;
    return { id: m.p.id, pts: 0.055 * gap - 0.25 + foul + tired + hurt };
  }).filter((p) => p.pts > 0.15).sort((a, b) => b.pts - a.pts).slice(0, 2);

  // Por dónde.
  const mas = (o: Partial<Tactics['shot']>): Tactics['shot'] => ({ ...NORMAL, ...o });
  const bestBig = [...pool].filter((m) => big(m)).sort((a, b) => Math.max(b.r.post, b.r.rim) + 20 * heat(b) - Math.max(a.r.post, a.r.rim) - 20 * heat(a))[0];
  const ways: { way: Way; spacing: Spacing; shot: Tactics['shot']; focus: number | null }[] = [
    { way: null, spacing: 'auto', shot: NORMAL, focus: null },
    ...(shooters >= 3 ? [{ way: 'abiertos' as const, spacing: (bigThree ? 'cinco' : 'esquinas') as Spacing, shot: mas({ three: 'mas' }), focus: null }] : []),
    ...(bestBig ? [{ way: 'dentro' as const, spacing: (shooters >= 3 ? 'cuatro' : 'grandes') as Spacing, shot: mas({ paint: 'mas' }), focus: FOCUS_IN }] : []),
  ];
  const out: AtkIdea[] = [];
  for (const w of ways) for (const who of [null, ...whos]) for (const prey of [null, ...preys]) {
    if (!w.way && !who && !prey) continue;
    // Piezas que chocan: abrirse para un interior que no tira; ir dentro con un exterior solo.
    if (who && w.way === 'abiertos' && who.inside && who.kind === 'uno') continue;
    if (who && w.way === 'dentro' && !who.inside) continue;
    const spacing: Spacing = who?.kind === 'dos' && w.way !== 'dentro' ? 'dos' : w.spacing;
    const set: AtkSet = { attack: prey?.id ?? 'auto', focus: who ? who.ids[0]! : w.focus, focus2: who?.ids[1] ?? null, spacing, shot: w.shot };
    const one = who?.kind === 'uno' ? pool.find((m) => m.p.id === who.ids[0]) : undefined;
    const pw = wayPts(approach(set, one)) - (w.way ? 0.25 : 0);
    // El marcado ya está en la jugada si defiende a uno de los elegidos: a la vez suma algo menos.
    const pp = prey ? prey.pts * (who?.kind === 'dos' ? 0.6 : 1) : 0;
    out.push({ set, way: w.way, who: who?.ids ?? [], prey: prey?.id ?? null, gain: pw + (who?.pts ?? 0) + pp, parts: { way: pw, who: who?.pts ?? 0, prey: pp }, def, shooters });
  }
  return out.sort((a, b) => b.gain - a.gain);
}
/** Lo que vale un plan cualquiera (también el que has montado tú), con las mismas cuentas. */
export function valueOfSet(x: AtkInput, set: AtkSet): number {
  const { mine, theirs } = x;
  if (mine.length < 5 || theirs.length < 5) return 0;
  const hit = attackIdeas(x).find((i) => sameSet(i.set, set));
  if (hit) return hit.gain;
  const lean = clamp(defLean(theirs, x.oppCourt) - 6 * (x.allowed ?? 0) - 3 * (x.today ?? 0), -2.6, 2.6);
  const one = set.focus && set.focus > 0 ? mine.find((m) => m.p.id === set.focus) : undefined;
  const h = one ? 7 * heatOf(x.seen?.get(one.p.id)) * 0.6 : 0;
  return PTS * approach(set, one) * (APPROACH_DEF * lean - APPROACH_OWN * atkShape(mine).out) + (one ? h - 0.15 : 0);
}
/** El mejor plan (null = no tocar nada). */
export function bestAttack(x: AtkInput, min = 0.7): AtkIdea | null {
  const best = attackIdeas(x)[0];
  return best && best.gain >= min ? best : null;
}
const eqShot = (a: Tactics['shot'], b: Tactics['shot']) => (['rim', 'paint', 'mid', 'three'] as const).every((k) => (a[k] ?? 'normal') === (b[k] ?? 'normal'));
export const sameSet = (a: AtkSet, b: AtkSet) => (a.attack === b.attack || (a.attack === 'libre' && b.attack === 'auto')) && a.focus === b.focus && (a.focus2 ?? null) === (b.focus2 ?? null) && a.spacing === b.spacing && eqShot(a.shot, b.shot);
export const setOf = (t: Tactics): AtkSet => ({ attack: t.attack ?? 'auto', focus: t.focus ?? null, focus2: t.focus2 ?? null, spacing: t.spacing ?? 'auto', shot: { ...NORMAL, ...t.shot } });
export type { Level };

const join = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
/** Un plan en palabras: qué se hace. Vale también para el que has montado a mano (null = nada especial). */
export function setTitle(set: AtkSet, name: (id: number) => string, one?: { inside?: boolean }): string | null {
  const a = approachOf({ focus: set.focus === FOCUS_IN ? 'in' : set.focus === -1 ? 'out' : one?.inside ? 'big' : null, shot: set.shot, spacing: set.spacing, offense: null });
  const way = a >= 0.4 ? 'ir hacia dentro' : a <= -0.4 ? 'abrirse y tirar' : '';
  const who = set.focus && set.focus > 0 ? (set.focus2 ? `juego de dos entre ${name(set.focus)} y ${name(set.focus2)}` : `jugar para ${name(set.focus)}`) : set.focus === FOCUS_IN && !way ? 'jugar para los interiores' : set.focus === -1 && !way ? 'jugar para los exteriores' : '';
  const prey = typeof set.attack === 'number' ? `a por ${name(set.attack)}` : '';
  const t = join([way, who, prey].filter(Boolean));
  return t ? t[0]!.toUpperCase() + t.slice(1) : null;
}
/** Por qué ese plan: una frase por pieza, con los datos de los que sale. */
export function ideaWhy(i: AtkIdea, x: AtkInput, name: (id: number) => string, allowed?: { three: number; rank: number; n: number } | null): string[] {
  const out: string[] = [];
  const pc = (v: number) => `${(100 * v).toFixed(0)} %`;
  // La ventaja puede venir de cómo defienden ellos o de para qué valéis vosotros: se dice la que es de verdad.
  const gap = i.def.in - i.def.out - 11, own = i.way ? atkShape(x.mine).out : 0; // un equipo normal protege el aro unos 11 puntos mejor
  const seen = allowed && allowed.rank > 0.67 * allowed.n ? `Esta temporada les meten un ${pc(allowed.three)} de tres (${allowed.rank}.º de ${allowed.n}). ` : '';
  if (i.way === 'abiertos') out.push(`${gap >= 3 ? `Protegen mucho mejor el aro (${i.def.in}) que la línea de tres (${i.def.out}). ` : seen ? '' : (x.today ?? 0) > 0.04 ? 'Hoy os entra mejor de tres que cerca del aro. ' : own > 0 ? 'Vosotros acabáis mejor desde fuera que dentro. ' : 'Con estos cinco, su punto flojo está fuera. '}${seen}${i.set.spacing === 'cinco' ? 'Sacad a su pívot del aro' : i.set.spacing === 'dos' ? 'Los otros tres, abiertos' : 'Dos tiradores en las esquinas'}: tenéis ${i.shooters} que tiran.`);
  if (i.way === 'dentro') out.push(gap <= -3 ? `Para lo bien que defienden fuera (${i.def.out}), protegen poco el aro: ${i.def.in}, y lo normal sería ${Math.min(95, i.def.out + 11)}. Balones cerca del aro.` : `${(x.today ?? 0) < -0.04 ? 'Hoy os entra mejor cerca del aro que de tres' : (x.allowed ?? 0) < -0.02 ? 'Esta temporada les hacen más daño dentro que fuera' : own < 0 ? 'Vosotros acabáis mejor cerca del aro que desde fuera' : 'Con estos cinco, su punto flojo está dentro'}. Balones cerca del aro.`);
  const line = (id: number) => { const s = x.seen?.get(id); return s && s.uses >= 3 ? `${name(id)} lleva ${s.pts} puntos en ${Math.round(s.uses)} jugadas` : null; };
  if (i.who.length === 2) { const ls = i.who.map(line).filter(Boolean) as string[]; out.push(ls.length === 2 ? `${ls.join(' y ')}: que el bloqueo directo sea entre los dos, así no hay que elegir.` : `${name(i.who[0]!)} con el balón y ${name(i.who[1]!)} bloqueando: se entienden muy bien.`); }
  else if (i.who.length === 1) out.push(line(i.who[0]!) ? `${line(i.who[0]!)}: que pase más por él.` : `${name(i.who[0]!)} es quien mejor acaba las jugadas de los tuyos.`);
  if (i.prey) {
    const m = x.theirs.find((t) => t.p.id === i.prey), f = x.foes?.get(i.prey);
    const rest = x.theirs.filter((t) => t.p.id !== i.prey);
    const avg = rest.reduce((a, t) => a + t.m * t.r.perD, 0) / Math.max(0.01, rest.reduce((a, t) => a + t.m, 0));
    out.push(f?.n && f.n >= 4 && (f.pts ?? 0) / f.n >= 1.2 ? `Cada vez que atacáis a ${name(i.prey)} sacáis ${((f.pts ?? 0) / f.n).toFixed(1).replace('.', ',')} puntos (${f.n} jugadas).` : (f?.fouls ?? 0) >= 3 ? `${name(i.prey)} tiene ${f!.fouls} faltas: o se sienta o defiende con cuidado.` : f && (f.energy ?? 1) < 0.5 ? `${name(i.prey)} está fundido (${Math.round(100 * (f.energy ?? 1))} %).` : m ? `${name(i.prey)} es el que peor defiende el bloqueo: ${Math.round(m.r.perD)}, y sus compañeros ${Math.round(avg)}.` : '');
  }
  return out.filter(Boolean);
}
/**
 * Qué dice el segundo ahora mismo: seguir o cambiar. Para no marear, un plan se respeta al menos 12 ataques (salvo que falte uno de
 * los suyos en pista o el buscado se haya sentado) y solo se cambia si el otro gana con claridad o el de ahora no da.
 */
export type Verdict = { kind: 'cambiar' | 'seguir' | 'nada'; idea: AtkIdea | null; why: 'mejor' | 'falla' | 'falta' | null };
export function attackVerdict(x: AtkInput): Verdict {
  let best = bestAttack(x);
  const now = x.now;
  if (!now || sameSet(now.set, FREE)) return best ? { kind: 'cambiar', idea: best, why: 'mejor' } : { kind: 'nada', idea: null, why: null };
  const need = [now.set.focus, now.set.focus2].filter((v): v is number => !!v && v > 0);
  const missing = x.court ? need.some((id) => !x.court!.has(id)) : false;
  const gone = x.oppCourt && typeof now.set.attack === 'number' ? !x.oppCourt.has(now.set.attack) : false;
  const ppp = now.n ? now.pts / now.n : 0;
  const bad = now.n >= 12 && ppp <= now.avg - 0.18;
  const cur = valueOfSet(x, now.set) - (bad ? 6 * (now.avg - ppp) : 0);
  // Si en el papel sigue siendo el mejor pero en la pista no sale, se mira el siguiente.
  if (bad && best && sameSet(best.set, now.set)) { const next = attackIdeas(x).find((i) => !sameSet(i.set, now.set) && i.gain >= 0.7); best = next ?? null; }
  if (best && sameSet(best.set, now.set)) return { kind: 'seguir', idea: best, why: null };
  if (bad && (!best || best.gain <= cur + 0.3)) return { kind: 'cambiar', idea: null, why: 'falla' }; // volver a que cada uno lea
  if (!best) return { kind: 'seguir', idea: null, why: null };
  // Si falta uno (está descansando) pero el plan está dando, se espera a que vuelva.
  const good = now.n >= 8 && ppp >= now.avg;
  if (missing || gone) return best.gain > cur + (good ? 1.8 : 0.4) ? { kind: 'cambiar', idea: best, why: 'falta' } : { kind: 'seguir', idea: null, why: null };
  if (now.n < 12 && !bad) return { kind: 'seguir', idea: null, why: null };
  return best.gain > cur + (bad ? 0.3 : 1) ? { kind: 'cambiar', idea: best, why: bad ? 'falla' : 'mejor' } : { kind: 'seguir', idea: null, why: null };
}

/** Lo que entra hoy de fuera frente a dentro, con la muestra que haya (para `today`). */
export const todayLean = (m2: number, a2: number, m3: number, a3: number): number => {
  if (a3 < 4 || a2 < 6) return 0;
  const n = Math.min(a3, a2);
  return ((3 * m3) / a3 - (2 * m2) / a2 + 0.03) * (n / (n + 22));
};
