/** Premios, récords, historia de los clubes e informe de jóvenes. */
import { RecapPicker } from './recap';
import { useState } from 'react';
import type * as AW from '../core/awards';
import { COMP_INFO } from '../core/names';
import { call } from '../db/client';
import { Face } from './Face';
import { CupoTag, Loading, type Nav, Tabs, f1, seasonLabel, shortName, useData, useSticky, Toast } from './kit';
import { ClubLegends } from './legacy';
import { eur } from './market';

const AWARD_LABEL: Record<string, string> = {
  mvp: 'MVP de la temporada', joven: 'Mejor joven (≤ 22)', defensor: 'Mejor defensor', sexto: 'Mejor sexto hombre',
  mejorado: 'Más mejorado', quinteto: 'Quinteto ideal', mvp_final: 'MVP de la final',
};
const AWARD_ORDER = ['mvp', 'quinteto', 'joven', 'defensor', 'sexto', 'mejorado'];
const VALUE_LABEL: Record<string, string> = { mvp: 'puntuación', joven: 'VA', defensor: 'puntuación', sexto: 'VA', mejorado: 'media', quinteto: '', mvp_final: 'VAL' };

type Awards = { seasons: number[]; season: number; rows: ReturnType<typeof AW.awardsView>; months: ReturnType<typeof AW.monthAwards> };
const MONTH_NAME = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export function AwardsView({ nav, myClub }: { nav: Nav; myClub: number }) {
  const [season, setSeason] = useState<number | undefined>(undefined);
  const { data, error } = useData<Awards>('awards', { season }, [season]);
  if (!data) return <Loading error={error} />;
  if (!data.seasons.length) return <section><p className="muted">Los premios se entregan al terminar cada competición: las europeas y la Copa con su final; la liga, al cerrar la temporada.</p></section>;
  const row = (r: Awards['rows'][number], big = false) => (
    <li key={`${r.award}-${r.rank}-${r.player_id}`} className={`tap award ${r.club_id === myClub ? 'me' : ''}`} onClick={() => nav.player(r.player_id)}>
      {big && <Face id={r.player_id} nationality={r.nationality} age={data.season - r.birth_year} size={30} />}
      <span>{r.award !== 'quinteto' && r.award !== 'quinteto2' && r.award !== 'mvp_final' ? <b className="muted">{r.rank}. </b> : <span className="muted">{r.pos1} </span>}{r.name} <span className="muted">{r.club ?? ''}</span></span>
      {VALUE_LABEL[r.award] ? <b className="small">{r.award === 'mejorado' ? `+${Math.round(r.value)}` : f1(r.value)}</b> : <span />}
    </li>
  );
  return (
    <div>
      <div className="row">
        <select value={data.season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Temporada">
          {data.seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}
        </select>
      </div>
      {[1, 2, 4, 5, 14, 3, 6].map((comp) => {
        const rows = data.rows.filter((r) => r.competition_id === comp);
        const months = (data.months ?? []).filter((m) => m.competition_id === comp);
        if (!rows.length && !months.length) return null;
        return (
          <section key={comp}>
            <h3>{COMP_INFO[comp]!.name}</h3>
            {AWARD_ORDER.map((a) => {
              const xs = rows.filter((r) => r.award === a);
              if (!xs.length) return null;
              return (
                <div key={a}>
                  <h4 className="aw">{AWARD_LABEL[a]}</h4>
                  <ul className="plain awards">{xs.map((r) => row(r, a === 'mvp' && r.rank === 1))}</ul>
                </div>
              );
            })}
            {months.length > 0 && (
              <div>
                <h4 className="aw">Jugador del mes</h4>
                <ul className="plain awards">
                  {months.map((m) => (
                    <li key={m.month} className={`tap award ${m.club_id === myClub ? 'me' : ''}`} onClick={() => nav.player(m.player_id)}>
                      <span><span className="muted">{MONTH_NAME[Number(m.month.slice(5, 7)) - 1]} </span>{m.name} <span className="muted">{m.club ?? ''}</span></span>
                      <b className="small">{Math.round(m.value)} VAL</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}
      {data.rows.some((r) => r.award === 'mvp_final') && (
        <section>
          <h3>MVP de las finales</h3>
          <ul className="plain awards">
            {data.rows.filter((r) => r.award === 'mvp_final').map((r) => (
              <li key={r.competition_id} className={`tap award ${r.club_id === myClub ? 'me' : ''}`} onClick={() => nav.player(r.player_id)}>
                <span><span className="muted">{COMP_INFO[r.competition_id]?.short} </span>{r.name} <span className="muted">{r.club}</span></span>
                <b className="small">{Math.round(r.value)} VAL</b>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="muted small">MVP: victorias añadidas + 0,12 × valoración por partido + 0,05 × victorias del equipo. Hace falta jugar la mitad de los partidos. Detalles en Datos › Fórmulas.</p>
    </div>
  );
}

type Rec = ReturnType<typeof AW.records>;
const GAME_CATS: [keyof Rec['game'], string][] = [['pts', 'Puntos'], ['reb', 'Rebotes'], ['ast', 'Asistencias'], ['val', 'Valoración'], ['t3', 'Triples'], ['stl', 'Robos'], ['blk', 'Tapones']];
const SEASON_CATS: [keyof Rec['season'], string][] = [['pts', 'Puntos por partido'], ['reb', 'Rebotes por partido'], ['ast', 'Asistencias por partido'], ['val', 'Valoración por partido']];
const CAREER_CATS: [keyof Rec['career'], string][] = [['pts', 'Puntos'], ['reb', 'Rebotes'], ['ast', 'Asistencias'], ['stl', 'Robos'], ['blk', 'Tapones'], ['t3', 'Triples'], ['gp', 'Partidos'], ['dd', 'Dobles-dobles'], ['td', 'Triples-dobles']];

export function RecordsView({ nav }: { nav: Nav }) {
  const [scope, setScope] = useSticky<'game' | 'season' | 'career'>('rec.scope', 'game');
  const [cat, setCat] = useSticky('rec.cat', 'pts');
  const { data, error } = useData<Rec>('records', null, []);
  if (!data) return <Loading error={error} />;
  const cats = scope === 'game' ? GAME_CATS : scope === 'season' ? SEASON_CATS : CAREER_CATS;
  const key = cats.some(([k]) => k === cat) ? cat : cats[0]![0];
  const rows = (data[scope] as Record<string, { v: number; player_id: number; name: string; club?: string; season?: number; game_id?: number; rival?: string; gp?: number; seasons?: number; retired?: number }[]>)[key] ?? [];
  return (
    <section>
      <Tabs<'game' | 'season' | 'career'> small value={scope} onChange={setScope} options={[['game', 'En un partido'], ['season', 'En una temporada'], ['career', 'En su carrera']]} />
      <div className="row">
        <select value={key} onChange={(e) => setCat(e.target.value)} aria-label="Categoría">
          {cats.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <ol className="leaders">
        {rows.map((r, i) => (
          <li key={i} className="tap" onClick={() => (scope === 'game' && r.game_id ? nav.game(r.game_id) : nav.player(r.player_id))}>
            <span>
              {r.name}{' '}
              <span className="muted">
                {scope === 'game' ? `${r.club} vs ${r.rival} · ${seasonLabel(r.season!)}` : scope === 'season' ? `${r.club} · ${seasonLabel(r.season!)} · ${r.gp} PJ` : `${r.gp ? `${r.gp} PJ · ` : ''}${r.seasons} temp.${r.retired ? ' · retirado' : ''}`}
              </span>
            </span>
            <b>{scope === 'season' ? f1(r.v) : Math.round(r.v).toLocaleString('es-ES')}</b>
          </li>
        ))}
      </ol>
      {rows.length === 0 && <p className="muted">Todavía no hay datos.</p>}
      <p className="muted small">Todas las competiciones simuladas. Por temporada: liga regular con al menos 20 partidos.</p>
    </section>
  );
}

type Hist = ReturnType<typeof AW.clubHistory>;
/** v0.43: con quién hay cuentas pendientes y cómo va el balance en la partida. */
function Rivals({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data } = useData<{ id: number; name: string; level: number; label: string; why: string | null; w: number; l: number }[]>('rivals', { clubId }, [clubId]);
  if (!data?.length) return null;
  return (
    <section>
      <h3>Rivales</h3>
      <ul className="plain sumlist rc-list">
        {data.map((r) => <li key={r.id} className="tap" onClick={() => nav.club(r.id)}><span>{r.name}<small className="muted">{r.label}{r.why ? ` · ${r.why}` : ''}</small></span><b><i className="heat" aria-label={`Rivalidad ${r.level} de 3`}>{'●'.repeat(r.level)}<u>{'●'.repeat(3 - r.level)}</u></i> {r.w + r.l ? `${r.w}-${r.l}` : ''}</b></li>)}
      </ul>
    </section>
  );
}

export function ClubHistory({ clubId, nav, mine = false }: { clubId: number; nav: Nav; mine?: boolean }) {
  const { data, error } = useData<Hist>('clubHistory', { clubId }, [clubId]);
  if (!data) return <Loading error={error} />;
  const won = data.titles.filter((t) => t.kind === 'campeón');
  return (
    <div>
      <section>
        <h3>Palmarés</h3>
        {won.length === 0 ? <p className="muted">Aún sin títulos en esta partida.</p> : <TrophyCase titles={won} />}
        {data.titles.some((t) => t.kind === 'finalista') && (
          <p className="muted small">Finalista: {data.titles.filter((t) => t.kind === 'finalista').map((t) => `${COMP_INFO[t.competition_id]?.short ?? ''} ${seasonLabel(t.season)}`).join(' · ')}</p>
        )}
      </section>
      {mine && <RecapPicker nav={nav} />}
      <Rivals clubId={clubId} nav={nav} />
      <ClubLegends clubId={clubId} nav={nav} part="records" />
      <section>
        <h3>Temporada a temporada</h3>
        {data.seasons.length === 0 ? <p className="muted">Sin partidos jugados todavía.</p> : (
          <div className="tbl">
            <table>
              <thead><tr><th className="l">Temp.</th><th className="l">Liga</th><th>Pos.</th><th>G</th><th>P</th><th>Dif.</th></tr></thead>
              <tbody>
                {data.seasons.map((s) => (
                  <tr key={`${s.season}-${s.competition_id}`}>
                    <td className="l">{seasonLabel(s.season)}</td>
                    <td className="l">{COMP_INFO[s.competition_id]?.short}</td>
                    <td>{s.pos ?? '—'}</td><td>{s.w}</td><td>{s.l}</td>
                    <td>{s.pf - s.pa > 0 ? '+' : ''}{s.pf - s.pa}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ClubLegends clubId={clubId} nav={nav} part="ranking" />
    </div>
  );
}

type Youth = ReturnType<typeof AW.youthReport>;
type Msg = { ok: boolean; message: string } | null;
export function YouthReport({ nav, myClub }: { nav: Nav; myClub: number }) {
  const [maxAge, setMaxAge] = useSticky('yr.age', 21);
  const [where, setWhere] = useSticky<'todos' | 'clubes' | 'canteras' | 'libres'>('yr.where', 'todos');
  const { data, error, reload } = useData<Youth>('youthReport', { maxAge }, [maxAge]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const act = async (op: string, args: unknown) => {
    setBusy(true);
    setMsg(await call<Msg>(op, args));
    setBusy(false);
    reload();
  };
  const rows = data.rows.filter((r) => where === 'todos' || (where === 'clubes' ? r.club_id !== null : where === 'canteras' ? r.youth > 0 : r.club_id === null && !r.youth));
  return (
    <div>
      <section>
        <h3>Informe de jóvenes</h3>
        <p className="muted small">
          Los mejores jóvenes de España y Europa ordenados por el potencial que estiman tus ojeadores. «Ojear» ({eur(data.scoutCost)}) afina mucho la estimación y lo añade a tu seguimiento.
          A los juveniles de otras canteras te los puedes llevar en verano pagando la compensación por formación.
        </p>
        <div className="row">
          <select value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} aria-label="Edad máxima">
            {[19, 21, 23].map((a) => <option key={a} value={a}>Hasta {a} años</option>)}
          </select>
          <select value={where} onChange={(e) => setWhere(e.target.value as typeof where)} aria-label="Dónde">
            <option value="todos">Todos</option><option value="clubes">En clubes</option><option value="canteras">En canteras</option><option value="libres">Libres</option>
          </select>
        </div>
      </section>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      <section>
        {rows.map((r) => (
          <div key={r.id} className="youth">
            <span className="tap" onClick={() => nav.player(r.id)}>
              {r.origin !== 'real' ? <Face id={r.id} nationality={r.nationality} age={r.age} size={38} /> : <span className="face" style={{ width: 38, height: 57 }} />}
            </span>
            <div className="info tap" onClick={() => nav.player(r.id)}>
              <b>{r.watched ? '★ ' : ''}{shortName(r.name)}</b> <CupoTag nationality={r.nationality} />
              <div className="muted small">{r.pos1}{r.pos2 ? `/${r.pos2}` : ''} · {r.age} años · {r.club ?? (r.youth_club ? `cantera ${r.youth_club}` : 'libre')}</div>
              <div className="small">
                Media <b>{r.ovr}</b> · Potencial <b className={r.potential_est >= 75 ? 'good' : ''}>{r.potential_est}</b>{r.scouted ? <span className="good"> ✓ ojeado</span> : <span className="muted"> (estimado)</span>}
                {r.line && r.line.gp > 0 && <span className="muted"> · {f1(r.line.pts / r.line.gp)} pts</span>}
              </div>
            </div>
            <div className="acts">
              {!r.scouted && r.club_id !== myClub && r.youth !== myClub && <button className="sec" disabled={busy} onClick={() => act('scout', { id: r.id, clubId: myClub })}>Ojear</button>}
              {r.signFee !== null && <button disabled={busy} onClick={() => { if (confirm(`Compensación por formación: ${eur(r.signFee)}. ¿Llevarlo a tu cantera?`)) void act('signYouth', { id: r.id, clubId: myClub }); }}>A mi cantera</button>}
              {!r.watched && r.club_id !== myClub && <button className="sec" disabled={busy} onClick={async () => { await call('watch', { id: r.id, on: true }); reload(); }}>Seguir</button>}
            </div>
          </div>
        ))}
        {rows.length === 0 && <p className="muted">Nadie con estos filtros.</p>}
      </section>
    </div>
  );
}

/* ───────────── Comparar jugadores ───────────── */

import { ATTRS, GROUP_LABEL, type AttrGroup } from '../core/attributes';
import type * as Q from '../core/queries';

type PD = ReturnType<typeof Q.playerDetail>;
type SquadRow = { id: number; name: string; pos1: string; ovr: number };

/** Compara a un jugador con uno de tu plantilla: media, atributos por grupos y estadísticas por partido. */
export function PlayerCompare({ a, myClub, nav }: { a: PD; myClub: number; nav: Nav }) {
  const squad = useData<{ players: SquadRow[] }>('squad', { clubId: myClub }, [myClub]);
  const others = (squad.data?.players ?? []).filter((p) => p.id !== Number(a.player.id));
  const samePos = others.filter((p) => p.pos1 === a.player.pos1).sort((x, y) => y.ovr - x.ovr);
  const [bId, setBId] = useState<number | null>(null);
  const pick = bId ?? samePos[0]?.id ?? others[0]?.id ?? null;
  const b = useData<PD>('player', { id: pick }, [pick]);
  if (!squad.data) return <Loading error={squad.error} />;
  if (pick === null) return <p className="muted">No hay nadie en tu plantilla con quien comparar.</p>;
  if (!b.data || Number(b.data.player.id) !== pick) return <Loading error={b.error} />;
  const B = b.data;
  const cur = (d: PD) => d.career.filter((c) => c.season === d.season && c.stage === 'regular')[0]?.line ?? null;
  const la = cur(a);
  const lb = cur(B);
  const per = (l: ReturnType<typeof cur>, f: (l: NonNullable<ReturnType<typeof cur>>) => number) => (l && l.gp ? f(l) / l.gp : null);
  const groupAvg = (d: PD, g: AttrGroup) => {
    const ks = ATTRS.filter((x) => x.group === g);
    return ks.reduce((s, k) => s + d.attrs[k.key], 0) / ks.length;
  };
  const rows: [string, number | null, number | null, (x: number | null) => string][] = [
    ['Media', a.ovr, B.ovr, (x) => (x === null ? '—' : String(Math.round(x)))],
    ['Potencial estimado', Number(a.player.potential_est), Number(B.player.potential_est), (x) => (x === null ? '—' : String(Math.round(x)))],
    ['Edad', a.age, B.age, (x) => (x === null ? '—' : String(x))],
    ...(['off', 'def', 'fis', 'men'] as AttrGroup[]).map((g) => [`${GROUP_LABEL[g]} (media)`, groupAvg(a, g), groupAvg(B, g), (x: number | null) => (x === null ? '—' : String(Math.round(x)))] as [string, number, number, (x: number | null) => string]),
    ['Puntos', per(la, (l) => l.pts), per(lb, (l) => l.pts), f1],
    ['Rebotes', per(la, (l) => l.orb + l.drb), per(lb, (l) => l.orb + l.drb), f1],
    ['Asistencias', per(la, (l) => l.ast), per(lb, (l) => l.ast), f1],
    ['Valoración', per(la, (l) => l.pir), per(lb, (l) => l.pir), f1],
    ['Minutos', per(la, (l) => l.sec / 60), per(lb, (l) => l.sec / 60), f1],
    ['TS%', la?.ts ?? null, lb?.ts ?? null, (x) => (x === null ? '—' : `${(x * 100).toFixed(1).replace('.', ',')}`)],
    ['Victorias añadidas', la?.va ?? null, lb?.va ?? null, f1],
  ];
  const lower = new Set(['Edad']);
  return (
    <section>
      <div className="row">
        <span className="muted small">Comparar con</span>
        <select value={pick} onChange={(e) => setBId(Number(e.target.value))} aria-label="Jugador de tu plantilla">
          {[...samePos, ...others.filter((p) => p.pos1 !== a.player.pos1)].map((p) => <option key={p.id} value={p.id}>{p.name} · {p.pos1} · {p.ovr}</option>)}
        </select>
      </div>
      <div className="tbl">
        <table className="cmp">
          <thead><tr><th className="l"> </th><th>{shortName(String(a.player.name))}</th><th className="tap" onClick={() => nav.player(pick)}>{shortName(String(B.player.name))} ›</th></tr></thead>
          <tbody>
            {rows.map(([label, x, y, fmt]) => {
              const better = x === null || y === null || Math.abs(x - y) < 1e-9 ? 0 : (x > y) !== lower.has(label) ? 1 : 2;
              return (
                <tr key={label}>
                  <td className="l">{label}</td>
                  <td className={better === 1 ? 'good b' : ''}>{fmt(x)}</td>
                  <td className={better === 2 ? 'good b' : ''}>{fmt(y)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3>Atributos</h3>
      {ATTRS.map((k) => {
        const x = a.attrs[k.key];
        const y = B.attrs[k.key];
        return (
          <div key={k.key} className="cmpbar">
            <span className={x > y ? 'good b' : ''}>{x}</span>
            <div className="bars"><i style={{ width: `${x}%` }} className="l" /><i style={{ width: `${y}%` }} className="r" /></div>
            <span className={y > x ? 'good b' : ''}>{y}</span>
            <small>{k.label}</small>
          </div>
        );
      })}
      <p className="muted small">Arriba de cada barra, este jugador (naranja); abajo, el tuyo (azul). Estadísticas: liga regular de esta temporada.</p>
    </section>
  );
}

/** v0.27: vitrina: un trofeo por competición con las veces que se ha ganado y las temporadas. */
const TROPHY_STYLE: Record<number, { shape: 'cup' | 'tall' | 'ball' | 'star'; color: string }> = {
  1: { shape: 'cup', color: '#d9dee6' }, 2: { shape: 'cup', color: '#c9a86a' }, 3: { shape: 'tall', color: '#e8c25a' }, 4: { shape: 'ball', color: '#d9dee6' },
  5: { shape: 'tall', color: '#9fb4c9' }, 6: { shape: 'star', color: '#e2675a' }, 14: { shape: 'ball', color: '#5b8de8' }, 16: { shape: 'star', color: '#e8b04a' },
  12: { shape: 'tall', color: '#e8c25a' }, 22: { shape: 'cup', color: '#9fb4c9' },
};
function TrophySvg({ shape, color }: { shape: string; color: string }) {
  const base = <><rect x="14" y="52" width="20" height="5" rx="1" fill="#555" /><rect x="11" y="57" width="26" height="6" rx="1" fill="#eee" /></>;
  if (shape === 'tall') return <svg viewBox="0 0 48 64" width="40" height="54"><path d="M12 4h24l-6 30h-12z" fill={color} /><rect x="21" y="34" width="6" height="16" fill={color} />{base}</svg>;
  if (shape === 'ball') return <svg viewBox="0 0 48 64" width="40" height="54"><circle cx="24" cy="18" r="13" fill={color} /><path d="M18 30q6 8 0 18M30 30q-6 8 0 18" stroke={color} strokeWidth="4" fill="none" /><rect x="20" y="46" width="8" height="6" fill={color} />{base}</svg>;
  if (shape === 'star') return <svg viewBox="0 0 48 64" width="40" height="54"><path d="M24 3l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill={color} /><rect x="21" y="34" width="6" height="16" fill={color} />{base}</svg>;
  return <svg viewBox="0 0 48 64" width="40" height="54"><path d="M10 6h28v12a14 14 0 0 1-28 0z" fill={color} /><path d="M10 9H4v5a8 8 0 0 0 8 8M38 9h6v5a8 8 0 0 1-8 8" stroke={color} strokeWidth="3" fill="none" /><rect x="21" y="32" width="6" height="18" fill={color} />{base}</svg>;
}
export function TrophyCase({ titles }: { titles: { season: number; competition_id: number }[] }) {
  const by = new Map<number, number[]>();
  for (const t of titles) by.set(t.competition_id, [...(by.get(t.competition_id) ?? []), t.season]);
  const order = [...by.keys()].sort((a, b) => (by.get(b)!.length - by.get(a)!.length) || a - b);
  return (
    <div className="trophies">
      {order.map((c) => {
        const st = TROPHY_STYLE[c] ?? { shape: 'cup', color: '#d9dee6' };
        const ss = by.get(c)!.sort((a, b) => a - b);
        return (
          <div key={c} className="trophy">
            <TrophySvg shape={st.shape} color={st.color} />
            <b className="tcount">{ss.length}</b>
            <div className="tname">{COMP_INFO[c]?.name ?? 'Título'}</div>
            <div className="tyears muted">{ss.map((x) => seasonLabel(x).replace(/^20/, '').replace('-20', '-')).join(' · ')}</div>
          </div>
        );
      })}
    </div>
  );
}
