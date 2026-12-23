import type { Db } from '../core/schema';

/** Sentencias preparadas que se guardan (las que llevan listas de ids cambian siempre: se van las menos usadas). */
const MAX_CACHED = 400;

/**
 * Adapta una base de datos de SQLite-WASM (API oo1) a la interfaz del núcleo.
 * v0.34: las sentencias se preparan una vez y se reutilizan. Antes se preparaba cada una en cada uso (más de 300.000
 * veces en 25 días de juego). Si se le pasa `sqlite3`, además lee y escribe los valores llamando directamente a las
 * funciones de SQLite (sin las comprobaciones de la API de objetos en cada columna).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function wrapDb(raw: any, sqlite3?: any): Db {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Cached = { st: any; ptr: number; names: string[]; params: number };
  const cache = new Map<string, Cached>();
  /** null: varias instrucciones o texto con «;» dentro; esas van por exec, como siempre. */
  const get = (sql: string): Cached | null => {
    const c = cache.get(sql);
    if (c) {
      cache.delete(sql);
      cache.set(sql, c);
      return c;
    }
    const semi = sql.indexOf(';');
    if (semi >= 0 && sql.slice(semi + 1).trim() !== '') return null;
    // Las de transacciones y esquema no se guardan.
    if (!/^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|REPLACE)\b/i.test(sql)) return null;
    const st = raw.prepare(sql);
    const n = { st, ptr: Number(st.pointer), names: st.columnCount ? (st.getColumnNames([]) as string[]) : [], params: Number(st.parameterCount) };
    cache.set(sql, n);
    if (cache.size > MAX_CACHED) {
      const [k, old] = cache.entries().next().value as [string, Cached];
      cache.delete(k);
      old.st.finalize();
    }
    return n;
  };
  /** Con SELECT * la tabla puede haber cambiado de columnas (migraciones): se vuelve a preparar. */
  const clear = () => {
    for (const c of cache.values()) c.st.finalize();
    cache.clear();
  };
  const X = sqlite3?.wasm?.exports;
  const fast = !!X?.sqlite3_step && !!X.sqlite3_column_double && !!X.sqlite3_bind_int && !!X.sqlite3_bind_double && !!X.sqlite3_bind_null;
  const cstr = sqlite3?.wasm?.cstrToJs as ((p: number) => string) | undefined;
  const bindAll = (c: Cached, bind: readonly unknown[]) => {
    if (!fast) { if (bind.length) c.st.bind(bind); return; }
    for (let i = 0; i < c.params; i++) {
      const v = bind[i];
      let rc = 0;
      if (typeof v === 'number') rc = Number.isInteger(v) && v >= -2147483648 && v <= 2147483647 ? X.sqlite3_bind_int(c.ptr, i + 1, v) : Number.isInteger(v) ? (c.st.bind(i + 1, v), 0) : X.sqlite3_bind_double(c.ptr, i + 1, v);
      else if (v === null || v === undefined) rc = X.sqlite3_bind_null(c.ptr, i + 1);
      else c.st.bind(i + 1, v); // textos, blobs y lo que falte: como siempre
      if (rc) raw.checkRc(rc);
    }
  };
  /** true si hay fila. */
  const step = (c: Cached): boolean => {
    if (!fast) return c.st.step();
    const rc = X.sqlite3_step(c.ptr);
    if (rc === 100) return true;
    if (rc !== 101) raw.checkRc(rc);
    return false;
  };
  const value = (c: Cached, i: number): unknown => {
    if (!fast) return c.st.get(i);
    switch (X.sqlite3_column_type(c.ptr, i)) {
      case 1: case 2: return X.sqlite3_column_double(c.ptr, i);
      case 3: return cstr!(X.sqlite3_column_text(c.ptr, i));
      case 5: return null;
      default: { // blob: copia propia
        const n = X.sqlite3_column_bytes(c.ptr, i);
        const p = Number(X.sqlite3_column_blob(c.ptr, i));
        return sqlite3.wasm.heap8u().slice(p, p + n);
      }
    }
  };
  const reset = (c: Cached) => { if (fast) X.sqlite3_reset(c.ptr); else c.st.reset(true); };
  return {
    exec(sql, bind) {
      const c = get(sql);
      if (!c) {
        if (/\b(CREATE|ALTER|DROP|VACUUM|ATTACH|DETACH)\b/i.test(sql)) clear();
        raw.exec(bind ? { sql, bind } : sql);
        return;
      }
      try {
        if (c.params) bindAll(c, bind ?? []);
        while (step(c)) { /* sin resultado */ }
      } finally {
        reset(c);
      }
    },
    rows(sql, bind) {
      const c = get(sql);
      if (!c) return raw.exec({ sql, ...(bind ? { bind } : {}), rowMode: 'object', returnValue: 'resultRows' });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const out: any[] = [];
      try {
        if (c.params) bindAll(c, bind ?? []);
        const { names } = c;
        while (step(c)) {
          const o: Record<string, unknown> = {};
          for (let i = 0; i < names.length; i++) o[names[i]!] = value(c, i);
          out.push(o);
        }
      } finally {
        reset(c);
      }
      return out;
    },
    prepare(sql) {
      const st = raw.prepare(sql);
      return {
        run(bind) {
          st.bind(bind);
          st.step();
          st.reset();
        },
        finalize() {
          st.finalize();
        },
      };
    },
  };
}
