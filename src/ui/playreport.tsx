/** v0.36: lo que le funciona a cada equipo y a quién ataca, a partir de los pasos de cada jugada. */
import { HOW_LABEL, type PlaySummary, type VsRow, playSummary } from '../core/plays';

const ppp = (pts: number, n: number) => (pts / n).toFixed(2).replace('.', ',');
const tone = (pts: number, n: number, good: boolean) => (n < 4 ? '' : pts / n >= 1.25 ? (good ? 'good' : 'bad') : pts / n <= 0.85 ? (good ? 'bad' : 'good') : '');

/** El defensor que más conviene atacar: al menos 3 posesiones y 1,15 puntos por posesión, y en pista. */
export const bestTarget = (vs: VsRow[], court: number[]) => vs.filter((v) => v.n >= 3 && v.pts / v.n >= 1.15 && court.includes(v.id)).sort((a, b) => b.pts / b.n - a.pts / a.n || b.n - a.n)[0] ?? null;

export function HowList({ s, good = true }: { s: PlaySummary; good?: boolean }) {
  const rows = s.how.filter((h) => h.n >= 2).sort((a, b) => b.pts / b.n - a.pts / a.n);
  if (!rows.length) return <p className="muted small">Aún hay pocas jugadas.</p>;
  const max = Math.max(...rows.map((r) => r.pts / r.n), 1.4);
  return (
    <div className="howlist">
      {rows.map((h) => (
        <div key={h.key} className="howrow">
          <span className="hname">{HOW_LABEL[h.key]}</span>
          <span className="track"><i className={tone(h.pts, h.n, good)} style={{ width: `${Math.min(100, (100 * h.pts) / h.n / max)}%` }} /></span>
          <b className={tone(h.pts, h.n, good)}>{ppp(h.pts, h.n)}</b>
          <small className="muted">{h.n}</small>
        </div>
      ))}
    </div>
  );
}
export function VsList({ vs, name, good = true, max = 4, action }: { vs: VsRow[]; name: (id: number) => string; good?: boolean; max?: number; action?: (id: number) => React.ReactNode }) {
  const rows = vs.slice(0, max);
  if (!rows.length) return null;
  return (
    <ul className={`plain vslist ${action ? 'act' : ''}`}>
      {rows.map((v) => (
        <li key={v.id}><span>{name(v.id)}</span><b className={tone(v.pts, v.n, good)}>{ppp(v.pts, v.n)}</b><small className="muted">{v.n} {v.n === 1 ? 'vez' : 'veces'}</small>{action && <span>{action(v.id)}</span>}</li>
      ))}
    </ul>
  );
}
/** Resumen de un partido jugado: los dos equipos, uno debajo de otro. */
export function PlayReport({ pbp, names, shorts }: { pbp: number[][]; names: Record<number, string>; shorts: [string, string] }) {
  const S = [playSummary(pbp, 0), playSummary(pbp, 1)] as const;
  if (!S[0].how.length && !S[1].how.length) return null;
  const nm = (id: number) => names[id] ?? '¿?';
  return (
    <div className="playreport">
      {([0, 1] as const).map((k) => (
        <div key={k}>
          <h4>{shorts[k]}: de dónde salen sus puntos</h4>
          <HowList s={S[k]} />
          <div className="muted small">A quién atacan</div>
          <VsList vs={S[k].vs} name={nm} />
        </div>
      ))}
      <p className="muted small">Puntos por jugada (con sus tiros libres y segundas opciones) y cuántas veces. Atacar a alguien: jugarle uno contra uno, el bloqueo o el poste.</p>
    </div>
  );
}
