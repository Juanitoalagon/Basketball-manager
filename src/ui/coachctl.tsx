/**
 * v0.43: quién manda en la pista, en una sola elección y siempre a la vista: tu entrenador, a medias o tú.
 * Lo de debajo (qué va haciendo y cada casilla) se pliega cuando manda él.
 */
import { type Tactics, isOffAuto } from '../core/engine';
import { useCoachName } from './coachname';

export type Who = 'el' | 'medias' | 'tu';
export function whoOf(t: Tactics): Who {
  if (t.atkAuto && t.defAuto) return 'el';
  return !t.atkAuto && !t.defAuto && t.assistant === false && t.autoTimeout?.on === false ? 'tu' : 'medias';
}
/** Lo que cambia en la táctica al elegir. */
export function whoPatch(t: Tactics, w: Who): Partial<Tactics> {
  const run = t.autoTimeout?.run ?? 8;
  if (w === 'el') return { atkAuto: true, defAuto: true, offAuto: true, boards: 'auto', assistant: true, autoFloat: true, autoTimeout: { on: true, run }, defense: { ...t.defense!, special: null } };
  return { atkAuto: false, defAuto: false, offAuto: isOffAuto(t), assistant: w === 'medias', autoFloat: w === 'medias', autoTimeout: { on: w === 'medias', run } };
}
export function CoachControl({ t, onPick, disabled }: { t: Tactics; onPick: (w: Who) => void; disabled?: boolean }) {
  const co = useCoachName();
  const w = whoOf(t);
  const text = w === 'el' ? `${co.Short} elige el ataque, la defensa, los marcajes y los tiempos muertos, y los cambia durante el partido.`
    : w === 'tu' ? 'Todo lo decides tú, también los marcajes, los finales y los tiempos muertos.'
      : t.atkAuto ? `${co.Short} lleva el ataque, los marcajes y los tiempos muertos; la defensa la eliges tú.`
        : t.defAuto ? `${co.Short} lleva la defensa, los marcajes y los tiempos muertos; el ataque lo eliges tú.`
          : `Tú eliges el ataque y la defensa; ${co.short} lleva los marcajes, los finales y los tiempos muertos.`;
  return (
    <section className="cochoice">
      <h3>Quién manda en la pista</h3>
      <div className="segs">
        {([['el', co.Short], ['medias', 'A medias'], ['tu', 'Tú']] as [Who, string][]).map(([k, l]) => <button key={k} className={w === k ? 'on' : ''} aria-pressed={w === k} disabled={disabled} onClick={() => w !== k && onPick(k)}>{l}</button>)}
      </div>
      <p className="small">{text}</p>
    </section>
  );
}
