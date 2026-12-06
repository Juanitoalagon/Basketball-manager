/**
 * Recomendaciones de fichajes (v0.15): qué necesita tu equipo y a quién ficharía el director deportivo, con sus razones.
 * El cálculo está en core/advisor.ts.
 */
import { useState } from 'react';
import { Loading, type Nav, Tabs, shortName, useData, useSticky } from './kit';
import { eur } from './market';

interface S { id: number; name: string; pos: string; ovr: number; age: number; club: string | null; kind: string; gain: number; score: number; salary: number; fee: number; reasons: string[]; how: string }
interface SV { window: string; room: number; roomNext: number; needs: string[]; now: S[]; loans: S[]; next: S[] }

function Card({ s, nav }: { s: S; nav: Nav }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="sug">
      <div className="loan-top">
        <span className="tap" onClick={() => nav.player(s.id)}>
          <b>{shortName(s.name)}</b> <small className="muted">{s.pos} · {s.ovr} · {s.age} años · {s.club ?? 'libre'}</small>
          <small className="olabel">{s.reasons[0]}</small>
        </span>
        <button className="sec small" onClick={() => setOpen(!open)}>{open ? 'Menos' : 'Por qué'}</button>
      </div>
      {open && (
        <div className="nego">
          <ul className="plain small">{s.reasons.map((r, i) => <li key={i}>• {r}</li>)}</ul>
          <p className="small muted">Cómo: {s.how}.</p>
          <div className="row"><button onClick={() => nav.player(s.id)}>Ver su ficha</button></div>
        </div>
      )}
    </li>
  );
}

export function SuggestionsView({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error } = useData<SV>('suggestions', { clubId }, [clubId]);
  const [v, setV] = useSticky<'now' | 'loans' | 'next'>('sug.view', 'now');
  if (!data) return <Loading error={error} />;
  const list = data[v];
  return (
    <div>
      <section>
        <h3>Lo que necesita tu equipo</h3>
        {data.needs.length ? <ul className="plain small needs">{data.needs.map((n, i) => <li key={i}>• {n}.</li>)}</ul> : <p className="small">Plantilla equilibrada: no hay un hueco claro. Abajo, quién te mejoraría igualmente.</p>}
        <p className="muted small">{data.window}. Te quedan {eur(Math.max(0, data.room))} de presupuesto esta temporada y {eur(Math.max(0, data.roomNext))} para la que viene.</p>
      </section>
      <section>
        <h3>A quién ficharía</h3>
        <Tabs<'now' | 'loans' | 'next'> small value={v} onChange={setV} options={[['now', `Ahora (${data.now.length})`], ['loans', `Cedidos (${data.loans.length})`], ['next', `Próxima temporada (${data.next.length})`]]} />
        {list.length ? <ul className="plain targets">{list.map((s) => <Card key={s.id} s={s} nav={nav} />)}</ul> : <p className="muted small">Nadie que te mejore y quepa en el presupuesto en esta lista.</p>}
        <p className="muted small">Ordenados por lo que mejoran a tu equipo (en su puesto y en los perfiles que te faltan) frente a lo que cuestan. Son sugerencias: el jugador y su club deciden al negociar.</p>
      </section>
    </div>
  );
}
