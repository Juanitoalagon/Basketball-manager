/** v0.38: la defensa en Táctica y en directo: sistema, ritmo, intensidad y prioridad, con lo que cabe esperar de cada opción contra el rival. */
import type { ReactNode } from 'react';
import { DEF_SYS, type DefFocus, type DefLine, type DefSystem, type Defense, LINES, type Level, MARKS, type MarkMode } from '../core/engine';
import type { DefPlan } from '../core/gameplan';
import type { DefTable } from '../core/deftable';
import { useData } from './kit';
import { FOCUS, PRESSURE, SystemPicker } from './tactics';

const n1 = (x: number) => Math.abs(x).toFixed(1).replace('.', ',');
/** Puntos por partido del rival: menos (verde) es mejor para ti. */
export function Delta({ v, on }: { v: number | undefined; on?: boolean }) {
  if (v === undefined || on) return on ? <small className="muted">puesta</small> : null;
  return <small className={v <= -0.5 ? 'good' : v >= 0.5 ? 'bad' : 'muted'}>{v < -0.05 ? '−' : v > 0.05 ? '+' : ''}{n1(v)}</small>;
}
function Seg3<T extends string>({ label, value, options, delta, onPick, disabled }: { label: string; value: T; options: [T, string][]; delta?: Record<T, number>; onPick: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="seg3">
      <span className="sl">{label}</span>
      <div className="segs three">
        {options.map(([k, l]) => <button key={k} className={value === k ? 'on' : ''} aria-pressed={value === k} disabled={disabled} onClick={() => onPick(k)}>{l}{delta && value !== k ? <Delta v={delta[k]} /> : null}</button>)}
      </div>
    </div>
  );
}
export const planOfDefense = (d: Defense): DefPlan => ({ system: d.system ?? 'individual', focus: d.focus, pressure: d.pressure, special: d.special ?? null, line: d.line ?? 'media' });
/** Lo que cabe esperar de cada opción contra el rival del partido. */
export function useDefTable(gameId: number | undefined, def: Defense): DefTable | null {
  const p = planOfDefense(def);
  const { data } = useData<DefTable | null>('defTable', { gameId: gameId ?? 0, plan: { ...p, special: null } }, [gameId, p.system, p.focus, p.pressure, p.line]);
  return data;
}
type Tempo = 'atras' | 'media' | 'toda';
type Trap = 'no' | 'tmedia' | 'ttoda';
const TEMPO_OPTS: [Tempo, string][] = [['atras', LINES.atras.label], ['media', LINES.media.label], ['toda', LINES.toda.label]];
/** v0.43: la trampa dice también desde dónde se defiende: a media pista o a toda. */
const TRAP_OPTS: [Trap, string][] = [['no', 'No'], ['tmedia', 'Media pista'], ['ttoda', 'Toda la pista']];
const tempoOf = (l: DefLine): Tempo => (l === 'tmedia' ? 'media' : l === 'ttoda' ? 'toda' : l);

export function DefensePanel({ def, auto, onAuto, onChange, table, fits, disabled, autoText, shown, children }: {
  def: Defense; auto: boolean; onAuto: () => void; onChange: (x: Partial<Defense>) => void; table: DefTable | null; fits?: { key: DefSystem; fit: number }[]; disabled?: boolean; autoText: string;
  /** Lo que hay ahora en la pista si la lleva el ayudante. */ shown?: Partial<DefPlan> | null; children?: ReactNode;
}) {
  const line = (shown?.line ?? def.line ?? 'media') as DefLine;
  const trap: Trap = line === 'tmedia' || line === 'ttoda' ? line : 'no';
  const focus = (shown?.focus ?? def.focus) as DefFocus;
  const pressure = (shown?.pressure ?? def.pressure) as Level;
  return (
    <section>
      <h3>Sistema y ritmo</h3>
      <button className={`autoatk ${auto ? 'on' : ''}`} aria-pressed={auto} disabled={disabled} onClick={onAuto}>Según el rival<small>{autoText}</small></button>
      <SystemPicker<DefSystem> value={(auto ? '' : def.system ?? 'individual') as DefSystem} onChange={(v) => onChange({ system: v })} table={DEF_SYS} fits={fits} delta={auto ? undefined : table?.system} />
      <Seg3<Tempo> label="Ritmo" value={tempoOf(line)} options={TEMPO_OPTS} delta={auto || trap !== 'no' ? undefined : table?.line} disabled={disabled} onPick={(v) => onChange({ line: v })} />
      <Seg3<Trap> label="Trampas" value={trap} options={TRAP_OPTS} delta={auto || !table ? undefined : { no: table.line[tempoOf(line)], tmedia: table.line.tmedia, ttoda: table.line.ttoda }} disabled={disabled} onPick={(v) => onChange({ line: v === 'no' ? tempoOf(line) : v })} />
      <Seg3<Level> label="Intensidad" value={pressure} options={PRESSURE} delta={auto ? undefined : table?.pressure} disabled={disabled} onPick={(v) => onChange({ pressure: v })} />
      <Seg3<DefFocus> label="Prioridad" value={focus} options={FOCUS} delta={auto ? undefined : table?.focus} disabled={disabled} onPick={(v) => onChange({ focus: v })} />
      <p className="muted small">{LINES[line].hint}.</p>
      {table && !auto && <p className="muted small">Los números son puntos por partido que {table.rival} haría de más (+) o de menos (−) que con lo que tienes puesto, según las dos plantillas. No cuentan el cansancio de tus jugadores en ataque ni el día que tenga cada uno.</p>}
      {children}
    </section>
  );
}

export const MARK_KEYS: MarkMode[] = ['dos', 'trampa', 'poste', 'negar', 'caja', 'fisico', 'flotar'];
/** El marcaje especial de un rival (como mucho, dos rivales a la vez). */
export function MarkSelect({ value, delta, disabled, onPick }: { value: MarkMode | null; delta?: Partial<Record<MarkMode, number>>; disabled?: boolean; onPick: (m: MarkMode | null) => void }) {
  return (
    <select className={value ? 'marked' : ''} aria-label="Marcaje especial" value={value ?? ''} disabled={disabled} onChange={(e) => onPick((e.target.value || null) as MarkMode | null)}>
      <option value="">Sin marcaje</option>
      {MARK_KEYS.map((m) => { const v = delta?.[m]; return <option key={m} value={m}>{MARKS[m].label}{v !== undefined ? ` (${v < -0.05 ? '−' : v > 0.05 ? '+' : ''}${n1(v)})` : ''}</option>; })}
    </select>
  );
}
