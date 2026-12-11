/** v0.20: selecciones: parones, torneos de verano y tus internacionales. */
import { useState } from 'react';
import type * as N from '../core/nationals';
import { type Nav, Loading, useData } from './kit';

type Overview = ReturnType<typeof N.nationalOverview>;
const n1 = (x: number) => x.toFixed(1).replace('.', ',');

export function NationalsScreen({ nav, myClub }: { nav: Nav; myClub: number }) {
  const { data, error } = useData<Overview>('nationalOverview', { clubId: myClub }, [myClub]);
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;
  return (
    <div>
      <section>
        <h3>Tus internacionales</h3>
        {data.mine.length === 0 ? (
          <p className="muted small">Ninguno de tus jugadores ha jugado aún con su selección.</p>
        ) : (
          <ul className="plain">
            {data.mine.map((m) => (
              <li key={m.player_id} className="row tight tap" onClick={() => nav.player(m.player_id)}>
                <span><b>{m.name}</b> <span className="muted small">{m.nationName}</span></span>
                <span className="small">{m.g} {m.g === 1 ? 'partido' : 'partidos'} · {n1(m.pts)} pts · {n1(m.reb)} reb · {n1(m.ast)} ast</span>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">{data.next ? `Este verano: ${data.next.name}.` : 'Este verano no hay gran torneo.'} En los parones de noviembre y febrero se juega la clasificación.</p>
      </section>
      {data.events.length === 0 && <p className="muted">Todavía no se ha jugado ningún partido de selecciones.</p>}
      {data.events.map((e) => {
        const key = `${e.season}|${e.tag}`;
        const final = e.games.find((g) => g.stage === 'final');
        const isOpen = open === key;
        return (
          <section key={key}>
            <h3 className="tap" onClick={() => setOpen(isOpen ? null : key)}>{isOpen ? '▾' : '▸'} {e.name}</h3>
            {final && <p className="small">🏆 Final: <b>{final.homeName} {final.home_pts}-{final.away_pts} {final.awayName}</b></p>}
            {isOpen && (
              <ul className="plain small">
                {e.games.map((g) => (
                  <li key={g.id} className="row tight">
                    <span className="muted">{g.stage}</span>
                    <span><span className={g.home_pts > g.away_pts ? 'b' : ''}>{g.homeName} {g.home_pts}</span> - <span className={g.away_pts > g.home_pts ? 'b' : ''}>{g.away_pts} {g.awayName}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
