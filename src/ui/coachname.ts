/** v0.43: el nombre del entrenador de tu equipo, para los textos de la táctica y de los partidos. */
import { surnameOf, useChangeTick, useData } from './kit';

export interface CoachName { /** Nombre y apellidos, o «tu entrenador». */ full: string; /** Apellido, o «tu entrenador». */ short: string; /** Igual, para empezar frase. */ Short: string; /** «de Lukic», «de tu entrenador». */ of: string }
export function useCoachName(): CoachName {
  const tick = useChangeTick();
  const { data } = useData<string | null>('coachName', null, [tick]);
  if (!data) return { full: 'tu entrenador', short: 'tu entrenador', Short: 'Tu entrenador', of: 'de tu entrenador' };
  const s = surnameOf(data);
  return { full: data, short: s, Short: s, of: `de ${s}` };
}
