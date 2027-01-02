/** Pantallas del juego: inicio, plantilla, ficha de jugador, partidos, hoja de partido y liga. */
import { InvestorCard } from './investors';
import React, { useEffect, useMemo, useState } from 'react';
import { teamInk } from './ink';
import { PlayCourt, hasPlay } from './playcourt';
import { CareerView, type CareerRow } from './career';
import { UnitsView } from './units';
import { DraftView } from './draft';
import { HallOfFame } from './legacy';
import { RecapCard } from './recap';
import { SeasonSummary } from './summary';
import { PO_SIZE } from '../core/names';
import { type Extra, HistCard, ImpactCard, ProfileBlocks, ProfileStrip, WhyCard } from './profile';
import { RequestPanel } from './inbox';
import type { Projection } from '../core/projection';
import { ATTRS, GROUP_LABEL, POS_LABEL, type AttrGroup, type Pos } from '../core/attributes';
import { ZONES } from '../core/court';
import { chemPoints, ADJ, EV, planOf } from '../core/engine';
import { type DefPlan, planText } from '../core/gameplan';
import { stepsText } from '../core/plays';
import { PlayReport } from './playreport';
import type * as Q from '../core/queries';
import type { DayReport } from '../core/season';
import { fga, fgm, pir, reb, sumLines, ts } from '../core/stats';
import type { Line } from '../core/stats';
import { call, cancelLoad, setProgressListener } from '../db/client';
import { DotMap, ZoneMap } from './ShotMap';
import { ContractCard, MarketBanner, MoneyBar, SponsorsPanel, eur } from './market';
import { Face, parseColors } from './Face';
import { clubAccent } from './look';
import { AwardsView, ClubHistory, PlayerCompare, RecordsView } from './history';
import { IndividualTraining, TrainingScreen } from './club';
import { BoardCard, EuroChoiceCard, InboxPanel, PendingPanel } from './inbox';
import { AnalysisView, EvolutionView } from './analysis';
import { RotationEditor, TalkPanel } from './rotation';
import { ActionsEditor } from './actions';
import { PlayerStyle } from './advisor';
import { formLabel } from '../core/rotation';
import { actionPhrase } from '../core/actions';
import { LoansView } from './loans';
import { TacticsEditor, TendencyEditor } from './tactics';
import { PreviewView } from './preview';
import { type Advance, Crest, SubNav, Fold } from './shell';
import { GRADE_HELP, GradeTag, RTG_COLS, Back, type Col, CupoSummary, CupoTag, Linked, Loading, type Nav, Table, Tabs, Tag, clock, posSort, shortName, surnameOf, usePersist, useSticky, useChangeTick, plain, f0, f1, f2, mins, pc, pcRaw, seasonLabel, signed, useData, useEntities, Toast } from './kit';

type HomeData = NonNullable<ReturnType<typeof Q.home>> & { club: NonNullable<ReturnType<typeof Q.home>>['club'] };
type GameRow = Q.GameListRow;

const per = (l: Line, k: keyof Line) => (l.gp ? (l[k] as number) / l.gp : null);
const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «2026-10-03» → «3 oct» (o «sáb 3 oct»). */
export function fmtDate(iso: string, withDay = false): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${withDay ? `${DOW[d.getUTCDay()]} ` : ''}${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
const STAGE_LABEL: Record<string, string> = { regular: 'Liga regular', playoffs: 'Playoffs', copa: 'Copa del Rey', grupos: 'Fase de grupos', eliminatoria: 'Eliminatoria' };
const stageLabel = (s: string) => STAGE_LABEL[s] ?? s;
const COMP_NAME: Record<number, string> = { 1: 'Liga ACB', 2: 'Primera FEB', 3: 'Copa del Rey', 4: 'EuroLeague', 5: 'EuroCup', 6: 'Basketball Champions League' };
const AWARD_NAME: Record<string, string> = { mvp: 'MVP', joven: 'Mejor joven', defensor: 'Mejor defensor', sexto: 'Sexto hombre', mejorado: 'Más mejorado', quinteto: 'Quinteto ideal', quinteto2: 'Segundo quinteto', mvp_final: 'MVP de la final' };
const COMP_SHORT: Record<number, string> = { 1: 'ACB', 2: 'FEB', 3: 'Copa', 4: 'EL', 5: 'EC', 6: 'BCL', 14: 'NBAE' };
const roundLabel = (stage: string, day: number, round?: number | null) =>
  stage === 'regular' ? `J${round ?? day}` : stage === 'grupos' ? `J${round ?? Math.round(day / 2)}` : stage === 'playoffs' ? 'PO' : 'Elim.';
/** Etiqueta corta de un partido: competición (si no es la liga) y jornada. */
export function GameTag({ comp, stage, day, round }: { comp: number; stage: string; day: number; round?: number | null }) {
  return (
    <span className="muted">
      {comp >= 3 && <span className={`compbadge c${comp}`}>{COMP_SHORT[comp]}</span>}
      {roundLabel(stage, day, round)}
    </span>
  );
}

function Result({ g, clubId }: { g: GameRow; clubId?: number | null }) {
  const played = g.status === 'jugado';
  const home = g.home_id === clubId;
  const mine = clubId ? (home ? g.home_pts! : g.away_pts!) : 0;
  const theirs = clubId ? (home ? g.away_pts! : g.home_pts!) : 0;
  const wl = played && clubId && (g.home_id === clubId || g.away_id === clubId) ? (mine > theirs ? 'G' : 'P') : null;
  return (
    <span className="res">
      {wl && <b className={wl === 'G' ? 'good' : 'bad'}>{wl} </b>}
      <span className={g.home_pts !== null && g.home_pts > (g.away_pts ?? 0) ? 'win' : ''}>{g.home_short}</span>{' '}
      {played ? `${g.home_pts}-${g.away_pts}` : 'vs'}{' '}
      <span className={g.away_pts !== null && g.away_pts > (g.home_pts ?? 0) ? 'win' : ''}>{g.away_short}</span>
      {g.ot ? ` (${g.ot === 1 ? 'pr.' : `${g.ot} pr.`})` : ''}
    </span>
  );
}

/* ───────────────────────────── Inicio ───────────────────────────── */

export function HomeScreen({ nav, adv, log, day }: { nav: Nav; adv: Advance; log: DayReport[] | null; day: string }) {
  const { data, error } = useData<HomeData>('home', null, [adv.stamp, day]);
  const { busy, progress, err, go, newSeason } = adv;
  const [showPrev, setShowPrev] = useSticky('home.preview', false);
  const [panel, setPanel] = useSticky<HomeTab>('home.panel', 'hoy');
  const evEnts = useEntities(log?.flatMap((r) => r.events.map(plain)) ?? []);

  if (!data || !data.club) return <Loading error={error} />;
  const u = data.universe;
  const me = data.table.find((r) => r.club_id === data.club!.id);
  const userGames = log?.filter((r) => r.userGame).map((r) => r.userGame!) ?? [];
  const events = log?.flatMap((r) => r.events.map(plain)) ?? [];
  const playing = u.phase === 'regular' || u.phase === 'playoffs';

  return (
    <div>
      {err && <p className="error">{err}</p>}
      {u.phase === 'fin' && <EuroChoiceCard clubId={data.club.id} />}
      {u.phase === 'fin' && <><RecapCard nav={nav} /><Fold title="Cuentas, premios y contratos" hint="Lo que queda por cerrar"><SeasonSummary nav={nav} /></Fold></>}
      {u.phase === 'regular' && u.game_day === 0 && <NewSeasonDraft nav={nav} season={u.game_season} />}
      <PendingPanel clubId={data.club.id} nav={nav} />
      <InvestorCard clubId={data.club.id} />
      {data.sponsorPending && <SponsorsPanel clubId={data.club.id} compact />}
      <section className="nextmatch poster" style={posterVars(data.club.colors, data.rival?.colors ?? null)}>
        {data.next ? (() => {
          const g = data.next!;
          const atHome = g.home_id === data.club!.id;
          const mine = { id: data.club!.id, name: data.club!.short, colors: data.club!.colors, rec: me ? `${data.position}.º · ${me.w}-${me.l}` : '' };
          const his = { id: atHome ? g.away_id : g.home_id, name: atHome ? g.away_short : g.home_short, colors: data.rival?.colors ?? null, rec: data.rivalPos ? `${data.rivalPos.pos}.º · ${data.rivalPos.w}-${data.rivalPos.l}` : '' };
          const [L, R] = atHome ? [mine, his] : [his, mine];
          return (
            <>
              <div className="ps-top"><span>{COMP_NAME[g.competition_id] ?? stageLabel(g.stage)} <GameTag comp={g.competition_id} stage={g.stage} day={g.day} round={g.round} /></span><span>{data.nextDate ? fmtDate(data.nextDate, true) : `día ${g.day}`}</span></div>
              <div className="ps-vs">
                {[L, R].map((t, i) => (
                  <React.Fragment key={t.id}>
                    {i === 1 && <span className="ps-x">{data.nextDay === g.day ? 'HOY' : 'VS'}</span>}
                    <button className="ps-team" onClick={() => nav.club(t.id)}><Crest colors={t.colors} size={52} /><b>{t.name}</b><small>{t.rec}</small></button>
                  </React.Fragment>
                ))}
              </div>
              {data.rivalry && <b className="ps-riv">{data.rivalry.label}</b>}
              <div className="ps-foot"><span>{atHome ? `Recibes a ${g.away}` : `Visitas a ${g.home}`}</span><button className="link" onClick={() => setShowPrev(!showPrev)}>{showPrev ? 'Ocultar previa' : 'Ver previa ›'}</button></div>
            </>
          );
        })() : (
          <p className="muted">{u.phase === 'fin' ? 'La temporada ha terminado.' : u.phase === 'playoffs' ? 'Tu equipo no juega estos playoffs: «Seguir» va hasta el final de la temporada.' : 'Sin partidos pendientes.'}</p>
        )}
        {playing && (
          <div className="ps-act">
            {data.next && data.nextDay === data.next.day
              ? <><button disabled={!!busy} onClick={nav.live}>Jugar en directo</button><button className="sec" disabled={!!busy} onClick={() => void go('day')}>Simular</button></>
              : <button disabled={!!busy || data.nextDay === null && u.phase !== 'regular'} onClick={() => void go('mine')}>{data.next ? 'Ir al siguiente partido' : 'Seguir'}</button>}
            <div className="ps-skip" role="group" aria-label="Avanzar más">
              <span>Avanzar</span>
              <button className="sec" disabled={!!busy} onClick={() => void go('week')}>5 jornadas</button>
              {u.phase === 'regular' && <button className="sec" disabled={!!busy} onClick={() => void go('regular')}>Playoffs</button>}
              <button className="sec" disabled={!!busy} onClick={() => void go('season')}>Final</button>
            </div>
          </div>
        )}
        {showPrev && <div className="ps-prev">{data.next && <PreviewView gameId={data.next.id} nav={nav} />}</div>}
        {u.phase === 'fin' && (
          <div className="row">
            <button disabled={!!busy} onClick={() => void newSeason()}>Empezar temporada {seasonLabel(u.game_season + 1)}</button>
          </div>
        )}
        {u.phase === 'fin' && (
          <p className="muted small">Antes de empezar, renueva en Club › Finanzas › Contratos a quien quieras conservar.</p>
        )}
        {busy && (
          <div className="row">
            <span className="live">
              Simulando… {progress ? (progress.stage === 'playoffs' ? `playoffs, día ${progress.day}` : `jornada ${progress.day}`) : ''}
              {progress?.record && <b> · {progress.record}</b>}
              {progress?.last && <span className="muted"> · {progress.last}</span>}
            </span>
            <button className="sec" onClick={cancelLoad}>Detener</button>
          </div>
        )}
        {data.result.length > 0 && <SeasonResults rows={data.result} />}
      </section>

      <HomeKpis onTable={() => nav.tab?.('comp', ['comp.view', 'liga'])} clubId={data.club.id} pos={me ? `${data.position}.º` : '—'} rec={me ? `${me.w}-${me.l}` : '0-0'} euro={data.euro} />

      {log && (userGames.length > 0 || events.length > 0) && (
        <section>
          <h3>Lo último</h3>
          <ul className="plain">
            {userGames.slice(-6).reverse().map((g) => (
              <li key={g.id} className="tap" onClick={() => nav.game(g.id)}>
                {g.comp >= 3 && <span className={`compbadge c${g.comp}`}>{COMP_SHORT[g.comp]}</span>}{g.home} <b>{g.homePts}-{g.awayPts}</b> {g.away} ›
              </li>
            ))}
            {events.map((e, i) => (
              <li key={`e${i}`}><Linked text={e} ents={evEnts?.[i]} nav={nav} /></li>
            ))}
          </ul>
        </section>
      )}

      {data.star && (
        <section className="spot tap" onClick={() => nav.player(data.star!.id)}>
          {data.star.origin === 'real' ? <span className="spot-n jersey" style={posterVars(data.club.colors, null)}>{data.star.ovr}</span> : <Face id={data.star.id} nationality={data.star.nat} age={data.star.age} colors={data.club.colors} size={64} />}
          <div><small>El que mejor está</small><b>{data.star.name}</b><span>{f1(data.star.pts)} pts · {f1(data.star.reb)} reb · {f1(data.star.ast)} ast <i>en sus {data.star.n} últimos</i></span></div>
        </section>
      )}

      <SubNav<HomeTab> value={panel} onChange={setPanel} options={[['hoy', 'Hoy', 'avisos'], ['prensa', 'Prensa', 'prensa']]} />
      {panel === 'prensa' ? <PressPanel nav={nav} stamp={`${u.game_season}-${u.game_day}`} /> : <>
        <InboxPanel clubId={data.club.id} nav={nav} />
        <Fold title="Despacho" hint="Dinero, mercado y directiva"><MoneyBar clubId={data.club.id} /><MarketBanner nav={nav} /><BoardCard clubId={data.club.id} /></Fold>
      </>}
    </div>
  );
}
type HomeTab = 'hoy' | 'prensa';
/** Colores del cartel: el tuyo a un lado y el del rival al otro. */
function posterVars(a: string | null, b: string | null): React.CSSProperties {
  const pick = (c: string | null) => clubAccent(c) ?? '#3a4353';
  return { '--pa': pick(a), '--pb': pick(b) } as React.CSSProperties;
}

/** v0.33: cuatro cifras de un vistazo. */
function HomeKpis({ clubId, pos, rec, euro, onTable }: { onTable: () => void; clubId: number; pos: string; rec: string; euro: HomeData['euro'] }) {
  const tick = useChangeTick();
  const { data: b } = useData<{ confidence: number; chemistry: number; cash: number }>('board', { clubId }, [clubId, tick]);
  const col = (v: number) => (v >= 60 ? 'good' : v >= 40 ? 'warn' : 'bad');
  return (
    <>
      <div className="kpis home">
        <div className="tap" onClick={onTable}><div className="kv">{pos}</div><div className="kk">Liga, {rec} ›</div></div>
        <div><div className={`kv ${b && b.cash < 0 ? 'bad' : ''}`}>{b ? `${(b.cash / 1e6).toFixed(2).replace('.', ',').replace('-', '−')} M` : '…'}</div><div className="kk">Caja (€)</div></div>
        <div><div className={`kv ${b ? col(b.confidence) : ''}`}>{b ? Math.round(b.confidence) : '…'}</div><div className="kk">Directiva</div></div>
        <div><div className={`kv ${b ? col(b.chemistry) : ''}`}>{b ? Math.round(b.chemistry) : '…'}</div><div className="kk">Química{b ? `, ${chemPoints(b.chemistry) >= 0 ? '+' : '−'}${Math.abs(chemPoints(b.chemistry)).toFixed(1).replace('.', ',')} p` : ''}</div></div>
      </div>
      {euro && <p className="small" style={{ margin: '0 4px 8px' }}><span className="muted">{euro.comp}:</span> <b>{euro.w}-{euro.l}</b>{euro.pos ? <span className="muted"> · {euro.pos}.º de {euro.groupSize} en su grupo</span> : null}</p>}
    </>
  );
}

/* ───────────────────────────── Plantilla ───────────────────────────── */

type SquadData = ReturnType<typeof Q.squad>;
type SquadRow = SquadData['players'][number];
type Group = 'cards' | 'basic' | 'shoot' | 'adv' | 'bio';

export function SquadScreen({ clubId, nav, isMine, onBack }: { clubId: number; nav: Nav; isMine: boolean; onBack?: () => void }) {
  type V = 'plantilla' | 'quinteto' | 'tacticas' | 'entreno';
  const [view0, setView] = useSticky<V>('squad.view', 'plantilla');
  const view: V = ['plantilla', 'quinteto', 'tacticas', 'entreno'].includes(view0) ? view0 : 'plantilla';
  if (isMine && !onBack) {
    return (
      <div>
        <SubNav<V> value={view} onChange={setView} options={[['plantilla', 'Plantilla', 'plantilla'], ['quinteto', 'Rotación', 'rotacion'], ['tacticas', 'Táctica', 'tactica'], ['entreno', 'Entreno', 'entreno']]} />
        {view === 'plantilla' ? <><SquadTable clubId={clubId} nav={nav} /><Fold title="Cedidos" hint="Los que tienes fuera y los que te han dejado"><LoansView clubId={clubId} nav={nav} /></Fold></>
          : view === 'quinteto' ? <><RotationEditor clubId={clubId} nav={nav} /><Fold title="Quintetos" hint="Qué cinco funcionan mejor juntos"><UnitsView clubId={clubId} nav={nav} /></Fold></>
            : view === 'tacticas' ? <TacticsEditor clubId={clubId} nav={nav} /> : <><TrainingScreen clubId={clubId} /><IndividualTraining clubId={clubId} nav={nav} /></>}
      </div>
    );
  }
  return <OtherClub clubId={clubId} nav={nav} onBack={onBack} />;
}

function OtherClub({ clubId, nav, onBack }: { clubId: number; nav: Nav; onBack?: () => void }) {
  const [view, setView] = useSticky<'plantilla' | 'historia'>('club.view', 'plantilla');
  return (
    <div>
      {view === 'historia' && onBack && <Back onBack={onBack} />}
      {view === 'plantilla' ? <SquadTable clubId={clubId} nav={nav} onBack={onBack} tabs={<Tabs<'plantilla' | 'historia'> small value={view} onChange={setView} options={[['plantilla', 'Plantilla'], ['historia', 'Historia']]} />} /> : (
        <>
          <Tabs<'plantilla' | 'historia'> small value={view} onChange={setView} options={[['plantilla', 'Plantilla'], ['historia', 'Historia']]} />
          <ClubHistory clubId={clubId} nav={nav} />
        </>
      )}
    </div>
  );
}

/** v0.35: la plantilla por líneas, con cara, media, papel en números y lo que hay que saber de cada uno. */
const LINES: [string, Pos[]][] = [['Bases', ['PG']], ['Aleros', ['SG', 'SF']], ['Interiores', ['PF', 'C']]];
function SquadCards({ data, nav, spanish }: { data: SquadData; nav: Nav; spanish: boolean }) {
  return (
    <div className="roster">
      {LINES.map(([label, ps]) => {
        const xs = data.players.filter((r) => ps.includes(r.pos1));
        if (!xs.length) return null;
        return (
          <div key={label}>
            <h3>{label}<small>{xs.length}</small></h3>
            <ul className="plain">
              {xs.map((r) => {
                const l = r.line;
                const g = r.grade?.last5?.total ?? r.grade?.season?.total ?? null;
                return (
                  <li key={r.id} className="tap" onClick={() => nav.player(r.id)}>
                    {r.origin !== 'real' ? <Face id={r.id} nationality={r.nationality} age={r.age} colors={data.club.colors} size={46} /> : <span className="jersey" style={posterVars(data.club.colors, null)}>{r.number ?? '–'}</span>}
                    <div className="rc-b">
                      <b>{r.name}</b>
                      <small>{spanish && <CupoTag nationality={r.nationality} />} {r.pos1}{r.pos2 ? `/${r.pos2}` : ''} · {r.age} años{r.until ? (r.until <= data.season ? ' · acaba contrato' : ` · hasta ${r.until + 1}`) : ''}</small>
                      {l ? <span className="rc-s"><i>{f1(l.pts / l.gp)}</i> pts <i>{f1(reb(l) / l.gp)}</i> reb <i>{f1(l.ast / l.gp)}</i> ast <i>{mins(l.sec, l.gp)}</i>′</span> : <span className="rc-s">Sin partidos esta temporada</span>}
                      {(r.injury_games > 0 || r.wants_out > 0 || r.morale < 40) && <span className="rc-w">{r.injury_games > 0 ? `Lesionado: ${r.injury_games} ${r.injury_games === 1 ? 'partido' : 'partidos'}` : r.wants_out ? 'Quiere salir' : 'Descontento'}</span>}
                    </div>
                    <div className="rc-o"><b className={`ovr ${ovrClass(r.ovr)}`}>{r.ovr}</b>{g !== null && <small className={g >= 6.6 ? 'good' : g < 5.6 ? 'bad' : ''}>{f1(g)}</small>}</div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
/** v0.43: el entrenador de un club, en una línea. */
export function ClubCoach({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data } = useData<{ id: number; name: string; ovr: number } | null>('clubCoach', { clubId }, [clubId, useChangeTick()]);
  return data ? <div className="muted small tap" onClick={() => nav.coach?.(data.id)}>Entrenador: <b>{data.name}</b> <span className={`ovr ${ovrClass(data.ovr)}`}>{data.ovr}</span></div> : null;
}

function SquadTable({ clubId, nav, onBack, tabs }: { clubId: number; nav: Nav; onBack?: () => void; tabs?: React.ReactNode }) {
  const [filter, setFilter] = useSticky<string>('squad.filter', 'all');
  const fv: 'all' | 'liga' | 'po' | number = filter === 'all' || filter === 'liga' || filter === 'po' ? filter : Number(filter);
  const { data, error } = useData<SquadData>('squad', { clubId, filter: fv }, [clubId, filter]);
  // v0.37: se abre en Básicas y recuerda la que elijas.
  const [group, setGroup] = usePersist<Group>('squad.view', 'basic');
  if (!data) return <Loading error={error} />;
  const L = (r: SquadRow) => r.line;
  const pg = (k: keyof Line) => (r: SquadRow) => (L(r) ? per(L(r)!, k) : null);
  const spanish = data.club.country === 'ES';
  const base: Col<SquadRow>[] = [{
    key: 'name', label: 'Jugador', left: true, value: (r) => r.name,
    render: (r) => (
      <span className="pname">
        {r.origin !== 'real' && <Face id={r.id} nationality={r.nationality} age={r.age} colors={data.club.colors} size={22} />}
        <span><span className="num">{r.number ?? ''}</span> {spanish && <CupoTag nationality={r.nationality} />} {shortName(r.name)}{r.injury_games > 0 && <span className="bad" title={r.injury ?? ''}> ✚</span>}{r.wants_out ? <small className="flag"> pide salir</small> : r.listed ? <small className="flag"> transferible</small> : null}</span>
      </span>
    ),
  },
  { key: 'pos', label: 'Pos.', asc: true, value: (r) => posSort(r.pos1, r.pos2), render: (r) => `${r.pos1}${r.pos2 ? `/${r.pos2}` : ''}` },
  { key: 'ovr', label: 'Media', title: 'Media en su posición', value: (r) => r.ovr, render: (r) => <b className={`ovr ${ovrClass(r.ovr)}`}>{r.ovr}</b> },
  ];
  const groups: Record<Exclude<Group, 'cards'>, Col<SquadRow>[]> = {
    basic: [
      { key: 'gp', label: 'PJ', value: (r) => L(r)?.gp ?? 0 },
      { key: 'grade', label: 'NOTA', title: GRADE_HELP, value: (r) => r.grade?.season?.total ?? null, render: (r) => <GradeTag g={r.grade?.season} /> },
      { key: 'min', label: 'MIN', value: (r) => (L(r) ? L(r)!.sec / 60 / L(r)!.gp : null), render: (r) => (L(r) ? mins(L(r)!.sec, L(r)!.gp) : '—') },
      { key: 'pts', label: 'PTS', value: pg('pts'), render: (r) => f1(pg('pts')(r)) },
      { key: 'reb', label: 'REB', value: (r) => (L(r) ? reb(L(r)!) / L(r)!.gp : null), render: (r) => (L(r) ? f1(reb(L(r)!) / L(r)!.gp) : '—') },
      { key: 'ast', label: 'AST', value: pg('ast'), render: (r) => f1(pg('ast')(r)) },
      { key: 'stl', label: 'ROB', value: pg('stl'), render: (r) => f1(pg('stl')(r)) },
      { key: 'blk', label: 'TAP', value: pg('blk'), render: (r) => f1(pg('blk')(r)) },
      { key: 'tov', label: 'PÉR', value: pg('tov'), render: (r) => f1(pg('tov')(r)) },
      { key: 'pir', label: 'VAL', title: 'Valoración (PIR) por partido', value: (r) => (L(r) ? L(r)!.pir / L(r)!.gp : null), render: (r) => (L(r) ? f1(L(r)!.pir / L(r)!.gp) : '—') },
    ],
    shoot: [
      { key: 'fg', label: 'TC%', value: (r) => (L(r) && fga(L(r)!) ? fgm(L(r)!) / fga(L(r)!) : null), render: (r) => (L(r) ? pc(fga(L(r)!) ? fgm(L(r)!) / fga(L(r)!) : null) : '—') },
      { key: 't2', label: 'T2', value: (r) => L(r)?.fga2 ?? 0, render: (r) => (L(r) ? `${L(r)!.fgm2}/${L(r)!.fga2}` : '—') },
      { key: 't2p', label: 'T2%', value: (r) => (L(r)?.fga2 ? L(r)!.fgm2 / L(r)!.fga2 : null), render: (r) => pc(L(r)?.fga2 ? L(r)!.fgm2 / L(r)!.fga2 : null) },
      { key: 't3', label: 'T3', value: (r) => L(r)?.fga3 ?? 0, render: (r) => (L(r) ? `${L(r)!.fgm3}/${L(r)!.fga3}` : '—') },
      { key: 't3p', label: 'T3%', value: (r) => (L(r)?.fga3 ? L(r)!.fgm3 / L(r)!.fga3 : null), render: (r) => pc(L(r)?.fga3 ? L(r)!.fgm3 / L(r)!.fga3 : null) },
      { key: 't1', label: 'T1', value: (r) => L(r)?.fta ?? 0, render: (r) => (L(r) ? `${L(r)!.ftm}/${L(r)!.fta}` : '—') },
      { key: 'ftp', label: 'T1%', value: (r) => (L(r)?.fta ? L(r)!.ftm / L(r)!.fta : null), render: (r) => pc(L(r)?.fta ? L(r)!.ftm / L(r)!.fta : null) },
      { key: 'efg', label: 'eFG%', value: (r) => L(r)?.efg ?? null, render: (r) => pc(L(r)?.efg) },
      { key: 'ts', label: 'TS%', value: (r) => L(r)?.ts ?? null, render: (r) => pc(L(r)?.ts) },
    ],
    adv: [
      ...RTG_COLS.slice(0, 2).map((c) => ({ key: c.key, label: c.label, title: c.title, value: (r: SquadRow) => c.get(L(r)), render: (r: SquadRow) => c.show(L(r)) })),
      { key: 'usg', label: 'USG%', value: (r) => L(r)?.usg ?? null, render: (r) => pcRaw(L(r)?.usg) },
      { key: 'astp', label: 'AST%', value: (r) => L(r)?.astPct ?? null, render: (r) => pcRaw(L(r)?.astPct) },
      { key: 'rebp', label: 'REB%', value: (r) => L(r)?.rebPct ?? null, render: (r) => pcRaw(L(r)?.rebPct) },
      { key: 'tovp', label: 'PÉR%', value: (r) => L(r)?.tovPct ?? null, render: (r) => pcRaw(L(r)?.tovPct) },
      { key: 'pm40', label: '±/40', title: '+/- del equipo por cada 40 minutos con él en pista', value: (r) => (L(r) && L(r)!.sec >= 600 ? (L(r)!.pm * 2400) / L(r)!.sec : null), render: (r) => (L(r) && L(r)!.sec >= 600 ? signed(Math.round((L(r)!.pm * 2400) / L(r)!.sec)) : '—') },
      ...RTG_COLS.slice(2).map((c) => ({ key: c.key, label: c.label, title: c.title, value: (r: SquadRow) => c.get(L(r)), render: (r: SquadRow) => c.show(L(r)) })),
      { key: 'va', label: 'VA', title: 'Victorias añadidas sobre un jugador de reemplazo', value: (r) => L(r)?.va ?? null, render: (r) => f1(L(r)?.va) },
      { key: 'pm', label: '+/-', value: (r) => L(r)?.pm ?? null, render: (r) => (L(r) ? signed(L(r)!.pm) : '—') },
    ],
    bio: [
      { key: 'age', label: 'Edad', value: (r) => r.age },
      { key: 'h', label: 'Altura', value: (r) => r.height_cm, render: (r) => `${(r.height_cm / 100).toFixed(2).replace('.', ',')}` },
      { key: 'pot', label: 'Pot.', title: 'Potencial estimado por tus ojeadores', value: (r) => r.potential_est },
      { key: 'mor', label: 'Moral', value: (r) => r.morale, render: (r) => <span className={r.morale >= 60 ? 'good' : r.morale < 40 ? 'bad' : ''}>{r.morale}</span> },
      { key: 'sal', label: 'Sueldo', value: (r) => r.salary ?? 0, render: (r) => eur(r.salary) },
      { key: 'until', label: 'Hasta', value: (r) => r.until ?? 0, render: (r) => (r.until ? seasonLabel(r.until) : '—') },
      { key: 'inj', label: 'Estado', value: (r) => r.injury_games, render: (r) => (r.injury_games ? <span className="bad">✚ {r.injury} ({r.injury_games})</span> : 'Disponible') },
      { key: 'nat', label: 'Nac.', value: (r) => r.nationality, render: (r) => <CupoTag nationality={r.nationality} full /> },
    ],
  };
  return (
    <div>
      {onBack && <Back onBack={onBack} />}
      <section className="hero">
        <ClubBand colors={data.club.colors} />
        <div className="muted">{data.club.comp} · {seasonLabel(data.season)}{data.affiliate && <> · <span className="tap" onClick={() => nav.club(data.affiliate!.id)}>afiliado: <b>{data.affiliate.name}</b></span></>}</div>
        <h2>{data.club.name}</h2>
        <ClubCoach clubId={clubId} nav={nav} />
        {spanish && <CupoSummary cupo={data.cupo} />}
      </section>
      {tabs}
      <Tabs<Group> small value={group} onChange={setGroup} options={[['basic', 'Básicas'], ['shoot', 'Tiro'], ['adv', 'Avanzadas'], ['bio', 'Datos'], ['cards', 'Fichas']]} />
      {group !== 'bio' && group !== 'cards' && (
        <label className="row tight small">
          Estadísticas de{' '}
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">todas las competiciones</option>
            <option value="liga">la liga (fase regular)</option>
            <option value="po">los playoffs de liga</option>
            {data.comps.map((c) => <option key={c.id} value={String(c.id)}>{c.short}</option>)}
          </select>
        </label>
      )}
      {group === 'cards' ? <SquadCards data={data} nav={nav} spanish={spanish} /> : <Table id={`squad2-${group}`} cols={[...base, ...groups[group]]} rows={data.players} rowKey={(r) => r.id} onRow={(r) => nav.player(r.id)} defaultSort={{ key: 'pos', desc: false }} />}
      <p className="muted">Por partido{filter === 'all' ? ', sumando liga, copa y Europa' : ''}. <Tag kind="sim" /> Toca un jugador para ver su ficha.</p>
      {group === 'basic' && <p className="muted small">{GRADE_HELP}</p>}
      {group === 'adv' && <Glossary />}
    </div>
  );
}

export function ClubBand({ colors }: { colors: string | null | undefined }) {
  const c = parseColors(colors);
  return <div className="club-band" style={{ background: `linear-gradient(90deg, ${c[0]} 0 55%, ${c[1]} 55% 80%, ${c[2]} 80%)` }} />;
}

/* ───────────────────────────── Ficha de jugador ───────────────────────────── */

function WatchButton({ id, watched, onDone }: { id: number; watched: boolean; onDone: () => void }) {
  return (
    <button className={`sec small-btn ${watched ? 'on' : ''}`} onClick={async () => { await call('watch', { id, on: !watched }); onDone(); }}>
      {watched ? '★ En seguimiento' : 'Seguir'}
    </button>
  );
}

/** Corregir el nombre de cualquier jugador (por ejemplo, para poner el real). */
function NameEditor({ id, name, onDone }: { id: number; name: string; onDone: () => void }) {
  const [v, setV] = useState(name);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <details className="gloss">
      <summary>Corregir el nombre</summary>
      <div className="row tight">
        <input type="text" value={v} maxLength={40} onChange={(e) => setV(e.target.value)} aria-label="Nombre" style={{ flex: 1, marginTop: 0 }} />
        <button className="sec" disabled={v.trim() === name || v.trim().length < 2} onClick={async () => { const r = await call<{ message: string }>('renamePlayer', { id, name: v }); setMsg(r.message); onDone(); }}>Guardar</button>
      </div>
      <Toast text={msg} />
    </details>
  );
}

function PositionEditor({ id, pos1, pos2, posOvr, onDone }: { id: number; pos1: Pos; pos2: Pos | null; posOvr: { pos: Pos; ovr: number }[]; onDone: () => void }) {
  const [a, setA] = useState<Pos>(pos1);
  const [b, setB] = useState<Pos | ''>(pos2 ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const best = [...posOvr].sort((x, y) => y.ovr - x.ovr)[0]!;
  return (
    <div className="card">
      <b>Cambiar de posición</b>
      <p className="muted small">Su media pasa a ser la del puesto principal. Jugar en su puesto principal o secundario no penaliza; a un puesto de distancia, −3; a dos, −9.{best.pos !== pos1 ? ` Rinde más de ${best.pos} (${best.ovr}).` : ''}</p>
      <div className="row">
        <select value={a} onChange={(e) => setA(e.target.value as Pos)} aria-label="Posición principal">{['PG', 'SG', 'SF', 'PF', 'C'].map((x) => <option key={x} value={x}>Principal: {x}</option>)}</select>
        <select value={b} onChange={(e) => setB(e.target.value as Pos | '')} aria-label="Posición secundaria"><option value="">Sin secundaria</option>{['PG', 'SG', 'SF', 'PF', 'C'].filter((x) => x !== a).map((x) => <option key={x} value={x}>Secundaria: {x}</option>)}</select>
        <button className="sec" disabled={a === pos1 && (b || null) === pos2} onClick={async () => {
          const r = await call<{ message: string }>('setPositions', { id, pos1: a, pos2: b || null });
          setMsg(r.message);
          onDone();
        }}>Cambiar</button>
      </div>
      <Toast text={msg} />
    </div>
  );
}

type PlayerData = ReturnType<typeof Q.playerDetail>;
type PTab = 'res' | 'con' | 'tend' | 'ana' | 'evo' | 'stats' | 'log' | 'map' | 'cmp' | 'real';
/** v0.35: la ficha en apartados (antes, nueve pestañas en una fila que no cabía). v0.41: el contrato, en el segundo. */
type PGroup = 'res' | 'con' | 'num' | 'jue';
const PG0: [PGroup, string, string, [PTab, string][]][] = [
  ['res', 'Resumen', 'perfil', [['res', 'Resumen']]],
  ['con', 'Contrato', 'mercado', [['con', 'Contrato']]],
  ['num', 'Números', 'liga', [['stats', 'Temporadas'], ['ana', 'Análisis'], ['map', 'Tiro'], ['log', 'Partidos']]],
  ['jue', 'Juego', 'tactica', [['tend', 'Tendencias'], ['evo', 'Evolución'], ['cmp', 'Comparar']]],
];

export function ovrClass(v: number) {
  return v >= 75 ? 'o4' : v >= 68 ? 'o3' : v >= 60 ? 'o2' : v >= 50 ? 'o1' : 'o0';
}
function attrClass(v: number) {
  return v >= 80 ? 'a4' : v >= 65 ? 'a3' : v >= 50 ? 'a2' : v >= 35 ? 'a1' : 'a0';
}

type PassInfo = { has: string | null; ext: boolean; young: boolean; roots: string | null; pending: string | null; offers: { code: string; name: string }[]; options: { code: string; name: string; why: string | null; chance: number; cost: number }[]; cost: number } | null;
/** v0.19: pasaporte (para extracomunitarios de tu plantilla): ofertas de selecciones y solicitudes. */
function PassportBox({ id, clubId, onDone }: { id: number; clubId: number; onDone: () => void }) {
  const { data, reload } = useData<PassInfo>('passportInfo', { id }, [id]);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  if (!data || (!data.ext && !data.has)) return null;
  const run = async (op: string, args: Record<string, unknown>) => { setMsg(await call<{ ok: boolean; message: string }>(op, { clubId, id, ...args })); reload(); onDone(); };
  if (data.has) return <p className="small">Pasaporte de {data.has} (conseguido en la partida): cuenta como comunitario.</p>;
  const ok = data.options.filter((o) => !o.why);
  return (
    <div className="passbox small">
      {data.offers.map((o) => (
        <div key={o.code} className="row tight">{o.name} le ofrece el pasaporte.
          <button onClick={() => void run('answerPassport', { code: o.code, accept: true })}>Aceptar</button>
          <button className="sec" onClick={() => void run('answerPassport', { code: o.code, accept: false })}>Rechazar</button>
        </div>
      ))}
      {data.roots && <p className="muted">Tiene raíces en {data.roots}: puede pedir ese pasaporte (acuerdo de Cotonú) sin ocupar el hueco de nacionalizado de ninguna selección.</p>}
      {data.young && !data.pending ? <span className="muted">Con menos de 22 años no se puede pedir el pasaporte. Si destaca mucho, alguna selección podría ofrecérselo.</span> : data.pending ? <span className="muted">Pasaporte pedido a {data.pending}: se resuelve en la próxima ventana FIBA.</span> : (
        <button className="link" onClick={() => setOpen(!open)}>Pedir pasaporte{ok.length ? ` (${ok.length} ${ok.length === 1 ? 'opción' : 'opciones'})` : ' (ninguna selección ahora)'}</button>
      )}
      {open && !data.pending && !data.young && (
        <ul className="plain">
          {data.options.map((o) => (
            <li key={o.code} className="row tight">
              <span>{o.name}{o.why ? <span className="muted"> · {o.why}</span> : <span className="muted"> · {Math.round(o.chance * 100)} % de que se lo den</span>}</span>
              {!o.why && <button className="sec" onClick={() => void run('requestPassport', { code: o.code })}>Pedir ({eur(o.cost)})</button>}
            </li>
          ))}
        </ul>
      )}
      {msg && <Toast text={msg.message} ok={msg.ok} />}
    </div>
  );
}

/** v0.38: «Draft 2015: n.º 4». */
export const draftText = (no: number, year: number | null) => (no > 0 ? `Draft ${year}: n.º ${no}` : `Draft${year ? ` ${year}` : ''}: no elegido`);

export function PlayerScreen({ id, nav, myClub, onChanged, viewer = false }: { id: number; nav: Nav; myClub: number; onChanged: () => void; /** v0.34: en «Mi jugador» se mira, no se ficha. */ viewer?: boolean }) {
  const { data, error, reload } = useData<PlayerData>('player', { id }, [id]);
  const [tab, setTab] = useSticky<PTab>(`player.tab.${id}`, 'res');
  if (!data) return <Loading error={error} />;
  const p = data.player as Record<string, string | number | null>;
  const cur = data.career.filter((c) => c.season === data.season);
  // v0.16: toda la temporada (todos los clubes y competiciones), no solo la primera fila.
  const reg = cur.length ? sumLines(cur.map((c) => c.line)) : undefined;
  // v0.34: fuera del resumen, cabecera corta: antes ocupaba una pantalla entera en cada pestaña.
  const full = tab === 'res';
  const PG1 = viewer ? PG0.filter((g) => g[0] !== 'con') : PG0;
  const PGROUPS = data.player.origin === 'real' && String(data.player.ext_ids ?? '').includes('supermanager') ? PG1.map((g) => (g[0] === 'jue' ? [g[0], g[1], g[2], [...g[3], ['real', 'Datos reales']]] as typeof g : g)) : PG1;
  return (
    <div>
      <Back onBack={nav.back} />
      <section className={`hero ${full ? '' : 'short'}`}>
        <ClubBand colors={(p.club_colors as string | null) ?? null} />
        <div className="phead">
          {p.origin !== 'real' && <Face id={id} nationality={String(p.nationality)} age={data.age} colors={(p.club_colors as string | null) ?? null} size={full ? 64 : 40} />}
          <div>
            <div className="muted tap" onClick={() => p.club_id && nav.club(Number(p.club_id))}>
              {p.number !== null ? `#${p.number} · ` : ''}{Number(p.retired) === 2 ? `Instituto · promoción de ${(() => { try { return JSON.parse(String(p.ext_ids ?? '{}')).promocion ?? '?'; } catch { return '?'; } })()}` : Number(p.retired) === 3 ? 'En una liga no simulada' : Number(p.retired) ? 'Retirado' : p.club ?? (p.youth_club ? `Cantera · ${p.youth_club}` : 'Sin club')}{p.two_way_club ? ` (contrato doble con ${String(p.two_way_club)})` : ''} · {POS_LABEL[p.pos1 as Pos]}{p.pos2 ? ` / ${POS_LABEL[p.pos2 as Pos]}` : ''}
            </div>
            <h2>{p.name}</h2>
            <div className="keyline">
              <b className="kpos">{String(p.pos1)}{p.pos2 ? `/${p.pos2}` : ''}</b>
              <b className={`ovr big ${ovrClass(data.ovr)}`}>{data.ovr}</b>
              <span className="muted small">{data.prevOvr !== null && data.ovr !== data.prevOvr ? `${signed(data.ovr - data.prevOvr)} · ` : ''}pot. {String(p.potential_est)} · {data.age} años</span>
            </div>
            {full && <><div className="archs">{data.archetypes.map((a) => <span key={a.key} title={a.hint}>{a.label}</span>)}</div>
            <div className="ties small">
              Carácter: {data.character.known.length ? data.character.known.map((t) => <span key={t.key} className={t.good ? 'good' : 'bad'} title={t.text}>{t.label} </span>) : null}
              {!data.character.full ? <span className="muted">{data.character.known.length ? '· ' : ''}aún no se le conoce del todo</span> : !data.character.known.length ? <span className="muted">nada especial</span> : null}
            </div>
            {data.ties.length > 0 && <div className="ties small">{data.ties.map((t) => <span key={t.club_id} className="tap" title={t.source ?? 'Temporadas jugadas en esta partida'} onClick={() => nav.club(t.club_id)}>{t.club}: {t.text}{t.kind === 'leyenda' && <Tag kind="real" />}</span>)}</div>}
            {(!data.mine || data.watched) && <WatchButton id={id} watched={data.watched} onDone={reload} />}</>}
          </div>
        </div>
        {full && <><div className="chips">
          <span>{(Number(p.height_cm) / 100).toFixed(2).replace('.', ',')} m</span>
          <span>{p.weight_kg} kg</span>
          <span>Env. {(Number(p.wingspan_cm) / 100).toFixed(2).replace('.', ',')} m</span>
          <CupoTag nationality={String(p.nationality)} full />
          <span>{p.hand === 'L' ? 'Zurdo' : 'Diestro'}</span>
          {p.draft_no !== null && p.draft_no !== undefined && <span className={Number(p.draft_no) > 0 && Number(p.draft_no) <= 14 ? 'on' : ''} title={Number(p.draft_no) > 0 ? `Draft de la NBA de ${p.draft_year}: ${Number(p.draft_no) <= 30 ? 'primera' : 'segunda'} ronda` : 'Se presentó al draft de la NBA y nadie le eligió'}>{draftText(Number(p.draft_no), p.draft_year === null ? null : Number(p.draft_year))}</span>}
        </div>
        {p.mood_note && <p className="small" style={{ margin: '6px 0 0' }}>Moral {String(p.morale)} · <span className="muted">{String(p.mood_note)}</span>{Number(p.fatigue) > 0.25 && <span className="warn"> · cansado ({Math.round(Number(p.fatigue) * 100)} %)</span>}</p>}
        {p.retiring !== null && p.retiring !== undefined && Number(p.retiring) === data.season && <p className="small warn" style={{ margin: '4px 0 0' }}>Ha anunciado que se retirará al final de la temporada.</p>}
        {p.club_id !== null && <FormWhy form={Number(p.form ?? 0)} why={data.formWhy} />}
        {data.mine && <details className="talk"><summary>Hablar con él</summary><TalkPanel id={id} name={String(p.name)} wait={p.last_talk === null || p.last_talk === undefined ? 0 : Math.max(0, 6 - (data.day - Number(p.last_talk)))} onDone={reload} /></details>}
        {data.mine && <PassportBox id={id} clubId={myClub} onDone={reload} />}
        {data.mine && (Number(p.wants_out) > 0 || Number(p.listed) > 0 || data.promise) && <RequestPanel id={id} wantsOut={Number(p.wants_out) > 0} listed={Number(p.listed) > 0} promise={data.promise} onDone={reload} />}</>}
      </section>
      <SubNav<PGroup> value={PGROUPS.find((g) => g[3].some(([k]) => k === tab))![0]} onChange={(k) => setTab(PGROUPS.find((g) => g[0] === k)![3][0]![0])} options={PGROUPS.map(([k, l, i]) => [k, l, i])} />
      {PGROUPS.filter((g) => g[3].length > 1 && g[3].some(([k]) => k === tab)).map((g) => <Tabs<PTab> key={g[0]} small value={tab} onChange={setTab} options={g[3]} />)}

      {tab === 'res' && (<>
        <section>
          <h3>Temporada {seasonLabel(data.season)}</h3>
          {reg && cur.length > 1 && <p className="muted small">Medias por partido de toda la temporada ({reg.gp} partidos en todas las competiciones{new Set(cur.map((c) => c.club_id)).size > 1 ? ` y con sus ${new Set(cur.map((c) => c.club_id)).size} clubes` : ''}).</p>}
          {reg ? (
            <div className="kpis">
              {[
                ['PTS', f1(reg.pts / reg.gp)], ['REB', f1(reb(reg) / reg.gp)], ['AST', f1(reg.ast / reg.gp)], ['MIN', mins(reg.sec, reg.gp)],
                ['T2%', pc(reg.fga2 ? reg.fgm2 / reg.fga2 : null)], ['T3%', pc(reg.fga3 ? reg.fgm3 / reg.fga3 : null)], ['T1%', pc(reg.fta ? reg.ftm / reg.fta : null)], ['TS%', pc(ts(reg))],
                ['VAL', f1(pir(reg) / reg.gp)], ['ROB', f1(reg.stl / reg.gp)], ['TAP', f1(reg.blk / reg.gp)], ['+/-', `${reg.pm / reg.gp >= 0.05 ? '+' : ''}${f1(Math.abs(reg.pm / reg.gp) < 0.05 ? 0 : reg.pm / reg.gp)}`],
              ].map(([k, v]) => (
                <div key={k}><div className="kv">{v}</div><div className="kk">{k}</div></div>
              ))}
            </div>
          ) : <p className="muted">Todavía no ha jugado esta temporada.</p>}
        </section>
          {/* v0.43: los atributos, en el resumen. */}
          <ProfileBlocks id={id} nav={nav} attrs={data.attrs} prev={data.prevAttrs} extra={[
            // v0.20: la longevidad como un valor más (no suma a la media): 50 normal; cada año de más que tarda en notar la edad, +6.
            ...(data.longevo.l >= 0 ? [{ block: 'fis', label: 'Longevidad', value: Math.min(99, 50 + 6 * data.longevo.l), title: 'Cuánto tarda en notar la edad. No cuenta para la media.' } as Extra] : []),
            ...(data.marketing ? [{ block: 'men', label: 'Tirón mediático', value: data.marketing.appeal, title: 'Lo que vende: camisetas, patrocinio y entradas. No cuenta para la media.' } as Extra] : []),
          ]} />
          {data.marketing && (data.marketing.idol || data.marketing.money > 0) && (
            <p className="small">{data.marketing.idol && 'Ídolo de la afición: tira más en marketing y anima a la grada; si lo vendes mientras sea importante, la afición se enfada. '}{data.marketing.money > 0 && <span className="muted">Aporta unos {eur(data.marketing.money)} al año en marketing a su club.</span>}</p>
          )}
          <PlayerStyle id={id} mine={!!data.mine} />
        <section>
          <ImpactCard id={id} />
          <h3>Dónde rinde mejor</h3>
          <div className="chips">
            {data.posOvr.map((x) => (
              <span key={x.pos} className={x.pos === p.pos1 ? 'on' : ''}>{x.pos} {x.ovr}</span>
            ))}
          </div>
          {data.mine && <PositionEditor id={id} pos1={p.pos1 as Pos} pos2={(p.pos2 as Pos | null) ?? null} posOvr={data.posOvr} onDone={() => { reload(); onChanged(); }} />}
          {(data.awards.length > 0 || data.months.length > 0 || data.gameMvps > 0) && (
            <>
              <h3>Palmarés individual</h3>
              <ul className="plain">
                {data.gameMvps > 0 && <li>MVP del partido: {data.gameMvps} {data.gameMvps === 1 ? 'vez' : 'veces'}</li>}
                {data.months.map((m, i) => <li key={`m${i}`}>Jugador del mes ({m.month.slice(5, 7)}/{m.month.slice(0, 4)}) · {COMP_SHORT[m.competition_id]} {seasonLabel(m.season)}</li>)}
                {data.awards.map((a, i) => (
                  <li key={i}>{AWARD_NAME[a.award] ?? a.award}{a.award !== 'quinteto' && a.award !== 'quinteto2' && a.award !== 'mvp_final' && a.rank > 1 ? ` (${a.rank}º)` : ''} · {COMP_SHORT[a.competition_id]} {seasonLabel(a.season)}</li>
                ))}
              </ul>
            </>
          )}
          <NameEditor id={id} name={String(p.name)} onDone={() => { reload(); onChanged(); }} />
        </section>
      </>)}

      {tab === 'con' && !viewer && <section><ContractCard id={id} myClub={myClub} nav={nav} injury={(p.injury as string | null) ?? null} onChanged={() => { reload(); onChanged(); }} /></section>}

      {tab === 'tend' && (
        <>
          <section>
          <h3>Tendencias de tiro</h3>
          <Tendencies natural={data.tendencies.natural} real={data.tendencies.real} shots={data.tendencies.shots} />
          </section>
          <section><h3>Acciones en ataque</h3><ActionsEditor id={id} /></section>
          <Fold title="Ajustar tendencias" hint="Cuánto busca cada cosa, de 1 a 99"><TendencyEditor id={id} attrs={data.attrs} /></Fold>
        </>
      )}
      {tab === 'ana' && <AnalysisView id={id} season={data.season} />}
      {tab === 'evo' && <><WhyCard id={id} /><section>{data.age <= 24 && <ProjectionCard id={id} nav={nav} />}<HistCard id={id} /></section><EvolutionView id={id} /></>}
      {tab === 'cmp' && <PlayerCompare a={data} myClub={myClub} nav={nav} />}

      {tab === 'stats' && (
        <CareerView career={data.career as CareerRow[]} moves={data.moves} youthClub={(p.youth_club as string | null) ?? null} currentClub={(p.club as string | null) ?? null} currentClubId={(p.club_id as number | null) ?? null} season={data.season} nav={nav} national={data.national} draft={data.draft} />
      )}

      {tab === 'log' && (
        <section>
          <Table
            cols={[
              { key: 'd', label: 'Fecha', left: true, value: (r) => Number(r.day), render: (r) => <span><span className={`compbadge c${r.competition_id}`}>{String(r.comp_short)}</span> {r.stage === 'playoffs' ? 'PO' : r.stage === 'regular' || r.stage === 'grupos' ? (r.round ? `J${r.round}` : '') : r.stage === 'copa' ? '' : String(r.stage)}</span> },
              { key: 'rival', label: 'Partido', left: true, value: (r) => `${r.home_short}-${r.away_short}`, render: (r) => `${r.home_short} ${r.home_pts}-${r.away_pts} ${r.away_short}` },
              { key: 'grade', label: 'NOTA', title: GRADE_HELP, value: (r) => r.grade?.total ?? null, render: (r) => <GradeTag g={r.grade} /> },
              { key: 'min', label: 'MIN', value: (r) => r.line.sec, render: (r) => mins(r.line.sec) },
              { key: 'pts', label: 'PTS', value: (r) => r.line.pts },
              { key: 'reb', label: 'REB', value: (r) => reb(r.line) },
              { key: 'ast', label: 'AST', value: (r) => r.line.ast },
              { key: 't2', label: 'T2', value: (r) => r.line.fga2, render: (r) => `${r.line.fgm2}/${r.line.fga2}` },
              { key: 't3', label: 'T3', value: (r) => r.line.fga3, render: (r) => `${r.line.fgm3}/${r.line.fga3}` },
              { key: 'tl', label: 'T1', value: (r) => r.line.fta, render: (r) => `${r.line.ftm}/${r.line.fta}` },
              { key: 'pir', label: 'VAL', value: (r) => pir(r.line) },
              { key: 'pm', label: '+/-', value: (r) => r.line.pm, render: (r) => signed(r.line.pm) },
            ]}
            rows={data.gameLog as (Record<string, unknown> & { line: Line; day: number; stage: string; round: number | null; competition_id: number; comp_short: string; home_short: string; away_short: string; home_pts: number; away_pts: number; game_id: number; grade: { total: number; off: number; def: number; team: number } | null })[]}
            rowKey={(r) => r.game_id}
            onRow={(r) => nav.game(r.game_id)}
          />
          {data.gameLog.length > 0 && <p className="muted small">{GRADE_HELP}</p>}
          {data.gameLog.length === 0 && <p className="muted">No ha jugado ningún partido esta temporada.</p>}
        </section>
      )}

      {tab === 'real' && <RealData id={id} />}
      {tab === 'map' && <PlayerShotMap id={id} seasons={data.shotSeasons.length ? data.shotSeasons : [data.season]} />}
    </div>
  );
}

function PlayerShotMap({ id, seasons }: { id: number; seasons: number[] }) {
  const [season, setSeason] = useState(seasons[0]!);
  const [last, setLast] = useState<'all' | '5' | '10'>('all');
  const { data, error } = useData<ReturnType<typeof Q.shotZones>>('shotZones', { id, season, last: last === 'all' ? undefined : Number(last) }, [id, season, last]);
  return (
    <section>
      <div className="row">
        <label>
          Temporada{' '}
          <select value={season} onChange={(e) => setSeason(Number(e.target.value))}>
            {seasons.map((s) => (<option key={s} value={s}>{seasonLabel(s)}</option>))}
          </select>
        </label>
      </div>
      <Tabs<'all' | '5' | '10'> small value={last} onChange={setLast} options={[['all', 'Toda la temporada'], ['10', 'Últimos 10'], ['5', 'Últimos 5']]} />
      {data ? <ZoneMap mine={data.mine} league={data.league} /> : <Loading error={error} />}
      <p className="muted small">Comparado con la media de su competición en la misma temporada.</p>
    </section>
  );
}

/* ───────────────────────────── Partidos ───────────────────────────── */

export function GamesScreen({ clubId, nav }: { clubId: number; nav: Nav }) {
  const [mode, setMode] = useSticky<'mine' | 'cal' | 'days'>('games.mode', 'mine');
  return (
    <div>
      <Tabs<'mine' | 'cal' | 'days'> value={mode} onChange={setMode} options={[['mine', 'Mis partidos'], ['cal', 'Calendario'], ['days', 'Jornadas']]} />
      {mode === 'mine' ? <MySchedule clubId={clubId} nav={nav} /> : mode === 'cal' ? <MonthCalendar clubId={clubId} nav={nav} /> : <Rounds nav={nav} clubId={clubId} />}
    </div>
  );
}

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Calendario mensual de tu club: todas las competiciones, con resultado y color por competición. */
function MonthCalendar({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error } = useData<(GameRow & { date: string | null })[]>('schedule', { clubId }, [clubId]);
  const months = useMemo(() => [...new Set((data ?? []).filter((g) => g.date).map((g) => g.date!.slice(0, 7)))], [data]);
  const nextIdx = (data ?? []).findIndex((g) => g.status === 'pendiente');
  const defaultMonth = (nextIdx >= 0 ? data![nextIdx]!.date : data?.[data.length - 1]?.date)?.slice(0, 7) ?? months[0];
  const [month, setMonth] = useSticky<string | null>(`cal.month.${clubId}`, null);
  if (!data) return <Loading error={error} />;
  const m = month && months.includes(month) ? month : defaultMonth;
  if (!m) return <p className="muted">Sin partidos.</p>;
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, mo - 1, 1));
  const daysIn = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // lunes primero
  const byDate = new Map<string, (GameRow & { date: string | null })[]>();
  for (const g of data) if (g.date) (byDate.get(g.date) ?? byDate.set(g.date, []).get(g.date)!).push(g);
  const idx = months.indexOf(m);
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return (
    <section>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="sec" disabled={idx <= 0} onClick={() => setMonth(months[idx - 1]!)}>‹</button>
        <b style={{ textTransform: 'capitalize' }}>{MONTH_NAMES[mo - 1]} {y}</b>
        <button className="sec" disabled={idx >= months.length - 1} onClick={() => setMonth(months[idx + 1]!)}>›</button>
      </div>
      <div className="calgrid">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <div key={d} className="calh">{d}</div>)}
        {cells.map((d, i) => {
          if (d === null) return <div key={i} className="calc empty" />;
          const iso = `${m}-${String(d).padStart(2, '0')}`;
          const gs = byDate.get(iso) ?? [];
          return (
            <div key={i} className={`calc ${gs.length ? 'has' : ''}`}>
              <span className="cd">{d}</span>
              {gs.map((g) => {
                const home = g.home_id === clubId;
                const mine = home ? g.home_pts : g.away_pts;
                const theirs = home ? g.away_pts : g.home_pts;
                const res = g.status === 'jugado' ? (mine! > theirs! ? 'G' : 'P') : null;
                return (
                  <div key={g.id} className={`calg c${g.competition_id} ${res === 'G' ? 'win' : res === 'P' ? 'loss' : ''}`} onClick={() => (g.status === 'jugado' ? nav.game(g.id) : nav.club(home ? g.away_id : g.home_id))}>
                    <span>{home ? '' : '@'}{home ? g.away_short : g.home_short}</span>
                    {res && <b>{res} {mine}-{theirs}</b>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="muted small">
        <span className="compbadge">Liga</span><span className="compbadge c3">Copa</span><span className="compbadge c4">EL</span><span className="compbadge c5">EC</span><span className="compbadge c6">BCL</span> · @ = fuera de casa · toca un partido jugado para ver la hoja, o uno pendiente para ver al rival.
      </p>
    </section>
  );
}

function MySchedule({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error } = useData<GameRow[]>('schedule', { clubId }, [clubId]);
  if (!data) return <Loading error={error} />;
  return (
    <section>
      <ul className="plain games">
        {data.map((g) => (
          <li key={g.id} className={g.status === 'jugado' ? 'tap' : ''} onClick={g.status === 'jugado' ? () => nav.game(g.id) : undefined}>
            <GameTag comp={g.competition_id} stage={g.stage} day={g.day} round={g.round} />
            <span>{g.home_id === clubId ? 'vs' : 'en'} {g.home_id === clubId ? g.away : g.home}</span>
            <span>{g.status === 'jugado' ? <Result g={g} clubId={clubId} /> : <span className="muted">pendiente</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Rounds({ nav, clubId }: { nav: Nav; clubId: number }) {
  const [comp, setComp] = useSticky('rounds.comp', 1);
  const days = useData<{ day: number; stage: string; played: number; total: number; round: number | null; date: string | null }[]>('compDays', { comp }, [comp]);
  const [day, setDay] = useState<number | null>(null);
  const current = useMemo(() => {
    if (!days.data?.length) return null;
    const lastPlayed = [...days.data].reverse().find((d) => d.played > 0);
    return day ?? lastPlayed?.day ?? days.data[0]!.day;
  }, [days.data, day]);
  const games = useData<GameRow[]>('dayGames', { comp, day: current }, [comp, current]);
  const idx = days.data && current !== null ? days.data.findIndex((d) => d.day === current) : -1;
  return (
    <section>
      <Tabs<string> small value={String(comp)} onChange={(v) => { setComp(Number(v)); setDay(null); }} options={[['1', 'ACB'], ['2', 'FEB'], ['3', 'Copa'], ['4', 'EuroLeague'], ['5', 'EuroCup'], ['6', 'BCL']]} />
      {days.data && days.data.length === 0 && <p className="muted">{comp === 3 ? 'La Copa se juega en los días 18-20, tras la primera vuelta.' : 'Esta competición no tiene partidos esta temporada.'}</p>}
      {days.data && days.data.length > 0 && current !== null && (
        <div className="daynav">
          <button className="sec" aria-label="Jornada anterior" disabled={idx <= 0} onClick={() => setDay(days.data![idx - 1]!.day)}>‹</button>
          <select value={current} onChange={(e) => setDay(Number(e.target.value))}>
            {days.data.map((d) => (<option key={d.day} value={d.day}>{d.round ? `Jornada ${d.round}` : stageLabel(d.stage)}{d.date ? ` · ${fmtDate(d.date, true)}` : ''}{d.played === d.total ? '' : ' (pendiente)'}</option>))}
          </select>
          <button className="sec" aria-label="Jornada siguiente" disabled={idx >= days.data.length - 1} onClick={() => setDay(days.data![idx + 1]!.day)}>›</button>
        </div>
      )}
      {games.data ? (
        <ul className="plain games rounds">
          {games.data.map((g) => (
            <li key={g.id} className={`${g.status === 'jugado' ? 'tap' : ''} ${g.home_id === clubId || g.away_id === clubId ? 'me' : ''}`} onClick={g.status === 'jugado' ? () => nav.game(g.id) : undefined}>
              <span>{g.home}</span>
              <b>{g.status === 'jugado' ? `${g.home_pts}-${g.away_pts}${g.ot ? ' (pr.)' : ''}` : 'vs'}</b>
              <span>{g.away}</span>
            </li>
          ))}
        </ul>
      ) : <Loading error={games.error ?? days.error} />}
    </section>
  );
}

/* ───────────────────────────── Hoja de partido ───────────────────────────── */

type GameData = ReturnType<typeof Q.gameDetail>;
type BoxRow = GameData['players'][number];
const KIND_NAME = ['cerca del aro', 'en la pintura', 'de media distancia', 'de tres'];

/** La jugada paso a paso, debajo del tiro o la pérdida. */
export function PlaySteps({ e, names }: { e: number[]; names: Record<number, string> }) {
  const t = stepsText(e, (id) => surnameOf(names[id] ?? '¿?'));
  return t ? <small className="steps">{t}</small> : null;
}
/** Un plan de defensa en el relato: sistema, prioridad, marcaje y presión. */
/** v0.38: «Cambio de ataque: abrirse y juego de dos entre Fulano y Mengano». */
const atkText = (extra: number, a: number, b: number, n: (id: number) => string) => {
  const way = Math.floor(extra / 100) % 10, prey = Math.floor(extra / 1000);
  const x = [way === 1 ? 'abrirse y tirar' : way === 2 ? 'ir hacia dentro' : '', a && b ? `juego de dos entre ${n(a)} y ${n(b)}` : a ? `jugar para ${n(a)}` : '', prey ? `a por ${n(prey)}` : ''].filter(Boolean);
  return x.length ? `Cambio de ataque: ${x.length > 1 ? `${x.slice(0, -1).join(', ')} y ${x.at(-1)}` : x[0]}` : 'Cambio de ataque: cada uno lee el partido';
};
const planLine = (p: DefPlan, n: (id: number) => string) => planText(p, n) + (p.pressure === 'mas' ? ', con presión' : p.pressure === 'menos' ? ', sin arriesgar' : '');
export function pbpText(e: number[], names: Record<number, string>): string {
  const [type, , , , p1, p2, extra] = e as [number, number, number, number, number, number, number];
  const n = (id: number) => names[id] ?? '¿?';
  switch (type) {
    case EV.MADE: {
      const k = (extra % 100) % 10;
      const pts = Math.floor((extra % 100) / 10);
      const how = actionPhrase(Math.floor(extra / 1_000_000), k === 3);
      return `${n(p1)} anota ${KIND_NAME[k]}${how ? ` ${how}` : ''} (${pts})${p2 ? `, asistencia de ${n(p2)}` : ''}`;
    }
    case EV.MISS: {
      const k = (extra % 100) % 10;
      const blocked = Math.floor(extra / 100) % 10 === 1;
      const how = actionPhrase(Math.floor(extra / 1_000_000), k === 3);
      return `${n(p1)} falla ${KIND_NAME[k]}${how ? ` ${how}` : ''}${blocked ? `: tapón de ${n(p2)}` : ''}`;
    }
    case EV.FT_MADE: return `${n(p1)} anota un tiro libre`;
    case EV.FT_MISS: return `${n(p1)} falla un tiro libre`;
    case EV.OREB: return `Rebote ofensivo de ${n(p1)}`;
    case EV.DREB: return `Rebote defensivo de ${n(p1)}`;
    case EV.TOV: return extra === 1 ? `Funciona la trampa: la pierde ${n(p1)} y roba ${n(p2)}` : extra === 2 ? `Funciona la trampa: ${n(p1)} no encuentra salida y la pierde` : `Pérdida de ${n(p1)}${p2 ? `, robo de ${n(p2)}` : ''}`;
    case EV.FOUL: return `Falta${extra ? ' en el tiro' : ''} de ${n(p1)} sobre ${n(p2)}`;
    case EV.SUB: return `Cambio: entra ${n(p1)} por ${n(p2)}`;
    case EV.TIMEOUT: return 'Tiempo muerto';
    case EV.INJ: return `${n(p1)} se lesiona y se retira`;
    case EV.ADJUST: return extra % 100 === ADJ.ATTACK ? atkText(extra, p1, p2, n) : extra % 100 === ADJ.PLAN ? `Cambio de defensa: ${planLine(planOf(extra, p2), n)}` : extra === ADJ.MATCH ? `Ajuste defensivo: ${n(p1)} pasa a defender a ${n(p2)}` : extra === ADJ.DENY ? `Ajuste del descanso: niegan el balón a ${n(p2)}` : extra === ADJ.DOUBLE ? `Ajuste del descanso: 2 contra 1 a ${n(p2)}`
      : extra === ADJ.PERIM ? 'Cambio de defensa: salen a los tiradores (cierran el perímetro)'
      : extra === ADJ.PAINT ? 'Cambio de defensa: cierran la pintura'
      : extra === ADJ.ZONE ? 'Cambio de defensa: zona 2-3 para cerrar la pintura'
      : extra === ADJ.SWITCH ? 'Cambio de defensa: presión alta y cambios en todos los bloqueos'
      : extra === ADJ.PRESS ? 'Cambio de defensa: presión fuerte para remontar'
      : extra === ADJ.CALM ? 'Cambio de defensa: bajan la presión para no desgastarse'
      : `Ajuste defensivo: ayudas sobre ${n(p2)}`;
    default: return '';
  }
}

/** Al empezar una temporada: el draft de la NBA que se acaba de celebrar (se puede ver o saltar). */
function NewSeasonDraft({ nav, season }: { nav: Nav; season: number }) {
  const [open, setOpen] = useState<'no' | 'ver' | 'saltar'>('no');
  const { data } = useData<{ season: number; picks: unknown[] }>('draft', { season }, [season]);
  if (open === 'saltar' || !data || data.season !== season || !data.picks.length) return null;
  return open === 'ver' ? (
    <><DraftView nav={nav} season={season} reveal /><div className="row"><button className="sec" onClick={() => setOpen('saltar')}>Cerrar el draft</button></div></>
  ) : (
    <section className="nextmatch">
      <h3>Draft NBA</h3>
      <p className="small">Los universitarios que dejan la NCAA ya tienen destino. ¿Quieres ver el draft elección a elección?</p>
      <div className="row"><button onClick={() => setOpen('ver')}>Ver el draft</button><button className="sec" onClick={() => setOpen('saltar')}>Saltar</button></div>
    </section>
  );
}

/** Crónica del partido (prensa). */
function Chronicle({ gameId }: { gameId: number }) {
  const { data } = useData<string | null>('chronicle', { gameId }, [gameId]);
  if (!data) return null;
  return <section className="chronicle"><span className="muted small">Crónica</span><p>{data}</p></section>;
}

/** Titulares de la prensa en Inicio (los 5 últimos) con acceso al resto. */
function PressPanel({ nav, stamp }: { nav: Nav; stamp: string }) {
  const { data } = useData<{ id: number; kind: string; text: string; action: { type: string; id?: number } | null; player_id: number | null }[]>('press', { limit: 25, stamp }, [stamp]);
  const [all, setAll] = useState(false);
  if (!data || !data.length) return null;
  const open = (r: (typeof data)[number]) => {
    if (r.action?.type === 'game' && r.action.id) nav.game(r.action.id);
    else if (r.action?.type === 'club' && r.action.id) nav.club(r.action.id);
    else if (r.player_id) nav.player(r.player_id);
  };
  return (
    <section className="press">
      <h3>Prensa</h3>
      {data.length > 5 && <div className="row"><button className="sec" onClick={() => setAll(!all)}>{all ? 'Ver menos' : 'Ver más titulares'}</button></div>}
      <ul className="plain">
        {(all ? data : data.slice(0, 5)).map((r) => (
          <li key={r.id} className={r.action || r.player_id ? 'tap' : ''} onClick={() => open(r)}>
            {r.kind === 'cronica' ? <b>{plain(r.text).split('. ')[0]}.</b> : plain(r.text)}
          </li>
        ))}
      </ul>
      {data.length > 5 && all && <button className="sec" onClick={() => setAll(false)}>Ver menos</button>}
    </section>
  );
}

export function GameScreen({ id, nav }: { id: number; nav: Nav }) {
  const { data, error } = useData<GameData>('game', { id }, [id]);
  const [tab, setTab] = useSticky<'box' | 'q' | 'pbp' | 'shots' | 'team'>('game.tab', 'box');
  const [side, setSide] = useState<0 | 1>(0);
  const [subs, setSubs] = useState(false);
  const [how, setHow] = useState(true);
  const [seen, setSeen] = useState<number | null>(null); // la jugada que se está viendo en la pista
  if (!data) return <><Back onBack={nav.back} /><Loading error={error} /></>;
  const g = data.game;
  const clubs = [g.home_id, g.away_id];
  const names = [g.home, g.away];
  const teamLine = (c: number) => data.teams.find((t) => t.club_id === c)!;
  const boxCols: Col<BoxRow>[] = [
    { key: 'n', label: 'Jugador', left: true, value: (r) => r.name, render: (r) => <span className={r.gs ? 'starter' : ''}>{shortName(r.name)}</span> },
    { key: 'grade', label: 'NOTA', title: GRADE_HELP, value: (r) => r.grade?.total ?? null, render: (r) => <GradeTag g={r.grade} /> },
    { key: 'min', label: 'MIN', value: (r) => r.line.sec, render: (r) => mins(r.line.sec) },
    { key: 'pts', label: 'PTS', value: (r) => r.line.pts },
    { key: 't2', label: 'T2', value: (r) => r.line.fga2, render: (r) => `${r.line.fgm2}/${r.line.fga2}` },
    { key: 't3', label: 'T3', value: (r) => r.line.fga3, render: (r) => `${r.line.fgm3}/${r.line.fga3}` },
    { key: 'tl', label: 'T1', value: (r) => r.line.fta, render: (r) => `${r.line.ftm}/${r.line.fta}` },
    { key: 'reb', label: 'REB', value: (r) => reb(r.line), render: (r) => `${reb(r.line)} (${r.line.orb}+${r.line.drb})` },
    { key: 'ast', label: 'AST', value: (r) => r.line.ast },
    { key: 'stl', label: 'ROB', value: (r) => r.line.stl },
    { key: 'blk', label: 'TAP', value: (r) => r.line.blk },
    { key: 'tov', label: 'PÉR', value: (r) => r.line.tov },
    { key: 'pf', label: 'FC', value: (r) => r.line.pf },
    { key: 'pm', label: '+/-', value: (r) => r.line.pm, render: (r) => signed(r.line.pm) },
    { key: 'pir', label: 'VAL', value: (r) => pir(r.line) },
  ];
  // Relato con marcador acumulado.
  let sh = 0;
  let sa = 0;
  const pbpRows = (data.pbp ?? []).map((e, i) => {
    const t = e[0]!;
    if (t === EV.MADE) {
      const pts = Math.floor(((e[6] ?? 0) % 100) / 10);
      if (e[3] === 0) sh += pts; else sa += pts;
    }
    if (t === EV.FT_MADE) { if (e[3] === 0) sh += 1; else sa += 1; }
    return { i, e, score: `${sh}-${sa}` };
  });
  const quarterLabel = (q: number) => (q <= 4 ? `${q}º cuarto` : q === 5 ? 'Prórroga' : `${q - 4}ª prórroga`);
  return (
    <div>
      <Back onBack={nav.back} />
      <section className="hero score">
        <div className="muted">{g.comp} · {stageLabel(g.stage)} · {g.round && (g.stage === 'regular' || g.stage === 'grupos') ? `jornada ${g.round}` : ''}{g.date ? ` · ${fmtDate(g.date, true)}` : ''}</div>
        <div className="sb">
          <span className="tap" onClick={() => nav.club(g.home_id)}>{g.home}</span>
          <b>{g.home_pts} - {g.away_pts}</b>
          <span className="tap" onClick={() => nav.club(g.away_id)}>{g.away}</span>
        </div>
        {g.crowd ? <div className="muted small">{g.crowd.toLocaleString('es-ES')} espectadores</div> : null}
        {g.ot > 0 && <div className="muted">{g.ot === 1 ? 'Tras una prórroga' : `Tras ${g.ot} prórrogas`}</div>}
        {data.series && <div className="muted">Eliminatoria: {String(data.series.high_wins)}-{String(data.series.low_wins)}</div>}
        {data.mvp && <div className="tap small" onClick={() => nav.player(data.mvp!.player_id)}>MVP del partido: <b>{data.mvp.name}</b> <span className="muted">({Math.round(data.mvp.value)})</span></div>}
      </section>
      {data.teams.length > 0 && <Chronicle gameId={g.id} />}
      {!data.teams.length ? (<>
        {/* v0.34: en «Mi jugador» sí se guarda tu línea en las ligas rápidas. */}
        {data.players.length > 0 && <Table id="boxme" cols={boxCols} rows={data.players} rowKey={(r) => r.id} onRow={(r) => nav.player(r.id)} />}
        <p className="muted">{g.status === 'jugado' ? 'Partido de simulación rápida: solo se guarda el resultado. Las estadísticas de los jugadores se suman a su temporada.' : 'Partido pendiente.'}</p>
      </>) : <>
      <Tabs small value={tab} onChange={setTab} options={[['box', 'Estadísticas'], ['q', 'Por cuartos'], ['pbp', 'Jugada a jugada'], ['shots', 'Tiros'], ['team', 'Equipos']]} />
      {tab === 'q' && (data.pbp ? <QuarterView pbp={data.pbp} names={data.names} shorts={[g.home_short, g.away_short]} /> : <p className="muted">El detalle por cuartos sale del jugada a jugada, que solo se guarda en los partidos de tu equipo.</p>)}
      {tab === 'shots' && <Tabs<string> value={String(side)} onChange={(v) => setSide(Number(v) as 0 | 1)} options={[['0', g.home], ['1', g.away]]} />}

      {tab === 'box' && ([0, 1] as const).map((sd) => (
        <section key={sd}>
          <h3 className="tap" onClick={() => nav.club(clubs[sd]!)}>{names[sd]} <span className="muted">{sd === 0 ? g.home_pts : g.away_pts}</span></h3>
          <Table
            id="box2"
            defaultSort={{ key: 'pir', desc: true }}
            cols={boxCols}
            rows={data.players.filter((p) => p.club_id === clubs[sd])}
            rowKey={(r) => r.id}
            onRow={(r) => nav.player(r.id)}
            foot={(() => {
              const t = teamLine(clubs[sd]!).line;
              return (
                <tfoot>
                  <tr>
                    <td className="l">Total</td><td></td><td>{mins(t.sec / 5)}</td><td>{t.pts}</td><td>{t.fgm2}/{t.fga2}</td><td>{t.fgm3}/{t.fga3}</td><td>{t.ftm}/{t.fta}</td>
                    <td>{reb(t)} ({t.orb}+{t.drb})</td><td>{t.ast}</td><td>{t.stl}</td><td>{t.blk}</td><td>{t.tov}</td><td>{t.pf}</td><td></td><td>{pir(t)}</td>
                  </tr>
                </tfoot>
              );
            })()}
          />
          {sd === 1 && <p className="muted small">En negrita, los titulares. <Tag kind="sim" /></p>}
          {sd === 1 && <p className="muted small">{GRADE_HELP}</p>}
        </section>
      ))}

      {tab === 'pbp' && (
        <section>
          {!data.pbp ? (
            <p className="muted">El relato jugada a jugada se guarda solo en los partidos de tu equipo.</p>
          ) : (
            <>
              <PlayReport pbp={data.pbp} names={data.names} shorts={[g.home_short, g.away_short]} />
              <div className="row">
                <label><input type="checkbox" checked={how} onChange={(e) => setHow(e.target.checked)} /> Cómo salió cada jugada</label>
                <label><input type="checkbox" checked={subs} onChange={(e) => setSubs(e.target.checked)} /> Cambios</label>
              </div>
              <ul className="pbp">
                {pbpRows.map(({ i, e, score }) => {
                  if (e[0] === EV.START) return <li key={i} className="q">{quarterLabel(e[1]!)}</li>;
                  if (e[0] === EV.END) return <li key={i} className="q muted">Final del {e[1]! <= 4 ? `${e[1]}º cuarto` : 'tiempo extra'} · {score}</li>;
                  if (e[0] === EV.SUB && !subs) return null;
                  const scoring = e[0] === EV.MADE || e[0] === EV.FT_MADE;
                  return (
                    <li key={i} className={`${e[3] === 0 ? 'h' : 'a'} ${scoring ? 'sc' : ''}`}>
                      <span className="t">{clock(e[2]!)}</span>
                      <span className="who">{e[3] === 0 ? g.home_short : g.away_short}</span>
                      <span className="tx">{pbpText(e, data.names)}{how && <PlaySteps e={e} names={data.names} />}
                        {hasPlay(e) && <button className="seeplay" aria-expanded={seen === i} onClick={() => setSeen(seen === i ? null : i)}>{seen === i ? 'Cerrar la pista' : 'Ver la jugada'}</button>}</span>
                      {scoring && <span className="s">{score}</span>}
                      {seen === i && <PlayCourt e={e} name={(id) => surnameOf(data.names[id] ?? '')} num={(id) => String(data.players.find((p) => p.id === id)?.number ?? '')} colors={(() => { const c = teamInk(g.home_colors ?? null, g.away_colors ?? null); return e[3] === 0 ? c : [c[1], c[0]]; })()} />}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      )}

      {tab === 'shots' && (
        <section>
          {(() => {
            const ids = new Set(data.players.filter((p) => p.club_id === clubs[side]).map((p) => p.id));
            const nm = new Map(data.players.map((p) => [p.id, p.name]));
            const s = data.shots.filter((x) => ids.has(x.player));
            const made = s.filter((x) => x.made).length;
            return (
              <>
                <DotMap shots={s.map((x) => ({ x: x.x, y: x.y, made: x.made, label: `${nm.get(x.player)}: ${x.made ? 'anotado' : 'fallado'} (${ZONES[x.zone]!.name})` }))} color={side === 0 ? 'var(--accent)' : 'var(--accent2)'} />
                <p className="muted">{names[side]}: {made}/{s.length} en tiros de campo. Relleno = anotado; hueco = fallado.</p>
              </>
            );
          })()}
        </section>
      )}

      {tab === 'team' && (
        <section>
          <div className="tbl">
            <table>
              <thead><tr><th className="l"></th><th>{g.home_short}</th><th>{g.away_short}</th></tr></thead>
              <tbody>
                {(() => {
                  const [a, b] = clubs.map((c) => teamLine(c!));
                  const row = (label: string, f: (x: typeof a) => string) => (<tr key={label}><td className="l">{label}</td><td>{f(a!)}</td><td>{f(b!)}</td></tr>);
                  const eFG = (x: typeof a) => pc((fgm(x!.line) + 0.5 * x!.line.fgm3) / fga(x!.line));
                  return [
                    row('Posesiones', (x) => f0(x!.poss)),
                    row('Puntos por 100 posesiones', (x) => f1((100 * x!.line.pts) / x!.poss)),
                    row('eFG%', eFG),
                    row('Pérdidas por 100 posesiones', (x) => f1((100 * x!.line.tov) / x!.poss)),
                    row('Rebote ofensivo %', (x) => { const o = x === a ? b! : a!; return pc(x!.line.orb / (x!.line.orb + o.line.drb)); }),
                    row('Tiros libres / tiros de campo', (x) => f2(x!.line.ftm / fga(x!.line))),
                    row('Asistencias', (x) => f0(x!.line.ast)),
                    row('Rebotes', (x) => f0(reb(x!.line))),
                    row('Robos', (x) => f0(x!.line.stl)),
                    row('Tapones', (x) => f0(x!.line.blk)),
                    row('Faltas', (x) => f0(x!.line.pf)),
                  ];
                })()}
              </tbody>
            </table>
          </div>
          <p className="muted small">Los cuatro factores de Dean Oliver: eFG%, pérdidas, rebote ofensivo y tiros libres.</p>
        </section>
      )}
      </>}
    </div>
  );
}

/* ───────────────────────────── Liga ───────────────────────────── */

type TableRow = ReturnType<typeof Q.leagueTable>[number];
type LTab = 'table' | 'leaders' | 'teams' | 'hist';
type HTab = 'champs' | 'awards' | 'records' | 'draft' | 'fame';
const LEADER_CATS: { key: string; label: string; value: (l: Q.PlayerLine) => number | null; fmt: (x: number | null) => string; min?: (l: Q.PlayerLine) => boolean }[] = [
  { key: 'pts', label: 'Puntos', value: (l) => l.pts / l.gp, fmt: f1 },
  { key: 'reb', label: 'Rebotes', value: (l) => reb(l) / l.gp, fmt: f1 },
  { key: 'ast', label: 'Asistencias', value: (l) => l.ast / l.gp, fmt: f1 },
  { key: 'stl', label: 'Robos', value: (l) => l.stl / l.gp, fmt: f1 },
  { key: 'blk', label: 'Tapones', value: (l) => l.blk / l.gp, fmt: f1 },
  { key: 'pir', label: 'Valoración', value: (l) => l.pir / l.gp, fmt: f1 },
  { key: 'va', label: 'Victorias aportadas', value: (l) => l.va, fmt: f1 },
  { key: 'pm40', label: '+/- por 40 min', value: (l) => (l.sec > 0 ? (l.pm * 2400) / l.sec : null), fmt: f1, min: (l) => l.sec >= l.gp * 900 },
  { key: 'imp', label: 'Impacto', value: (l) => l.imp, fmt: f1, min: (l) => l.sec >= l.gp * 900 },
  { key: 'oimp', label: 'Impacto en ataque', value: (l) => l.oimp, fmt: f1, min: (l) => l.sec >= l.gp * 900 },
  { key: 'dimp', label: 'Impacto en defensa', value: (l) => l.dimp, fmt: f1, min: (l) => l.sec >= l.gp * 900 },
  { key: 'sov', label: 'Tiro sobre lo esperado', value: (l) => l.sov, fmt: f1, min: (l) => fga(l) >= l.gp * 5 },
  { key: 'onnet', label: 'Net rating en pista', value: (l) => l.onNet, fmt: f1, min: (l) => l.sec >= l.gp * 900 },
  { key: 'onortg', label: 'ORtg en pista (ataque)', value: (l) => l.onOrtg, fmt: f1, min: (l) => l.sec >= l.gp * 900 },
  { key: 'ondrtg', label: 'DRtg en pista (menos es mejor)', value: (l) => (l.onDrtg === null ? null : -l.onDrtg), fmt: (x) => f1(x === null ? null : -x), min: (l) => l.sec >= l.gp * 900 },
  { key: 'ts', label: 'TS%', value: (l) => l.ts, fmt: pc, min: (l) => fga(l) >= l.gp * 4 },
  { key: 't2', label: 'Tiros de 2 %', value: (l) => (l.fga2 ? l.fgm2 / l.fga2 : null), fmt: pc, min: (l) => l.fga2 >= l.gp * 3 },
  { key: 't3', label: 'Triples %', value: (l) => (l.fga3 ? l.fgm3 / l.fga3 : null), fmt: pc, min: (l) => l.fga3 >= l.gp * 1.5 },
  { key: 'ft', label: 'Tiros libres (T1) %', value: (l) => (l.fta ? l.ftm / l.fta : null), fmt: pc, min: (l) => l.fta >= l.gp * 1.5 },
  { key: 'usg', label: 'USG%', value: (l) => l.usg, fmt: pcRaw },
];

export function LeagueScreen({ nav, myClub }: { nav: Nav; myClub: number }) {
  const [comp, setComp] = useSticky('league.comp', 1);
  const [tab, setTab] = useSticky<LTab>('league.tab', 'table');
  const [hist, setHist] = useSticky<HTab>('league.hist', 'champs');
  const { data: now } = useData<{ phase: string }>('clock', null, []);
  const groups: [string, [number, string][]][] = [
    ['General', [[100, 'Resumen de las ligas'], [101, 'Ranking de clubes']]],
    ['España', [[1, 'Liga ACB'], [2, 'Primera FEB'], [3, 'Copa del Rey']]],
    ['Europa', [[14, 'NBA Europe'], [4, 'EuroLeague'], [5, 'EuroCup'], [6, 'Basketball Champions League']]],
    ['Copas (simulación rápida)', [[99, 'Supercopa, copas de otras ligas y Copa NBA']]],
    ['Ligas extranjeras (simulación rápida)', [[7, 'Francia · Betclic ÉLITE'], [8, 'Italia · Serie A'], [9, 'Alemania · BBL'], [10, 'Turquía · Süper Ligi'], [11, 'Grecia · Basket League'], [12, 'NBA'], [15, 'NBA G League'], [13, 'NCAA']]],
  ];
  const picker = (
    <select className="comppick" value={comp} onChange={(e) => setComp(Number(e.target.value))} aria-label="Competición">
      {groups.map(([g, cs]) => <optgroup key={g} label={g}>{cs.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</optgroup>)}
    </select>
  );
  if (comp === 100 || comp === 101) {
    return (
      <div>
        {picker}
        {comp === 100 ? <LeaguesSummary nav={nav} myClub={myClub} onOpen={setComp} /> : <ClubRanking nav={nav} myClub={myClub} />}
      </div>
    );
  }
  if (comp === 99) {
    return (
      <div>
        {picker}
        <FastCups nav={nav} myClub={myClub} />
      </div>
    );
  }
  if ((comp >= 3 && comp <= 6) || comp === 14) {
    return (
      <div>
        {picker}
        <CupView comp={comp} nav={nav} myClub={myClub} />
      </div>
    );
  }
  const fast = comp >= 7;
  // v0.43: cuatro apartados: los playoffs van con la clasificación, y premios, récords, campeones y salón de la fama, en Historia.
  const tabs: [LTab, string][] = [['table', 'Clasificación'], ['leaders', 'Líderes'], ...(fast ? [] : [['teams', 'Equipos'] as [LTab, string]]), ['hist', 'Historia']];
  const cur = tabs.some(([k]) => k === tab) ? tab : 'table';
  const hs: [HTab, string][] = fast ? [['champs', 'Campeones'], ...(comp === 12 ? [['draft', 'Draft'] as [HTab, string]] : [])] : [['champs', 'Campeones'], ['awards', 'Premios'], ['records', 'Récords'], ['fame', 'Salón de la fama']];
  const ht = hs.some(([k]) => k === hist) ? hist : 'champs';
  const late = now?.phase === 'playoffs' || now?.phase === 'fin';
  const po = comp === 2 ? null : <Fold title="Playoffs" hint={late ? 'El cuadro' : 'Empiezan al acabar la fase regular'} open={late}><Playoffs comp={comp} nav={nav} /></Fold>;
  return (
    <div>
      {picker}
      {fast && <p className="muted small fastnote">Simulación rápida: resultados y estadísticas de temporada, sin hoja de partido.</p>}
      <Tabs<LTab> small value={cur} onChange={setTab} options={tabs} />
      {cur === 'table' && <>{late && po}<Standings comp={comp} nav={nav} myClub={myClub} adv={false} />{!late && po}</>}
      {cur === 'teams' && <Standings comp={comp} nav={nav} myClub={myClub} adv />}
      {cur === 'leaders' && <Leaders comp={comp} nav={nav} myClub={myClub} />}
      {cur === 'hist' && <>
        {hs.length > 1 && <label className="row tight small">Ver <select value={ht} onChange={(e) => setHist(e.target.value as HTab)}>{hs.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
        {ht === 'champs' ? <History /> : ht === 'awards' ? <AwardsView nav={nav} myClub={myClub} /> : ht === 'records' ? <RecordsView nav={nav} /> : ht === 'draft' ? <DraftView nav={nav} /> : <HallOfFame nav={nav} />}
      </>}
    </div>
  );
}

function Standings({ comp, nav, myClub, adv }: { comp: number; nav: Nav; myClub: number; adv: boolean }) {
  const { data, error } = useData<TableRow[]>('table', { comp }, [comp]);
  if (!data) return <Loading error={error} />;
  const n = data.length;
  const cols: Col<TableRow>[] = adv
    ? [
        { key: 'club', label: 'Club', left: true, value: (r) => r.name },
        { key: 'o', label: 'ORtg', title: 'Puntos anotados por 100 posesiones', value: (r) => r.ortg, render: (r) => f1(r.ortg) },
        { key: 'd', label: 'DRtg', title: 'Puntos recibidos por 100 posesiones', value: (r) => r.drtg, render: (r) => f1(r.drtg) },
        { key: 'n', label: 'Net', value: (r) => (r.ortg ?? 0) - (r.drtg ?? 0), render: (r) => f1((r.ortg ?? 0) - (r.drtg ?? 0)) },
        { key: 'p', label: 'Ritmo', title: 'Posesiones por 40 minutos', value: (r) => r.pace, render: (r) => f1(r.pace) },
        { key: 'efg', label: 'eFG%', value: (r) => r.ff?.efg ?? null, render: (r) => pc(r.ff?.efg) },
        { key: 'tov', label: 'PÉR%', value: (r) => r.ff?.tov ?? null, render: (r) => pc(r.ff?.tov) },
        { key: 'orb', label: 'RO%', value: (r) => r.ff?.orb ?? null, render: (r) => pc(r.ff?.orb) },
        { key: 'ftr', label: 'TL/TC', value: (r) => r.ff?.ftr ?? null, render: (r) => f2(r.ff?.ftr) },
      ]
    : [
        { key: 'pos', label: '#', left: true, value: (r) => data.indexOf(r) + 1, render: (r) => { const i = data.indexOf(r) + 1; return <span className={(comp === 1 && i <= 8) || (comp >= 7 && i <= (PO_SIZE[comp] ?? 8)) ? 'po' : (comp === 1 && i > n - 2) || (comp === 2 && i <= 2) ? 'mv' : ''}>{i}</span>; } },
        { key: 'club', label: 'Club', left: true, value: (r) => r.name },
        { key: 'gp', label: 'PJ', value: (r) => r.gp },
        { key: 'w', label: 'G', value: (r) => r.w },
        { key: 'l', label: 'P', value: (r) => r.l },
        { key: 'pf', label: 'PF', value: (r) => r.pf },
        { key: 'pa', label: 'PC', value: (r) => r.pa },
        { key: 'd', label: 'Dif.', value: (r) => r.pf - r.pa, render: (r) => signed(r.pf - r.pa) },
      ];
  return (
    <section>
      <Table cols={cols} rows={data} rowKey={(r) => r.club_id} highlight={(r) => r.club_id === myClub} onRow={(r) => nav.club(r.club_id)} defaultSort={adv ? { key: 'n', desc: true } : null} />
      {!adv && <p className="muted small">{comp === 1 ? 'Los 8 primeros juegan los playoffs; los dos últimos descienden.' : comp === 2 ? 'Los dos primeros ascienden a la Liga ACB.' : `Simulación rápida: solo resultados y estadísticas de temporada. Los ${PO_SIZE[comp] ?? 8} primeros juegan los playoffs.`}</p>}
      {adv && <p className="muted small">Fase regular. Posesiones exactas contadas por el motor.</p>}
    </section>
  );
}

function Leaders({ comp, nav, myClub }: { comp: number; nav: Nav; myClub: number }) {
  const [stage0, setStage] = useState<'regular' | 'playoffs'>('regular');
  const stage: Q.Stage = (comp >= 3 && comp <= 6) || comp === 14 ? 'all' : comp >= 7 ? 'regular' : stage0;
  const [cat, setCat] = useSticky('leaders.cat', 'pts');
  const { data, error } = useData<Q.PlayerLine[]>('leaders', { comp, stage }, [comp, stage]);
  if (!data) return <Loading error={error} />;
  const c = LEADER_CATS.find((x) => x.key === cat)!;
  const maxGp = Math.max(1, ...data.map((l) => l.gp));
  const rows = data
    .filter((l) => l.gp >= Math.ceil(maxGp * 0.4) && (c.min ? c.min(l) : true) && c.value(l) !== null)
    .sort((a, b) => (c.value(b) ?? 0) - (c.value(a) ?? 0))
    .slice(0, 20);
  return (
    <section>
      <div className="row">
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoría">
          {LEADER_CATS.map((x) => (<option key={x.key} value={x.key}>{x.label}</option>))}
        </select>
        {comp === 1 && <Tabs<'regular' | 'playoffs'> small value={stage0} onChange={setStage} options={[['regular', 'Regular'], ['playoffs', 'Playoffs']]} />}
      </div>
      <ol className="leaders">
        {rows.map((l) => (
          <li key={`${l.id}-${l.club_id}`} className={`tap ${l.club_id === myClub ? 'me' : ''}`} onClick={() => nav.player(l.id)}>
            <span>{l.name} <span className="muted">{l.club} · {l.pos1}</span></span>
            <b>{c.fmt(c.value(l))}</b>
          </li>
        ))}
      </ol>
      {rows.length === 0 && <p className="muted">Todavía no hay suficientes partidos.</p>}
      <p className="muted small">Mínimo: 40 % de los partidos{c.min ? ' y un volumen mínimo de tiros o minutos' : ''}.</p>
    </section>
  );
}

function Playoffs({ comp, nav }: { comp: number; nav: Nav }) {
  const { data, error } = useData<ReturnType<typeof Q.playoffs>>('playoffs', { comp }, [comp]);
  if (comp === 2) return <p className="muted">La Primera FEB no tiene playoffs en esta versión: los dos primeros ascienden directamente.</p>;
  if (!data) return <Loading error={error} />;
  if (!data.length) return <p className="muted">Los playoffs empiezan al terminar la fase regular: {PO_SIZE[comp] === 16 ? 'los 16 primeros, 1º contra 16º, 8º contra 9º…' : '1º-8º, 4º-5º, 2º-7º y 3º-6º'}.</p>;
  const rounds = [1, 2, 3, 4].filter((r) => data.some((s) => s.round === r));
  const total = (PO_SIZE[comp] ?? 8) === 16 ? 4 : 3;
  const names = total === 4 ? ['Octavos', 'Cuartos', 'Semifinales', 'Final'] : ['Cuartos', 'Semifinales', 'Final'];
  const label = (r: number) => {
    const bo = data.find((s) => s.round === r)?.best_of ?? 1;
    return `${names[r - 1] ?? `Ronda ${r}`}${bo > 1 ? ` (al mejor de ${bo})` : ' (partido único)'}`;
  };
  return (
    <section>
      {rounds.map((r) => (
        <div key={r}>
          <h3>{label(r)}</h3>
          <ul className="plain series">
            {data.filter((s) => s.round === r).map((s) => (
              <li key={s.id}>
                <span className={s.winner_id === s.high_id ? 'win tap' : 'tap'} onClick={() => nav.club(s.high_id)}>{s.high_seed}. {s.high}</span>
                <b>{s.high_wins}-{s.low_wins}</b>
                <span className={s.winner_id === s.low_id ? 'win tap' : 'tap'} onClick={() => nav.club(s.low_id)}>{s.low_seed}. {s.low}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

type CompView = ReturnType<typeof Q.competitionView>;

/** Copa del Rey y competiciones europeas: grupos, cuadro y líderes. */
type LSum = { comp: number; name: string; note: string | null; champion: string | null; rows: { pos: number; club_id: number; name: string; w: number; l: number }[] }[];
/** v0.28: los primeros de cada liga principal en una sola pantalla. */
function LeaguesSummary({ nav, myClub, onOpen }: { nav: Nav; myClub: number; onOpen: (c: number) => void }) {
  const { data, error } = useData<LSum>('leaguesSummary', {}, []);
  if (!data) return <Loading error={error} />;
  if (!data.length) return <p className="muted">Aún no hay clasificaciones esta temporada.</p>;
  return (
    <div className="lsum">
      {data.map((L) => (
        <section key={L.comp}>
          <h3 className="tap" onClick={() => onOpen(L.comp)}>{L.name} <small className="muted">›</small></h3>
          {L.champion && <p className="small">Campeón: {L.champion}</p>}
          {L.note && <p className="muted small">{L.note}</p>}
          <ol className="plain sumlist">
            {L.rows.map((r) => (
              <li key={`${r.pos}-${r.club_id}`} className={`tap${r.club_id === myClub ? ' mine' : ''}`} onClick={() => nav.club(r.club_id)}>
                <span><span className="muted">{r.pos}.</span> {r.name}</span><b>{r.w}-{r.l}</b>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

type Rank = { rows: RankRow[]; mine: RankRow | null; levels: { comp: number; short: string; level: number }[] };
type RankRow = { rank: number; club_id: number; name: string; short: string; league: string; score: number; ovr8: number; titles: number; w: number; l: number };
/** v0.28: ranking de clubes de Europa, de Estados Unidos y mundial. */
function ClubRanking({ nav, myClub }: { nav: Nav; myClub: number }) {
  const [region, setRegion] = useSticky<'europa' | 'usa' | 'mundo'>('rank.region', 'europa');
  const { data, error } = useData<Rank>('clubRanking', { region }, [region]);
  return (
    <div>
      <Tabs small value={region} onChange={setRegion} options={[['europa', 'Europa'], ['usa', 'EE. UU.'], ['mundo', 'Mundial']]} />
      {!data ? <Loading error={error} /> : (
        <>
          <Table
            cols={[
              { key: 'rank', label: '#', left: true, value: (r) => r.rank },
              { key: 'club', label: 'Club', left: true, value: (r) => r.name, render: (r) => <>{r.name} <small className="muted">{r.league}</small></> },
              { key: 'score', label: 'Puntos', value: (r) => r.score, render: (r) => <b>{r.score}</b> },
              { key: 'ovr8', label: 'Top 8', title: 'Media de sus 8 mejores', value: (r) => r.ovr8, render: (r) => f1(r.ovr8) },
              { key: 'wl', label: 'Liga', title: 'Victorias y derrotas en su liga esta temporada', value: (r) => r.w - r.l, render: (r) => `${r.w}-${r.l}` },
              { key: 'titles', label: 'TÍT', title: 'Títulos en las últimas 4 temporadas', value: (r) => r.titles },
            ]}
            rows={data.mine ? [...data.rows, data.mine] : data.rows}
            rowKey={(r) => r.club_id}
            highlight={(r) => r.club_id === myClub}
            onRow={(r) => nav.club(r.club_id)}
          />
          <p className="muted small">Puntos: la plantilla (media de los 8 mejores; cuenta mucho), el % de victorias en su liga según el nivel de esa liga, los playoffs, las victorias en Europa y los títulos de las últimas 4 temporadas (pesan más las recientes). Nivel de las ligas: {data.levels.map((x) => `${x.short} ${x.level.toLocaleString('es-ES')}`).join(' · ')}.</p>
        </>
      )}
    </div>
  );
}

type FastCup = { id: number; name: string; short: string; date: string; host: string | null; teams: number; champion: string | null; runner: string | null; games: { id: number; round: number; date: string; home_id: number; away_id: number; home: string; away: string; home_pts: number; away_pts: number; ot: number }[] };
/** v0.27: Supercopa, copas de Francia, Italia, Alemania, Turquía y Grecia y Copa de la NBA (resultados). */
function FastCups({ nav, myClub }: { nav: Nav; myClub: number }) {
  const { data, error } = useData<FastCup[]>('cups', {}, []);
  if (!data) return <Loading error={error} />;
  const fmt = (d: string) => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const rn = (c: FastCup, r: number) => (c.teams === 8 ? ['Cuartos', 'Semifinales', 'Final'][r - 1] : ['', 'Semifinales', 'Final'][r - 1]) ?? '';
  return (
    <div>
      <p className="muted small fastnote">Simulación rápida a partido único. La sede cambia cada año (sin repetir en 4 temporadas) y cobra 250.000 €.</p>
      {data.map((c) => (
        <section key={c.id}>
          <h3>{c.name}</h3>
          <p className="small muted">{fmt(c.date)}{c.host ? ` · ${c.host}` : ''}{c.champion ? '' : ' · pendiente'}</p>
          {c.champion && <p className="small">Campeón: <b>{c.champion}</b>{c.runner ? ` · finalista: ${c.runner}` : ''}</p>}
          {c.games.length > 0 && (
            <ul className="plain small">
              {c.games.map((g) => (
                <li key={g.id} className={g.home_id === myClub || g.away_id === myClub ? 'mine' : ''}>
                  <span className="muted">{rn(c, g.round)}</span>{' '}
                  <a onClick={() => nav.club(g.home_id)}>{g.home}</a> {g.home_pts}-{g.away_pts}{g.ot ? ' (pr.)' : ''} <a onClick={() => nav.club(g.away_id)}>{g.away}</a>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function CupView({ comp, nav, myClub }: { comp: number; nav: Nav; myClub: number }) {
  const [tab, setTab] = useState<'groups' | 'po' | 'leaders'>(comp === 3 ? 'po' : 'groups');
  const { data, error } = useData<CompView>('competition', { comp }, [comp]);
  useEffect(() => setTab(comp === 3 ? 'po' : 'groups'), [comp]);
  if (!data) return <Loading error={error} />;
  const opts: ['groups' | 'po' | 'leaders', string][] = comp === 3 ? [['po', 'Cuadro'], ['leaders', 'Líderes']] : [['groups', 'Grupos'], ['po', 'Eliminatorias'], ['leaders', 'Líderes']];
  return (
    <div>
      <section className="hero">
        <h2><span className={`compbadge c${comp}`}>{data.info.short}</span>{data.info.name}</h2>
        <p className="muted small">
          {comp === 3
            ? 'Los 8 primeros de la ACB al acabar la primera vuelta (jornada 17). Cuartos, semifinales y final a partido único (días 18-20), en casa del mejor clasificado.'
            : data.desc ?? 'Dos grupos de 8 a doble vuelta. Los 4 primeros de cada grupo pasan a cuartos; cuartos, semifinales y final a partido único.'}
        </p>
        {data.champion?.champion && <p>Campeón: <b>{data.champion.champion}</b>{data.champion.runner ? ` · finalista: ${data.champion.runner}` : ''}</p>}
      </section>
      <Tabs small value={tab} onChange={setTab} options={opts} />
      {tab === 'groups' && (
        Object.keys(data.groups).length === 0
          ? <p className="muted">Esta temporada no hay fase de grupos todavía.</p>
          : Object.entries(data.groups).map(([g, rows]) => (
              <section key={g}>
                <h3>{data.comp === 4 && g === 'A' && data.desc ? 'Liga regular' : g >= 'I' ? `Grupo de octavos ${g}` : `Grupo ${g}`}</h3>
                <Table
                  cols={[
                    { key: 'pos', label: '#', left: true, value: (r) => rows.indexOf(r) + 1, render: (r) => { const i = rows.indexOf(r) + 1; const c = data.cuts[g] ?? { ok: 4, mid: 0 }; return <span className={i <= c.ok ? 'po' : i <= c.mid ? 'pin' : ''}>{i}</span>; } },
                    { key: 'club', label: 'Club', left: true, value: (r) => r.name },
                    { key: 'gp', label: 'PJ', value: (r) => r.gp },
                    { key: 'w', label: 'G', value: (r) => r.w },
                    { key: 'l', label: 'P', value: (r) => r.l },
                    { key: 'd', label: 'Dif.', value: (r) => r.pf - r.pa, render: (r) => signed(r.pf - r.pa) },
                  ]}
                  rows={rows}
                  rowKey={(r) => r.club_id}
                  highlight={(r) => r.club_id === myClub}
                  onRow={(r) => nav.club(r.club_id)}
                />
              </section>
            ))
      )}
      {tab === 'po' && <Bracket data={data} nav={nav} myClub={myClub} />}
      {tab === 'leaders' && <Leaders comp={comp} nav={nav} myClub={myClub} />}
    </div>
  );
}

function Bracket({ data, nav, myClub }: { data: CompView; nav: Nav; myClub: number }) {
  if (!data.series.length) return <p className="muted">{data.comp === 3 ? 'El cuadro se sortea al terminar la jornada 17 de la ACB.' : 'Los cruces se conocen al terminar la fase de grupos.'}</p>;
  return (
    <section>
      {data.host && <p className="small">Sede: <b>{data.host.city}</b> <span className="muted">({data.host.name})</span></p>}
      <div className="bracket">
        {data.rounds.map(({ round: r, name }) => (
          <div key={r} className="col">
            <h4>{name}</h4>
            {data.series.filter((s) => s.round === r).map((s) => {
              const g = s.best_of > 1 ? s.games.filter((x) => x.status === 'jugado').at(-1) ?? s.games[0] : s.games[0];
              if (s.best_of > 1) {
                return (
                  <div key={s.id} className={`tie ${s.high_id === myClub || s.low_id === myClub ? 'me' : ''}`} onClick={() => g && g.status === 'jugado' && nav.game(g.id)}>
                    <div className={s.winner_id === s.high_id ? 'w' : ''}><span>{s.high}</span><span>{s.high_wins}</span></div>
                    <div className={s.winner_id === s.low_id ? 'w' : ''}><span>{s.low}</span><span>{s.low_wins}</span></div>
                    <div className="muted small">Al mejor de {s.best_of}</div>
                  </div>
                );
              }
              const hiHome = !g || g.home_id === s.high_id;
              const hiPts = g?.status === 'jugado' ? (hiHome ? g.home_pts : g.away_pts) : null;
              const loPts = g?.status === 'jugado' ? (hiHome ? g.away_pts : g.home_pts) : null;
              return (
                <div key={s.id} className={`tie ${s.high_id === myClub || s.low_id === myClub ? 'me' : ''}`} onClick={() => g && g.status === 'jugado' && nav.game(g.id)}>
                  <div className={s.winner_id === s.high_id ? 'w' : ''}><span>{s.high}</span><span>{hiPts ?? ''}</span></div>
                  <div className={s.winner_id === s.low_id ? 'w' : ''}><span>{s.low}</span><span>{loPts ?? ''}</span></div>
                  {!g || g.status !== 'jugado' ? <div className="muted small">Día {g?.day ?? '—'}</div> : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="muted small">Toca un cruce jugado para ver la hoja del partido.</p>
    </section>
  );
}

function History() {
  const { data, error } = useData<ReturnType<typeof Q.history>>('history', null, []);
  if (!data) return <Loading error={error} />;
  if (!data.length) return <p className="muted">El historial se llena al terminar cada temporada.</p>;
  return (
    <section>
      <Table
        cols={[
          { key: 's', label: 'Temp.', left: true, value: (r) => r.season, render: (r) => seasonLabel(r.season) },
          { key: 'c', label: 'Competición', left: true, value: (r) => r.competition },
          { key: 'ch', label: 'Campeón', left: true, value: (r) => r.champion ?? '—' },
          { key: 'ru', label: 'Subcampeón', left: true, value: (r) => r.runner_up ?? '—' },
          { key: 'f', label: '1º regular', left: true, value: (r) => r.first ?? '—' },
        ]}
        rows={data}
        rowKey={(r) => `${r.season}-${r.competition}`}
      />
    </section>
  );
}

/* ───────────────────────────── Glosario, tendencias, quinteto ───────────────────────────── */

function Glossary() {
  return (
    <details className="gloss">
      <summary>¿Qué significa cada columna?</summary>
      <dl>
        <dt>USG%</dt><dd>Porcentaje de las jugadas del equipo que acaba él (tiro, tiros libres o pérdida) mientras está en pista.</dd>
        <dt>IMP (impacto)</dt><dd>Puntos por 100 posesiones que da a su equipo frente a un jugador medio de su liga, sumando ataque y defensa. Cuadra con lo que gana o pierde el equipo, así que cuenta también lo que no sale en la estadística. 0 es un jugador normal; +5, una estrella.</dd>
        <dt>Tiro+</dt><dd>Puntos por 100 tiros por encima de lo que mete la liga desde sus mismas zonas: separa al buen tirador del que solo tira fácil.</dd>
        <dt>AST% / REB%</dt><dd>Porcentaje de canastas de sus compañeros que asiste / de rebotes disponibles que coge mientras juega.</dd>
        <dt>PÉR%</dt><dd>Pérdidas por cada 100 jugadas que acaba.</dd>
        <dt>VA (victorias aportadas)</dt><dd>Victorias que aporta por encima de un suplente de nivel mínimo en sus mismos minutos (0 = un jugador cualquiera habría hecho lo mismo). Con 34 partidos de liga, una estrella llega a 4-6 en toda la temporada, así que al principio los números son pequeños.</dd>
        <dt>ORtg / DRtg / Net</dt><dd>Con él en pista, puntos que anota (ORtg) y recibe (DRtg) su equipo por cada 100 posesiones, y la diferencia (Net). En el DRtg, menos es mejor. En las ligas extranjeras, la NBA y la NCAA no hay dato (se juegan en simulación rápida).</dd>
        <dt>±/40</dt><dd>Diferencia de puntos de su equipo por cada 40 minutos con él en pista. Sirve desde las primeras jornadas para ver quién hace mejor al equipo (con al menos 10 minutos jugados).</dd>
      </dl>
    </details>
  );
}

const KIND_LABEL: Record<string, string> = { rim: 'Cerca del aro', paint: 'Pintura', mid: 'Media distancia', three: 'Triples' };
function Tendencies({ natural, real, shots }: { natural: Record<string, number>; real: Record<string, number> | null; shots: number }) {
  return (
    <div>
      {(['rim', 'paint', 'mid', 'three'] as const).map((k) => (
        <div key={k} className="attr tend">
          <span className="an">{KIND_LABEL[k]}</span>
          <span className="ab dual">
            <span className="a3" style={{ width: `${Math.round(natural[k]! * 100)}%` }} />
            {real && <span className="real" style={{ width: `${Math.round(real[k]! * 100)}%` }} />}
          </span>
          <span className="av">{Math.round(natural[k]! * 100)}%{real ? <small className="muted"> / {Math.round(real[k]! * 100)}%</small> : null}</span>
        </div>
      ))}
      <p className="muted small">Barra verde: lo que tiende a buscar por sus atributos. Barra fina: lo que ha tirado de verdad esta temporada{shots ? ` (${shots} tiros)` : ''}, que también depende del plan de tiro de su entrenador.</p>
    </div>
  );
}


/** v0.11: suelo y techo de un joven, con su nivel y un jugador comparable del juego. */
function ProjectionCard({ id, nav }: { id: number; nav: Nav }) {
  const { data } = useData<Projection | null>('projection', { id }, [id]);
  if (!data) return null;
  const line = (label: string, v: number, lvl: string, like: Projection['floorLike']) => (
    <li>
      <b>{label} {v}</b> · {lvl}
      {like && <> · <span className="muted">como </span><a className="tap" onClick={() => nav.player(like.id)}>{like.name}</a> <span className="muted">({like.club ?? 'libre'}, {like.ovr}, {like.age} años{like.real ? '' : ', inventado'})</span></>}
    </li>
  );
  return (
    <section className="proj">
      <h3>Proyección</h3>
      <ul className="plain">
        {line('Suelo', data.floor, data.floorLevel, data.floorLike)}
        {line('Techo', data.ceiling, data.ceilingLevel, data.ceilingLike)}
      </ul>
      <p className="muted small">Estimación del ojeador: el suelo parte de su media actual y el techo de su potencial estimado, con más margen cuanto más joven. Los comparables son jugadores ya formados del mismo puesto y altura parecida.</p>
    </section>
  );
}
function RealData({ id }: { id: number }) {
  const { data, error } = useData<{
    seasons: { season: number; gp: number; min: number; val: number; sm: number | null; wins: number }[];
    prediction: { season: number; day: number; prediction: number | null; horizon: number | null; price: number | null; broker: number | null; avg: number | null } | null;
    last: { season: number; day: number; team: string; opponent: string; home: number; win: number; min: number; val: number; sm_pts: number | null }[];
    batch: { file_name: string; imported_at: string } | null;
  }>('real', { id }, [id]);
  if (!data) return <Loading error={error} />;
  return (
    <section>
      <h3>Liga ACB real <Tag kind="real" /></h3>
      <Table
        cols={[
          { key: 's', label: 'Temp.', left: true, value: (r) => r.season, render: (r) => seasonLabel(r.season) },
          { key: 'gp', label: 'PJ', value: (r) => r.gp },
          { key: 'min', label: 'MIN', value: (r) => (r.gp ? r.min / r.gp : null), render: (r) => (r.gp ? f1(r.min / r.gp) : '—') },
          { key: 'val', label: 'VAL', value: (r) => (r.gp ? r.val / r.gp : null), render: (r) => (r.gp ? f1(r.val / r.gp) : '—') },
          { key: 'v40', label: 'VAL/40', value: (r) => (r.min ? (40 * r.val) / r.min : null), render: (r) => (r.min ? f1((40 * r.val) / r.min) : '—') },
          { key: 'sm', label: 'Pts SM', title: 'Puntos SuperManager por partido', value: (r) => r.sm, render: (r) => f1(r.sm) },
        ]}
        rows={data.seasons}
        rowKey={(r) => r.season}
      />
      {data.prediction && (
        <>
          <h3>Predicción de SuperManagerLab <span className="tag est">Predicción</span></h3>
          <dl>
            <dt>Jornada {data.prediction.day}</dt><dd>{f1(data.prediction.prediction)} puntos SM previstos{data.prediction.horizon !== null ? ` · ${f1(data.prediction.horizon)} a varias jornadas` : ''}</dd>
            <dt>Precio</dt><dd>{data.prediction.price !== null ? `${f0(data.prediction.price)} €` : '—'}{data.prediction.broker !== null ? ` · bróker esperado ${data.prediction.broker >= 0 ? '+' : ''}${f0(data.prediction.broker)} €` : ''}</dd>
          </dl>
        </>
      )}
      <h3>Últimos partidos reales</h3>
      <Table
        cols={[
          { key: 'd', label: 'Jor.', left: true, value: (r) => r.season * 100 + r.day, render: (r) => `${seasonLabel(r.season)} J${r.day}` },
          { key: 'o', label: 'Rival', left: true, value: (r) => r.opponent, render: (r) => `${r.home ? 'vs' : 'en'} ${r.opponent}` },
          { key: 'w', label: '', value: (r) => r.win, render: (r) => <b className={r.win ? 'good' : 'bad'}>{r.win ? 'G' : 'P'}</b> },
          { key: 'min', label: 'MIN', value: (r) => r.min, render: (r) => f1(r.min) },
          { key: 'val', label: 'VAL', value: (r) => r.val },
          { key: 'sm', label: 'SM', value: (r) => r.sm_pts, render: (r) => f1(r.sm_pts) },
        ]}
        rows={data.last}
        rowKey={(r) => `${r.season}-${r.day}-${r.team}`}
      />
      <p className="muted small">
        Datos importados de SuperManagerLab{data.batch ? ` (${data.batch.file_name}, ${new Date(data.batch.imported_at).toLocaleDateString('es-ES')})` : ''}. Solo traen minutos y valoración; por eso los atributos son estimados.
        Estas cifras nunca se mezclan con las estadísticas que genera el juego.
      </p>
    </section>
  );
}

/** v0.16: estado de forma con el porqué (desplegable). */
function FormWhy({ form, why }: { form: number; why: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="small" style={{ margin: '4px 0 0' }}>
      Forma: <b className={form >= 2 ? 'good' : form <= -2 ? 'warn' : ''}>{formLabel(form)}</b> <span className="muted">({form > 0 ? '+' : ''}{f1(form)})</span>{' '}
      <button className="link" onClick={() => setOpen(!open)}>{open ? 'Ocultar' : '¿Por qué?'}</button>
      {open && <ul className="plain small">{why.map((w, i) => <li key={i}>• {w}</li>)}<li className="muted">La forma compara su valoración en los últimos partidos con la que se espera por su media y sus compañeros en sus minutos.</li></ul>}
    </div>
  );
}

/** v0.16: campeones y líderes de esta temporada: las competiciones en las que juegas; el resto, si quieres verlo. */
function SeasonResults({ rows }: { rows: { competition_id: number; comp: string; champion: string | null; first: string | null; mine: boolean }[] }) {
  const [all, setAll] = useSticky('home.results.all', false);
  const mine = rows.filter((r) => r.mine);
  const others = rows.filter((r) => !r.mine);
  const show = all ? rows : mine;
  return (
    <>
      {show.length > 0 && (
        <ul className="plain">
          {show.map((r) => <li key={r.competition_id}>{COMP_NAME[r.competition_id] ?? r.comp}: {r.champion ? <b>campeón {r.champion}</b> : <>líder de la fase regular {r.first}</>}</li>)}
        </ul>
      )}
      {others.length > 0 && <button className="link small champs" onClick={() => setAll(!all)}>{all ? 'Ver solo mis competiciones' : `Ver campeones y líderes de otras ${others.length} competiciones`}</button>}
    </>
  );
}

/** v0.16: el partido cuarto a cuarto (de la hoja de jugadas): puntos, tiros, rebotes, asistencias, pérdidas y quién anotó más. */
function QuarterView({ pbp, names, shorts }: { pbp: number[][]; names: Record<number, string>; shorts: [string, string] }) {
  type Q = { pts: number; m2: number; a2: number; m3: number; a3: number; ftm: number; fta: number; reb: number; ast: number; tov: number; top: Map<number, number> };
  const z = (): Q => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, ftm: 0, fta: 0, reb: 0, ast: 0, tov: 0, top: new Map() });
  const qs = new Map<number, [Q, Q]>();
  for (const e of pbp) {
    const [t, per, , side, p1, p2, extra] = e as [number, number, number, number, number, number, number];
    if (!qs.has(per)) qs.set(per, [z(), z()]);
    const q = qs.get(per)![side as 0 | 1];
    if (!q) continue;
    const three = ((extra ?? 0) % 100) % 10 === 3;
    if (t === EV.MADE) { const pts = Math.floor(((extra ?? 0) % 100) / 10); q.pts += pts; if (three) { q.m3++; q.a3++; } else { q.m2++; q.a2++; } if (p2) q.ast++; q.top.set(p1, (q.top.get(p1) ?? 0) + pts); }
    else if (t === EV.MISS) { if (three) q.a3++; else q.a2++; }
    else if (t === EV.FT_MADE) { q.pts++; q.ftm++; q.fta++; q.top.set(p1, (q.top.get(p1) ?? 0) + 1); }
    else if (t === EV.FT_MISS) q.fta++;
    else if (t === EV.OREB || t === EV.DREB) q.reb++;
    else if (t === EV.TOV) q.tov++;
  }
  const lab = (p: number) => (p <= 4 ? `${p}º cuarto` : p === 5 ? 'Prórroga' : `${p - 4}ª prórroga`);
  const best = (q: Q) => { const b = [...q.top.entries()].sort((a, c) => c[1] - a[1])[0]; return b ? `${shortName(names[b[0]] ?? '')} ${b[1]}` : '—'; };
  return (
    <section>
      {[...qs.entries()].sort((a, b) => a[0] - b[0]).map(([p, [h, a]]) => (
        <div key={p} className="card">
          <b>{lab(p)}</b> <span className="muted">· {shorts[0]} {h.pts}-{a.pts} {shorts[1]}</span>
          <div className="tbl">
            <table>
              <thead><tr><th className="l"></th><th>PTS</th><th>T2</th><th>T3</th><th>TL</th><th>REB</th><th>AST</th><th>PÉR</th><th className="l">Máx. anotador</th></tr></thead>
              <tbody>
                {([h, a] as Q[]).map((q, i) => (
                  <tr key={i}><td className="l">{shorts[i]}</td><td><b>{q.pts}</b></td><td>{q.m2}/{q.a2}</td><td>{q.m3}/{q.a3}</td><td>{q.ftm}/{q.fta}</td><td>{q.reb}</td><td>{q.ast}</td><td>{q.tov}</td><td className="l">{best(q)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
