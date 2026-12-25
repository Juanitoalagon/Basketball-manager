/** v0.35 «Mi jugador»: jugar los momentos de un partido. Una decisión por pantalla: qué pasa, quién te defiende y qué haces. */
import { useEffect, useMemo, useState } from 'react';
import type { Court } from '../core/mycourt';
import { asPlay } from '../core/mycourt';
import type { Frame } from '../core/playframes';
import { FramesCourt } from './playcourt';
import type { MatchReport, MatchView } from '../core/mymatch';
import { call } from '../db/client';
import { Loading } from './kit';

const read = (p: number) => (p >= 58 ? 'Muy buena' : p >= 46 ? 'Buena' : p >= 34 ? 'Justa' : 'Mala');
const Q = ['', '1.er cuarto', '2.º cuarto', '3.er cuarto', '4.º cuarto', 'Prórroga'];

/** v0.37: la jugada en la pista: quién hay a cada lado, quién duda y qué ha pasado. */
function CourtView({ court, frames, mute }: { court: Court; frames: Frame[]; mute?: boolean }) {
  const play = useMemo(() => asPlay(frames), [frames]);
  const of = (id: number) => (id > 10 ? court.def[id - 11] : court.att[id - 1]);
  return <FramesCourt play={play} bare mute={mute} name={(id) => (id === 1 ? 'Tú' : of(id)?.name ?? '')} num={(id) => of(id)?.num ?? ''} colors={['var(--accent)', '#d8452f']} />;
}

export function MatchScreen({ onEnd }: { onEnd: () => void }) {
  const [v, setV] = useState<MatchView | null>(null);
  const [res, setRes] = useState<{ ok: boolean; text: string; own: number; opp: number; court?: Court; frames?: Frame[] } | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [rep, setRep] = useState<MatchReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<MatchView | null>('careerMatch').then((x) => (x ? setV(x) : onEnd()), (e: Error) => setErr(e.message)); }, []);
  if (rep) return <End r={rep} onEnd={onEnd} />;
  if (!v) return <div className="mt"><div className="mt-b"><Loading error={err} /></div></div>;
  const L = v.home ? v.club : v.rival;
  const R = v.home ? v.rival : v.club;
  const sc = res ?? v.score;
  const [a, b] = v.home ? [sc.own, sc.opp] : [sc.opp, sc.own];
  const choose = async (i: number) => {
    setBusy(true);
    try { const court = v.moment?.court; const r = await call<{ ok: boolean; text: string; own: number; opp: number; step?: boolean; frames?: Frame[]; view: MatchView | null }>('careerMoment', { option: i }); if (r.view) setV(r.view); if (r.step) setStep(r.text); else { setStep(null); setRes({ ok: r.ok, text: r.text, own: r.own, opp: r.opp, court, frames: r.frames }); } document.querySelector('.mt')?.scrollTo(0, 0); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const end = async () => {
    setBusy(true);
    try { const r = await call<{ report: MatchReport }>('careerFinish'); setRep(r.report); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const m = v.moment;
  return (
    <div className="mt" role="dialog" aria-label={`Partido contra ${v.rival}`}>
      <div className="mt-score"><span>{L}</span><b>{a}–{b}</b><span>{R}</span><em>{m && !res ? `${Q[m.q]} · quedan ${m.clock}` : v.over ? 'Final' : `${v.comp} · jugada ${v.i} de ${v.n}`}</em></div>
      <div className="mt-en" title="Energía"><i className={v.energy < 40 ? 'low' : ''} style={{ width: `${v.energy}%` }} /></div>
      <div className="mt-b">
        {err && <p className="error">{err}</p>}
        <div className="mt-ask"><span>El entrenador pide: <b>{v.order}</b></span><span>Energía <b>{v.energy}</b></span></div>
        {res ? (
          <>
            {res.court && res.frames && <CourtView court={res.court} frames={res.frames} mute />}
            <div className={`mt-res ${res.ok ? 'ok' : 'ko'}${res.text.length > 22 ? ' long' : ''}`} aria-live="polite"><strong>{res.text}</strong><p>{v.streak >= 2 ? `Llevas ${v.streak} seguidas: estás en racha.` : v.energy < 40 ? 'Las piernas pesan: cada jugada te costará más.' : v.over ? 'Se acaba el partido.' : 'Sigue el partido.'}</p></div>
            {v.over ? <button className="next" disabled={busy} onClick={() => void end()}>{busy ? 'Guardando…' : 'Ver cómo ha quedado'}</button> : <button className="next" onClick={() => setRes(null)}>Siguiente jugada</button>}
            {v.past.length > 0 && <ul className="mt-list" style={{ marginTop: 22 }}>{[...v.past].reverse().map((m, i) => <li key={i}><i className={m.done.ok ? 'good' : 'bad'}>{m.done.ok ? '✓' : '✗'}</i><span>{m.done.label}<small>{Q[m.q]} · {m.done.text}</small></span></li>)}</ul>}
          </>
        ) : m ? (
          <>
            <h2>{step ? '¿Y ahora?' : m.title}</h2>
            {!step && <p>{m.text}</p>}
            {m.court && <CourtView court={m.court} frames={m.court.frames} mute={!step} />}
            {!step && <div className="mt-foe"><b>{v.foe.name} <span className="muted">{v.foe.pos} · {(v.foe.height / 100).toFixed(2).replace('.', ',')} · media {v.foe.ovr}</span></b><span className="muted">Fuerte</span><span className="g">{v.foe.good.join(' · ')}</span><span className="muted">Flojo</span><span className="w">{v.foe.bad.join(' · ')}</span></div>}
            <div className={`mt-opts${m.court ? ' court' : ''}`}>
              {m.opts.map((o, i) => (
                <button key={o.key} disabled={busy} onClick={() => void choose(i)}>
                  <b>{o.label}</b><small>{o.hint}</small>
                  <span className="pr"><strong>{v.reads ? `${o.p} %` : read(o.p)}</strong><small>{o.note ? o.note : o.key.startsWith('triple') ? 'vale 3' : m.kind === 'defensa' ? 'evitas 2' : o.key === 'contacto' ? '2 libres' : o.key === 'parar' || o.key === 'bloqueo' ? 'sin riesgo' : 'vale 2'} · −{o.energy}</small></span>
                </button>
              ))}
            </div>
            {!v.reads && <p className="muted small" style={{ marginTop: 10 }}>Con 50 de inteligencia de juego verás el porcentaje exacto.</p>}
            <p style={{ marginTop: 14 }}><button className="link" disabled={busy} onClick={() => void end()}>Simular lo que queda</button></p>
          </>
        ) : <button className="next" disabled={busy} onClick={() => void end()}>Ver cómo ha quedado</button>}
      </div>
    </div>
  );
}

function End({ r, onEnd }: { r: MatchReport; onEnd: () => void }) {
  const [a, b] = r.home ? [r.own, r.opp] : [r.opp, r.own];
  const was = r.was.own > r.was.opp;
  const d = (r.own - r.opp) - (r.was.own - r.was.opp);
  return (
    <div className="mt"><div className="mt-b">
      <div className="mt-end"><strong className={r.win ? 'good' : 'bad'}>{a}–{b}</strong><span>{r.win ? 'Victoria' : 'Derrota'} {r.home ? 'contra' : 'en la pista de'} {r.rival}</span></div>
      <p style={{ textAlign: 'center' }}>{was !== r.win ? (r.win ? 'Sin tus decisiones se perdía: este partido es tuyo.' : 'Se os escapa un partido que estaba ganado.') : d === 0 ? 'Tus jugadas no han movido la diferencia.' : `Tus jugadas han ${d > 0 ? 'sumado' : 'costado'} ${Math.abs(d)} ${Math.abs(d) === 1 ? 'punto' : 'puntos'} de diferencia.`}</p>
      {r.line && <div className="kpis" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>{([['PTS', r.line.pts], ['REB', r.line.reb], ['AST', r.line.ast], ['MIN', r.line.min], ['NOTA', r.line.grade === null ? '—' : String(r.line.grade).replace('.', ',')]] as const).map(([k, x]) => <div key={k}><div className="kv">{x}</div><div className="kk">{k}</div></div>)}</div>}
      <p className={r.order.ok ? 'good' : 'warn'} style={{ marginTop: 12 }}>{r.order.ok ? 'Has seguido el plan' : 'No has seguido el plan'}: {r.order.text.toLowerCase()}. Confianza {r.trust > 0 ? '+' : '−'}{String(Math.abs(r.trust)).replace('.', ',')}.</p>
      {r.learn.length > 0 && <><h3>Lo que has mejorado jugando</h3><div className="lrn">{r.learn.map((l) => <div key={l.label}><span>{l.label}{l.up ? <b className="good"> sube a {l.now}</b> : ''}</span>{!l.up && <div className="pbar" title={`${l.now} % para subir un punto`}><i style={{ width: `${l.now}%` }} /></div>}</div>)}</div></>}
      {r.moments.length > 0 && <><h3>Tus jugadas</h3><ul className="mt-list">{r.moments.map((m, i) => <li key={i}><i className={m.ok ? 'good' : 'bad'}>{m.ok ? '✓' : '✗'}</i><span>{m.label}<small>{m.text}</small></span></li>)}</ul></>}
      <button className="next" onClick={onEnd}>Seguir</button>
    </div></div>
  );
}
