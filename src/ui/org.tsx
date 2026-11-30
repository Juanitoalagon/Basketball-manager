/** Organización del club (v0.10): cuerpo técnico, pabellón, entradas y afición. */
import { useState } from 'react';
import type * as O from '../core/organization';
import { call } from '../db/client';
import { eur } from './market';
import { Loading, Tabs, Toast, notifyChange, useData } from './kit';

type Org = ReturnType<typeof O.organization>;
const ROLES: [O.StaffRole, string, string][] = [
  ['assistant', 'Segundo entrenador', 'Más progresión en los entrenamientos (+8 % por nivel sobre 3).'],
  ['fitness', 'Preparador físico', 'Se cansan menos entre partidos y se lesionan un 8 % menos por nivel.'],
  ['doctor', 'Médico', 'Las lesiones duran un 10 % menos por nivel.'],
];

export function OrgPanel({ clubId }: { clubId: number }) {
  const { data, error, reload } = useData<Org>('organization', { clubId }, [clubId]);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  if (!data) return <Loading error={error} />;
  const run = async (op: string, args: Record<string, unknown>) => {
    const r = await call<{ ok: boolean; message: string }>(op, { clubId, ...args });
    setMsg(r);
    if (r.ok) { reload(); notifyChange(); }
  };
  const fansLabel = data.arena.fans >= 75 ? 'Entusiasmada' : data.arena.fans >= 55 ? 'Contenta' : data.arena.fans >= 40 ? 'Normal' : data.arena.fans >= 25 ? 'Descontenta' : 'Enfadada';
  return (
    <>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      <section>
        <h3>Cuerpo técnico</h3>
        {ROLES.map(([k, label, hint]) => (
          <div key={k} className="staffrow">
            <div><b>{label}</b> <span className="muted small">nivel {data.staff[k]}</span><br /><small className="muted">{hint}</small></div>
            <span className="row tight">
              <button className="sec" disabled={data.staff[k] <= 1} onClick={() => void run('setStaff', { role: k, level: data.staff[k] - 1 })} aria-label={`Rebajar ${label}`}>−</button>
              <span className="lvl">{'●'.repeat(data.staff[k])}{'○'.repeat(5 - data.staff[k])}</span>
              <button className="sec" disabled={data.staff[k] >= 5} onClick={() => void run('setStaff', { role: k, level: data.staff[k] + 1 })} aria-label={`Mejorar ${label}`}>+</button>
            </span>
          </div>
        ))}
        <p className="muted small">Con todos a nivel 3, su sueldo ya va en los gastos fijos. Cada nivel de más cuesta un 1,5 % del presupuesto al año ({data.staffCost >= 0 ? 'ahora pagas' : 'ahora ahorras'} {eur(Math.abs(data.staffCost))} al año) y fichar a alguien mejor, un 5 % por nivel ({eur(data.hireFee)}) de la caja.</p>
      </section>
      <section>
        <h3>Pabellón y afición</h3>
        <div className="kvgrid small">
          <span>Pabellón</span><b>nivel {data.arena.arena} de 5</b>
          <span>Afición</span><b>{fansLabel} ({Math.round(data.arena.fans)})</b>
          <span>Taquilla esta temporada</span><b>{eur(data.gate)}</b>
        </div>
        <div className="slot"><span className="sl">Entradas</span>
          <Tabs<O.Ticket> small value={data.arena.ticket} onChange={(t) => void run('setTicket', { ticket: t })} options={[['auto', 'Automático'], ['bajo', 'Baratas'], ['normal', 'Normales'], ['alto', 'Caras']]} />
        </div>
        <p className="muted small">Baratas: más gente y la afición contenta. Caras: más dinero por entrada pero menos público y la afición se enfada poco a poco. Automático: caras si se llena, baratas si está medio vacío. La afición sube con las victorias y da algo más de ventaja en casa.</p>
        {data.arenaCost !== null && (
          <div className="row"><button className="sec" disabled={data.cash < data.arenaCost} onClick={() => void run('expandArena', {})}>Ampliar pabellón ({eur(data.arenaCost)})</button></div>
        )}
        <p className="muted small">Cada nivel de pabellón sube la taquilla un 15 %.</p>
      </section>
    </>
  );
}
