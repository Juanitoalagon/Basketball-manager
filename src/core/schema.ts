import { ATTR_KEYS } from './attributes';

/**
 * Esquema de la base de datos y migraciones numeradas.
 * Regla: nunca se edita una migración ya publicada; se añade otra al final.
 */

export const APP_VERSION = '0.43.0';
export const FORMAT_VERSION = 1;
/** Hasta la fase 3 no hay motor real: los partidos de prueba son sintéticos. */
export const ENGINE_VERSION = '0.1';

/** Interfaz mínima de base de datos. La implementan SQLite en el navegador y en las pruebas. */
export interface Stmt {
  run(bind: unknown[]): void;
  finalize(): void;
}
export interface Db {
  exec(sql: string, bind?: unknown[]): void;
  rows<T = Record<string, unknown>>(sql: string, bind?: unknown[]): T[];
  prepare(sql: string): Stmt;
}

/**
 * Transacción. Si ya hay una abierta (una operación que llama a otra), se usa un punto de guardado:
 * así una función puede usarse sola o dentro de otra sin romper nada.
 */
const depth = new WeakMap<object, number>();
let spN = 0;
export function transaction<T>(db: Db, fn: () => T): T {
  const d = depth.get(db) ?? 0;
  const sp = d > 0 ? `sp${++spN}` : null;
  db.exec(sp ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
  depth.set(db, d + 1);
  try {
    const out = fn();
    db.exec(sp ? `RELEASE ${sp}` : 'COMMIT');
    return out;
  } catch (e) {
    db.exec(sp ? `ROLLBACK TO ${sp}` : 'ROLLBACK');
    if (sp) db.exec(`RELEASE ${sp}`);
    throw e;
  } finally {
    depth.set(db, d);
  }
}

const BOX_COLS =
  'sec INTEGER NOT NULL, pts INTEGER NOT NULL, fgm2 INTEGER NOT NULL, fga2 INTEGER NOT NULL, ' +
  'fgm3 INTEGER NOT NULL, fga3 INTEGER NOT NULL, ftm INTEGER NOT NULL, fta INTEGER NOT NULL, ' +
  'orb INTEGER NOT NULL, drb INTEGER NOT NULL, ast INTEGER NOT NULL, stl INTEGER NOT NULL, ' +
  'blk INTEGER NOT NULL, tov INTEGER NOT NULL, pf INTEGER NOT NULL, fd INTEGER NOT NULL, ' +
  'blka INTEGER NOT NULL, pm INTEGER NOT NULL';

export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'esquema inicial',
    sql: `
      CREATE TABLE universe (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, seed INTEGER NOT NULL,
        created_at TEXT NOT NULL, game_season INTEGER NOT NULL, game_day INTEGER NOT NULL,
        engine_version TEXT NOT NULL
      );
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);

      CREATE TABLE competition (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, country TEXT, tier INTEGER
      );
      CREATE TABLE club (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL, country TEXT NOT NULL,
        reputation INTEGER NOT NULL, budget INTEGER NOT NULL, competition_id INTEGER REFERENCES competition(id)
      );
      CREATE TABLE player (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, birth_year INTEGER NOT NULL, height_cm INTEGER NOT NULL,
        pos1 TEXT NOT NULL, pos2 TEXT, club_id INTEGER REFERENCES club(id),
        origin TEXT NOT NULL CHECK (origin IN ('real','generado')), ext_ids TEXT
      );
      CREATE INDEX player_club ON player(club_id);

      CREATE TABLE season (year INTEGER PRIMARY KEY, status TEXT NOT NULL);
      CREATE TABLE game (
        id INTEGER PRIMARY KEY, season INTEGER NOT NULL, competition_id INTEGER NOT NULL, day INTEGER NOT NULL,
        home_id INTEGER NOT NULL, away_id INTEGER NOT NULL, home_pts INTEGER, away_pts INTEGER,
        seed INTEGER NOT NULL, engine_version TEXT NOT NULL, status TEXT NOT NULL
      );
      CREATE INDEX game_season_day ON game(season, day);
      CREATE INDEX game_home ON game(season, home_id);
      CREATE INDEX game_away ON game(season, away_id);
      CREATE TABLE game_player_box (
        game_id INTEGER NOT NULL, player_id INTEGER NOT NULL, club_id INTEGER NOT NULL, ${BOX_COLS},
        PRIMARY KEY (game_id, player_id)
      ) WITHOUT ROWID;
      -- Sin índice por jugador a propósito: obligaría a reescribir páginas dispersas en cada jornada.
      -- Los partidos de un jugador se buscan por los partidos de su club (game_home / game_away).
      CREATE TABLE game_shots (game_id INTEGER PRIMARY KEY, n INTEGER NOT NULL, data BLOB NOT NULL);

      CREATE TABLE player_season_stats (
        player_id INTEGER NOT NULL, season INTEGER NOT NULL, competition_id INTEGER NOT NULL, club_id INTEGER NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('real','sim')), gp INTEGER NOT NULL, ${BOX_COLS},
        PRIMARY KEY (season, competition_id, player_id, club_id, source)
      ) WITHOUT ROWID;
      CREATE INDEX pss_player ON player_season_stats(player_id, season);
      CREATE TABLE shot_zone_stats (
        player_id INTEGER NOT NULL, season INTEGER NOT NULL, competition_id INTEGER NOT NULL, zone INTEGER NOT NULL,
        fga INTEGER NOT NULL, fgm INTEGER NOT NULL,
        PRIMARY KEY (season, competition_id, player_id, zone)
      ) WITHOUT ROWID;
      CREATE INDEX szs_player ON shot_zone_stats(player_id);

      CREATE TABLE import_batch (
        id INTEGER PRIMARY KEY, file_name TEXT NOT NULL, sha256 TEXT NOT NULL, origin TEXT NOT NULL, imported_at TEXT NOT NULL
      );
    `,
  },
];

const BOX2 =
  'sec INTEGER NOT NULL DEFAULT 0, pts INTEGER NOT NULL DEFAULT 0, fgm2 INTEGER NOT NULL DEFAULT 0, fga2 INTEGER NOT NULL DEFAULT 0, ' +
  'fgm3 INTEGER NOT NULL DEFAULT 0, fga3 INTEGER NOT NULL DEFAULT 0, ftm INTEGER NOT NULL DEFAULT 0, fta INTEGER NOT NULL DEFAULT 0, ' +
  'orb INTEGER NOT NULL DEFAULT 0, drb INTEGER NOT NULL DEFAULT 0, ast INTEGER NOT NULL DEFAULT 0, stl INTEGER NOT NULL DEFAULT 0, ' +
  'blk INTEGER NOT NULL DEFAULT 0, tov INTEGER NOT NULL DEFAULT 0, pf INTEGER NOT NULL DEFAULT 0, fd INTEGER NOT NULL DEFAULT 0, ' +
  'blka INTEGER NOT NULL DEFAULT 0, pm INTEGER NOT NULL DEFAULT 0';

MIGRATIONS.push({
  version: 2,
  name: 'modelo de juego: jugadores, motor, liga',
  // La versión 0.1 solo tenía universos de prueba sintéticos: se descartan.
  sql: `
    DROP TABLE IF EXISTS shot_zone_stats; DROP TABLE IF EXISTS player_season_stats; DROP TABLE IF EXISTS game_shots;
    DROP TABLE IF EXISTS game_player_box; DROP TABLE IF EXISTS game; DROP TABLE IF EXISTS season;
    DROP TABLE IF EXISTS player; DROP TABLE IF EXISTS club; DROP TABLE IF EXISTS competition; DROP TABLE IF EXISTS universe;
    DELETE FROM settings;

    CREATE TABLE universe (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, seed INTEGER NOT NULL, created_at TEXT NOT NULL,
      game_season INTEGER NOT NULL, game_day INTEGER NOT NULL, phase TEXT NOT NULL,
      user_club_id INTEGER, engine_version TEXT NOT NULL
    );
    CREATE TABLE competition (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL, kind TEXT NOT NULL, country TEXT, tier INTEGER
    );
    CREATE TABLE club (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL, city TEXT NOT NULL, country TEXT NOT NULL,
      reputation INTEGER NOT NULL, budget INTEGER NOT NULL, competition_id INTEGER REFERENCES competition(id)
    );
    CREATE TABLE player (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, nationality TEXT NOT NULL, birth_year INTEGER NOT NULL,
      height_cm INTEGER NOT NULL, weight_kg INTEGER NOT NULL, wingspan_cm INTEGER NOT NULL, hand TEXT NOT NULL,
      pos1 TEXT NOT NULL, pos2 TEXT, club_id INTEGER REFERENCES club(id), number INTEGER,
      potential INTEGER NOT NULL, potential_est INTEGER NOT NULL, retired INTEGER NOT NULL DEFAULT 0,
      origin TEXT NOT NULL CHECK (origin IN ('real','generado')), ext_ids TEXT
    );
    CREATE INDEX player_club ON player(club_id);
    CREATE TABLE player_attributes (
      player_id INTEGER NOT NULL, season INTEGER NOT NULL, ovr INTEGER NOT NULL,
      ${ATTR_KEYS.map((k) => `${k} INTEGER NOT NULL`).join(', ')},
      PRIMARY KEY (player_id, season)
    ) WITHOUT ROWID;

    CREATE TABLE season (year INTEGER PRIMARY KEY, status TEXT NOT NULL);
    CREATE TABLE game (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, competition_id INTEGER NOT NULL, stage TEXT NOT NULL,
      day INTEGER NOT NULL, series_id INTEGER, home_id INTEGER NOT NULL, away_id INTEGER NOT NULL,
      home_pts INTEGER, away_pts INTEGER, ot INTEGER NOT NULL DEFAULT 0,
      seed INTEGER NOT NULL, engine_version TEXT, status TEXT NOT NULL
    );
    CREATE INDEX game_day ON game(season, day);
    CREATE INDEX game_home ON game(season, home_id);
    CREATE INDEX game_away ON game(season, away_id);
    CREATE TABLE game_team_box (
      game_id INTEGER NOT NULL, club_id INTEGER NOT NULL, poss INTEGER NOT NULL, ${BOX2},
      PRIMARY KEY (game_id, club_id)
    ) WITHOUT ROWID;
    CREATE TABLE game_player_box (
      game_id INTEGER NOT NULL, player_id INTEGER NOT NULL, club_id INTEGER NOT NULL, gs INTEGER NOT NULL, ${BOX2},
      PRIMARY KEY (game_id, player_id)
    ) WITHOUT ROWID;
    CREATE TABLE game_shots (game_id INTEGER PRIMARY KEY, n INTEGER NOT NULL, data BLOB NOT NULL);
    CREATE TABLE game_pbp (game_id INTEGER PRIMARY KEY, data BLOB NOT NULL);
    CREATE TABLE playoff_series (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, competition_id INTEGER NOT NULL, round INTEGER NOT NULL, slot INTEGER NOT NULL,
      high_id INTEGER NOT NULL, low_id INTEGER NOT NULL, high_seed INTEGER NOT NULL, low_seed INTEGER NOT NULL,
      best_of INTEGER NOT NULL, high_wins INTEGER NOT NULL DEFAULT 0, low_wins INTEGER NOT NULL DEFAULT 0, winner_id INTEGER
    );
    CREATE TABLE season_result (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, champion_id INTEGER, runner_up_id INTEGER, regular_first_id INTEGER,
      PRIMARY KEY (season, competition_id)
    );

    CREATE TABLE player_season_stats (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, stage TEXT NOT NULL, player_id INTEGER NOT NULL, club_id INTEGER NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('real','sim')), gp INTEGER NOT NULL DEFAULT 0, gs INTEGER NOT NULL DEFAULT 0, ${BOX2},
      PRIMARY KEY (season, competition_id, stage, player_id, club_id, source)
    ) WITHOUT ROWID;
    CREATE INDEX pss_player ON player_season_stats(player_id, season);
    CREATE TABLE shot_zone_stats (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, player_id INTEGER NOT NULL, zone INTEGER NOT NULL,
      fga INTEGER NOT NULL, fgm INTEGER NOT NULL,
      PRIMARY KEY (season, competition_id, player_id, zone)
    ) WITHOUT ROWID;
    CREATE INDEX szs_player ON shot_zone_stats(player_id);
  `,
});

MIGRATIONS.push({
  version: 3,
  name: 'quinteto y roles; datos reales importados',
  sql: `
    CREATE TABLE lineup (
      club_id INTEGER NOT NULL, player_id INTEGER NOT NULL, slot INTEGER, role TEXT NOT NULL DEFAULT 'rot',
      shoot TEXT NOT NULL DEFAULT 'normal',
      PRIMARY KEY (club_id, player_id)
    ) WITHOUT ROWID;
    CREATE TABLE tactics (club_id INTEGER PRIMARY KEY, data TEXT NOT NULL);
    ALTER TABLE player ADD COLUMN estimated TEXT;
    CREATE TABLE real_game_line (
      batch_id INTEGER NOT NULL, season INTEGER NOT NULL, competition TEXT NOT NULL, day INTEGER NOT NULL, game_ext TEXT NOT NULL,
      player_id INTEGER NOT NULL, team TEXT NOT NULL, opponent TEXT, home INTEGER, win INTEGER, team_pts REAL, opp_pts REAL,
      min REAL, val REAL, sm_pts REAL,
      PRIMARY KEY (season, competition, game_ext, player_id)
    ) WITHOUT ROWID;
    CREATE INDEX rgl_player ON real_game_line(player_id, season);
    CREATE TABLE real_prediction (
      batch_id INTEGER NOT NULL, season INTEGER NOT NULL, day INTEGER NOT NULL, player_id INTEGER NOT NULL,
      prediction REAL, horizon REAL, price REAL, broker REAL, avg REAL,
      PRIMARY KEY (season, day, player_id)
    ) WITHOUT ROWID;
  `,
});

MIGRATIONS.push({
  version: 4,
  name: 'mercado, contratos, economía, lesiones, moral y noticias',
  sql: `
    CREATE TABLE contract (player_id INTEGER PRIMARY KEY, club_id INTEGER NOT NULL, salary INTEGER NOT NULL, until INTEGER NOT NULL);
    CREATE INDEX contract_club ON contract(club_id);
    ALTER TABLE club ADD COLUMN cash INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE player ADD COLUMN morale INTEGER NOT NULL DEFAULT 70;
    ALTER TABLE player ADD COLUMN injury_games INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE player ADD COLUMN injury TEXT;
    CREATE TABLE transfer (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, day INTEGER NOT NULL, player_id INTEGER NOT NULL,
      from_club INTEGER, to_club INTEGER, fee INTEGER NOT NULL DEFAULT 0, salary INTEGER, until INTEGER, kind TEXT NOT NULL
    );
    CREATE INDEX transfer_player ON transfer(player_id);
    CREATE TABLE news (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, day INTEGER NOT NULL, club_id INTEGER, player_id INTEGER,
      kind TEXT NOT NULL, text TEXT NOT NULL
    );
    CREATE INDEX news_club ON news(club_id, id);
    CREATE TABLE club_season_finance (
      season INTEGER NOT NULL, club_id INTEGER NOT NULL, budget INTEGER NOT NULL, wages INTEGER NOT NULL,
      prizes INTEGER NOT NULL DEFAULT 0, transfers_in INTEGER NOT NULL DEFAULT 0, transfers_out INTEGER NOT NULL DEFAULT 0,
      cash_end INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (season, club_id)
    ) WITHOUT ROWID;
  `,
});

MIGRATIONS.push({
  version: 5,
  name: 'copa, competiciones europeas, entrenamiento, cantera, ojeadores y colores',
  sql: `
    ALTER TABLE club ADD COLUMN colors TEXT;
    ALTER TABLE club ADD COLUMN facilities INTEGER NOT NULL DEFAULT 3;
    ALTER TABLE club ADD COLUMN scouting INTEGER NOT NULL DEFAULT 2;
    ALTER TABLE club ADD COLUMN training TEXT;
    ALTER TABLE game ADD COLUMN round INTEGER;
    ALTER TABLE player ADD COLUMN youth INTEGER NOT NULL DEFAULT 0; -- club de la cantera (0 = ninguno)
    CREATE TABLE comp_group (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, club_id INTEGER NOT NULL, grp TEXT NOT NULL,
      PRIMARY KEY (season, competition_id, club_id)
    ) WITHOUT ROWID;
    UPDATE game SET round = day WHERE stage = 'regular';
  `,
});

MIGRATIONS.push({
  version: 6,
  name: 'tendencias de jugador, cláusulas, negociaciones, ofertas, premios, seguimiento y ojeo',
  sql: `
    CREATE TABLE player_tendency (
      player_id INTEGER NOT NULL, key TEXT NOT NULL, value INTEGER NOT NULL,
      PRIMARY KEY (player_id, key)
    ) WITHOUT ROWID;
    ALTER TABLE contract ADD COLUMN clause INTEGER; -- cláusula de rescisión en euros (NULL = sin cláusula)
    CREATE TABLE negotiation (
      player_id INTEGER NOT NULL, club_id INTEGER NOT NULL, season INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, mood INTEGER NOT NULL DEFAULT 100,
      PRIMARY KEY (player_id, club_id, season)
    ) WITHOUT ROWID;
    CREATE TABLE market_offer (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, day INTEGER NOT NULL,
      player_id INTEGER NOT NULL, from_club INTEGER NOT NULL, to_club INTEGER NOT NULL,
      fee INTEGER NOT NULL, swap_player_id INTEGER, status TEXT NOT NULL DEFAULT 'pendiente',
      expires_day INTEGER NOT NULL, note TEXT
    );
    CREATE INDEX market_offer_status ON market_offer(status, to_club);
    CREATE TABLE award (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, award TEXT NOT NULL, rank INTEGER NOT NULL,
      player_id INTEGER NOT NULL, club_id INTEGER, value REAL,
      PRIMARY KEY (season, competition_id, award, rank)
    ) WITHOUT ROWID;
    CREATE INDEX award_player ON award(player_id);
    CREATE TABLE watch (player_id INTEGER PRIMARY KEY, added_season INTEGER NOT NULL);
    CREATE TABLE scouted (player_id INTEGER PRIMARY KEY, season INTEGER NOT NULL, potential INTEGER NOT NULL);
  `,
});

MIGRATIONS.push({
  version: 7,
  name: 'tiros defendidos, cansancio, química, minutos, entrenamiento individual, cesiones, directiva y bandeja',
  sql: `
    ALTER TABLE game_player_box ADD COLUMN dfga INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE game_player_box ADD COLUMN dfgm INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE game_team_box ADD COLUMN dfga INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE game_team_box ADD COLUMN dfgm INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE player_season_stats ADD COLUMN dfga INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE player_season_stats ADD COLUMN dfgm INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE player ADD COLUMN fatigue REAL NOT NULL DEFAULT 0; -- cansancio acumulado (0-1)
    ALTER TABLE player ADD COLUMN mood_note TEXT;                 -- por qué está contento o no
    ALTER TABLE club ADD COLUMN chemistry REAL NOT NULL DEFAULT 50;
    ALTER TABLE club ADD COLUMN confidence REAL NOT NULL DEFAULT 60; -- confianza de la directiva
    ALTER TABLE lineup ADD COLUMN minutes INTEGER;                -- minutos objetivo (NULL = automático)
    ALTER TABLE news ADD COLUMN read INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE news ADD COLUMN action TEXT;                      -- JSON: a dónde lleva el mensaje
    CREATE TABLE player_training (player_id INTEGER PRIMARY KEY, plan TEXT NOT NULL, since INTEGER NOT NULL);
    CREATE TABLE loan (
      player_id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, club_id INTEGER NOT NULL,
      season INTEGER NOT NULL, share REAL NOT NULL, day INTEGER NOT NULL
    );
    CREATE TABLE objective (
      season INTEGER NOT NULL, club_id INTEGER NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
      result TEXT, delta REAL, PRIMARY KEY (season, club_id)
    ) WITHOUT ROWID;
  `,
});

MIGRATIONS.push({
  version: 8,
  name: 'caja para salarios, negociación que cede y lesiones curadas en verano',
  sql: `
    ALTER TABLE club ADD COLUMN budget_extra INTEGER NOT NULL DEFAULT 0; -- caja pasada a salarios esta temporada
    ALTER TABLE negotiation ADD COLUMN give REAL NOT NULL DEFAULT 0;     -- cuánto ha cedido ya (fracción)
    UPDATE player SET injury_games = MAX(0, injury_games - 40) WHERE (SELECT phase FROM universe LIMIT 1) = 'fin';
    UPDATE player SET injury = NULL WHERE injury_games = 0;
  `,
});

MIGRATIONS.push({
  version: 9,
  name: 'ligas extranjeras, NBA y NCAA, ingresos, promesas, peticiones de salida, quintetos y planes tácticos',
  sql: `
    ALTER TABLE game ADD COLUMN date TEXT;                     -- fecha propia (partidos de simulación rápida)
    CREATE INDEX game_status ON game(season, status);
    ALTER TABLE club_season_finance ADD COLUMN gate INTEGER NOT NULL DEFAULT 0;    -- taquilla
    ALTER TABLE club_season_finance ADD COLUMN sponsor INTEGER NOT NULL DEFAULT 0; -- patrocinio
    ALTER TABLE club_season_finance ADD COLUMN costs INTEGER NOT NULL DEFAULT 0;   -- gastos fijos
    ALTER TABLE club ADD COLUMN gate INTEGER NOT NULL DEFAULT 0;                   -- taquilla de la temporada en curso
    ALTER TABLE player ADD COLUMN wants_out INTEGER NOT NULL DEFAULT 0;            -- ha pedido salir
    ALTER TABLE player ADD COLUMN unhappy INTEGER NOT NULL DEFAULT 0;              -- partidos seguidos descontento
    ALTER TABLE player ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;               -- en la lista de transferibles
    ALTER TABLE player ADD COLUMN last_talk INTEGER;                               -- día de la última charla
    CREATE TABLE promise (
      player_id INTEGER PRIMARY KEY, club_id INTEGER NOT NULL, season INTEGER NOT NULL,
      kind TEXT NOT NULL, minutes INTEGER NOT NULL, strikes INTEGER NOT NULL DEFAULT 0, broken INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE lineup_unit (
      season INTEGER NOT NULL, club_id INTEGER NOT NULL, five TEXT NOT NULL,
      sec INTEGER NOT NULL DEFAULT 0, pf INTEGER NOT NULL DEFAULT 0, pa INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (season, club_id, five)
    ) WITHOUT ROWID;
    CREATE TABLE tactic_preset (club_id INTEGER NOT NULL, slot INTEGER NOT NULL, name TEXT NOT NULL, tactics TEXT NOT NULL, PRIMARY KEY (club_id, slot));
  `,
});

MIGRATIONS.push({
  version: 10,
  name: 'draft, cuerpo técnico, pabellón y afición, mundo que evoluciona e historia del club',
  sql: `
    CREATE TABLE draft_pick (
      season INTEGER NOT NULL, pick INTEGER NOT NULL, club_id INTEGER NOT NULL, player_id INTEGER NOT NULL,
      ovr INTEGER NOT NULL, potential INTEGER NOT NULL, age INTEGER NOT NULL, from_club INTEGER,
      PRIMARY KEY (season, pick)
    ) WITHOUT ROWID;
    ALTER TABLE club ADD COLUMN staff TEXT;                          -- JSON: niveles del cuerpo técnico
    ALTER TABLE club ADD COLUMN arena INTEGER NOT NULL DEFAULT 3;    -- nivel del pabellón (1-5)
    ALTER TABLE club ADD COLUMN ticket TEXT NOT NULL DEFAULT 'auto'; -- precio de las entradas
    ALTER TABLE club ADD COLUMN fans REAL NOT NULL DEFAULT 50;       -- ánimo de la afición (0-100)
    ALTER TABLE club ADD COLUMN base_name TEXT;                      -- nombre sin patrocinador
    CREATE TABLE hall_of_fame (player_id INTEGER PRIMARY KEY, season INTEGER NOT NULL, club_id INTEGER, reason TEXT NOT NULL);
    CREATE TABLE retired_number (club_id INTEGER NOT NULL, number INTEGER NOT NULL, player_id INTEGER NOT NULL, season INTEGER NOT NULL, PRIMARY KEY (club_id, number)) WITHOUT ROWID;
  `,
});

MIGRATIONS.push({
  version: 11,
  name: 'minutos por puesto',
  sql: `
    ALTER TABLE lineup ADD COLUMN pos_minutes TEXT;               -- JSON {PG: 20, SG: 8}: minutos objetivo por puesto
  `,
});

MIGRATIONS.push({
  version: 12,
  name: 'precontratos',
  sql: `
    CREATE TABLE precontract (
      player_id INTEGER PRIMARY KEY, club_id INTEGER NOT NULL, salary INTEGER NOT NULL, years INTEGER NOT NULL,
      season INTEGER NOT NULL, day INTEGER NOT NULL
    );
  `,
});

MIGRATIONS.push({
  version: 13,
  name: 'forma y charlas',
  sql: `
    ALTER TABLE player ADD COLUMN form REAL NOT NULL DEFAULT 0;          -- estado de forma (−10 a 10)
    ALTER TABLE player ADD COLUMN accept_min REAL;                       -- minutos que ha aceptado tras una charla
    ALTER TABLE player ADD COLUMN accept_left INTEGER NOT NULL DEFAULT 0; -- partidos que le dura esa aceptación
    ALTER TABLE precontract ADD COLUMN cond TEXT;                        -- 'draft': se anula si sale en 1.ª ronda
  `,
});

MIGRATIONS.push({
  version: 14,
  name: 'acciones de ataque',
  sql: `
    CREATE TABLE player_actions (
      player_id INTEGER PRIMARY KEY, a1 TEXT, a2 TEXT, a3 TEXT    -- NULL = automática
    );
    CREATE TABLE player_action_stats (
      player_id INTEGER NOT NULL, season INTEGER NOT NULL, club_id INTEGER NOT NULL, action TEXT NOT NULL,
      uses INTEGER NOT NULL DEFAULT 0, pts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, season, club_id, action)
    ) WITHOUT ROWID;
  `,
});

MIGRATIONS.push({
  version: 15,
  name: 'retiradas anunciadas y contratos temporales',
  sql: `
    ALTER TABLE player ADD COLUMN retiring INTEGER;       -- temporada al final de la cual se retira (anunciado)
    ALTER TABLE contract ADD COLUMN until_date TEXT;      -- contrato temporal: fecha en que termina
  `,
});

MIGRATIONS.push({
  version: 16,
  name: 'longevidad',
  sql: `
    ALTER TABLE player ADD COLUMN longevity INTEGER NOT NULL DEFAULT -1; -- años que tarda de más en notar la edad (-1: sin asignar)
  `,
});

MIGRATIONS.push({
  version: 17,
  name: 'canteras, personalidad y selecciones',
  sql: `
    ALTER TABLE club ADD COLUMN academy INTEGER NOT NULL DEFAULT 0;   -- nivel de la cantera (1-5; 0: sin asignar)
    ALTER TABLE player ADD COLUMN youth_since INTEGER;                 -- temporada en que entró en una cantera española
    ALTER TABLE player ADD COLUMN traits TEXT;                         -- rasgos de personalidad (JSON; NULL: sin asignar)
    ALTER TABLE player ADD COLUMN traits_known INTEGER NOT NULL DEFAULT 0; -- cuántos rasgos conoce el usuario
    CREATE TABLE nt_game (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, tag TEXT NOT NULL, stage TEXT NOT NULL,
      home TEXT NOT NULL, away TEXT NOT NULL, home_pts INTEGER NOT NULL, away_pts INTEGER NOT NULL
    );
    CREATE TABLE nt_box (
      game_id INTEGER NOT NULL, player_id INTEGER NOT NULL, nation TEXT NOT NULL,
      min REAL NOT NULL, pts INTEGER NOT NULL, reb INTEGER NOT NULL, ast INTEGER NOT NULL, pir INTEGER NOT NULL,
      PRIMARY KEY (game_id, player_id)
    ) WITHOUT ROWID;
    CREATE INDEX nt_box_player ON nt_box(player_id);
  `,
});

MIGRATIONS.push({
  version: 18,
  name: 'negociación y pabellón',
  sql: `
    ALTER TABLE contract ADD COLUMN bonus INTEGER NOT NULL DEFAULT 0;     -- prima por objetivos (por temporada)
    ALTER TABLE contract ADD COLUMN opt_out INTEGER NOT NULL DEFAULT 0;   -- opción de salida del jugador
    ALTER TABLE precontract ADD COLUMN bonus INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE precontract ADD COLUMN opt_out INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE club ADD COLUMN vip INTEGER NOT NULL DEFAULT 0;           -- palcos y servicios del pabellón (0-3)
  `,
});

MIGRATIONS.push({
  version: 19,
  name: 'récords del club',
  sql: `
    CREATE INDEX IF NOT EXISTS gpb_club ON game_player_box(club_id);
    -- v0.26: con cada jugador en pista: segundos, posesiones y puntos a favor y en contra (net rating en pista).
    CREATE TABLE player_onoff (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, player_id INTEGER NOT NULL, club_id INTEGER NOT NULL,
      sec REAL NOT NULL DEFAULT 0, poss REAL NOT NULL DEFAULT 0, pf INTEGER NOT NULL DEFAULT 0, pa INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (season, competition_id, player_id, club_id)
    ) WITHOUT ROWID;
  `,
});

MIGRATIONS.push({
  version: 20,
  name: 'movimientos de caja',
  sql: `
    CREATE TABLE IF NOT EXISTS cash_log (
      id INTEGER PRIMARY KEY, season INTEGER NOT NULL, day INTEGER NOT NULL, delta INTEGER NOT NULL, cash_after INTEGER NOT NULL, reason TEXT
    );
    CREATE TRIGGER IF NOT EXISTS cash_log_t AFTER UPDATE OF cash ON club
    WHEN NEW.id = (SELECT user_club_id FROM universe LIMIT 1) AND NEW.cash <> OLD.cash
    BEGIN
      INSERT INTO cash_log (season, day, delta, cash_after, reason)
      VALUES ((SELECT game_season FROM universe LIMIT 1), (SELECT game_day FROM universe LIMIT 1), NEW.cash - OLD.cash, NEW.cash, (SELECT value FROM settings WHERE key = 'cash.reason'));
      DELETE FROM settings WHERE key = 'cash.reason';
    END;
    -- v0.27: MVP de cada partido y jugador del mes.
    CREATE TABLE IF NOT EXISTS game_mvp (game_id INTEGER PRIMARY KEY, player_id INTEGER NOT NULL, club_id INTEGER NOT NULL, value REAL);
    CREATE INDEX IF NOT EXISTS game_mvp_player ON game_mvp(player_id);
    CREATE TABLE IF NOT EXISTS month_award (
      season INTEGER NOT NULL, competition_id INTEGER NOT NULL, month TEXT NOT NULL, player_id INTEGER NOT NULL, club_id INTEGER, value REAL,
      PRIMARY KEY (season, competition_id, month)
    ) WITHOUT ROWID;
    -- v0.27: segundos en cada puesto (para ver el reparto de minutos por posición).
    ALTER TABLE player_onoff ADD COLUMN pos_sec TEXT;
  `,
});

/** v0.31: cesiones con opción de compra (precio fijado al cederlo; NULL = sin opción). */
MIGRATIONS.push({
  version: 21,
  name: 'opción de compra en las cesiones',
  sql: `ALTER TABLE loan ADD COLUMN option_fee INTEGER;`,
});

/** v0.32: contratos dobles NBA / G League (franquicia NBA dueña de los derechos; NULL = contrato normal). */
MIGRATIONS.push({
  version: 22,
  name: 'contratos dobles NBA / G League',
  sql: `ALTER TABLE contract ADD COLUMN two_way INTEGER;`,
});

MIGRATIONS.push({
  version: 23,
  name: 'índices para agentes libres y partidos por competición',
  // v0.34: buscar agentes libres recorría a todos los retirados; y contar partidos de una liga, los de toda la temporada.
  sql: `
    CREATE INDEX IF NOT EXISTS player_free ON player(id) WHERE club_id IS NULL AND retired = 0 AND youth = 0;
    CREATE INDEX IF NOT EXISTS game_comp ON game(season, competition_id, stage, status);
    CREATE INDEX IF NOT EXISTS pss_club ON player_season_stats(club_id, season);
  `,
});

MIGRATIONS.push({
  version: 24,
  name: 'motivos de los cambios de media',
  // v0.35: cada vez que la media de un jugador cambia queda apuntado por qué (forma, entreno, edad, crecimiento…).
  sql: `
    CREATE TABLE rating_log (
      player_id INTEGER NOT NULL, season INTEGER NOT NULL, day INTEGER NOT NULL, kind TEXT NOT NULL, delta INTEGER NOT NULL, detail TEXT
    );
    CREATE INDEX rating_log_player ON rating_log(player_id, season);
  `,
});
MIGRATIONS.push({
  version: 25,
  name: 'cambiar de equipo borra el enfado',
  // v0.37: quien pidió salir y cambia de club (o queda libre) empieza de cero. Antes, si llegaba con un precontrato, por
  // fin de contrato o en algún otro caso, seguía «pidiendo salir» en su equipo nuevo. Con un disparador vale para todos
  // los caminos. Y se arreglan los que ya estaban así: los que no pidieron salir de su club actual después de llegar.
  sql: `
    CREATE TRIGGER IF NOT EXISTS player_move_t AFTER UPDATE OF club_id ON player WHEN NEW.club_id IS NOT OLD.club_id
    BEGIN
      UPDATE player SET wants_out = 0, unhappy = 0, listed = 0, accept_min = NULL, accept_left = 0, morale = MAX(morale, 65),
        mood_note = CASE WHEN NEW.club_id IS NULL THEN 'Sin equipo' ELSE 'Recién llegado' END WHERE id = NEW.id;
    END;
    UPDATE player SET wants_out = 0, unhappy = 0, listed = 0, morale = MAX(morale, 65) WHERE club_id IS NULL AND (wants_out > 0 OR listed > 0 OR unhappy > 0);
    UPDATE player SET wants_out = 0, unhappy = 0, listed = 0, morale = MAX(morale, 65) WHERE wants_out > 0 AND NOT EXISTS (
      SELECT 1 FROM news n WHERE n.player_id = player.id AND n.club_id = player.club_id AND (n.text LIKE '%ide salir%' OR n.text LIKE '%ide el traspaso%')
        AND NOT EXISTS (SELECT 1 FROM transfer t WHERE t.player_id = player.id AND t.to_club = player.club_id AND t.kind <> 'renovacion' AND (t.season > n.season OR (t.season = n.season AND t.day > n.day))));
  `,
});
MIGRATIONS.push({
  version: 26,
  name: 'puesto en el draft de cada jugador y finales igualados',
  // v0.38: se rellena solo con cada elección (y si luego se corre un puesto); los reales, en draftinfo.ts.
  sql: `
    ALTER TABLE player ADD COLUMN draft_year INTEGER;
    ALTER TABLE player ADD COLUMN draft_no INTEGER;
    CREATE TABLE player_late (season INTEGER NOT NULL, player_id INTEGER NOT NULL, gp INTEGER NOT NULL DEFAULT 0, pts INTEGER NOT NULL DEFAULT 0, fga INTEGER NOT NULL DEFAULT 0, fgm INTEGER NOT NULL DEFAULT 0, fta INTEGER NOT NULL DEFAULT 0, ftm INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (season, player_id)) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS draft_ins_t AFTER INSERT ON draft_pick BEGIN UPDATE player SET draft_year = NEW.season, draft_no = NEW.pick WHERE id = NEW.player_id; END;
    CREATE TRIGGER IF NOT EXISTS draft_upd_t AFTER UPDATE OF pick ON draft_pick BEGIN UPDATE player SET draft_no = NEW.pick WHERE id = NEW.player_id; END;
    CREATE TRIGGER IF NOT EXISTS draft_del_t AFTER DELETE ON draft_pick WHEN EXISTS (SELECT 1 FROM player WHERE id = OLD.player_id AND draft_year = OLD.season) BEGIN UPDATE player SET draft_no = 0 WHERE id = OLD.player_id; END;
    UPDATE player SET draft_no = 0, draft_year = (SELECT MAX(t.season) FROM transfer t WHERE t.player_id = player.id AND t.kind = 'universidad') WHERE id IN (SELECT player_id FROM transfer WHERE kind = 'universidad');
    UPDATE player SET draft_year = (SELECT d.season FROM draft_pick d WHERE d.player_id = player.id ORDER BY d.season LIMIT 1), draft_no = (SELECT d.pick FROM draft_pick d WHERE d.player_id = player.id ORDER BY d.season LIMIT 1) WHERE id IN (SELECT player_id FROM draft_pick);
  `,
});
MIGRATIONS.push({
  version: 27,
  name: 'entrenadores',
  // v0.43: rivalry = calor ganado en la partida entre dos clubes (a < b); game.crowd = público; season_recap = resumen guardado.
  // Entrenador principal de cada club, los que están sin equipo y los jóvenes de la cantera. coach_log guarda su
  // historia: temporadas (victorias, derrotas y título) y movimientos. birth_year NULL = edad sin dato.
  sql: `
    CREATE TABLE coach (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, nat TEXT NOT NULL, birth_year INTEGER, club_id INTEGER, role TEXT NOT NULL DEFAULT 'libre',
      atk INTEGER NOT NULL, def INTEGER NOT NULL, dev INTEGER NOT NULL, game INTEGER NOT NULL, man INTEGER NOT NULL, ovr INTEGER NOT NULL, pot INTEGER NOT NULL,
      off_sys TEXT, def_sys TEXT, salary INTEGER NOT NULL DEFAULT 0, until INTEGER, since_season INTEGER, since_day INTEGER NOT NULL DEFAULT 0,
      origin TEXT NOT NULL DEFAULT 'generado', source TEXT, note TEXT, player_id INTEGER, retired INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX coach_club ON coach(club_id, role);
    CREATE TABLE coach_log (
      id INTEGER PRIMARY KEY, coach_id INTEGER NOT NULL, season INTEGER NOT NULL, day INTEGER NOT NULL DEFAULT 0, club_id INTEGER, competition_id INTEGER,
      kind TEXT NOT NULL, w INTEGER NOT NULL DEFAULT 0, l INTEGER NOT NULL DEFAULT 0, title TEXT
    );
    CREATE INDEX coach_log_coach ON coach_log(coach_id, season);
    CREATE TABLE rivalry (a INTEGER NOT NULL, b INTEGER NOT NULL, heat REAL NOT NULL, why TEXT, PRIMARY KEY (a, b)) WITHOUT ROWID;
    ALTER TABLE game ADD COLUMN crowd INTEGER;
    CREATE TABLE season_recap (season INTEGER NOT NULL, club_id INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (season, club_id)) WITHOUT ROWID;
  `,
});
/** v0.35: apunta un cambio de media con su motivo. */
export type RatingKind = 'forma' | 'entreno' | 'crece' | 'edad' | 'asienta' | 'explota' | 'plan';
export function logRating(db: Db, playerId: number, season: number, day: number, kind: RatingKind, delta: number, detail: string | null = null): void {
  if (delta) db.exec('INSERT INTO rating_log(player_id, season, day, kind, delta, detail) VALUES (?,?,?,?,?,?)', [playerId, season, day, kind, delta, detail]);
}

/** v0.34 «Mi jugador»: lo que el motor necesita saber de él (id, confianza del entrenador y riesgo de lesión). */
export interface MyBoost { id: number; imp: number; inj: number }
export function myBoost(db: Db): MyBoost | null {
  const v = getSetting(db, 'mj.boost');
  return v ? (JSON.parse(v) as MyBoost) : null;
}
/** Id del jugador del usuario, o −1 en una partida de mánager (para excluirlo de lo que hace la IA). */
export const myId = (db: Db): number => Number(getSetting(db, 'mj.pid') || -1);

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export function schemaVersion(db: Db): number {
  return Number(db.rows<{ user_version: number }>('PRAGMA user_version')[0]?.user_version ?? 0);
}

/** Aplica las migraciones pendientes. Devuelve la versión final. */
export function migrate(db: Db): number {
  const current = schemaVersion(db);
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `La partida usa el esquema ${current} y esta app solo conoce hasta el ${SCHEMA_VERSION}. Actualiza la app.`,
    );
  }
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    transaction(db, () => {
      db.exec(m.sql);
      db.exec('INSERT INTO schema_migrations(version, name, applied_at) VALUES (?,?,?)', [
        m.version,
        m.name,
        new Date().toISOString(),
      ]);
      db.exec(`PRAGMA user_version = ${m.version}`);
    });
  }
  return SCHEMA_VERSION;
}

export const TABLES = [
  'rivalry', 'season_recap', 'coach', 'coach_log', 'player_late', 'rating_log', 'universe', 'settings', 'schema_migrations', 'competition', 'club', 'player', 'player_attributes', 'season', 'game',
  'game_team_box', 'game_player_box', 'game_shots', 'game_pbp', 'playoff_series', 'season_result',
  'player_season_stats', 'shot_zone_stats', 'import_batch', 'lineup', 'tactics', 'real_game_line', 'real_prediction', 'contract', 'transfer', 'news', 'club_season_finance', 'comp_group',
  'player_tendency', 'negotiation', 'market_offer', 'award', 'watch', 'scouted', 'player_training', 'loan', 'objective',
  'promise', 'lineup_unit', 'tactic_preset', 'draft_pick', 'hall_of_fame', 'retired_number', 'precontract', 'player_actions', 'player_action_stats', 'player_onoff', 'cash_log', 'game_mvp', 'month_award',
] as const;
/** Tablas de la partida (todas menos ajustes y migraciones): se vacían al crear un universo. */
export const GAME_TABLES = ['rivalry', 'season_recap', 'coach', 'coach_log', 'player_late', 'rating_log', 'game_mvp', 'month_award', 'cash_log', 'player_onoff', 'player_actions', 'player_action_stats', 'precontract', 'draft_pick', 'hall_of_fame', 'retired_number', 'promise', 'lineup_unit', 'tactic_preset', 'player_training', 'loan', 'objective', 'player_tendency', 'negotiation', 'market_offer', 'award', 'watch', 'scouted', 'comp_group', 'lineup', 'tactics', 'real_game_line', 'real_prediction', 'contract', 'transfer', 'news', 'club_season_finance', 'shot_zone_stats', 'player_season_stats', 'season_result', 'playoff_series', 'game_pbp', 'game_shots', 'game_player_box', 'game_team_box', 'game', 'season', 'player_attributes', 'player', 'club', 'competition', 'universe', 'import_batch'];

/**
 * v0.34: estadísticas de las tablas para que SQLite elija bien los índices. Sin ellas, sumar los minutos de un jugador
 * recorría a todos los de la temporada. Tarda milésimas; se hace al abrir y al empezar cada temporada.
 */
export function analyzeDb(db: Db): void {
  db.exec('PRAGMA analysis_limit = 1000');
  db.exec('ANALYZE');
}

export function getSetting(db: Db, key: string): string | null {
  return db.rows<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])[0]?.value ?? null;
}
/** v0.27: motivo del próximo movimiento de la caja de tu club (lo apunta el disparador de cash_log). */
export function cashReason(db: Db, reason: string): void {
  db.exec("INSERT INTO settings(key, value) VALUES ('cash.reason', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [reason]);
}
export function setSetting(db: Db, key: string, value: string): void {
  db.exec('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    key,
    value,
  ]);
}
/** Cada guardado confirmado sube la revisión; sirve para saber qué copia es más reciente. */
export function bumpRevision(db: Db): number {
  const r = Number(getSetting(db, 'revision') ?? '0') + 1;
  setSetting(db, 'revision', String(r));
  return r;
}
