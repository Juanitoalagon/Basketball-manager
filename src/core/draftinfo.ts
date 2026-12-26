/**
 * v0.38: en qué puesto del draft de la NBA salió cada jugador. Los reales, con su puesto real (src/data/draft.ts); los que pasan por
 * el draft del juego, con el suyo. draft_no: 1-60; 0 = se presentó y nadie le eligió; NULL = sin dato o nunca se presentó.
 */
import { type Db, getSetting, setSetting } from './schema';
import { DRAFT_BORN, REAL_DRAFT, UNDRAFTED } from '../data/draft';
import { NCAA } from './leagues';

export function realDraft(db: Db): number {
  if (getSetting(db, 'datafix.v038draft')) return 0;
  if (!db.rows('SELECT 1 FROM universe LIMIT 1').length) return 0;
  setSetting(db, 'datafix.v038draft', '1');
  const rows = db.rows<{ id: number; name: string; b: number; comp: number | null }>("SELECT p.id, p.name, p.birth_year AS b, c.competition_id AS comp FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.origin = 'real' AND p.draft_no IS NULL");
  const by = new Map<string, { id: number; b: number; comp: number | null }[]>();
  for (const r of rows) by.set(r.name, [...(by.get(r.name) ?? []), r]);
  let n = 0;
  const put = (name: string, year: number | null, no: number) => {
    for (const r of by.get(name) ?? []) {
      if ((DRAFT_BORN[name] !== undefined && DRAFT_BORN[name] !== r.b) || r.comp === NCAA) continue;
      db.exec('UPDATE player SET draft_year = ?, draft_no = ? WHERE id = ?', [year, no, r.id]);
      n++;
    }
  };
  for (const [y, xs] of Object.entries(REAL_DRAFT)) for (const [no, name] of xs) put(name, Number(y), no);
  for (const name of UNDRAFTED) put(name, null, 0);
  return n;
}
