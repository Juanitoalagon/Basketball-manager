/**
 * v0.38: el ataque durante el partido. Un solo plan del segundo entrenador (por dónde, con quién y contra quién), cómo va el que llevas y,
 * plegado, las piezas sueltas por si quieres montarlo a mano.
 */
import { useCoachName } from './coachname';
import { useEffect, useRef, useState } from 'react';
import type { AtkSet } from '../core/attackplan';
import { call } from '../db/client';

export interface AttackNow { kind: 'cambiar' | 'seguir' | 'nada'; why: 'mejor' | 'falla' | 'falta' | null; set: AtkSet | null; gain: number; title: string | null; lines: string[]; now: string | null }
export const FREE_SET: AtkSet = { attack: 'auto', focus: null, focus2: null, spacing: 'auto', shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' } };
export const isFree = (s: AtkSet) => (s.attack === 'auto' || s.attack === 'libre') && !s.focus && !s.focus2 && s.spacing === 'auto' && Object.values(s.shot).every((v) => v === 'normal');
const c2 = (x: number) => x.toFixed(2).replace('.', ',');
const c1 = (x: number) => x.toFixed(1).replace('.', ',');

/** Pregunta al segundo cada pocas jugadas (y al parar), sin que la tarjeta parpadee mientras contesta. */
export function useAttackNow(args: Record<string, unknown> | null, tick: string): AttackNow | null {
  const [v, setV] = useState<AttackNow | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    if (!args) { setV(null); return; }
    const id = ++seq.current;
    void call<AttackNow | null>('attackNow', args).then((r) => { if (id === seq.current) setV(r); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
  return v;
}

export function AttackCard({ v, set, run, auto, full, disabled, onSet, onAuto, onLater }: {
  v: AttackNow | null; set: AtkSet; /** Ataques y puntos con el plan de ahora, y lo que sacabais antes. */ run: { n: number; pts: number; avg: number }; auto: boolean;
  /** En la pestaña Táctica sale siempre; en Jugada, solo si hay algo que cambiar. */ full: boolean; disabled: boolean; onSet: (s: AtkSet) => void; onAuto: (on: boolean) => void; onLater: () => void;
}) {
  const free = isFree(set);
  const co = useCoachName();
  if (!full && (auto || !v || v.kind !== 'cambiar')) return null;
  const how = run.n >= 3 ? `${run.n} ataques, ${c2(run.pts / run.n)} puntos por ataque${run.avg ? ` (antes, ${c2(run.avg)})` : ''}` : 'recién puesto';
  return (
    <section className="report atkplan">
      <h3>Plan de ataque</h3>
      {full && <button className={`autoatk ${auto ? 'on' : ''}`} aria-pressed={auto} disabled={disabled} onClick={() => onAuto(!auto)}>Que lo lleve {co.short}<small>{auto ? `Ahora: ${free ? 'cada uno lee el partido' : v?.now ?? 'plan propio'}. Lo repasa en cada cuarto y tiempo muerto` : 'Lo repasa en cada cuarto y tiempo muerto; si tocas algo a mano, vuelves a mandar tú'}</small></button>}
      {!auto && !free && <p className="small"><b>En marcha: {v?.now ?? 'plan a mano'}.</b> <span className="muted">{how[0]!.toUpperCase() + how.slice(1)}.</span> <button className="link" disabled={disabled} onClick={() => onSet(FREE_SET)}>Quitarlo</button></p>}
      {!auto && v && (v.kind === 'cambiar' ? (v.set ? (
        <div className="idea">
          <p><span className="muted small">{free ? `${co.Short} propone` : v.why === 'falla' ? `No está dando. ${co.Short} cambiaría a` : v.why === 'falta' ? `Te falta gente de ese plan en pista. ${co.Short} pasaría a` : `${co.Short} cambiaría a`}</span><br /><b>{v.title}</b></p>
          {v.lines.length > 0 && <ul className="plain small">{v.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
          <div className="row tight"><button disabled={disabled} onClick={() => onSet(v.set!)}>Hacerlo</button><button className="sec" onClick={onLater}>Ahora no</button>{v.gain >= 0.3 && <span className="muted small">unos {c1(v.gain)} puntos por partido</span>}</div>
        </div>
      ) : (
        <div className="idea"><p>No está dando: {co.short} lo quitaría y que cada uno lea el partido.</p><div className="row tight"><button disabled={disabled} onClick={() => onSet(FREE_SET)}>Quitarlo</button><button className="sec" onClick={onLater}>Ahora no</button></div></div>
      )) : full && <p className="muted small">{v.kind === 'seguir' ? `${co.Short} seguiría así: de momento nada lo mejora con claridad.` : 'Sin una ventaja clara todavía: que cada uno lea el partido.'}</p>)}
    </section>
  );
}
