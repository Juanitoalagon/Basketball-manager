/** v0.43: el resumen de una temporada, para guardar como imagen. */
import { useEffect, useState } from 'react';
import type * as R from '../core/recap';
import { Face, parseColors } from './Face';
import { clubAccent } from './look';
import { Loading, type Nav, Toast, f1, seasonLabel, shortName, surnameOf, useData } from './kit';
import { ovrClass } from './screens';

type Recap = R.Recap;
const gameText = (g: R.RecapGame) => `${g.us}-${g.them} ${g.home ? 'a' : 'en casa de'} ${g.rival}`;
const gameSub = (g: R.RecapGame) => [g.label, [g.comp, g.stage].filter(Boolean).join(' · '), g.crowd ? `${g.crowd.toLocaleString('es-ES')} espectadores` : null].filter(Boolean).join(' · ');

/** Dibuja el resumen en un lienzo de 1080 × 1350 (formato de foto vertical). */
function draw(d: Recap): HTMLCanvasElement {
  const W = 1080, H = 1350, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const acc = clubAccent(d.colors) ?? '#1f8f7f', cols = parseColors(d.colors);
  const F = (w: number, px: number) => `${w} ${px}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  const fit = (t: string, max: number) => { let x = t; while (x.length > 3 && g.measureText(x).width > max) x = `${x.slice(0, -2)}…`; return x; };
  g.fillStyle = '#15181e'; g.fillRect(0, 0, W, H);
  g.fillStyle = acc; g.fillRect(0, 0, W, 300);
  g.fillStyle = cols[1] ?? '#ffffff'; g.fillRect(0, 300, W, 10);
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, W, 300);
  g.fillStyle = '#ffffff'; g.textBaseline = 'alphabetic';
  g.font = F(600, 34); g.fillText(`Temporada ${seasonLabel(d.season)}`, 60, 84);
  g.font = F(800, 66); g.fillText(fit(d.club, W - 120), 60, 160);
  g.font = F(700, 40); g.fillText(`${d.pos}.º en ${d.league} · ${d.w}-${d.l}`, 60, 222);
  g.font = F(600, 30); g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillText(fit(d.titles.length ? `Campeón: ${d.titles.join(', ')}` : d.move === 'sube' ? 'Ascenso a la Liga ACB' : d.runs.join(' · ') || `${d.allW}-${d.allL} en total`, W - 120), 60, 270);
  let y = 375;
  const head = (t: string) => { g.fillStyle = '#8b95a5'; g.font = F(700, 26); g.fillText(t.toUpperCase(), 60, y); y += 20; };
  head('Quinteto de la temporada');
  d.five.forEach((m, i) => {
    const x = 60 + i * 194;
    g.fillStyle = '#20252e'; g.beginPath(); g.roundRect(x, y, 182, 206, 12); g.fill();
    g.fillStyle = acc; g.beginPath(); g.arc(x + 91, y + 62, 42, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = F(800, 38); g.fillText(String(m.ovr), x + 91, y + 76);
    g.font = F(700, 25); g.fillText(fit(surnameOf(m.name), 168), x + 91, y + 142);
    g.fillStyle = '#aab3c0'; g.font = F(500, 22); g.fillText(`${m.pos} · ${f1(m.pts)} p`, x + 91, y + 174);
    g.textAlign = 'left';
  });
  y += 260;
  const row = (k: string, v: string, sub?: string | null) => {
    g.fillStyle = '#8b95a5'; g.font = F(600, 26); g.fillText(k, 60, y);
    g.fillStyle = '#ffffff'; g.font = F(700, 32); g.fillText(fit(v, W - 480), 420, y);
    if (sub) { g.fillStyle = '#aab3c0'; g.font = F(500, 24); g.fillText(fit(sub, W - 480), 420, y + 34); y += 34; }
    y += 52;
  };
  if (d.best) row('Mejor partido', gameText(d.best), gameSub(d.best));
  if (d.show) row('Mejor actuación', d.show.name, `${d.show.text.replace(/ \(.*/, '')}`);
  if (d.signing) row('Mejor fichaje', d.signing.name, `${d.signing.how} · ${d.signing.text}`);
  if (d.grower) row('Más ha crecido', d.grower.name, `de ${d.grower.from} a ${d.grower.to}, con ${d.grower.age} años`);
  for (const [k, v] of d.records) if (y < H - 70) row(k, v);
  g.fillStyle = '#5d6675'; g.font = F(500, 22); g.fillText('Basketball Manager Advanced', 60, H - 30);
  return c;
}
async function keep(d: Recap): Promise<string> {
  const blob = await new Promise<Blob | null>((ok) => draw(d).toBlob(ok, 'image/png'));
  if (!blob) return 'No se ha podido crear la imagen.';
  const name = `temporada-${seasonLabel(d.season)}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'Imagen lista.'; } catch (e) { if ((e as Error).name === 'AbortError') return ''; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'Imagen guardada en Descargas.';
}

export function RecapCard({ season, nav }: { season?: number; nav: Nav }) {
  const { data: d, error } = useData<Recap | null>('recap', { season }, [season]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setMsg(null), [season]);
  if (d === null) return error ? <Loading error={error} /> : null;
  const acc = clubAccent(d.colors) ?? undefined;
  return (
    <section className="recap" style={{ '--rc': acc } as React.CSSProperties}>
      <Toast text={msg} />
      <div className="rc-top">
        <small>Temporada {seasonLabel(d.season)}{d.done ? '' : ', hasta hoy'}</small>
        <h3>{d.pos}.º en {d.league} <span>{d.w}-{d.l}</span></h3>
        <p>{d.titles.length ? <b>Campeón: {d.titles.join(', ')}</b> : d.move === 'sube' ? <b>Ascenso a la Liga ACB</b> : d.move === 'baja' ? 'Descenso a la Primera FEB' : d.runs.join(' · ') || `${d.allW}-${d.allL} en total`}{d.coach ? ` · ${d.coach} en el banquillo` : ''}</p>
      </div>
      <h4>Quinteto de la temporada</h4>
      <div className="oncourt five">
        {d.five.map((m) => (
          <div key={m.id} className="pc" onClick={() => nav.player(m.id)}>
            {m.origin === 'real' ? <b className={`ovr big ${ovrClass(m.ovr)}`}>{m.ovr}</b> : <Face id={m.id} nationality={m.nat} age={m.age} colors={d.colors} size={34} />}
            <div className="n">{surnameOf(m.name)}</div>
            <div className="muted">{m.pos} · {f1(m.pts)} p</div>
          </div>
        ))}
      </div>
      <ul className="plain sumlist rc-list">
        {d.best && <li className="tap" onClick={() => nav.game(d.best!.id)}><span>Mejor partido<small className="muted">{gameSub(d.best)}</small></span><b>{gameText(d.best)}</b></li>}
        {d.show && <li className="tap" onClick={() => nav.game(d.show!.game)}><span>Mejor actuación<small className="muted">{d.show.text}, contra {d.show.rival}</small></span><b>{shortName(d.show.name)}</b></li>}
        {d.signing && <li className="tap" onClick={() => nav.player(d.signing!.id)}><span>Mejor fichaje<small className="muted">{d.signing.how} · {d.signing.text}</small></span><b>{shortName(d.signing.name)}</b></li>}
        {d.grower && <li className="tap" onClick={() => nav.player(d.grower!.id)}><span>El que más ha crecido<small className="muted">de {d.grower.from} a {d.grower.to}, con {d.grower.age} años</small></span><b>{shortName(d.grower.name)}</b></li>}
        {d.worst && <li className="tap" onClick={() => nav.game(d.worst!.id)}><span>El peor día<small className="muted">{gameSub(d.worst)}</small></span><b>{gameText(d.worst)}</b></li>}
        {d.records.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}
      </ul>
      <div className="row"><button className="sec" onClick={() => void keep(d).then(setMsg)}>Guardar como imagen</button></div>
    </section>
  );
}

/** En Club › Historia: una temporada cada vez. */
export function RecapPicker({ nav }: { nav: Nav }) {
  const { data } = useData<number[]>('recapSeasons', null, []);
  const [s, setS] = useState<number | null>(null);
  if (!data?.length) return null;
  const cur = s && data.includes(s) ? s : data[0]!;
  return (
    <>
      <label className="row tight small">Resumen de <select value={cur} onChange={(e) => setS(Number(e.target.value))}>{data.map((x) => <option key={x} value={x}>{seasonLabel(x)}</option>)}</select></label>
      <RecapCard season={cur} nav={nav} />
    </>
  );
}
