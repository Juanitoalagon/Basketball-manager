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
        : playing ? (today ? <button className="go" onClick={nav.live}>Jugar</button> : <button className="go" onClick={() => { if (!home) onHome(); void adv.go(data.next ? 'mine' : 'day'); }}>Continuar</button>)
        : !home && <button className="go sec" onClick={onHome}>Inicio</button>}
    </header>
  );
}
