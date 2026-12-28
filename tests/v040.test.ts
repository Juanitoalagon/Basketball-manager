import { describe, expect, it } from 'vitest';
import { EV, type Intervention, simulateGame } from '../src/core/engine';
import { ST, rawSteps } from '../src/core/plays';
import { ACT_T, type ActKind, type Carry, DT, type GameTape, POSE, type Scene, eventsOf, isBest, offenseOf, sceneOf, toWorld } from '../src/core/stage';
import { makeLeague } from './calib';
import { ACC } from '../src/ui/match3d/clips';
import { looksOf } from '../src/ui/Face';

const L = makeLeague(40);
const SHOTS = ['tiro', 'bandeja', 'mate', 'gancho'];
const play = (i: number, iv: Intervention[] = []) => simulateGame(L[i]!, L[i + 1]!, 400 + i, { pbp: true, timeline: true, interventions: iv }) as unknown as GameTape;
const height = (i: number) => { const m = new Map([...L[i]!.players, ...L[i + 1]!.players].map((p) => [p.id, p.height_cm ?? 198])); return (id: number) => m.get(id) ?? 198; };
const name = (id: number) => `J${id}`;
const film = (i: number, g = play(i)) => { const out: { s: Scene; ev: number[][]; from: Carry | null }[] = []; let c: Carry | null = null; for (let k = 0; k < g.timeline.length - 1; k++) { const s: Scene = sceneOf(g, k, c, height(i), name)!; out.push({ s, ev: eventsOf(g.pbp, k), from: c }); c = s.end; } return { g, out }; };
const films = [0, 1, 2].map((i) => film(i));
const at = (s: Scene, t: number, id: number) => { const f = Math.min(s.n - 1, Math.round(t / DT)), q = (f * s.ids.length + s.ids.indexOf(id)) * 3; return [s.px[q]!, s.px[q + 1]!] as const; };
const isShot = (e: number[]) => e[0] === EV.MADE || e[0] === EV.MISS;

describe('partido en 3D: la escena cuenta lo que pasó', () => {
  it('cada tiro lo hace el que lo hizo, desde su sitio, y suben los mismos puntos', () => {
    let n = 0;
    for (const { out } of films) for (const { s, ev } of out) {
      const shots = ev.filter(isShot), acts = s.acts.filter((a) => SHOTS.includes(a.k));
      expect(acts.map((a) => a.id)).toEqual(shots.map((e) => e[4]));
      shots.forEach((e, i) => {
        const kind = (e[6]! % 100) % 10;
        if (kind === 0) return; // bajo el aro se ajusta al salto
        const w = toWorld(s.off, [(Math.floor(e[6]! / 1000) % 1000) - 100, e[8]!]), p = at(s, acts[i]!.t, e[4]!);
        expect(Math.hypot(p[0] - w[0], p[1] - w[1])).toBeLessThan(0.45);
        n++;
      });
      const pts = [0, 0]; for (const m of s.marks) if (m.k === 'pts') pts[m.side]! += m.pts;
      const real = [0, 0]; for (const e of ev) real[e[3]!]! += e[0] === EV.MADE ? Math.floor((e[6]! % 100) / 10) : e[0] === EV.FT_MADE ? 1 : 0;
      expect(pts).toEqual(real);
    }
    expect(n).toBeGreaterThan(200);
  });
  it('tapona quien tapona, rebotea quien rebotea, roba quien roba y los libres son los que son', () => {
    const c = { blk: 0, reb: 0, stl: 0, ft: 0 };
    for (const { out } of films) for (const { s, ev } of out) {
      const held = new Set([...s.own].filter((i) => i >= 0).map((i) => s.ids[i]!));
      for (const e of ev) {
        if (e[0] === EV.MISS && Math.floor(e[6]! / 100) % 10 === 1) { c.blk++; expect(s.acts.some((a) => a.k === 'tapon' && a.id === e[5])).toBe(true); }
        if (e[0] === EV.OREB || e[0] === EV.DREB) { c.reb++; expect(held.has(e[4]!)).toBe(true); }
        if (e[0] === EV.TOV && e[5]) { c.stl++; expect(held.has(e[5]!)).toBe(true); }
      }
      const ft = ev.filter((e) => e[0] === EV.FT_MADE || e[0] === EV.FT_MISS); c.ft += ft.length;
      expect(s.acts.filter((a) => a.k === 'libre').map((a) => a.id)).toEqual(ft.map((e) => e[4]));
      const last = ev.filter((e) => ![EV.SUB, EV.ADJUST, EV.INJ].includes(e[0] as never)).pop();
      if (last?.[0] === EV.DREB) { expect(s.end.how).toBe('live'); expect(s.end.ball.own).toBe(last[4]); }
      if (last?.[0] === EV.MADE) expect(s.end.how).toBe('made');
    }
    expect(Math.min(c.blk, c.stl)).toBeGreaterThan(8); expect(c.reb).toBeGreaterThan(100); expect(c.ft).toBeGreaterThan(50);
  });
  it('en cada bloqueo directo el que bloquea se planta', () => {
    let n = 0;
    for (const { out } of films) for (const { s, ev } of out) for (const e of ev) for (const [c, a, b] of rawSteps(e)) {
      if (c !== ST.PNR || !s.ids.includes(a) || !s.ids.includes(b)) continue;
      const i = s.ids.indexOf(b); let set = 0;
      for (let f = 0; f < s.n; f++) if (s.pose[f * s.ids.length + i] === POSE.SCREEN) set++;
      expect(set * DT).toBeGreaterThan(0.3); n++;
    }
    expect(n).toBeGreaterThan(40);
  });
});

describe('partido en 3D: se mueve sin saltos', () => {
  it('una jugada empieza donde acabó la anterior, salvo tras un corte', () => {
    let joined = 0;
    for (const { out } of films) for (const { s, from } of out) {
      if (!from || s.cut) continue;
      from.ids.forEach((id, i) => { const p = at(s, 0, id); expect(Math.hypot(p[0] - from.pos[i]!.x, p[1] - from.pos[i]!.z)).toBeLessThan(0.45); });
      expect(Math.hypot(s.ball[0]! - from.ball.x, s.ball[2]! - from.ball.z)).toBeLessThan(1.3);
      joined++;
    }
    expect(joined).toBeGreaterThan(400);
  });
  it('nadie corre más de lo posible ni el balón se teletransporta', () => {
    let fast = 0, all = 0;
    for (const { out } of films) for (const { s } of out) {
      const m = s.ids.length;
      for (let f = 1; f < s.n; f++) {
        for (let a = 0; a < m; a++) { if (f * DT < s.on[a]![0] + 0.1 || f * DT > s.on[a]![1]) continue; const q = (f * m + a) * 3, v = Math.hypot(s.px[q]! - s.px[q - m * 3]!, s.px[q + 1]! - s.px[q - m * 3 + 1]!) / DT; expect(v).toBeLessThan(14); all++; if (v > 9) fast++; }
        expect(Math.hypot(s.ball[f * 3]! - s.ball[f * 3 - 3]!, s.ball[f * 3 + 2]! - s.ball[f * 3 - 1]!)).toBeLessThan(1.05);
        expect(Number.isFinite(s.ball[f * 3 + 1]!)).toBe(true);
      }
    }
    expect(fast / all).toBeLessThan(0.0005);
  });
  it('siempre hay diez en la pista y el reloj no va hacia atrás', () => {
    for (const { out } of films) for (const { s } of out) {
      for (const t of [0.5 * s.dur, s.dur - 0.05]) { const on = s.on.filter(([a, b]) => t >= a && t < b).length; expect(on).toBeGreaterThanOrEqual(10); expect(on).toBeLessThanOrEqual(20); }
      expect(s.end.court[0].length + s.end.court[1].length).toBe(10);
      const ck = s.marks.filter((m) => m.k === 'clock').map((m) => (m as { at: number }).at);
      for (let i = 1; i < ck.length; i++) expect(ck[i]!).toBeLessThanOrEqual(ck[i - 1]!);
    }
  });
  it('una jugada dura lo justo: unos diez segundos de media', () => {
    const d = films.flatMap((f) => f.out.map((x) => x.s.dur));
    const avg = d.reduce((a, b) => a + b, 0) / d.length;
    expect(avg).toBeGreaterThan(8); expect(avg).toBeLessThan(14.5);
    expect(Math.max(...d)).toBeLessThan(74);
  });
  it('saltando a cualquier jugada también sale, con un corte', () => {
    const { g, out } = films[0]!;
    for (let k = 0; k < out.length; k += 3) {
      const s = sceneOf(g, k, null, height(0), name)!;
      expect(s.cut).toBe(true);
      expect(s.acts.filter((a) => SHOTS.includes(a.k)).length).toBe(out[k]!.ev.filter(isShot).length);
      expect(s.ids.length).toBeGreaterThanOrEqual(10);
    }
  });
  it('la misma jugada sale siempre igual', () => {
    const { g } = films[1]!;
    const a = sceneOf(g, 20, null, height(1), name)!, b = sceneOf(g, 20, null, height(1), name)!;
    expect(b.dur).toBe(a.dur); expect(b.ball).toEqual(a.ball); expect(b.px).toEqual(a.px);
  });
});

describe('órdenes y lo que se ve', () => {
  it('una orden a mitad de jugada vale desde la siguiente: la que se está viendo no cambia', () => {
    const base = play(0), k = 30, court = base.timeline[k]!.court[0], bench = L[0]!.players.find((p) => !court.includes(p.id) && !base.timeline[k + 1]!.court[0].includes(p.id))!;
    const g = play(0, [{ at: k + 1, side: 0, kind: 'sub', in: bench.id, out: base.timeline[k + 1]!.court[0][0]! }]);
    for (let j = 0; j <= k; j++) expect(eventsOf(g.pbp, j).filter((e) => e[0] !== EV.SUB)).toEqual(eventsOf(base.pbp, j).filter((e) => e[0] !== EV.SUB));
    expect(g.timeline[k + 1]!.court[0]).toContain(bench.id);
    // El que entra aparece corriendo desde la banda.
    const a = sceneOf(g, k, null, height(0), name)!, b = sceneOf(g, k + 1, a.end, height(0), name)!;
    expect(b.ids).toContain(bench.id);
    if (!b.cut) expect(at(b, 0, bench.id)[1]).toBeLessThan(-7);
  });
  it('«Lo mejor» enseña triples, tapones, robos y contraataques, y no todo', () => {
    let best = 0, n = 0;
    for (const { out } of films) for (const { ev } of out) {
      n++; if (isBest(ev)) best++;
      if (ev.some((e) => e[0] === EV.MADE && Math.floor((e[6]! % 100) / 10) === 3)) expect(isBest(ev)).toBe(true);
      if (ev.some((e) => e[0] === EV.MISS && Math.floor(e[6]! / 100) % 10 === 1)) expect(isBest(ev)).toBe(true);
      const o = offenseOf(ev); if (ev.some(isShot)) expect(o).toBe(ev.find(isShot)![3]);
    }
    expect(best / n).toBeGreaterThan(0.25); expect(best / n).toBeLessThan(0.65);
  });
  it('todos los gestos tienen su movimiento, con el momento clave en su sitio', () => {
    for (const k of Object.keys(ACT_T) as ActKind[]) { expect(ACC[k].imp).toBeCloseTo(ACT_T[k][0]); expect(ACC[k].dur).toBeCloseTo(ACT_T[k][0] + ACT_T[k][1]); expect([...ACC[k].d].every(Number.isFinite)).toBe(true); }
  });
  it('de los jugadores reales no se inventa el aspecto: todos salen igual', () => {
    const l = looksOf([{ id: 1, nationality: 'ES', age: 25, real: true }, { id: 2, nationality: 'SN', age: 33, real: true }, { id: 3, nationality: 'SN', age: 22, real: false }, { id: 4, nationality: 'LV', age: 22, real: false }]);
    expect(l.get(1)).toEqual(l.get(2));
    const many = looksOf(Array.from({ length: 40 }, (_, i) => ({ id: 100 + i, nationality: 'ES', age: 25, real: false })));
    expect(new Set([...many.values()].map((x) => x.piel + x.peinado)).size).toBeGreaterThan(8);
  });
});
