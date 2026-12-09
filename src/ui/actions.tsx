/**
 * Acciones de ataque (v0.15): qué hace cada jugador cuando el balón acaba en sus manos.
 * Tres preferencias en orden (o automáticas), con lo que le encaja cada una, y lo que le han dado esta temporada.
 * El peso de cada una cambia en cada posesión según el partido (ver core/actions.ts y el motor).
 */
import { useState } from 'react';
import { ACTIONS, ACTION_KEYS, type ActionKey } from '../core/actions';
import { call } from '../db/client';
import { Loading, type Nav, shortName, useData } from './kit';

interface PA {
  fit: Record<ActionKey, number>;
  auto: ActionKey[];
  chosen: (ActionKey | null)[];
  effective: ActionKey[];
  stats: { action: ActionKey; uses: number; pts: number }[];
  mine: boolean;
}
const ORD = ['1.ª', '2.ª', '3.ª'];
const fitClass = (v: number) => (v >= 75 ? 'a4' : v >= 65 ? 'a3' : v >= 50 ? 'a2' : v >= 35 ? 'a1' : 'a0');

/** Las tres acciones de un jugador; si es tuyo, se cambian con desplegables. */
export function ActionsEditor({ id, compact = false, onSaved }: { id: number; compact?: boolean; onSaved?: () => void }) {
  const { data, error, reload } = useData<PA>('playerActions', { id }, [id]);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;
  const set = async (i: number, v: string) => {
    const next = [...data.chosen];
    next[i] = (v || null) as ActionKey | null;
    // Sin repetir: si ya estaba en otro hueco, ese hueco vuelve a automático.
    if (next[i]) next.forEach((x, j) => { if (j !== i && x === next[i]) next[j] = null; });
    await call('setActions', { id, acts: next });
    setMsg('Guardado: se nota desde la próxima posesión que juegue.');
    reload();
    onSaved?.();
  };
  const sorted = [...ACTION_KEYS].sort((a, b) => data.fit[b] - data.fit[a]);
  const total = data.stats.reduce((a, s) => a + s.uses, 0);
  return (
    <div className="acts">
      {!compact && <p className="muted small">Lo que busca cuando el balón acaba en sus manos, en orden de preferencia. No es un reparto fijo: en cada posesión pesa lo bien que se le da, sus deslizadores, quién le defiende, la defensa y el sistema, quién está en pista, el momento del partido y lo que está funcionando.</p>}
      {[0, 1, 2].map((i) => {
        const eff = data.effective[i]!;
        return (
          <div key={i} className="slot actslot">
            <span className="sl">{ORD[i]}</span>
            {data.mine ? (
              <select aria-label={`${ORD[i]} acción`} value={data.chosen[i] ?? ''} onChange={(e) => void set(i, e.target.value)}>
                <option value="">{data.chosen[i] ? 'Automático' : `Automático (${ACTIONS[eff].label})`}</option>
                {sorted.map((k) => <option key={k} value={k}>{ACTIONS[k].label} · encaja {data.fit[k]}</option>)}
              </select>
            ) : <span>{ACTIONS[eff].label}</span>}
            <span className={`fitb ${fitClass(data.fit[eff])}`} title="Lo bien que se le da (0-99)">{data.fit[eff]}</span>
          </div>
        );
      })}
      {!compact && (
        <ul className="plain small acthints">
          {data.effective.map((k) => <li key={k}><b>{ACTIONS[k].label}:</b> <span className="muted">{ACTIONS[k].hint}. Cuenta: {ACTIONS[k].uses}.</span></li>)}
        </ul>
      )}
      {msg && <p className="small good">{msg}</p>}
      {!compact && (
        <>
          <h4>Esta temporada</h4>
          {data.stats.length ? (
            <table className="tbl small">
              <thead><tr><th>Acción</th><th className="num">Usos</th><th className="num">%</th><th className="num">Puntos por uso</th></tr></thead>
              <tbody>
                {data.stats.map((s) => (
                  <tr key={s.action}>
                    <td>{ACTIONS[s.action]?.label ?? s.action}</td>
                    <td className="num">{s.uses}</td>
                    <td className="num">{Math.round((100 * s.uses) / Math.max(1, total))}</td>
                    <td className={`num ${s.pts / s.uses >= 1.05 ? 'good' : s.pts / s.uses < 0.85 ? 'warn' : ''}`}>{(s.pts / s.uses).toFixed(2).replace('.', ',')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted small">Todavía no ha jugado acciones esta temporada.</p>}
          <p className="muted small">Un uso es una jugada suya que acaba en tiro (o en tiros libres), y también los pases que dan canasta a otro desde su acción (penetrar y doblar, pick and roll, poste). Más de 1 punto por uso es bueno.</p>
        </>
      )}
    </div>
  );
}

interface TA { id: number; name: string; pos1: string; pos2: string | null; ovr: number; effective: ActionKey[]; chosen: (ActionKey | null)[]; sys: number[] }

/** «Qué hace cada uno en ataque»: una línea por jugador; tocando, se cambian sus acciones. */
export function TeamActions({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<TA[]>('teamActions', { clubId }, [clubId]);
  const [open, setOpen] = useState<number | null>(null);
  if (!data) return <Loading error={error} />;
  return (
    <ul className="plain teamacts">
      {data.map((p) => (
        <li key={p.id}>
          <div className="ta-top">
            <span className="tap" onClick={() => nav.player(p.id)}><b>{shortName(p.name)}</b> <small className="muted">{p.pos1}{p.pos2 ? `/${p.pos2}` : ''} · {p.ovr}</small></span>
            <button className="sec small" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Cerrar' : 'Cambiar'}</button>
          </div>
          <div className="ta-acts small">
            {p.effective.map((k, i) => <span key={k} className={`chip ${p.sys[i] === 1 ? 'sysfit' : p.sys[i] === -1 ? 'sysbad' : ''}`} title={`${p.chosen[i] ? 'Elegida por ti' : 'Automática'}${p.sys[i] === 1 ? ' · encaja con tu sistema' : p.sys[i] === -1 ? ' · tu sistema la frena' : ''}`}>{p.chosen[i] ? '✎ ' : ''}{ACTIONS[k].label}</span>)}
          </div>
          {open === p.id && <ActionsEditor id={p.id} compact onSaved={reload} />}
        </li>
      ))}
    </ul>
  );
}
