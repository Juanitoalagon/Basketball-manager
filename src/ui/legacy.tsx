/** Historia viva (v0.10): salón de la fama, leyendas de un club y dorsales retirados. */
import type * as O from '../core/organization';
import { useState } from 'react';
import { Loading, type Nav, Tabs, f0, seasonLabel, shortName, useData, usePersist } from './kit';

export function HallOfFame({ nav }: { nav: Nav }) {
  const { data, error } = useData<ReturnType<typeof O.hallOfFame>>('hallOfFame', null, []);
  if (!data) return <Loading error={error} />;
  return (
    <section>
      <h3>🏛️ Salón de la fama</h3>
      {data.length === 0 && <p className="muted">Aún no hay nadie. Entra quien se retira tras ganar un MVP, estar 3 veces en el quinteto ideal o jugar 300 partidos con 12 o más de valoración media.</p>}
      <ul className="plain sumlist">
        {data.map((h) => (
          <li key={h.player_id} className="tap" onClick={() => nav.player(h.player_id)}>
            <span><b>{h.name}</b> <small className="muted">{h.pos1}{h.club ? ` · ${h.club}` : ''} · retirado en {seasonLabel(h.season)}</small></span>
            <small>{h.reason}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ClubLegends({ clubId, nav, part }: { clubId: number; nav: Nav; part: 'records' | 'ranking' }) {
  const [limit, setLimit] = usePersist('legends.limit', 20);
  const [scope, setScope] = usePersist<'tot' | 'game'>('legends.scope', 'tot');
  const [gcat, setGcat] = usePersist('legends.gcat', 'pts');
  const { data } = useData<ReturnType<typeof O.clubLegends>>('clubLegends', { clubId, limit }, [clubId, limit]);
  const [open, setOpen] = useState<number | null>(null);
  if (!data || (!data.points.length && !data.numbers.length)) return null;
  const list = (title: string, rows: { player_id: number; name: string; v: number; seasons: number }[], unit: string) => rows.length > 0 && (
    <>
      <h4 className="aw">{title}</h4>
      <ol className="plain sumlist">
        {rows.map((r) => <li key={r.player_id} className="tap" onClick={() => nav.player(r.player_id)}><span>{shortName(r.name)} <small className="muted">{r.seasons} {r.seasons === 1 ? 'temporada' : 'temporadas'}</small></span><b>{f0(r.v)} {unit}</b></li>)}
      </ol>
    </>
  );
  if (part === 'ranking') return data.ranking.length > 0 ? (
    <section>
      <div className="row between">
        <h3>Leyendas del club</h3>
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="Cuántos">
          {[20, 30, 50].map((n) => <option key={n} value={n}>Top {n}</option>)}
        </select>
      </div>
      <ol className="plain sumlist">
        {data.ranking.map((r, i) => (
          <li key={r.player_id} className="tap" onClick={() => (r.records.length && open !== r.player_id ? setOpen(r.player_id) : nav.player(r.player_id))}>
            <span>
              {i + 1}. {shortName(r.name)}{r.records.length > 0 && <span className="recb" title={r.records.join(' · ')}> 🏅{r.records.length > 1 ? `×${r.records.length}` : ''}</span>}
              {' '}<small className="muted">{r.seasons} {r.seasons === 1 ? 'temp.' : 'temps.'} · {r.gp} PJ · {f0(r.pts)} pts{r.titles ? ` · ${r.titles} 🏆` : ''}{r.retired ? ' · retirado' : ''}</small>
              {open === r.player_id && <small className="recs">Récords: {r.records.join(' · ')}. Toca otra vez para ver su ficha.</small>}
            </span>
            <b>{r.score}</b>
          </li>
        ))}
      </ol>
      <p className="muted small">Puntos de leyenda: temporadas, partidos, valoración, anotación, defensa (robos, tapones y rebotes), títulos ganados con el club y +1 por cada récord del club que tenga ahora (🏅; si se lo quitan, lo pierde).</p>
    </section>
  ) : null;
  const gcats: [string, string][] = [['pts', 'Puntos'], ['reb', 'Rebotes'], ['ast', 'Asistencias'], ['val', 'Valoración'], ['t3', 'Triples'], ['stl', 'Robos'], ['blk', 'Tapones']];
  const grows = data.gameRecords[gcat] ?? [];
  return (
    <section>
      <h3>Récords del club</h3>
      {data.numbers.length > 0 && (
        <p>Dorsales retirados: {data.numbers.map((n) => <span key={n.number} className="retnum tap" onClick={() => nav.player(n.player_id)} title={`${n.name} (${seasonLabel(n.season)})`}>{n.number} <small>{shortName(n.name)}</small></span>)}</p>
      )}
      <Tabs<'tot' | 'game'> small value={scope} onChange={setScope} options={[['tot', 'Totales con el club'], ['game', 'En un partido']]} />
      {scope === 'tot' ? (
        <>
          {list('Máximos anotadores', data.points, 'pts')}
          {list('Máxima valoración', data.pir, 'val')}
          {list('Más partidos', data.games, 'partidos')}
          {list('Más rebotes', data.rebounds, 'reb')}
          {list('Más asistencias', data.assists, 'ast')}
          {list('Más dobles-dobles', data.dd, '')}
          {list('Más triples-dobles', data.td, '')}
        </>
      ) : (
        <>
          <div className="row">
            <select value={gcat} onChange={(e) => setGcat(e.target.value)} aria-label="Categoría">
              {gcats.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <ol className="plain sumlist">
            {grows.map((r, i) => (
              <li key={i} className="tap" onClick={() => nav.game(r.game_id)}>
                <span>{i === 0 ? '🏅 ' : ''}{shortName(r.name)} <small className="muted">vs {r.rival} · {seasonLabel(r.season)}</small></span>
                <b>{f0(r.v)}</b>
              </li>
            ))}
          </ol>
          {grows.length === 0 && <p className="muted">Todavía no hay partidos.</p>}
        </>
      )}
      <p className="muted small">Solo cuenta lo jugado en esta partida con el club, en todas las competiciones. Cuando alguien de tu equipo bate un récord en un partido, te llega un aviso.</p>
    </section>
  );
}
