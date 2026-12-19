/**
 * v0.13: rotación (sustituye a «Quinteto» y al panel de minutos). Tres partes:
 *  1. Quinteto titular (o automático).
 *  2. Papel de cada jugador (estrella, titular, sexto hombre, rotación, especialista, pocos minutos, no juega o
 *     automático), con los minutos que le saldrían. v0.14: en automático el entrenador reparte según el valor de
 *     cada uno (media, forma, impacto y cansancio) y las necesidades de cada puesto; cada fila explica por qué.
 *     Desde aquí se puede hablar con el jugador sobre su papel.
 *  3. Opcional: minutos a mano por puesto, como un cuadro de profundidad (cada puesto suma 40).
 */
import { useEffect, useMemo, useState } from 'react';
import type * as Q from '../core/queries';
import { ROLES, type Role, type RotPlan, TALKS, type TalkKind, formLabel, orderRotation, planRotation } from '../core/rotation';
import { POSITIONS, type Pos } from '../core/attributes';
import { call } from '../db/client';
import { Loading, type Nav, Toast, f1, shortName, useData } from './kit';

type Row = ReturnType<typeof Q.lineup>[number];
type PosMins = Partial<Record<Pos, number>>;
const sumPM = (m: PosMins | null | undefined) => (m ? Object.values(m).reduce((a, v) => a + (v ?? 0), 0) : 0);
const SLOT_LABEL = ['Base', 'Escolta', 'Alero', 'Ala-pívot', 'Pívot'];
const ROLE_ORDER: Role[] = ['rot', 'estrella', 'titular', 'sexto', 'rotacion', 'espec', 'poco', 'fuera'];

/**
 * Plan del entrenador con los papeles (la misma regla que el motor, rotation.ts): los 12 convocados (sin lesionados;
 * primero los titulares elegidos, los «no juega» al final) y reparto de los 200 minutos por valor y por puesto.
 */
export function planMinutes(rows: Row[], roles: Record<number, Role>, starters: (number | null)[] = []): Map<number, RotPlan> {
  const pri = (r: Row) => ((roles[r.id] ?? 'rot') === 'fuera' ? 0 : 100) + (starters.includes(r.id) ? 50 : 0) + r.ovr / 10;
  const pool = rows.filter((r) => !r.injury).sort((a, b) => pri(b) - pri(a)).slice(0, 12);
  return planRotation(pool.map((r) => ({
    id: r.id, atPos: r.atPos, nat: r.nat, form: r.form, impact: r.impact, fatigue: r.fatigue, sta: r.sta,
    role: roles[r.id] && roles[r.id] !== 'rot' ? roles[r.id] : undefined,
  })));
}

const sgn = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1).replace('.', ',')}`;
export function FormChip({ form }: { form: number }) {
  if (Math.abs(form) < 2) return null;
  return <span className={`fchip ${form > 0 ? 'up' : 'down'}`} title={`Forma ${sgn(form)}`}>{form > 0 ? '▲' : '▼'} {formLabel(form)}</span>;
}

/** Charla con un jugador: explicarle su papel, darle confianza o exigirle más. */
export function TalkPanel({ id, name, wait, onDone }: { id: number; name: string; wait: number; onDone: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (kind: TalkKind) => {
    setBusy(true);
    try {
      const r = await call<{ ok: boolean; message: string }>('talk', { id, kind });
      setMsg({ ok: r.ok, text: r.message });
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="talk">
      <div className="small muted">Hablar con {shortName(name)}{wait > 0 ? ` · podrás volver a hablar con él en ${wait} ${wait === 1 ? 'día' : 'días'}` : ''}</div>
      <div className="row tight">
        {(Object.keys(TALKS) as TalkKind[]).map((k) => (
          <button key={k} className="sec small" disabled={busy || wait > 0} title={TALKS[k].hint} onClick={() => void go(k)}>{TALKS[k].label}</button>
        ))}
      </div>
      {msg && <p className={`small ${msg.ok ? 'good' : 'warn'}`}>{msg.text}</p>}
    </div>
  );
}

export function RotationEditor({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data, error, reload } = useData<Row[]>('lineup', { clubId }, [clubId]);
  const [starters, setStarters] = useState<(number | null)[]>([null, null, null, null, null]);
  const [roles, setRoles] = useState<Record<number, Role>>({});
  const [mins, setMins] = useState<Record<number, PosMins | null>>({});
  const [manual, setManual] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!data) return;
    const st: (number | null)[] = [null, null, null, null, null];
    for (const p of data) if (p.slot !== null) st[p.slot] = p.id;
    setStarters(st);
    setRoles(Object.fromEntries(data.map((p) => [p.id, (p.role in ROLES ? p.role : 'rot') as Role])));
    const m = Object.fromEntries(data.map((p) => [p.id, p.targetPos ?? (p.target === null ? null : { [p.pos1]: p.target })])) as Record<number, PosMins | null>;
    setMins(m);
    setManual(Object.values(m).some((x) => x));
    setDirty(false);
  }, [data]);
  const plan = useMemo(() => (data ? planMinutes(data, roles, starters) : new Map<number, RotPlan>()), [data, roles, starters]);
  const [open, setOpen] = useState<number | null>(null);
  if (!data) return <Loading error={error} />;
  const byId = new Map(data.map((p) => [p.id, p]));
  const touch = () => { setDirty(true); setMsg(null); };

  // Quinteto automático: los mejores por puesto (como el motor), respetando los fijados.
  const autoFive = (() => {
    const taken = new Set<number>(starters.filter((x): x is number => x !== null));
    const out: (number | null)[] = [...starters];
    const pairs: { id: number; slot: number; v: number }[] = [];
    for (const p of data) if (!p.injury && !taken.has(p.id) && roles[p.id] !== 'fuera') p.pick.forEach((v, slot) => out[slot] === null && pairs.push({ id: p.id, slot, v: v + 0.35 * ((plan.get(p.id)?.min ?? 0) - 20) + Math.max(-2.5, Math.min(2.5, 0.5 * (p.unit ?? 0))) }));
    pairs.sort((a, b) => b.v - a.v);
    for (const pr of pairs) if (out[pr.slot] === null && !taken.has(pr.id)) { out[pr.slot] = pr.id; taken.add(pr.id); }
    return out;
  })();

  const save = async () => {
    setErr(null);
    try {
      await call('setLineup', { clubId, starters, roles, shoot: Object.fromEntries(data.map((p) => [p.id, p.shoot])), posMinutes: manual ? mins : Object.fromEntries(data.map((p) => [p.id, null])) });
      setMsg('Rotación guardada. Se aplica desde el próximo partido.');
      setDirty(false);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  // ── Cuadro de profundidad (minutos a mano) ──
  const perPos = POSITIONS.map((pos) => data.reduce((a, p) => a + (mins[p.id]?.[pos] ?? 0), 0));
  const setPM = (id: number, pos: Pos, v: number) => {
    const cur = { ...(mins[id] ?? {}) };
    const others = sumPM(cur) - (cur[pos] ?? 0);
    const nv = Math.max(0, Math.min(40, 40 - others, v));
    if (nv <= 0) delete cur[pos]; else cur[pos] = nv;
    setMins({ ...mins, [id]: Object.keys(cur).length ? cur : null });
    touch();
  };
  /** Rellena el cuadro con los minutos previstos por los papeles: primero en su puesto, luego en el secundario. */
  const fromRoles = () => {
    const out: Record<number, PosMins | null> = Object.fromEntries(data.map((p) => [p.id, null]));
    const need = POSITIONS.map(() => 40);
    const left = new Map([...plan].map(([id, m]) => [id, Math.round(m.min)]));
    const give = (p: Row, k: number) => {
      const g = Math.min(need[k]!, left.get(p.id) ?? 0);
      if (g <= 0) return;
      out[p.id] = { ...(out[p.id] ?? {}), [POSITIONS[k]!]: ((out[p.id]?.[POSITIONS[k]!] ?? 0) + g) };
      need[k]! -= g;
      left.set(p.id, (left.get(p.id) ?? 0) - g);
    };
    const order = [...data].sort((a, b) => (plan.get(b.id)?.min ?? 0) - (plan.get(a.id)?.min ?? 0));
    POSITIONS.forEach((pos, k) => order.filter((p) => p.pos1 === pos).forEach((p) => give(p, k)));
    POSITIONS.forEach((pos, k) => order.filter((p) => p.pos2 === pos).forEach((p) => give(p, k)));
    POSITIONS.forEach((_, k) => order.filter((p) => p.atPos[k]! >= p.atPos[POSITIONS.indexOf(p.pos1)]! - 6).forEach((p) => give(p, k)));
    setMins(out);
    touch();
  };

  const ordered = orderRotation(data, autoFive, (id) => plan.get(id)?.min ?? 0);
  const planTotal = [...plan.values()].reduce((a, b) => a + b.min, 0);

  return (
    <div className="rot">
      <Toast text={msg} />
      {err && <p className="error">{err}</p>}

      <section>
        <h3>Quinteto titular</h3>
        <div className="five">
          {starters.map((id, slot) => {
            const p = byId.get((id ?? autoFive[slot]) as number);
            return (
              <label key={slot} className="fiverow">
                <span className="fpos"><b>{POSITIONS[slot]}</b><small>{SLOT_LABEL[slot]}</small></span>
                <select value={id ?? ''} onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : null;
                  const prev = starters[slot] ?? null;
                  setStarters(starters.map((x, i) => (i === slot ? v : x === v ? prev : x)));
                  touch();
                }}>
                  <option value="">Automático{id === null && p ? ` (${shortName(p.name)})` : ''}</option>
                  {[...data].sort((a, b) => Number(a.injury) - Number(b.injury) || b.atPos[slot]! - a.atPos[slot]!).map((r) => (
                    <option key={r.id} value={r.id}>{r.atPos[slot]} · {shortName(r.name)} · {r.pos1}{r.pos2 ? `/${r.pos2}` : ''}{r.injury ? ' · lesionado' : ''}</option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
        <p className="muted small">El número es su media en ese puesto. Si eliges a uno que ya estaba en otro hueco, se intercambian.</p>
      </section>

      <section>
        <h3>Papeles y minutos</h3>
        <ul className="plain rolelist">
          {ordered.map((p) => {
            const r = roles[p.id] ?? 'rot';
            const pl = plan.get(p.id);
            const m = manual && mins[p.id] ? sumPM(mins[p.id]) : pl?.min ?? 0;
            const isOpen = open === p.id;
            return (
              <li key={p.id} className={`${p.injury ? 'inj' : ''} ${isOpen ? 'open' : ''}`}>
                <span className="rn tap" onClick={() => nav.player(p.id)}>
                  <b>{shortName(p.name)}</b>{(starters.includes(p.id) || (autoFive.includes(p.id) && !starters.includes(p.id))) && <span className="pill">{starters.includes(p.id) ? 'Titular' : 'Titular (auto)'}</span>}
                  <small className="muted">{p.pos1}{p.pos2 ? `/${p.pos2}` : ''} · {p.ovr}{p.injury ? ' · lesionado' : ''}{p.min !== null ? ` · ${f1(p.min)} min/partido` : ''}</small>
                  <span className="rchips"><FormChip form={p.form} />{p.fatigue > 0.25 && <span className="fchip down">Cansado</span>}{p.acceptMin !== null && <span className="fchip">Acepta ~{Math.round(p.acceptMin)}′</span>}</span>
                </span>
                <select aria-label={`Papel de ${p.name}`} value={r} onChange={(e) => { setRoles({ ...roles, [p.id]: e.target.value as Role }); touch(); }}>
                  {ROLE_ORDER.map((k) => <option key={k} value={k}>{ROLES[k].label}</option>)}
                </select>
                <button className="link rmin" aria-label={`Por qué ${p.name} juega estos minutos`} onClick={() => setOpen(isOpen ? null : p.id)}>{p.injury || !pl ? '—' : `${Math.round(m)}′`} <small>{isOpen ? '▴' : '▾'}</small></button>
                {isOpen && pl && (
                  <div className="why">
                    <div className="wparts">
                      <span>Nivel <b>{Math.round(pl.parts.quality)}</b></span>
                      <span className={pl.parts.form > 0.05 ? 'good' : pl.parts.form < -0.05 ? 'warn' : 'muted'}>Forma <b>{sgn(pl.parts.form)}</b></span>
                      <span className={pl.parts.impact > 0.05 ? 'good' : pl.parts.impact < -0.05 ? 'warn' : 'muted'}>Impacto <b>{sgn(pl.parts.impact)}</b></span>
                      <span className={pl.parts.fatigue < -0.05 ? 'warn' : 'muted'}>Cansancio <b>{sgn(pl.parts.fatigue)}</b></span>
                      <span>= <b>{Math.round(pl.value)}</b></span>
                    </div>
                    <div className="small muted">
                      {pl.explicit ? `Papel elegido: ${ROLES[r].label.toLowerCase()}.` : 'Automático: el entrenador le da minutos mientras aporte más que el siguiente.'}
                      {' '}Por puesto: {POSITIONS.map((pos, k) => (pl.byPos[k]! >= 0.5 ? `${pos} ${Math.round(pl.byPos[k]!)}` : null)).filter(Boolean).join(' · ') || 'ninguno'}.
                      {' '}Aguanta unos {Math.round(pl.cap)}′ (resistencia {p.sta}).
                      {p.pm40 !== null && ` ±/40 esta temporada: ${p.pm40 > 0 ? '+' : ''}${Math.round(p.pm40)}.`}
                    </div>
                    {p.mood && <div className="small">Moral {p.morale} · <span className="muted">{p.mood}</span></div>}
                    <TalkPanel id={p.id} name={p.name} wait={p.talkIn} onDone={() => { if (!dirty) reload(); }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="muted small">
          Previsto: {Math.round(planTotal)} de 200 minutos. En «Automático» el entrenador da minutos según el valor de cada uno en cada puesto:
          su nivel, su forma en los últimos partidos, cuánto mejora al equipo (±) y su cansancio; cada puesto necesita sus 40 minutos y cada
          minuto de más cansa. Quien está mal pierde minutos y quien está en racha los gana. Los papeles fijan un objetivo (estrella ~32,
          titular ~27, sexto hombre ~23, rotación ~17, especialista ~10, pocos minutos ~4). Toca los minutos para ver por qué y para hablar con él:
          si le explicas su papel y lo acepta, no se quejará por jugar menos.
        </p>
      </section>

      <PosMinutes clubId={clubId} nav={nav} />
      <section>
        <h3>Minutos a mano por puesto <small className="muted">(opcional)</small></h3>
        <label className="row tight"><input type="checkbox" checked={manual} onChange={(e) => { setManual(e.target.checked); if (e.target.checked && !Object.values(mins).some((x) => x)) fromRoles(); touch(); }} /> Fijar los minutos de cada puesto</label>
        {manual && (
          <>
            <div className="depth">
              {POSITIONS.map((pos, k) => {
                const who = data.filter((p) => (mins[p.id]?.[pos] ?? 0) > 0).sort((a, b) => (mins[b.id]?.[pos] ?? 0) - (mins[a.id]?.[pos] ?? 0));
                const rest = data.filter((p) => !(mins[p.id]?.[pos]) && !p.injury).sort((a, b) => b.atPos[k]! - a.atPos[k]!);
                return (
                  <div key={pos} className="dpos">
                    <div className={`dhead ${perPos[k] === 40 ? 'ok' : 'warnbox'}`}><b>{pos}</b> <span>{perPos[k]}/40</span></div>
                    {who.map((p, i) => (
                      <div key={p.id} className="drow">
                        <span className="dn">{i === 0 ? '1º' : i === 1 ? '2º' : `${i + 1}º`} {shortName(p.name)} <small className="muted">{p.atPos[k]}</small></span>
                        <span className="stepper">
                          <button className="sec" aria-label={`Menos minutos de ${pos} a ${p.name}`} onClick={() => setPM(p.id, pos, (mins[p.id]?.[pos] ?? 0) - 1)}>−</button>
                          <b>{mins[p.id]?.[pos] ?? 0}</b>
                          <button className="sec" aria-label={`Más minutos de ${pos} a ${p.name}`} onClick={() => setPM(p.id, pos, (mins[p.id]?.[pos] ?? 0) + 1)}>+</button>
                        </span>
                      </div>
                    ))}
                    {rest.length > 0 && (
                      <select className="dadd" value="" onChange={(e) => e.target.value && setPM(Number(e.target.value), pos, Math.max(2, Math.min(10, 40 - perPos[k]!)))}>
                        <option value="">+ Añadir a {pos}</option>
                        {rest.map((p) => <option key={p.id} value={p.id}>{p.atPos[k]} · {shortName(p.name)} ({p.pos1}) · lleva {sumPM(mins[p.id])}′</option>)}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="row">
              <button className="sec" onClick={fromRoles}>Rellenar según los papeles</button>
            </div>
            <p className="muted small">Cada puesto suma 40. El número junto al nombre es su media en ese puesto. El entrenador cumple los minutos con un margen de 2-4 (faltas, lesiones y prórrogas mandan).</p>
          </>
        )}
      </section>

      <div className="savebar">
        <button disabled={!dirty} onClick={() => void save()}>{dirty ? 'Guardar rotación' : 'Guardado'}</button>
        <button className="sec" onClick={() => { setStarters([null, null, null, null, null]); setRoles(Object.fromEntries(data.map((p) => [p.id, 'rot' as Role]))); setManual(false); touch(); }}>Todo automático</button>
      </div>
    </div>
  );
}

type PM = { id: number; name: string; pos1: string; min: number; pct: number[] }[];
/** v0.27: dónde han jugado sus minutos esta temporada. */
function PosMinutes({ clubId, nav }: { clubId: number; nav: Nav }) {
  const { data } = useData<PM>('posMinutes', { clubId }, [clubId]);
  if (!data?.length) return null;
  return (
    <section>
      <h3>Minutos por puesto esta temporada</h3>
      <div className="tbl">
        <table>
          <thead><tr><th className="l">Jugador</th><th>Min</th><th className="l">Puestos</th></tr></thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.id} className="tap" onClick={() => nav.player(r.id)}>
                <td className="l">{shortName(r.name)}</td><td>{r.min}</td>
                <td className="l">{r.pct.map((x, i) => [POSITIONS[i]!, x] as const).filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).map(([p, x]) => `${p} ${x} %`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Min: minutos totales. Desde la versión 0.27, en todos los partidos con el motor completo.</p>
    </section>
  );
}
