import { describe, expect, it } from 'vitest';
import { ADJ, BOX_FIELDS, EV, type EngineTeam, ratings, simulateGame } from '../src/core/engine';
import { makeLeague } from './calib';

const POS_OF: Record<string, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<string, number>;
const league = makeLeague(12);
const H = league[0]!;
const A = league[1]!;
const PAIRS = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11]].map(([x, y]) => [league[x!]!, league[y!]!] as const);
/** Segundos de partido de un suceso del play-by-play. */
const tOf = (e: number[]) => (e[1]! <= 4 ? (e[1]! - 1) * 600 : 2400 + (e[1]! - 5) * 300) + ((e[1]! <= 4 ? 600 : 300) - e[2]!);

describe('v0.12: cambios manuales', () => {
  it('un cambio manual no apaga los automáticos y el que entra juega al menos 2 minutos', () => {
    let checked = 0;
    for (let g = 0; g < 12; g++) {
      const base = simulateGame(H, A, 50 + g, { pbp: true, timeline: true });
      const snap = base.timeline![12]!;
      const out = snap.court[0]![1]!;
      const inn = H.players.map((p) => p.id).find((id) => !snap.court[0]!.includes(id))!;
      const r = simulateGame(H, A, 50 + g, { pbp: true, interventions: [{ at: 12, side: 0, kind: 'sub', in: inn, out }] });
      const subs = r.pbp!.filter((e) => e[0] === EV.SUB && e[3] === 0);
      const k = subs.findIndex((e) => e[4] === inn && e[5] === out);
      expect(k).toBeGreaterThanOrEqual(0);
      const t0 = tOf(subs[k]!);
      // Siguen los cambios automáticos después del manual.
      expect(subs.slice(k + 1).length).toBeGreaterThan(8);
      // Sale antes de 2 minutos solo si se carga de faltas.
      const leave = subs.slice(k + 1).find((e) => e[5] === inn);
      if (leave && tOf(leave) - t0 < 120) {
        const fouls = r.pbp!.filter((e) => e[0] === EV.FOUL && e[4] === inn && tOf(e) <= tOf(leave)).length;
        expect(fouls).toBeGreaterThanOrEqual(3);
      } else checked++;
    }
    expect(checked).toBeGreaterThan(8);
  });

  it('«para defender»: se encarga de un atacante más peligroso (de los que puede defender)', () => {
    const thr = (id: number) => { const p = A.players.find((x) => x.id === id)!; const r = ratings(p.attrs, p.height_cm, 0); return r.usage + 0.5 * Math.max(r.three, r.mid, r.rim, r.post); };
    const mean = (role: 'normal' | 'def') => {
      let on = 0, sum = 0;
      for (let g = 0; g < 120; g++) {
        const base = simulateGame(H, A, 300 + g, { timeline: true });
        const snap = base.timeline![20]!;
        const bench = H.players.filter((p) => !snap.court[0]!.includes(p.id) && p.pos1 !== 'C' && p.pos1 !== 'PF');
        const inn = bench[g % bench.length]!.id;
        const slot = POS_OF[H.players.find((p) => p.id === inn)!.pos1]!;
        const r = simulateGame(H, A, 300 + g, { timeline: true, interventions: [{ at: 20, side: 0, kind: 'sub', in: inn, out: snap.court[0]![slot]!, role }] });
        for (const sn of r.timeline!.slice(21, 40)) {
          // match[1]: defensa del equipo local (0) sobre los atacantes visitantes.
          const e = Object.entries(sn.match?.[1] ?? {}).find(([, d]) => d === inn);
          if (!e) continue;
          on++;
          sum += thr(Number(e[0]));
        }
      }
      return sum / Math.max(1, on);
    };
    const md = mean('def'), mn = mean('normal');
    if (process.env.SHOW) console.log('ROLEDEF', md.toFixed(1), mn.toFixed(1));
    expect(md).toBeGreaterThan(mn + 1.5);
  });
});

describe('v0.12: emparejamientos y desajustes', () => {
  it('los emparejamientos evitan desajustes de altura grandes', () => {
    let pairs = 0, big = 0, gOnBig = 0;
    const all = new Map([...H.players, ...A.players].map((p) => [p.id, p]));
    for (let g = 0; g < 30; g++) {
      const r = simulateGame(H, A, 500 + g, { timeline: true });
      for (const sn of r.timeline!) for (const side of [0, 1]) for (const [a, d] of Object.entries(sn.match?.[side] ?? {})) {
        const ap = all.get(Number(a))!, dp = all.get(d as number)!;
        pairs++;
        if (ap.height_cm - dp.height_cm >= 12) big++;
        if ((ap.pos1 === 'C' || ap.pos1 === 'PF') && dp.pos1 === 'PG') gOnBig++;
      }
    }
    // Con el reparto de v0.11 (el mejor defensor al más peligroso, el resto por puesto) salía un 9,6 %.
    expect(big / pairs).toBeLessThan(0.075);
    expect(gOnBig / pairs).toBeLessThan(0.015);
  });

  it('el ataque castiga un desajuste por dentro y la defensa acaba mandando ayudas', () => {
    // Un pívot alto y fuerte contra el base rival, emparejamiento forzado a mano por la defensa.
    let fgaF = 0, fgaN = 0, ptsF = 0, ptsN = 0, help = 0;
    // v0.35: seis parejas de equipos (con una sola mandaba el base que tocara).
    for (const [H, A] of PAIRS) {
    const C = H.players.filter((p) => p.pos1 === 'C').reduce((a, b) => (b.height_cm > a.height_cm ? b : a));
    const big: EngineTeam = { ...H, players: H.players.map((p) => (p.id === C.id ? { ...p, height_cm: 216, attrs: { ...p.attrs, post: 78, str: 82, fin: 74 } } : p)) };
    const pg = A.players.filter((p) => p.pos1 === 'PG').reduce((a, b) => (b.height_cm < a.height_cm ? b : a));
    const forced: EngineTeam = { ...A, lineup: { starters: [pg.id, null, null, null, null], roles: {} }, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, defense: { pressure: 'normal', focus: 'equilibrada', mark: null, matchups: { [C.id]: pg.id } } } };
    const natural: EngineTeam = { ...A, lineup: { starters: [pg.id, null, null, null, null], roles: {} } };
    for (let g = 0; g < 50; g++) {
      const a = simulateGame(big, forced, 700 + g, { pbp: true });
      const b = simulateGame(big, natural, 700 + g);
      const ba = a.box.get(C.id)!, bb = b.box.get(C.id)!;
      // v0.15: tiros que acaba (de dos más los que le cuestan falta): con el poste también provoca más faltas.
      fgaF += (ba[F.fga2]! + 0.44 * ba[F.fta]!) / Math.max(1, ba[F.sec]!); fgaN += (bb[F.fga2]! + 0.44 * bb[F.fta]!) / Math.max(1, bb[F.sec]!);
      ptsF += ba[F.pts]! / Math.max(1, ba[F.sec]!); ptsN += bb[F.pts]! / Math.max(1, bb[F.sec]!);
      help += a.pbp!.filter((e) => e[0] === EV.ADJUST && e[6] === ADJ.HELP && e[5] === C.id).length;
    }
    }
    if (process.env.SHOW) console.log('MM', fgaF, fgaN, ptsF, ptsN, help);
    // v0.25: un pívot que pasa bien reparte más desde el codo, así que tira algo menos: el desajuste sigue dándole
    // más tiros y más puntos.
    expect(fgaF).toBeGreaterThan(fgaN * 1.015); // v0.35: media de seis parejas
    expect(ptsF).toBeGreaterThan(ptsN * 1.05);
    expect(help).toBeGreaterThan(0);
  });
});

describe('v0.12: rotaciones', () => {
  it('tras el descanso salen los titulares y en los finales igualados cierran los mejores', () => {
    let q3 = 0, n = 0, late = 0, lateN = 0;
    // v0.17: 240 partidos (antes 90): con pocos finales igualados la media bailaba mucho.
    for (let g = 0; g < 240; g++) {
      const r = simulateGame(league[g % 18]!, league[(g * 7 + 3) % 18]!, 900 + g, { timeline: true });
      const st = [new Set(r.timeline![0]!.court[0]), new Set(r.timeline![0]!.court[1])];
      const s3 = r.timeline!.find((x) => x.period === 3)!;
      for (const side of [0, 1]) { q3 += s3.court[side]!.filter((id) => st[side]!.has(id)).length; n++; }
      for (const sn of r.timeline!) if (sn.period === 4 && sn.clock <= 180 && Math.abs(sn.score[0] - sn.score[1]) <= 6) for (const side of [0, 1]) { late += sn.court[side]!.filter((id) => st[side]!.has(id)).length; lateN++; }
    }
    expect(q3 / n).toBeGreaterThan(4);
    if (process.env.SHOW) console.log('LATE', q3 / n, late / lateN);
    expect(late / lateN).toBeGreaterThan(3.2);
  });
});
