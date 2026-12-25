/**
 * v0.37: la jugada en la pista. Media pista con chapas: los que atacan con su nombre, el defensor que tiene que decidir con una
 * interrogación y, en verde, lo que mete el que se queda solo. Se ve seguida o paso a paso.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { COURT, CORNER_Y } from '../core/court';
import { type Frame, type PlayFrames, framesOf } from '../core/playframes';

/** Un poco de perspectiva: lo de abajo (lejos del aro) se ve más grande. */
const K = (y: number) => 0.8 + 0.2 * Math.max(0, Math.min(1, (y + 16) / 111));
const PX = (x: number, y: number) => 80 + x * K(y) * 0.98;
const PY = (y: number) => 15 + (y + 16) * (0.72 + 0.09 * Math.max(0, Math.min(1, (y + 16) / 111)));
const path = (pts: [number, number][], close = false) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${PX(x, y).toFixed(1)} ${PY(y).toFixed(1)}`).join('') + (close ? 'Z' : '');
const arc = (r: number, a0: number, a1: number, cy = 0, n = 40): [number, number][] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [r * Math.sin(a), cy + r * Math.cos(a)]; });
const YM = 96;
const W3 = Math.asin(COURT.corner / COURT.three);
const LINES = {
  floor: path([[-COURT.halfWidth, -16], [COURT.halfWidth, -16], [COURT.halfWidth, YM], [-COURT.halfWidth, YM]], true),
  lane: path([[-COURT.laneHalf, -16], [COURT.laneHalf, -16], [COURT.laneHalf, COURT.ftLineY], [-COURT.laneHalf, COURT.ftLineY]], true),
  three: path([[-COURT.corner, -16], [-COURT.corner, CORNER_Y], ...arc(COURT.three, -W3, W3), [COURT.corner, CORNER_Y], [COURT.corner, -16]]),
  ft: path(arc(18, -Math.PI / 2, Math.PI / 2, COURT.ftLineY)),
  ra: path(arc(COURT.rim, -Math.PI / 2, Math.PI / 2)),
};
const tone = (l: { pct: number; three: boolean }) => (l.three ? (l.pct >= 38 ? 'g' : l.pct >= 32 ? 'm' : 'b') : l.pct >= 55 ? 'g' : l.pct >= 42 ? 'm' : 'b');

export function hasPlay(e: number[]): boolean { return framesOf(e, () => '') !== null; }

type Look = { name: (id: number) => string; num: (id: number) => string; colors: [string, string]; autoplay?: boolean; speed?: number; onEnd?: () => void; /** Sin los botones de paso a paso (y sin el texto, con `mute`). */ bare?: boolean; mute?: boolean };
/** Una jugada del relato de un partido. */
export function PlayCourt({ e, ...look }: { e: number[] } & Look) {
  const play = useMemo(() => framesOf(e, look.name), [e]); // eslint-disable-line react-hooks/exhaustive-deps
  return play ? <FramesCourt play={play} {...look} /> : null;
}
/** Las viñetas de una jugada, animadas. */
export function FramesCourt({ play, name, num, colors, autoplay = true, speed = 1, onEnd, bare = false, mute = false }: { play: PlayFrames } & Look) {
  const [i, setI] = useState(0);
  const [run, setRun] = useState(autoplay);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => { setI(0); setRun(autoplay); }, [play, autoplay]);
  const last = play.frames.length - 1;
  useEffect(() => {
    if (!run) return;
    if (i >= last) { setRun(false); endRef.current?.(); return; }
    const f = play.frames[i]!;
    const ms = (i === 0 ? 700 : f.mark?.kind === '?' ? 1250 : f.end ? 900 : 1050) / speed;
    const t = setTimeout(() => setI((x) => Math.min(last, x + 1)), ms);
    return () => clearTimeout(t);
  }, [run, i, last, play, speed]);
  const f: Frame = play.frames[Math.min(i, last)]!;
  const at = (id: number): [number, number] => { const p = f.pos[id] ?? [0, 60]; return [PX(p[0], p[1]), PY(p[1])]; };
  const ball: [number, number] = typeof f.ball === 'number' ? (() => { const [x, y] = at(f.ball); return [x + 4.6, y + 3.4]; })() : [PX(f.ball[0], f.ball[1]), f.ball[1] === 0 && f.ball[0] === 0 ? 14 : PY(f.ball[1])];
  const order = [...play.def, ...play.att].sort((a, b) => (f.pos[a]?.[1] ?? 0) - (f.pos[b]?.[1] ?? 0));
  const tr = { transition: `transform ${Math.round(620 / speed)}ms cubic-bezier(.35,.1,.3,1)` };
  return (
    <div className="pcourt">
      <svg viewBox="0 0 160 112" role="img" aria-label={f.say}>
        <path d={LINES.floor} className="pc-floor" />
        <path d={LINES.lane} className="pc-lane" />
        <path d={LINES.three} className="pc-line" /><path d={LINES.ft} className="pc-line" /><path d={LINES.ra} className="pc-line" />
        <rect x="69" y="1.5" width="22" height="11" rx="1" className="pc-board" /><circle cx="80" cy="14" r="3" className="pc-hoop" />
        {order.map((id) => {
          const isA = play.att.includes(id);
          const [x, y] = at(id);
          const hot = f.who.includes(id);
          return (
            <g key={id} style={{ transform: `translate(${x}px, ${y}px)`, ...tr }} className={`pc-p ${isA ? 'a' : 'd'} ${hot ? 'hot' : ''}`}>
              <ellipse cx="0" cy="4.6" rx="4.6" ry="1.5" className="pc-sh" />
              <circle r={isA ? 5 : 4.3} fill={isA ? colors[0] : 'var(--pc-def)'} stroke={isA ? '#fff' : colors[1]} strokeWidth={isA ? 0.9 : 1.1} />
              <text y="1.7" textAnchor="middle" className="pc-num">{num(id)}</text>
            </g>
          );
        })}
        {/* Los nombres, por encima de todas las chapas. */}
        {play.att.map((id) => {
          const [x, y] = at(id);
          const t = name(id).toUpperCase().slice(0, 12);
          const w = Math.max(12, t.length * 3.05 + 4);
          const cx = Math.max(w / 2 + 1, Math.min(159 - w / 2, x));
          const l = f.looks.find((k) => k.id === id);
          // Si debajo hay otro compañero, el porcentaje va encima para no taparlo.
          const up = !!l && f.mark?.id !== id && play.att.some((o) => { const [ox, oy] = at(o); return o !== id && Math.abs(ox - x) < 17 && oy > y + 5 && oy < y + 25; });
          return (
            <g key={`n${id}`} style={{ transform: `translate(${cx}px, ${y}px)`, ...tr }}>
              <rect x={-w / 2} y="6.4" width={w} height="5.8" rx="1.3" className={`pc-tag ${f.who.includes(id) ? 'hot' : ''}`} />
              <text y="10.7" textAnchor="middle" className="pc-name">{t}</text>
              {l && (
                <g className={`pc-look ${tone(l)}`}>
                  <rect x="-11" y={up ? -13.4 : 12.8} width="22" height="7.4" rx="1.5" />
                  <text y={up ? -8 : 18.2} textAnchor="middle">{l.pct} %</text>
                </g>
              )}
            </g>
          );
        })}
        {f.mark && (() => {
          const [x, y] = at(f.mark.id);
          return (
            <g key={`m${i}`} style={{ transform: `translate(${x}px, ${y}px)` }} className={`pc-mark ${f.mark.kind === '?' ? 'q' : 'x'}`}>
              <circle cy="-9.2" r="4.4" /><text y="-7.2" textAnchor="middle">{f.mark.kind}</text>
            </g>
          );
        })()}
        <g style={{ transform: `translate(${ball[0]}px, ${ball[1]}px)`, transition: `transform ${Math.round((f.end ? 480 : 420) / speed)}ms ease-in-out` }}><circle r="2.1" className="pc-ball" /></g>
        {f.end && <text x="80" y={play.att.some((id) => { const [ox, oy] = at(id); return Math.abs(ox - 80) < 30 && oy > 74; }) ? 64 : 92} textAnchor="middle" className={`pc-end ${f.end === 'made' ? 'ok' : ''}`}>{f.end === 'made' ? `+${f.pts}` : f.end === 'block' ? 'TAPÓN' : f.end === 'tov' ? 'PÉRDIDA' : 'FALLA'}</text>}
      </svg>
      {!mute && <p className="pc-say" aria-live="polite">{f.say}</p>}
      {!bare && <div className="pc-ctl">
        <button className="sec" disabled={i === 0} onClick={() => { setRun(false); setI(i - 1); }} aria-label="Paso anterior">◀</button>
        <button className="sec" onClick={() => { if (i >= last) { setI(0); setRun(true); } else setRun(!run); }}>{i >= last ? 'Repetir' : run ? 'Pausa' : 'Seguir'}</button>
        <button className="sec" disabled={i >= last} onClick={() => { setRun(false); setI(i + 1); }} aria-label="Paso siguiente">▶</button>
        <span className="pc-dots" aria-hidden="true">{play.frames.map((x, k) => <i key={k} className={`${k === i ? 'on' : k < i ? 'past' : ''} ${x.mark?.kind === '?' ? 'q' : ''}`} />)}</span>
      </div>}
    </div>
  );
}
