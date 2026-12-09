/** Quintetos (v0.9): qué cinco jugadores funcionan mejor juntos, con su +/- y su +/- por cada 40 minutos. */
import type * as SC from '../core/scouting';
import { Loading, type Nav, POS_ORDER, Tabs, f1, shortName, signed, useData, useSticky } from './kit';

type Unit = ReturnType<typeof SC.lineupUnits>[number];
type Sort = 'min' | 'best' | 'worst';

export function UnitsView({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error } = useData<Unit[]>('units', { clubId }, [clubId]);
  const [sort, setSort] = useSticky<Sort>('units.sort', 'min');
  const [onlyHere, setOnlyHere] = useSticky('units.here', true);
  if (!data) return <Loading error={error} />;
  // Para «mejores» y «peores», solo los que llevan al menos 10 minutos juntos (con menos, el +/- es ruido).
  // v0.16: se ordena por el +/- frente al equipo y, si se quiere, sin quintetos con jugadores que ya no están.
  const base = onlyHere ? data.filter((u) => u.current) : data;
  const pool = sort === 'min' ? base : base.filter((u) => u.sec >= 600);
  const rows = [...pool].sort((a, b) => (sort === 'min' ? b.sec - a.sec : sort === 'best' ? b.rel40 - a.rel40 : a.rel40 - b.rel40)).slice(0, 15);
  return (
    <section>
      <h3>Quintetos</h3>
      <p className="muted small">Cada combinación de cinco jugadores que ha estado en pista esta temporada (solo en tus partidos completos): minutos juntos, +/- (puntos a favor menos en contra), +/- por cada 40 minutos y ese +/- frente al del equipo («vs equipo»: si el equipo pierde, todos salen en negativo; lo que importa es si un cinco rinde mejor o peor que el resto). «Mejores» y «Peores» se ordenan por «vs equipo». Con el titular en automático, el entrenador tiene en cuenta los cincos que funcionan.</p>
      <Tabs<Sort> small value={sort} onChange={setSort} options={[['min', 'Más usados'], ['best', 'Mejores'], ['worst', 'Peores']]} />
      <label className="row tight small"><input type="checkbox" checked={onlyHere} onChange={(e) => setOnlyHere(e.target.checked)} /> Solo quintetos con los cinco aún en el equipo</label>
      {rows.length === 0 && <p className="muted">Todavía no hay datos: juega algún partido.</p>}
      <ul className="plain units">
        {rows.map((u) => (
          <li key={u.five}>
            <div className="five">
              {[...u.players].sort((a, b) => (POS_ORDER[a.pos1] ?? 9) - (POS_ORDER[b.pos1] ?? 9)).map((p) => <span key={p.id} className={`tap ${p.here ? '' : 'gone'}`} onClick={() => nav.player(p.id)}><small>{p.pos1}</small> {shortName(p.name)}{p.here ? '' : ' (ya no está)'}</span>)}
            </div>
            <div className="nums">
              <span><b>{f1(u.sec / 60)}</b><small>min</small></span>
              <span><b className={u.pf - u.pa > 0 ? 'good' : u.pf - u.pa < 0 ? 'bad' : ''}>{signed(u.pf - u.pa)}</b><small>+/-</small></span>
              <span><b className={u.net40 > 0 ? 'good' : u.net40 < 0 ? 'bad' : ''}>{signed(Math.round(u.net40))}</b><small>por 40</small></span>
              <span><b className={u.rel40 > 0 ? 'good' : u.rel40 < 0 ? 'bad' : ''}>{signed(Math.round(u.rel40))}</b><small>vs equipo</small></span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
