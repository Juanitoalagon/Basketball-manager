/**
 * Estadísticas de la ficha (v0.8): una tarjeta por temporada con el club en el que jugaba, una fila por
 * competición y solo cuatro números grandes a la vez (se cambia de grupo con las pestañas), más la
 * trayectoria del jugador: de qué cantera sale y por qué clubes ha pasado.
 */
import { useMemo } from 'react';
import type { PlayerLine } from '../core/queries';
import { mergeOnCourt, pir, reb, sumLines, type Line } from '../core/stats';
import { RTG_COLS, type Nav, Tabs, Tag, f1, mins, pc, pcRaw, seasonLabel, signed, useSticky } from './kit';
import { eur } from './market';

export interface CareerRow {
  season: number; comp: string; competition_id: number; stage: string; line: PlayerLine;
  club_id: number; club: string; club_short: string; club_colors: string | null;
}
export interface Move { season: number; day: number; kind: string; fee: number; from_club: number | null; to_club: number | null; from_name: string | null; to_name: string | null }

type Grp = 'basic' | 'shoot' | 'adv';
const per = (l: Line, v: number) => (l.gp ? v / l.gp : null);
const GROUPS: Record<Grp, { label: string; get: (l: PlayerLine) => string }[]> = {
  basic: [
    { label: 'PTS', get: (l) => f1(per(l, l.pts)) },
    { label: 'REB', get: (l) => f1(per(l, reb(l))) },
    { label: 'AST', get: (l) => f1(per(l, l.ast)) },
    { label: 'VAL', get: (l) => f1(per(l, l.pir)) },
  ],
  shoot: [
    { label: 'T2%', get: (l) => pc(l.fga2 ? l.fgm2 / l.fga2 : null) },
    { label: 'T3%', get: (l) => pc(l.fga3 ? l.fgm3 / l.fga3 : null) },
    { label: 'T1%', get: (l) => pc(l.fta ? l.ftm / l.fta : null) },
    { label: 'TS%', get: (l) => pc(l.ts) },
  ],
  adv: [
    { label: 'VA', get: (l) => f1(l.va) },
    ...RTG_COLS.map((c) => ({ label: c.label, get: (l: PlayerLine) => c.show(l) })),
  ],
};
const SUB: Record<Grp, (l: PlayerLine) => string> = {
  basic: (l) => `${f1(per(l, l.stl))} rob · ${f1(per(l, l.blk))} tap · ${f1(per(l, l.tov))} pér`,
  shoot: (l) => `${l.fgm2}/${l.fga2} de dos · ${l.fgm3}/${l.fga3} de tres · ${l.ftm}/${l.fta} libres`,
  adv: (l) => `USG% ${pcRaw(l.usg)} · ±/40 ${l.sec >= 600 ? signed(Math.round((l.pm * 2400) / l.sec)) : '—'} · ataque ${f1(l.ows)} · defensa ${f1(l.dws)} victorias aportadas`,
};
const KIND: Record<string, string> = {
  libre: 'Firma como agente libre', traspaso: 'Traspaso', clausula: 'Pago de cláusula', cambio: 'Intercambio',
  rescision: 'Rescisión', renovacion: 'Renueva', cesion: 'Cesión', intercambio: 'Traspaso', corte: 'Cortado', acuerdo: 'Salida de mutuo acuerdo', cantera: 'Sube de la cantera',
  gleague: 'Movimiento NBA ↔ G League', draft: 'Draft', universidad: 'Deja la universidad',
};
const color = (c: string | null) => {
  try { const a = JSON.parse(c ?? '[]') as string[]; return a[0]?.toLowerCase() === '#ffffff' ? a[1] : a[0]; } catch { return undefined; }
};

export interface NationalInfo { nationName: string; g: number; pts: number; reb: number; ast: number; medals: string[]; events: { name: string; g: number; pts: number; reb: number; ast: number; result: string }[] }
export function CareerView({ career, moves, youthClub, currentClub, currentClubId, season, nav, national, draft }: { career: CareerRow[]; moves: Move[]; youthClub: string | null; currentClub: string | null; currentClubId?: number | null; season: number; nav: Nav; national?: NationalInfo | null; draft?: { season: number; pick: number; club: string; club_id: number } | null }) {
  const [grp, setGrp] = useSticky<Grp>('career.grp', 'basic');
  const [compact, setCompact] = useSticky('career.compact', true);
  const seasons = useMemo(() => {
    const m = new Map<number, CareerRow[]>();
    for (const r of career) m.set(r.season, [...(m.get(r.season) ?? []), r]);
    return [...m.entries()].sort((a, b) => b[0] - a[0]);
  }, [career]);
  // v0.23: trayectoria agrupada por club, en el orden en que llegó a cada uno (los traspasos a mitad de temporada ya no
  // intercalan los clubes).
  const spells = useMemo(() => {
    const out: { club: string; club_id: number; colors: string | null; from: number; to: number; gp: number; comps: Set<string> }[] = [];
    const firstDay = new Map<number, number>();
    for (const m of moves) if (m.to_club && !firstDay.has(m.to_club)) firstDay.set(m.to_club, m.season * 1000 + m.day);
    for (const [s, rows] of [...seasons].reverse()) {
      const ids = [...new Set(rows.map((r) => r.club_id))].sort((a, b) => (firstDay.get(a) ?? s * 1000) - (firstDay.get(b) ?? s * 1000));
      for (const clubId of ids) {
        const r = rows.find((x) => x.club_id === clubId)!;
        const gp = rows.filter((x) => x.club_id === clubId).reduce((a, x) => a + x.line.gp, 0);
        const ex = out.find((x) => x.club_id === clubId);
        const comps = rows.filter((x) => x.club_id === clubId).map((x) => x.comp);
        if (ex) { ex.to = Math.max(ex.to, s); ex.gp += gp; comps.forEach((c) => ex.comps.add(c)); } else out.push({ club: r.club, club_id: clubId, colors: r.club_colors, from: s, to: s, gp, comps: new Set(comps) });
      }
    }
    // v0.26: también los clubes por los que pasó sin llegar a jugar (fichajes, cesiones, draft, su club actual).
    for (const m of moves) {
      if (!m.to_club || !m.to_name || out.some((x) => x.club_id === m.to_club)) continue;
      out.push({ club: m.to_name, club_id: m.to_club, colors: null, from: m.season, to: m.season, gp: 0, comps: new Set() });
    }
    if (currentClubId && currentClub && !out.some((x) => x.club_id === currentClubId)) out.push({ club: currentClub, club_id: currentClubId, colors: null, from: season, to: season, gp: 0, comps: new Set() });
    return out;
  }, [seasons, moves, currentClub, currentClubId, season]);

  return (
    <>
      <section>
        <h3>Trayectoria</h3>
        <ul className="plain traj">
          {youthClub && <li>Formado en la cantera de <b>{youthClub}</b></li>}
          {draft && <li className="tap" onClick={() => nav.club(draft.club_id)}>Draft {seasonLabel(draft.season)}: número {draft.pick} de <b>{draft.club}</b></li>}
          {spells.map((sp, i) => (
            <li key={i} className="tap" onClick={() => nav.club(sp.club_id)}>
              <span className="sw" style={{ background: color(sp.colors) }} />
              <b>{sp.club}</b> <span className="muted small">{[...sp.comps].filter((c) => !['ACB', 'FEB', 'Copa'].includes(c)).slice(0, 2).join(', ')}{[...sp.comps].some((c) => !['ACB', 'FEB', 'Copa'].includes(c)) ? ' · ' : ''}{sp.from === sp.to ? seasonLabel(sp.from) : `${seasonLabel(sp.from)} a ${seasonLabel(sp.to)}`} · {sp.gp ? `${sp.gp} partidos` : 'sin partidos'}</span>
            </li>
          ))}
          {spells.length === 0 && <li className="muted">Sin partidos todavía.</li>}
          {spells.length > 0 && <li className="muted small">Lo anterior al inicio de la partida no se guarda: solo lo jugado desde entonces.</li>}
        </ul>
        {moves.length > 0 && (
          <>
            <h4 className="aw">Movimientos</h4>
            <ul className="plain moves">
              {[...moves].reverse().map((m, i) => (
                <li key={i}>
                  <span className="muted small">{seasonLabel(m.season)}{m.day ? ` · día ${m.day}` : ' · verano'}</span>
                  <div>
                    <b>{KIND[m.kind] ?? m.kind}</b>{' '}
                    {m.kind === 'renovacion' ? `con ${m.to_name}` : m.kind === 'rescision' ? `con ${m.from_name}` : `${m.from_name ? `${m.from_name} → ` : ''}${m.to_name ?? 'agente libre'}`}
                    {m.fee > 0 && m.kind !== 'rescision' && <span className="muted"> · {eur(m.fee)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section>
        <h3>Por temporada</h3>
        <label className="row tight small"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> Resumido: una línea por temporada</label>
        {compact && seasons.length > 0 && <CompactSeasons seasons={seasons} />}
        {!compact && <Tabs<Grp> small value={grp} onChange={setGrp} options={[['basic', 'Básicas'], ['shoot', 'Tiro'], ['adv', 'Avanzadas']]} />}
        {seasons.length === 0 && <p className="muted">Sin estadísticas todavía.</p>}
        {!compact && seasons.map(([s, rows]) => (
          <div key={s} className="scard">
            <div className="shead">
              <b>{seasonLabel(s)}</b>
              {[...new Map(rows.map((r) => [r.club_id, r])).values()].map((r) => (
                <span key={r.club_id} className="sclub"><span className="sw" style={{ background: color(r.club_colors) }} />{r.club}</span>
              ))}
            </div>
            {rows.sort((a, b) => a.competition_id - b.competition_id || (a.stage === 'playoffs' ? 1 : -1)).map((r) => (
              <div key={`${r.comp}-${r.stage}-${r.club_id}`} className="srow">
                <div className="sl">
                  <span className={`compbadge c${r.competition_id}`}>{r.comp}{r.stage === 'playoffs' ? ' PO' : ''}</span>
                  <span className="muted small">{r.line.gp} PJ · {mins(r.line.sec, r.line.gp)} min</span>
                </div>
                <div className="snums">
                  {GROUPS[grp].map((g) => <span key={g.label}><b>{g.get(r.line)}</b><small>{g.label}</small></span>)}
                </div>
                <div className="muted small ssub">{SUB[grp](r.line)}</div>
              </div>
            ))}
          </div>
        ))}
        <p className="muted small">Promedios por partido <Tag kind="sim" />. VAL = valoración; WS = victorias aportadas; VA = valor añadido.</p>
      </section>
      {national && (
        <section>
          <h3>Con su selección · {national.nationName}</h3>
          <p className="small">{national.g} {national.g === 1 ? 'partido' : 'partidos'} · {f1(national.pts)} pts · {f1(national.reb)} reb · {f1(national.ast)} ast{national.medals.length ? ` · ${national.medals.join(' · ')}` : ''}</p>
          <div className="tbl">
            <table>
              <thead><tr><th className="l">Torneo</th><th>PJ</th><th>PTS</th><th>REB</th><th>AST</th><th className="l">Su selección</th></tr></thead>
              <tbody>
                {national.events.map((e) => <tr key={e.name}><td className="l">{e.name}</td><td>{e.g}</td><td>{f1(e.pts)}</td><td>{f1(e.reb)}</td><td>{f1(e.ast)}</td><td className="l">{e.result}</td></tr>)}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

/**
 * v0.16: una línea por temporada, en dos bloques: competiciones nacionales (liga, playoffs y copa) y europeas.
 * Medias por partido sumando todos sus clubes de esa temporada.
 */
function CompactSeasons({ seasons }: { seasons: [number, CareerRow[]][] }) {
  const euro = (r: CareerRow) => (r.competition_id >= 4 && r.competition_id <= 6) || r.competition_id === 14;
  const block = (title: string, pick: (r: CareerRow) => boolean) => {
    const rows = seasons.map(([s, rs]) => [s, rs.filter(pick)] as const).filter(([, rs]) => rs.length);
    if (!rows.length) return null;
    return (
      <>
        <h4>{title}</h4>
        <div className="tbl">
          <table>
            <thead><tr><th className="l">Temp.</th><th className="l">Club</th><th>PJ</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>ROB</th><th>TAP</th><th>PÉR</th><th>VAL</th><th>T2%</th><th>T3%</th><th>T1%</th><th>TS%</th><th>±/40</th>{RTG_COLS.map((c) => <th key={c.key} title={c.title}>{c.label}</th>)}<th title="Victorias añadidas sobre un jugador de reemplazo">VA</th></tr></thead>
            <tbody>
              {rows.map(([s, rs]) => {
                const l = sumLines(rs.map((r) => r.line));
                const g = Math.max(1, l.gp);
                const on = mergeOnCourt(rs.map((r) => r.line));
                return (
                  <tr key={s}>
                    <td className="l">{seasonLabel(s)}</td>
                    <td className="l">{[...new Set(rs.map((r) => r.club_short || r.club))].join(' / ')} <small className="muted">{[...new Set(rs.map((r) => r.comp))].join(', ')}</small></td>
                    <td>{l.gp}</td><td>{mins(l.sec, l.gp)}</td><td>{f1(l.pts / g)}</td><td>{f1(reb(l) / g)}</td><td>{f1(l.ast / g)}</td><td>{f1(l.stl / g)}</td><td>{f1(l.blk / g)}</td><td>{f1(l.tov / g)}</td><td>{f1(pir(l) / g)}</td>
                    <td>{pc(l.fga2 ? l.fgm2 / l.fga2 : null)}</td><td>{pc(l.fga3 ? l.fgm3 / l.fga3 : null)}</td><td>{pc(l.fta ? l.ftm / l.fta : null)}</td><td>{pc(l.fga2 + l.fga3 + l.fta ? l.pts / (2 * (l.fga2 + l.fga3 + 0.44 * l.fta)) : null)}</td>
                    <td>{l.sec >= 600 ? signed(Math.round((l.pm * 2400) / l.sec)) : '—'}</td>
                    {RTG_COLS.map((c) => <td key={c.key}>{c.show(on)}</td>)}
                    <td>{f1(rs.reduce((a, r) => a + (Number((r.line as { va?: number }).va) || 0), 0))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
    );
  };
  return (
    <>
      {block('Competiciones nacionales', (r) => !euro(r))}
      {block('Competiciones europeas', euro)}
    </>
  );
}
