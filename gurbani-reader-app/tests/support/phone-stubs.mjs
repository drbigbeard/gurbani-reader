// Test tool only. Stands in for the phone's plugins so the app's own backup and personal-store
// code can be run in Node unchanged. The personal store is given a real SQLite database held in
// memory, so a transaction that is rolled back here is rolled back as it would be on a phone.
// A test switches faults on through globalThis.__phone.
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function startPhone({ native = true } = {}) {
  const db = new DatabaseSync(':memory:');
  const phone = {
    native, db, files: {}, shared: null,
    /** 'run' makes the next write fail as a full disk would; 'readback' makes the phone return something else than was written. */
    fault: null,
    connection: {
      open: async () => {},
      execute: async sql => { db.exec(sql); return { changes: { changes: 0 } }; },
      query: async (sql, params = []) => {
        const values = db.prepare(sql).all(...params);
        if (phone.fault === 'readback' && /SELECT value_json FROM user_state/u.test(sql)) return { values: values.map(row => ({ ...row, value_json: String(row.value_json).slice(0, -2) })) };
        return { values };
      },
      run: async (sql, params = []) => {
        if (phone.fault === 'run') throw new Error('database or disk is full');
        return { changes: { changes: Number(db.prepare(sql).run(...params).changes) } };
      },
      beginTransaction: async () => { db.exec('BEGIN'); },
      commitTransaction: async () => { db.exec('COMMIT'); },
      rollbackTransaction: async () => { db.exec('ROLLBACK'); },
    },
  };
  globalThis.__phone = phone;
  const STUB = 'data:text/javascript,' + encodeURIComponent(`
    const phone = () => globalThis.__phone;
    export const Capacitor = { isNativePlatform: () => Boolean(phone().native), getPlatform: () => (phone().native ? 'android' : 'web') };
    export const Directory = { Cache: 'CACHE' };
    export const Encoding = { UTF8: 'utf8' };
    export const Filesystem = { writeFile: async o => { phone().files[o.path] = o.data; }, getUri: async o => ({ uri: 'file:///cache/' + o.path }) };
    export const Share = { share: async o => { phone().shared = o; } };
    export const CapacitorSQLite = {};
    export class SQLiteConnection {
      async checkConnectionsConsistency() { return { result: false }; }
      async isConnection() { return { result: false }; }
      async createConnection() { return phone().connection; }
      async retrieveConnection() { return phone().connection; }
    }
    export const registerPlugin = () => ({});
  `);
  registerHooks({
    resolve(specifier, context, next) {
      if (/^@capacitor(-community)?\//u.test(specifier)) return { url: STUB, shortCircuit: true };
      if (/^\.\.?\//u.test(specifier) && context.parentURL?.startsWith('file:') && !/\.(m?js|ts|tsx|json)$/u.test(specifier)) {
        const base = fileURLToPath(new URL(specifier, context.parentURL));
        for (const ext of ['.ts', '.tsx', '/index.ts']) if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  return phone;
}

/** A browser's localStorage, with a switch that makes the nth write from now fail as a full store would. */
export function fakeLocalStorage() {
  const held = new Map();
  const store = {
    failOnWrite: 0, writes: 0,
    getItem: key => (held.has(key) ? held.get(key) : null),
    setItem: (key, value) => { store.writes += 1; if (store.failOnWrite && store.writes === store.failOnWrite) throw new Error('QuotaExceededError'); held.set(key, String(value)); },
    removeItem: key => { held.delete(key); },
  };
  return store;
}
