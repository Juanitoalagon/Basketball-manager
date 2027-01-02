/** v0.33 «Despacho»: cabecera del club, siempre visible en las pantallas principales, y avance de los días. */
import { useEffect, useRef, useState } from 'react';
import type * as Q from '../core/queries';
import type { DayReport } from '../core/season';
import { call, cancelLoad, setProgressListener } from '../db/client';
import type { AdvanceResult, LoadProgress } from '../db/protocol';
import { type Nav, seasonLabel, useChangeTick, useData } from './kit';
import { parseColors } from './Face';
import { applyLook } from './look';
import { fmtDate } from './screens';

export type AdvanceMode = 'day' | 'mine' | 'week' | 'regular' | 'season';
export interface Advance { busy: string | null; progress: LoadProgress | null; err: string | null; stamp: number; go: (m: AdvanceMode) => Promise<void>; newSeason: () => Promise<void> }

/** Avanzar días y empezar temporada: lo usan la cabecera y la portada. */
export function useAdvance(setLog: (l: DayReport[]) => void, onChanged: () => void): Advance {
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const running = useRef(false);
  const run = async (label: string, fn: () => Promise<DayReport[]>) => {
    if (running.current) return;
    running.current = true;
    setBusy(label);
    setErr(null);
    setProgress(null);
    setProgressListener(setProgress);
    try {
      setLog(await fn());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setProgressListener(null);
      running.current = false;
      setBusy(null);
      setProgress(null);
      setStamp((x) => x + 1);
      onChanged();
    }
  };
  return {
    busy, progress, err, stamp,
    go: (mode) => run(mode, async () => (await call<AdvanceResult>('advance', { mode })).reports),
    newSeason: () => run('season', async () => {
      const r = await call<{ events: string[]; season: number }>('newSeason');
      return [{ season: r.season, day: 0, stage: 'regular', games: 0, userGame: null, events: r.events, seasonOver: false } as DayReport];
    }),
  };
}

/** v0.35: iconos de las secciones (trazo sencillo, dibujados para el juego). */
const PATHS: Record<string, string> = {
  plantilla: 'M4 5h7v14H4zM13 5h7v14h-7zM6 16c0-1.4.7-2.2 1.5-2.2S9 14.6 9 16M15 16c0-1.4.7-2.2 1.5-2.2s1.5.8 1.5 2.2M7.5 11.6h.01M16.5 11.6h.01',
  rotacion: 'M12 3a9 9 0 1 0 9 9M12 7v5l3.5 2M17 3h4v4',
  tactica: 'M4 4h16v16H4zM8 8.5a1 1 0 1 0 0-.01M15.5 15.5a1 1 0 1 0 0-.01M10 9.5c4 0 5 1 5 3.5M7 14l2.5 2.5M9.5 14 7 16.5',
  quintetos: 'M12 5.5h.01M6 10h.01M18 10h.01M8.5 16.5h.01M15.5 16.5h.01M12 5.5 6 10l2.5 6.5h7L18 10z',
  entreno: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12',
  cedidos: 'M4 8h14l-3.5-3.5M20 16H6l3.5 3.5',
  reco: 'M12 4l2.3 4.9 5.2.7-3.8 3.7.9 5.300L12 16l-4.6 2.6.9-5.300L4.5 9.600l5.2-.700z',
  buscar: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21',
  pre: 'M5 5h14v15H5zM5 9.5h14M9 3v4M15 3v4M9.5 14.5l2 2 3.5-4',
  liga: 'M5 20V11M10 20V5M15 20v-7M20 20V8',
  partidos: 'M5 5h14v15H5zM5 9.5h14M9 3v4M15 3v4M8.5 13h2M13.5 13h2M8.5 16.5h2',
  selecciones: 'M6 21V4M6 5c4-2.5 7 2.5 12 0v8c-5 2.5-8-2.5-12 0',
  finanzas: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9c-.6-1-1.6-1.5-3-1.5-3.3 0-4.5 2-4.5 4.5s1.2 4.5 4.5 4.5c1.4 0 2.4-.5 3-1.5M6 11h6M6 13.5h5',
  cantera: 'M12 21v-9M12 12c0-4-2.5-6-7-6 0 4 2.5 6 7 6zM12 14c0-3 2-5 6.5-5 0 3.5-2 5-6.5 5z',
  historia: 'M7 4h10v5a5 5 0 0 1-10 0zM12 14v4M8 21h8M9.5 18h5',
  datos: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.600l1.8 1.800M16.6 16.600l1.8 1.800M18.4 5.600l-1.8 1.800M7.4 16.600l-1.8 1.8',
  avisos: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4',
  prensa: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.5h7M7 16h4',
  club: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6',
  mejora: 'M5 19 12 6l7 13M8 14h8',
  perfil: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c0-4 3.3-6.5 7.5-6.5s7.5 2.5 7.5 6.5',
  juego: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3v18M5.5 5.700c3.5 3 3.5 9.6 0 12.600M18.5 5.700c-3.5 3-3.5 9.6 0 12.6',
  contrato: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 15.5h7M9 8.5h3',
  dinero: 'M3 7h18v11H3zM12 15.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12.5h.01M18 12.5h.01',
};
export function Ic({ k, size = 22 }: { k: string; size?: number }) {
  return <svg className="ico" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[k] ?? PATHS.plantilla} /></svg>;
}
/** v0.35: apartados de una sección, todos a la vista y con su icono (antes, una fila que había que arrastrar). */
export function SubNav<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string, string][] }) {
  return (
    <div className="subnav" role="tablist" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, label, icon]) => <button key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}><Ic k={icon} /><span>{label}</span></button>)}
    </div>
  );
}

/** Escudo sencillo con los colores del club (no es el oficial). */
export function Crest({ colors, size = 34 }: { colors: string | null; size?: number }) {
  const [a, b] = parseColors(colors);
  const c2 = b ?? '#ffffff';
  return (
    <svg width={size} height={size * 1.1} viewBox="0 0 40 44" aria-hidden="true">
      <path d="M2 2h36v22c0 10-9 15-18 18C11 39 2 34 2 24z" fill={a ?? '#1f4fa3'} stroke={c2} strokeWidth="2" />
      <circle cx="20" cy="20" r="9" fill="none" stroke={c2} strokeWidth="2" /><path d="M11 20h18M20 11v18" stroke={c2} strokeWidth="2" />
    </svg>
  );
}

export function TopBar({ adv, nav, onHome, home, day }: { adv: Advance; nav: Nav; onHome: () => void; home: boolean; day: string }) {
  const tick = useChangeTick();
  const { data } = useData<ReturnType<typeof Q.home>>('home', null, [adv.stamp, day, tick]);
  const colors = data?.club ? data.club.colors : undefined;
  useEffect(() => { if (colors !== undefined) applyLook(colors); }, [colors]);
  if (!data?.club) return null;
  const u = data.universe;
  const today = !!data.next && data.nextDay === data.next.day;
  const playing = u.phase === 'regular' || u.phase === 'playoffs';
  const when = u.phase === 'fin' ? `Fin de la temporada ${seasonLabel(u.game_season)}` : u.game_day === 0 ? `Pretemporada ${seasonLabel(u.game_season)}` : `${data.today ? fmtDate(data.today) : ''} · ${u.phase === 'playoffs' ? 'playoffs' : `jornada ${data.round}`}`;
  return (
    <header className="topbar">
      <Crest colors={data.club.colors} />
      <div className="who tap" onClick={onHome}><h1>{data.club.name}</h1><div>{adv.busy && adv.progress ? `Simulando · ${adv.progress.stage === 'playoffs' ? 'playoffs' : `día ${adv.progress.day}`}${adv.progress.record ? ` · ${adv.progress.record}` : ''}` : when}</div></div>
      {adv.busy ? <button className="go sec" onClick={cancelLoad}>Detener</button>
        : playing ? (today ? <button className="go" onClick={nav.live}>Jugar</button> : <button className="go" onClick={() => { if (!home) onHome(); void adv.go('mine'); }}>Continuar</button>)
        : !home && <button className="go sec" onClick={onHome}>Inicio</button>}
    </header>
  );
}

/** Apartado plegado: título y, debajo, qué hay dentro (o cómo está ahora). */
export function Fold({ title, hint, children, open }: { title: string; hint: React.ReactNode; children: React.ReactNode; /** v0.43: abierto de entrada. */ open?: boolean }) {
  return <details className="fold" open={open}><summary><b>{title}</b><small>{hint}</small></summary><div>{children}</div></details>;
}
