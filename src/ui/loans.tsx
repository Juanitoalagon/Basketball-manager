/** v0.13: cedidos (cómo juegan y recuperarlos) y precontratos para la temporada siguiente. */
import { useState } from 'react';
import type * as CL from '../core/club';
import type * as M from '../core/market';
import { call } from '../db/client';
import { Loading, type Nav, Tabs, Toast, f1, shortName, useData, useSticky } from './kit';
import { MoneyInput, eur } from './market';

type Loan = ReturnType<typeof CL.loansOf>[number];
type Res = { ok: boolean; message: string; counter?: number };

export function LoansView({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<Loan[]>('loans', { clubId }, [clubId]);
  const [msg, setMsg] = useState<Res | null>(null);
  if (!data) return <Loading error={error} />;
  const out = data.filter((l) => l.mine);
  const inn = data.filter((l) => !l.mine);
  const recall = async (id: number) => {
    const r = await call<Res>('recallLoan', { id });
    setMsg(r);
    if (r.ok) reload();
  };
  const card = (l: Loan, mine: boolean) => {
    const mpg = l.gp ? (l.sec ?? 0) / 60 / l.gp : null;
    const verdict = mpg === null ? 'Aún no ha jugado' : mpg >= 20 ? 'Juega mucho' : mpg >= 12 ? 'Juega lo justo' : 'Apenas juega';
    return (
      <li key={l.player_id} className="loan">
        <div className="loan-top">
          <span className="tap" onClick={() => nav.player(l.player_id)}><b>{shortName(l.name)}</b> <small className="muted">{l.pos1} · {l.ovr} · {l.age} años</small></span>
          <span className={`pill ${mpg !== null && mpg < 12 ? 'bad' : ''}`}>{verdict}</span>
        </div>
        <div className="small muted">{mine ? `En ${l.club}` : `De ${l.owner}`} · pagas el {Math.round((mine ? 1 - l.share : l.share) * 100)} % de su sueldo</div>
        <div className="loan-stats">
          <span><b>{l.gp ?? 0}</b><small>partidos</small></span>
          <span><b>{mpg === null ? '—' : f1(mpg)}</b><small>min/partido</small></span>
          <span><b>{l.last5 === null ? '—' : f1(l.last5)}</b><small>min últimos 5</small></span>
          <span><b>{l.gp ? f1((l.pts ?? 0) / l.gp) : '—'}</b><small>puntos</small></span>
          <span><b>{l.gp ? f1((l.reb ?? 0) / l.gp) : '—'}</b><small>rebotes</small></span>
          <span><b>{l.gp ? f1((l.ast ?? 0) / l.gp) : '—'}</b><small>asist.</small></span>
        </div>
        <div className="row"><button className="sec" onClick={() => void recall(l.player_id)}>{mine ? 'Recuperarlo' : 'Devolverlo'}</button></div>
      </li>
    );
  };
  return (
    <div>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      <section>
        <h3>Tus cedidos</h3>
        {out.length ? <ul className="plain loans">{out.map((l) => card(l, true))}</ul> : <p className="muted small">No tienes jugadores cedidos. Puedes ceder a uno desde su ficha (Contrato y mercado).</p>}
        <p className="muted small">Si alguien apenas juega en su club de cesión, recupéralo (solo con el mercado abierto). «Min últimos 5»: minutos de media en los cinco últimos partidos de su club (en las ligas extranjeras de simulación rápida solo hay totales de temporada).</p>
      </section>
      {inn.length > 0 && (
        <section>
          <h3>Cedidos en tu club</h3>
          <ul className="plain loans">{inn.map((l) => card(l, false))}</ul>
        </section>
      )}
    </div>
  );
}

type PV = ReturnType<typeof M.precontractView>;
export function PrecontractView({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<PV>('precontracts', { clubId }, [clubId]);
  const [open, setOpen] = useState<number | null>(null);
  const [salary, setSalary] = useState(0);
  const [years, setYears] = useState(2);
  const [msg, setMsg] = useState<Res | null>(null);
  const [pos, setPos] = useState('');
  const [src, setSrc] = useSticky<'europa' | 'nba' | 'ncaa'>('pre.src', 'europa');
  if (!data) return <Loading error={error} />;
  const offer = async (id: number) => {
    const r = await call<Res>('signPrecontract', { clubId, id, salary, years });
    setMsg(r);
    if (r.counter) setSalary(r.counter);
    if (r.ok) { setOpen(null); reload(); }
  };
  const cancel = async (id: number) => { setMsg(await call<Res>('cancelPrecontract', { clubId, id })); reload(); };
  const all = src === 'nba' ? data.nba : src === 'ncaa' ? data.ncaa : data.targets;
  const list = all.filter((t) => !pos || t.pos1 === pos || t.pos2 === pos);
  const next = `${data.season + 1}-${String((data.season + 2) % 100).padStart(2, '0')}`;
  return (
    <div>
      <Toast text={msg?.message} ok={msg?.ok ?? true} />
      <section>
        <h3>Fichados para {next}</h3>
        {data.mine.length ? (
          <ul className="plain advice">
            {data.mine.map((m) => (
              <li key={m.id}>
                <span className="tap" onClick={() => nav.player(m.id)}><b>{shortName(m.name)}</b> <small className="muted">{m.pos1} · {m.ovr} · {m.club ?? 'libre'} · {eur(m.salary)} × {m.years}{m.cond === 'draft' ? ' · si no sale en 1.ª ronda del draft' : ''}</small></span>
                <button className="sec" onClick={() => void cancel(m.id)}>Anular</button>
              </li>
            ))}
          </ul>
        ) : <p className="muted small">Todavía ningún acuerdo.</p>}
        <p className="muted small">Negocias ahora, sin pagar traspaso, y llegan al empezar la temporada que viene; su club ya no podrá renovarles. También jugadores NBA en su último año a los que su equipo no renovará, y universitarios aunque les quede NCAA (el acuerdo se anula si salen en la primera ronda del draft{data.ncaaNow ? '; ahora, en pretemporada, dejan la universidad y se incorporan ya' : ''}).</p>
      </section>
      <section>
        <Tabs<'europa' | 'nba' | 'ncaa'> value={src} onChange={(v) => { setSrc(v); setOpen(null); }} options={[['europa', 'Europa y España'], ['nba', 'NBA'], ['ncaa', 'NCAA']]} />
        <div className="segs wrap">
          {['', 'PG', 'SG', 'SF', 'PF', 'C'].map((p) => <button key={p} className={pos === p ? 'on' : ''} onClick={() => setPos(p)}>{p || 'Todos'}</button>)}
        </div>
        <ul className="plain targets">
          {list.slice(0, 60).map((t) => (
            <li key={t.id} className={t.outlook.ok ? '' : 'dim'}>
              <div className="loan-top">
                <span className="tap" onClick={() => nav.player(t.id)}><b>{shortName(t.name)}</b> <small className="muted">{t.pos1}{t.pos2 ? `/${t.pos2}` : ''} · {t.ovr}{src === 'ncaa' ? ` (pot. ${t.potential_est})` : ''} · {t.age} años · {t.club}</small>
                  {t.outlook.label && <small className={`olabel ${t.outlook.ok ? '' : 'no'}`}>{t.outlook.label}</small>}</span>
                {t.outlook.ok
                  ? <button className="sec" onClick={() => { setOpen(open === t.id ? null : t.id); setSalary(t.ask); setYears(t.age >= 31 ? 1 : 2); setMsg(null); }}>{open === t.id ? 'Cerrar' : 'Negociar'}</button>
                  : <button className="sec" onClick={() => setMsg({ ok: false, message: t.outlook.detail })}>¿Por qué?</button>}
              </div>
              {open === t.id && (
                <div className="nego">
                  {t.outlook.detail && <p className="small">{t.outlook.detail}</p>}
                  <p className="small muted">Pide alrededor de {eur(t.ask)} por temporada{t.salary ? ` (ahora cobra ${eur(t.salary)})` : ''}.</p>
                  <MoneyInput label="Sueldo" value={salary} onChange={setSalary} step={10_000} />
                  <div className="segs">{[1, 2, 3, 4].map((y) => <button key={y} className={years === y ? 'on' : ''} onClick={() => setYears(y)}>{y} {y === 1 ? 'año' : 'años'}</button>)}</div>
                  <div className="row"><button onClick={() => void offer(t.id)}>{src === 'ncaa' && data.ncaaNow ? 'Ofrecer (se incorpora ya)' : 'Ofrecer'}</button></div>
                </div>
              )}
            </li>
          ))}
          {!list.length && <li className="muted small">Nadie en esta lista.</li>}
        </ul>
      </section>
    </div>
  );
}
