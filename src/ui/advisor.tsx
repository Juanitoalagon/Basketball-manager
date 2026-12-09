/**
 * Recomendaciones de fichajes (v0.15; búsqueda y estilo, v0.15.1): qué necesita tu equipo, qué buscas (titular,
 * suplente, a futuro, gangas, una estrella), filtros de media, precio, edad y dónde, y a quién ficharía el director
 * deportivo con sus razones y su encaje con tu estilo de juego. El cálculo está en core/advisor.ts y core/style.ts.
 */
import { useState } from 'react';
import { type Pos, POSITIONS } from '../core/attributes';
import type { SearchGoal, SuggestFilters, SuggestKind } from '../core/advisor';
import { CupoTag, Loading, type Nav, shortName, useData, useSticky } from './kit';
import { MoneyInput, eur } from './market';

const GOALS: [SearchGoal, string, string][] = [
  ['titular', 'Un titular', 'Mejor que tu titular en su puesto'],
  ['suplente', 'Un suplente', 'Mejor que tu suplente, sin pagar como un titular'],
  ['futuro', 'A futuro', '23 años o menos con margen de mejora'],
  ['ganga', 'Gangas', 'Lo que más mejora por cada euro'],
  ['estrella', 'Una estrella', 'Claramente mejor que los titulares de tu liga, aunque cueste'],
  ['cualquiera', 'Lo que más mejore', 'Titular o suplente, lo que más aporte para su coste'],
];
const KIND: Record<SuggestKind, string> = { ahora: 'Ahora', cesion: 'Cedido', proxima: 'Próxima temporada' };
const ORDERS: [NonNullable<SuggestFilters['order']>, string][] = [['puntos', 'Mejor opción'], ['estilo', 'Encaje de estilo'], ['barato', 'Más baratos'], ['joven', 'Más jóvenes']];
const TIER: Record<string, string> = { alto: 'alto', medio: 'medio', bajo: 'modesto' };

interface S {
  id: number; name: string; pos: string; ovr: number; age: number; potential: number; club: string | null; kind: SuggestKind; gain: number; score: number;
  salary: number; fee: number; reasons: string[]; how: string; style: number; styleGood: string[]; styleWeak: string[]; fits: boolean;
  nationality: string; interest: 'quiere' | 'convencer' | 'dificil';
}
interface SV {
  window: string; room: number; roomNext: number; tier: string; rank: number; clubs: number; budget: number; styleTop: string[]; needs: string[];
  goal: SearchGoal; suggestedGoal: SearchGoal; list: S[]; counts: { ahora: number; cesion: number; proxima: number; total: number };
}

const styleClass = (v: number) => (v >= 72 ? 'a4' : v >= 64 ? 'a3' : v >= 56 ? 'a2' : v >= 48 ? 'a1' : 'a0');

const INTEREST: Record<S['interest'], [string, string]> = { quiere: ['Quiere venir', 'i-good'], convencer: ['Hay que convencerle', 'i-warn'], dificil: ['No le interesa', 'i-bad'] };

function Card({ s, nav }: { s: S; nav: Nav }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="sug">
      <div className="sug-head tap" onClick={() => nav.player(s.id)}>
        <b>{shortName(s.name)}</b> <CupoTag nationality={s.nationality} /> <small className="muted">{s.pos} · {s.age} años · {s.club ?? 'libre'}</small>
      </div>
      <div className="sugboxes">
        <div className="sbox"><small>Media</small><b className="big">{s.ovr}</b>{s.potential > s.ovr + 3 && <small className="muted">pot. {s.potential}</small>}</div>
        <div className="sbox"><small>Encaje estilo</small><b className={`fitb ${styleClass(s.style)}`}>{s.style}</b><small className="muted">de 99</small></div>
        <div className="sbox wide"><small>Coste</small><b className={s.fits ? '' : 'warn'}>{eur(s.salary)}</b><small className="muted">{s.fee ? `+ ${eur(s.fee)} de traspaso` : 'sin traspaso'}{s.fits ? '' : ' · no cabe'}</small></div>
      </div>
      <div className="sugtags">
        <span className="chip">{KIND[s.kind]}</span>
        <span className={`chip ${INTEREST[s.interest][1]}`}>{INTEREST[s.interest][0]}</span>
      </div>
      <small className="olabel">{s.reasons[0]}</small>
      <div className="row tight">
        <button className="sec small" onClick={() => setOpen(!open)}>{open ? 'Menos' : 'Por qué'}</button>
        <button className="sec small" onClick={() => nav.player(s.id)}>Ver ficha</button>
      </div>
      {open && (
        <div className="nego">
          <ul className="plain small">{s.reasons.map((r, i) => <li key={i}>• {r}</li>)}</ul>
          <p className="small muted">Cómo: {s.how}.</p>
        </div>
      )}
    </li>
  );
}

export function SuggestionsView({ clubId, nav }: { clubId: number; nav: Nav }) {
  const [f, setF] = useSticky<SuggestFilters>('sug.f', {});
  const [showF, setShowF] = useSticky('sug.showF', false);
  const { data, error } = useData<SV>('suggestions', { clubId, f }, [clubId, JSON.stringify(f)]);
  const up = (p: Partial<SuggestFilters>) => setF({ ...f, ...p });
  if (!data) return <Loading error={error} />;
  const goal = f.goal ?? data.suggestedGoal;
  const src = f.sources?.length ? f.sources : (['ahora', 'cesion', 'proxima'] as SuggestKind[]);
  const toggleSrc = (k: SuggestKind) => { const n = src.includes(k) ? src.filter((x) => x !== k) : [...src, k]; up({ sources: n.length ? n : undefined }); };
  const active = [f.pos, f.ovrMin, f.ovrMax, f.maxSalary, f.maxFee, f.maxAge, f.sources?.length && f.sources.length < 3, f.affordable === false, f.cupo?.length, f.reluctant].filter((x) => x !== undefined && x !== null && x !== '' && x !== false).length;
  return (
    <div>
      <section>
        <h3>Tu equipo</h3>
        <p className="small">Presupuesto {TIER[data.tier]}: el {data.rank}.º de {data.clubs} de tu liga ({eur(data.budget)}). Te quedan {eur(Math.max(0, data.room))} esta temporada y {eur(Math.max(0, data.roomNext))} para la que viene. {data.window}.</p>
        <p className="small">Tu estilo, según tu táctica: {data.styleTop.length ? data.styleTop.map((x) => x.toLowerCase()).join(', ') : 'equilibrado (no pide nada en especial)'}.</p>
        {data.needs.length ? <ul className="plain small needs">{data.needs.map((n, i) => <li key={i}>• {n}.</li>)}</ul> : <p className="small">Plantilla equilibrada: no hay un hueco claro.</p>}
      </section>
      <section>
        <h3>Qué buscas</h3>
        <div className="segs wrap">
          {GOALS.map(([k, l]) => <button key={k} className={goal === k ? 'on' : ''} onClick={() => up({ goal: k })}>{l}{k === data.suggestedGoal ? ' ★' : ''}</button>)}
        </div>
        <p className="muted small">{GOALS.find((g) => g[0] === goal)![2]}. ★ = lo que te recomiendo con tu presupuesto y tus necesidades.</p>
        <button className="link" onClick={() => setShowF(!showF)}>{showF ? 'Ocultar filtros' : `Filtros${active ? ` (${active})` : ''}`}</button>
        {showF && (
          <div className="filters">
            <div className="small muted">Puesto</div>
            <div className="segs wrap">
              {(['', ...POSITIONS] as (Pos | '')[]).map((p) => <button key={p || 'all'} className={(f.pos ?? '') === p ? 'on' : ''} onClick={() => up({ pos: p || undefined })}>{p || 'Todos'}</button>)}
            </div>
            <div className="small muted">Media</div>
            <div className="row tight">
              <label className="mini">Desde <input type="number" inputMode="numeric" value={f.ovrMin ?? ''} placeholder="—" onChange={(e) => up({ ovrMin: e.target.value ? Number(e.target.value) : undefined })} /></label>
              <label className="mini">Hasta <input type="number" inputMode="numeric" value={f.ovrMax ?? ''} placeholder="—" onChange={(e) => up({ ovrMax: e.target.value ? Number(e.target.value) : undefined })} /></label>
            </div>
            <div className="small muted">Edad máxima</div>
            <div className="segs wrap">
              {[null, 21, 23, 26, 30].map((a) => <button key={a ?? 'x'} className={(f.maxAge ?? null) === a ? 'on' : ''} onClick={() => up({ maxAge: a ?? undefined })}>{a ? `${a} años` : 'Sin límite'}</button>)}
            </div>
            <label className="check"><input type="checkbox" checked={f.maxSalary != null} onChange={(e) => up({ maxSalary: e.target.checked ? Math.max(100_000, Math.round(data.room / 10_000) * 10_000) : undefined })} /> Sueldo máximo</label>
            {f.maxSalary != null && <MoneyInput label="Sueldo máximo" value={f.maxSalary} onChange={(v) => up({ maxSalary: v })} step={50_000} />}
            <label className="check"><input type="checkbox" checked={f.maxFee != null} onChange={(e) => up({ maxFee: e.target.checked ? 0 : undefined })} /> Traspaso máximo</label>
            {f.maxFee != null && <MoneyInput label="Traspaso máximo" value={f.maxFee} onChange={(v) => up({ maxFee: v })} step={50_000} hint="0 = sin traspaso" />}
            <div className="small muted">Cupo</div>
            <div className="segs wrap">
              {(['NAC', 'COM', 'EXT'] as const).map((c) => {
                const on = !f.cupo?.length || f.cupo.includes(c);
                return <button key={c} className={on ? 'on' : ''} onClick={() => { const cur = f.cupo?.length ? f.cupo : ['NAC', 'COM', 'EXT'] as const; const n = on ? cur.filter((x) => x !== c) : [...cur, c]; up({ cupo: n.length && n.length < 3 ? [...n] : undefined }); }}>{c === 'NAC' ? 'Nacionales' : c === 'COM' ? 'Comunitarios' : 'Extracomunitarios'}</button>;
              })}
            </div>
            <div className="small muted">Dónde</div>
            <div className="segs wrap">
              {(['ahora', 'cesion', 'proxima'] as SuggestKind[]).map((k) => <button key={k} className={src.includes(k) ? 'on' : ''} onClick={() => toggleSrc(k)}>{k === 'ahora' ? 'Fichar ahora' : k === 'cesion' ? 'Cedidos' : 'Próxima temporada'}</button>)}
            </div>
            <label className="check"><input type="checkbox" checked={f.affordable === false} onChange={(e) => up({ affordable: e.target.checked ? false : undefined })} /> Ver también los que no caben en el presupuesto</label>
            <label className="check"><input type="checkbox" checked={!!f.reluctant} onChange={(e) => up({ reluctant: e.target.checked || undefined })} /> Ver también los que no querrían venir</label>
            <div className="row"><button className="sec" onClick={() => setF({ goal: f.goal, order: f.order })}>Quitar filtros</button></div>
          </div>
        )}
      </section>
      <section>
        <h3>A quién ficharía ({data.counts.total})</h3>
        <div className="segs wrap">
          {ORDERS.map(([k, l]) => <button key={k} className={(f.order ?? 'puntos') === k ? 'on' : ''} onClick={() => up({ order: k })}>{l}</button>)}
        </div>
        {data.list.length ? <ul className="plain targets">{data.list.map((s) => <Card key={s.id} s={s} nav={nav} />)}</ul> : <p className="muted small">Nadie con estos filtros. Prueba a quitar alguno o a buscar otra cosa.</p>}
        <p className="muted small">Media: su nivel. Encaje estilo: lo bien que encaja con tu táctica (0-99), no es su media. Solo salen los que querrían venir (o hay que convencer), salvo que marques lo contrario en los filtros. La mejor opción tiene en cuenta lo que mejora a tu equipo, los perfiles que te faltan, su encaje con tu estilo y lo que cuesta para lo que buscas. Son sugerencias: el jugador y su club deciden al negociar.</p>
      </section>
    </div>
  );
}

const STYLE_LABELS: [string, string][] = [
  ['correr', 'Correr a toda pista'], ['triples', 'Triples y espaciado'], ['presion', 'Presionar a toda pista'], ['pnr', 'Pick and roll'],
  ['interior', 'Juego interior'], ['movimiento', 'Mover el balón'], ['defensa', 'Defensa'], ['creacion', 'Uno contra uno'],
];
interface PS { scores: Record<string, number>; fit: number; good: string[]; weak: string[]; own: string[]; clubTop: string[] }

/** Encaje del jugador con cada estilo y con el de tu equipo (en su ficha). */
export function PlayerStyle({ id, mine }: { id: number; mine: boolean }) {
  const { data } = useData<PS | null>('playerStyle', { id }, [id]);
  if (!data) return null;
  return (
    <section>
      <h3>Estilo de juego</h3>
      <p className="small">
        Le va: <b>{data.own.map((x) => x.toLowerCase()).join(' y ')}</b>.{' '}
        {mine ? 'Encaje con tu estilo' : 'Encaje con el estilo de tu equipo'}: <span className={`fitb sm ${styleClass(data.fit)}`}>{data.fit}</span>
        {data.clubTop.length ? <span className="muted"> (tu táctica pide {data.clubTop.map((x) => x.toLowerCase()).join(', ')})</span> : <span className="muted"> (tu táctica es equilibrada)</span>}.
      </p>
      {(data.good.length > 0 || data.weak.length > 0) && <p className="small muted">{data.good.length ? `Encaja en ${data.good.map((x) => x.toLowerCase()).join(', ')}. ` : ''}{data.weak.length ? `Flojea en ${data.weak.map((x) => x.toLowerCase()).join(', ')}.` : ''}</p>}
      <div className="stylebars">
        {STYLE_LABELS.map(([k, l]) => (
          <div key={k} className="sbar">
            <span>{l}</span>
            <span className="track"><span className={`fill ${styleClass(data.scores[k] ?? 0)}`} style={{ width: `${data.scores[k] ?? 0}%` }} /></span>
            <b>{data.scores[k]}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
