/** Draft de la NBA (v0.10): se puede ver elección a elección o saltar directamente al resultado. */
import { useEffect, useState } from 'react';
import type * as L from '../core/leagues';
import { Loading, type Nav, seasonLabel, shortName, useData } from './kit';

type Draft = ReturnType<typeof L.draftView>;

export function DraftView({ nav, season, reveal = false }: { nav: Nav; season?: number; reveal?: boolean }) {
  const [sel, setSel] = useState<number | undefined>(season);
  const { data, error } = useData<Draft>('draft', { season: sel }, [sel]);
  const [shown, setShown] = useState(reveal ? 0 : Infinity);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto || !data || shown >= data.picks.length) return;
    const t = setTimeout(() => setShown((n) => n + 1), 700);
    return () => clearTimeout(t);
  }, [auto, shown, data]);
  if (!data) return <Loading error={error} />;
  if (!data.picks.length) return <p className="muted">Todavía no se ha celebrado ningún draft: se hace cada verano con los universitarios que dejan la NCAA.</p>;
  const visible = data.picks.slice(0, shown);
  const done = shown >= data.picks.length;
  return (
    <section className="draft">
      <div className="row tight" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>Draft NBA {seasonLabel(data.season)}</h3>
        {data.seasons.length > 1 && (
          <select value={data.season} onChange={(e) => { setSel(Number(e.target.value)); setShown(Infinity); }} aria-label="Temporada">
            {data.seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}
          </select>
        )}
      </div>
      <p className="muted small">Eligen primero los peores de la temporada; las cuatro primeras elecciones se sortean entre los 14 peores. Dos rondas.</p>
      {!done && (
        <div className="row">
          <button onClick={() => setShown(shown + 1)}>Siguiente elección</button>
          <button className="sec" onClick={() => setAuto(!auto)}>{auto ? 'Pausa' : 'Automático'}</button>
          <button className="sec" onClick={() => setShown(Infinity)}>Saltar al final</button>
        </div>
      )}
      <ol className="plain picks">
        {visible.map((p) => (
          <li key={p.pick} className="tap" onClick={() => nav.player(p.player_id)}>
            <span className="pk">{p.pick}</span>
            <span className="pn"><b>{shortName(p.name)}</b> <small className="muted">{p.pos1} · {p.age} años{p.college ? ` · ${p.college}` : ''}</small><br /><small>{p.club}</small></span>
            <span className="pv"><b>{p.ovr}</b><small> pot. {p.potential}</small></span>
          </li>
        ))}
      </ol>
      {done && data.undrafted.length > 0 && (
        <>
          <h4 className="aw">No elegidos ({data.undrafted.length})</h4>
          <p className="muted small">Salen al mercado como agentes libres: los puedes fichar desde su ficha.</p>
          <ul className="plain picks">
            {data.undrafted.slice(0, 15).map((p) => (
              <li key={p.player_id} className="tap" onClick={() => nav.player(p.player_id)}>
                <span className="pn">{shortName(p.name)} <small className="muted">{p.pos1}{p.college ? ` · ${p.college}` : ''}{p.club_id ? ' · ya tiene club' : ' · libre'}</small></span>
                <span className="pv"><b>{p.ovr}</b><small> pot. {p.potential_est}</small></span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
