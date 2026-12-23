/**
 * v0.13: rotación (sustituye a «Quinteto» y al panel de minutos). Tres partes:
 *  v0.33: una sola tabla (titulares, banquillo, minutos con − y +) y el reparto por puestos; el resto, al abrir cada fila.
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
  const rolesMins = (): Record<number, PosMins | null> => {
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
    // v0.33: lo que quede sin cubrir, para el que mejor lo haga y aún pueda jugar más.
    POSITIONS.forEach((pos, k) => {
      for (const p of [...order].filter((x) => !x.injury && roles[x.id] !== 'fuera').sort((a, b) => b.atPos[k]! - a.atPos[k]!)) {
        const g = Math.min(need[k]!, 40 - sumPM(out[p.id]));
        if (need[k]! <= 0) break;
        if (g <= 0 || p.atPos[k]! < p.ovr - 12) continue;
        out[p.id] = { ...(out[p.id] ?? {}), [pos]: (out[p.id]?.[pos] ?? 0) + g };
        need[k]! -= g;
      }
    });
    return out;
  };
  const fromRoles = () => { setMins(rolesMins()); touch(); };
  /**
   * v0.33: − y + de cada fila. Fija los minutos a mano (partiendo de los previstos) y pasa 2 minutos entre él y un
   * compañero del mismo puesto, para que cada puesto siga sumando 40.
   */
  const bump = (id: number, d: number) => {
    const m: Record<number, PosMins | null> = manual && Object.values(mins).some((x) => x) ? { ...mins } : rolesMins();
    const p = byId.get(id)!;
    const cur = m[id] ?? {};
    const at = (x: Row, k: number) => m[x.id]?.[POSITIONS[k]!] ?? 0;
    const slot = POSITIONS.map((_, k) => k).filter((k) => (d > 0 ? data.some((x) => x.id !== id && at(x, k) > 0) || POSITIONS.reduce((a, _p, q) => a + (q === k ? data.reduce((b, x) => b + at(x, k), 0) : 0), 0) < 40 : (cur[POSITIONS[k]!] ?? 0) > 0))
      .sort((a, b) => (cur[POSITIONS[b]!] ?? 0) - (cur[POSITIONS[a]!] ?? 0) || p.atPos[b]! - p.atPos[a]!)[0];
    if (slot === undefined) return;
    const pos = POSITIONS[slot]!;
    const put = (x: number, v: number) => { const c = { ...(m[x] ?? {}) }; if (v <= 0) delete c[pos]; else c[pos] = v; m[x] = Object.keys(c).length ? c : null; };
    const mine = cur[pos] ?? 0;
    const total = data.reduce((a, x) => a + at(x, slot), 0);
    if (d > 0) {
      let want = Math.min(d, 40 - sumPM(cur));
      const free = Math.min(want, Math.max(0, 40 - total));
      let got = free;
      want -= free;
      // Se los quita primero al que menos vale en ese puesto de los que juegan ahí.
      for (const x of data.filter((x) => x.id !== id && at(x, slot) > 0).sort((a, b) => a.atPos[slot]! - b.atPos[slot]!)) {
        if (want <= 0) break;
        const t = Math.min(want, at(x, slot));
        put(x.id, at(x, slot) - t);
        want -= t;
        got += t;
      }
      put(id, mine + got);
    } else {
      const t = Math.min(-d, mine);
      const to = data.filter((x) => x.id !== id && !x.injury && roles[x.id] !== 'fuera' && sumPM(m[x.id]) + t <= 34).sort((a, b) => Number(at(b, slot) > 0) - Number(at(a, slot) > 0) || (b.atPos[slot]! - 0.25 * sumPM(m[b.id])) - (a.atPos[slot]! - 0.25 * sumPM(m[a.id])))[0];
      put(id, mine - t);
      if (to) put(to.id, at(to, slot) + t);
    }
    setManual(true);
    setMins(m);
    touch();
  };

  const ordered = orderRotation(data, autoFive, (id) => plan.get(id)?.min ?? 0);
  const minOf = (id: number) => (manual ? sumPM(mins[id]) : plan.get(id)?.min ?? 0);
  const allMin = data.reduce((a, p) => a + minOf(p.id), 0);
  const five = POSITIONS.map((_, k) => starters[k] ?? autoFive[k]);
  const rowOf = (p: Row | undefined, slot: number | null) => {
    if (!p) return slot === null ? null : <div key={`s${slot}`} className="ritem"><div className="rline"><span className="rp">{POSITIONS[slot]}</span><span className="muted">Sin jugador</span></div></div>;
    const r = roles[p.id] ?? 'rot';
    const pl = plan.get(p.id);
    const m = minOf(p.id);
    const isOpen = open === p.id;
    const k = slot ?? POSITIONS.indexOf(p.pos1);
    return (
      <div key={p.id} className={`ritem ${p.injury ? 'inj' : ''}`}>
        <div className="rline">
          <span className="rp">{slot === null ? p.pos1 : POSITIONS[slot]}</span>
          <div className="rnm">
            <button className="nm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.id)}>{shortName(p.name)}</button>
            <div className="rtags">
            {slot !== null && starters[slot] === null && <span className="fchip start">Auto</span>}
            {p.injury && <span className="fchip down">Lesionado</span>}
            {r !== 'rot' && <span className="fchip">{ROLES[r].label}</span>}
            <FormChip form={p.form} />{p.fatigue > 0.25 && <span className="fchip down">Cansado</span>}{p.acceptMin !== null && <span className="fchip">Acepta ~{Math.round(p.acceptMin)}′</span>}
            </div>
          </div>
          <b className="rc">{p.atPos[k]}</b>
          <span className="rc">{p.grade?.season ? f1(p.grade.season.total) : <span className="muted">—</span>}</span>
          {p.injury ? <span className="rc muted rspan">—</span> : (
            <div className="mstep">
              <button aria-label={`Menos minutos a ${p.name}`} disabled={m < 1} onClick={() => bump(p.id, -2)}>−</button>
              <div className="mv">{Math.round(m)}<i><b style={{ width: `${Math.min(100, (100 * m) / 40)}%` }} /></i></div>
              <button aria-label={`Más minutos a ${p.name}`} disabled={m >= 40} onClick={() => bump(p.id, 2)}>+</button>
            </div>
          )}
        </div>
        {isOpen && (
          <div className="rmore">
            <div className="two">
              {slot !== null && (
                <label>Titular de {SLOT_LABEL[slot]!.toLowerCase()}
                  <select value={starters[slot] ?? ''} onChange={(e) => {
                    const v = e.target.value ? Number(e.target.value) : null;
                    const prev = starters[slot] ?? null;
                    setStarters(starters.map((x, i) => (i === slot ? v : x === v ? prev : x)));
                    setOpen(v);
                    touch();
                  }}>
                    <option value="">Automático</option>
                    {[...data].sort((a, b) => Number(a.injury) - Number(b.injury) || b.atPos[slot]! - a.atPos[slot]!).map((x) => (
                      <option key={x.id} value={x.id}>{x.atPos[slot]} · {shortName(x.name)} · {x.pos1}{x.pos2 ? `/${x.pos2}` : ''}{x.injury ? ' · lesionado' : ''}</option>
                    ))}
                  </select>
                </label>
              )}
              {slot === null && !p.injury && (
                <label>Ponerlo de titular
                  <select value="" onChange={(e) => { const q = Number(e.target.value); setStarters(starters.map((x, i) => (i === q ? p.id : x === p.id ? null : x))); touch(); }}>
                    <option value="" disabled>Elegir puesto</option>
                    {POSITIONS.map((x, q) => <option key={x} value={q}>{SLOT_LABEL[q]} (media {p.atPos[q]})</option>)}
                  </select>
                </label>
              )}
              <label>Papel
                <select value={r} onChange={(e) => { setRoles({ ...roles, [p.id]: e.target.value as Role }); touch(); }}>
                  {ROLE_ORDER.map((x) => <option key={x} value={x}>{ROLES[x].label}</option>)}
                </select>
              </label>
            </div>
            {pl && (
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
            <div className="small muted">{p.pos1}{p.pos2 ? `/${p.pos2}` : ''} · {p.age} años{p.min !== null ? ` · ${f1(p.min)} minutos por partido` : ''}</div>
            <div className="row" style={{ marginTop: 0 }}><button className="sec" onClick={() => nav.player(p.id)}>Ver ficha</button></div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rot">
      <Toast text={msg} />
      {err && <p className="error">{err}</p>}

      <section>
        <div className="row between" style={{ marginTop: 0 }}><h3 style={{ margin: 0 }}>Rotación</h3><span className="small muted">{manual ? `Minutos a mano · ${Math.round(allMin)}/200` : 'Minutos automáticos'}</span></div>
        <div className="rtable">
          <div className="rhead"><span>Pos</span><span>Titulares</span><span title="Media en ese puesto">Med</span><span title="Nota media de la temporada (1-10)">Nota</span><span>Minutos</span></div>
          {five.map((id, slot) => rowOf(byId.get(id as number), slot))}
          <div className="rhead"><span /><span>Banquillo</span><span /><span /><span /></div>
          {ordered.filter((p) => !five.includes(p.id)).map((p) => rowOf(p, null))}
        </div>
      </section>

      <section>
        <h3>Minutos por puesto</h3>
        <div className="posbars">
          {POSITIONS.map((pos, k) => {
            const who = data.map((p) => ({ p, m: manual ? mins[p.id]?.[pos] ?? 0 : plan.get(p.id)?.byPos[k] ?? 0 })).filter((x) => x.m >= 0.5).sort((a, b) => b.m - a.m);
            const tot = Math.round(who.reduce((a, x) => a + x.m, 0));
            return (
              <div key={pos} className="posbar">
                <b>{pos}</b>
                <span className="seg">{who.map((x) => <span key={x.p.id} style={{ width: `${(100 * x.m) / Math.max(40, tot)}%` }} title={`${x.p.name}: ${Math.round(x.m)} minutos`}>{x.m >= 7 ? shortName(x.p.name).split(' ').slice(-1)[0] : ''}</span>)}</span>
                <span className={tot === 40 ? 'muted' : 'warn'}>{tot}/40</span>
              </div>
            );
          })}
        </div>
        <p className="muted small">
          En automático, el entrenador reparte los minutos según el nivel de cada uno en cada puesto, su forma, su impacto (±) y su cansancio. Con − y + los fijas tú: pasan
          de un compañero a otro del mismo puesto, para que cada puesto siga sumando 40. El entrenador los cumple con un margen de 2-4 (faltas, lesiones y prórrogas mandan). Toca un nombre
          para cambiar su papel, ver por qué juega eso o hablar con él. Los papeles fijan un objetivo: estrella ~32, titular ~27, sexto hombre ~23, rotación ~17, especialista ~10, pocos minutos ~4.
        </p>
      </section>

      <PosMinutes clubId={clubId} nav={nav} />
      <section>
        <h3>Ajuste fino por puesto <small className="muted">(opcional)</small></h3>
        <label className="row tight"><input type="checkbox" checked={manual} onChange={(e) => { setManual(e.target.checked); if (e.target.checked && !Object.values(mins).some((x) => x)) fromRoles(); touch(); }} /> Fijar los minutos de cada puesto</label>
        {manual && (
          <details>
            <summary className="small">Ver y ajustar cada puesto</summary>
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
          </details>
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
