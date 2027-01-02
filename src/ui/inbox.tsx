/** Bandeja de entrada y estado del club (directiva, química) en la portada. */
import { chemPoints } from '../core/engine';
import { useState } from 'react';
import type * as Q from '../core/queries';
import { call } from '../db/client';
import { Linked, Loading, type Nav, plain, notifyChange, useChangeTick, useData, useEntities, useSticky } from './kit';
import { fmtDate } from './screens';

type Inbox = ReturnType<typeof Q.inbox> & { agents?: boolean };
/** v0.33: categoría escrita (y su color) en vez de un icono. */
const CAT: Record<string, [string, string]> = {
  oferta: ['Oferta', 'info'], lesion: ['Médico', 'bad'], alta: ['Médico', 'good'], moral: ['Vestuario', 'warn'], directiva: ['Directiva', 'info'], ayudante: ['Entrenador', ''], contrato: ['Contrato', 'info'],
  cesion: ['Cesión', ''], premio: ['Premio', 'good'], fichaje: ['Fichaje', 'info'], venta: ['Venta', 'info'], cantera: ['Cantera', ''], cambio: ['Cambio', ''], peticion: ['Petición', 'warn'], agente: ['Agente', 'info'], forma: ['Forma', 'warn'], finanzas: ['Finanzas', 'info'], club: ['Club', ''], competicion: ['Competición', ''], retirada: ['Retirada', ''], renovacion: ['Renovación', 'info'], rescision: ['Rescisión', ''], temporal: ['Fichaje', 'info'], prensa: ['Prensa', ''], cronica: ['Crónica', ''],
  // v0.37: lo que antes iba todo como «Club».
  seleccion: ['Selecciones', 'info'], entrenamiento: ['Entreno', 'good'], pasaporte: ['Pasaporte', ''], aficion: ['Afición', 'warn'],
};

export function InboxPanel({ clubId, nav }: { clubId: number; nav: Nav }) {
  const tick = useChangeTick();
  const { data, error, reload } = useData<Inbox>('inbox', { clubId }, [clubId, tick]);
  const [all, setAll] = useSticky('inbox.all', false);
  const [, setBusy] = useState(false);
  const [open1, setOpen1] = useState<number | null>(null);
  const rows = (data ? (all ? data.rows : data.rows.slice(0, 6)) : []).map((r) => ({ ...r, text: r.id === open1 && r.full ? plain(r.full) : plain(r.text) }));
  const ents = useEntities(rows.map((r) => r.text));
  if (!data) return <Loading error={error} />;
  const open = async (r: Inbox['rows'][number]) => {
    if (!r.read) {
      setBusy(true);
      await call('markRead', { clubId, ids: r.ids });
      setBusy(false);
      reload();
    }
    if ((r.action?.type === 'player' || r.action?.type === 'request') && r.action.id) nav.player(r.action.id);
    else if (r.player_id) nav.player(r.player_id);
    else if (r.full) setOpen1(open1 === r.id ? null : r.id);
  };
  return (
    <section className="inbox">
      <h3>
        Bandeja de entrada {data.unread > 0 && <span className="badge">{data.unread}</span>}
      </h3>
      {/* v0.37: los dos botones, arriba y juntos. */}
      {(data.rows.length > 6 || data.unread > 0) && (
        <div className="row inbar">
          {data.rows.length > 6 && <button className="sec" onClick={() => setAll(!all)}>{all ? 'Ver menos' : `Ver todo (${data.rows.length})`}</button>}
          {data.unread > 0 && <button className="sec" onClick={async () => { await call('markRead', { clubId }); reload(); }}>Marcar todo como leído</button>}
        </div>
      )}
      {data.rows.length === 0 && <p className="muted">Aquí llegarán las ofertas, los informes de tu entrenador, la directiva, las lesiones y los contratos.</p>}
      <ul className="plain">
        {rows.map((r) => (
          <li key={r.id} className={`msg ${r.read ? '' : 'unread'} ${r.action || r.player_id || r.full ? 'tap' : ''}`} onClick={() => void open(r)}>
            <span className={`cat ${CAT[r.kind]?.[1] ?? ''}`}>{CAT[r.kind]?.[0] ?? 'Club'}<small className="muted">{r.date ? fmtDate(r.date) : ''}</small></span>
            <span className="tx"><Linked text={r.text} ents={ents?.[rows.indexOf(r)]} nav={nav} />
              {r.full && <button className="more" aria-label={r.id === open1 ? 'En corto' : 'Mensaje entero'} onClick={(e) => { e.stopPropagation(); setOpen1(r.id === open1 ? null : r.id); }}>{r.id === open1 ? 'menos' : 'más'}</button>}</span>
          </li>
        ))}
      </ul>
      {data.rows.length > 6 && all && <div className="row"><button className="sec" onClick={() => setAll(false)}>Ver menos</button></div>}
      {data.agents !== undefined && (
        <label className="chk small"><input type="checkbox" checked={data.agents} onChange={async (e) => { await call('setAgents', { on: e.target.checked }); reload(); }} /><span>Que los agentes me ofrezcan jugadores que acaban contrato y te puedes permitir (como mucho uno cada 12 días)</span></label>
      )}
    </section>
  );
}

/** v0.43: lo que da la química, en puntos por partido. */
export const ptsOf = (c: number): string => { const x = chemPoints(c); return Math.abs(x) < 0.05 ? 'ni suma ni resta' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1).replace('.', ',')} puntos por partido`; };
type Board = { confidence: number; chemistry: number; cash: number; budget: number; payroll: number; objective: { target: string; result: string | null } | null; last: { target: string; result: string | null } | null };
export function BoardCard({ clubId }: { clubId: number }) {
  const tick = useChangeTick();
  const { data } = useData<Board>('board', { clubId }, [clubId, tick]);
  if (!data) return null;
  const meter = (v: number) => <span className="meter"><i style={{ width: `${Math.max(3, Math.min(100, v))}%` }} className={v >= 60 ? 'g' : v >= 40 ? 'm' : 'b'} /></span>;
  return (
    <section className="board">
      <div><small>Objetivo de la directiva</small><b>{data.objective?.target ?? '—'}</b>{data.objective?.result && <span className={data.objective.result === 'fallado' ? 'bad' : 'good'}> · {data.objective.result}</span>}</div>
      <div className="two">
        <div><small>Confianza de la directiva</small>{meter(data.confidence)}<span className="small">{Math.round(data.confidence)}</span></div>
        <div><small>Química del equipo</small>{meter(data.chemistry)}<span className="small">{Math.round(data.chemistry)} · {ptsOf(data.chemistry)}</span></div>
      </div>
      <p className="muted small">Cumplir el objetivo sube el presupuesto de la próxima temporada (+5 %, o +12 % si lo superas); fallarlo lo recorta un 8 %. Nunca te despiden. La química sube si mantienes el bloque, con la moral alta y según avanza la temporada.</p>
    </section>
  );
}

type Promise0 = { kind: string; minutes: number; strikes: number; broken: number; season: number } | null;
/** Jugador que pide salir, transferible o con una promesa: estado y qué puede hacer el entrenador. */
export function RequestPanel({ id, wantsOut, listed, promise, onDone }: { id: number; wantsOut: boolean; listed: boolean; promise: Promise0; onDone: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [mins, setMins] = useState(20);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    const r = await call<{ ok: boolean; message: string }>('request', { id, action, ...extra });
    setMsg(r);
    notifyChange();
    onDone();
  };
  return (
    <div className={`reqbox ${wantsOut ? 'bad' : ''}`}>
      {wantsOut && <b>Pide salir del club</b>}
      {listed && <div className="small">En la lista de transferibles: le llegan más ofertas.</div>}
      {promise && <div className="small">{promise.broken ? 'Le rompiste una promesa: ya no se fía de ti.' : `Le prometiste unos ${promise.minutes} minutos esta temporada${promise.strikes ? ` · avisos ${promise.strikes}/5` : ''}.`}</div>}
      {wantsOut && <p className="muted small">Mientras quiera irse rinde algo menos (−3 en todo).</p>}
      <div className="row tight">
        {wantsOut && <button className="sec" onClick={() => void act('hablar')}>Hablar con él</button>}
        {wantsOut && !promise?.broken && (
          <span className="row tight">
            <select value={mins} onChange={(e) => setMins(Number(e.target.value))} aria-label="Minutos prometidos">{[10, 15, 20, 25, 30].map((m) => <option key={m} value={m}>{m} min</option>)}</select>
            <button className="sec" onClick={() => void act('prometer', { minutes: mins })}>Prometer minutos</button>
          </span>
        )}
        {!listed ? (wantsOut && <button className="sec" onClick={() => void act('vender')}>Ponerlo en venta</button>) : <button className="sec" onClick={() => void act('quitar')}>Quitar de transferibles</button>}
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.message}</p>}
    </div>
  );
}

type Pending = ReturnType<typeof import('../core/pending').pending>;
/** v0.20: lo que espera una decisión tuya, con su plazo. */
export function PendingPanel({ clubId, nav }: { clubId: number; nav: Nav }) {
  const tick = useChangeTick();
  const { data } = useData<Pending>('pending', { clubId }, [clubId, tick]);
  if (!data || !data.length) return null;
  const go = (g: Pending[number]['go']) => {
    if (g.type === 'player') nav.player(g.id);
    else if (g.tab === 'cantera') nav.tab?.('club', ['club.view2', 'cantera']);
    else if (g.tab === 'finance') nav.tab?.('club', ['club.view2', 'finanzas']);
    else nav.tab?.(g.tab);
  };
  return (
    <section className="pending">
      <h3>Pendiente <span className="badge">{data.length}</span></h3>
      <ul className="plain">
        {data.map((p) => (
          <li key={p.key} className={`tap ${p.urgent ? 'urgent' : ''}`} onClick={() => go(p.go)}>
            <span>{p.text}</span> <span className="muted small">· {p.when}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type EuroChoice = ReturnType<typeof import('../core/europe').euroChoiceInfo>;
/** v0.21: al acabar la temporada, qué competición europea juegas la que viene (y la plaza de NBA Europe, si te la ofrecen). */
export function EuroChoiceCard({ clubId }: { clubId: number }) {
  const tick = useChangeTick();
  const { data, reload } = useData<EuroChoice>('euroChoice', { clubId }, [clubId, tick]);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return null;
  if (data.permanent) return <section><h3>NBA Europe</h3><p className="small">Tu club tiene plaza permanente en NBA Europe.</p></section>;
  if (data.options.length <= 1 && !data.nbae) return null;
  const run = async (op: string, args: Record<string, unknown>) => {
    const r = await call<{ ok: boolean; message: string }>(op, { clubId, ...args });
    setMsg(r.message);
    notifyChange();
    reload();
  };
  return (
    <section className="eurochoice">
      <h3>Europa, la temporada que viene</h3>
      {data.nbae && (
        <div className="small">
          NBA Europe te ofrece una plaza ({data.nbae.why}): 6 M€ de televisión, más atractivo para fichar y sin límite de extracomunitarios.
          {data.nbaeAnswer === null ? (
            <div className="row tight"><button onClick={() => void run('answerNbae', { accept: true })}>Aceptar</button><button className="sec" onClick={() => void run('answerNbae', { accept: false })}>Rechazar</button></div>
          ) : <b> {data.nbaeAnswer ? 'Aceptada.' : 'Rechazada.'}</b>}
        </div>
      )}
      {!(data.nbae && data.nbaeAnswer) && data.options.length > 1 && (
        <ul className="plain">
          {data.options.map((o) => (
            <li key={o.comp} className="row tight">
              <span><b>{o.name}</b> <span className="muted small">· {o.why}</span></span>
              <button className={data.chosen === o.comp ? '' : 'sec'} onClick={() => void run('chooseEuro', { comp: o.comp })}>{data.chosen === o.comp ? '✓ Elegida' : 'Elegir'}</button>
            </li>
          ))}
        </ul>
      )}
      {data.chosen === null && !(data.nbae && data.nbaeAnswer) && <p className="muted small">Si no eliges, se decide como siempre (por licencia y por tu puesto en la ACB).</p>}
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}
