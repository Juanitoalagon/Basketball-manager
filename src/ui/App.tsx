import { useCallback, useEffect, useRef, useState } from 'react';
import { COMP_INFO } from '../core/names';
import { FACE_STYLES, Face, type FaceStyle, getFaceStyle, setFaceStyle } from './Face';
import type * as Q from '../core/queries';
import type { DayReport } from '../core/season';
import { call, cancelLoad, setProgressListener } from '../db/client';
import type { ImportReport, LoadProgress, LoadResult, Status } from '../db/protocol';
import { type Nav, Loading, Tabs, setSticky, f0, notifyChange, seasonLabel, useChangeTick, useData, useSticky, Toast } from './kit';
import { SubNav, TopBar, useAdvance, Fold } from './shell';
import { ACCENTS, applyLook, clubAccent, lookGet, setLook } from './look';
import { CoachScreen, CoachesView } from './coaches';
import { GameScreen, GamesScreen, HomeScreen, LeagueScreen, PlayerScreen, SquadScreen } from './screens';
import { PrecontractView } from './loans';
import { SuggestionsView } from './advisor';
import { YouthScreen } from './club';
import { ClubHistory } from './history';
import { FinanceScreen, PlayersScreen } from './market';
import { LiveScreen } from './live';
import { NationalsScreen } from './nationals';
import { CareerBar, CareerCreate, CareerHome, CareerLife, CareerPath, CareerPlayer, useCareer, useCareerAdvance } from './mycareer';

const mb = (b: number) => (b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const fecha = (iso: string | number | null) => (iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');
const num = (n: number) => n.toLocaleString('es-ES');

type TabKey = 'home' | 'squad' | 'market' | 'comp' | 'club';
type View = { kind: 'player'; id: number } | { kind: 'game'; id: number } | { kind: 'club'; id: number } | { kind: 'coach'; id: number } | { kind: 'live' };

/** Vuelve a una posición de la página cuando el contenido ya tiene altura suficiente (máx. 1,5 s). */
function restoreScroll(y: number) {
  const t0 = performance.now();
  const step = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 2 && performance.now() - t0 < 1500) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Ajustes: estilo de las caras generadas (se guarda en este dispositivo). */
/** Exportar las plantillas ACB de la partida (JSON) para corregirlas y crear una partida nueva con ellas. */
function PackExport() {
  const [msg, setMsg] = useState<string | null>(null);
  const run = async () => {
    const pack = await call<unknown>('exportPack');
    const blob = new Blob([JSON.stringify(pack, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `plantillas-acb-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    setMsg('Plantillas descargadas. Puedes editarlas (nombres, medias, dorsales…) y usarlas al crear una partida nueva: «Mundo real 2026-27» › «Usar mis propias plantillas».');
  };
  return (
    <section>
      <h3>Plantillas</h3>
      <p className="muted small">Descarga las plantillas ACB actuales en un fichero JSON. Cada jugador: [dorsal, nombre, puesto, altura en cm, país, edad, cupo, media]. Los nombres de cualquier jugador también se pueden corregir desde su ficha.</p>
      <button className="sec" onClick={() => void run()}>Exportar plantillas</button>
      <Toast text={msg} />
    </section>
  );
}

/** v0.19: textos de ayuda resumidos (una línea; se abren al tocarlos) o completos. */
export const helpCompact = () => (localStorage.getItem('ui.help') ?? 'compact') === 'compact';
export function applyHelpMode() {
  document.body.classList.toggle('compact', helpCompact());
  applyLook();
}
function ThemeSettings() {
  const [t, setT] = useState(lookGet('theme'));
  const [a, setA] = useState(lookGet('accent'));
  const { data } = useData<ReturnType<typeof Q.home>>('home', null, []);
  const mine = clubAccent(data?.club?.colors);
  return (
    <section>
      <h3>Aspecto</h3>
      <div className="segs">
        {[['dark', 'Oscuro'], ['light', 'Claro'], ['auto', 'Como el móvil']].map(([k, l]) => <button key={k} className={t === k ? 'on' : ''} aria-pressed={t === k} onClick={() => { setLook('theme', k!); setT(k!); }}>{l}</button>)}
      </div>
      <h4>Color de los botones</h4>
      <div className="accs">
        {[...(mine ? [{ key: 'club', label: 'El de tu club', hex: mine }] : []), ...ACCENTS].map((x) => (
          <button key={x.key} className={a === x.key ? 'on' : ''} aria-pressed={a === x.key} onClick={() => { setLook('accent', x.key); setA(x.key); }}><i style={{ background: x.hex }} />{x.label}</button>
        ))}
      </div>
    </section>
  );
}
function HelpSettings() {
  const [c, setC] = useState(helpCompact());
  const set = (v: boolean) => { localStorage.setItem('ui.help', v ? 'compact' : 'full'); applyHelpMode(); setC(v); };
  return (
    <section>
      <h3>Textos de ayuda</h3>
      <div className="segs">
        <button className={c ? 'on' : ''} onClick={() => set(true)}>Resumidos</button>
        <button className={!c ? 'on' : ''} onClick={() => set(false)}>Completos</button>
      </div>
      <p className="muted small">Resumidos: las explicaciones ocupan una línea y se abren al tocarlas.</p>
    </section>
  );
}

function FaceSettings() {
  const [st, setSt] = useState<FaceStyle>(getFaceStyle());
  return (
    <section>
      <h3>Estilo de las caras</h3>
      <div className="opts">
        {FACE_STYLES.map(([k, label, hint]) => (
          <button key={k} className={st === k ? 'on' : ''} aria-pressed={st === k} onClick={() => { setFaceStyle(k); setSt(k); }}>
            <span className="row tight" style={{ marginTop: 0 }}>
              {[101, 202, 303].map((id, i) => <Face key={`${k}${id}`} id={id} nationality={['ES', 'US', 'FR'][i]!} age={[24, 29, 33][i]!} colors={'["#0b5f2a","#ffffff","#7a1f8a"]'} size={30} styleOverride={k} />)}
            </span>
            {label}
            <small>{hint}</small>
          </button>
        ))}
      </div>
      <p className="muted small">Las caras solo se inventan para jugadores generados; los reales importados llevan su dorsal.</p>
    </section>
  );
}

/** v0.13: iconos de la barra inferior (dibujados, no letras sueltas). */
function NavIcon({ k }: { k: TabKey | 'me' | 'path' | 'life' }) {
  const d: Record<TabKey | 'me' | 'path' | 'life', string> = {
    me: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21c0-4.2 3.3-7 7.5-7s7.5 2.8 7.5 7',
    path: 'M4 20h16M6 20v-5h4v5M10 20v-9h4v9M14 20V6h4v14',
    life: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
    home: 'M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
    squad: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7 0a2.5 2.5 0 1 0 0-5M3.5 20c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5M15.5 14.6c2.6.2 4.5 2.3 4.5 5.4',
    market: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21',
    comp: 'M7 4h10v4a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11M12 13v4M8.5 21h7M9.5 17h5v4h-5z',
    club: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6M9.5 11h.01M14.5 11h.01',
  };
  return <svg className="ic" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d[k]} /></svg>;
}

/** v0.13: Mercado: buscar jugadores (y agentes libres) y fichar para la temporada siguiente. */
function MarketScreen({ nav, myClub }: { nav: Nav; myClub: number }) {
  const [v, setV] = useSticky<'buscar' | 'entrenadores'>('market.view', 'buscar');
  return (
    <div>
      <SubNav<typeof v> value={v} onChange={setV} options={[['buscar', 'Jugadores', 'buscar'], ['entrenadores', 'Entrenadores', 'entreno']]} />
      {v === 'entrenadores' ? <CoachesView nav={nav} /> : <PlayersScreen nav={nav} myClub={myClub} />}
    </div>
  );
}

/** v0.13: Competición: tus partidos y calendario, y clasificaciones de todas las competiciones. */
function CompScreen({ nav, myClub }: { nav: Nav; myClub: number }) {
  const [v, setV] = useSticky<'partidos' | 'liga' | 'selecciones'>('comp.view', 'liga');
  return (
    <div>
      <SubNav<'partidos' | 'liga' | 'selecciones'> value={v} onChange={setV} options={[['liga', 'Tablas', 'liga'], ['partidos', 'Partidos', 'partidos'], ['selecciones', 'Selecciones', 'selecciones']]} />
      {v === 'liga' ? <LeagueScreen nav={nav} myClub={myClub} /> : v === 'selecciones' ? <NationalsScreen nav={nav} myClub={myClub} /> : <GamesScreen clubId={myClub} nav={nav} />}
    </div>
  );
}

/** v0.13: Club: finanzas, cantera, historia y la partida (guardar, cargar, ajustes). */
function ClubScreen({ nav, myClub, data }: { nav: Nav; myClub: number; data: React.ReactNode }) {
  const [v, setV] = useSticky<'finanzas' | 'cantera' | 'historia' | 'datos'>('club.view2', 'finanzas');
  return (
    <div>
      <SubNav<typeof v> value={v} onChange={setV} options={[['finanzas', 'Finanzas', 'finanzas'], ['cantera', 'Cantera', 'cantera'], ['historia', 'Historia', 'historia'], ['datos', 'Ajustes', 'datos']]} />
      <RestoreName clubId={myClub} />
      {v === 'finanzas' ? <FinanceScreen clubId={myClub} nav={nav} /> : v === 'cantera' ? <YouthScreen clubId={myClub} nav={nav} /> : v === 'historia' ? <ClubHistory clubId={myClub} nav={nav} mine /> : data}
    </div>
  );
}

/** v0.16: si un patrocinador inventado le cambió el nombre a tu club, puedes recuperar el real. */
function RestoreName({ clubId }: { clubId: number }) {
  const { data, reload } = useData<string | null>('originalClubName', { clubId }, [clubId]);
  if (!data) return null;
  return (
    <section className="card">
      <p className="small">Tu club cambió de patrocinador en una temporada simulada (nombre inventado). <button className="link" onClick={async () => { await call('restoreClubName', { clubId }); notifyChange(); reload(); }}>Recuperar «{data}»</button></p>
    </section>
  );
}

// v0.19: una explicación resumida se abre (o se cierra) al tocarla.
if (typeof document !== 'undefined') {
  applyHelpMode();
  document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('compact')) return;
    const el = (e.target as HTMLElement | null)?.closest?.('p.muted.small, p.muted');
    if (el && !(e.target as HTMLElement).closest('button, a, select, input, .tap')) el.classList.toggle('open');
  });
}

export function App() {
  const [st, setSt] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('home');
  const [stack, setStack] = useState<View[]>([]);
  const [log, setLog] = useState<DayReport[] | null>(null);
  // Posición de desplazamiento de cada nivel de la pila, para volver al mismo sitio.
  const scrolls = useRef<number[]>([]);
  // v0.16: la pantalla de la pestaña se queda montada (oculta) mientras hay otra encima: al volver está igual
  // (filtros, desplegables, posición). Si mientras tanto cambió algo (fichajes, partidos…), se recarga.
  const stackLen = useRef(0);
  const dirty = useRef(false);
  const [baseKey, setBaseKey] = useState(0);
  const tick = useChangeTick();
  useEffect(() => { if (stackLen.current) dirty.current = true; }, [tick]);
  stackLen.current = stack.length;

  const refresh = useCallback(async () => {
    if (stackLen.current) dirty.current = true;
    try {
      setSt(await call<Status>('status'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      // Pedimos al navegador que no borre la partida si el dispositivo se queda sin espacio.
      if (navigator.storage?.persist) await navigator.storage.persist().catch(() => false);
      try {
        setSt(await call<Status>('init', Object.fromEntries(new URLSearchParams(location.search))));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, []);

  // El botón «atrás» del móvil cierra la pantalla abierta en lugar de salir de la app.
  useEffect(() => {
    const onPop = () => {
      setStack((s) => {
        const next = s.slice(0, -1);
        if (next.length === 0 && dirty.current) { dirty.current = false; setBaseKey((k) => k + 1); }
        restoreScroll(scrolls.current[next.length] ?? 0);
        return next;
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const push = (v: View) => {
    scrolls.current[stack.length] = window.scrollY;
    history.pushState({ v: stack.length + 1 }, '');
    setStack((s) => [...s, v]);
    window.scrollTo(0, 0);
  };
  const nav: Nav = {
    player: (id) => push({ kind: 'player', id }),
    coach: (id) => push({ kind: 'coach', id }),
    game: (id) => push({ kind: 'game', id }),
    club: (id) => push({ kind: 'club', id }),
    live: () => push({ kind: 'live' }),
    back: () => history.back(),
    tab: (k, view) => {
      if (view) setSticky(view[0], view[1]);
      if (stack.length) history.go(-stack.length);
      setStack([]);
      setTab(k as TabKey);
      window.scrollTo(0, 0);
    },
  };

  const adv = useAdvance(setLog, () => void refresh());
  const cu = st?.universe;
  const career = useCareer(!!st?.career && st.career !== 'crear', cu ? `${cu.id}.${cu.game_season}.${cu.game_day}.${cu.phase}.${st?.career}` : '');
  const cadv = useCareerAdvance(() => void refresh());
  if (!st) {
    return (
      <main>
        <h1>Basketball Manager Advanced</h1>
        <Loading error={error} />
      </main>
    );
  }
  const u = st.universe;
  if (!u) return <NewGame onDone={(s) => setSt(s)} hasGame={false} />;
  if (st.career === 'crear') return <CareerCreate onDone={() => { setStack([]); setTab('home'); window.scrollTo(0, 0); void refresh(); }} />;
  if (!u.user_club_id && !st.career) return <ChooseClub onDone={(s) => { setSt(s); setTab('home'); }} />;

  const top = stack[stack.length - 1];
  // Tras importar, restaurar o empezar de nuevo: el resumen de la última simulación ya no vale.
  const changed = () => {
    setLog(null);
    void refresh();
  };
  // v0.34: «Mi jugador»: mismas pantallas de ligas, fichas y partidos, con portada y pestañas propias.
  if (st.career) {
    const v = career.v;
    if (!v) return <main><Loading /></main>;
    const go = (k: TabKey) => { if (stack.length) history.go(-stack.length); setStack([]); setTab(k); window.scrollTo(0, 0); };
    const redo = () => { career.reload(); void refresh(); };
    const mine = v.club && v.place.kind !== 'cantera' ? v.club.id : 0;
    return (
      <>
        {!top && <CareerBar v={v} adv={cadv} onHome={() => go('home')} />}
        <main>
          {top?.kind === 'player' ? <PlayerScreen id={top.id} nav={nav} myClub={mine} viewer onChanged={() => void refresh()} /> :
           top?.kind === 'game' ? <GameScreen id={top.id} nav={nav} /> :
           top?.kind === 'coach' ? <CoachScreen id={top.id} nav={nav} viewer /> :
           top?.kind === 'club' ? <SquadScreen clubId={top.id} nav={nav} isMine={false} onBack={nav.back} /> : null}
          <div key={`base${baseKey}`} style={top ? { display: 'none' } : undefined}>
            {tab === 'home' ? <CareerHome v={v} adv={cadv} nav={nav} reload={redo} /> :
             tab === 'squad' ? <CareerPlayer v={v} nav={nav} reload={redo} /> :
             tab === 'market' ? <CareerPath v={v} nav={nav} reload={redo} /> :
             tab === 'comp' ? <CompScreen nav={nav} myClub={mine} /> :
             <CareerLife v={v} reload={redo} data={<DataScreen st={st} setSt={setSt} onChanged={changed} />} />}
          </div>
        </main>
        <nav className="bottom">
          {([['home', 'Inicio', 'home'], ['squad', 'Jugador', 'me'], ['market', 'Carrera', 'path'], ['comp', 'Ligas', 'comp'], ['club', 'Vida', 'life']] as [TabKey, string, TabKey | 'me' | 'path' | 'life'][]).map(([k, label, ic]) => (
            <button key={k} className={tab === k && !top ? 'on' : ''} onClick={() => go(k)}><NavIcon k={ic} />{label}</button>
          ))}
        </nav>
      </>
    );
  }
  const myClubId = u.user_club_id!;
  const goTab = (k: TabKey) => { if (stack.length) history.go(-stack.length); setStack([]); setTab(k); window.scrollTo(0, 0); };
  const day = `${u.id}.${u.game_season}.${u.game_day}.${u.phase}`;
  return (
    <>
      {!top && <TopBar adv={adv} nav={nav} home={tab === 'home'} onHome={() => goTab('home')} day={day} />}
      <main>
        {top?.kind === 'live' ? <LiveScreen nav={nav} onDone={(gid) => { setStack((s) => [...s.slice(0, -1), { kind: 'game', id: gid }]); setLog(null); void refresh(); }} /> :
         top?.kind === 'player' ? <PlayerScreen id={top.id} nav={nav} myClub={myClubId} onChanged={() => void refresh()} /> :
         top?.kind === 'game' ? <GameScreen id={top.id} nav={nav} /> :
         top?.kind === 'coach' ? <CoachScreen id={top.id} nav={nav} /> :
         top?.kind === 'club' ? <SquadScreen clubId={top.id} nav={nav} isMine={top.id === myClubId} onBack={nav.back} /> : null}
        <div key={`base${baseKey}`} style={top ? { display: 'none' } : undefined}>
         {tab === 'home' ? <HomeScreen nav={nav} adv={adv} log={log} day={day} /> :
         tab === 'squad' ? <SquadScreen clubId={myClubId} nav={nav} isMine /> :
         tab === 'market' ? <MarketScreen nav={nav} myClub={myClubId} /> :
         tab === 'comp' ? <CompScreen nav={nav} myClub={myClubId} /> :
         <ClubScreen nav={nav} myClub={myClubId} data={<DataScreen st={st} setSt={setSt} onChanged={changed} />} />}
        </div>
      </main>
      <Celebration stamp={`${u.game_season}.${u.game_day}.${tick}`} />
      <nav className="bottom">
        {([['home', 'Inicio'], ['squad', 'Equipo'], ['market', 'Mercado'], ['comp', 'Ligas'], ['club', 'Club']] as [TabKey, string][]).map(([k, label]) => (
          <button key={k} className={tab === k && !top ? 'on' : ''} onClick={() => goTab(k)}>
            <NavIcon k={k} />
            {label}
          </button>
        ))}
      </nav>
    </>
  );
}

/** v0.26: cartel de campeón cuando tu club gana un título (una vez por título). */
function Celebration({ stamp }: { stamp: string }) {
  const { data, reload } = useData<{ season: number; competition_id: number; club: string }[]>('pendingTitles', { stamp }, [stamp]);
  if (!data?.length) return null;
  const t = data[0]!;
  const close = async () => { await call('markCelebrated'); reload(); };
  return (
    <div className="celebrate" onClick={() => void close()}>
      <div className="confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.25}s`, background: ['#e8b04a', '#5bd07a', '#4a9be8', '#e2675a', '#fff'][i % 5] }} />)}</div>
      <div className="celebrate-card">
        <div className="cup" aria-hidden="true"><svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6v3H9z" /></svg></div>
        <h2>¡Campeones!</h2>
        <p><b>{t.club}</b> gana {COMP_INFO[t.competition_id]?.name ?? 'el título'} {seasonLabel(t.season)}.</p>
        {data.length > 1 && <p className="muted small">Y {data.length - 1} {data.length - 1 === 1 ? 'título más' : 'títulos más'} por celebrar.</p>}
        <button>¡A celebrarlo!</button>
      </div>
    </div>
  );
}

interface RealPreview { teams: { name: string; code: string | null; players: number }[]; players: number; unmatched: string[]; prevMatched: number; currentDays: number; files: string[] }

function NewGame({ onDone, hasGame }: { onDone: (s: Status) => void; hasGame: boolean }) {
  const [name, setName] = useState('Mi carrera');
  const [mode, setMode] = useState<'manager' | 'jugador'>('manager');
  const [from, setFrom] = useState<'nuevo' | 'actual'>('nuevo');
  const [kind, setKind] = useState<'acb' | 'real' | 'gen'>('acb');
  const [pack, setPack] = useState<{ name: string; data: unknown; clubs: number; players: number } | null>(null);
  const packRef = useRef<HTMLInputElement>(null);
  const pickPack = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      const data = JSON.parse(await f.text()) as { clubs?: Record<string, unknown[]> };
      const clubs = Object.values(data.clubs ?? {});
      setPack({ name: f.name, data, clubs: clubs.length, players: clubs.reduce((a, c) => a + (Array.isArray(c) ? c.length : 0), 0) });
    } catch {
      setErr('No se puede leer ese fichero: tiene que ser un JSON de plantillas.');
    } finally {
      if (packRef.current) packRef.current.value = '';
    }
  };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<RealPreview | null>(null);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setErr(null);
    setPreview(null);
    try {
      setPreview(await call<RealPreview>('previewReal', { bytes: new Uint8Array(await f.arrayBuffer()) }));
      setFileName(f.name);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const seed = Math.floor(Math.random() * 2 ** 31);
      if (mode === 'jugador') { onDone(await call<Status>('careerNew', { name: name.trim(), seed, from: hasGame ? from : 'nuevo' })); return; }
      onDone(await call<Status>(kind === 'real' ? 'createReal' : 'newGame', { name: name.trim(), seed, fileName, pack: kind === 'acb' ? (pack?.data ?? 'builtin') : null }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main>
      <h1>Basketball Manager Advanced</h1>
      <section>
        <h2>Nueva partida</h2>
        <div className="opts modes">
          <button className={mode === 'manager' ? 'on' : ''} aria-pressed={mode === 'manager'} onClick={() => setMode('manager')}>Mánager<small>Diriges un club: fichajes, táctica, dinero y partidos en directo</small></button>
          <button className={mode === 'jugador' ? 'on' : ''} aria-pressed={mode === 'jugador'} onClick={() => { setMode('jugador'); if (name === 'Mi carrera') setName('Mi jugador'); }}>Mi jugador<small>Creas un chaval de 16 o 17 años y llevas su carrera: dónde juega, qué mejora y en qué gasta</small></button>
        </div>
        <label>
          Nombre de la partida
          <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        {mode === 'jugador' && hasGame && (
          <div className="opts">
            <button className={from === 'nuevo' ? 'on' : ''} aria-pressed={from === 'nuevo'} onClick={() => setFrom('nuevo')}>Mundo real 2026-27<small>Empieza de cero con las plantillas reales</small></button>
            <button className={from === 'actual' ? 'on' : ''} aria-pressed={from === 'actual'} onClick={() => setFrom('actual')}>Copia de tu mundo actual<small>Tus equipos y jugadores tal como están; tu club lo lleva la IA. Tu partida de mánager no se toca</small></button>
          </div>
        )}
        {mode === 'jugador' ? <p className="muted">Creas a un chico de 16 o 17 años y decides sus jugadas clave en los partidos que quieras (los demás se simulan): tirar, entrar, pasar, cómo defender. También eliges en qué mejora, dónde juega, su agente y su vida.</p> : <><Tabs<'acb' | 'real' | 'gen'> value={kind} onChange={setKind} options={[['acb', 'Mundo real 2026-27'], ['gen', 'Universo inventado'], ['real', 'SuperManagerLab']]} />
        {kind === 'acb' ? (
          <>
            <p className="muted">
              Plantillas reales de la temporada 2026-27, a 26-12-2026: <b>Liga ACB</b> (acb.com), <b>Primera FEB</b> y canteras de la <b>Liga U</b> (feb.es), clubes de <b>EuroLeague, EuroCup y Champions League</b> (sus webs oficiales), <b>NBA</b> (basketball-reference.com), 32 universidades de la <b>NCAA</b> (ESPN) y la <b>G League</b>, más algunos <b>agentes libres</b> conocidos.
              La <b>media de cada jugador es una estimación</b> a partir de lo que lleva esta temporada y de su trayectoria, no un dato oficial; atributos, potencial y contrato salen de ella. Lo que no trae la fuente también se estima. En la ficha se marca todo como «Estimado».
              El resto de clubes extranjeros siguen siendo inventados. No hace falta SuperManagerLab.
            </p>
            <div className="row">
              <button className="sec" onClick={() => packRef.current?.click()}>{pack ? 'Usar otro fichero' : 'Usar mis propias plantillas (JSON)'}</button>
              {pack && <button className="sec" onClick={() => setPack(null)}>Volver a las incluidas</button>}
              <input ref={packRef} type="file" accept=".json,application/json" hidden onChange={(e) => void pickPack(e.target.files?.[0])} />
            </div>
            {pack && <p className="small">Fichero <b>{pack.name}</b>: {pack.clubs} clubes y {pack.players} jugadores. Los clubes que no estén en el fichero usan las plantillas incluidas o se inventan.</p>}
            <p className="muted small">El formato es el mismo que genera «Exportar plantillas» en Datos: puedes exportar, corregir nombres o medias con cualquier editor y volver a crear la partida con tu fichero.</p>
          </>
        ) : kind === 'gen' ? (
          <p className="muted">Liga ACB y Primera FEB con 36 clubes ficticios y 432 jugadores inventados.</p>
        ) : (
          <>
            <p className="muted">
              Elige el zip de la carpeta <b>datos</b> de SuperManagerLab. La Liga ACB se crea con sus clubes y jugadores reales; la Primera FEB, inventada.
              Como esos datos solo traen minutos y valoración por partido, el nivel de cada jugador se estima a partir de ellos y sus atributos concretos, edad y altura son estimados.
            </p>
            <div className="row">
              <button className="sec" disabled={busy} onClick={() => fileRef.current?.click()}>{preview ? 'Elegir otro zip' : 'Elegir zip de datos'}</button>
              <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => void pick(e.target.files?.[0])} />
            </div>
            {preview && (
              <div className="card">
                <p><b>{preview.teams.length} clubes y {preview.players} jugadores</b> con {preview.currentDays} jornadas de esta temporada. {preview.prevMatched} jugadores enlazados con la temporada anterior.</p>
                {preview.unmatched.length > 0 && (
                  <details className="gloss">
                    <summary>{preview.unmatched.length} sin ficha completa (se importan con su nombre corto y posición estimada)</summary>
                    <p className="muted small">{preview.unmatched.join(' · ')}</p>
                  </details>
                )}
                <p className="muted small">{preview.teams.map((t) => `${t.name} (${t.players})`).join(' · ')}</p>
              </div>
            )}
          </>
        )}
        </>}
        {hasGame && <p className="muted small">La partida en juego se guarda en su ranura: puedes volver a ella desde Club › Ajustes.</p>}
        {err && <p className="error">{err}</p>}
        <div className="row">
          <button disabled={busy || !name.trim() || (mode === 'manager' && kind === 'real' && !preview)} onClick={() => void create()}>
            {busy ? 'Un momento…' : 'Crear partida'}
          </button>
        </div>
      </section>
    </main>
  );
}

/** v0.30: crear tu propio club desde cero (ocupa la plaza del club más flojo de la liga, sin Europa). */
function OwnClubForm({ onDone }: { onDone: (s: Status) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', short: '', city: '', c1: '#1f4fa3', c2: '#ffffff', league: 2 as 1 | 2 });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: slot } = useData<{ id: number; name: string; level: number } | null>('ownClubSlot', { league: f.league }, [f.league]);
  if (!open) return <p><button className="secondary" onClick={() => setOpen(true)}>Crear tu propio club desde cero</button></p>;
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const go = async () => {
    setBusy(true); setErr(null);
    try { onDone(await call<Status>('createOwnClub', { name: f.name, short: f.short, city: f.city, colors: [f.c1, f.c2], league: f.league })); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <section className="card">
      <h3>Tu propio club</h3>
      <p className="muted small">Empiezas con lo justo: 12 jugadores modestos (casi todos españoles, algunos jóvenes con margen), un presupuesto pequeño, un pabellón de nivel 1 y 300.000 € de caja. A crecer con resultados, ascensos, obras y fichajes.</p>
      <label className="field">Nombre <input value={f.name} maxLength={40} onChange={(e) => up({ name: e.target.value })} placeholder="Club Baloncesto Mi Ciudad" /></label>
      <label className="field">Abreviatura (3) <input value={f.short} maxLength={3} onChange={(e) => up({ short: e.target.value.toUpperCase() })} placeholder="MIC" /></label>
      <label className="field">Ciudad de la sede <input value={f.city} maxLength={40} onChange={(e) => up({ city: e.target.value })} placeholder="Mi ciudad" /></label>
      <div className="row"><label className="field">Color 1 <input type="color" value={f.c1} onChange={(e) => up({ c1: e.target.value })} /></label><label className="field">Color 2 <input type="color" value={f.c2} onChange={(e) => up({ c2: e.target.value })} /></label></div>
      <Tabs<string> small value={String(f.league)} onChange={(v) => up({ league: Number(v) as 1 | 2 })} options={[['2', 'Primera FEB'], ['1', 'Liga ACB (más difícil)']]} />
      {slot && <p className="muted small">Ocupará la plaza de <b>{slot.name}</b> (el más flojo de la liga, sin Europa). Sus jugadores quedan libres.</p>}
      {err && <p className="error">{err}</p>}
      <div className="row">
        <button disabled={busy || f.name.trim().length < 3 || f.short.length !== 3 || f.city.trim().length < 2} onClick={() => void go()}>{busy ? 'Un momento…' : 'Fundar el club'}</button>
        <button className="secondary" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </section>
  );
}

function ChooseClub({ onDone }: { onDone: (s: Status) => void }) {
  const { data, error } = useData<ReturnType<typeof Q.listClubs>>('clubs', null, []);
  const [comp, setComp] = useState(1);
  const [busy, setBusy] = useState(false);
  if (!data) return <main><Loading error={error} /></main>;
  return (
    <main>
      <h1>Elige tu club</h1>
      <p className="muted">«Nivel» es la media de sus 8 mejores jugadores. Un club modesto es un reto mayor. Las etiquetas indican quién juega en Europa (EL EuroLeague, EC EuroCup, BCL Champions League).</p>
      <OwnClubForm onDone={onDone} />
      <Tabs<string> value={String(comp)} onChange={(v) => setComp(Number(v))} options={[['1', 'Liga ACB'], ['2', 'Primera FEB']]} />
      <ul className="plain clubs">
        {data.filter((c) => c.competition_id === comp).map((c) => (
          <li key={c.id}>
            <div>
              <b>{c.name}</b> {c.euro && <span className={`compbadge c${c.euro}`}>{COMP_INFO[c.euro]?.short}</span>}
              <div className="muted small">Nivel {c.level} · presupuesto {f0(c.budget / 1e6)} M€ · reputación {c.reputation}</div>
            </div>
            <button disabled={busy} onClick={async () => { setBusy(true); try { onDone(await call<Status>('chooseClub', { clubId: c.id })); } finally { setBusy(false); } }}>Elegir</button>
          </li>
        ))}
      </ul>
    </main>
  );
}

const RELACION: Record<ImportReport['relation'], { texto: string; aviso: boolean }> = {
  'sin-partida-local': { texto: 'No hay ninguna partida en este dispositivo. Se cargará esta.', aviso: false },
  'mas-reciente': { texto: 'Es la misma partida, más avanzada que la de este dispositivo.', aviso: false },
  igual: { texto: 'Es la misma partida y en el mismo punto. Importarla no cambia nada.', aviso: false },
  'mas-antigua': { texto: 'ATENCIÓN: la partida de este dispositivo está MÁS AVANZADA que el fichero. Si importas, perderás ese avance.', aviso: true },
  'otro-universo': { texto: 'ATENCIÓN: es una partida distinta. Sustituirá a la de este dispositivo.', aviso: true },
};

function DataScreen({ st, setSt, onChanged }: { st: Status; setSt: (s: Status) => void; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [seasons, setSeasons] = useState(5);
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [table, setTable] = useState<string>('club');
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [newGame, setNewGame] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshStorage = useCallback(async () => {
    if (navigator.storage?.persisted) setPersisted(await navigator.storage.persisted());
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      setQuota({ usage: e.usage ?? 0, quota: e.quota ?? 0 });
    }
  }, []);
  useEffect(() => {
    void refreshStorage();
    setProgressListener(setProgress);
    return () => setProgressListener(null);
  }, [refreshStorage]);

  const run = async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    setError(null);
    setMsg(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
      void refreshStorage();
    }
  };

  if (newGame) return <NewGame hasGame onDone={(s) => { setSt(s); setNewGame(false); onChanged(); }} />;

  const prueba = () =>
    run('Simulando temporadas de prueba…', async () => {
      setResult(null);
      setProgress(null);
      setResult(await call<LoadResult>('loadTest', { seasons }));
      setProgress(null);
    });

  const exportar = () =>
    run('Preparando la copia…', async () => {
      const { bytes, fileName } = await call<{ bytes: Uint8Array; fileName: string }>('exportSave');
      const file = new File([bytes as unknown as BlobPart], fileName, { type: 'application/zip' });
      setSt(await call<Status>('status'));
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: fileName });
          setMsg(`Copia compartida: ${fileName} (${mb(bytes.length)}).`);
          return;
        } catch (e) {
          if ((e as Error).name === 'AbortError') {
            setMsg('Has cancelado el envío. La partida no ha cambiado.');
            return;
          }
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
      setMsg(`Copia descargada: ${fileName} (${mb(bytes.length)}). Súbela a Google Drive para tenerla a salvo.`);
    });

  const elegirFichero = async (f: File | undefined) => {
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const r = await run('Verificando el fichero…', () => call<ImportReport>('importCheck', { bytes }));
    if (r) setReport(r);
    if (fileRef.current) fileRef.current.value = '';
  };
  const ver = (t: string) =>
    run('Leyendo…', async () => {
      setTable(t);
      setRows(await call<Record<string, unknown>[]>('inspect', { table: t, limit: 50, offset: 0 }));
    });

  const u = st.universe;
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="settings">
      {error && <p className="error" role="alert">{error}</p>}
      <Toast text={msg} />
      {busy && <p className="muted" role="status">{busy}</p>}

      <section>
        <h3>Guardar y cargar</h3>
        {u && (
          <dl>
            <dt>Nombre</dt><dd>{u.name}</dd>
            <dt>Punto de la partida</dt><dd>Temporada {seasonLabel(u.game_season)}, día {u.game_day} · revisión {st.revision}</dd>
            <dt>Contenido</dt><dd>{num(st.counts.club ?? 0)} clubes · {num(st.counts.player ?? 0)} jugadores · {num(st.counts.game ?? 0)} partidos · {num(st.counts.game_player_box ?? 0)} líneas de estadística</dd>
            <dt>Última copia exportada</dt><dd className={st.lastExport ? '' : 'warn'}>{fecha(st.lastExport)}</dd>
          </dl>
        )}
        <div className="row">
          <button disabled={!!busy || !u} onClick={exportar}>Exportar partida</button>
          <button className="sec" disabled={!!busy} onClick={() => fileRef.current?.click()}>Importar partida</button>
          <input ref={fileRef} type="file" hidden onChange={(e) => void elegirFichero(e.target.files?.[0])} />
        </div>
        <p className="muted small">La única copia segura es la que sale del dispositivo: exporta y guarda el fichero en Google Drive.</p>
        {report && (
          <div className={`card ${RELACION[report.relation].aviso ? 'danger' : ''}`} role="alertdialog" aria-label="Confirmar importación">
            <h3>Fichero verificado</h3>
            <p>{RELACION[report.relation].texto}</p>
            <dl>
              <dt>Partida</dt><dd>{report.manifest.universeName}</dd>
              <dt>Punto</dt><dd>Temporada {seasonLabel(report.manifest.gameSeason)}, día {report.manifest.gameDay} · revisión {report.manifest.revision}{report.localRevision !== null && report.relation !== 'otro-universo' ? ` (aquí: ${report.localRevision})` : ''}</dd>
              <dt>Exportada</dt><dd>{fecha(report.manifest.exportedAt)}</dd>
              {report.migratedFrom !== null && (<><dt>Esquema</dt><dd>Se actualizará de la versión {report.migratedFrom} a la {st.schemaVersion}</dd></>)}
            </dl>
            <div className="row">
              <button disabled={!!busy} onClick={() => run('Importando…', async () => { setSt(await call<Status>('importCommit')); setReport(null); setMsg('Partida importada. La anterior queda guardada como copia interna.'); onChanged(); })}>{RELACION[report.relation].aviso ? 'Importar de todos modos' : 'Importar'}</button>
              <button className="sec" disabled={!!busy} onClick={() => run('Cancelando…', async () => { setSt(await call<Status>('importCancel')); setReport(null); })}>Cancelar</button>
            </div>
          </div>
        )}
      </section>
      <SaveSlots busy={!!busy} onSwitched={(s2) => { setSt(s2); onChanged(); }} onNew={() => setNewGame(true)} />

      <Fold title="Aspecto y ayuda" hint="Modo claro u oscuro, color, caras y textos">
        <ThemeSettings />
        <HelpSettings />
        <FaceSettings />
      </Fold>
      <Fold title="Plantillas" hint="Exportar los equipos actuales a un fichero"><PackExport /></Fold>
      <Fold title="Copias internas" hint="Se crean solas; vuelve atrás si algo va mal">
        <p className="muted small">Se crean solas antes de importar, de empezar temporada o de sustituir la partida (se guardan las 3 últimas). No protegen si se borran los datos de la app.</p>
        {st.snapshots.length === 0 ? <p className="muted">No hay copias internas.</p> : (
          <ul className="list">
            {st.snapshots.map((s) => (
              <li key={s.name}>
                <span>{fecha(s.at)} · {s.reason} · {mb(s.bytes)}</span>
                <button className="sec" disabled={!!busy} onClick={() => { if (confirm('La partida actual se sustituirá por esta copia. ¿Seguir?')) void run('Restaurando…', async () => { setSt(await call<Status>('restoreSnapshot', { name: s.name })); setMsg('Copia restaurada.'); onChanged(); }); }}>Restaurar</button>
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <button className="sec" disabled={!!busy || !u} onClick={() => run('Guardando copia…', async () => { setSt(await call<Status>('snapshotNow')); setMsg('Copia interna creada.'); })}>Crear copia interna ahora</button>
        </div>
      </Fold>
      <Fold title="Almacenamiento" hint="Espacio y permiso para no perder la partida">
        <dl>
          <dt>Almacenamiento persistente</dt>
          <dd className={persisted ? 'good' : 'warn'}>{persisted === null ? 'no disponible en este navegador' : persisted ? 'concedido: el navegador no borrará la partida por falta de espacio' : 'NO concedido todavía'}</dd>
          <dt>Espacio usado por la app</dt><dd>{quota ? `${mb(quota.usage)} de ${mb(quota.quota)} disponibles` : 'desconocido'}</dd>
          <dt>Tamaño de la partida</dt><dd>{mb(st.sizeBytes)}</dd>
          <dt>Apertura de la base de datos</dt><dd>{st.openMs} ms</dd>
        </dl>
        {persisted === false && (
          <>
            <p className="muted small">Chrome suele concederlo al instalar la app en la pantalla de inicio.</p>
            <button className="sec" disabled={!!busy} onClick={() => run('Pidiendo permiso…', async () => { await navigator.storage.persist(); })}>Pedir almacenamiento persistente</button>
          </>
        )}
      </Fold>
      <Fold title="Prueba de rendimiento" hint="Cuánto tarda tu móvil en simular">
        <p className="muted small">Juega temporadas completas con el motor real en una base aparte (tu partida no se toca) y mide cuánto tarda tu dispositivo en simular y guardar cada jornada.</p>
        <div className="row">
          <label>Temporadas <input type="number" min={1} max={50} value={seasons} disabled={!!busy} onChange={(e) => setSeasons(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} /></label>
          <button disabled={!!busy} onClick={prueba}>Empezar prueba</button>
          <button className="sec" disabled={!progress} onClick={cancelLoad}>Detener</button>
        </div>
        {progress && (
          <div>
            <progress max={100} value={pct} aria-label="Progreso de la prueba" />
            <p className="muted">{pct}% · temporada {seasonLabel(progress.season)}, día {progress.day} · última jornada en {progress.lastMs} ms</p>
          </div>
        )}
        {result && (
          <div className="tbl">
            <table>
              <caption>{result.cancelled ? 'Prueba detenida' : 'Prueba terminada'}: {num(result.days)} jornadas en {(result.totalMs / 1000).toFixed(1)} s</caption>
              <tbody>
                <tr><th className="l">Simular y guardar una jornada (media)</th><td>{result.avgMs} ms</td></tr>
                <tr><th className="l">El 95 % de las jornadas, por debajo de</th><td>{result.p95Ms} ms</td></tr>
                <tr><th className="l">Peor jornada</th><td>{result.maxMs} ms</td></tr>
                <tr><th className="l">Media por temporada</th><td className="wrap">{result.perSeasonAvgMs.join(' · ')} ms</td></tr>
                <tr><th className="l">Tamaño de la base</th><td>{mb(result.sizeBytes)}</td></tr>
                {result.queries.map((q) => (<tr key={q.name}><th className="l">{q.name}</th><td>{q.ms} ms</td></tr>))}
              </tbody>
            </table>
          </div>
        )}
      </Fold>
      <Fold title="Inspector de la base de datos" hint="Las tablas de la partida, tal cual">
        <div className="row">
          <select value={table} disabled={!!busy} onChange={(e) => void ver(e.target.value)} aria-label="Tabla">
            {Object.keys(st.counts).map((t) => (<option key={t} value={t}>{t} ({num(st.counts[t] ?? 0)})</option>))}
          </select>
          <button className="sec" disabled={!!busy} onClick={() => void ver(table)}>Ver 50 filas</button>
        </div>
        {rows && (rows.length === 0 ? <p className="muted">La tabla está vacía.</p> : (
          <div className="tbl">
            <table>
              <thead><tr>{Object.keys(rows[0]!).map((c) => (<th key={c}>{c}</th>))}</tr></thead>
              <tbody>{rows.map((r, i) => (<tr key={i}>{Object.values(r).map((v, j) => (<td key={j}>{v === null ? '—' : v instanceof Uint8Array ? `${v.length} bytes` : String(v)}</td>))}</tr>))}</tbody>
            </table>
          </div>
        ))}
      </Fold>
      <Fold title="Empezar de nuevo" hint="Otra partida o borrar todo">
        <div className="row">
          <button className="sec" disabled={!!busy} onClick={() => setNewGame(true)}>Nueva partida</button>
          <button className="dangerBtn" disabled={!!busy} onClick={() => { if (confirm('Se borrarán TODAS las partidas guardadas y las copias internas de este dispositivo. ¿Seguro?')) void run('Borrando…', async () => { setSt(await call<Status>('reset')); setRows(null); setResult(null); }); }}>Borrar todo</button>
        </div>
      </Fold>
      <p className="muted small">Versión {st.appVersion} · esquema {st.schemaVersion}</p>
    </div>
  );
}

/** v0.35: apartado plegado de los ajustes. */

/** v0.24: varias partidas en el dispositivo; se cambia de una a otra sin perder ninguna. */
type SlotInfo = { id: string; name: string; club: string | null; season: number; day: number; phase: string; revision: number; bytes: number; active: boolean };
function SaveSlots({ busy, onSwitched, onNew }: { busy: boolean; onSwitched: (s: Status) => void; onNew: () => void }) {
  const [slots, setSlots] = useState<SlotInfo[] | null>(null);
  const [work, setWork] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => setSlots(await call<SlotInfo[]>('slots')), []);
  useEffect(() => { void load(); }, [load]);
  const go = async (label: string, fn: () => Promise<void>) => {
    setWork(label);
    setErr(null);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setWork(null); }
  };
  return (
    <section>
      <h3>Tus partidas</h3>
      {!slots ? <p className="muted">Cargando…</p> : (
        <ul className="plain slots">
          {slots.map((x) => (
            <li key={x.id} className={x.active ? 'on' : ''}>
              <div>
                <b>{x.name}</b>{x.active && <> <span className="tag est">En juego</span></>}
                <div className="muted small">{x.club ?? 'sin club elegido'} · {seasonLabel(x.season)}{x.phase === 'fin' ? ' (terminada)' : `, día ${x.day}`} · {mb(x.bytes)}</div>
              </div>
              {!x.active && (
                <div className="row tight">
                  <button disabled={busy || !!work} onClick={() => void go('Cambiando de partida…', async () => { onSwitched(await call<Status>('switchSlot', { id: x.id })); await load(); })}>Jugar esta</button>
                  <button className="sec" disabled={busy || !!work} onClick={() => { if (confirm(`¿Borrar la partida «${x.name}» de este dispositivo? No se puede deshacer (salvo que tengas una copia exportada).`)) void go('Borrando…', async () => setSlots(await call<SlotInfo[]>('deleteSlot', { id: x.id }))); }}>Borrar</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="row"><button className="sec" disabled={busy || !!work} onClick={onNew}>Empezar otra partida</button></div>
      <p className="muted small">La partida en juego se guarda sola en su ranura al cambiar a otra, al empezar una nueva o al importar otra distinta: no se pierde ninguna. Para tenerlas a salvo fuera del móvil, exporta una copia de cada una.</p>
      {work && <p className="muted" role="status">{work}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}
