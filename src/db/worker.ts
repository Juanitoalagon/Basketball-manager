/// <reference lib="webworker" />
/**
 * Hilo de trabajo: aquí vive la base de datos. La interfaz solo le envía mensajes.
 * SQLite guarda en OPFS (almacenamiento privado del navegador) con el VFS opfs-sahpool.
 */
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { buildSave, readSave, type Manifest } from '../core/savefile';
import { APP_VERSION, ENGINE_VERSION, TABLES, analyzeDb, bumpRevision, getSetting, migrate, schemaVersion, setSetting, transaction, type Db } from '../core/schema';
import { assignClauses, ensureEconomy, ensureFreeAgentPool, rescaleEconomy } from '../core/market';
import * as PR from '../core/promises';
import * as SC from '../core/scouting';
import { defTable, menOf } from '../core/deftable';
import * as AP from '../core/attackplan';
import { rivalForm } from '../core/rivalform';
import { surnameOf } from '../ui/shortname';
import type { DefPlan } from '../core/gameplan';
import * as RP from '../core/realpack';
import * as PRESS from '../core/press';
import * as LG from '../core/leagues';
import * as CO from '../core/coaches';
import * as RC from '../core/recap';
import * as RV from '../core/rivalry';
import * as ORG from '../core/organization';
import * as AG from '../core/agents';
import { seasonSummary } from '../core/summary';
import type { PromiseTerms } from '../core/promises';
import * as TR from '../core/transfers';
import * as AW from '../core/awards';
import * as CL from '../core/club';
import { rebalanceYouth, setupWorld } from '../core/world';
import { migrateCalendar } from '../core/calendar';
import { fixPorto, initEuroFormat } from '../core/europe';
import * as M from '../core/market';
import * as EN from '../core/entities';
import * as SP from '../core/sponsors';
import * as INV from '../core/investors';
import * as TRN from '../core/training';
import * as PAS from '../core/passports';
import * as NT from '../core/nationals';
import * as PEN from '../core/pending';
import * as NBE from '../core/nbaeurope';
import * as EU from '../core/europe';
import * as FIN from '../core/finance';
import { projection } from '../core/projection';
import { similar } from '../core/similar';
import { attrTop, playerProfile } from '../core/profile';
import { COMP, loadTeam, seasonSetup, advanceDay, chooseClub, createUniverse, getUniverse, prepareLive, setLineup, startNewSeason, standings, type DayReport } from '../core/season';
import { type EngineTeam, type Intervention, ratings, simulateGame } from '../core/engine';
import type { Level, Role, Tactics } from '../core/engine';
import * as Q from '../core/queries';
import { cupsView } from '../core/cups';
import { type OwnClubInput, createOwnClub, ownClubCandidates } from '../core/ownclub';
import { type Region, clubRanking, leaguesSummary } from '../core/ranking';
import { Rng } from '../core/rng';
import * as W from '../core/world';
import * as MJ from '../core/myplayer';
import * as MM from '../core/mymatch';
import type { AttrKey } from '../core/attributes';
import * as C from '../core/coach';
import * as AD from '../core/advisor';
import type { ActionKey } from '../core/actions';
import { POSITIONS, type Pos, overallAt } from '../core/attributes';
import { archetype } from '../core/archetype';
import { createRealUniverse, readSuperManagerZip, realSummary, type RealData } from '../core/importer';
import { wrapDb } from './adapter';
import type { AdvanceResult, ImportReport, LoadResult, Status } from './protocol';

const MAIN = '/universe.sqlite';
const INCOMING = '/incoming.sqlite';
const BENCH = '/bench.sqlite';
const MAX_SNAPSHOTS = 3;
// Ajustes de escritura; se pueden cambiar desde la dirección (?j=...&s=...) para comparar en la prueba de carga.
let JOURNAL = 'PERSIST';
let SYNC = 'FULL';
let PAGE = 32768;

/* eslint-disable @typescript-eslint/no-explicit-any */
let pool: any;
let raw: any;
let db: Db;
let openMs = 0;
let cancelRequested = false;
let pendingImport: Manifest | null = null;
let pendingReal: RealData | null = null;
let live: ReturnType<typeof prepareLive> = null;
/** v0.38: lo que se sabe del rival por sus otros partidos (se calcula una vez por partido en directo). */
let liveForm: { game: number; lean: number; three: { pct: number; rank: number; n: number } | null } | null = null;

/** v0.34: módulo de SQLite, para que el adaptador llame directamente a sus funciones. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s3: any = null;
function openMain() {
  raw = new pool.OpfsSAHPoolDb(MAIN);
  db = wrapDb(raw, s3);
  // Menos lecturas y escrituras a disco: caché de 32 MB, temporales en memoria y diario reutilizado.
  if (schemaVersion(db) === 0) db.exec('PRAGMA page_size = ' + PAGE); // solo se puede fijar en una base nueva
  db.exec('PRAGMA cache_size = -32000');
  db.exec('PRAGMA temp_store = MEMORY');
  db.rows('PRAGMA journal_mode = ' + JOURNAL);
  db.exec('PRAGMA synchronous = ' + SYNC);
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  // Partidas de versiones anteriores: crear contratos y presupuestos que no existían.
  // Partidas de versiones anteriores: añade clubes europeos, colores, cantera y contratos que falten.
  transaction(db, () => {
    rescaleEconomy(db);
    rebalanceYouth(db);
    initEuroFormat(db);
    fixPorto(db);
    migrateCalendar(db);
    setupWorld(db);
    ensureEconomy(db);
    ensureFreeAgentPool(db);
    RP.applyDataFixes(db);
    const u0 = getUniverse(db);
    if (u0 && !db.rows('SELECT 1 FROM objective WHERE season = ? LIMIT 1', [u0.game_season]).length) seasonSetup(db, u0.game_season, u0.user_club_id, new Rng(u0.seed + 4711));
    assignClauses(db);
  });
  analyzeDb(db);
}

async function init(opts?: { j?: string; s?: string; p?: string }): Promise<Status> {
  if (opts?.p && /^(4096|8192|16384|32768)$/.test(opts.p)) PAGE = Number(opts.p);
  const t0 = performance.now();
  if (opts?.j && /^(DELETE|TRUNCATE|PERSIST|MEMORY)$/.test(opts.j)) JOURNAL = opts.j;
  if (opts?.s && /^(FULL|NORMAL|OFF)$/.test(opts.s)) SYNC = opts.s;
  if (!pool) {
    const sqlite3: any = await sqlite3InitModule();
    s3 = sqlite3;
    try {
      pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'bm-pool', initialCapacity: 16 });
    } catch (e) {
      // Nunca seguimos con una base en memoria: perdería la partida al cerrar.
      throw new Error(
        'Este navegador no permite guardar la partida en el dispositivo (OPFS no disponible). ' +
          'Usa Chrome actualizado y cierra otras pestañas con la app abierta. Detalle: ' + (e as Error).message,
      );
    }
    for (const f of [INCOMING, BENCH]) if (pool.getFileNames().includes(f)) pool.unlink(f);
    openMain();
  }
  openMs = Math.round(performance.now() - t0);
  return status();
}

function dbSize(d: Db): number {
  const pc = Number(d.rows<{ page_count: number }>('PRAGMA page_count')[0]!.page_count);
  const ps = Number(d.rows<{ page_size: number }>('PRAGMA page_size')[0]!.page_size);
  return pc * ps;
}

function tableCounts(d: Db): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of TABLES) out[t] = Number(d.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)[0]!.n);
  return out;
}

function listSnapshots(): Status['snapshots'] {
  return (pool.getFileNames() as string[])
    .filter((n) => n.startsWith('/snap-'))
    .map((name) => {
      // El tamaño va en el nombre para no tener que leer la copia entera.
      const m = /^\/snap-(\d+)-(\d+)-(.+)\.sqlite$/.exec(name);
      return { name, at: Number(m?.[1] ?? 0), reason: (m?.[3] ?? '').replace(/-/g, ' '), bytes: Number(m?.[2] ?? 0) };
    })
    .sort((a, b) => b.at - a.at);
}

function status(): Status {
  return {
    appVersion: APP_VERSION,
    schemaVersion: schemaVersion(db),
    universe: getUniverse(db),
    career: MJ.careerMode(db),
    revision: Number(getSetting(db, 'revision') ?? '0'),
    sizeBytes: dbSize(db),
    counts: tableCounts(db),
    snapshots: listSnapshots(),
    lastExport: getSetting(db, 'lastExport'),
    openMs,
  };
}

async function snapshot(reason: string): Promise<void> {
  if (!getUniverse(db)) return;
  const bytes: Uint8Array = pool.exportFile(MAIN);
  await pool.importDb(`/snap-${Date.now()}-${bytes.length}-${reason}.sqlite`, bytes);
  for (const old of listSnapshots().slice(MAX_SNAPSHOTS)) pool.unlink(old.name);
}

/**
 * v0.24: ranuras de partidas. La partida en juego vive en MAIN; las demás, cada una en /slot-<id de su universo>.sqlite.
 * Al cambiar de partida (o al empezar una nueva o importar otra) la actual se guarda en su ranura, así nunca se pierde.
 */
const SLOT_PREFIX = '/slot-';
const slotFile = (id: string) => `${SLOT_PREFIX}${id.replace(/[^\w-]/g, '')}.sqlite`;
async function ensureCapacity(extra = 3): Promise<void> {
  try { await pool.reserveMinimumCapacity(pool.getFileCount() + extra); } catch { /* el navegador no deja ampliar: se intenta igual */ }
}
async function storeActiveSlot(): Promise<void> {
  const u = getUniverse(db);
  if (!u) return;
  await ensureCapacity();
  const name = slotFile(u.id);
  const bytes: Uint8Array = pool.exportFile(MAIN);
  if (pool.getFileNames().includes(name)) pool.unlink(name);
  await pool.importDb(name, bytes);
}
interface SlotInfo { id: string; name: string; club: string | null; season: number; day: number; phase: string; revision: number; bytes: number; active: boolean }
/** v0.34: en las partidas de «Mi jugador», quién es y dónde juega. */
function careerLabel(d: Db): string | null {
  const st = MJ.getMy(d);
  if (!st) return null;
  const n = d.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [st.pid])[0]?.name ?? 'Mi jugador';
  return `Mi jugador: ${n}${st.place.name ? ` · ${st.place.name}` : ''}`;
}
function readSlot(file: string): SlotInfo | null {
  let r: any = null;
  try {
    r = new pool.OpfsSAHPoolDb(file);
    const d = wrapDb(r);
    const u = getUniverse(d);
    if (!u) return null;
    const club = u.user_club_id ? d.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [u.user_club_id])[0]?.name ?? null : careerLabel(d);
    return { id: u.id, name: u.name, club, season: u.game_season, day: u.game_day, phase: u.phase, revision: Number(getSetting(d, 'revision') ?? '0'), bytes: dbSize(d), active: false };
  } catch {
    return null;
  } finally {
    try { r?.close(); } catch { /* nada */ }
  }
}
function listSlots(): SlotInfo[] {
  const out: SlotInfo[] = [];
  const u = getUniverse(db);
  if (u) {
    const club = u.user_club_id ? db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [u.user_club_id])[0]?.name ?? null : careerLabel(db);
    out.push({ id: u.id, name: u.name, club, season: u.game_season, day: u.game_day, phase: u.phase, revision: Number(getSetting(db, 'revision') ?? '0'), bytes: dbSize(db), active: true });
  }
  for (const f of (pool.getFileNames() as string[]).filter((n) => n.startsWith(SLOT_PREFIX))) {
    const info = readSlot(f);
    if (info && info.id !== u?.id) out.push(info);
  }
  return out;
}
async function switchSlot(id: string): Promise<Status> {
  const u = getUniverse(db);
  if (u?.id === id) return status();
  const file = slotFile(id);
  if (!pool.getFileNames().includes(file)) throw new Error('Esa partida ya no está en el dispositivo.');
  const target: Uint8Array = pool.exportFile(file);
  await storeActiveSlot();
  await replaceMain(target);
  pool.unlink(file);
  return status();
}
function deleteSlot(id: string): SlotInfo[] {
  if (getUniverse(db)?.id === id) throw new Error('No puedes borrar la partida en juego: cambia antes a otra.');
  const file = slotFile(id);
  if (pool.getFileNames().includes(file)) pool.unlink(file);
  return listSlots();
}

async function replaceMain(bytes: Uint8Array): Promise<void> {
  raw.close();
  pool.unlink(MAIN);
  await pool.importDb(MAIN, bytes);
  openMain();
}

/**
 * Prueba de rendimiento en una base aparte (no toca la partida): crea un universo, juega N
 * temporadas completas con el motor real y mide cuánto tarda cada jornada (simular + guardar).
 */
async function loadTest(seasons: number): Promise<LoadResult> {
  cancelRequested = false;
  if (pool.getFileNames().includes(BENCH)) pool.unlink(BENCH);
  const bRaw = new pool.OpfsSAHPoolDb(BENCH);
  const b = wrapDb(bRaw);
  b.exec('PRAGMA page_size = ' + PAGE);
  b.exec('PRAGMA cache_size = -32000');
  b.rows('PRAGMA journal_mode = ' + JOURNAL);
  b.exec('PRAGMA synchronous = ' + SYNC);
  const times: number[] = [];
  const perSeasonAvgMs: number[] = [];
  const t0 = performance.now();
  let sizeBytes = 0;
  let queries: LoadResult['queries'] = [];
  try {
    migrate(b);
    createUniverse(b, { name: 'Prueba', seed: 12345, id: 'bench' });
    chooseClub(b, 1);
    const estimate = seasons * 47;
    for (let s = 0; s < seasons && !cancelRequested; s++) {
      const start = times.length;
      while (!cancelRequested) {
        const t = performance.now();
        const r = advanceDay(b);
        times.push(performance.now() - t);
        postMessage({ event: 'progress', progress: { done: times.length, total: Math.max(estimate, times.length), season: r.season, day: r.day, lastMs: Math.round(times[times.length - 1]!) } });
        await new Promise((res) => setTimeout(res, 0));
        if (r.seasonOver) break;
      }
      const chunk = times.slice(start);
      if (chunk.length) perSeasonAvgMs.push(Math.round(chunk.reduce((x, y) => x + y, 0) / chunk.length));
      if (!cancelRequested && s < seasons - 1) startNewSeason(b);
    }
    sizeBytes = dbSize(b);
    const u = getUniverse(b)!;
    const tq = (name: string, fn: () => unknown) => {
      const t = performance.now();
      const r = fn();
      return { name, ms: Math.round((performance.now() - t) * 10) / 10, rows: Array.isArray(r) ? r.length : 1 };
    };
    queries = [
      tq('Clasificación', () => Q.leagueTable(b, u.game_season, COMP.ACB)),
      tq('Estadísticas avanzadas de toda la liga', () => Q.playerLines(b, u.game_season, COMP.ACB, 'regular')),
      tq('Ficha completa de un jugador', () => [Q.playerDetail(b, 3)]),
      tq('Mapa de tiro de un jugador', () => Q.shotZones(b, 3, u.game_season).mine),
      tq('Hoja de un partido con relato', () => [Q.gameDetail(b, Number(b.rows<{ id: number }>("SELECT id FROM game WHERE home_id = 1 AND status = 'jugado' LIMIT 1")[0]?.id ?? 1))]),
    ];
  } finally {
    bRaw.close();
    pool.unlink(BENCH);
  }
  const sorted = [...times].sort((x, y) => x - y);
  return {
    days: times.length,
    cancelled: cancelRequested,
    totalMs: Math.round(performance.now() - t0),
    avgMs: Math.round(times.reduce((x, y) => x + y, 0) / Math.max(1, times.length)),
    p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
    maxMs: Math.round(sorted[sorted.length - 1] ?? 0),
    perSeasonAvgMs,
    sizeBytes,
    queries,
  };
}

/** Avanza jornadas guardando cada una por separado; se puede detener entre jornadas. */
/**
 * Avanzar: 'day' = el siguiente día con partidos (solo para simular el tuyo); 'mine' = hasta el día de tu próximo partido, sin jugarlo
 * (o hasta el final si ya no te queda ninguno);
 * 'week' = cinco jornadas de liga; 'regular' = hasta los playoffs; 'season' = hasta el final.
 */
async function advance(mode: 'day' | 'mine' | 'week' | 'regular' | 'season'): Promise<AdvanceResult> {
  cancelRequested = false;
  const reports: DayReport[] = [];
  const max = mode === 'day' ? 1 : 400;
  let leagueDays = 0;
  const startPhase = getUniverse(db)?.phase;
  for (let i = 0; i < max && !cancelRequested; i++) {
    // v0.18: «Hasta mi partido» para justo antes (antes lo simulaba): así lo puedes jugar en directo.
    if (mode === 'mine') {
      const u1 = getUniverse(db)!;
      const nd = db.rows<{ d: number | null }>("SELECT MIN(day) AS d FROM game WHERE season = ? AND status = 'pendiente'", [u1.game_season])[0]?.d ?? null;
      if (nd !== null && u1.user_club_id && db.rows("SELECT 1 FROM game WHERE season = ? AND day = ? AND status = 'pendiente' AND (home_id = ? OR away_id = ?) LIMIT 1", [u1.game_season, nd, u1.user_club_id, u1.user_club_id]).length) break;
    }
    const r = advanceDay(db);
    reports.push(r);
    const u0 = getUniverse(db)!;
    let record: string | undefined;
    if (u0.user_club_id) {
      const comp = Q.compOfClub(db, u0.user_club_id);
      const me = standings(db, u0.game_season, comp).find((x) => x.club_id === u0.user_club_id);
      if (me) record = `${me.w}-${me.l}`;
    }
    const last = r.userGame ? `${r.userGame.home} ${r.userGame.homePts}-${r.userGame.awayPts} ${r.userGame.away}` : undefined;
    postMessage({ event: 'progress', progress: { done: i + 1, total: max === 400 ? 0 : max, season: r.season, day: r.day, lastMs: 0, record, last, stage: r.stage } });
    if (r.seasonOver) break;
    if (mode === 'mine' && r.userGame) break;
    if (r.stage === 'regular') leagueDays++;
    if (mode === 'week' && leagueDays >= 5) break;
    const u = getUniverse(db)!;
    // v0.16: «Hasta los playoffs» sigue hasta que empiezan (antes paraba en cualquier día sin partidos de liga,
    // p. ej. un día solo de competición europea).
    if (mode === 'regular' && u.phase !== startPhase) break;
    if (mode === 'regular' && !db.rows("SELECT 1 FROM game WHERE season = ? AND status = 'pendiente' LIMIT 1", [u.game_season]).length) break;
    await new Promise((res) => setTimeout(res, 0));
  }
  return { reports, cancelled: cancelRequested };
}

/** v0.34 «Mi jugador»: avanza día a día hasta que haya algo que ver (o hasta donde se haya pedido). */
async function careerAdvance(step: MJ.CareerStep): Promise<{ stop: string | null; days: number }> {
  cancelRequested = false;
  const t0 = Date.parse(MJ.careerView(db)!.date);
  const span = step === 'semana' ? 7 : step === 'mes' ? 30 : 9999;
  let days = 0;
  // v0.35: un partido a medio jugar se acaba antes de seguir.
  if (MJ.getMy(db)!.match) { const r = MM.finish(db); if (step === 'partido' || r.over || r.stop) return { stop: r.over ? 'fin' : r.stop, days: 1 }; }
  let stop: string | null = MJ.pendingStop(MJ.getMy(db)!);
  while (!stop && !cancelRequested && days < 400) {
    const r = MJ.careerDay(db);
    days++;
    stop = r.stop;
    const u = getUniverse(db)!;
    postMessage({ event: 'progress', progress: { done: days, total: 0, season: u.game_season, day: u.game_day, lastMs: 0, stage: u.phase } });
    if (r.over) { stop = 'fin'; break; }
    if (step === 'partido' && r.played) break;
    if (step === 'grande' && MJ.bigTomorrow(db)) break;
    const d = MJ.today(db);
    if ((Date.parse(d) - t0) / 86_400_000 >= span) break;
    await new Promise((res) => setTimeout(res, 0));
  }
  return { stop, days };
}

async function exportSave(): Promise<{ bytes: Uint8Array; fileName: string }> {
  const u = getUniverse(db);
  if (!u) throw new Error('No hay ninguna partida que exportar.');
  setSetting(db, 'lastExport', new Date().toISOString());
  const dbBytes: Uint8Array = pool.exportFile(MAIN);
  const bytes = await buildSave(dbBytes, {
    schemaVersion: schemaVersion(db),
    engineVersion: ENGINE_VERSION,
    universeId: u.id,
    universeName: u.name,
    revision: Number(getSetting(db, 'revision') ?? '0'),
    gameSeason: u.game_season,
    gameDay: u.game_day,
    tables: tableCounts(db),
  });
  const safe = u.name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'partida';
  return { bytes, fileName: `${safe}-T${u.game_season}-J${u.game_day}-r${getSetting(db, 'revision')}.bmsave` };
}

/** Paso 1 de importar: verifica todo en una copia aparte. La partida actual no se toca. */
async function importCheck(zipBytes: Uint8Array): Promise<ImportReport> {
  pendingImport = null;
  const { manifest, dbBytes } = await readSave(zipBytes);
  if (pool.getFileNames().includes(INCOMING)) pool.unlink(INCOMING);
  await pool.importDb(INCOMING, dbBytes);
  const inRaw = new pool.OpfsSAHPoolDb(INCOMING);
  let migratedFrom: number | null = null;
  try {
    const d = wrapDb(inRaw);
    const check = d.rows<{ integrity_check: string }>('PRAGMA integrity_check')[0]?.integrity_check;
    if (check !== 'ok') throw new Error('La base de datos de la partida está dañada.');
    const v = schemaVersion(d);
    if (v < 1) throw new Error('La partida no tiene un esquema reconocible.');
    const before = v;
    migrate(d); // lanza un error claro si la partida es de una versión más nueva
    if (schemaVersion(d) !== before) migratedFrom = before;
    const u = getUniverse(d);
    if (!u || u.id !== manifest.universeId) throw new Error('El contenido de la partida no coincide con su manifiesto.');
  } catch (e) {
    inRaw.close();
    pool.unlink(INCOMING);
    throw e;
  }
  inRaw.close();
  const local = getUniverse(db);
  const localRevision = local ? Number(getSetting(db, 'revision') ?? '0') : null;
  const relation: ImportReport['relation'] = !local
    ? 'sin-partida-local'
    : local.id !== manifest.universeId
      ? 'otro-universo'
      : manifest.revision > localRevision!
        ? 'mas-reciente'
        : manifest.revision === localRevision
          ? 'igual'
          : 'mas-antigua';
  pendingImport = manifest;
  return { manifest, relation, localRevision, migratedFrom };
}

/** Paso 2: guarda una instantánea de lo actual y sustituye la partida de una vez. */
async function importCommit(): Promise<Status> {
  if (!pendingImport || !pool.getFileNames().includes(INCOMING)) throw new Error('No hay ninguna importación pendiente.');
  await snapshot('antes-de-importar');
  // v0.24: si es otra partida, la actual se queda en su ranura.
  if (getUniverse(db) && getUniverse(db)!.id !== pendingImport.universeId) await storeActiveSlot();
  const bytes: Uint8Array = pool.exportFile(INCOMING);
  await replaceMain(bytes);
  pool.unlink(INCOMING);
  pendingImport = null;
  return status();
}

function inspect(table: string, limit: number, offset: number) {
  if (!(TABLES as readonly string[]).includes(table)) throw new Error('Tabla desconocida.');
  const cols = table === 'game_shots' ? 'game_id, n, length(data) AS bytes' : table === 'game_pbp' ? 'game_id, length(data) AS bytes' : '*';
  return db.rows(`SELECT ${cols} FROM ${table} LIMIT ? OFFSET ?`, [Math.min(200, limit), offset]);
}

const ops: Record<string, (a: any) => unknown> = {
  init,
  status,
  newGame: async ({ name, seed, pack }: { name: string; seed: number; pack?: 'builtin' | RP.RosterPack | null }) => {
    const p = pack === 'builtin' ? RP.BUILTIN_PACK : pack ?? null;
    if (p && pack !== 'builtin') {
      const bad = RP.checkPack(p);
      if (bad) throw new Error(bad);
    }
    await snapshot('antes-de-nueva-partida');
    await storeActiveSlot();
    createUniverse(db, { name, seed, id: crypto.randomUUID(), pack: p });
    if (p && pack !== 'builtin') setSetting(db, 'pack.custom', '1'); // v0.39: con tus plantillas no se revisan medias
    // v0.31: los arreglos de datos (fichajes reales, medias revisadas, Euroliga completa…) ya desde el primer día, no
    // solo al volver a abrir la app.
    transaction(db, () => RP.applyDataFixes(db));
    analyzeDb(db);
    return status();
  },
  /* v0.34: «Mi jugador». */
  careerNew: async ({ name, seed, from }: { name: string; seed: number; from: 'nuevo' | 'actual' }) => {
    await snapshot('antes-de-nueva-partida');
    await storeActiveSlot();
    if (from === 'actual' && getUniverse(db)) {
      // Copia del mundo de la partida en juego (la original queda guardada en su ranura): tu club pasa a llevarlo la IA.
      transaction(db, () => {
        db.exec('UPDATE universe SET id = ?, name = ?, user_club_id = NULL', [crypto.randomUUID(), name]);
        for (const k of ['mj', 'mj.pid', 'mj.boost']) setSetting(db, k, '');
        db.exec('DELETE FROM lineup');
      });
      if (getUniverse(db)!.phase === 'fin') startNewSeason(db);
    } else {
      createUniverse(db, { name, seed, id: crypto.randomUUID(), pack: RP.BUILTIN_PACK });
      transaction(db, () => RP.applyDataFixes(db));
    }
    setSetting(db, 'mj.setup', '1');
    analyzeDb(db);
    return status();
  },
  careerCreate: (c: MJ.CreateSpec) => { MJ.createMyPlayer(db, c); return MJ.careerView(db); },
  careerChoices: ({ kind }: { kind: 'cantera' | 'ncaa' | 'acb' | 'feb' | 'instituto' }) => MJ.startChoices(db, kind),
  careerStart: ({ offer }: { offer: MJ.Offer }) => { MJ.startAt(db, offer); return MJ.careerView(db); },
  career: () => MJ.careerView(db),
  careerAdvance: ({ step }: { step: MJ.CareerStep }) => careerAdvance(step),
  // v0.35: jugar los momentos del partido.
  careerPlay: async () => {
    cancelRequested = false;
    const stop = MJ.pendingStop(MJ.getMy(db)!);
    if (stop) return { state: 'para', stop };
    for (let i = 0; i < 400 && !cancelRequested; i++) {
      const r = MM.matchDay(db);
      if (r) return { ...r };
      const u = getUniverse(db)!;
      postMessage({ event: 'progress', progress: { done: i, total: 0, season: u.game_season, day: u.game_day, lastMs: 0, stage: u.phase } });
      await new Promise((res) => setTimeout(res, 0));
    }
    return { state: 'para', stop: null };
  },
  careerMatch: () => MM.matchView(db),
  careerMoment: ({ option }: { option: number }) => ({ ...MM.play(db, option), view: MM.matchView(db) }),
  careerFinish: () => MM.finish(db),
  careerMeta: ({ key }: { key: string }) => MJ.setMeta(db, key),
  careerDecide: ({ option }: { option: number }) => MJ.decide(db, option),
  careerSpend: ({ attr, n }: { attr: AttrKey; n?: number }) => MJ.spend(db, attr, n ?? 1),
  careerSpendAuto: () => MJ.spendAuto(db),
  careerAuto: ({ on }: { on: boolean }) => MJ.setAuto(db, on),
  careerPlan: ({ focus, load }: { focus: MJ.MyState['focus']; load: MJ.MyState['load'] }) => MJ.setPlan(db, focus, load),
  careerAccept: ({ id }: { id: string }) => MJ.acceptOffer(db, id),
  careerReject: () => MJ.rejectNow(db),
  careerHaggle: ({ id }: { id: string }) => MJ.haggle(db, id),
  careerAskOut: ({ how }: { how: 'traspaso' | 'cesion' }) => MJ.askOut(db, how),
  careerDraft: ({ declare, firstOnly }: { declare: boolean; firstOnly: boolean }) => MJ.setDraft(db, declare, firstOnly),
  careerDraftWork: () => MJ.draftWork(db),
  careerSeason: () => MJ.careerNewSeason(db),
  careerBuy: ({ key }: { key: string }) => MJ.buyGood(db, key),
  careerSell: ({ key }: { key: string }) => MJ.sellGood(db, key),
  careerSponsor: ({ ok }: { ok: boolean }) => MJ.answerSponsor(db, ok),
  careerAgent: ({ key }: { key: MJ.AgentKey }) => MJ.setAgent(db, key),
  careerStorySeen: () => MJ.clearStory(db),
  careerRetire: () => MJ.retireMy(db),
  careerToManager: ({ clubId }: { clubId: number }) => MJ.toManager(db, clubId),
  loadTest: ({ seasons }: { seasons: number }) => loadTest(seasons),
  previewReal: async ({ bytes }: { bytes: Uint8Array }) => {
    pendingReal = await readSuperManagerZip(bytes);
    const d = pendingReal;
    return {
      teams: d.teams.map((t) => ({ name: t.name, code: t.code, players: t.players.length })),
      players: d.teams.reduce((a, t) => a + t.players.length, 0),
      unmatched: d.unmatched,
      prevMatched: d.prevMatched,
      currentDays: d.currentDays,
      files: d.files,
    };
  },
  createReal: async ({ name, seed, fileName }: { name: string; seed: number; fileName: string }) => {
    if (!pendingReal) throw new Error('Primero elige el zip de datos.');
    await snapshot('antes-de-nueva-partida');
    await storeActiveSlot();
    createRealUniverse(db, pendingReal, { name, seed, id: crypto.randomUUID(), fileName });
    pendingReal = null;
    return status();
  },
  real: ({ id }: { id: number }) => realSummary(db, id),
  liveStart: ({ gameId }: { gameId?: number } = {}) => {
    live = prepareLive(db, gameId);
    if (!live) return null;
    const { game, userSide, people, clubs, home, away, options } = live;
    const season = getUniverse(db)!.game_season;
    // Media en cada puesto y arquetipo, para ordenar el banquillo al hacer un cambio.
    const meta: Record<number, { atPos: number[]; arch: string; pos2: string | null; perd: number; intd: number }> = {};
    for (const p of [...home.players, ...away.players]) meta[p.id] = { atPos: POSITIONS.map((pos) => overallAt(p.attrs, p, pos)), arch: archetype(p.attrs, p.pos1, p.height_cm).label, pos2: p.pos2 ?? null, perd: p.attrs.perd, intd: p.attrs.intd };
    return { game, userSide, people, clubs, options, season, meta, roster: [home.players.map((p) => p.id), away.players.map((p) => p.id)] };
  },
  /** v0.38: el plan de ataque del segundo con lo visto hasta ahora (attackplan.ts). */
  attackNow: (x: { court: number[]; opp: number[]; seen: [number, number, number, number][]; foes: [number, number, number, number, number][]; period: number; today: number; now: { set: AP.AtkSet; n: number; pts: number; avg: number } | null }) => {
    if (!live) return null;
    const { home, away, userSide } = live;
    const my = userSide === 0 ? home : away, his = userSide === 0 ? away : home;
    if (!liveForm || liveForm.game !== live.game.id) { const u = getUniverse(db)!; const f = rivalForm(db, his.clubId, my.clubId, u.game_season, live.game.competition_id); liveForm = { game: live.game.id, lean: f.lean, three: f.three }; }
    const names = new Map(live.people.map((p) => [p.id, surnameOf(p.name)]));
    const name = (id: number) => names.get(id) ?? '';
    const seen = new Map(x.seen.map(([id, pts, uses, sec]) => [id, { pts, uses, sec }]));
    const total = Math.max(1, ...x.seen.map((s) => s[3]));
    // Cuentan los que están en pista y lo que ha jugado cada uno.
    const men = (t: EngineTeam, on: number[]) => menOf(t).concat().map((m) => ({ ...m, m: on.includes(m.p.id) ? 0.9 : 0.35 * m.m + 0.3 * Math.min(1, (seen.get(m.p.id)?.sec ?? 0) / total) }));
    const all = (t: EngineTeam, on: number[]) => { const xs = men(t, on); for (const id of on) if (!xs.some((m) => m.p.id === id)) { const p = t.players.find((q) => q.id === id); if (p) xs.push({ p, r: ratings(p.attrs, p.height_cm, 0, p.wingspan_cm), m: 0.9 }); } return xs; };
    const input: AP.AtkInput = { mine: all(my, x.court), theirs: all(his, x.opp), seen, foes: new Map(x.foes.map(([id, fouls, energy, n, pts]) => [id, { fouls, energy, n, pts }])), court: new Set(x.court), oppCourt: new Set(x.opp), period: x.period, today: x.today, allowed: liveForm.lean, now: x.now };
    const v = AP.attackVerdict(input);
    const inside = x.now?.set.focus && x.now.set.focus > 0 ? ['PF', 'C'].includes(my.players.find((p) => p.id === x.now!.set.focus)?.pos1 ?? '') : false;
    return {
      kind: v.kind, why: v.why, set: v.idea?.set ?? null, gain: v.idea ? Math.round(v.idea.gain * 0.73 * 10) / 10 : 0,
      title: v.idea ? AP.setTitle(v.idea.set, name) : null, lines: v.idea ? AP.ideaWhy(v.idea, input, name, liveForm.three ? { three: liveForm.three.pct, rank: liveForm.three.rank, n: liveForm.three.n } : null) : [],
      now: x.now ? AP.setTitle(x.now.set, name, { inside }) : null,
    };
  },
  liveSim: ({ interventions }: { interventions: Intervention[] }) => {
    if (!live) throw new Error('No hay partido en directo preparado.');
    const r = simulateGame(live.home, live.away, live.seed, { pbp: true, timeline: true, interventions });
    return { score: r.score, ot: r.ot, pbp: r.pbp, timeline: r.timeline };
  },
  liveFinish: ({ interventions }: { interventions: Intervention[] }) => {
    if (!live) throw new Error('No hay partido en directo preparado.');
    const gameId = live.game.id;
    const report = advanceDay(db, { interventions, liveGameId: gameId, liveTeams: { home: live.home, away: live.away, seed: live.seed } });
    live = null;
    return { report, gameId };
  },
  allPlayers: () => Q.allPlayers(db),
  office: ({ clubId }: { clubId: number }) => Q.office(db, clubId),
  preview: ({ gameId }: { gameId?: number }) => Q.preview(db, gameId),
  setTactics: ({ clubId: cid, tactics }: { clubId?: number; tactics: Tactics }) => {
    const clubId = cid ?? getUniverse(db)!.user_club_id!;
    transaction(db, () => {
      db.exec('INSERT OR REPLACE INTO tactics (club_id, data) VALUES (?,?)', [clubId, JSON.stringify(tactics)]);
      bumpRevision(db);
    });
    return Q.tactics(db, clubId);
  },
  tendencies: ({ id }: { id: number }) => C.playerTendencies(db, id),
  setTendencies: ({ id, values }: { id: number; values: Record<string, number | null> }) => C.setTendencies(db, id, values),
  renamePlayer: ({ id, name }: { id: number; name: string }) => {
    const n = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (n.length < 2) return { ok: false, message: 'El nombre es demasiado corto.' };
    transaction(db, () => {
      db.exec('UPDATE player SET name = ? WHERE id = ?', [n, id]);
      bumpRevision(db);
    });
    return { ok: true, message: `Nombre cambiado a ${n}.` };
  },
  exportPack: () => RP.exportPack(db),
  draft: ({ season }: { season?: number }) => LG.draftView(db, season),
  organization: ({ clubId }: { clubId: number }) => ORG.organization(db, clubId),
  setStaff: ({ clubId, role, level }: { clubId: number; role: ORG.StaffRole; level: number }) => ORG.setStaff(db, clubId, role, level),
  // v0.43: resumen de temporada y rivalidades.
  recap: ({ season }: { season?: number } = {}) => RC.recapOf(db, season),
  recapSeasons: () => RC.recapSeasons(db),
  rivals: ({ clubId }: { clubId: number }) => RV.rivalsOf(db, clubId),
  // v0.43: entrenadores.
  clock: () => { const u = getUniverse(db); return { season: u?.game_season ?? 0, day: u?.game_day ?? 0, phase: u?.phase ?? 'regular' }; },
  coachList: () => CO.coachList(db),
  coachDetail: ({ id }: { id: number }) => CO.coachDetail(db, id),
  myBench: () => CO.myBench(db),
  coachName: (a: { clubId?: number } | null) => CO.coachNameOf(db, a?.clubId),
  clubCoach: ({ clubId }: { clubId: number }) => CO.clubCoach(db, clubId),
  hireCoach: ({ id, years }: { id: number; years?: number }) => CO.hireCoach(db, id, years),
  renewCoach: ({ years }: { years?: number }) => CO.renewCoach(db, years),
  signYoung: ({ id }: { id: number }) => CO.signYoung(db, id),
  releaseYoung: ({ id }: { id: number }) => CO.releaseYoung(db, id),
  setTicket: ({ clubId, ticket }: { clubId: number; ticket: ORG.Ticket }) => ORG.setTicket(db, clubId, ticket),
  expandArena: ({ clubId }: { clubId: number }) => ORG.expandArena(db, clubId),
  upgradeVip: ({ clubId }: { clubId: number }) => ORG.upgradeVip(db, clubId),
  setArenaAuto: ({ on }: { on: boolean }) => ORG.setArenaAuto(db, on),
  hallOfFame: () => ORG.hallOfFame(db),
  pendingTitles: () => ORG.pendingTitles(db),
  markCelebrated: () => transaction(db, () => ORG.markCelebrated(db)),
  clubLegends: ({ clubId, limit }: { clubId: number; limit?: number }) => ORG.clubLegends(db, clubId, limit ?? 20),
  press: ({ limit }: { limit?: number }) => PRESS.pressFeed(db, limit ?? 30),
  chronicle: ({ gameId }: { gameId: number }) => PRESS.chronicleOf(db, gameId),
  setPositions: ({ id, pos1, pos2 }: { id: number; pos1: Pos; pos2: Pos | null }) => C.setPositions(db, id, pos1, pos2),
  watch: ({ id, on }: { id: number; on: boolean }) => {
    if (on) db.exec('INSERT OR IGNORE INTO watch (player_id, added_season) VALUES (?, (SELECT game_season FROM universe))', [id]);
    else db.exec('DELETE FROM watch WHERE player_id = ?', [id]);
    bumpRevision(db);
    return on;
  },
  setTraining: ({ clubId, training }: { clubId: number; training: W.Training }) => {
    W.setTraining(db, clubId, training);
    return Q.office(db, clubId);
  },
  upgrade: ({ clubId, what }: { clubId: number; what: 'facilities' | 'scouting' }) => W.upgradeClub(db, clubId, what),
  euroChoice: ({ clubId }: { clubId: number }) => EU.euroChoiceInfo(db, clubId),
  chooseEuro: ({ clubId, comp }: { clubId: number; comp: number }) => EU.chooseEuro(db, clubId, comp),
  investors: ({ clubId }: { clubId: number }) => INV.investorsView(db, clubId),
  answerOffer: ({ clubId, id, choice }: { clubId: number; id: string; choice: 'si' | 'no' | 'seguro' }) => INV.answerOffer(db, clubId, id, choice),
  answerNbae: ({ clubId, accept }: { clubId: number; accept: boolean }) => NBE.answerNbae(db, clubId, accept),
  pending: ({ clubId }: { clubId: number }) => PEN.pending(db, clubId),
  nationalOverview: ({ clubId }: { clubId: number }) => NT.nationalOverview(db, clubId),
  nationalTeams: () => NT.nationalTeams(db),
  upgradeAcademy: ({ clubId }: { clubId: number }) => W.upgradeAcademy(db, clubId),
  promoteYouth: ({ clubId, id }: { clubId: number; id: number }) => W.promoteYouth(db, id, clubId),
  releaseYouth: ({ clubId, id }: { clubId: number; id: number }) => W.releaseYouth(db, id, clubId),
  competition: ({ comp }: { comp: number }) => Q.competitionView(db, getUniverse(db)!.game_season, comp),
  clubComps: ({ clubId }: { clubId: number }) => Q.clubCompetitions(db, clubId, getUniverse(db)!.game_season),
  news: ({ clubId, limit }: { clubId: number | null; limit?: number }) => Q.news(db, clubId, limit),
  market: ({ id }: { id: number }) => M.marketInfo(db, id),
  offers: ({ id }: { id: number }) => M.offersFor(db, id),
  finances: ({ clubId }: { clubId: number }) => M.finances(db, clubId),
  sign: ({ clubId, id, salary, years, clause, promise, extras }: { clubId: number; id: number; salary: number; years: number; clause?: number | null; promise?: PromiseTerms | null; extras?: TR.Extras | null }) => deal(id, extras, () => M.signFreeAgent(db, clubId, id, salary, years, clause ?? null, promise ?? null)),
  buy: ({ clubId, id, fee, salary, years, clause, promise, extras }: { clubId: number; id: number; fee: number; salary: number; years: number; clause?: number | null; promise?: PromiseTerms | null; extras?: TR.Extras | null }) => deal(id, extras, () => M.buyPlayer(db, clubId, id, fee, salary, years, clause ?? null, promise ?? null)),
  marketOverview: () => TR.marketOverview(db),
  inbox: ({ clubId }: { clubId: number }) => ({ ...Q.inbox(db, clubId), agents: AG.agentsEnabled(db) }),
  setAgents: ({ on }: { on: boolean }) => AG.setAgents(db, on),
  analysis: ({ id, season }: { id: number; season?: number }) => Q.playerAnalysis(db, id, season ?? getUniverse(db)!.game_season),
  evolution: ({ id }: { id: number }) => Q.playerEvolution(db, id),
  ratingWhy: ({ id }: { id: number }) => Q.ratingWhy(db, id),
  playerImpact: ({ id }: { id: number }) => Q.playerImpact(db, id),
  markRead: ({ clubId, ids }: { clubId: number; ids?: number[] }) => {
    if (ids?.length) db.exec(`UPDATE news SET read = 1 WHERE club_id = ? AND id IN (${ids.map(Number).join(',')})`, [clubId]);
    else db.exec('UPDATE news SET read = 1 WHERE club_id = ?', [clubId]);
    return Q.inbox(db, clubId);
  },
  loanOptions: ({ id }: { id: number }) => CL.loanOptions(db, id, true),
  loanOut: ({ id, clubId, option }: { id: number; clubId: number; option?: boolean }) => CL.loanOut(db, id, clubId, !!option),
  loanIn: ({ id, share, option }: { id: number; share: number; option?: boolean }) => CL.loanIn(db, id, share, !!option),
  optionFee: ({ id }: { id: number }) => CL.optionFee(db, id),
  exerciseOption: ({ id }: { id: number }) => CL.exerciseOption(db, id),
  recallLoan: ({ id }: { id: number }) => CL.recallLoan(db, id),
  loans: ({ clubId }: { clubId: number }) => CL.loansOf(db, clubId),
  precontracts: ({ clubId }: { clubId: number }) => M.precontractView(db, clubId),
  signTemporary: ({ clubId, id, salary, days }: { clubId: number; id: number; salary: number; days: number }) => M.signTemporary(db, clubId, id, salary, days),
  signPrecontract: ({ clubId, id, salary, years, extras }: { clubId: number; id: number; salary: number; years: number; extras?: TR.Extras | null }) => deal(id, extras, () => M.signPrecontract(db, clubId, id, salary, years)),
  cancelPrecontract: ({ clubId, id }: { clubId: number; id: number }) => M.cancelPrecontract(db, clubId, id),
  training: ({ clubId }: { clubId: number }) => CL.trainingOverview(db, clubId),
  setPlan: ({ id, clubId, plan }: { id: number; clubId: number; plan: string | null }) => CL.setIndividualPlan(db, id, clubId, plan),
  board: ({ clubId }: { clubId: number }) => {
    const u = getUniverse(db)!;
    const c = db.rows<{ confidence: number; chemistry: number; cash: number; budget: number }>('SELECT confidence, chemistry, cash, budget FROM club WHERE id = ?', [clubId])[0]!;
    return { ...c, payroll: M.payroll(db, clubId), objective: CL.objectiveOf(db, u.game_season, clubId), last: CL.objectiveOf(db, u.game_season - 1, clubId) };
  },
  money: ({ clubId }: { clubId: number }) => {
    const c = db.rows<{ cash: number; budget: number; budget_extra: number }>('SELECT cash, budget, budget_extra FROM club WHERE id = ?', [clubId])[0]!;
    const u = getUniverse(db)!;
    // v0.16: en verano (temporada terminada), lo de la temporada que viene.
    // v0.24: con caja común, el margen incluye la caja (y en verano, la caja prevista al cerrar la temporada).
    const auto = M.cashAuto(db);
    if (u.phase === 'fin') {
      const nm = M.nextSeasonMoney(db, clubId);
      const cashEnd = M.seasonForecast(db, clubId, u.game_season).cashEnd;
      return { cash: cashEnd, budget: nm.budget, extra: 0, payroll: nm.payroll, next: true, auto, room: nm.budget - nm.payroll + (auto ? Math.max(0, cashEnd) : 0) };
    }
    const pay = M.payroll(db, clubId);
    return { cash: c.cash, budget: c.budget, extra: c.budget_extra, payroll: pay, next: false, auto, ...(() => { const nx = M.moneyPlan(db, clubId)[1]!; return { nextEnd: nx.cashEnd, habit: nx.habit, cover: M.coverSale(db, clubId, -nx.cashEnd) }; })(), room: c.budget - pay + (auto ? Math.max(0, c.cash) : 0) };
  },
  moveCash: ({ clubId, amount }: { clubId: number; amount: number }) => M.moveCash(db, clubId, amount),
  setCashAuto: ({ on }: { on: boolean }) => M.setCashAuto(db, on),
  awards: ({ season }: { season?: number }) => {
    const seasons = [...new Set([...AW.awardSeasons(db), ...db.rows<{ s: number }>('SELECT DISTINCT season AS s FROM month_award').map((r) => r.s)])].sort((a, b) => b - a);
    const sel = season ?? seasons[0] ?? getUniverse(db)!.game_season;
    return { seasons, season: sel, rows: AW.awardsView(db, sel), months: AW.monthAwards(db, sel) };
  },
  records: () => AW.records(db),
  clubHistory: ({ clubId }: { clubId: number }) => AW.clubHistory(db, clubId),
  youthReport: ({ maxAge }: { maxAge?: number }) => AW.youthReport(db, maxAge ?? 21),
  scout: ({ id, clubId }: { id: number; clubId: number }) => AW.scoutPlayer(db, id, clubId),
  signYouth: ({ id, clubId }: { id: number; clubId: number }) => AW.signYouth(db, id, clubId),
  respondOffer: ({ id, action, ask }: { id: number; action: 'aceptar' | 'rechazar' | 'subir'; ask?: number }) => TR.respondOffer(db, id, action, ask),
  tradeValue: (p: TR.TradeProposal) => TR.tradeValue(db, p),
  proposeTrade: (p: TR.TradeProposal) => TR.proposeTrade(db, p),
  sysStats: () => { const u = getUniverse(db); const r = u ? getSetting(db, `sys.${u.game_season}`) : null; return r ? (JSON.parse(r) as number[]) : null; },
  tradeSearch: ({ id }: { id: number }) => TR.tradeSearch(db, id),
  tradeAsk: ({ id }: { id: number }) => TR.tradeAsk(db, id),
  tradeDeal: ({ id, years }: { id: number; years: number }) => TR.tradeDeal(db, id, getUniverse(db)!.user_club_id!, years),
  sponsors: ({ clubId }: { clubId: number }) => { const season = getUniverse(db)!.game_season; const c = db.rows<{ budget: number; budget_extra: number }>('SELECT budget, budget_extra FROM club WHERE id = ?', [clubId])[0]!; return { ...SP.sponsorState(db, clubId, season), base: c.budget - c.budget_extra, generic: FIN.seasonIncome(db, clubId, season, c.budget - c.budget_extra).sponsor }; },
  signSponsors: ({ clubId, ids }: { clubId: number; ids: string[] }) => transaction(db, () => { const r = SP.signSponsors(db, clubId, getUniverse(db)!.game_season, ids); bumpRevision(db); return r; }),
  cups: () => cupsView(db, getUniverse(db)!.game_season),
  clubRanking: ({ region }: { region: Region }) => clubRanking(db, region),
  leaguesSummary: () => leaguesSummary(db),
  posMinutes: ({ clubId }: { clubId: number }) => Q.posMinutes(db, clubId, getUniverse(db)!.game_season),
  trainingLog: ({ clubId }: { clubId: number }) => TRN.trainingLog(db, clubId, getUniverse(db)!.game_season),
  trainingIntensity: ({ clubId }: { clubId: number }) => { const u = getUniverse(db)!; return TRN.intensityOverview(db, clubId, u.game_season, u.game_day); },
  setPlayerIntensity: ({ clubId, id, v }: { clubId: number; id: number; v: TRN.PIntensity }) => transaction(db, () => { TRN.setPlayerIntensity(db, clubId, id, v); bumpRevision(db); return { ok: true, message: 'Guardado.' }; }),
  passportInfo: ({ id }: { id: number }) => PAS.passportInfo(db, id),
  requestPassport: ({ clubId, id, code }: { clubId: number; id: number; code: string }) => transaction(db, () => { const r = PAS.requestPassport(db, clubId, id, code); bumpRevision(db); return r; }),
  answerPassport: ({ clubId, id, code, accept }: { clubId: number; id: number; code: string; accept: boolean }) => transaction(db, () => { const r = PAS.answerOffer(db, clubId, id, code, accept); bumpRevision(db); return r; }),
  originalClubName: ({ clubId }: { clubId: number }) => ORG.originalClubName(db, clubId),
  restoreClubName: ({ clubId }: { clubId: number }) => transaction(db, () => { const n = ORG.restoreClubName(db, clubId); bumpRevision(db); return n; }),
  sell: ({ id, toClub }: { id: number; toClub: number }) => M.sellPlayer(db, id, toClub),
  release: ({ id }: { id: number }) => M.releasePlayer(db, id),
  buyout: ({ id, amount }: { id: number; amount: number }) => M.agreeBuyout(db, id, amount),
  renew: ({ id, salary, years, clause, promise, extras }: { id: number; salary: number; years: number; clause?: number | null; promise?: PromiseTerms | null; extras?: TR.Extras | null }) => deal(id, extras, () => M.renewPlayer(db, id, salary, years, clause ?? null, promise ?? null)),
  scoutRival: ({ gameId }: { gameId: number }) => SC.scoutRival(db, gameId),
  defTable: ({ gameId, plan }: { gameId: number; plan: DefPlan }) => defTable(db, gameId, plan),
  applyAdvice: ({ clubId, advice }: { clubId?: number; advice: SC.Advice }) => SC.applyAdvice(db, clubId ?? getUniverse(db)!.user_club_id!, advice),
  names: ({ ids }: { ids: number[] }) => (ids.length ? db.rows<{ id: number; name: string }>(`SELECT id, name FROM player WHERE id IN (${ids.map(Number).join(',')})`) : []),
  units: ({ clubId }: { clubId: number }) => SC.lineupUnits(db, clubId, getUniverse(db)!.game_season),
  presets: ({ clubId }: { clubId: number }) => SC.presets(db, clubId),
  savePreset: ({ clubId, slot, name, tactics }: { clubId: number; slot: number; name: string; tactics: Tactics }) => SC.savePreset(db, clubId, slot, name, tactics),
  deletePreset: ({ clubId, slot }: { clubId: number; slot: number }) => SC.deletePreset(db, clubId, slot),
  applyPreset: ({ clubId, slot }: { clubId: number; slot: number }) => SC.applyPreset(db, clubId, slot),
  seasonSummary: ({ season }: { season?: number }) => seasonSummary(db, season),
  playerActions: ({ id }: { id: number }) => C.playerActions(db, id),
  setActions: ({ id, acts }: { id: number; acts: (ActionKey | null)[] }) => C.setActions(db, id, acts),
  teamActions: ({ clubId }: { clubId: number }) => C.teamActions(db, clubId),
  suggestions: ({ clubId, f }: { clubId: number; f?: AD.SuggestFilters }) => AD.marketSuggestions(db, clubId, f ?? {}),
  playerStyle: ({ id }: { id: number }) => AD.playerStyle(db, id),
  myStyleWeights: () => AD.myStyleWeights(db),
  entities: ({ texts }: { texts: string[] }) => EN.entitiesIn(db, texts),
  talk: ({ id, kind }: { id: number; kind: PR.TalkKind }) => PR.talkToPlayer(db, id, kind),
  request: ({ id, action, minutes }: { id: number; action: 'vender' | 'prometer' | 'hablar' | 'quitar'; minutes?: number }) => PR.handleRequest(db, id, action, minutes),
  clubs: () => Q.listClubs(db),
  chooseClub: ({ clubId }: { clubId: number }) => {
    chooseClub(db, clubId);
    return status();
  },
  ownClubSlot: ({ league }: { league: 1 | 2 }) => ownClubCandidates(db, league)[0] ?? null,
  createOwnClub: (inp: OwnClubInput) => {
    const r = createOwnClub(db, inp);
    if (!r.ok || !r.clubId) throw new Error(r.message);
    // La IA y los objetivos se rehacen con tu plantilla nueva.
    const u = getUniverse(db)!;
    db.exec('DELETE FROM objective WHERE season = ? AND club_id = ?', [u.game_season, r.clubId]);
    seasonSetup(db, u.game_season, r.clubId, new Rng(u.seed ^ 0x0c1b));
    chooseClub(db, r.clubId);
    return status();
  },
  home: () => Q.home(db),
  lineup: ({ clubId }: { clubId: number }) => Q.lineup(db, clubId),
  tactics: ({ clubId }: { clubId?: number }) => Q.tactics(db, clubId ?? getUniverse(db)!.user_club_id!),
  fits: ({ clubId }: { clubId: number }) => CL.systemFits(loadTeam(db, clubId, getUniverse(db)!.game_season).players),
  setLineup: ({ clubId, starters, roles, shoot, tactics, minutes, posMinutes }: { clubId: number; starters: (number | null)[]; roles: Record<number, Role>; shoot: Record<number, Level>; tactics?: Tactics; minutes?: Record<number, number | null>; posMinutes?: Record<number, Partial<Record<'PG' | 'SG' | 'SF' | 'PF' | 'C', number>> | null> }) => {
    setLineup(db, clubId, starters, roles, shoot, tactics, minutes ?? {}, posMinutes ?? {});
    return Q.lineup(db, clubId);
  },
  advance: ({ mode }: { mode: 'day' | 'mine' | 'week' | 'regular' | 'season' }) => advance(mode),
  newSeason: async () => {
    await snapshot('antes-de-nueva-temporada');
    return startNewSeason(db);
  },
  squad: ({ clubId, filter }: { clubId: number; filter?: 'all' | 'liga' | 'po' | number }) => Q.squad(db, clubId, getUniverse(db)!.game_season, filter ?? 'all'),
  player: ({ id }: { id: number }) => Q.playerDetail(db, id),
  projection: ({ id }: { id: number }) => projection(db, id),
  /** v0.34: parecidos históricos de la NBA (ahora, y en el suelo y el techo si es joven). */
  similar: ({ id }: { id: number }) => { const p = projection(db, id); return similar(db, id, p?.floor ?? null, p?.ceiling ?? null); },
  profile: ({ id }: { id: number }) => playerProfile(db, id),
  attrTop: ({ key, from, scope }: { key: AttrKey | 'ovr'; from?: number; scope?: 'mundo' | 'puesto' | 'liga' }) => attrTop(db, key, from ?? null, scope),
  shotZones: ({ id, season, last }: { id: number; season: number; last?: number }) => Q.shotZones(db, id, season, last),
  schedule: ({ clubId }: { clubId: number }) => Q.clubSchedule(db, clubId, getUniverse(db)!.game_season),
  compDays: ({ comp }: { comp: number }) => Q.compDays(db, getUniverse(db)!.game_season, comp),
  dayGames: ({ comp, day }: { comp: number; day: number }) => Q.dayGames(db, getUniverse(db)!.game_season, comp, day),
  game: ({ id }: { id: number }) => Q.gameDetail(db, id),
  table: ({ comp }: { comp: number }) => Q.leagueTable(db, getUniverse(db)!.game_season, comp),
  leaders: ({ comp, stage }: { comp: number; stage: Q.Stage }) => Q.playerLines(db, getUniverse(db)!.game_season, comp, stage),
  playoffs: ({ comp }: { comp: number }) => Q.playoffs(db, getUniverse(db)!.game_season, comp),
  history: () => Q.history(db),
  exportSave,
  importCheck: ({ bytes }: { bytes: Uint8Array }) => importCheck(bytes),
  importCommit,
  importCancel: () => {
    pendingImport = null;
    if (pool.getFileNames().includes(INCOMING)) pool.unlink(INCOMING);
    return status();
  },
  slots: () => listSlots(),
  switchSlot: ({ id }: { id: string }) => switchSlot(id),
  deleteSlot: ({ id }: { id: string }) => deleteSlot(id),
  snapshotNow: async () => {
    await snapshot('manual');
    return status();
  },
  restoreSnapshot: async ({ name }: { name: string }) => {
    if (!listSnapshots().some((s) => s.name === name)) throw new Error('Esa copia ya no existe.');
    const bytes: Uint8Array = pool.exportFile(name);
    await replaceMain(bytes);
    return status();
  },
  inspect: ({ table, limit, offset }: { table: string; limit: number; offset: number }) => inspect(table, limit, offset),
  reset: async () => {
    raw.close();
    await pool.wipeFiles();
    openMain();
    return status();
  },
};

/** v0.24: un acuerdo con prima u opción de salida: el jugador las tiene en cuenta y, si firma, se guardan. */
function deal<T extends { ok: boolean }>(playerId: number, extras: TR.Extras | null | undefined, fn: () => T): T {
  const r = TR.withExtras(extras ?? null, fn);
  if (r.ok) M.applyDealExtras(db, playerId, extras ?? null);
  return r;
}

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (ev: MessageEvent) => {
  const { id, op, args } = ev.data as { id: number; op: string; args: unknown };
  if (op === 'cancel') {
    cancelRequested = true;
    return;
  }
  queue = queue.then(async () => {
    try {
      const fn = ops[op];
      if (!fn) throw new Error(`Operación desconocida: ${op}`);
      const result = await fn(args);
      // v0.24: caja común: tras un fichaje o una renovación, la caja cubre lo que no quepa en el presupuesto salarial.
      if (result && typeof result === 'object' && (result as { ok?: unknown }).ok === true && op !== 'moveCash') {
        try { if (db) M.settleWages(db); } catch { /* sin partida */ }
      }
      postMessage({ id, ok: true, result });
    } catch (e) {
      postMessage({ id, ok: false, error: (e as Error).message ?? String(e) });
    }
  });
};
