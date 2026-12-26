/**
 * v0.38: proponer un intercambio por un jugador de otro club. Primero, lo que querrían ellos (tocas una propuesta y se rellena);
 * debajo, tu oferta a mano: jugadores, dinero en los dos sentidos y, si quieres, un contrato nuevo para el que llega.
 */
import { useEffect, useState } from 'react';
import type { AskOffer, AskPlayer } from '../core/transfers';
import { call } from '../db/client';
import { CupoTag, type Nav, seasonLabel, shortName, useData } from './kit';
import { MoneyInput, eur } from './market';

type Ask = { name: string; club: string; block: string | null; wanted: number; like: AskPlayer[]; offers: AskOffer[]; needs: string[]; hurdles: string[] };
type Deal = { now: number; left: number; need: number; until: number; why: string };
type Squad = { players: { id: number; name: string; pos1: string; ovr: number; age: number; salary: number | null; nationality: string }[] };
export type TradeRes = { ok: boolean; message: string; counter?: number; needSalary?: number };
const KIND: Record<AskOffer['kind'], string> = { uno: 'Uno por uno', dinero: 'Un jugador y dinero', dos: 'Dos por uno', caja: 'Solo dinero' };
const last = (s: string) => shortName(s);

export function TradePanel({ target, name: name0, myClub, give0, cash0, nav, onDone, onCancel }: { target: number; name?: string; myClub: number; give0?: number[]; cash0?: number; nav?: Nav; onDone: (r: TradeRes) => void; onCancel: () => void }) {
  const ask = useData<Ask>('tradeAsk', { id: target }, [target]);
  const squad = useData<Squad>('squad', { clubId: myClub }, [myClub]);
  const [give, setGive] = useState<number[]>(give0 ?? []);
  const [cash, setCash] = useState(cash0 ?? 0);
  const [byHand, setByHand] = useState(!!give0?.length);
  const [tv, setTv] = useState<{ offered: number; wanted: number; back: number } | null>(null);
  const [fresh, setFresh] = useState(false);
  const [years, setYears] = useState(2);
  const [salary, setSalary] = useState(0);
  const deal = useData<Deal>('tradeDeal', { id: target, years }, [target, years]);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TradeRes | null>(null);
  const key = `${give.join(',')}|${cash}`;
  useEffect(() => {
    let on = true;
    if (!give.length && cash <= 0) setTv(null);
    else void call<{ offered: number; wanted: number; back: number }>('tradeValue', { give, get: target, cash }).then((v) => { if (on) setTv(v); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, target]);
  useEffect(() => { if (deal.data && fresh) setSalary(Math.max(deal.data.need, 0)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [deal.data?.need, fresh]);
  const send = async () => {
    setBusy(true);
    try {
      const r = await call<TradeRes>('proposeTrade', { give, get: target, cash, deal: fresh ? { salary, years } : null });
      setRes(r);
      if (r.ok) onDone(r);
      else { if (r.needSalary) setSalary(r.needSalary); deal.reload(); if (!r.needSalary) ask.reload(); }
    } catch (e) { setRes({ ok: false, message: (e as Error).message }); } finally { setBusy(false); }
  };
  const pick = (o: AskOffer) => { setGive(o.give.map((p) => p.id)); setCash(o.cash); setByHand(false); setRes(null); };
  const same = (o: AskOffer) => o.cash === cash && o.give.length === give.length && o.give.every((p) => give.includes(p.id));
  const names = new Map((squad.data?.players ?? []).map((p) => [p.id, p.name]));
  const a = ask.data;
  const name = name0 ?? a?.name ?? 'él';
  const okNow = !!tv && tv.offered >= tv.wanted;
  const money = (c: number) => (c > 0 ? `+ ${eur(c)}` : c < 0 ? `y te dan ${eur(-c)}` : '');
  return (
    <div className="card trade">
      <h4>Qué querrían por {last(name)}</h4>
      {!a ? <p className="muted">Preguntando a su club…</p> : a.block ? <p className="warn">{a.block}</p> : (
        <>
          <p className="small">Piden el equivalente a <b>{eur(a.wanted)}</b>.{a.like.length ? <> Los tuyos que más les gustan: {a.like.map((p, i) => <span key={p.id}>{i ? ', ' : ''}<b>{last(p.name)}</b></span>)}.</> : null}{a.needs.length ? ` Les hace falta ${a.needs.slice(0, 2).join(' y ')}.` : ''}</p>
          {(['uno', 'dinero', 'dos', 'caja'] as const).map((k) => {
            const xs = a.offers.filter((o) => o.kind === k);
            return xs.length > 0 && (
              <div key={k}>
                <div className="tk muted small">{KIND[k]}</div>
                <ul className="plain asks">
                  {xs.map((o, i) => (
                    <li key={i}>
                      <button className={`sec ${same(o) ? 'on' : ''}`} aria-pressed={same(o)} onClick={() => pick(o)}>
                        <span>{o.give.length ? o.give.map((p, j) => <span key={p.id}>{j ? ' y ' : ''}<b>{last(p.name)}</b> <small className="muted">{p.pos} · {p.ovr} · {eur(p.salary)}</small></span>) : <b>{eur(o.cash)}</b>}</span>
                        <small>{o.give.length ? money(o.cash) : ''}{o.note ? <span className="good"> {o.note}</span> : null}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {!a.offers.length && <p className="muted small">Con lo que tienes ahora no hay ningún cambio que les encaje.</p>}
          {a.offers.length < 3 && a.hurdles.length > 0 && <p className="muted small">Lo que frena otros cambios: {a.hurdles.join(' ')}</p>}
        </>
      )}
      <h4>Tu oferta</h4>
      <p className="small">{give.length || cash ? <>{give.map((id) => names.get(id) ?? '…').map(last).join(' y ') || 'Dinero'} {give.length ? money(cash) : eur(cash)}</> : <span className="muted">Toca una propuesta de arriba o monta la tuya.</span>}</p>
      <button className="link" aria-expanded={byHand} onClick={() => setByHand(!byHand)}>{byHand ? 'Cerrar la lista de jugadores' : 'Elegir a mano'}</button>
      {byHand && (!squad.data ? <p className="muted">Cargando tu plantilla…</p> : (
        <ul className="plain pick">
          {squad.data.players.map((p) => (
            <li key={p.id}>
              <label className="row tight">
                <input type="checkbox" checked={give.includes(p.id)} onChange={(e) => { setRes(null); setGive(e.target.checked ? [...give, p.id] : give.filter((x) => x !== p.id)); }} />
                <CupoTag nationality={p.nationality} /> {last(p.name)} <span className="muted small">{p.pos1} · {p.ovr} · {p.age} años · {eur(p.salary)}</span>
              </label>
            </li>
          ))}
        </ul>
      ))}
      <div className="segs"><button className={cash >= 0 ? 'on' : ''} onClick={() => setCash(Math.abs(cash))}>Pones dinero</button><button className={cash < 0 ? 'on' : ''} disabled={!give.length} onClick={() => setCash(-Math.max(50_000, Math.abs(cash) || (tv?.back ?? 0)))}>Te dan dinero</button></div>
      <MoneyInput label={cash < 0 ? 'Les pides' : 'Dinero'} value={Math.abs(cash)} onChange={(v) => { setRes(null); setCash(cash < 0 ? -v : v); }} step={50_000} />
      {tv && <p className={okNow ? 'good small' : 'warn small'}>{okNow ? 'Su club aceptaría' : `Aún no: les falta el equivalente a ${eur(tv.wanted - tv.offered)}`}{okNow && cash >= 0 && tv.back > 0 ? `. Lo que das vale más: podrías pedirles hasta ${eur(tv.back)}` : ''}.</p>}
      <h4>Contrato de {last(name)}</h4>
      <div className="segs"><button className={!fresh ? 'on' : ''} onClick={() => setFresh(false)}>El que tiene</button><button className={fresh ? 'on' : ''} onClick={() => { setFresh(true); if (deal.data) { setYears(Math.min(5, deal.data.left)); setSalary(deal.data.now); } }}>Negociar uno nuevo</button></div>
      {deal.data && !fresh && <p className="muted small">Cobra {eur(deal.data.now)} y le {deal.data.left === 1 ? 'queda 1 temporada' : `quedan ${deal.data.left} temporadas`}.</p>}
      {fresh && deal.data && (
        <>
          <MoneyInput label="Sueldo por temporada" value={salary} onChange={(v) => { setRes(null); setSalary(v); }} step={10_000} hint={`ahora cobra ${eur(deal.data.now)}`} />
          <label className="money"><span>Temporadas</span><select value={years} onChange={(e) => setYears(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y} · hasta {y === years ? seasonLabel(deal.data!.until) : seasonLabel(deal.data!.until + y - years)}</option>)}</select></label>
          <p className={`small ${salary >= deal.data.need ? 'good' : 'warn'}`}>{salary >= deal.data.need ? `Firmaría por ${eur(salary)}.` : `Pide ${eur(deal.data.need)}.`} <span className="muted">{deal.data.why}.</span></p>
        </>
      )}
      {res && !res.ok && <p className="warn">{res.message}</p>}
      <div className="row"><button disabled={busy || (!give.length && cash <= 0)} onClick={() => void send()}>Proponer cambio</button><button className="sec" onClick={onCancel}>Cancelar</button>{nav && give0 && <button className="link" onClick={() => nav.player(target)}>Ver su ficha</button>}</div>
    </div>
  );
}
