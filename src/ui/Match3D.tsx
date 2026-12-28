/**
 * v0.40: el partido en directo en 3D. Pinta una jugada detrás de otra sin cortes (cada una empieza donde acabó la anterior), avisa
 * de lo que va pasando (canastas, reloj) y pregunta qué jugada viene después. Se carga aparte (three.js), solo cuando se abre.
 */
import { useEffect, useRef } from 'react';
import { type Carry, type GameTape, type Mark, type Scene, sceneOf } from '../core/stage';
import { type Muneco, Vista, equipacion } from './match3d/vista';
import type { Aspecto } from './match3d/personajes.js';
import { looksOf } from './Face';
import { clock as clockText } from './kit';
import { Beat, CAMS, type Cam, type Pulse, scoreAt } from './pulse';
import { surnameOf } from './shortname';

export interface M3Person { id: number; name: string; number: number | null; nationality: string; birth_year: number; origin: string; height_cm?: number | null }
interface Props {
  tape: GameTape;
  /** Jugada en la que está el partido. */
  k: number;
  playing: boolean;
  rate: number;
  cam: Cam;
  /** Si no se ve (otra pestaña), el partido sigue pero no se dibuja. */
  visible: boolean;
  people: Map<number, M3Person>;
  roster: [number[], number[]];
  season: number;
  colors: [string, string];
  second: [string, string];
  shorts: [string, string];
  pulse: Pulse;
  /** La jugada que sigue a `k`, o null si el partido se para ahí. */
  next: (k: number) => number | null;
  onDone: (k: number, next: number | null) => void;
  onFail: (why: string) => void;
  /** Pantalla completa: marcador y botones encima de la pista. */
  full: boolean;
  onFull: (v: boolean) => void;
  onPlay: () => void;
  onCam: (c: Cam) => void;
  onRate: () => void;
  rateLabel: string;
  notice: string | null;
}

export default function Match3D(P: Props) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), cap = useRef<HTMLDivElement>(null), big = useRef<HTMLDivElement>(null), tag = useRef<HTMLDivElement>(null), fade = useRef<HTMLDivElement>(null);
  const ref = useRef(P);
  ref.current = P;
  const V = useRef<Vista | null>(null);
  const S = useRef<{ scene: Scene | null; k: number; t: number; from: Carry | null; tape: GameTape | null; mi: number; done: boolean; sent: Set<number>; rate: number; skip: string }>({ scene: null, k: -1, t: 0, from: null, tape: null, mi: 0, done: false, sent: new Set(), rate: 1, skip: '' });
  const pals = useRef<Map<number, M3Person>>(P.people);
  pals.current = P.people;
  const name = (id: number) => surnameOf(pals.current.get(id)?.name ?? '');

  const load = (k: number, carry: Carry | null) => {
    const s = S.current, p = ref.current;
    const sc = sceneOf(p.tape, k, carry, (id) => pals.current.get(id)?.height_cm ?? 198, name);
    if (!sc) { s.k = k; s.done = true; return; }
    s.scene = sc; s.k = k; s.t = 0; s.from = carry; s.tape = p.tape; s.mi = 0; s.done = false;
    p.pulse.k = k; p.pulse.t = 0; p.pulse.add = [0, 0]; p.pulse.clock = p.tape.timeline[k]?.clock ?? null;
    p.pulse.subs.forEach((f) => f());
    V.current?.carga(sc);
    if (sc.cut && fade.current) { fade.current.classList.remove('on'); void fade.current.offsetWidth; fade.current.classList.add('on'); }
  };
  const mark = (m: Mark) => {
    const p = ref.current;
    if (m.k === 'say' && cap.current) cap.current.textContent = m.text + (m.pct !== undefined ? ` · ${m.pct} % de acierto` : '');
    else if (m.k === 'big' && big.current) { const b = big.current; b.textContent = m.text; b.className = `m3-big ${m.good ? 'bien' : ''}`; b.style.setProperty('--tc', p.colors[m.side]); void b.offsetWidth; b.classList.add('on'); }
    else if (m.k === 'pts') { p.pulse.add = [p.pulse.add[0] + (m.side === 0 ? m.pts : 0), p.pulse.add[1] + (m.side === 1 ? m.pts : 0)]; p.pulse.subs.forEach((f) => f()); }
    else if (m.k === 'pace') S.current.rate = m.v;
  };
  /** El reloj del marcador corre entre lo que marca el partido al principio y al final de cada cosa. */
  const tickClock = (sc: Scene, t: number) => {
    let a: { t: number; at: number } | null = null, b: { t: number; at: number } | null = null;
    for (const m of sc.marks) { if (m.k !== 'clock') continue; if (m.t <= t) a = m; else { b = m; break; } }
    if (!a) return;
    const c = b && b.t > a.t ? Math.ceil(a.at + ((b.at - a.at) * (t - a.t)) / (b.t - a.t)) : a.at, u = ref.current.pulse;
    if (u.clock !== c) { u.clock = c; u.subs.forEach((f) => f()); }
  };

  // Montar la vista una vez por partido.
  useEffect(() => {
    const p = ref.current, canvas = cv.current!;
    let v: Vista;
    try {
      const looks = looksOf([...p.people.values()].map((x) => ({ id: x.id, nationality: x.nationality, age: p.season - x.birth_year, real: x.origin === 'real' })));
      const people: Muneco[] = [];
      const seen = new Set<number>();
      for (const s of p.tape.timeline) for (const t of [0, 1] as const) for (const id of s.court[t]) if (!seen.has(id)) { seen.add(id); const x = p.people.get(id); people.push({ id, team: t, cm: x?.height_cm ?? 198, num: String(x?.number ?? ''), look: looks.get(id) as Aspecto }); }
      // También los que aún no han salido: un cambio tuyo los puede meter.
      for (const x of p.people.values()) if (!seen.has(x.id) && people.length < 30) { const t = p.roster[0].includes(x.id) ? 0 : p.roster[1].includes(x.id) ? 1 : null; if (t !== null) people.push({ id: x.id, team: t, cm: x.height_cm ?? 198, num: String(x.number ?? ''), look: looks.get(x.id) as Aspecto }); }
      v = new Vista(canvas, { kits: [equipacion(p.colors[0], p.second[0]), equipacion(p.colors[1], p.second[1])], people, shorts: p.shorts });
    } catch (e) { p.onFail((e as Error).message); return; }
    V.current = v;
    v.cam = p.cam;
    S.current.sent.clear();
    load(p.k, null);
    let raf = 0, last = performance.now(), idle = 0, slow = 0, dead = false;
    const lost = (e: Event) => { e.preventDefault(); ref.current.onFail('perdido'); };
    canvas.addEventListener('webglcontextlost', lost);
    const ro = new ResizeObserver(() => v.resize()); ro.observe(canvas);
    const frame = (now: number) => {
      if (dead) return;
      raf = requestAnimationFrame(frame);
      const gap = now - last;
      if (gap < 0) last = now;
      if (gap < 13) return; // en pantallas de 120 o 144 Hz, a 60-72: basta y gasta la mitad
      last = now;
      const q = ref.current, s = S.current, real = Math.min(0.05, gap / 1000);
      if (document.hidden) return;
      if (!q.playing) { idle++; if (idle > 20 && idle % 3) return; } else idle = 0;
      const sc = s.scene;
      if (!sc) return;
      const rate = q.playing ? q.rate * s.rate : 0, dt = Math.min(real * rate, 0.12);
      const t0 = s.t;
      s.t = Math.min(sc.dur, s.t + dt);
      while (s.mi < sc.marks.length && sc.marks[s.mi]!.t <= s.t) mark(sc.marks[s.mi++]!);
      q.pulse.t = s.t;
      if (dt > 0) tickClock(sc, s.t);
      if (q.visible) {
        v.pinta(s.t, s.t - t0, real);
        const tg = tag.current;
        if (tg) { const xy = v.own ? v.enPantalla(v.own) : null; if (xy) { tg.style.display = ''; tg.style.transform = `translate(${xy[0].toFixed(1)}px,${xy[1].toFixed(1)}px) translate(-50%,-100%)`; const tx = name(v.own); if (tg.textContent !== tx) tg.textContent = tx; } else tg.style.display = 'none'; }
        // Si va justo, se baja la resolución antes que la fluidez.
        if (q.playing && gap > 26) { if (++slow > 45) { slow = 0; v.baja(); } } else if (slow > 0) slow -= 0.5;
      }
      if (s.t >= sc.dur && !s.done && q.playing) {
        s.done = true;
        const nx = q.next(s.k), was = s.k;
        if (nx !== null) {
          const jump = nx !== was + 1;
          s.sent.add(nx);
          load(nx, jump ? null : sc.end);
          if (jump) { const a = q.tape.timeline[nx]; if (a && cap.current) cap.current.textContent = `${nx - was - 1} jugadas después: ${a.score[0]}-${a.score[1]}, ${a.period <= 4 ? `${a.period}º cuarto` : 'prórroga'}, ${clockText(a.clock)}`; }
        }
        q.onDone(was, nx);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); canvas.removeEventListener('webglcontextlost', lost); v.dispose(); V.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (V.current) V.current.cam = P.cam; }, [P.cam]);
  useEffect(() => { V.current?.resize(); }, [P.full, P.visible]);
  // El partido ha saltado a otra jugada (botones «Clave», «Fin cuarto»…) o ha cambiado lo que viene (una orden tuya).
  useEffect(() => {
    const s = S.current;
    if (!V.current || s.k < 0) return;
    if (s.sent.delete(P.k) || P.k === s.k) { if (P.k === s.k && P.tape !== s.tape && s.t < 0.5) load(s.k, s.from); return; }
    if (P.k >= P.tape.timeline.length - 1) return;
    if (P.k !== s.k + 1 && cap.current) cap.current.textContent = '';
    load(P.k, s.done && s.scene && P.k === s.k + 1 ? s.scene.end : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [P.k, P.tape]);

  const snap = P.tape.timeline[Math.min(P.k, P.tape.timeline.length - 1)]!;
  return (
    <div ref={box} className={`m3 ${P.full ? 'full' : ''}`} hidden={!P.visible}>
      <canvas ref={cv} onClick={() => (P.full ? P.onPlay() : undefined)} />
      <div ref={fade} className="m3-fade" />
      <div ref={tag} className="m3-tag" style={{ display: 'none' }} />
      <div ref={big} className="m3-big" />
      {P.full && (
        <div className="m3-score">
          <b style={{ borderColor: P.colors[0] }}>{P.shorts[0]}</b>
          <span className="n"><Beat pulse={P.pulse} show={(u) => String(scoreAt(P.tape, u, 0))} /></span>
          <span className="q">{snap.period <= 4 ? `${snap.period}º` : 'Pr.'} <Beat pulse={P.pulse} show={(u) => clockText(u.clock ?? 0)} /></span>
          <span className="n"><Beat pulse={P.pulse} show={(u) => String(scoreAt(P.tape, u, 1))} /></span>
          <b style={{ borderColor: P.colors[1] }}>{P.shorts[1]}</b>
        </div>
      )}
      <div ref={cap} className="m3-cap" aria-live="off" />
      <div className="m3-btns">
        <button aria-label="Cambiar de cámara" title={CAMS.find(([c]) => c === P.cam)![1]} onClick={() => P.onCam(CAMS[(CAMS.findIndex(([c]) => c === P.cam) + 1) % CAMS.length]![0])}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="3" y="7" width="12" height="10" rx="1.5" /><path d="M15 11l6-3v8l-6-3z" /></svg>
        </button>
        <button aria-label={P.full ? 'Salir de pantalla completa' : 'Pantalla completa'} onClick={() => P.onFull(!P.full)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">{P.full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
        </button>
      </div>
      {P.full && (
        <div className="m3-bar">
          {P.notice && !P.playing && <span className="m3-note">{P.notice}</span>}
          <button className="play" onClick={P.onPlay}>{P.playing ? '❚❚ Pausa' : '▶ Seguir'}</button>
          <button className="sec" onClick={P.onRate}>{P.rateLabel}</button>
          <button className="sec" onClick={() => P.onFull(false)}>Dirigir</button>
        </div>
      )}
    </div>
  );
}
