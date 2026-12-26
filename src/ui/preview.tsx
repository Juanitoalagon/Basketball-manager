/** Previa de un partido: cómo llegan los dos equipos, sus mejores jugadores y cómo juegan. */
import { useState } from 'react';
import type * as Q from '../core/queries';
import type * as SC from '../core/scouting';
import type { Tactics } from '../core/engine';
import { call } from '../db/client';
import { Face } from './Face';
import { Loading, type Nav, f1, pc, shortName, useData } from './kit';

type PreviewData = NonNullable<ReturnType<typeof Q.preview>>;
type TeamP = PreviewData['home'];

const ROWS: { key: keyof NonNullable<TeamP['stats']>; lg?: keyof TeamP['league']; label: string; fmt: (x: number | null) => string; better: 'high' | 'low'; hint: string }[] = [
  { key: 'ppg', label: 'Puntos a favor', fmt: f1, better: 'high', hint: 'por partido' },
  { key: 'oppg', label: 'Puntos en contra', fmt: f1, better: 'low', hint: 'por partido' },
  { key: 'ortg', lg: 'ortg', label: 'Ataque (ORtg)', fmt: f1, better: 'high', hint: 'puntos por 100 posesiones' },
  { key: 'drtg', lg: 'drtg', label: 'Defensa (DRtg)', fmt: f1, better: 'low', hint: 'puntos recibidos por 100 posesiones' },
  { key: 'pace', lg: 'pace', label: 'Ritmo', fmt: f1, better: 'high', hint: 'posesiones por 40 min' },
  { key: 'threeRate', lg: 'threeRate', label: 'Triples / tiros', fmt: pc, better: 'high', hint: 'cuánto tiran de tres' },
  { key: 'efg', lg: 'efg', label: 'eFG%', fmt: pc, better: 'high', hint: 'acierto de campo ajustado' },
  { key: 'tov', lg: 'tov', label: 'Pérdidas', fmt: pc, better: 'low', hint: 'por posesión' },
  { key: 'orb', lg: 'orb', label: 'Rebote ofensivo', fmt: pc, better: 'high', hint: '% de sus fallos que recuperan' },
];

/** Una frase sobre el estilo de juego, sacada de sus números frente a la media de su liga. */
function style(t: TeamP): string[] {
  const s = t.stats;
  const l = t.league;
  if (!s) return ['Todavía no hay partidos para saber cómo juega.'];
  const out: string[] = [];
  if (s.threeRate !== null && l.threeRate !== null) {
    if (s.threeRate > l.threeRate * 1.12) out.push('Abusa del triple');
    else if (s.threeRate < l.threeRate * 0.88) out.push('Juega por dentro, tira pocos triples');
  }
  if (s.pace !== null && l.pace !== null) {
    if (s.pace > l.pace + 1.5) out.push('Juega rápido');
    else if (s.pace < l.pace - 1.5) out.push('Juega lento, en estático');
  }
  if (s.drtg !== null && l.drtg !== null && s.drtg < l.drtg - 3) out.push('Defensa muy sólida');
  if (s.ortg !== null && l.ortg !== null && s.ortg > l.ortg + 3) out.push('Ataque de los mejores');
  if (s.orb !== null && l.orb !== null && s.orb > l.orb + 0.03) out.push('Castiga el rebote ofensivo');
  if (s.tov !== null && l.tov !== null && s.tov > l.tov + 0.015) out.push('Pierde muchos balones');
  return out.length ? out : ['Equipo equilibrado, sin rasgos marcados'];
}

function TeamCard({ t, nav }: { t: TeamP; nav: Nav }) {
  return (
    <section>
      <h3 className="tap" onClick={() => nav.club(t.club.id)}>{t.club.name}</h3>
      <div className="muted small">
        {t.record ? `${t.record.w}-${t.record.l} · ${t.record.pos}º en ${t.compName}` : t.compName}
        {t.recent.length > 0 && <> · últimos: {t.recent.map((r, i) => <b key={i} className={r === 'G' ? 'good' : 'bad'}>{r}</b>)}</>}
      </div>
      <p className="small">{style(t).join(' · ')}.</p>
      <div className={`oncourt three ${t.top.some((p) => p.origin !== 'real') ? '' : 'noface'}`}>
        {t.top.map((p) => (
          <div key={p.id} className="pc" onClick={() => nav.player(p.id)}>
            {p.origin !== 'real' ? <Face id={p.id} nationality={p.nationality} age={p.age} colors={t.club.colors} size={36} /> : null}
            <div className="n">{shortName(p.name)}</div>
            <div className="arch">{p.archetype}</div>
            <div className="muted">{p.pos1} · {p.ovr}</div>
            {p.pts !== null ? <div>{f1(p.pts)} p · {f1(p.reb)} r · {f1(p.ast)} a</div> : <div className="muted">sin partidos</div>}
            {p.injured && <div className="bad">Lesionado</div>}
          </div>
        ))}
      </div>
      <div className="small" style={{ marginTop: 6 }}>
        {t.leaders.pts && <div>Máximo anotador: <b className="tap" onClick={() => nav.player(t.leaders.pts!.id)}>{shortName(t.leaders.pts.name)}</b> ({f1(t.leaders.pts.value)})</div>}
        {t.leaders.reb && <div>Reboteador: <b className="tap" onClick={() => nav.player(t.leaders.reb!.id)}>{shortName(t.leaders.reb.name)}</b> ({f1(t.leaders.reb.value)})</div>}
        {t.leaders.ast && <div>Asistente: <b className="tap" onClick={() => nav.player(t.leaders.ast!.id)}>{shortName(t.leaders.ast.name)}</b> ({f1(t.leaders.ast.value)})</div>}
        {t.injured.length > 0 && <div className="bad">Bajas: {t.injured.map((x) => `${shortName(x.name)} (${x.games})`).join(', ')}</div>}
      </div>
    </section>
  );
}

type Report = NonNullable<ReturnType<typeof SC.scoutRival>>;
function TipList({ title, tips, onApply, empty, cls }: { title: string; tips: SC.Tip[]; onApply: (a: { text: string; advice: SC.Advice }) => void; empty: string; cls: string }) {
  return (
    <div className={`tips ${cls}`}>
      <h4>{title}</h4>
      {tips.length === 0 ? <p className="muted small">{empty}</p> : (
        <ul className="plain advice">
          {tips.map((t, i) => (
            <li key={i}>
              <span>{t.why ? <><b>{t.text}</b><small className="why">{t.why}</small></> : t.text}</span>
              {t.advice && <button className="sec" onClick={() => onApply({ text: t.text, advice: t.advice! })}>Aplicar</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
/** Informe del ayudante sobre el rival, con un botón para aplicar cada consejo a tus tácticas. */
export function RivalReport({ gameId, nav, onApplied }: { gameId: number; nav: Nav; onApplied?: (t: Tactics) => void }) {
  const { data, reload } = useData<Report | null>('scoutRival', { gameId }, [gameId]);
  // v0.16: lo aplicado deja de salir (se vuelve a calcular con tu táctica nueva) y se puede deshacer.
  const [undo, setUndo] = useState<{ t: Tactics; text: string } | null>(null);
  if (!data) return null;
  const apply = async (a: { text: string; advice: SC.Advice }) => {
    const before = await call<Tactics>('tactics', { clubId: undefined });
    const t = await call<Tactics>('applyAdvice', { advice: a.advice });
    setUndo({ t: before, text: a.text });
    onApplied?.(t);
    reload();
  };
  const revert = async () => {
    if (!undo) return;
    const t = await call<Tactics>('setTactics', { clubId: undefined, tactics: undo.t });
    setUndo(null);
    onApplied?.(t);
    reload();
  };
  return (
    <section className="report">
      <h3>Informe del ayudante: {data.oppName}</h3>
      <div className="kv small">
        <span>Ataque</span><b>{data.offense}</b>
        <span>Ritmo</span><b>{data.pace === 'rapido' ? 'Rápido' : data.pace === 'lento' ? 'Lento' : 'Normal'}</b>
        <span>Triples</span><b>{data.three === null ? '—' : `${Math.round(data.three * 100)} % de sus tiros`}{data.leagueThree !== null && <span className="muted"> (liga {Math.round(data.leagueThree * 100)} %)</span>}{data.threePct !== null && <> · acierto {Math.round(data.threePct * 100)} %{data.leagueThreePct !== null && <span className="muted"> (liga {Math.round(data.leagueThreePct * 100)} %)</span>}</>}</b>
      </div>
      <p className="tap" onClick={() => nav.player(data.danger.id)}>
        Su peligro: <b>{data.danger.name}</b> <span className="muted">{data.danger.pos} · {data.danger.archetype}{data.danger.ppg !== null ? ` · ${f1(data.danger.ppg)} puntos por partido` : ''}</span> ›
      </p>
      <TipList title="Qué haría yo" cls="" tips={data.advice} onApply={(a) => void apply(a)} empty={data.defAuto ? `Nada más. La defensa ya va según el rival: ${data.defPlan.text}.${data.atkAuto ? ' El ataque lo lleva tu segundo.' : ''}` : data.atkAuto ? 'Nada más. El ataque lo lleva tu segundo.' : 'Nada: tu plan ya encaja con este rival.'} />
      <TipList title="Cómo hacerles daño" cls="hurt" tips={data.hurt} onApply={(a) => void apply(a)} empty="Sin puntos flojos claros: jugad a lo vuestro." />
      <TipList title="Cómo os harán daño" cls="risk" tips={data.risk} onApply={(a) => void apply(a)} empty="Nada en lo que destaquen sobre la liga." />
      {undo && <p className="small">✓ Aplicado: {undo.text} <button className="link" onClick={() => void revert()}>Deshacer</button></p>}
      <p className="muted small">Lo que apliques vale solo para el próximo partido; después vuelve tu táctica de siempre.</p>
    </section>
  );
}

export function PreviewView({ gameId, nav, onApplied }: { gameId?: number; nav: Nav; onApplied?: (t: Tactics) => void }) {
  const { data, error } = useData<PreviewData | null>('preview', { gameId }, [gameId]);
  if (data === null) return error ? <Loading error={error} /> : <p className="muted">No hay partido próximo.</p>;
  if (!data) return <Loading error={error} />;
  const { home, away } = data;
  const better = (row: (typeof ROWS)[number], a: number | null, b: number | null) =>
    a === null || b === null || a === b ? 0 : (row.better === 'high' ? a > b : a < b) ? 1 : -1;
  return (
    <div className="preview">
      <section className="hero">
        <div className="muted small">{data.compName} · día {data.game.day}</div>
        <h2>{home.club.short} vs {away.club.short}</h2>
        {data.h2h.length > 0 && (
          <p className="small">Esta temporada: {data.h2h.map((h) => `${h.home_id === home.club.id ? home.club.short : away.club.short} ${h.home_pts}-${h.away_pts}`).join(' · ')}</p>
        )}
      </section>
      {data.userSide !== null && data.rivalPlan.length > 0 && <p className="small">El rival contra ti: {data.rivalPlan.join('; ')}.</p>}
      {data.userSide !== null && <RivalReport gameId={data.game.id} nav={nav} onApplied={onApplied} />}
      <section>
        <h3>Quintetos iniciales (probables)</h3>
        <div className="tbl">
          <table>
            <thead><tr><th className="l">Puesto</th><th className="l">{home.club.short}</th><th className="l">{away.club.short}</th></tr></thead>
            <tbody>
              {(['PG', 'SG', 'SF', 'PF', 'C'] as const).map((pos, k) => (
                <tr key={pos}>
                  <td className="l">{pos}</td>
                  {[home.five[k], away.five[k]].map((p, j) => <td key={j} className="l tap" onClick={() => p && nav.player(p.id)}>{p ? <>{shortName(p.name)} <small className="muted">{p.ovr}</small></> : '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">Tus titulares fijos si los has elegido; en el resto de puestos, el que mejor rinde ahí (sin lesionados).</p>
      </section>
      <section>
        <h3>Cara a cara</h3>
        <div className="tbl">
          <table>
            <thead><tr><th className="l">Estadística</th><th>{home.club.short}</th><th>{away.club.short}</th><th>Liga</th></tr></thead>
            <tbody>
              {ROWS.map((r) => {
                const a = home.stats?.[r.key] ?? null;
                const b = away.stats?.[r.key] ?? null;
                const w = better(r, a, b);
                return (
                  <tr key={r.key}>
                    <td className="l" title={r.hint}>{r.label}</td>
                    <td className={w > 0 ? 'good b' : ''}>{r.fmt(a)}</td>
                    <td className={w < 0 ? 'good b' : ''}>{r.fmt(b)}</td>
                    <td className="muted">{r.lg ? r.fmt(home.league[r.lg]) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Toda la temporada en su competición principal. En verde, quién está mejor en cada cosa.</p>
      </section>
      <TeamCard t={home} nav={nav} />
      <TeamCard t={away} nav={nav} />
    </div>
  );
}
