/** v0.20: selecciones: parones, torneos de verano y tus internacionales. */
import { useState } from 'react';
import type * as N from '../core/nationals';
import { type Nav, Loading, f1, shortName, useData, usePersist } from './kit';
import { ovrClass } from './screens';

type Overview = ReturnType<typeof N.nationalOverview>;
const n1 = (x: number) => x.toFixed(1).replace('.', ',');

export function NationalsScreen({ nav, myClub }: { nav: Nav; myClub: number }) {
  const { data, error } = useData<Overview>('nationalOverview', { clubId: myClub }, [myClub]);
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;
  return (
    <div>
      <TeamsView nav={nav} />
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

type Teams = ReturnType<typeof N.nationalTeams>;
/** v0.26: ver cualquier selección: su convocatoria de ahora, su fuerza y su balance. */
function TeamsView({ nav }: { nav: Nav }) {
  const { data } = useData<Teams>('nationalTeams', null, []);
  const [code, setCode] = usePersist('nt.code', 'ES');
  const [all, setAll] = useState(false);
  if (!data) return <Loading />;
  if (!data.length) return null;
  const t = data.find((x) => x.code === code) ?? data[0]!;
  return (
    <section>
      <h3>Selecciones</h3>
      <div className="row">
        <select value={t.code} onChange={(e) => setCode(e.target.value)} aria-label="Selección">
          {[...data].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((x) => <option key={x.code} value={x.code}>{x.name} ({x.rank}.º)</option>)}
        </select>
      </div>
      <p className="small"><b>{t.name}</b> · {t.rank}.º del ranking · fuerza {f1(t.strength)} · {t.w}-{t.l} en partidos oficiales{t.medals.length ? ` · ${t.medals.join(' · ')}` : ''}</p>
      <ul className="plain sumlist">
        {t.players.map((p) => (
          <li key={p.id} className="tap" onClick={() => nav.player(p.id)}>
            <span><b className={`ovr ${ovrClass(p.ovr)}`}>{p.ovr}</b> {shortName(p.name)} <small className="muted">{p.pos1} · {p.age} años · {p.club}{p.natz ? ' · nacionalizado' : ''}</small></span>
          </li>
        ))}
      </ul>
      <p className="muted small">Convocatoria de ahora: los 12 de más media con club y sanos (como mucho un nacionalizado).</p>
      <h4 className="aw tap" onClick={() => setAll(!all)}>{all ? '▾' : '▸'} Ranking de selecciones</h4>
      {all && (
        <ol className="plain sumlist">
          {data.map((x) => (
            <li key={x.code} className="tap" onClick={() => setCode(x.code)}>
              <span>{x.rank}. {x.name} <small className="muted">{x.w}-{x.l}</small></span><b>{f1(x.strength)}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
