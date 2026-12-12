/** Historia viva (v0.10): salón de la fama, leyendas de un club y dorsales retirados. */
import type * as O from '../core/organization';
import { Loading, type Nav, f0, seasonLabel, shortName, useData } from './kit';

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
  const { data } = useData<ReturnType<typeof O.clubLegends>>('clubLegends', { clubId }, [clubId]);
  if (!data || (!data.points.length && !data.numbers.length)) return null;
  const list = (title: string, rows: { player_id: number; name: string; v: number; seasons: number }[], unit: string) => (
    <>
      <h4 className="aw">{title}</h4>
      <ol className="plain sumlist">
        {rows.map((r) => <li key={r.player_id} className="tap" onClick={() => nav.player(r.player_id)}><span>{shortName(r.name)} <small className="muted">{r.seasons} {r.seasons === 1 ? 'temporada' : 'temporadas'}</small></span><b>{f0(r.v)} {unit}</b></li>)}
      </ol>
    </>
  );
  if (part === 'ranking') return data.ranking.length > 0 ? (
    <section>
      <h3>Leyendas del club · top {data.ranking.length}</h3>
      <ol className="plain sumlist">
        {data.ranking.map((r, i) => (
          <li key={r.player_id} className="tap" onClick={() => nav.player(r.player_id)}>
            <span>{i + 1}. {shortName(r.name)} <small className="muted">{r.seasons} {r.seasons === 1 ? 'temp.' : 'temps.'} · {r.gp} PJ · {f0(r.pts)} pts{r.titles ? ` · ${r.titles} 🏆` : ''}</small></span>
            <b>{r.score}</b>
          </li>
        ))}
      </ol>
      <p className="muted small">Puntos de leyenda: temporadas, partidos, valoración, anotación, defensa (robos, tapones y rebotes) y títulos ganados con el club.</p>
    </section>
  ) : null;
  return (
    <>
      <section>
        <h3>Récords del club</h3>
        {data.numbers.length > 0 && (
          <p>Dorsales retirados: {data.numbers.map((n) => <span key={n.number} className="retnum tap" onClick={() => nav.player(n.player_id)} title={`${n.name} (${seasonLabel(n.season)})`}>{n.number} <small>{shortName(n.name)}</small></span>)}</p>
        )}
        {list('Máximos anotadores', data.points, 'pts')}
        {list('Máxima valoración', data.pir, 'val')}
        {list('Más partidos', data.games, 'partidos')}
        {list('Más rebotes', data.rebounds, 'reb')}
        {list('Más asistencias', data.assists, 'ast')}
        <p className="muted small">Solo cuenta lo jugado en esta partida (estadísticas simuladas con el club).</p>
      </section>
    </>
  );
}
