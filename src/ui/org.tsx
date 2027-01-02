/** Organización del club (v0.10): cuerpo técnico, pabellón, entradas y afición. */
import { useState } from 'react';
import type * as O from '../core/organization';
import { call } from '../db/client';
import { eur } from './market';
import { Loading, type Nav, Tabs, Toast, notifyChange, useData } from './kit';

type Org = ReturnType<typeof O.organization>;
const ROLES: [O.StaffRole, string, string][] = [
  ['fitness', 'Preparador físico', 'Se cansan menos entre partidos y se lesionan un 8 % menos por nivel.'],
  ['doctor', 'Médico', 'Las lesiones duran un 10 % menos por nivel.'],
];

export function OrgPanel({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<Org>('organization', { clubId }, [clubId]);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  if (!data) return <Loading error={error} />;
  const run = async (op: string, args: Record<string, unknown>) => {
    const r = await call<{ ok: boolean; message: string }>(op, { clubId, ...args });
    setMsg(r);
    if (r.ok) { reload(); notifyChange(); }
  };
  const o = data.outlook;
  const fansLabel = data.arena.fans >= 75 ? 'Entusiasmada' : data.arena.fans >= 55 ? 'Contenta' : data.arena.fans >= 40 ? 'Normal' : data.arena.fans >= 25 ? 'Descontenta' : 'Enfadada';
  return (
    <>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      <section>
        <h3>Cuerpo técnico</h3>
        {data.coach && (
          <div className="staffrow">
            <div><b>{data.coach.name}</b> <span className="muted small">entrenador · media {data.coach.ovr}</span><br /><small className="muted">{eur(data.coach.salary)} al año hasta {data.coach.until !== null ? data.coach.until + 1 : '—'}{data.coach.young ? ` · ${data.coach.young} en la cantera` : ''}</small></div>
            <button className="sec" onClick={() => nav.tab?.('market', ['market.view', 'entrenadores'])}>Banquillo</button>
          </div>
        )}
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
        <p className="muted small">Con el preparador y el médico a nivel 3, su sueldo ya va en los gastos fijos. Cada nivel de más cuesta un 1,5 % del presupuesto al año ({data.staffCost >= 0 ? 'ahora pagas' : 'ahora ahorras'} {eur(Math.abs(data.staffCost))} al año) y fichar a alguien mejor, un 5 % por nivel ({eur(data.hireFee)}) de la caja. Si bajas de nivel a alguien que subiste esta misma temporada, te devuelven lo que pagaste por ese nivel.</p>
      </section>
      <section>
        <h3>Pabellón y afición</h3>
        <label className="chk small"><input type="checkbox" checked={data.auto} onChange={(e) => void run('setArenaAuto', { on: e.target.checked })} /><span><b>Gestión automática</b>: el club pone los precios y hace obras cuando se pagan solas en pocas temporadas</span></label>
        <p className="muted small">El ánimo de la afición sube con las victorias y los ídolos, y baja con las derrotas, las entradas caras y si vendes a un ídolo que aún era importante (no si ya apenas jugaba o pedía salir). Con la afición contenta va más gente al pabellón y la taquilla sube. Ídolo: 3 temporadas o más en el club y 18 minutos o más por partido; tira más en marketing (+12 de tirón).</p>
        <div className="kvgrid small">
          <span>Pabellón</span><b>nivel {data.arena.arena} de 5 · unas {data.seats.toLocaleString('es-ES')} plazas</b>
          <span>Palcos y servicios</span><b>nivel {data.arena.vip} de 3</b>
          <span>Afición</span><b>{fansLabel} ({Math.round(data.arena.fans)})</b>
          <span>Ídolos de la afición</span><b>{data.idols.length ? data.idols.map((x) => `${x.name} (${x.seasons} temp.)`).join(' · ') : <span className="muted">ninguno aún</span>}</b>
          {o && <><span>Demanda de entradas</span><b className={o.demand > o.capacity ? 'warn' : ''}>{Math.round((o.demand / o.capacity) * 100)} % del aforo{o.demand > o.capacity ? ' · te quedas sin entradas' : ''}</b></>}
          {o && <><span>Taquilla por partido en casa</span><b>{eur(o.gate)} <small className="muted">(entradas {o.ticket === 'alto' ? 'caras' : o.ticket === 'bajo' ? 'baratas' : 'normales'})</small></b></>}
          <span>Taquilla esta temporada</span><b>{eur(data.gate)}</b>
        </div>
        {!data.auto && (
          <div className="slot"><span className="sl">Entradas</span>
            <Tabs<O.Ticket> small value={data.arena.ticket} onChange={(t) => void run('setTicket', { ticket: t })} options={[['auto', 'Automático'], ['bajo', 'Baratas'], ['normal', 'Normales'], ['alto', 'Caras']]} />
          </div>
        )}
        <p className="muted small">Baratas: más gente y la afición contenta. Caras: más dinero por entrada, menos público y la afición se enfada poco a poco. Automático: el precio que más recauda con la demanda y el aforo que tienes. La afición sube con las victorias y da algo más de ventaja en casa.</p>
        <h4>Obras</h4>
        {data.arenaCost !== null && o?.expand && (
          <div className="staffrow">
            <div><b>Ampliar el pabellón</b> <span className="muted small">{eur(data.arenaCost)}</span><br /><small className="muted">{o.expand.gain > 0 ? `Unos ${eur(o.expand.gain)} más al año: se paga en ${o.expand.payback!.toFixed(1).replace('.', ',')} temporadas.` : 'Ahora no te daría nada: no llenas el pabellón que tienes.'}</small></div>
            {!data.auto && <button className="sec" disabled={data.cash < data.arenaCost} onClick={() => void run('expandArena', {})}>Ampliar</button>}
          </div>
        )}
        {data.vipCost !== null && o?.vip && (
          <div className="staffrow">
            <div><b>Palcos y servicios</b> <span className="muted small">{eur(data.vipCost)}</span><br /><small className="muted">Cada entrada deja un 6 % más: unos {eur(o.vip.gain)} al año{o.vip.payback !== null ? `, se paga en ${o.vip.payback.toFixed(1).replace('.', ',')} temporadas` : ''}.</small></div>
            {!data.auto && <button className="sec" disabled={data.cash < data.vipCost} onClick={() => void run('upgradeVip', {})}>Mejorar</button>}
          </div>
        )}
        <p className="muted small">{data.auto ? 'Con la gestión automática, al acabar cada temporada el club amplía si se paga en 6 temporadas o menos (palcos, en 5) y tiene en caja vez y media lo que cuesta.' : 'Ampliar solo da dinero si te quedas sin entradas; los palcos suben lo que deja cada entrada.'}</p>
      </section>
    </>
  );
}
