/** Mercado: jugadores de toda la liga, contrato y operaciones de un jugador, finanzas del club y noticias. */
import { InvestorCard } from './investors';
import { useMemo, useState } from 'react';
import { type StyleKey, styleFit, styleScores } from '../core/style';
import type * as Q from '../core/queries';
import { fga, fgm, reb } from '../core/stats';
import { call } from '../db/client';
import { TradePanel } from './trade';
import { CUPO_RULES, cupoOf } from '../core/names';
import { ATTRS, type AttrKey } from '../core/attributes';
import { ARCHETYPES, type ArchetypeKey } from '../core/archetype';
import { SuggestionsView } from './advisor';
import { YouthReport } from './history';
import { PrecontractView } from './loans';
import { OrgPanel } from './org';
import { ovrClass } from './screens';
import { RTG_COLS, type Col, CupoTag, Linked, Loading, type Nav, notifyChange, posSort, shortName, useChangeTick, useSticky, Table, Tabs, Tag, f1, f2, mins, pc, pcRaw, seasonLabel, signed, useData, useEntities } from './kit';
import { Fold } from './shell';

export const eur = (x: number | null | undefined) =>
  x === null || x === undefined ? '—' : Math.abs(x) < 500 ? '0 €' : Math.abs(x) >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000).toLocaleString('es-ES')} mil €`;
const untilLabel = (y: number | null) => (y === null ? '—' : seasonLabel(y));

type Euro = { comp: number; name: string; out: boolean; champion: boolean } | null;
/** v0.42: la competición europea de un club, a la vista. */
export function EuroTag({ euro }: { euro: Euro }) {
  if (!euro) return <span className="muted small">No juega en Europa</span>;
  return <span className={`pill ${euro.out ? 'euout' : ''}`}>{euro.name}{euro.champion ? ' · campeón' : euro.out ? ' · eliminado' : ''}</span>;
}

type LoanOpt = { club_id: number; name: string; comp: number; compShort: string; rank: number; role: string; minutes: number; share: number; teamOvr: number; euro: Euro };
/** Ceder a un jugador: clubes españoles que lo quieren y el papel que tendría allí. */
function LoanOutPanel({ id, onDone, onCancel }: { id: number; onDone: (r: Result) => void; onCancel: () => void }) {
  const { data, error } = useData<LoanOpt[]>('loanOptions', { id }, [id]);
  const { data: fee } = useData<number>('optionFee', { id }, [id]);
  const [busy, setBusy] = useState(false);
  const [option, setOption] = useState(false);
  const [eu, setEu] = useState<number | 'si' | ''>('');
  if (!data) return <Loading error={error} />;
  const alive = data.filter((o) => o.euro && !o.euro.out);
  const comps = [...new Map(alive.map((o) => [o.euro!.comp, o.euro!.name])).entries()].sort((a, b) => a[0] - b[0]);
  const list = (eu === '' ? data : alive.filter((o) => eu === 'si' || o.euro!.comp === eu)).slice(0, 20);
  return (
    <div className="card">
      <p className="small">Hasta final de temporada. Los menores de 24 que juegan 20 minutos o más mejoran algo más; los que no juegan, se estancan. Lo puedes recuperar con el mercado abierto. Arriba, donde jugaría más en un equipo de más nivel.</p>
      {data.length === 0 && <p className="muted">Ningún club lo quiere ahora mismo (o no le cabe en el cupo o la plantilla).</p>}
      {data.length > 0 && <label className="check"><input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} /> Con opción de compra{fee ? ` por ${eur(fee)}` : ''} (si le va bien allí, lo compran al acabar la temporada)</label>}
      {comps.length > 0 && (
        <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0' }}>Competición europea
          <select value={String(eu)} onChange={(e) => setEu(e.target.value === '' || e.target.value === 'si' ? e.target.value : Number(e.target.value))}>
            <option value="">da igual</option><option value="si">que juegue en Europa</option>
            {comps.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </label>
      )}
      <ul className="plain">
        {list.map((o) => (
          <li key={o.club_id} className="row tight" style={{ justifyContent: 'space-between' }}>
            <span><b>{o.name}</b> <EuroTag euro={o.euro} /><br /><span className="muted small">{o.compShort} · media del equipo {o.teamOvr.toFixed(1).replace('.', ',')} · sería su {o.rank}º · {o.role.replace('rotacion', 'rotación')} (~{o.minutes} min) · paga el {Math.round(o.share * 100)} %</span></span>
            <button className="sec" disabled={busy} onClick={async () => { setBusy(true); onDone(await call<Result>('loanOut', { id, clubId: o.club_id, option })); setBusy(false); }}>Ceder</button>
          </li>
        ))}
      </ul>
      <button className="sec" onClick={onCancel}>Cancelar</button>
    </div>
  );
}

/** v0.38: lo que hay que vender para los sueldos del año que viene, si es lo normal en tu club y con quién se cubriría. */
function CoverHint({ gap, habit, cover }: { gap: number; habit: number; cover: { id: number; name: string; ovr: number; value: number; salary: number }[] | null }) {
  return (
    <p className="small">
      Para pagar los sueldos ya firmados del año que viene hay que vender por <b className={gap > habit ? 'bad' : ''}>{eur(gap)}</b>.
      {habit > 0 && <> Sueles sacar <b>{eur(habit)}</b> al año con los traspasos{gap <= habit ? ', así que vas bien' : ''}.</>}
      {cover && cover.length > 0 && <> Lo cubrirías vendiendo a {cover.map((p, i) => <span key={p.id}>{i ? (i === cover.length - 1 ? ' y ' : ', ') : ''}<b>{shortName(p.name)}</b> ({p.ovr}; vale {eur(p.value)} y cobra {eur(p.salary)})</span>)}.</>}
    </p>
  );
}

/** Dinero disponible siempre a la vista: caja para traspasos y margen salarial. Se puede pasar caja a salarios. */
export function MoneyBar({ clubId }: { clubId: number }) {
  const tick = useChangeTick();
  const { data } = useData<{ cash: number; budget: number; payroll: number; extra: number; next?: boolean; auto: boolean; room: number; nextEnd?: number; habit?: number; cover?: { id: number; name: string; ovr: number; value: number; salary: number }[] | null }>('money', { clubId }, [clubId, tick]);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(500_000);
  const [msg, setMsg] = useState<Result | null>(null);
  const [pending, setPending] = useState<boolean | null>(null);
  if (!data) return null;
  const room = data.room;
  const move = async (x: number) => {
    const r = await call<Result>('moveCash', { clubId, amount: x });
    setMsg(r);
    if (r.ok) notifyChange();
  };
  const setAuto = async (on: boolean) => {
    setPending(on);
    const r = await call<Result>('setCashAuto', { on });
    setMsg(r);
    notifyChange();
  };
  const autoOn = pending ?? data.auto;
  if (pending !== null && pending === data.auto) setTimeout(() => setPending(null), 0);
  return (
    <>
      <div className="moneybar" role="status">
        {data.auto && !data.next
          ? <span title="Caja más lo que queda del presupuesto: sirve para fichajes y para sueldos"><small>Disponible</small><b className={data.room < 0 ? 'bad' : ''}>{eur(data.room)}</b></span>
          : <><span><small>{data.next ? 'Caja al cerrar' : 'Caja'}</small><b className={data.cash < 0 ? 'bad' : ''}>{eur(data.cash)}</b></span>
            <span><small>{data.auto ? 'Para sueldos, con la caja' : 'Margen salarial'}</small><b className={room < 0 ? 'bad' : room < 100_000 ? 'warn' : 'good'}>{eur(room)}</b></span></>}
        <span><small>{data.next ? 'Sueldos del año que viene' : 'Sueldos este año'}</small><b>{eur(data.payroll)}</b></span>
        {data.nextEnd !== undefined && !data.next && <span title="Lo que hay que vender para pagar los sueldos ya firmados del año que viene (o lo que quedará en caja), sin contar ventas ni premios. En rojo solo si es más de lo que sueles sacar vendiendo en un año"><small>{data.nextEnd < 0 ? 'Por vender este año' : 'El año que viene quedan'}</small><b className={data.nextEnd >= 0 ? 'good' : data.nextEnd + (data.habit ?? 0) >= 0 ? '' : 'bad'}>{eur(Math.abs(data.nextEnd))}</b></span>}
        <button className="sec mbtn" aria-expanded={open} onClick={() => setOpen(!open)} title="Caja y sueldos">⇄</button>
      </div>
      {open && (
        <div className="card movecash">
          <label className="chk small"><input type="checkbox" checked={autoOn} disabled={pending !== null} onChange={(e) => void setAuto(e.target.checked)} /><span><b>Caja común</b>: la caja paga sola los sueldos que no quepan en el presupuesto</span></label>
          <p className="small muted">
            {data.auto
              ? 'Con la caja común no tienes que pasar dinero: al fichar o renovar, lo que no quepa en el presupuesto salarial sale de la caja. Lo que no gastes vuelve a la caja al acabar la temporada, y al empezar la siguiente se vuelve a cubrir lo que haga falta.'
              : 'La caja (ventas, premios, taquilla) también puede pagar sueldos: pasa la cantidad que quieras al presupuesto salarial de esta temporada. Lo que no gastes vuelve a la caja al acabar.'}
            {data.extra > 0 && <> Esta temporada la caja ya cubre <b>{eur(data.extra)}</b> de sueldos.</>}
          </p>
          {data.nextEnd !== undefined && data.nextEnd < 0 && !data.next && <CoverHint gap={-data.nextEnd} habit={data.habit ?? 0} cover={data.cover ?? null} />}
          {!data.next && !data.auto && (
            <>
              <MoneyInput label="Cantidad" value={amount} onChange={setAmount} step={100_000} />
              <div className="row">
                <button onClick={() => void move(amount)} disabled={amount <= 0 || amount > data.cash}>Pasar a salarios</button>
                {data.extra > 0 && <button className="sec" onClick={() => void move(-Math.min(amount, data.extra))}>Devolver a la caja</button>}
              </div>
            </>
          )}
          {!data.next && data.auto && Math.min(data.extra, data.budget - data.payroll) >= 5_000 && (
            <div className="row"><button className="sec" onClick={() => void move(-Math.floor(Math.min(data.extra, data.budget - data.payroll) / 5_000) * 5_000)}>Devolver a la caja lo que no se usa</button></div>
          )}
          {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.message}</p>}
        </div>
      )}
    </>
  );
}

/* ───────────────────────────── Jugadores de la liga ───────────────────────────── */

type PRow = ReturnType<typeof Q.allPlayers>[number];
type Grp = 'basic' | 'shoot' | 'adv' | 'market';
/** v0.43: liga (el número es el de la competición) y situación. */
type League = 'acb' | 'feb' | 'europa' | 'todas' | 'instituto' | '7' | '8' | '9' | '10' | '11' | 'otras' | '12' | '13' | '15';
type Sit = 'reco' | 'pre' | 'todos' | 'libres' | 'transferibles' | 'seguidos' | 'acaban' | 'doble';
const LEAGUES: [string, [League, string][]][] = [
  ['España', [['acb', 'Liga ACB'], ['feb', 'Primera FEB']]],
  ['Europa', [['europa', 'Toda Europa'], ['7', 'Francia'], ['8', 'Italia'], ['9', 'Alemania'], ['10', 'Turquía'], ['11', 'Grecia'], ['otras', 'Otros clubes de Europa']]],
  ['Estados Unidos', [['12', 'NBA'], ['15', 'G League'], ['13', 'NCAA'], ['instituto', 'Instituto']]],
  ['', [['todas', 'Todas las ligas']]],
];
const SITS: [Sit, string][] = [['todos', 'Todos'], ['reco', 'Para ti'], ['pre', 'Próximo año'], ['libres', 'Agentes libres'], ['transferibles', 'Transferibles'], ['acaban', 'Acaban contrato'], ['seguidos', '★ Seguidos'], ['doble', 'Contrato doble']];
const inLeague = (r: PRow, l: League): boolean => {
  if (l === 'instituto' || r.hs) return l === 'instituto' && r.hs;
  if (l === 'todas') return true;
  if (l === 'acb' || l === 'feb') return r.comp === (l === 'acb' ? 1 : 2);
  const eu = r.club_id !== null && r.country !== 'ES' && (r.comp === null || (r.comp >= 3 && r.comp <= 11) || r.comp === 14);
  return l === 'europa' ? eu : l === 'otras' ? eu && !(r.comp !== null && r.comp >= 7 && r.comp <= 11) : r.comp === Number(l);
};
const inSit = (r: PRow, s: Sit, myClub: number, season: number): boolean =>
  r.hs || s === 'todos' || (s === 'libres' ? r.club_id === null : s === 'transferibles' ? r.out > 0 && r.club_id !== myClub : s === 'seguidos' ? r.watched : s === 'acaban' ? r.until !== null && r.until <= season && r.club_id !== myClub : r.two !== null);

export function PlayersScreen({ nav, myClub }: { nav: Nav; myClub: number }) {
  const { data, error } = useData<PRow[]>('allPlayers', null, []);
  // v0.16: encaje de cada jugador con el estilo de tu táctica (0-99), para ordenar por él.
  const { data: sw } = useData<Record<StyleKey, number>>('myStyleWeights', null, []);
  const fitOf = useMemo(() => {
    const m = new Map<number, number>();
    if (data && sw) for (const r of data) m.set(r.id, styleFit(styleScores(r.attrs, r.height_cm), sw).fit);
    return m;
  }, [data, sw]);
  // v0.43: una sola lista con dos filtros: la liga y la situación.
  const [league, setLeague] = useSticky<League>('pl.league', 'acb');
  const [sit, setSit] = useSticky<Sit>('pl.sit', 'todos');
  const [youth, setYouth] = useSticky('pl.youth', false);
  const { data: now } = useData<{ season: number }>('clock', null, []);
  const season = now?.season ?? 0;
  const [cupo, setCupo] = useSticky('pl.cupo', '');
  const [poss, setPoss] = useSticky<string[]>('pl.poss', []);
  const [minAge, setMinAge] = useSticky('pl.agemin', 16);
  const [maxAge, setMaxAge] = useSticky('pl.age', 40);
  const [minGp, setMinGp] = useSticky('pl.gp', 0);
  const [minOvr, setMinOvr] = useSticky('pl.ovr', 0);
  const [arch, setArch] = useSticky('pl.arch', '');
  const [conds, setConds] = useSticky<[AttrKey, number][]>('pl.conds', []);
  const [maxFee, setMaxFee] = useSticky('pl.fee', 0);
  const [maxSal, setMaxSal] = useSticky('pl.sal', 0);
  const [more, setMore] = useSticky('pl.more', false);
  const [q, setQ] = useSticky('pl.q', '');
  const [group, setGroup] = useSticky<Grp>('pl.group', 'basic');
  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.filter((r) =>
      inLeague(r, league) && inSit(r, sit, myClub, season) &&
      (!cupo || cupoOf(r.nationality) === cupo) &&
      (!poss.length || poss.includes(r.pos1) || (r.pos2 !== null && poss.includes(r.pos2))) &&
      (r.age >= minAge || r.hs) && r.age <= maxAge && (r.line?.gp ?? 0) >= minGp && r.ovr >= minOvr &&
      (!arch || r.archs.includes(arch as ArchetypeKey)) &&
      conds.every(([k, v]) => r.attrs[k] >= v) &&
      (!maxFee || r.club_id === null || r.value <= maxFee) &&
      (!maxSal || (r.salary ?? r.ask) <= maxSal) &&
      (!needle || r.name.toLowerCase().includes(needle)));
  }, [data, league, sit, season, poss, minAge, maxAge, minGp, minOvr, arch, conds, maxFee, maxSal, q, cupo]);
  // Los libres no tienen liga: al pedirlos se busca en todas.
  const pickSit = (x: Sit) => { setSit(x); if (x === 'libres') setLeague('todas'); if (x === 'doble') setLeague('15'); };
  const active = Number(poss.length > 0) + Number(minAge > 16 || maxAge < 40) + Number(minGp > 0) + Number(minOvr > 0) + Number(!!arch) + conds.length + Number(maxFee > 0) + Number(maxSal > 0) + Number(!!cupo);
  const clearAll = () => { setPoss([]); setMinAge(16); setMaxAge(40); setMinGp(0); setMinOvr(0); setArch(''); setConds([]); setMaxFee(0); setMaxSal(0); setCupo(''); };
  const AGES = Array.from({ length: 25 }, (_, i) => 16 + i);
  if (!data) return <Loading error={error} />;
  const L = (r: PRow) => r.line;
  const pg = (r: PRow, v: (l: NonNullable<PRow['line']>) => number) => (L(r) && L(r)!.gp ? v(L(r)!) / L(r)!.gp : null);
  const base: Col<PRow>[] = [
    { key: 'name', label: 'Jugador', left: true, value: (r) => r.name, render: (r) => <>{r.watched && <span className="warn">★ </span>}<CupoTag nationality={r.nationality} /> {shortName(r.name)}{r.out === 1 ? <small className="flag"> pide salir</small> : r.out === 2 ? <small className="flag"> transferible</small> : null}</> },
    { key: 'club', label: 'Club', left: true, value: (r) => r.club ?? (r.hs ? 'Instituto' : 'Libre'), render: (r) => (r.hs ? <span className="muted">Instituto</span> : r.club_id === null ? <span className="good">Libre</span> : r.club_id === myClub ? <b>{r.club}</b> : <>{r.club}{r.two ? <small className="flag"> doble {r.two}</small> : null}</>) },
    { key: 'pos', label: 'Pos.', asc: true, value: (r) => posSort(r.pos1, r.pos2), render: (r) => `${r.pos1}${r.pos2 ? `/${r.pos2}` : ''}` },
    { key: 'ovr', label: 'Media', value: (r) => r.ovr, render: (r) => <b className={`ovr ${ovrClass(r.ovr)}`}>{r.ovr}</b> },
    { key: 'age', label: 'Edad', value: (r) => r.age },
    { key: 'fit', label: 'Encaje', title: 'Encaje con el estilo de tu táctica (0-99); no es su media', value: (r) => fitOf.get(r.id) ?? null, render: (r) => { const v = fitOf.get(r.id); return v === undefined ? '—' : <span className={`fitb sm ${v >= 72 ? 'a4' : v >= 64 ? 'a3' : v >= 56 ? 'a2' : v >= 48 ? 'a1' : 'a0'}`}>{v}</span>; } },
  ];
  const groups: Record<Grp, Col<PRow>[]> = {
    basic: [
      { key: 'gp', label: 'PJ', value: (r) => L(r)?.gp ?? 0 },
      { key: 'min', label: 'MIN', value: (r) => pg(r, (l) => l.sec / 60), render: (r) => (L(r) ? mins(L(r)!.sec, L(r)!.gp) : '—') },
      { key: 'pts', label: 'PTS', value: (r) => pg(r, (l) => l.pts), render: (r) => f1(pg(r, (l) => l.pts)) },
      { key: 'reb', label: 'REB', value: (r) => pg(r, reb), render: (r) => f1(pg(r, reb)) },
      { key: 'ast', label: 'AST', value: (r) => pg(r, (l) => l.ast), render: (r) => f1(pg(r, (l) => l.ast)) },
      { key: 'stl', label: 'ROB', value: (r) => pg(r, (l) => l.stl), render: (r) => f1(pg(r, (l) => l.stl)) },
      { key: 'blk', label: 'TAP', value: (r) => pg(r, (l) => l.blk), render: (r) => f1(pg(r, (l) => l.blk)) },
      { key: 'pir', label: 'VAL', value: (r) => pg(r, (l) => l.pir), render: (r) => f1(pg(r, (l) => l.pir)) },
    ],
    shoot: [
      { key: 'fg', label: 'TC%', value: (r) => (L(r) && fga(L(r)!) ? fgm(L(r)!) / fga(L(r)!) : null), render: (r) => pc(L(r) && fga(L(r)!) ? fgm(L(r)!) / fga(L(r)!) : null) },
      { key: 't2p', label: 'T2%', value: (r) => (L(r)?.fga2 ? L(r)!.fgm2 / L(r)!.fga2 : null), render: (r) => pc(L(r)?.fga2 ? L(r)!.fgm2 / L(r)!.fga2 : null) },
      { key: 't3a', label: 'T3/p', title: 'Triples intentados por partido', value: (r) => pg(r, (l) => l.fga3), render: (r) => f1(pg(r, (l) => l.fga3)) },
      { key: 't3p', label: 'T3%', value: (r) => (L(r)?.fga3 ? L(r)!.fgm3 / L(r)!.fga3 : null), render: (r) => pc(L(r)?.fga3 ? L(r)!.fgm3 / L(r)!.fga3 : null) },
      { key: 't1p', label: 'T1%', value: (r) => (L(r)?.fta ? L(r)!.ftm / L(r)!.fta : null), render: (r) => pc(L(r)?.fta ? L(r)!.ftm / L(r)!.fta : null) },
      { key: 'efg', label: 'eFG%', value: (r) => L(r)?.efg ?? null, render: (r) => pc(L(r)?.efg) },
      { key: 'ts', label: 'TS%', value: (r) => L(r)?.ts ?? null, render: (r) => pc(L(r)?.ts) },
    ],
    adv: [
      ...RTG_COLS.slice(0, 2).map((c) => ({ key: c.key, label: c.label, title: c.title, value: (r: PRow) => c.get(L(r)), render: (r: PRow) => c.show(L(r)) })),
      { key: 'usg', label: 'USG%', value: (r) => L(r)?.usg ?? null, render: (r) => pcRaw(L(r)?.usg) },
      { key: 'astp', label: 'AST%', value: (r) => L(r)?.astPct ?? null, render: (r) => pcRaw(L(r)?.astPct) },
      { key: 'rebp', label: 'REB%', value: (r) => L(r)?.rebPct ?? null, render: (r) => pcRaw(L(r)?.rebPct) },
      { key: 'pm40', label: '±/40', title: '+/- del equipo por cada 40 minutos con él en pista', value: (r) => (L(r) && L(r)!.sec >= 600 ? (L(r)!.pm * 2400) / L(r)!.sec : null), render: (r) => (L(r) && L(r)!.sec >= 600 ? signed(Math.round((L(r)!.pm * 2400) / L(r)!.sec)) : '—') },
      ...RTG_COLS.slice(2).map((c) => ({ key: c.key, label: c.label, title: c.title, value: (r: PRow) => c.get(L(r)), render: (r: PRow) => c.show(L(r)) })),
      { key: 'va', label: 'VA', value: (r) => L(r)?.va ?? null, render: (r) => f1(L(r)?.va) },
      { key: 'pm', label: '+/-', value: (r) => L(r)?.pm ?? null, render: (r) => (L(r) ? signed(L(r)!.pm) : '—') },
    ],
    market: [
      { key: 'arch', label: 'Perfil', left: true, value: (r) => r.archetype },
      { key: 'pot', label: 'Pot.', value: (r) => r.potential_est },
      { key: 'draft', label: 'Draft', title: 'Puesto en el draft de la NBA (y año). NE = se presentó y nadie le eligió', value: (r) => (r.draftNo ? -r.draftNo : r.draftNo === 0 ? -99 : -999), render: (r) => (r.draftNo ? <span><b>{r.draftNo}.º</b> <small className="muted">{r.draftYear}</small></span> : r.draftNo === 0 ? <span className="muted">NE</span> : '—') },
      { key: 'value', label: 'Valor', value: (r) => (r.club_id === null ? 0 : r.value), render: (r) => (r.club_id === null ? 'libre' : eur(r.value)) },
      { key: 'salary', label: 'Sueldo', value: (r) => r.salary ?? r.ask, render: (r) => (r.salary ? eur(r.salary) : <span className="muted">pide {eur(r.ask)}</span>) },
      { key: 'until', label: 'Hasta', value: (r) => r.until ?? 0, render: (r) => untilLabel(r.until) },
      { key: 'clause', label: 'Cláusula', value: (r) => r.clause ?? 0, render: (r) => (r.clause ? eur(r.clause) : '—') },
      { key: 'inj', label: 'Estado', value: (r) => r.injury_games, render: (r) => (r.injury_games ? <span className="bad">✚ {r.injury_games}</span> : '') },
    ],
  };
  return (
    <div>
      <h2>Jugadores</h2>
      <MoneyBar clubId={myClub} />
      <MarketBanner nav={nav} />
      {youth ? <><button className="back" onClick={() => setYouth(false)}>‹ Todos los jugadores</button><YouthReport nav={nav} myClub={myClub} /></> : <>
      <div className="filters two">
        <label className="fl"><small>Liga</small>
          <select value={sit === 'reco' || sit === 'pre' ? 'todas' : league} disabled={sit === 'reco' || sit === 'pre'} onChange={(e) => setLeague(e.target.value as League)}>
            {LEAGUES.map(([label, xs]) => (label ? <optgroup key={label} label={label}>{xs.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup> : xs.map(([k, l]) => <option key={k} value={k}>{l}</option>)))}
          </select>
        </label>
        <label className="fl"><small>Situación</small>
          <select value={league === 'instituto' ? 'todos' : sit} disabled={league === 'instituto'} onChange={(e) => pickSit(e.target.value as Sit)}>
            {SITS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      {sit === 'reco' ? <SuggestionsView clubId={myClub} nav={nav} /> : sit === 'pre' ? <PrecontractView clubId={myClub} nav={nav} /> : <>
      <div className="filters">
        <input type="text" placeholder="Buscar por nombre" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
        <div className="poschips" role="group" aria-label="Posiciones">
          {['PG', 'SG', 'SF', 'PF', 'C'].map((p) => (
            <button key={p} className={poss.includes(p) ? 'on' : ''} aria-pressed={poss.includes(p)} onClick={() => setPoss(poss.includes(p) ? poss.filter((x) => x !== p) : [...poss, p])}>{p}</button>
          ))}
        </div>
        <label className="fl"><small>Edad (de – a)</small>
          <span className="row tight">
            <select value={minAge} onChange={(e) => setMinAge(Number(e.target.value))} aria-label="Edad mínima">{AGES.map((a) => <option key={a} value={a}>{a}</option>)}</select>
            <select value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} aria-label="Edad máxima">{AGES.map((a) => <option key={a} value={a}>{a}</option>)}</select>
          </span>
        </label>
        <label className="fl"><small>Media mínima</small>
          <select value={minOvr} onChange={(e) => setMinOvr(Number(e.target.value))} aria-label="Media mínima">
            {[0, 50, 55, 60, 65, 70, 75, 80].map((v) => <option key={v} value={v}>{v ? `${v} o más` : 'Cualquiera'}</option>)}
          </select>
        </label>
        <button className="sec morebtn" onClick={() => setYouth(true)}>Informe de jóvenes</button>
        <button className="sec morebtn" onClick={() => setMore(!more)} aria-expanded={more}>{more ? '▾' : '▸'} Más filtros{active ? ` · ${active}` : ''}</button>
        {active > 0 && <button className="sec morebtn" onClick={clearAll}>Quitar filtros</button>}
      </div>
      {more && (
        <div className="filters more">
          <label className="fl"><small>Arquetipo</small>
            <select value={arch} onChange={(e) => setArch(e.target.value)} aria-label="Arquetipo">
              <option value="">Cualquiera</option>
              {ARCHETYPES.filter((a) => a.key !== 'rol').map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
            </select>
          </label>
          <label className="fl"><small>Cupo</small>
            <select value={cupo} onChange={(e) => setCupo(e.target.value)} aria-label="Cupo">
              <option value="">Cualquiera</option>
              <option value="NAC">Nacionales (NAC)</option>
              <option value="COM">Comunitarios (COM)</option>
              <option value="EXT">Extracomunitarios (EXT)</option>
            </select>
          </label>
          <label className="fl"><small>Traspaso hasta</small>
            <select value={maxFee} onChange={(e) => setMaxFee(Number(e.target.value))} aria-label="Precio máximo">
              {[0, 100_000, 250_000, 500_000, 1_000_000, 2_000_000, 4_000_000].map((v) => <option key={v} value={v}>{v ? eur(v) : 'Sin límite'}</option>)}
            </select>
          </label>
          <label className="fl"><small>Sueldo hasta</small>
            <select value={maxSal} onChange={(e) => setMaxSal(Number(e.target.value))} aria-label="Sueldo máximo">
              {[0, 50_000, 100_000, 200_000, 350_000, 500_000, 800_000].map((v) => <option key={v} value={v}>{v ? `${eur(v)}/año` : 'Sin límite'}</option>)}
            </select>
          </label>
          <label className="fl"><small>Partidos jugados</small>
            <select value={minGp} onChange={(e) => setMinGp(Number(e.target.value))} aria-label="Partidos mínimos">
              {[0, 5, 10, 20].map((g) => (<option key={g} value={g}>{g ? `${g} o más` : 'Cualquiera'}</option>))}
            </select>
          </label>
          <div className="fl full"><small>Atributos (mínimo)</small>
            {conds.map(([k, v], i) => (
              <span key={i} className="row tight cond">
                <select value={k} onChange={(e) => setConds(conds.map((c, j) => (j === i ? [e.target.value as AttrKey, c[1]] : c)))} aria-label="Atributo">
                  {ATTRS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                </select>
                <select value={v} onChange={(e) => setConds(conds.map((c, j) => (j === i ? [c[0], Number(e.target.value)] : c)))} aria-label="Valor mínimo">
                  {[50, 55, 60, 65, 70, 75, 80, 85, 90].map((x) => <option key={x} value={x}>≥ {x}</option>)}
                </select>
                <button className="sec" onClick={() => setConds(conds.filter((_, j) => j !== i))} aria-label="Quitar atributo">✕</button>
              </span>
            ))}
            {conds.length < 4 && <button className="sec" onClick={() => setConds([...conds, ['sht3', 70]])}>+ Añadir atributo</button>}
          </div>
        </div>
      )}
      <Tabs<Grp> small value={group} onChange={setGroup} options={[['basic', 'Básicas'], ['shoot', 'Tiro'], ['adv', 'Avanzadas'], ['market', 'Mercado']]} />
      <Table id={`players-${group}`} page={30} cols={[...base, ...groups[group]]} rows={rows} rowKey={(r) => r.id} onRow={(r) => nav.player(r.id)} highlight={(r) => r.club_id === myClub}
        defaultSort={group === 'market' || !rows.some((r) => r.line) ? { key: 'ovr', desc: true } : group === 'adv' ? { key: 'va', desc: true } : group === 'shoot' ? { key: 'ts', desc: true } : { key: 'pir', desc: true }} />
      {league === '13' && <p className="muted small">Universitarios: no se pueden fichar hasta que acaban (normalmente con 22 o 23 años). Entonces los mejores van a la NBA y el resto sale al mercado.</p>}
      {league === '15' && <p className="muted small">G League: los de contrato doble son de un club de la NBA; al resto se le puede fichar. Los clubes de la NBA bajan a los jóvenes que no juegan y los suben cuando les hacen falta.</p>}
      {league === 'instituto' && <p className="muted small">Jugadores de instituto: todavía no se pueden fichar.</p>}
      <p className="muted small">{rows.length} jugadores · por partido, fase regular (en Europa, toda la competición; ligas extranjeras, NBA y NCAA en simulación rápida) · NAC nacional, COM comunitario, EXT extracomunitario (máx. 2 por plantilla, mín. 4 nacionales) · toca la cabecera para ordenar y un jugador para ver su ficha y negociar.</p>
      </>}
      </>}
    </div>
  );
}

type Overview = { window: { open: boolean; label: string }; offers: { id: number; player_id: number; player: string; club: string; fee: number; value: number; expires_day: number }[] };
/** Estado del mercado y ofertas recibidas por tus jugadores. */
export function MarketBanner({ nav }: { nav: Nav }) {
  const { data } = useData<Overview>('marketOverview', null, []);
  if (!data) return null;
  return (
    <section className={data.window.open ? 'mk open' : 'mk'}>
      <div className="small"><b className={data.window.open ? 'good' : 'bad'}>{data.window.open ? 'Abierto' : 'Cerrado'}</b> · {data.window.label}{!data.window.open && '. Los agentes libres sí se pueden fichar.'}</div>
      {data.offers.length > 0 && (
        <ul className="plain">
          {data.offers.map((o) => (
            <li key={o.id} className="tap" onClick={() => nav.player(o.player_id)}>
              <b>{o.club}</b> ofrece <b>{eur(o.fee)}</b> por {shortName(o.player)} <span className="muted small">(valor {eur(o.value)}, hasta el día {o.expires_day})</span> ›
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ───────────────────────────── Contrato y operaciones ───────────────────────────── */

type Market = {
  club_id: number | null; salary: number | null; until: number | null; ask: number; value: number; yearsLeft: number; releaseCost: number; buyout?: { full: number; ask: number; why: string | null } | null; listed?: boolean; morale: number; injury_games: number;
  canRenew: boolean; marketOpen: boolean; phase: string; window: { open: boolean; label: string }; clause: number | null; age: number; preferredYears: number;
  loan: { owner_id: number; club_id: number; owner: string; club: string; share: number; option_fee: number | null } | null;
  hs?: boolean;
  optionFee: number | null;
  nextPlan: { season: number; budget: number; committed: number; room: number } | null;
  plan: { season: number; budget: number; fromCash: number; wages: number; other: number; cashEnd: number; habit: number }[] | null;
  renew: { block: string | null; maxYears: number } | null; needBy: number[] | null;
  patience: number; clubPatience: number; need: number; sellerWants: number | null; trusts?: boolean; offers: { id: number; club: string; fee: number; expires_day: number }[];
  stepDown: number; stepDownStarter: number; ncaa: boolean; nba: boolean; loanBlock?: string | null; bonus?: number; optOut?: boolean; loanOwner: number | null; nationality: string; myCupo: { NAC: number; COM: number; EXT: number } | null;
  pre: { ok: boolean; label: string; detail: string; ask: number; years: number; ncaa: boolean; now: boolean; mine: boolean } | null;
  untilDate: string | null; tempOk: boolean; tempCosts: { days: number; cost: number }[];
};
type Result = { ok: boolean; message: string; counter?: number; patience?: number };

/** v0.16: si le interesa venir a tu club o pide más por bajar de categoría. */
function interestText(f: number, starter: number) {
  if (f <= 1.06) return 'Sí: tu club le parece de su nivel';
  const pc = (x: number) => `${Math.round((x - 1) * 100)} %`;
  return `${f <= 1.25 ? 'Hay que convencerle' : 'Poco: tu club está por debajo de lo que busca'}. Pide un ${pc(f)} más por bajar de categoría${starter < f - 0.005 ? ` (${starter <= 1.005 ? 'nada' : `un ${pc(starter)}`} si le prometes ser titular)` : ''}`;
}

function moraleLabel(m: number) {
  return m >= 80 ? ['Muy contento', 'good'] : m >= 60 ? ['Contento', 'good'] : m >= 40 ? ['Normal', ''] : m >= 25 ? ['Descontento', 'warn'] : ['Muy descontento', 'bad'];
}

/** Cantidad de dinero en millones (1,24 = 1.240.000 €); acepta coma o punto. Los botones suben y bajan el paso dado. */
export function MoneyInput({ label, value, onChange, step, hint }: { label: string; value: number; onChange: (v: number) => void; step: number; hint?: string }) {
  const show = (v: number) => (Math.round(v / 1e4) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (txt: string) => {
    const n = Number(txt.replace(/\s/g, '').replace(',', '.'));
    if (Number.isFinite(n)) onChange(Math.max(0, Math.round(n * 100)) * 1e4);
  };
  return (
    <label className="money">
      <span>{label}{hint && <small className="muted"> · {hint}</small>}</span>
      <span className="row tight">
        <button type="button" className="sec" onClick={() => { setDraft(null); onChange(Math.max(0, value - step)); }} aria-label={`Bajar ${label}`}>−</button>
        <span className="kinput">
          <input type="text" inputMode="decimal" value={draft ?? show(value)}
            onChange={(e) => { setDraft(e.target.value); if (/^\d*([.,]\d{0,2})?$/.test(e.target.value.trim()) && e.target.value.trim() !== '') commit(e.target.value); }}
            onBlur={() => setDraft(null)} aria-label={`${label} en millones de euros`} />
          <span className="muted">M€</span>
        </span>
        <button type="button" className="sec" onClick={() => { setDraft(null); onChange(value + step); }} aria-label={`Subir ${label}`}>+</button>
      </span>
    </label>
  );
}

function Patience({ label, v }: { label: string; v: number }) {
  return (
    <div className="pat">
      <span className="muted small">{label}</span>
      <div className="fat"><i style={{ width: `${v}%` }} className={v < 35 ? 'low' : v < 70 ? 'mid' : ''} /></div>
    </div>
  );
}

type SquadLite = { players: { id: number; name: string; pos1: string; ovr: number; age: number; nationality: string; salary: number | null }[] };

export function ContractCard({ id, myClub, injury, onChanged, nav }: { id: number; myClub: number; injury: string | null; onChanged: () => void; nav?: Nav }) {
  const { data, error, reload } = useData<Market>('market', { id }, [id]);
  const [mode, setMode] = useState<null | 'sign' | 'buy' | 'renew' | 'sell' | 'release' | 'trade' | 'loan' | 'loanin' | 'pre' | 'swap'>(null);
  const [swaps, setSwaps] = useState<{ group: 'ya' | 'futuro' | 'dinero'; id: number; name: string; pos: string; ovr: number; pot: number; age: number; club: string; salary: number; nationality: string; cash: number }[] | null>(null);
  const [fee, setFee] = useState(0);
  const [salary, setSalary] = useState(0);
  const [years, setYears] = useState(2);
  const [loanOpt, setLoanOpt] = useState(false);
  const [clause, setClause] = useState<number | null>(null);
  const [offers, setOffers] = useState<{ club_id: number; club: string; fee: number }[] | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [askMore, setAskMore] = useState<Record<number, number>>({});
  const [promise, setPromise] = useState<string>('');
  const [temp, setTemp] = useState<number | null>(null);
  const [bonus, setBonus] = useState(0);
  const [optOut, setOptOut] = useState(false);
  if (!data) return <Loading error={error} />;
  const mine = data.club_id === myClub;
  const free = data.club_id === null;
  const [ml, mc] = moraleLabel(data.morale);
  const open = (m: typeof mode) => {
    setRes(null);
    setMode(m);
    setTemp(null);
    // v0.33: se abre con lo que pide de verdad para esos años (antes, a veces, con más de lo que pedía).
    const y0 = m === 'renew' ? Math.min(data.preferredYears, data.renew?.maxYears || 1) : data.preferredYears;
    setSalary(m === 'release' ? data.buyout?.ask ?? 0 : m === 'pre' && data.pre ? data.pre.ask : data.needBy?.[y0 - 1] ?? data.need);
    setFee(data.sellerWants ?? data.value);
    setYears(m === 'pre' && data.pre ? data.pre.years : y0);
    setClause(Math.round((Math.max(data.value, 150_000) * 3) / 10_000) * 10_000);
    setBonus(0);
    setOptOut(false);
    if (m === 'sell') void call<typeof offers>('offers', { id }).then(setOffers);
    if (m === 'swap') { setSwaps(null); setSwapFor(null); void call<typeof swaps>('tradeSearch', { id }).then(setSwaps); }
  };
  const run = async (op: string, args: Record<string, unknown>) => {
    setBusy(true);
    try {
      const r = await call<Result>(op, { id, ...args });
      setRes(r);
      if (r.ok) {
        setMode(null);
        onChanged();
        notifyChange();
      }
      reload();
    } catch (e) {
      setRes({ ok: false, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const yearsSel = (
    <label className="money">
      <span>Años de contrato <small className="muted">· prefiere {data.preferredYears}</small></span>
      <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
        {[1, 2, 3, 4].filter((y) => mode !== 'renew' || y <= (data.renew?.maxYears ?? 4)).map((y) => (<option key={y} value={y}>{y}{mode !== 'pre' && data.needBy ? ` · pide ${eur(data.needBy[y - 1]!)}` : ''}</option>))}
      </select>
    </label>
  );
  // v0.33: cómo quedan las cuentas de cada año del contrato (antes solo se veía la temporada siguiente).
  const planSel = data.plan && (() => {
    const s0 = data.plan[0]!.season;
    const start = mode === 'pre' || (data.phase === 'fin' && mode !== 'renew') ? s0 + 1 : s0;
    const end = mode === 'renew' ? (data.until ?? s0) + years : start + years - 1;
    let acc = 0;
    const rows = data.plan.map((r) => {
      const had = mode === 'renew' && data.until !== null && r.season <= data.until ? data.salary ?? 0 : 0;
      const d = (r.season >= start && r.season <= end ? salary : 0) - had;
      acc += d;
      return { ...r, wages: r.wages + d, cashEnd: r.cashEnd - acc - (r.season >= s0 && (mode === 'buy') ? fee : 0) };
    }).filter((r) => r.season <= end);
    return (
      <div className="moneyplan">
        <div className="small"><b>{years} {years === 1 ? 'año' : 'años'}: {eur(salary * years)} en total</b></div>
        <MoneyTable rows={rows} />
        {rows.some((r) => r.cashEnd + r.habit < 0) ? <p className="small bad">Con lo que tienes firmado no te llega en {rows.filter((r) => r.cashEnd + r.habit < 0).map((r) => seasonLabel(r.season)).join(', ')}{rows.some((r) => r.habit > 0) ? ' ni vendiendo como todos los años' : ''}: tendrías que vender más o bajar sueldos antes.</p>
          : rows.some((r) => r.cashEnd < 0) ? <p className="small muted">Tendrás que seguir vendiendo: lo que falta es menos de lo que sueles sacar al año.</p> : null}
      </div>
    );
  })();
  // v0.24: prima por objetivos y opción de salida.
  const extras = { bonus, optOut };
  const extrasSel = (
    <details className="extras">
      <summary className="small">Prima y opción de salida {bonus > 0 || optOut ? <b>· {[bonus > 0 ? `prima ${eur(bonus)}` : '', optOut ? 'con opción de salida' : ''].filter(Boolean).join(', ')}</b> : <span className="muted">(opcional)</span>}</summary>
      <MoneyInput label="Prima por objetivos (por temporada)" value={bonus} onChange={(v) => setBonus(Math.max(0, Math.min(Math.round(salary / 2 / 5_000) * 5_000, v)))} step={25_000} hint={`hasta ${eur(Math.round(salary / 2 / 5_000) * 5_000)}`} />
      <p className="muted small">Solo la cobra si cumples el objetivo de la directiva. Para él vale un 60 % de lo que es (no es segura): con 100.000 € de prima puedes bajar unos 60.000 € de sueldo fijo. No cuenta en la masa salarial; sale de la caja al final.</p>
      <label className="chk small"><input type="checkbox" checked={optOut} onChange={(e) => setOptOut(e.target.checked)} /><span>Opción de salida para el jugador</span></label>
      <p className="muted small">Puede irse libre al final de cualquier temporada si en el mercado le pagarían un 15 % más. Le gusta: pide un 6 % menos.</p>
    </details>
  );
  const clauseSel = (
    <div>
      <label className="row tight"><input type="checkbox" checked={clause !== null} onChange={(e) => setClause(e.target.checked ? Math.round((Math.max(data.value, 150_000) * 3) / 10_000) * 10_000 : null)} /> Cláusula de rescisión</label>
      {clause !== null && <MoneyInput label="Cláusula" value={clause} onChange={setClause} step={100_000} hint={`valor ${eur(data.value)}`} />}
      <p className="muted small">Una cláusula baja le gusta al jugador (pide algo menos) pero cualquier club puede pagarla y llevárselo. Muy alta (más de 4 veces su valor), pide más. Sin cláusula, nadie puede llevárselo sin tu permiso.</p>
    </div>
  );
  const prom = promise ? (promise.startsWith('min') ? { kind: 'minutos' as const, minutes: Number(promise.slice(4)) } : { kind: promise as 'titular' | 'rotacion', minutes: 0 }) : null;
  const promMin = prom ? (prom.kind === 'titular' ? 25 : prom.kind === 'rotacion' ? 17 : prom.minutes) : 0;
  const promDisc = !prom ? 0 : data.trusts === false ? 0 : promMin >= 25 ? 10 : promMin >= 17 ? 5 : promMin >= 10 ? 2 : 0;
  const promiseSel = (
    <div className="promsel">
      <label className="money">
        <span>Promesa de papel <small className="muted">· pide menos si le prometes minutos</small></span>
        <select value={promise} onChange={(e) => setPromise(e.target.value)} aria-label="Promesa">
          <option value="">Sin promesa</option>
          <option value="titular">Titular (unos 25 min) · −10 %</option>
          <option value="rotacion">Rotación (unos 17 min) · −5 %</option>
          <option value="min:30">30 minutos · −10 %</option>
          <option value="min:20">20 minutos · −5 %</option>
          <option value="min:12">12 minutos · −2 %</option>
        </select>
      </label>
      {prom && (data.trusts === false
        ? <p className="small bad">Ya le rompiste una promesa: no se la cree y no rebaja nada. Lo olvidará cuando pase la temporada siguiente.</p>
        : <p className="muted small">Con la promesa firmaría por unos {eur(Math.round((data.need * (1 - promDisc / 100) * (prom.kind === 'titular' && !mine ? data.stepDownStarter / data.stepDown : 1)) / 5000) * 5000)}. Si durante la temporada juega bastante menos de {promMin} minutos, se enfadará y acabará pidiendo salir.</p>)}
    </div>
  );
  const counterBtn = (set: (x: number) => void) =>
    res && !res.ok && res.counter ? <button className="sec" onClick={() => { set(res.counter!); setRes(null); }}>Usar {eur(res.counter)}</button> : null;
  return (
    <div>
      <h3>Contrato y mercado</h3>
      {!mine && <MoneyBar clubId={myClub} />}
      <dl>
        <dt>Cupo</dt>
        <dd><CupoTag nationality={data.nationality} full />{!mine && data.myCupo && cupoOf(data.nationality) === 'EXT' && <small className={data.myCupo.EXT >= CUPO_RULES.maxExt ? 'warn' : 'muted'}> · tienes {data.myCupo.EXT} extracomunitarios: en Liga y Copa solo se convocan {CUPO_RULES.maxExt}; en Europa, todos</small>}{!mine && data.myCupo && cupoOf(data.nationality) === 'NAC' && <small className="muted"> · cuenta para el mínimo de {CUPO_RULES.minNac} nacionales (tienes {data.myCupo.NAC})</small>}</dd>
        <dt>Situación</dt>
        <dd>{free ? <span className="good">Agente libre</span> : data.untilDate ? <span className="warn">Contrato temporal hasta el {data.untilDate.slice(8, 10)}/{data.untilDate.slice(5, 7)} ({eur(data.salary)} en total)</span> : `${eur(data.salary)} por temporada, hasta ${untilLabel(data.until)}${data.bonus ? ` · prima por objetivos ${eur(data.bonus)}` : ''}${data.optOut ? ' · con opción de salida' : ''}`}</dd>
        {!free && (<><dt>Valor de mercado</dt><dd>{eur(data.value)}</dd></>)}
        {!free && (<><dt>Cláusula de rescisión</dt><dd>{data.clause ? eur(data.clause) : 'Sin cláusula'}</dd></>)}
        <dt>{mine ? 'Para renovar pediría' : 'Para firmar contigo pediría'}</dt><dd>{mine && data.renew?.block ? <span className="muted">{data.renew.block}</span> : <>{eur(data.need)} por temporada ({data.preferredYears} {data.preferredYears === 1 ? 'año' : 'años'})</>}</dd>
        {!free && !mine && data.sellerWants !== null && (<><dt>Su club lo vendería por</dt><dd>unos {eur(data.sellerWants)}</dd></>)}
        {!mine && !data.ncaa && !data.nba && (<><dt>¿Le interesa venir?</dt><dd className={data.stepDown <= 1.06 ? 'good' : data.stepDown <= 1.25 ? 'warn' : 'bad'}>{interestText(data.stepDown, data.stepDownStarter)}</dd></>)}
        <dt>Moral</dt><dd className={mc}>{ml} ({data.morale})</dd>
        {data.injury_games > 0 && (<><dt>Lesión</dt><dd className="bad">✚ {injury ?? 'Lesionado'} · {data.injury_games} {data.injury_games === 1 ? 'partido' : 'partidos'} de baja</dd></>)}
      </dl>
      {!mine && <Patience label={`Paciencia del jugador (${data.patience} %)`} v={data.patience} />}
      {!mine && !free && <Patience label={`Paciencia de su club (${data.clubPatience} %)`} v={data.clubPatience} />}
      <p className={`small ${data.window.open ? 'good' : 'muted'}`}>{data.window.label}{!data.window.open && '. Los agentes libres sí se pueden fichar.'}</p>
      {data.offers.length > 0 && mine && (
        <div className="card">
          <b>Ofertas recibidas</b>
          {data.offers.map((o) => (
            <div key={o.id} className="offer">
              <div>{o.club}: <b>{eur(o.fee)}</b> <span className="muted small">· caduca el día {o.expires_day}</span></div>
              <div className="row tight">
                <button disabled={busy} onClick={() => run('respondOffer', { id: o.id, action: 'aceptar' })}>Aceptar</button>
                <button className="sec" disabled={busy} onClick={() => run('respondOffer', { id: o.id, action: 'rechazar' })}>Rechazar</button>
              </div>
              <MoneyInput label="Pedir más" value={askMore[o.id] ?? Math.round(o.fee * 1.15 / 5000) * 5000} onChange={(v) => setAskMore({ ...askMore, [o.id]: v })} step={25_000} />
              <button className="sec" disabled={busy} onClick={() => run('respondOffer', { id: o.id, action: 'subir', ask: askMore[o.id] ?? Math.round(o.fee * 1.15 / 5000) * 5000 })}>Pedir esa cantidad</button>
            </div>
          ))}
          <p className="muted small">Si pides más de lo que pueden pagar, se retiran.</p>
        </div>
      )}
      {data.loan && (
        <div className="card">
          <p className="small">Cedido por <b>{data.loan.owner}</b> a <b>{data.loan.club}</b> hasta final de temporada ({Math.round(data.loan.share * 100)} % del sueldo lo paga {data.loan.club}).</p>
          {data.loan.option_fee ? <p className="small">Con opción de compra por <b>{eur(data.loan.option_fee)}</b>{data.loan.club_id === myClub ? ' (la puedes ejercer hasta que empiece la temporada que viene).' : ' (si le va bien allí, la ejercen al acabar la temporada).'}</p> : null}
          <div className="row">
            {data.loan.club_id === myClub && data.loan.option_fee ? <button disabled={busy} onClick={() => run('exerciseOption', {})}>Ejercer la opción ({eur(data.loan.option_fee)})</button> : null}
            {(data.loan.owner_id === myClub || data.loan.club_id === myClub) && <button className="sec" disabled={busy || !data.window.open} onClick={() => run('recallLoan', {})}>{data.loan.owner_id === myClub ? 'Recuperarlo' : 'Devolverlo'}</button>}
          </div>
        </div>
      )}
      {data.loan && data.loanOwner === myClub && data.canRenew && !mode && <div className="row"><button onClick={() => open('renew')}>Renovar (está cedido)</button></div>}
      {data.pre && (!mine || data.loan) && (
        <div className="card">
          <b>Para la temporada que viene</b>
          {data.pre.label && <p className="small">{data.pre.label}</p>}
          {data.pre.detail && <p className="small muted">{data.pre.detail}</p>}
          {data.pre.ok && mode !== 'pre' && <div className="row"><button onClick={() => open('pre')}>{data.pre.now ? 'Ofrecerle contrato (se incorpora ya)' : 'Ofrecerle contrato para la temporada que viene'}</button></div>}
          {mode === 'pre' && (
            <>
              <MoneyInput label="Sueldo por temporada" value={salary} onChange={setSalary} step={10_000} hint={`pide ${eur(data.pre.ask)}`} />
              {yearsSel}
              {planSel}
              {extrasSel}
              <p className="muted small">{data.pre.now ? 'Deja la universidad y se incorpora ya a tu plantilla.' : 'Sin traspaso: llega al empezar la temporada que viene y su club ya no puede renovarle.'}{data.pre.ncaa && !data.pre.now ? ' Si sale en la primera ronda del draft, el acuerdo se anula.' : ''}</p>
              <div className="row"><button disabled={busy} onClick={() => run('signPrecontract', { clubId: myClub, salary, years, extras })}>Ofrecer</button>{counterBtn(setSalary)}<button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
            </>
          )}
        </div>
      )}
      {res && <p className={res.ok ? 'ok' : 'error'}>{res.message}</p>}
      {data.hs && <p className="muted small">Está en el instituto: no se puede fichar hasta que llegue a la universidad (al empezar la temporada de su promoción).</p>}
      {data.marketOpen && !mode && !data.loan && !data.hs && (
        <div className="row">
          {free && <button onClick={() => open('sign')}>Fichar</button>}
          {!free && !mine && !data.ncaa && <button onClick={() => open('buy')} disabled={!data.window.open}>Hacer oferta</button>}
          {!free && !mine && !data.ncaa && <button className="sec" onClick={() => open('trade')} disabled={!data.window.open}>Proponer cambio</button>}
          {mine && data.canRenew && !data.renew?.block && <button onClick={() => open('renew')}>{data.yearsLeft > 0 ? 'Mejorar o ampliar contrato' : 'Renovar'}</button>}
          {mine && <button className="sec" onClick={() => open('sell')} disabled={!data.window.open}>Buscar comprador</button>}
          {mine && <button className="sec" onClick={() => open('swap')} disabled={!data.window.open}>Buscar intercambio</button>}
          {mine && <button className="sec" onClick={() => open('loan')} disabled={!data.window.open}>Ceder</button>}
          {!free && !mine && !data.ncaa && <button className="sec" onClick={() => open('loanin')} disabled={!data.window.open}>Pedir cedido</button>}
          {mine && !data.listed && <button className="sec" disabled={busy} onClick={() => run('request', { action: 'vender' })}>Poner en transferibles</button>}
          {mine && <button className="dangerBtn" onClick={() => open('release')}>{data.buyout?.why ? 'Pactar su salida' : 'Rescindir'}</button>}
        </div>
      )}
      {mode === 'loan' && <LoanOutPanel id={id} onDone={(r) => { setRes(r); setMode(null); if (r.ok) { onChanged(); notifyChange(); } reload(); }} onCancel={() => setMode(null)} />}
      {mode === 'loanin' && (
        <div className="card">
          <p className="small">Su club solo lo cede si no está entre sus 8 mejores. Tú eliges qué parte del sueldo pagas (mínimo la mitad); se queda hasta final de temporada y lo puedes devolver con el mercado abierto.</p>
          {data.loanBlock && <p className="error small">{data.loanBlock}</p>}
          {!data.loanBlock && <label className="check"><input type="checkbox" checked={loanOpt} onChange={(e) => setLoanOpt(e.target.checked)} /> Con opción de compra{data.optionFee ? ` por ${eur(data.optionFee)}` : ''}: lo puedes comprar a ese precio cuando quieras hasta que empiece la temporada que viene</label>}
          {!data.loanBlock && <div className="row">
            {[0.5, 0.75, 1].map((sh) => <button key={sh} className="sec" disabled={busy} onClick={() => run('loanIn', { share: sh, option: loanOpt })}>Pagar el {sh * 100} % ({eur((data.salary ?? 0) * sh)})</button>)}
            <button className="sec" onClick={() => setMode(null)}>Cancelar</button>
          </div>}
        </div>
      )}
      {mode === 'sign' && (
        <div className="card">
          {data.tempOk && (
            <div className="segs wrap" role="group" aria-label="Tipo de contrato">
              <button className={temp === null ? 'on' : ''} onClick={() => { setTemp(null); setSalary(Math.max(data.need, data.ask)); setRes(null); }}>Por temporadas</button>
              {data.tempCosts.map((t) => <button key={t.days} className={temp === t.days ? 'on' : ''} onClick={() => { setTemp(t.days); setSalary(t.cost); setRes(null); }}>{t.days === 14 ? '2 semanas' : t.days === 30 ? '1 mes' : t.days === 60 ? '2 meses' : '3 meses'}</button>)}
            </div>
          )}
          {temp === null ? (
            <>
              <MoneyInput label="Sueldo por temporada" value={salary} onChange={setSalary} step={10_000} hint={`pide ${eur(data.need)}`} />
              {yearsSel}
              {planSel}
              {promiseSel}
              {extrasSel}
              {clauseSel}
              <div className="row"><button disabled={busy} onClick={() => run('sign', { clubId: myClub, salary, years, clause, promise: prom, extras })}>Ofrecer contrato</button>{counterBtn(setSalary)}<button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
            </>
          ) : (
            <>
              <MoneyInput label={`Total por ${temp === 14 ? '2 semanas' : temp === 30 ? '1 mes' : temp === 60 ? '2 meses' : '3 meses'}`} value={salary} onChange={setSalary} step={5_000} hint={`pide ${eur(data.tempCosts.find((t) => t.days === temp)?.cost ?? 0)}`} />
              <p className="muted small">Contrato temporal: para cubrir una lesión o probarle. Cuesta la parte de su sueldo de esos días y un 15 % más. Al acabar queda libre, salvo que antes le renueves desde aquí.</p>
              <div className="row"><button disabled={busy} onClick={() => run('signTemporary', { clubId: myClub, salary, days: temp })}>Ofrecer contrato temporal</button>{counterBtn(setSalary)}<button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
            </>
          )}
        </div>
      )}
      {mode === 'buy' && (
        <div className="card">
          <MoneyInput label="Traspaso al club" value={fee} onChange={setFee} step={25_000} hint={data.sellerWants ? `quieren ~${eur(data.sellerWants)}` : undefined} />
          {data.clause !== null && <button className="sec" onClick={() => setFee(data.clause!)}>Pagar la cláusula ({eur(data.clause)})</button>}
          <MoneyInput label="Sueldo por temporada" value={salary} onChange={setSalary} step={10_000} hint={`pide ${eur(data.need)}`} />
          {yearsSel}
          {planSel}
          {promiseSel}
          {extrasSel}
          {clauseSel}
          <p className="muted small">El traspaso sale de tu caja; el sueldo cuenta para tu presupuesto salarial. Primero decide el club y después el jugador. Cada oferta rechazada les gasta paciencia; si se agota, no negocian más esta ventana.</p>
          <div className="row"><button disabled={busy} onClick={() => run('buy', { clubId: myClub, fee, salary, years, clause, promise: prom, extras })}>Enviar oferta</button>{res?.message.includes('club') ? counterBtn(setFee) : counterBtn(setSalary)}<button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
        </div>
      )}
      {mode === 'trade' && <TradePanel target={id} myClub={myClub} nav={nav} onCancel={() => setMode(null)} onDone={(r) => { setRes(r); setMode(null); onChanged(); notifyChange(); reload(); }} />}
      {mode === 'renew' && (
        <div className="card">
          <MoneyInput label="Sueldo por temporada" value={salary} onChange={setSalary} step={10_000} hint={`pide ${eur(data.needBy?.[years - 1] ?? data.need)}`} />
          {yearsSel}
          {planSel}
          {promiseSel}
          {extrasSel}
          {clauseSel}
          <p className="muted small">Se negocia una vez por temporada y ningún contrato pasa de cinco. Los años se suman al contrato actual. Contento, pide algo menos; descontento, más.{data.yearsLeft > 0 && data.salary ? ` Aún le quedan ${data.yearsLeft + 1} temporadas: puedes subirle el sueldo (y la cláusula) si despunta, o bajárselo a cambio de más años (un 10 % por año que le amplías, hasta un 30 %; ahora cobra ${eur(data.salary)}).` : ''}</p>
          <div className="row"><button disabled={busy} onClick={() => run('renew', { salary, years, clause, promise: prom, extras })}>Ofrecer renovación</button>{counterBtn(setSalary)}<button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
        </div>
      )}
      {mode === 'swap' && (
        <div className="card">
          {!swaps ? <p className="muted">Buscando clubes que lo cambiarían…</p> : swaps.length === 0 ? <p className="muted">Ningún club te lo cambia uno por uno ahora mismo (prueba a ofrecer dinero o a otro jugador desde la ficha del que quieres).</p> : (
            ([['ya', 'Para ganar ya'], ['futuro', 'Jóvenes y con margen'], ['dinero', 'Mejores, poniendo dinero']] as const).map(([g, label]) => {
              const xs = swaps.filter((o) => o.group === g);
              return xs.length > 0 && (
                <div key={g}>
                  <h4>{label}</h4>
                  <ul className="plain">
                    {xs.map((o) => (
                      <li key={o.id} className={swapFor === o.id ? '' : 'row swaprow'}>
                        <span className="tap" onClick={() => nav?.player(o.id)}><b>{shortName(o.name)}</b> <CupoTag nationality={o.nationality} /><br /><small className="muted">{o.pos} · {o.ovr}{o.pot > o.ovr + 1 ? ` (pot. ${o.pot})` : ''} · {o.age} años · {o.club} · {eur(o.salary)}</small></span>
                        <button className="sec small" onClick={() => setSwapFor(swapFor === o.id ? null : o.id)}>{swapFor === o.id ? 'Cerrar' : o.cash ? `+ ${eur(o.cash)}` : 'Negociar'}</button>
                        {swapFor === o.id && <TradePanel target={o.id} name={o.name} myClub={myClub} nav={nav} give0={[id]} cash0={o.cash} onCancel={() => setSwapFor(null)} onDone={(r) => { setRes(r); setMode(null); onChanged(); notifyChange(); reload(); }} />}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })
          )}
          <p className="muted small">Cambios uno por uno que su club aceptaría y con sueldos que caben en los dos equipos. Con «+», pones tú ese dinero de la caja. Al tocar uno puedes ajustar el dinero y su sueldo antes de proponerlo.</p>
          <button className="sec" onClick={() => setMode(null)}>Cerrar</button>
        </div>
      )}
      {mode === 'sell' && (
        <div className="card">
          {!offers ? <p className="muted">Consultando a los clubes…</p> : offers.length === 0 ? <p className="muted">Ningún club puede o quiere pagar por él ahora mismo.</p> : (
            <ul className="plain">
              {offers.map((o) => (
                <li key={o.club_id} className="clubs-offer">
                  <span>{o.club}: <b>{eur(o.fee)}</b></span>
                  <button disabled={busy} onClick={() => run('sell', { toClub: o.club_id })}>Aceptar</button>
                </li>
              ))}
            </ul>
          )}
          <div className="row"><button className="sec" onClick={() => setMode(null)}>Cerrar</button></div>
        </div>
      )}
      {mode === 'release' && (
        <div className="card danger">
          {data.buyout?.why ? (
            <>
              <p><b>Pactar la salida.</b> Como {data.buyout.why}, se iría por <b>{eur(data.buyout.ask)}</b> en vez de los {eur(data.releaseCost)} de rescindir.</p>
              <MoneyInput label="Lo que le ofreces" value={salary} onChange={setSalary} step={10_000} hint={`pide ${eur(data.buyout.ask)}`} />
              <div className="row"><button disabled={busy} onClick={() => run('buyout', { amount: salary })}>Pactar la salida</button>{counterBtn(setSalary)}</div>
              <div className="row"><button className="dangerBtn" disabled={busy} onClick={() => run('release', {})}>Rescindir sin acuerdo ({eur(data.releaseCost)})</button><button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
            </>
          ) : (
            <>
              <p>Rescindir cuesta <b>{eur(data.releaseCost)}</b> (la mitad de lo que le queda de contrato) y el jugador queda libre. Está a gusto y no perdona nada: saldría más barato si pidiera irse o lo pones en la lista de transferibles.</p>
              <div className="row"><button className="dangerBtn" disabled={busy} onClick={() => run('release', {})}>Rescindir contrato</button><button className="sec" onClick={() => setMode(null)}>Cancelar</button></div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── Finanzas ───────────────────────────── */

type SponsorData = import('../core/sponsors').SponsorState & { base: number; generic: number };
const SP_KIND: Record<string, string> = { fijo: 'Fijo', resultados: 'Por resultados', nombre: 'Da nombre al club' };

/** Patrocinadores de la temporada (v0.18: marcas reales, ofertas simuladas). */
export function SponsorsPanel({ clubId, compact = false }: { clubId: number; compact?: boolean }) {
  const { data, reload } = useData<SponsorData>('sponsors', { clubId }, [clubId]);
  const [pick, setPick] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [openC, setOpenC] = useState(false);
  if (!data) return null;
  // En Inicio, una vez firmado desaparece (queda en Club › Finanzas); antes, una sola línea que se despliega.
  if (compact && data.locked) return msg ? <p className="small">✓ {msg}</p> : null;
  if (compact && !openC) return <section className="row tight sponsorline"><span>Patrocinadores sin firmar esta temporada</span><button className="sec" onClick={() => setOpenC(true)}>Elegir</button></section>;
  const pay = (o: SponsorData['offers'][number], wp: number) => Math.round((data.base * (o.fixed + o.perWin * wp)) / 1000) * 1000;
  const chosen = data.locked ? data.chosen : pick;
  const total = (wp: number) => data.offers.filter((o) => chosen.includes(o.id)).reduce((a, o) => a + pay(o, wp), 0);
  const toggle = (o: SponsorData['offers'][number]) => {
    if (data.locked) return;
    if (o.slot === 'principal') setPick((p) => [...p.filter((id) => !id.startsWith('p')), o.id]);
    else setPick((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : p.filter((x) => x.startsWith('s')).length >= 2 ? p : [...p, o.id]));
  };
  const row = (o: SponsorData['offers'][number]) => (
    <button key={o.id} className={`sponsor ${chosen.includes(o.id) ? 'on' : ''}`} disabled={data.locked} onClick={() => toggle(o)} aria-pressed={chosen.includes(o.id)}>
      <b>{o.brand}</b> <span className="muted small">{o.sector}</span>
      <small>{SP_KIND[o.kind]} · {o.perWin ? `${eur(pay(o, 0.3))} con 30 % de victorias, ${eur(pay(o, 0.7))} con 70 %` : eur(pay(o, 0))}</small>
    </button>
  );
  return (
    <section>
      <h3>Patrocinadores {data.locked ? '' : '· elige'}</h3>
      <p className="muted small"><Tag kind="sim" /> Ofertas simuladas: las marcas son reales, pero ninguna patrocina de verdad a tu club ni ha hecho esta oferta. Un principal y hasta dos secundarios; se cobra al cerrar la temporada. Sin firmar, cobras el patrocinio genérico (ahora {eur(data.generic)}).</p>
      <h4>Principal</h4>
      <div className="sponsors">{data.offers.filter((o) => o.slot === 'principal').map(row)}</div>
      <h4>Secundarios (hasta 2)</h4>
      <div className="sponsors">{data.offers.filter((o) => o.slot === 'secundario').map(row)}</div>
      {chosen.length > 0 && <p className="small">Total: <b>{eur(total(0.3))}</b> con 30 % de victorias · <b>{eur(total(0.5))}</b> con 50 % · <b>{eur(total(0.7))}</b> con 70 %.</p>}
      {!data.locked && <button className="primary" disabled={!pick.some((x) => x.startsWith('p'))} onClick={async () => { const r = await call<{ ok: boolean; message: string }>('signSponsors', { clubId, ids: pick }); setMsg(r.message); notifyChange(); reload(); }}>Firmar</button>}
      {data.locked && !compact && <p className="muted small">Firmado para esta temporada. El año que viene llegarán ofertas nuevas.</p>}
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}

type Fin = ReturnType<typeof import('../core/market').finances>;

type MoneyRow = { season: number; budget: number; fromCash: number; wages: number; other: number; cashEnd: number; habit: number };
/** v0.33: cuentas por temporada: lo que entra para sueldos, los sueldos firmados y la caja que quedaría. */
export function MoneyTable({ rows }: { rows: MoneyRow[] }) {
  const m = (x: number) => `${(x / 1e6).toFixed(1).replace('.', ',').replace('-', '−')}`;
  return (
    <div className="tbl"><table className="mplan">
      <thead><tr><th className="l">M€</th><th title="Presupuesto del club para sueldos">Presup.</th><th>Sueldos</th><th title="Taquilla y patrocinio menos gastos fijos">Otros</th><th title="Caja al cerrar la temporada">Caja</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.season}><td className="l">{seasonLabel(r.season)}</td><td>{m(r.budget)}{r.fromCash > 0 && <span className="warn"> +{m(r.fromCash)}</span>}</td><td className={r.wages > r.budget + r.fromCash ? 'warn' : ''}>{m(r.wages)}</td><td>{r.other > 0 ? '+' : ''}{m(r.other)}</td><td className={r.cashEnd >= 0 ? 'good' : r.cashEnd + r.habit >= 0 ? '' : 'bad'}><b>{m(r.cashEnd)}</b></td></tr>
      ))}</tbody>
    </table></div>
  );
}

export function FinanceScreen({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error } = useData<Fin>('finances', { clubId }, [clubId]);
  const [allMoves, setAllMoves] = useState(false);
  const [v, setV] = useSticky<'cuentas' | 'pabellon' | 'contratos'>('fin.view', 'cuentas');
  if (!data) return <Loading error={error} />;
  const room = data.club.budget - data.payroll;
  const expiring = data.contracts.filter((c) => c.until <= data.season);
  return (
    <div>
      <Tabs<typeof v> small value={v} onChange={setV} options={[['cuentas', 'Cuentas'], ['contratos', 'Contratos'], ['pabellon', 'Club y patrocinio']]} />
      {v === 'cuentas' && <>
      <section>
        <h3>Cuentas de la temporada {seasonLabel(data.season)}</h3>
        <ul className="plain sumlist money3">
          <li><span>Presupuesto del club <small className="muted">se repite cada año</small></span><b>{eur(data.club.budget - data.club.budget_extra)}</b></li>
          <li><span>Puesto desde la caja <small className="muted">solo esta temporada</small></span><b className={data.club.budget_extra > 0 ? 'warn' : ''}>{eur(data.club.budget_extra)}</b></li>
          <li><span>Sueldos de esta temporada</span><b>−{eur(data.payroll)}</b></li>
          <li><span><b>Margen para sueldos</b></span><b className={room < 0 ? 'bad' : 'good'}>{eur(room)}</b></li>
          <li><span><b>Caja</b> <small className="muted">fichajes, obras y sueldos que no quepan</small></span><b className={data.club.cash < 0 ? 'bad' : ''}>{eur(data.club.cash)}</b></li>
        </ul>
      </section>
      <section>
        <h3>Próximos años, si no cambias nada</h3>
        <MoneyTable rows={data.plan} />
        {(data.plan[1]?.cashEnd ?? 0) < 0 && <CoverHint gap={-data.plan[1]!.cashEnd} habit={data.sales} cover={data.cover} />}
        {(data.merit?.raise ?? 0) > 0 && <p className="small">Vas {data.merit!.rank}.º: si acabas ahí, el presupuesto fijo sube <b className="good">{eur(data.merit!.raise)}</b> más al año por resultados (ya contado). Los clubes de esa zona rondan los {eur(data.merit!.target)}.</p>}
        <p className="muted small">Presupuesto previsto con los resultados de hoy. «Otros» es taquilla y patrocinio menos gastos fijos. El «+» en amarillo es lo puesto desde la caja. No cuenta premios ni traspasos: en rojo, solo si falta más de lo que sueles sacar vendiendo. Con la caja en negativo, el presupuesto del año siguiente baja.</p>
      </section>
      <section>
        <h3>Ingresos y gastos</h3>
        <ul className="plain sumlist">
          <li><span>Taquilla hasta hoy</span><b className="good">+{eur(data.income.gate)}</b></li>
          <li><span>Patrocinio previsto <small className="muted">con {Math.round(data.income.winPct * 100)} % de victorias{data.income.merch ? `; ${eur(data.income.merch)}, por el tirón de tus jugadores` : ''}</small></span><b className="good">+{eur(data.income.sponsor)}</b></li>
          <li><span>Gastos fijos</span><b className="bad">−{eur(data.income.costs)}</b></li>
          <li><span><b>Balance</b> <small className="muted">sin premios</small></span><b className={data.income.gate + data.income.sponsor - data.income.costs < 0 ? 'bad' : 'good'}>{eur(data.income.gate + data.income.sponsor - data.income.costs)}</b></li>
        </ul>
        <p className="muted small">Cada partido en casa deja taquilla: más con buena racha, rivales grandes, afición contenta, pabellón grande y en playoffs. El patrocinio se cobra al final según las victorias y los gastos fijos son una cuarta parte del presupuesto (más o menos según tu cuerpo técnico). Lo que ganes así sube el presupuesto de la temporada siguiente; si pierdes dinero, baja.</p>
      </section>
      {data.cashBy.length > 0 && (
        <Fold title="Caja: de dónde entra y a dónde va" hint={`${data.cashBy.reduce((n, r) => n + r.n, 0)} movimientos esta temporada`}>
          <ul className="plain sumlist">
            {data.cashBy.map((r) => <li key={r.reason ?? 'x'}><span>{r.reason} <small className="muted">{r.n} {r.n === 1 ? 'movimiento' : 'movimientos'}</small></span><b className={r.total < 0 ? 'bad' : 'good'}>{r.total > 0 ? '+' : ''}{eur(r.total)}</b></li>)}
          </ul>
          <details className="small">
            <summary>Últimos movimientos</summary>
            <ul className="plain sumlist">
              {data.cashLog.map((r, i) => <li key={i}><span>Día {r.day} · {r.reason ?? 'Otros'}</span><b className={r.delta < 0 ? 'bad' : 'good'}>{r.delta > 0 ? '+' : ''}{eur(r.delta)} <small className="muted">→ {eur(r.cash_after)}</small></b></li>)}
            </ul>
          </details>
          <p className="muted small">Desde la versión 0.27. Taquilla y traspasos entran; fichajes de cuerpo técnico, obras, pasaportes y lo que pasas a sueldos salen. Al cerrar la temporada entran el patrocinio, los premios y lo que sobró del presupuesto, y salen los gastos fijos.</p>
        </Fold>
      )}
      {(data.history as unknown[]).length > 0 && (
        <Fold title="Temporadas anteriores" hint="Presupuesto, sueldos, taquilla y premios de cada año">
          <Table
            cols={[
              { key: 's', label: 'Temp.', left: true, value: (r: Record<string, number>) => r.season!, render: (r) => seasonLabel(r.season!) },
              { key: 'b', label: 'Presupuesto', value: (r) => r.budget!, render: (r) => eur(r.budget) },
              { key: 'w', label: 'Sueldos', value: (r) => r.wages!, render: (r) => eur(r.wages) },
              { key: 'g', label: 'Taquilla', value: (r) => r.gate ?? 0, render: (r) => eur(r.gate ?? 0) },
              { key: 'sp', label: 'Patrocinio', value: (r) => r.sponsor ?? 0, render: (r) => eur(r.sponsor ?? 0) },
              { key: 'p', label: 'Premios', value: (r) => r.prizes!, render: (r) => eur(r.prizes) },
              { key: 'co', label: 'Gastos', value: (r) => r.costs ?? 0, render: (r) => eur(r.costs ?? 0) },
              { key: 'c', label: 'Caja final', value: (r) => r.cash_end!, render: (r) => eur(r.cash_end) },
            ]}
            rows={data.history as Record<string, number>[]}
            rowKey={(r) => r.season!}
          />
        </Fold>
      )}
      </>}
      {v === 'pabellon' && <><OrgPanel clubId={clubId} nav={nav} /><InvestorCard clubId={clubId} full /><SponsorsPanel clubId={clubId} /></>}
      {v === 'contratos' && <>
      {expiring.length > 0 && (
        <section>
          <h3>Contratos que terminan esta temporada</h3>
          <ul className="plain">
            {expiring.map((c) => (
              <li key={c.id} className="tap" onClick={() => nav.player(c.id)}>
                {c.name} <span className="muted">· media {c.ovr} · {c.age} años · pediría {eur(c.ask)}</span> ›
              </li>
            ))}
          </ul>
          <p className="muted small">Si no los renuevas antes de empezar la temporada siguiente, se van libres.</p>
        </section>
      )}
      <section>
        <h3>Contratos</h3>
        <Table
          cols={[
            { key: 'n', label: 'Jugador', left: true, value: (r) => r.name },
            { key: 'ovr', label: 'Media', value: (r) => r.ovr },
            { key: 'age', label: 'Edad', value: (r) => r.age },
            { key: 's', label: 'Sueldo', value: (r) => r.salary, render: (r) => eur(r.salary) },
            { key: 'u', label: 'Hasta', value: (r) => r.until, render: (r) => <span className={r.until <= data.season ? 'warn' : ''}>{seasonLabel(r.until)}</span> },
            { key: 'v', label: 'Valor', value: (r) => r.value, render: (r) => eur(r.value) },
          ]}
          rows={data.contracts}
          rowKey={(r) => r.id}
          onRow={(r) => nav.player(r.id)}
        />
      </section>
      {data.transfers.length > 0 && (
        <section>
          <h3>Movimientos</h3>
          <ul className="plain">
            {(allMoves ? data.transfers : data.transfers.slice(0, 6)).map((t, i) => (
              <li key={i}>
                <span className="muted">{seasonLabel(t.season)} · </span>
                {t.name}: {t.kind === 'renovacion' ? 'renueva' : t.kind === 'rescision' ? `rescisión (${eur(t.fee)})` : t.kind === 'libre' ? `llega libre a ${t.to_club}` : `${t.from_club} → ${t.to_club} por ${eur(t.fee)}`}
              </li>
            ))}
          </ul>
          {data.transfers.length > 6 && <button className="sec" onClick={() => setAllMoves(!allMoves)}>{allMoves ? 'Ver menos' : `Ver todos (${data.transfers.length})`}</button>}
        </section>
      )}
      </>}
    </div>
  );
}

/* ───────────────────────────── Noticias ───────────────────────────── */

type NewsRow = ReturnType<typeof Q.news>[number];
const ICON: Record<string, string> = { lesion: '✚', alta: '✓', fichaje: '⇄', venta: '⇄', renovacion: '✎', rescision: '✕', retirada: '→', temporal: '◷' };

export function NewsList({ clubId, nav, limit = 12 }: { clubId: number; nav: Nav; limit?: number }) {
  const { data } = useData<NewsRow[]>('news', { clubId, limit }, [clubId, limit]);
  const ents = useEntities(data?.map((n) => n.text) ?? []);
  if (!data || data.length === 0) return null;
  return (
    <section>
      <h3>Noticias</h3>
      <ul className="plain news">
        {data.map((n) => (
          <li key={n.id} className={n.player_id ? 'tap' : ''} onClick={n.player_id ? () => nav.player(n.player_id!) : undefined}>
            <span className={`ni ${n.kind}`}>{ICON[n.kind] ?? '•'}</span>
            <span><Linked text={n.text} ents={ents?.[data.indexOf(n)]} nav={nav} /> <span className="muted small">· {n.day ? `día ${n.day}` : 'pretemporada'}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
