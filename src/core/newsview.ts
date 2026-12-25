/**
 * v0.37: cómo se ve cada mensaje de la bandeja: su categoría de verdad (selecciones, entrenamiento, pasaporte, afición…
 * antes iban casi todos como «Club») y el texto en corto. El mensaje entero se guarda igual y se puede abrir. Trabaja con el
 * texto guardado, así que vale también para los mensajes de partidas anteriores.
 */
const money = (t: string) => t.replace(/(\d[\d.]*)\.000 €(?: por temporada)?/g, (m, n: string) => {
  const k = Number(n.replace(/\./g, ''));
  const v = k >= 1000 ? `${(k / 1000).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${k} mil €`;
  return m.endsWith('temporada') ? `${v}/año` : v;
});
const clean = (t: string) => money(t.replace(/^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}←-⇿\uFE0F\u200D]+\s*)+/u, '')).trim();
const list = (xs: string[], max = 4) => xs.slice(0, max).join(' · ') + (xs.length > max ? ` y ${xs.length - max} más` : '');

type Rule = [RegExp, string | null, (m: RegExpMatchArray) => string];
/** [cómo es el texto, categoría (null = la suya), en corto]. Gana la primera que encaja. */
const RULES: Rule[] = [
  // Entrenamiento y medias
  [/^(?:Lo que más ha mejorado entrenando: |Parte del cuerpo técnico: .+? mejorado entrenando es )(.+?)\.(?: Tienes el detalle.*)?$/, 'entrenamiento', (m) => `Mejoran: ${list(m[1]!.split(/\); /).map((x) => { const p = x.match(/^(.+? \+\d+)(?: \(.*?(media \+\d+))?/); return p ? `${p[1]}${p[2] ? ` (${p[2]})` : ''}` : x; }))}`],
  [/^(.+?) \((\d+) años\) da un salto este verano: de (\d+) a (\d+) de media/, 'entrenamiento', (m) => `${m[1]} da un salto: de ${m[3]} a ${m[4]}`],
  [/^(.+?) (sube|baja) a (\d+) de media.*?\(([+-−]?\d+) esta temporada\)/, 'forma', (m) => `${m[1]} ${m[2] === 'sube' ? '▲' : '▼'} ${m[3]}`],
  // Selecciones y pasaportes
  [/^Parón de selecciones \(.+?\): (.+?) se (?:va|van) con su selección/, 'seleccion', (m) => { const n = m[1]!.split(', '); return `Parón: se ${n.length === 1 ? 'va' : 'van'} ${n.join(', ')}`; }],
  [/^(.+?): (.+? pts en \d+ partidos?.*)\.$/, 'seleccion', (m) => `${m[1]}: ${list(m[2]!.split('; ').map((x) => { const p = x.match(/^(.+?) \([^,)]+(?:, (\w+))?\) ([\d,]+) pts/); return p ? `${p[1]} ${p[3]} pts${p[2] ? ` (${p[2]})` : ''}` : x; }))}`],
  [/^(.+?) vuelve lesionado de la selección: (\d+ partidos?)/, 'lesion', (m) => `${m[1]} vuelve tocado de la selección: ${m[2]}`],
  [/^(.+?) obtiene el pasaporte de (.+?)(?: por sus raíces.*)?: .*comunitario/, 'pasaporte', (m) => `${m[1]}, pasaporte de ${m[2]}: ya es comunitario`],
  [/^(.+?) ofrece el pasaporte a (.+?) \(/, 'pasaporte', (m) => `${m[1]} ofrece el pasaporte a ${m[2]}: decide en su ficha`],
  [/^(.+?) no tramita el pasaporte de (.+?): (.+?)\.?$/, 'pasaporte', (m) => `${m[2]}, sin pasaporte de ${m[1]}: ${m[3]!.replace(/^(Su|Ya|El|No) /, (x) => x.toLowerCase()).replace(/: no se permiten más$/, '')}`],
  [/^(.+?) rechaza por ahora el pasaporte de (.+?)\. /, 'pasaporte', (m) => `${m[1]} rechaza por ahora el pasaporte de ${m[2]}`],
  [/^(.+?) todavía no reconoce las raíces de (.+?)\. /, 'pasaporte', (m) => `${m[1]} aún no reconoce las raíces de ${m[2]}`],
  // Afición
  [/^Ilusión con el fichaje de (.+?)\. Afición (.\d+)\.$/, 'aficion', (m) => `Gusta el fichaje de ${m[1]} (${m[2]})`],
  [/^Ilusión en la grada con el fichaje de (.+?)(?:, .+?)?\. .*?(.\d+)\.?$/, 'aficion', (m) => `Gusta el fichaje de ${m[1]} (${m[2]})`],
  [/^(.+?) vuelve a casa\. Afición (.\d+)\.$/, 'aficion', (m) => `Gusta la vuelta de ${m[1]} (${m[2]})`],
  [/^La grada no perdona la salida de (.+?), su ídolo\. Afición (.\d+)\.$/, 'aficion', (m) => `Enfado por la salida de ${m[1]}, su ídolo (${m[2]})`],
  [/^A la afición no le gusta perder a (.+?)\. Afición (.\d+)\.$/, 'aficion', (m) => `No gusta la salida de ${m[1]} (${m[2]})`],
  [/^A la afición no le gusta perder a (.+?), .+(.\d+)\.?$/, 'aficion', (m) => `No gusta la salida de ${m[1]} (${m[2]})`],
  [/^La afición despide con cariño a (.+?), su ídolo/, 'aficion', (m) => `Despiden con cariño a ${m[1]}`],
  // Dinero
  [/^Nuevas ofertas de patrocinio/, 'finanzas', () => 'Nuevas ofertas de patrocinio: elige en Inicio'],
  [/^Patrocinio firmado: (.+?)(?: \(oferta simulada\))?\.$/, 'finanzas', (m) => `Patrocinio firmado: ${m[1]}`],
  [/^El club hace obras en el pabellón: (.+?)\.(?: \(gestión.*)?$/, 'finanzas', (m) => m[1]!],
  [/^No hay dinero para todos los sueldos: faltan (.+?)\. /, 'finanzas', (m) => `Sueldos con retraso: faltan ${m[1]}`],
  // Mercado
  [/^(.+?) ofrece (.+?) por (.+?)\. Responde en su ficha\.$/, null, (m) => `${m[1]} ofrece ${m[2]} por ${m[3]}`],
  [/^.+? ficha a (.+?) \(agente libre\) hasta (\d+): (.+?)\.$/, null, (m) => `Fichas a ${m[1]} hasta ${m[2]}: ${m[3]}`],
  [/^.+? ficha a (.+?) con un contrato temporal de (\d+) días.*? por (.+?)\.$/, null, (m) => `Fichas a ${m[1]} por ${m[2]} días: ${m[3]}`],
  [/^.+? compra a (.+?) a (.+?) por (.+?)\.$/, null, (m) => `Compras a ${m[1]} (${m[2]}) por ${m[3]}`],
  [/^.+? cierra el fichaje de (.+?) para la temporada que viene: (.+?) durante (\d+ años?)(.*?)\.$/, null, (m) => `${m[1]} llega la temporada que viene: ${m[2]}, ${m[3]}${m[4]}`],
  [/^(.+?) deja la universidad \((.+?)\) y ficha por .+? hasta (\d+): (.+?)\.$/, null, (m) => `${m[1]} deja ${m[2]} y firma hasta ${m[3]}: ${m[4]}`],
  [/^(.+?) paga la cláusula de (.+?) \((.+?)\) y se lo lleva\.$/, null, (m) => `${m[1]} paga la cláusula de ${m[2]}: ${m[3]}`],
  [/^.+? vende a (.+?) a (.+?) por (.+?)\.$/, null, (m) => `Vendes a ${m[1]} a ${m[2]} por ${m[3]}`],
  [/^Intercambio: (.+?) llega desde (.+?) a cambio de (.+?)\.$/, null, (m) => `Llega ${m[1]} (${m[2]}) por ${m[3]}`],
  [/^.+? rescinde el contrato de (.+?) \(indemnización: (.+?)\)\.$/, null, (m) => `${m[1]}, fuera: ${m[2]} de indemnización`],
  [/^(.+?) renueva con .+? hasta \d+-(\d+)\.$/, null, (m) => `${m[1]} renueva hasta 20${m[2]}`],
  [/^(.+?), cedido a (.+?) \(paga el (\d+) %\)(?:; opción de compra (.+?))?\.$/, null, (m) => `${m[1]}, cedido a ${m[2]} (paga el ${m[3]} %)${m[4] ? `; opción: ${m[4]}` : ''}`],
  [/^Llega cedido (.+?) \(pagas el (\d+) %\)(?:; opción de compra (.+?), ejercible.*)?\.?$/, null, (m) => `Llega cedido ${m[1]} (pagas el ${m[2]} %)${m[3] ? `; opción: ${m[3]}` : ''}`],
  [/^(.+?) \((\w+), (\d+) años, (\d+), (.+?)\) acaba contrato y le interesas\. Pide ~(.+?): te faltan (.+?) de margen/, null, (m) => `${m[1]} (${m[2]}, ${m[4]}) acaba contrato y le interesas: pide ${m[6]}, te faltan ${m[7]}`],
  [/^Hay jugadores interesados, pero no te llaman: no tienes margen para el año que viene \((.+?)\)/, null, (m) => `Sin margen para el año que viene (${m[1]}): los agentes no llaman`],
  [/^Te ofrecen a (.+?) \((\w+), (\d+) años, (\d+)\): (.+?)\. (.+?); te cabe\.$/, null, (m) => `Te ofrecen a ${m[1]} (${m[2]}, ${m[3]} años, ${m[4]}). ${m[6]}`],
  // Vestuario, contratos y médico
  [/^(.+?) se siente engañado: le prometiste unos (\d+) minutos y juega (\d+)/, null, (m) => `${m[1]} pide salir: le prometiste ${m[2]} min y juega ${m[3]}`],
  [/^(.+?) pide salir: lleva semanas descontento/, null, (m) => `${m[1]} pide salir: lleva semanas descontento`],
  [/^(.+?) te recuerda que le prometiste unos (\d+) minutos \(juega (\d+)\)/, null, (m) => `${m[1]}: le prometiste ${m[2]} min y juega ${m[3]}`],
  [/^(.+?) está descontento: quiere más minutos: juega (\d+) y espera unos (\d+)/, null, (m) => `${m[1]} quiere más minutos (${m[2]}, espera ${m[3]})`],
  [/^(.+?) anuncia que se retirará al final de la temporada \((\d+) años\)/, 'retirada', (m) => `${m[1]} (${m[2]}) se retira a final de temporada`],
  [/^Termina el contrato temporal de (.+?):/, null, (m) => `${m[1]} acaba su contrato temporal: queda libre`],
  [/^Terminan contrato: (.+?)\. Renueva/, null, (m) => `Acaban contrato: ${m[1]}`],
  [/^(.+?) \(.+?\): (.+?) durante el partido\. Baja de (\d+ partidos?)\.$/, null, (m) => `${m[1]}: ${m[2]}, ${m[3]}`],
  [/^(.+?) recibe el alta/, null, (m) => `${m[1]}, de alta`],
  [/^(.+?) sube de la cantera al primer equipo/, null, (m) => `${m[1]} sube al primer equipo`],
  [/^(.+?) recibe una beca de (.+?): se irá/, null, (m) => `${m[1]} se irá a ${m[2]} en verano si no lo subes`],
  [/^(.+?) se incorpora a la cantera por (.+?) de compensación/, null, (m) => `${m[1]}, a la cantera (${m[2]})`],
  // Directiva, ayudante, competiciones y premios
  [/^La directiva está encantada: objetivo superado \((.+)\)\. Presupuesto (.+?) la próxima/, null, (m) => `Objetivo superado: presupuesto ${m[2]}`],
  [/^Objetivo cumplido \((.+)\)\. La directiva sube el presupuesto un (.+?)\.$/, null, (m) => `Objetivo cumplido: presupuesto +${m[2]}`],
  [/^(Jornada \d+: química .+? \(\d+\))(.*)\.$/, null, (m) => `${m[1]}${m[2]!.replace('; nadie arrastra cansancio', '').replace('; el vestuario está tranquilo', '')}`],
  [/^(.+?) gana (.+?) \(sede: .+?\): final contra (.+?)\.$/, null, (m) => `${m[1]} gana ${m[2]} (final con ${m[3]})`],
  [/^(.+?) es el MVP de (.+?)\.$/, null, (m) => `${m[1]}, MVP de ${m[2]}`],
  [/^(.+?) es el jugador del mes en (.+?)\.$/, null, (m) => `${m[1]}, jugador del mes en ${m[2]}`],
  [/^Récord del club: (.+?) firma (\d+) de (.+?) en un partido \(el anterior era de (.+?), (\d+)\)/, 'premio', (m) => `Récord del club: ${m[1]}, ${m[2]} ${m[3]} (antes ${m[4]}, ${m[5]})`],
];

export interface NewsView { cat: string; text: string; /** El mensaje entero, si el corto se deja algo. */ full: string | null }
export function newsView(kind: string, raw: string): NewsView {
  const full = clean(raw);
  for (const [re, cat, fn] of RULES) {
    const m = full.match(re);
    if (m) {
      const text = fn(m);
      return { cat: cat ?? kind, text, full: text.length + 30 < full.length ? full : null };
    }
  }
  return { cat: kind, text: full.replace(/\.$/, ''), full: null };
}

type Row = { id: number; season: number; day: number; kind: string; text: string; read: number; action: { type: string; id?: number } | null; player_id: number | null };
/** Lo que se junta en una sola línea si es del mismo día (varias medias que cambian, varias altas, varias cesiones que acaban…). */
const JOINS: [string, RegExp, (a: string, b: string) => string][] = [
  ['forma', /./, (a, b) => `${a} · ${b}`],
  ['premio', /./, (a, b) => `${a} · ${b}`],
  ['alta', /, de alta$/, (a, b) => `${a.replace(/, de alta$/, '')}, ${b}`],
  ['cesion', /^Terminan? la cesión de /, (a, b) => `${a.replace(/^Termina /, 'Terminan ')}, ${b.replace(/^Termina la cesión de /, '')}`],
  ['renovacion', /renueva hasta/, (a, b) => (a.includes(b.split(' renueva ')[0]!) ? a : `${a} · ${b}`)],
];
export function newsRows<R extends Row>(rows: R[]): (R & { ids: number[]; full: string | null })[] {
  const out: (R & { ids: number[]; full: string | null })[] = [];
  for (const r of rows) {
    const v = newsView(r.kind, r.text);
    const last = out[out.length - 1];
    const j = JOINS.find((x) => x[0] === v.cat && x[1].test(v.text));
    if (last && j && last.kind === v.cat && j[1].test(last.text) && last.season === r.season && last.day === r.day && last.ids.length < 6) {
      if (v.cat === 'forma') last.full = `${last.full ?? `${last.text}.`}\n${v.full ?? `${v.text}.`}`;
      last.text = j[2](last.text, v.text);
      last.ids.push(r.id);
      last.read = last.read && r.read ? 1 : 0;
      last.action = null;
      last.player_id = null;
      continue;
    }
    out.push({ ...r, kind: v.cat, text: v.text, full: v.full, ids: [r.id] });
  }
  return out;
}
