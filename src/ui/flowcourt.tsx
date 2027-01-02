/**
 * v0.43: el partido seguido en la pista entera, con chapas. Cada jugador corre hacia su sitio con inercia y el balón va y viene
 * sin parones; la cámara acompaña a la jugada. El guion de cada posesión sale de core/flow.ts.
 */
import { useEffect, useRef } from 'react';
import { type Act, type Clip, type XY, flowClip, hoopOf } from '../core/flow';
import { EV } from '../core/engine';

interface Man { x: number; y: number; vx: number; vy: number; tx: number; ty: number; side: 0 | 1; a: number; on: boolean; ph: number }
interface Say { text: string; at: number | XY; tone: 'ok' | 'no' | 'info'; until: number; from: number }
interface World {
  men: Map<number, Man>;
  ball: { mode: 'hold'; id: number } | { mode: 'fly'; from: XY; to: number | XY; t0: number; dur: number; high: number; then: number | null; shot?: { made: boolean; dir: 1 | -1 } } | { mode: 'free'; at: XY };
  says: Say[]; marks: Map<number, number>; looks: Map<number, [number, number]>;
  cam: number; clip: Clip | null; key: number; t: number; i: number; ended: boolean; net: number; afterMade: boolean;
}
const VIEW = 176;
const H = 166;
const TAU = Math.PI * 2;

export interface FlowProps {
  pbp: number[][];
  /** Posesión que se ve (la última jugada). */
  poss: number;
  /** Los cinco de cada equipo en esa posesión. */
  court: [number[], number[]];
  colors: [string, string];
  name: (id: number) => string;
  num: (id: number) => string;
  speed: number;
  /** Enseña el acierto previsto de cada tiro. */
  detail?: boolean;
  onEnd: (poss: number) => void;
}

const ink = (hex: string) => { const n = parseInt(hex.slice(1), 16); const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); return l > 150 ? '#14181f' : '#ffffff'; };

export function FlowCourt(p: FlowProps) {
  const cv = useRef<HTMLCanvasElement>(null);
  const props = useRef(p);
  props.current = p;
  const w = useRef<World>({ men: new Map(), ball: { mode: 'free', at: [140, 75] }, says: [], marks: new Map(), looks: new Map(), cam: 52, clip: null, key: -2, t: 0, i: 0, ended: true, net: 0, afterMade: false });
  const wake = useRef<() => void>(() => {});
  useEffect(() => {
    const c = cv.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const W = w.current;
    let raf = 0, last = 0, clock = 0, idle = 0;
    const css = getComputedStyle(c);
    const col = { floor: css.getPropertyValue('--court').trim() || '#c98f55', line: css.getPropertyValue('--courtline').trim() || '#fff8', out: css.getPropertyValue('--courtout').trim() || 'rgba(0,0,0,0.16)' };
    const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const size = () => { const r = c.getBoundingClientRect(); const d = Math.min(2.5, window.devicePixelRatio || 1); const ww = Math.round(r.width * d), hh = Math.round((r.width * H) / VIEW * d); if (c.width !== ww || c.height !== hh) { c.width = ww; c.height = hh; } };
    const posOf = (at: number | XY): XY => { if (typeof at !== 'number') return at; const m = W.men.get(at); return m ? [m.x, m.y] : [140, 75]; };
    /** Empieza la posesión que toca. Si se han saltado varias, los jugadores aparecen ya colocados. */
    const load = () => {
      const q = props.current;
      if (q.poss === W.key) return;
      const jump = W.key < 0 || q.poss !== W.key + 1;
      W.key = q.poss;
      const evs = q.pbp.filter((e) => e[7] === q.poss && e[0] !== EV.SUB && e[0] !== EV.ADJUST && e[0] !== EV.TIMEOUT && e[0] !== EV.INJ);
      const prev = jump ? false : W.afterMade;
      const clip = evs.length ? flowClip(evs, { court: q.court, afterMade: prev, cold: jump }) : null;
      W.clip = clip; W.t = 0; W.i = 0; W.ended = false; W.says = []; W.marks.clear(); W.looks.clear();
      if (clip) W.afterMade = clip.made;
      const on = new Set<number>([...q.court[0], ...q.court[1]]);
      for (const s of [0, 1] as const) q.court[s].forEach((id, k) => {
        const old = W.men.get(id);
        // Los que entran salen del banquillo, en la banda de abajo.
        if (!old) W.men.set(id, { x: 140 + (s ? 26 : -26) + k * 3, y: 158, vx: 0, vy: 0, tx: 140, ty: 120, side: s, a: 0, on: true, ph: (id * 2.399) % TAU });
        else { old.side = s; old.on = true; }
      });
      for (const [id, m] of W.men) if (!on.has(id)) { m.on = false; m.tx = 140 + (m.side ? 30 : -30); m.ty = 166; }
      if (jump && clip) {
        const first = clip.acts.find((a) => a.k === 'run');
        if (first?.k === 'run') for (const [id, t] of Object.entries(first.to)) { const m = W.men.get(Number(id)); if (m) { m.x = t[0]; m.y = t[1]; m.tx = t[0]; m.ty = t[1]; m.vx = m.vy = 0; m.a = 1; } }
        W.cam = camFor(hoopOf(clip.dir)[0]);
      }
    };
    const camFor = (x: number) => Math.max(-8, Math.min(288 - VIEW, x - VIEW / 2));
    const run = (a: Act) => {
      const now = clock;
      const sp = props.current.speed;
      switch (a.k) {
        case 'run': for (const [id, t] of Object.entries(a.to)) { const m = W.men.get(Number(id)); if (m) { m.tx = t[0]; m.ty = t[1]; } } break;
        case 'hold': W.ball = { mode: 'hold', id: a.id }; break;
        case 'pass': if (!(W.ball.mode === 'hold' && W.ball.id === a.to)) W.ball = { mode: 'fly', from: ballAt(now).slice(0, 2) as XY, to: a.to, t0: now, dur: a.dur / sp, high: 5, then: a.to }; break;
        case 'loose': W.ball = { mode: 'fly', from: ballAt(now).slice(0, 2) as XY, to: a.to, t0: now, dur: a.dur / sp, high: 7, then: typeof a.to === 'number' ? a.to : null }; break;
        case 'shot': W.ball = { mode: 'fly', from: posOf(a.by), to: a.block ?? hoopOf(W.clip!.dir), t0: now, dur: a.dur / sp, high: a.long ? 26 : 15, then: null, shot: a.block ? undefined : { made: a.made, dir: W.clip!.dir } }; break;
        case 'say': W.says.push({ text: a.text, at: a.at, tone: a.tone, from: now, until: now + a.ms / sp }); break;
        case 'mark': W.marks.set(a.id, now + a.ms / sp); break;
        case 'look': W.looks.set(a.id, [a.pct, now + 1100 / sp]); break;
      }
    };
    /** Dónde está el balón: x, y y altura. */
    const ballAt = (now: number): [number, number, number] => {
      const b = W.ball;
      if (b.mode === 'free') return [b.at[0], b.at[1], 0];
      if (b.mode === 'hold') { const m = W.men.get(b.id); if (!m) return [140, 75, 0]; const v = Math.hypot(m.vx, m.vy); const d = Math.abs(Math.sin(now / 150 + m.ph)); return [m.x + (m.vx / (v + 20)) * 5 + 4.5, m.y + (m.vy / (v + 20)) * 4 + 3.5, v > 12 ? d * 2.6 : 0.6]; }
      const k = Math.min(1, (now - b.t0) / b.dur);
      const to = posOf(b.to);
      return [b.from[0] + (to[0] - b.from[0]) * k, b.from[1] + (to[1] - b.from[1]) * k, Math.sin(Math.PI * k) * b.high];
    };
    const step = (dt: number) => {
      const q = props.current;
      clock += dt;
      const sp = q.speed;
      if (W.clip) {
        W.t += dt * sp;
        while (W.i < W.clip.acts.length && W.clip.acts[W.i]!.t <= W.t) run(W.clip.acts[W.i++]!);
        if (!W.ended && W.t >= W.clip.dur) { W.ended = true; q.onEnd(W.key); }
      } else if (!W.ended) { W.ended = true; q.onEnd(W.key); }
      const b = W.ball;
      if (b.mode === 'fly' && clock - b.t0 >= b.dur) {
        if (b.shot?.made) W.net = clock;
        const to = posOf(b.to);
        W.ball = b.then !== null ? { mode: 'hold', id: b.then } : { mode: 'free', at: b.shot && !b.shot.made ? [to[0] - b.shot.dir * 9, to[1] + (Math.sin(clock) * 9)] : to };
      }
      // Cada uno va a su sitio con inercia; quietos del todo no están nunca.
      const s = dt / 1000;
      const live = W.clip && !W.ended && !calm;
      for (const [id, m] of W.men) {
        const wob = live && m.on ? 2.3 : 0;
        const tx = m.tx + Math.sin(clock * 0.0017 * sp + m.ph) * wob, ty = m.ty + Math.cos(clock * 0.0021 * sp + m.ph * 1.7) * wob;
        const om = 5.2 * Math.sqrt(sp);
        m.vx += (om * om * (tx - m.x) - 1.75 * om * m.vx) * s;
        m.vy += (om * om * (ty - m.y) - 1.75 * om * m.vy) * s;
        const v = Math.hypot(m.vx, m.vy), top = 128 * sp;
        if (v > top) { m.vx *= top / v; m.vy *= top / v; }
        m.x += m.vx * s; m.y += m.vy * s;
        m.a += ((m.on ? 1 : 0) - m.a) * Math.min(1, s * 5);
        if (!m.on && m.a < 0.03) W.men.delete(id);
      }
      // Nadie encima de nadie.
      const ms = [...W.men.values()].filter((m) => m.on);
      for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
        const a = ms[i]!, c2 = ms[j]!; const dx = c2.x - a.x, dy = c2.y - a.y; const d = Math.hypot(dx, dy) || 0.01;
        if (d < 10.5) { const k = ((10.5 - d) / d) * 0.25; a.x -= dx * k; a.y -= dy * k; c2.x += dx * k; c2.y += dy * k; }
      }
      const [bx] = ballAt(clock);
      const want = camFor(W.clip ? bx * 0.55 + hoopOf(W.clip.dir)[0] * 0.45 : bx);
      W.cam += (want - W.cam) * Math.min(1, s * 2.6 * sp);
    };
    const draw = () => {
      size();
      const q = props.current;
      const k = c.width / VIEW;
      g.setTransform(k, 0, 0, k, -W.cam * k, 8 * k);
      g.clearRect(W.cam - 2, -10, VIEW + 4, H + 4);
      g.fillStyle = col.floor; g.fillRect(-12, -8, 304, H);
      g.fillStyle = col.out; g.fillRect(-12, -8, 304, 8); g.fillRect(-12, 150, 304, 8); g.fillRect(-12, 0, 12, 150); g.fillRect(280, 0, 12, 150);
      g.strokeStyle = col.line; g.lineWidth = 0.8;
      g.strokeRect(0, 0, 280, 150);
      g.beginPath(); g.moveTo(140, 0); g.lineTo(140, 150); g.stroke();
      g.beginPath(); g.arc(140, 75, 18, 0, TAU); g.stroke();
      for (const d of [1, -1] as const) {
        const bx = d === 1 ? 280 : 0;
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(d === 1 ? 222 : 0, 50.5, 58, 49); g.strokeRect(d === 1 ? 222 : 0, 50.5, 58, 49);
        g.beginPath(); g.arc(bx - d * 58, 75, 18, d === 1 ? Math.PI / 2 : -Math.PI / 2, d === 1 ? Math.PI * 1.5 : Math.PI / 2); g.stroke();
        const hx = bx - d * 15.75, a0 = Math.asin(66 / 67.5);
        g.beginPath(); g.moveTo(bx, 9); g.lineTo(hx - d * Math.cos(a0) * 67.5, 9); g.stroke(); g.beginPath(); g.moveTo(bx, 141); g.lineTo(hx - d * Math.cos(a0) * 67.5, 141); g.stroke();
        g.beginPath(); if (d === 1) g.arc(hx, 75, 67.5, Math.PI - a0, Math.PI + a0); else g.arc(hx, 75, 67.5, -a0, a0); g.stroke();
        g.fillStyle = '#f4f1ea'; g.fillRect(bx - d * 12 - 0.8, 66, 1.6, 18);
        const hit = clock - W.net < 380 && W.clip?.dir === d;
        g.strokeStyle = '#e2602c'; g.lineWidth = hit ? 2.2 : 1.3; g.beginPath(); g.arc(hx, 75, hit ? 5 : 3.6, 0, TAU); g.stroke(); g.strokeStyle = col.line; g.lineWidth = 0.8;
      }
      const ms = [...W.men.entries()].sort((a, b) => a[1].y - b[1].y);
      const hold = W.ball.mode === 'hold' ? W.ball.id : W.ball.mode === 'fly' && typeof W.ball.to === 'number' ? W.ball.to : -1;
      const att = new Set(W.clip?.att ?? []);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [id, m] of ms) {
        g.globalAlpha = Math.max(0, Math.min(1, m.a));
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(m.x, m.y + 5.2, 5.6, 1.9, 0, 0, TAU); g.fill();
        const fill = q.colors[m.side];
        g.fillStyle = fill; g.beginPath(); g.arc(m.x, m.y, 6, 0, TAU); g.fill();
        g.lineWidth = id === hold ? 1.5 : 0.9; g.strokeStyle = id === hold ? '#ffffff' : 'rgba(0,0,0,0.45)'; g.stroke();
        if ((W.marks.get(id) ?? 0) > clock) { g.strokeStyle = '#f2c230'; g.lineWidth = 1.3; g.beginPath(); g.arc(m.x, m.y, 8.2, 0, TAU); g.stroke(); }
        g.fillStyle = ink(fill); g.font = '800 6.4px system-ui, sans-serif'; g.fillText(q.num(id), m.x, m.y + 0.4);
      }
      // El nombre del que la lleva y, más flojo, los de sus compañeros.
      for (const [id, m] of ms) {
        if (!att.has(id) || !m.on) continue;
        const on = id === hold;
        g.globalAlpha = (on ? 1 : 0.72) * m.a;
        const t = q.name(id).slice(0, 13);
        g.font = `${on ? 800 : 600} ${on ? 6.2 : 5}px system-ui, sans-serif`;
        const tw = g.measureText(t).width;
        const x = Math.max(W.cam + tw / 2 + 2, Math.min(W.cam + VIEW - tw / 2 - 2, m.x));
        if (on) { g.fillStyle = 'rgba(20,24,31,0.82)'; g.beginPath(); g.roundRect(x - tw / 2 - 2.4, m.y + 7.4, tw + 4.8, 7.8, 2); g.fill(); }
        g.fillStyle = on ? '#fff' : ink(col.floor); g.fillText(t, x, m.y + 11.5);
        const l = q.detail ? W.looks.get(id) : undefined;
        if (l && l[1] > clock) { g.globalAlpha = 1; g.fillStyle = l[0] >= 50 ? '#1f8f45' : l[0] >= 36 ? '#b7791a' : '#6b7280'; g.beginPath(); g.roundRect(m.x - 9, m.y - 15.5, 18, 7.6, 2); g.fill(); g.fillStyle = '#fff'; g.font = '800 5.6px system-ui, sans-serif'; g.fillText(`${l[0]} %`, m.x, m.y - 11.5); }
      }
      g.globalAlpha = 1;
      const [bx, by, bz] = ballAt(clock);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(bx, by + 2, 2.4, 1, 0, 0, TAU); g.fill();
      g.fillStyle = '#e87d2b'; g.strokeStyle = '#4a220a'; g.lineWidth = 0.5; g.beginPath(); g.arc(bx, by - bz, 2.9 + bz * 0.045, 0, TAU); g.fill(); g.stroke();
      W.says = W.says.filter((s) => s.until > clock);
      for (const s of W.says) {
        const [x0, y0] = posOf(s.at);
        const age = (clock - s.from) / (s.until - s.from);
        g.globalAlpha = Math.min(1, (1 - age) * 3);
        const big = s.text.startsWith('+');
        g.font = `900 ${big ? 15 : 8}px system-ui, sans-serif`;
        const x = Math.max(W.cam + 18, Math.min(W.cam + VIEW - 18, x0 + (big && W.clip ? -W.clip.dir * 16 : 0))), y = Math.max(6, y0 - (big ? 20 : 13) - age * 7);
        g.lineWidth = big ? 2.4 : 1.8; g.strokeStyle = 'rgba(0,0,0,0.65)'; g.lineJoin = 'round'; g.strokeText(s.text, x, y);
        g.fillStyle = s.tone === 'ok' ? '#8cf0a0' : s.tone === 'no' ? '#ffb3a6' : '#ffe08a'; g.fillText(s.text, x, y);
      }
      g.globalAlpha = 1;
    };
    const frame = (ts: number) => {
      raf = 0;
      const dt = last ? Math.min(50, ts - last) : 16;
      last = ts;
      load();
      step(dt);
      draw();
      // Acabada la jugada, medio segundo más para que se frenen y se deja de gastar batería.
      idle = W.ended && W.key === props.current.poss ? idle + dt : 0;
      if (idle < 900) raf = requestAnimationFrame(frame); else { idle = 0; last = 0; }
    };
    wake.current = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
    wake.current();
    const onR = () => wake.current();
    window.addEventListener('resize', onR);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onR); wake.current = () => {}; };
  }, []);
  useEffect(() => { wake.current(); }, [p.poss, p.detail]);
  return <canvas ref={cv} className="flowcourt" role="img" aria-label="El partido en la pista, con chapas" />;
}
