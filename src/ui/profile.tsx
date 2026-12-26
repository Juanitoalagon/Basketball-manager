/**
 * v0.34: ficha del jugador. Perfil en seis bloques con nota, puntos fuertes y flojos en una frase, y el detalle de cada
 * bloque al tocarlo. También los parecidos históricos de la NBA.
 */
import { useState } from 'react';
import type { AttrKey, Attrs } from '../core/attributes';
import { ATTRS } from '../core/attributes';
import type { BlockKey, ProfileView } from '../core/profile';
import type { HistView, Similar } from '../core/similar';
import type { playerImpact, ratingWhy } from '../core/queries';
import { CupoTag, Loading, type Nav, Tabs, Tag, seasonLabel, shortName, useData, useSticky } from './kit';
import type { AttrTopRow } from '../core/profile';

type PlayerImpact = ReturnType<typeof playerImpact>;
type Why = ReturnType<typeof ratingWhy>;

const LABEL = Object.fromEntries(ATTRS.map((a) => [a.key, a.label])) as Record<AttrKey, string>;
const cls = (v: number) => (v >= 80 ? 'a4' : v >= 65 ? 'a3' : v >= 50 ? 'a2' : v >= 35 ? 'a1' : 'a0');
/** Atributos de cada bloque (los mismos que en core/profile.ts, que no se carga aquí por no traer la base de datos). */
const IN: Record<BlockKey, AttrKey[]> = {
  tiro: ['sht3', 'sht2', 'ft', 'offb'],
  crea: ['hdl', 'pas', 'vis', 'drive', 'cre'],
  dentro: ['fin', 'post', 'oreb', 'dreb'],
  def: ['perd', 'pnr', 'hlpd', 'stl', 'ant', 'intd', 'blk', 'intim'],
  fis: ['str', 'spd', 'agi', 'jmp', 'sta'],
  men: ['iq', 'exp', 'cons', 'clutch', 'disc', 'lead'],
};

/** Las seis notas en una tira (resumen de la ficha). */
export function ProfileStrip({ id, onOpen }: { id: number; onOpen: () => void }) {
  const { data } = useData<ProfileView | null>('profile', { id }, [id]);
  if (!data) return null;
  return (
    <section className="pstrip">
      <button className="grades" onClick={onOpen} aria-label="Ver atributos">
        {data.blocks.map((b) => <span key={b.key}><b className={`gr ${cls(b.score)}`}>{b.grade}</b><small>{b.label}</small></span>)}
      </button>
      <p className="small">{data.text} <span className="muted">Frente a {data.versus}.</span></p>
    </section>
  );
}

/** v0.38: quiénes son los mejores en un atributo; se abre debajo al tocarlo. */
function AttrTop({ k, id, nav }: { k: AttrKey; id: number; nav: Nav }) {
  const [scope, setScope] = useSticky<'mundo' | 'puesto' | 'liga'>('attr.scope', 'mundo');
  const [n, setN] = useState(10);
  const { data, error } = useData<{ rows: AttrTopRow[]; me: AttrTopRow | null; total: number; label: string }>('attrTop', { key: k, from: id, scope }, [k, id, scope]);
  const line = (r: AttrTopRow) => (
    <li key={r.id} className={r.id === id ? 'me' : ''}>
      <button onClick={() => r.id !== id && nav.player(r.id)}>
        <b className="rk">{r.rank}.º</b>
        <span className="nm"><b>{shortName(r.name)}</b> <CupoTag nationality={r.nationality} /><small className="muted">{r.pos1} · {r.age} años · media {r.ovr} · {r.club ?? 'Libre'}</small></span>
        <b className={`av ${cls(r.v)}`}>{r.v}</b>
      </button>
    </li>
  );
  return (
    <div className="atop">
      <Tabs<'mundo' | 'puesto' | 'liga'> small value={scope} onChange={(s) => { setScope(s); setN(10); }} options={[['mundo', 'Mundo'], ['puesto', 'Su puesto'], ['liga', 'Su liga']]} />
      {!data ? <Loading error={error} /> : (
        <>
          <ol className="plain">{data.rows.slice(0, n).map(line)}{(() => { const at = data.rows.findIndex((r) => r.id === id); const own = data.me ?? (at >= n ? data.rows[at]! : null); return own ? <>{<li className="gap muted">…</li>}{line(own)}</> : null; })()}</ol>
          {n < data.rows.length && <button className="link" onClick={() => setN(n < 25 ? 25 : 50)}>Ver {n < 25 ? 25 : 50}</button>}
          <span className="muted small"> De {data.total.toLocaleString('es-ES')} jugadores. Con el mismo número, comparten puesto.</span>
        </>
      )}
    </div>
  );
}

export interface Extra { block: BlockKey; label: string; value: number; title: string }

export function ProfileBlocks({ id, attrs, prev, extra, nav }: { id: number; attrs: Attrs; prev: Attrs | null; extra: Extra[]; nav: Nav }) {
  const { data, error } = useData<ProfileView | null>('profile', { id }, [id]);
  const [all, setAll] = useSticky<boolean>('profile.all', false);
  const [open, setOpen] = useState<BlockKey | null>(null);
  const [top, setTop] = useState<AttrKey | null>(null);
  if (!data) return <Loading error={error} />;
  const row = (key: string, label: string, v: number, d: number, pct: number | null, title?: string, rank?: number, tap?: AttrKey) => (
    <div key={key} className={`attr pct ${tap ? 'tap' : ''}`} title={title} role={tap ? 'button' : undefined} aria-expanded={tap ? top === tap : undefined} onClick={tap ? () => setTop(top === tap ? null : tap) : undefined}>
      <span className="an">{label}</span>
      <span className="ab"><span className={cls(v)} style={{ width: `${v}%` }} /></span>
      <span className="av">{v}{d ? <small className={d > 0 ? 'good' : 'bad'}> {d > 0 ? '+' : ''}{d}</small> : null}</span>
      {/* v0.36: en la misma línea: su puesto en el mundo si está entre los 50 mejores; si no, a cuántos supera. */}
      {rank !== undefined ? <small className="ap wr" title={rank === 1 ? 'El mejor del mundo' : `${rank}.º del mundo`}>{rank}.º</small> : <small className="muted ap">{pct === null ? '' : `${pct} %`}</small>}
    </div>
  );
  return (
    <section>
      <p className="pfit">{data.text}</p>
      <p className="small muted">Forma de jugar que mejor le sienta: <b>{data.role}</b>.{data.real ? ' Triple, libres, rebote, pase, robos, tapones y anotación parten de sus estadísticas reales de 2026-27.' : ''}</p>
      <div className="pblocks">
        {data.blocks.map((b) => {
          const on = all || open === b.key;
          return (
            <div key={b.key} className={on ? 'on' : ''}>
              <button className="pb" aria-expanded={on} onClick={() => { if (all) { setAll(false); setOpen(b.key); } else setOpen(on ? null : b.key); }}>
                <b className={`gr ${cls(b.score)}`}>{b.grade}</b>
                <span className="pbt"><b>{b.label}</b><small className="muted">{b.hint}</small></span>
                <span className="pbv"><b>{b.score}</b><small className="muted">mejor que el {b.pct} %</small></span>
              </button>
              {on && (
                <div className="pbd">
                  {IN[b.key].map((k) => <div key={k}>{row(k, LABEL[k], attrs[k], prev ? attrs[k] - prev[k] : 0, data.pct[k], data.strong.includes(k) ? 'Punto fuerte' : data.weak.includes(k) ? 'Punto flojo' : undefined, data.world[k], k)}{top === k && <AttrTop k={k} id={id} nav={nav} />}</div>)}
                  {extra.filter((x) => x.block === b.key).map((x) => row(x.label, x.label, x.value, 0, null, x.title))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button className="link" onClick={() => { setAll(!all); setOpen(null); }}>{all ? 'Cerrar todos' : 'Abrir todos'}</button>
      <p className="muted small">Escala 1-99 mundial: el 99 es el mejor de los {data.total.toLocaleString('es-ES')} profesionales de la partida en ese aspecto, y desde 90 quedan solo los mejores. Un número con º es su puesto en el mundo. Toca un atributo para ver quiénes son los mejores. El % es a cuántos supera entre {data.versus}. El número en verde o rojo es lo que ha cambiado desde la temporada pasada.</p>
    </section>
  );
}

const n1 = (x: number) => x.toFixed(1).replace('.', ',');
const sg = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${n1(Math.abs(x))}`;
/** v0.35: lo que aporta de verdad, comparado con los que juegan en su liga. */
export function ImpactCard({ id }: { id: number }) {
  const { data } = useData<PlayerImpact>('playerImpact', { id }, [id]);
  if (!data) return null;
  const tone = (p: number) => (p >= 80 ? 'a4' : p >= 60 ? 'a3' : p >= 40 ? 'a2' : p >= 20 ? 'a1' : 'a0');
  return (
    <section className="impact">
      <h3>Lo que aporta</h3>
      {data.rows.map((r) => (
        <div key={r.key} className={`imp-r ${r.key}`}><span>{r.label}</span><span className="ab">{r.pct !== null && <span className={tone(r.pct)} style={{ width: `${Math.max(3, r.pct)}%` }} />}</span><b>{r.v === null ? '—' : sg(r.v)}</b><small className="muted">{r.pct === null ? 'pocos tiros' : `${r.pct} %`}</small></div>
      ))}
      <p className="muted small">{data.few ? 'Aún ha jugado poco: tómalo con cuidado. ' : ''}El impacto son puntos por 100 posesiones frente a un jugador medio de {data.comp} ({seasonLabel(data.season)}); el tiro, puntos por 100 tiros por encima de lo que mete la liga desde sus mismas zonas. El % es a cuántos supera de los {data.n} que juegan 15 minutos o más.</p>
    </section>
  );
}
const WHY: Record<string, [string, string]> = {
  forma: ['Por cómo ha jugado', 'Por cómo ha jugado'], entreno: ['Entrenando con el grupo', 'Entrenando con el grupo'], plan: ['Plan individual', 'Plan individual'], crece: ['Ha madurado', 'Verano flojo'], edad: ['La edad', 'La edad'], asienta: ['Al acabar la temporada', 'Al acabar la temporada'], explota: ['Explosión tardía', 'Explosión tardía'],
};
/** v0.35: los motivos de cada cambio de su media. */
export function WhyCard({ id }: { id: number }) {
  const { data } = useData<Why>('ratingWhy', { id }, [id]);
  if (!data) return null;
  const seasons = [...new Set(data.map((r) => r.season))];
  return (
    <section>
      <h3>Por qué cambia su media</h3>
      {!data.length && <p className="muted">Sin cambios anotados todavía. Desde la versión 0.35, aquí sale cada subida o bajada con su motivo.</p>}
      {seasons.map((s) => { const xs = data.filter((r) => r.season === s); const t = xs.reduce((a, r) => a + r.delta, 0); return (
        <div key={s} className="why"><h4>{seasonLabel(s)} <span className={t > 0 ? 'good' : t < 0 ? 'bad' : 'muted'}>{t > 0 ? '+' : t < 0 ? '−' : ''}{Math.abs(t)}</span></h4>
          <ul className="plain">{xs.map((r, i) => <li key={i}><b className={r.delta > 0 ? 'good' : 'bad'}>{r.delta > 0 ? '+' : '−'}{Math.abs(r.delta)}</b><span>{(WHY[r.kind] ?? [r.kind, r.kind])[r.delta > 0 ? 0 : 1]}{r.detail ? <small className="muted">{r.detail}</small> : null}</span></li>)}</ul></div>); })}
      <p className="muted small">Entrenar con el grupo sube la media hasta los 28 años, si juega. Desde los 29 se mejora con un plan individual o jugando mejor de lo esperado.</p>
    </section>
  );
}
/** v0.34: a qué jugadores históricos de la NBA se parece, ahora y en su suelo y su techo. */
export function HistCard({ id }: { id: number }) {
  const { data } = useData<Similar | null>('similar', { id }, [id]);
  const [open, setOpen] = useState<string | null>(null);
  if (!data || (!data.now && !data.floor && !data.ceiling)) return null;
  const line = (label: string, v: HistView | null) => v && (
    <li key={label}>
      <button className="hl" aria-expanded={open === label} onClick={() => setOpen(open === label ? null : label)}>
        <span className="muted">{label} <b>{v.level}</b></span>
        <span><b>{v.like[0]!.name}</b> <small className="muted">{v.like[0]!.match} % de parecido</small></span>
      </button>
      {open === label && (
        <div className="hd small">
          <table className="tbl"><thead><tr><th>Jugador</th><th className="num">PTS</th><th className="num">REB</th><th className="num">AST</th><th className="num">Parecido</th></tr></thead>
            <tbody>{v.like.map((l) => <tr key={l.name}><td>{l.name} <small className="muted">{l.pos} · {(l.cm / 100).toFixed(2).replace('.', ',')} m · {l.from - 1}-{String(l.to).slice(2)}</small></td><td className="num">{n1(l.pts)}</td><td className="num">{n1(l.reb)}</td><td className="num">{n1(l.ast)}</td><td className="num">{l.match} %</td></tr>)}</tbody></table>
          {v.expect && <p>Con ese nivel y ese estilo, lo normal en la NBA serían unos {n1(v.expect.pts)} puntos, {n1(v.expect.reb)} rebotes y {n1(v.expect.ast)} asistencias (la media de los cinco).</p>}
        </div>
      )}
    </li>
  );
  const young = data.floor || data.ceiling;
  return (
    <section className="hist">
      <h3>{young ? 'Puede acabar como…' : 'Se parece a…'} <Tag kind="real" /></h3>
      <ul className="plain">{young ? [line('Ahora', data.now), line('Suelo', data.floor), line('Techo', data.ceiling)] : line('Ahora', data.now)}</ul>
      <p className="muted small">Históricos de la NBA, por estilo, altura, puesto y nivel. Sus números son reales, de sus tres mejores temporadas ({data.source}); el nivel y el parecido los calcula el juego.</p>
    </section>
  );
}
