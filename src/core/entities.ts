/**
 * v0.16: nombres de clubes y jugadores dentro de un texto (noticias, bandeja, resumen del día) para poder tocarlos
 * e ir a su ficha o a su plantilla. Busca secuencias de palabras con mayúscula y las compara con los nombres de
 * clubes (nombre completo, nombre sin patrocinador y abreviatura larga) y de jugadores. Si un nombre de jugador
 * se repite, se queda con el que tiene club (y si no, con el último).
 */
import { type Db, getSetting } from './schema';

export interface Ent { start: number; end: number; kind: 'club' | 'player'; id: number }
let cache: { rev: string; clubs: Map<string, number>; players: Map<string, number>; maxWords: number } | null = null;

function maps(db: Db) {
  const rev = getSetting(db, 'revision') ?? '';
  if (cache?.rev === rev) return cache;
  const clubs = new Map<string, number>();
  for (const c of db.rows<{ id: number; name: string; base_name: string | null }>('SELECT id, name, base_name FROM club')) {
    clubs.set(c.name, c.id);
    if (c.base_name && !clubs.has(c.base_name)) clubs.set(c.base_name, c.id);
  }
  const players = new Map<string, number>();
  for (const p of db.rows<{ id: number; name: string; has: number }>('SELECT id, name, club_id IS NOT NULL AND retired = 0 AS has FROM player ORDER BY has, id')) players.set(p.name, p.id);
  const maxWords = Math.max(...[...clubs.keys(), ...players.keys()].map((k) => k.split(' ').length), 1);
  cache = { rev, clubs, players, maxWords: Math.min(maxWords, 7) };
  return cache;
}

export function entitiesIn(db: Db, texts: string[]): Ent[][] {
  const m = maps(db);
  return texts.map((t) => {
    const out: Ent[] = [];
    // Palabras con su posición.
    const words: { w: string; s: number; e: number }[] = [];
    for (const x of t.matchAll(/[\p{L}\p{N}][\p{L}\p{N}.'’\-]*/gu)) words.push({ w: x[0], s: x.index!, e: x.index! + x[0].length });
    let i = 0;
    while (i < words.length) {
      let hit: Ent | null = null;
      for (let n = Math.min(m.maxWords, words.length - i); n >= 1 && !hit; n--) {
        const s = words[i]!.s;
        const e = words[i + n - 1]!.e;
        let name = t.slice(s, e);
        // Un punto al final suele ser el de la frase.
        if (name.endsWith('.') && !m.clubs.has(name) && !m.players.has(name)) name = name.slice(0, -1);
        if (n === 1 && name.length < 4) continue;
        const club = m.clubs.get(name);
        const pl = m.players.get(name);
        if (club !== undefined) hit = { start: s, end: s + name.length, kind: 'club', id: club };
        else if (pl !== undefined && n >= 2) hit = { start: s, end: s + name.length, kind: 'player', id: pl };
        if (hit) i += n;
      }
      if (hit) out.push(hit);
      else i++;
    }
    return out;
  });
}
