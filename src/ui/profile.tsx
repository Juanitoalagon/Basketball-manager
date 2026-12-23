/**
 * v0.34: ficha del jugador. Perfil en seis bloques con nota, puntos fuertes y flojos en una frase, y el detalle de cada
 * bloque al tocarlo. También los parecidos históricos de la NBA.
 */
import { useState } from 'react';
import type { AttrKey, Attrs } from '../core/attributes';
import { ATTRS } from '../core/attributes';
import type { BlockKey, ProfileView } from '../core/profile';
import type { HistView, Similar } from '../core/similar';
import { Loading, Tag, useData, useSticky } from './kit';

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

export interface Extra { block: BlockKey; label: string; value: number; title: string }

export function ProfileBlocks({ id, attrs, prev, extra }: { id: number; attrs: Attrs; prev: Attrs | null; extra: Extra[] }) {
  const { data, error } = useData<ProfileView | null>('profile', { id }, [id]);
  const [all, setAll] = useSticky<boolean>('profile.all', false);
  const [open, setOpen] = useState<BlockKey | null>(null);
  if (!data) return <Loading error={error} />;
  const row = (key: string, label: string, v: number, d: number, pct: number | null, title?: string) => (
    <div key={key} className="attr pct" title={title}>
      <span className="an">{label}</span>
      <span className="ab"><span className={cls(v)} style={{ width: `${v}%` }} /></span>
      <span className="av">{v}{d ? <small className={d > 0 ? 'good' : 'bad'}> {d > 0 ? '+' : ''}{d}</small> : null}</span>
      <small className="muted ap">{pct === null ? '' : `${pct} %`}</small>
    </div>
  );
  return (
    <section>
      <p className="pfit">{data.text}</p>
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
                  {IN[b.key].map((k) => row(k, LABEL[k], attrs[k], prev ? attrs[k] - prev[k] : 0, data.pct[k], data.strong.includes(k) ? 'Punto fuerte' : data.weak.includes(k) ? 'Punto flojo' : undefined))}
                  {extra.filter((x) => x.block === b.key).map((x) => row(x.label, x.label, x.value, 0, null, x.title))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button className="link" onClick={() => { setAll(!all); setOpen(null); }}>{all ? 'Cerrar todos' : 'Abrir todos'}</button>
      <p className="muted small">Escala 1-99. El % es a cuántos supera entre {data.versus}. El número en verde o rojo es lo que ha cambiado desde la temporada pasada.</p>
    </section>
  );
}

const n1 = (x: number) => x.toFixed(1).replace('.', ',');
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
