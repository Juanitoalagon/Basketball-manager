/** v0.38: inversores y eventos de patrocinadores: la oferta que haya sobre la mesa y, en Finanzas, lo firmado y la probabilidad. */
import { useState } from 'react';
import { call } from '../db/client';
import { Tag, notifyChange, seasonLabel, useChangeTick, useData } from './kit';
import { eur } from './market';

type View = ReturnType<typeof import('../core/investors').investorsView>;

export function InvestorCard({ clubId, full = false }: { clubId: number; full?: boolean }) {
  const tick = useChangeTick();
  const { data, reload } = useData<View>('investors', { clubId }, [clubId, tick]);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data || (!full && !data.offer && !msg)) return null;
  const o = data.offer;
  const act = async (choice: 'si' | 'no' | 'seguro') => {
    const r = await call<{ ok: boolean; message: string }>('answerOffer', { clubId, id: o!.id, choice });
    setMsg(r.message);
    notifyChange();
    reload();
  };
  const left = data.days > 1 ? `Tienes ${data.days} días para contestar.` : 'Contesta antes del próximo partido.';
  return (
    <section className="investor">
      <h3>{o ? (o.kind === 'inversor' ? (o.big ? 'Un gran inversor llama a la puerta' : 'Un inversor quiere entrar') : o.kind === 'reto' ? `Reto de ${o.name}` : o.kind === 'amistoso' ? `Amistoso en ${o.name}` : 'Nombre para el pabellón') : 'Inversores y eventos'}</h3>
      {o?.kind === 'inversor' && (
        <>
          <p className="small"><b>{o.name}</b> pone <b className="good">{eur(o.entry)}</b> en la caja y sube el presupuesto fijo <b className="good">{eur(o.raise)}</b> al año.</p>
          <ul className="plain small deal">
            <li><b>Pide:</b> {data.goal} en tres temporadas. Si lo consigues, la subida se queda para siempre; si no, se la lleva.</li>
            <li><b>Condición:</b> que {o.star.name} siga en el club. Si lo vendes, lo cambias o lo cedes, se va y recupera los {eur(o.entry)}.</li>
          </ul>
        </>
      )}
      {o?.kind === 'reto' && <p className="small">Gana <b>{o.need} de los próximos {o.of} partidos</b> y te paga <b className="good">{eur(o.prize)}</b>. O coge <b>{eur(o.safe)}</b> seguros ahora.</p>}
      {o?.kind === 'amistoso' && <p className="small">Te pagan <b className="good">{eur(o.pay)}</b> por jugar un amistoso entre semana. Toda la plantilla acaba cansada (+30 %) y, una de cada ocho veces, alguien vuelve con una lesión leve.</p>}
      {o?.kind === 'nombre' && <p className="small"><b>{o.name}</b> paga <b className="good">{eur(o.perYear)}</b> al cerrar cada una de las próximas {o.years} temporadas por ponerle su nombre. A la afición no le gustará (−5).</p>}
      {o && (
        <>
          <div className="row tight">
            <button onClick={() => void act('si')}>{o.kind === 'reto' ? 'Acepto el reto' : 'Aceptar'}</button>
            {o.kind === 'reto' && <button className="sec" onClick={() => void act('seguro')}>Lo seguro</button>}
            <button className="sec" onClick={() => void act('no')}>Rechazar</button>
          </div>
          <p className="muted small"><Tag kind="sim" /> {left}</p>
        </>
      )}
      {msg && <p className="small">✓ {msg}</p>}
      {full && (
        <>
          {data.investor && <p className="small"><b>{data.investor.name}</b>: {eur(data.investor.raise)} más al año. Hasta el final de {seasonLabel(data.investor.until)} para {data.investor.goalText}{data.investor.star.id ? <>, sin vender a <b>{data.investor.star.name.replace(/\.$/, '')}</b></> : null}.</p>}
          {data.dare && <p className="small">Reto de <b>{data.dare.name}</b>: {data.dare.won} victorias en {data.dare.played} partidos; hacen falta {data.dare.need} de {data.dare.of} para cobrar {eur(data.dare.prize)}.</p>}
          {data.naming && <p className="small">Pabellón <b>{data.naming.name}</b>: {eur(data.naming.perYear)} al año hasta {seasonLabel(data.naming.until)}.</p>}
          {!data.investor && !o && (
            <p className="small">{data.rolled ? 'Esta temporada ya no entrará ningún inversor. La que viene, con lo de ahora:' : 'Probabilidad de que un inversor quiera entrar esta temporada:'} <b>{Math.round(100 * data.chance.p)} %</b>{data.chance.why.length > 0 && <span className="muted"> ({data.chance.p > 0 ? '12 % de base, ' : ''}{data.chance.why.join(', ')})</span>}.</p>
          )}
          {!o && <p className="muted small"><Tag kind="sim" /> Los inversores y estas marcas son inventados. Durante la temporada también llegan retos, amistosos pagados y ofertas por el nombre del pabellón.</p>}
        </>
      )}
    </section>
  );
}
