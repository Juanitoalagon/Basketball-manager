/** v0.43: entrenadores: tu banquillo y su cantera, el mercado y la ficha de cada uno. */
import { useMemo, useState } from 'react';
import type * as C from '../core/coaches';
import { COMP_INFO } from '../core/names';
import { call } from '../db/client';
import { eur } from './market';
import { ovrClass } from './screens';
import { Back, type Col, Loading, type Nav, Table, Tabs, Tag, Toast, notifyChange, seasonLabel, shortName, useChangeTick, useData, useSticky } from './kit';

type Detail = NonNullable<ReturnType<typeof C.coachDetail>>;
type Row = C.CoachRow;
type Res = { ok: boolean; message: string };
const SK: [C.Skill, string, string, string][] = [
  ['atk', 'Ataque', 'ATQ', 'Su equipo saca mejores tiros'], ['def', 'Defensa', 'DEF', 'El rival tira peor'], ['game', 'Partido', 'PAR', 'Acierta más al elegir y cambiar el ataque y la defensa'],
  ['dev', 'Desarrollo', 'DES', 'Los jugadores mejoran más entrenando, y los de tu cantera de entrenadores también'], ['man', 'Vestuario', 'VES', 'Mantiene alta la moral'],
];
const Stars = ({ n }: { n: number }) => <span className="stars" title="Margen de mejora estimado (1-5)">{'★'.repeat(n)}<i>{'★'.repeat(5 - n)}</i></span>;
function Skills({ c }: { c: C.Skills }) {
  return (
    <div className="coskills">
      {SK.map(([k, label, , hint]) => <div key={k} title={hint}><span>{label}</span><div className="meter"><i style={{ width: `${Math.max(0, Math.min(100, (c[k] - 40) * 1.8))}%` }} /></div><b>{c[k]}</b></div>)}
    </div>
  );
}
const rec = (w: number, l: number) => (w + l ? `${w}-${l}` : '—');

export function CoachesView({ nav }: { nav: Nav }) {
  const [v, setV] = useSticky<'mio' | 'mercado' | 'mov'>('co.view', 'mio');
  return (
    <div>
      <Tabs<typeof v> small value={v} onChange={setV} options={[['mio', 'Tu banquillo'], ['mercado', 'Mercado'], ['mov', 'Cambios']]} />
      {v === 'mio' ? <Bench nav={nav} onMarket={() => setV('mercado')} /> : v === 'mercado' ? <CoachMarket nav={nav} /> : <Moves nav={nav} />}
    </div>
  );
}

function Bench({ nav, onMarket }: { nav: Nav; onMarket: () => void }) {
  const { data, error } = useData<ReturnType<typeof C.myBench>>('myBench', null, [useChangeTick()]);
  const [, setSit] = useSticky<Sit>('co.sit', 'libres');
  const [msg, setMsg] = useState<Res | null>(null);
  if (!data) return <Loading error={error} />;
  const drop = async (id: number) => { setMsg(await call<Res>('releaseYoung', { id })); notifyChange(); };
  return (
    <>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      {data.headId ? <CoachCard id={data.headId} nav={nav} compact /> : <p className="muted">No tienes entrenador.</p>}
      <section>
        <h3>Cantera de entrenadores <small className="muted">{data.young.length} de {data.max}</small></h3>
        {data.young.map((y) => (
          <div key={y.id} className="staffrow">
            <div className="tap" onClick={() => nav.coach?.(y.id)}><b>{y.name}</b> <span className={`ovr ${ovrClass(y.ovr)}`}>{y.ovr}</span><br /><small className="muted">{y.age} años · {eur(y.salary)}/año · <Stars n={y.stars} /></small></div>
            <button className="sec" onClick={() => void drop(y.id)}>Soltar</button>
          </div>
        ))}
        {data.young.length < data.max && <div className="row"><button className="sec" onClick={() => { setSit('jovenes'); onMarket(); }}>Buscar jóvenes</button></div>}
        <p className="muted small">Crecen cada verano, más cuanto mejor desarrolla tu entrenador. Cada uno ayuda en los entrenamientos. Puedes ascenderlos, y si otro club los quiere de principal, te paga.</p>
      </section>
    </>
  );
}

function CoachCard({ id, nav, compact }: { id: number; nav: Nav; compact?: boolean }) {
  const { data, error, reload } = useData<Detail | null>('coachDetail', { id }, [id]);
  const [msg, setMsg] = useState<Res | null>(null);
  const [years, setYears] = useState(2);
  if (data === null) return <Loading error={error} />;
  const d = data;
  const run = async (op: string, args: Record<string, unknown>, ask?: string) => {
    if (ask && !confirm(ask)) return;
    const r = await call<Res>(op, args);
    setMsg(r);
    if (r.ok) { reload(); notifyChange(); }
  };
  const t = d.terms;
  const mineYoung = d.role === 'cantera';
  const cost = (t?.fee ?? 0) + d.severance;
  const Years = () => (
    <select value={years} onChange={(e) => setYears(Number(e.target.value))} aria-label="Años de contrato">{[1, 2, 3].map((y) => <option key={y} value={y}>{y} {y === 1 ? 'año' : 'años'}</option>)}</select>
  );
  return (
    <>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      <section>
        <div className="cohead">
          <div className={compact ? 'tap' : ''} onClick={compact ? () => nav.coach?.(d.id) : undefined}>
            <h3>{d.name}</h3>
            <p className="muted small">{d.isMine ? 'Tu entrenador' : d.clubName ? <span className={d.club_id ? 'tap' : ''} onClick={() => !compact && d.club_id && nav.club(d.club_id)}>{mineYoung ? 'En la cantera de ' : ''}{d.clubName}</span> : 'Libre'} · {d.nat}{d.age ? ` · ${d.age} años` : ''}{d.potStars ? <> · <Stars n={d.potStars} /></> : null}</p>
          </div>
          <b className={`ovr big ${ovrClass(d.ovr)}`}>{d.ovr}</b>
        </div>
        <Skills c={d} />
        <div className="kvgrid small">
          {(d.offLabel || d.defLabel) && <><span>Su estilo</span><b>{[d.offLabel, d.defLabel].filter(Boolean).join(' · ')}</b></>}
          {d.role === 'jefe' && <><span>Contrato</span><b>{d.until !== null ? `hasta ${seasonLabel(d.until)}` : '—'} · {eur(d.salary)}/año</b></>}
          {d.now && <><span>Con {d.isMine ? 'tu equipo' : 'su equipo'} esta temporada</span><b>{rec(d.now.w, d.now.l)}</b></>}
        </div>
        {d.isMine && <div className="row tight"><Years /><button className="sec" onClick={() => void run('renewCoach', { years })}>Renovar</button>{compact && <button className="link" onClick={() => nav.coach?.(d.id)}>Ver ficha</button>}</div>}
        {!d.isMine && t && (
          <>
            <p className={`small ${t.ok || mineYoung ? '' : 'muted'}`}>{mineYoung ? 'Puedes ascenderlo a primer entrenador.' : `${t.why}.`}{(t.ok || mineYoung) && <> Cobraría <b>{eur(mineYoung ? Math.max(d.salary, t.ask) : t.ask)}</b> al año.{d.severance > 0 && <> Cesar a {shortName(d.mineName ?? '')} cuesta {eur(d.severance)}.</>}</>}</p>
            <div className="row tight">
              {(t.ok || mineYoung) && <><Years /><button onClick={() => void run('hireCoach', { id: d.id, years }, `¿${mineYoung ? 'Ascender' : 'Fichar'} a ${d.name}?${d.mineName ? ` ${d.mineName} dejará el equipo.` : ''}${cost > 0 ? ` Coste ahora: ${eur(cost)}.` : ''}`)}>{mineYoung ? 'Ascender' : 'Fichar'}</button></>}
              {d.canYoung && <button className="sec" onClick={() => void run('signYoung', { id: d.id })}>A la cantera ({eur(d.youngPay)}/año)</button>}
              {mineYoung && <button className="sec" onClick={() => void run('releaseYoung', { id: d.id })}>Soltar</button>}
            </div>
          </>
        )}
        {!compact && <p className="muted small">{d.origin === 'generado' ? <><Tag kind="sim" /> Entrenador inventado por el juego.</> : d.origin === 'exjugador' ? d.note : <>{d.note ? `${d.note}. ` : ''}<Tag kind="est" /> Sus valores son una estimación.{d.source ? ` Fuente: ${d.source}.` : ''}</>}</p>}
      </section>
      {!compact && d.log.length > 0 && (
        <section>
          <h3>Trayectoria en la partida</h3>
          <ul className="plain small colog">
            {d.log.map((l, i) => <li key={i}><span>{seasonLabel(l.season)}</span><span>{KIND[l.kind] ?? l.kind}{l.club ? ` · ${l.club}` : ''}{l.title ? <b> · {l.title}</b> : ''}</span><b>{l.w + l.l ? rec(l.w, l.l) : ''}</b></li>)}
          </ul>
        </section>
      )}
    </>
  );
}
const KIND: Record<string, string> = { temporada: 'Temporada', fichaje: 'Firma', destitucion: 'Destituido', salida: 'Se marcha', retirada: 'Se retira' };

export function CoachScreen({ id, nav, viewer }: { id: number; nav: Nav; viewer?: boolean }) {
  return <div className={viewer ? 'viewer' : ''}><Back onBack={nav.back} /><CoachCard id={id} nav={nav} /></div>;
}

type Sit = 'libres' | 'vendrian' | 'club' | 'jovenes' | 'todos';
function CoachMarket({ nav }: { nav: Nav }) {
  const { data, error } = useData<ReturnType<typeof C.coachList>>('coachList', null, [useChangeTick()]);
  const [sit, setSit] = useSticky<Sit>('co.sit', 'libres');
  const [comp, setComp] = useSticky('co.comp', 0);
  const [q, setQ] = useSticky('co.q', '');
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => (sit === 'todos' || (sit === 'libres' ? r.role === 'libre' : sit === 'vendrian' ? r.ok && r.club_id !== data!.myClub : sit === 'club' ? r.role === 'jefe' : r.young)) && (!comp || r.comp === comp) && (!n || r.name.toLowerCase().includes(n)));
  }, [data, sit, comp, q]);
  const comps = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.comp).filter((c): c is number => c !== null))].sort((a, b) => a - b), [data]);
  if (!data) return <Loading error={error} />;
  const cols: Col<Row>[] = [
    { key: 'name', label: 'Entrenador', left: true, value: (r) => r.name, render: (r) => <>{r.name}{r.pot ? <> <Stars n={r.pot} /></> : null}</> },
    { key: 'ovr', label: 'Media', value: (r) => r.ovr, render: (r) => <b className={`ovr ${ovrClass(r.ovr)}`}>{r.ovr}</b> },
    { key: 'club', label: 'Club', left: true, value: (r) => r.club ?? 'Libre', render: (r) => (r.club ? <>{r.club} <small className="muted">{r.compName}</small></> : <span className="good">Libre</span>) },
    ...SK.map(([k, label, short]): Col<Row> => ({ key: k, label: short, title: label, value: (r) => r[k] })),
    { key: 'age', label: 'Edad', value: (r) => r.age },
    { key: 'rec', label: 'V-D', title: 'Victorias y derrotas en la partida', value: (r) => r.w - r.l, render: (r) => rec(r.w, r.l) },
    { key: 'tit', label: 'Títulos', value: (r) => r.titles, render: (r) => r.titles || '' },
    { key: 'ask', label: 'Cobraría', value: (r) => r.ask, render: (r) => eur(r.club_id === data.myClub ? r.salary : r.ask) },
    { key: 'fee', label: 'A su club', value: (r) => r.fee, render: (r) => (r.fee ? eur(r.fee) : '—') },
  ];
  return (
    <>
      <div className="filters two">
        <input type="text" placeholder="Buscar por nombre" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar entrenador" />
        <label className="fl"><small>Situación</small>
          <select value={sit} onChange={(e) => setSit(e.target.value as Sit)}>
            <option value="libres">Libres</option><option value="vendrian">Vendrían a tu club</option><option value="jovenes">Para tu cantera</option><option value="club">Con equipo</option><option value="todos">Todos</option>
          </select>
        </label>
        <label className="fl"><small>Liga</small>
          <select value={comp} onChange={(e) => setComp(Number(e.target.value))}>
            <option value={0}>Todas</option>{comps.map((c) => <option key={c} value={c}>{COMP_INFO[c]?.name ?? c}</option>)}
          </select>
        </label>
      </div>
      <Table<Row> id="coaches" page={30} cols={cols} rows={rows} rowKey={(r) => r.id} onRow={(r) => nav.coach?.(r.id)} highlight={(r) => r.club_id === data.myClub} defaultSort={{ key: 'ovr', desc: true }} />
      <p className="muted small">{rows.length} entrenadores · {SK.map(([, l, s]) => `${s} ${l.toLowerCase()}`).join(' · ')}</p>
    </>
  );
}

function Moves({ nav }: { nav: Nav }) {
  const { data, error } = useData<ReturnType<typeof C.myBench>>('myBench', null, [useChangeTick()]);
  if (!data) return <Loading error={error} />;
  if (!data.moves.length) return <p className="muted">Todavía no ha habido cambios en los banquillos.</p>;
  return (
    <section>
      <ul className="plain small colog">
        {data.moves.map((m) => <li key={m.id} className="tap" onClick={() => nav.coach?.(m.coach_id)}><span>{seasonLabel(m.season)}</span><span><b>{m.name}</b> · {KIND[m.kind] ?? m.kind} · {m.club}</span><b>{m.kind !== 'fichaje' && m.w + m.l ? rec(m.w, m.l) : ''}</b></li>)}
      </ul>
    </section>
  );
}
