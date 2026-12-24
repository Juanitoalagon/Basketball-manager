/** Ficha del jugador: análisis ofensivo y defensivo, y evolución temporada a temporada. */
import type * as Q from '../core/queries';
import { reb } from '../core/stats';
import { GradeTag, Loading, f1, f2, mins, pc, seasonLabel, useData } from './kit';

type An = ReturnType<typeof Q.playerAnalysis>;
const POS_PL: Record<string, string> = { PG: 'bases', SG: 'escoltas', SF: 'aleros', PF: 'ala-pívots', C: 'pívots' };
const AREA_LABEL: Record<string, string> = { aro: 'Cerca del aro', pintura: 'Pintura', media: 'Media distancia', triple: 'Triples' };

function Compare({ label, v, lg, fmt, better = 'high' }: { label: string; v: number | null; lg: number | null; fmt: (x: number | null) => string; better?: 'high' | 'low' }) {
  const diff = v !== null && lg !== null ? v - lg : null;
  const good = diff === null ? null : better === 'high' ? diff > 0 : diff < 0;
  return (
    <div className="cmprow">
      <span>{label}</span>
      <b className={good === null ? '' : good ? 'good' : 'bad'}>{fmt(v)}</b>
      <span className="muted small">liga {fmt(lg)}</span>
    </div>
  );
}

export function AnalysisView({ id, season }: { id: number; season: number }) {
  const { data, error } = useData<An>('analysis', { id, season }, [id, season]);
  if (!data) return <Loading error={error} />;
  if (!data.gp) {
    const sc = data.defense.scout;
    return (
      <section>
        <p className="muted">Todavía no ha jugado esta temporada.</p>
        {sc && <div className="cmprow"><span>Defensa: nota de los ojeadores</span><b>{sc.value}</b><span className="muted small">{sc.pct === null ? '' : `mejor que el ${Math.round(sc.pct * 100)} % de los ${POS_PL[data.defense.pos] ?? data.defense.pos} ACB`}</span></div>}
      </section>
    );
  }
  const o = data.offense;
  const d = data.defense;
  const total = Object.values(o.area).reduce((a, x) => a + x.fga, 0);
  const v = data.verdict;
  return (
    <>
      {v && (
        <section className="verdict">
          <h3>¿Aporta al equipo? <b className={v.label === 'Aporta mucho' ? 'good' : v.label === 'Aporta poco' ? 'bad' : 'warn'}>{v.label}</b></h3>
          <div className="kpis">
            <div><div className="kv">{f2(v.pirMin)}</div><div className="kk">VAL/min (esperada {f2(v.expMin)})</div></div>
            <div><div className="kv">{pc(v.ts)}</div><div className="kk">acierto real (liga {pc(v.lgTs)})</div></div>
            <div><div className="kv">{pc(v.oppPct)}</div><div className="kk">{v.oppPct === null ? `mete su par (faltan tiros: ${d.dfga} de 25)` : `mete su par (liga ${pc(v.lgOpp)})`}</div></div>
            <div><div className="kv">{v.onOff === null ? '—' : `${v.onOff > 0 ? '+' : ''}${Math.round(v.onOff)}`}</div><div className="kk">{v.onOff === null ? 'con él / sin él (falta muestra)' : 'con él / sin él (por 40)'}</div></div>
          </div>
          {data.grades?.season && (
            <p className="small">Nota media <GradeTag g={data.grades.season} /> <span className="muted">(ataque {f1(data.grades.season.off)}, defensa {f1(data.grades.season.def)}, con él en pista {f1(data.grades.season.team)}; {data.grades.season.n} partidos)</span>{data.grades.last5 && <> · últimos {data.grades.last5.n}: <GradeTag g={data.grades.last5} /></>}</p>
          )}
          {v.tips.length ? <ul className="plain small">{v.tips.map((t, i) => <li key={i}>• {t}</li>)}</ul> : <p className="muted small">Nada que corregir: rinde lo que se espera de él.</p>}
          <p className="muted small">
            Junta ataque (valoración por minuto frente a la esperada por su media, su puesto, sus compañeros y los balones que juega), defensa (lo que mete el rival al que defiende) y el +/- del equipo con él en pista frente a sin él.
            «Mete su par» solo sale con 25 tiros defendidos o más, y «con él / sin él», con 150 minutos jugados y 20 minutos de su equipo sin él: con menos, el dato es puro ruido (abajo ves los números aunque sean pocos).
          </p>
        </section>
      )}
      <section>
        <h3>Ataque · {seasonLabel(season)}</h3>
        <p className="muted small">{data.gp} partidos, {f1(data.min / data.gp)} minutos por partido. Todas las competiciones.</p>
        <div className="tbl">
          <table>
            <thead><tr><th className="l">Desde</th><th>Reparto</th><th>Acierto</th><th>Liga</th></tr></thead>
            <tbody>
              {Object.entries(o.area).map(([k, a]) => {
                const p = a.fga ? a.fgm / a.fga : null;
                const l = a.lga ? a.lgm / a.lga : null;
                return (
                  <tr key={k}>
                    <td className="l">{AREA_LABEL[k]}</td>
                    <td><span className="minibar"><i style={{ width: `${total ? (a.fga / total) * 100 : 0}%` }} /></span> {pc(total ? a.fga / total : null)}</td>
                    <td className={p !== null && l !== null && a.fga >= 5 ? (p >= l ? 'good' : 'bad') : ''}>{pc(p)}</td>
                    <td className="muted">{pc(l)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Compare label="Puntos por tiro de campo" v={o.ptsPerShot} lg={o.lgPtsPerShot} fmt={f2} />
        <div className="cmprow"><span>Canastas asistidas</span><b>{pc(o.assistedShare)}</b><span className="muted small">{o.assistedShare !== null && o.assistedShare < 0.45 ? 'se crea su tiro' : 'vive del pase'}</span></div>
        <div className="cmprow"><span>Tiros libres por tiro de campo</span><b>{f2(o.ftRate)}</b><span className="muted small">{o.ftRate !== null && o.ftRate > 0.35 ? 'provoca muchas faltas' : ''}</span></div>
        <div className="cmprow"><span>Por 36 minutos</span><b>{f1(o.ptsPer36)} pts · {f1(o.astPer36)} ast · {f1(o.tovPer36)} pér</b><span className="muted small">AST/PÉR {f2(o.astTov)}</span></div>
      </section>
      <section>
        <h3>Defensa</h3>
        {d.scout && (
          <div className="cmprow">
            <span>Nota de los ojeadores</span>
            <b className={d.scout.pct === null ? '' : d.scout.pct >= 0.66 ? 'good' : d.scout.pct < 0.33 ? 'bad' : ''}>{d.scout.value}</b>
            <span className="muted small">{d.scout.pct === null ? '' : `mejor que el ${Math.round(d.scout.pct * 100)} % de los ${POS_PL[d.pos] ?? d.pos} ACB`}</span>
          </div>
        )}
        <Compare label="Acierto del rival cuando le defiende" v={d.oppPct} lg={d.posOppPct ?? d.lgOppPct} fmt={pc} better="low" />
        <Compare label="Tiros de su par por 36 min" v={d.dfga36} lg={d.posDfga36} fmt={f1} better="low" />
        <p className="muted small">{d.dfga} tiros defendidos como defensor asignado ({d.dfgm} anotados){d.dfga < 25 ? ': todavía pocos para fiarse' : ''}. Depende también de a quién le toca defender. Que su par tire poco también es defender bien (le niega el balón).</p>
        <Compare label="Robos por 36 min" v={d.stlPer36} lg={d.posStl36 ?? d.lgStl36} fmt={f1} />
        <Compare label="Tapones por 36 min" v={d.blkPer36} lg={d.posBlk36 ?? d.lgBlk36} fmt={f1} />
        <Compare label="Rebotes defensivos por 36 min" v={d.drbPer36} lg={d.posDrb36 ?? d.lgDrb36} fmt={f1} />
        <div className="cmprow"><span>Faltas por 36 min</span><b>{f1(d.pfPer36)}</b><span /></div>
        <p className="muted small">«Liga»: la media de los {POS_PL[d.pos] ?? d.pos} de la ACB y la Primera FEB. La nota de los ojeadores sale de sus atributos (defensa exterior e interior, protección del aro y robo, con pesos según el puesto) y no depende de los partidos jugados.</p>
      </section>
    </>
  );
}

type Evo = ReturnType<typeof Q.playerEvolution>;
export function EvolutionView({ id }: { id: number }) {
  const { data, error } = useData<Evo>('evolution', { id }, [id]);
  if (!data) return <Loading error={error} />;
  const A = data.attrs;
  const W = 300;
  const H = 120;
  const lo = Math.max(0, Math.min(...A.map((a) => Math.min(a.ovr, a.off, a.def, a.fis))) - 5);
  const hi = Math.min(99, Math.max(...A.map((a) => Math.max(a.ovr, a.off, a.def, a.fis))) + 5);
  const X = (i: number) => (A.length === 1 ? W / 2 : 16 + (i * (W - 32)) / (A.length - 1));
  const Y = (v: number) => H - 14 - ((v - lo) / Math.max(1, hi - lo)) * (H - 28);
  const line = (k: 'ovr' | 'off' | 'def' | 'fis') => A.map((a, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(a[k]).toFixed(1)}`).join('');
  // v0.16: más simple: solo la línea de la media y, debajo, una tabla con lo que cambia cada temporada.
  const d = (i: number, k: 'ovr' | 'off' | 'def' | 'fis') => (i > 0 && !(A[i]!.cut && k !== 'ovr') ? Math.round(A[i]![k] - A[i - 1]![k]) : null);
  const delta = (v: number | null) => (v === null ? null : v === 0 ? <span className="muted">=</span> : <span className={v > 0 ? 'good' : 'bad'}>{v > 0 ? '▲' : '▼'}{Math.abs(v)}</span>);
  return (
    <>
      <section>
        <h3>Media por temporada</h3>
        <svg viewBox={`0 0 ${W} ${H}`} className="evo" role="img" aria-label="Evolución de la media">
          <path d={line('ovr')} fill="none" stroke="var(--accent)" strokeWidth={2.4} />
          {A.map((a, i) => (
            <g key={a.season}>
              <circle cx={X(i)} cy={Y(a.ovr)} r="2.6" fill="var(--accent)" />
              <text x={X(i)} y={Y(a.ovr) - 5} textAnchor="middle" fontSize="8" fill="var(--ink)">{a.ovr}</text>
              <text x={X(i)} y={H - 2} textAnchor="middle" fontSize="7" fill="var(--muted)">{seasonLabel(a.season)}</text>
            </g>
          ))}
        </svg>
        <div className="tbl">
          <table>
            <thead><tr><th className="l">Temp.</th><th>Media</th><th>Ataque</th><th>Defensa</th><th>Físico</th></tr></thead>
            <tbody>
              {[...A.keys()].reverse().map((i) => (
                <tr key={A[i]!.season}>
                  <td className="l">{seasonLabel(A[i]!.season)}</td>
                  <td><b>{A[i]!.ovr}</b> {delta(d(i, 'ovr'))}</td>
                  <td>{Math.round(A[i]!.off)} {delta(d(i, 'off'))}</td>
                  <td>{Math.round(A[i]!.def)} {delta(d(i, 'def'))}</td>
                  <td>{Math.round(A[i]!.fis)} {delta(d(i, 'fis'))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">Ataque, defensa y físico: media de sus atributos de cada grupo. Las flechas, lo que ha cambiado respecto a la temporada anterior.{A.some((a) => a.cut) && ' En la temporada en la que llegó la escala mundial (versión 0.35) no se comparan: los atributos se midieron de nuevo.'}</p>
      </section>
      <section>
        <h3>Estadísticas por temporada</h3>
        <div className="tbl">
          <table>
            <thead><tr><th className="l">Temp.</th><th className="l">Club</th><th>PJ</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>T2%</th><th>T3%</th><th>T1%</th></tr></thead>
            <tbody>
              {data.stats.map((s) => {
                const l = s.line;
                const g = l.gp || 1;
                return (
                  <tr key={s.season}>
                    <td className="l">{seasonLabel(s.season)}</td>
                    <td className="l">{s.clubs}</td>
                    <td>{l.gp}</td><td>{mins(l.sec, l.gp)}</td><td>{f1(l.pts / g)}</td><td>{f1(reb(l) / g)}</td><td>{f1(l.ast / g)}</td>
                    <td>{pc(l.fga2 ? l.fgm2 / l.fga2 : null)}</td><td>{pc(l.fga3 ? l.fgm3 / l.fga3 : null)}</td><td>{pc(l.fta ? l.ftm / l.fta : null)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data.stats.length === 0 && <p className="muted">Sin partidos todavía.</p>}
        <p className="muted small">Por partido; suma todas las competiciones de la temporada.</p>
      </section>
    </>
  );
}
