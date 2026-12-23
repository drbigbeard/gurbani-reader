// Preview 7: the save that kept failing on the phone.
// The phone's SQLite plugin keeps one list of open connections. Its consistency check is given
// the connections one JavaScript object knows of and closes or forgets the rest. This stand-in
// follows the plugin's own Android code (CapacitorSQLite.java, checkConnectionsConsistency), so
// the fault shows here as it did on the phone. Nothing here is a phone; see the phone script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const native = { open: new Map<string, Map<string, string>>(), stored: new Map<string, Map<string, string>>() };
(globalThis as Record<string, unknown>).__native = native;

const STUB = 'data:text/javascript,' + encodeURIComponent(`
  const native = () => globalThis.__native;
  export const Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  export const CapacitorSQLite = {};
  export const registerPlugin = () => ({});
  export class SQLiteConnection {
    known = new Set();
    async checkConnectionsConsistency() {
      const held = native().open;
      if (this.known.size === 0) { held.clear(); return { result: false }; }
      if (held.size < this.known.size) { held.clear(); this.known.clear(); return { result: false }; }
      for (const name of [...held.keys()]) if (!this.known.has(name)) held.delete(name);
      const same = held.size === this.known.size && [...held.keys()].every(name => this.known.has(name));
      if (!same) { held.clear(); this.known.clear(); }
      return { result: same };
    }
    async isConnection(name) { return { result: this.known.has(name) }; }
    async createConnection(name) {
      if (!native().stored.has(name)) native().stored.set(name, new Map());
      native().open.set(name, native().stored.get(name));
      this.known.add(name);
      return connection(name);
    }
    async retrieveConnection(name) { if (!this.known.has(name)) throw new Error('No connection ' + name); return connection(name); }
  }
  function connection(name) {
    const rows = () => { const held = native().open.get(name); if (!held) throw new Error('No available connection for database ' + name); return held; };
    return {
      open: async () => { rows(); },
      execute: async () => { rows(); return { changes: { changes: 0 } }; },
      run: async (sql, params) => { rows().set(params[0], params[1]); return { changes: { changes: 1 } }; },
      query: async (sql, params) => { const value = rows().get(params[0]); return { values: value === undefined ? [] : [{ value, value_json: value }] }; },
    };
  }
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

const { phoneSqlite } = await import('../src/lib/phone-sqlite.ts');
const { readPersonalState, writePersonalState } = await import('../src/lib/personal-store.ts');
const { SQLiteConnection } = await import('@capacitor-community/sqlite');
type Doorway = { checkConnectionsConsistency(): Promise<{ result: boolean }>; isConnection(name: string, readonly: boolean): Promise<{ result: boolean }>; createConnection(...args: unknown[]): Promise<{ open(): Promise<void> }>; retrieveConnection(name: string, readonly: boolean): Promise<{ open(): Promise<void> }> };

/** What the reading database does when it opens (mobile-gateway.ts, open()). */
async function openReadingDatabase(sqlite: Doorway) {
  const consistent = await sqlite.checkConnectionsConsistency();
  const existing = await sqlite.isConnection('gurbani_reader_v18', false);
  const db = consistent.result && existing.result
    ? await sqlite.retrieveConnection('gurbani_reader_v18', false)
    : await sqlite.createConnection('gurbani_reader_v18', false, 'no-encryption', 1, false);
  await db.open();
}

const KEY = 'gurbani:personal:v1';

test('a save still lands after the reading database opens', async () => {
  await writePersonalState(KEY, { notes: { a: 'first' } });
  await openReadingDatabase(phoneSqlite as unknown as Doorway);
  await writePersonalState(KEY, { notes: { a: 'second' } });
  assert.deepEqual(await readPersonalState(KEY), { notes: { a: 'second' } });
  assert.equal(native.open.size, 2, 'both databases stay open');
});

test('the old arrangement, a separate doorway for the reading database, is what closed the personal store', async () => {
  await writePersonalState(KEY, { notes: { a: 'third' } });
  await openReadingDatabase(new SQLiteConnection() as unknown as Doorway);
  assert.equal(native.open.has('gurbani_reader_personal'), false, 'the stand-in shows the fault the phone showed');
});

test('a save recovers by itself when the phone has dropped the connection', async () => {
  // Left closed by the test above.
  await writePersonalState(KEY, { notes: { a: 'fourth' } });
  assert.deepEqual(await readPersonalState(KEY), { notes: { a: 'fourth' } });
});

test('only one place in the app makes a doorway to the phone database', () => {
  const lib = fileURLToPath(new URL('../src/', import.meta.url));
  const makers: string[] = [];
  const walk = (dir: string) => { for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory()) walk(path);
    else if (/\.tsx?$/u.test(entry.name) && /new SQLiteConnection\(/u.test(readFileSync(path, 'utf8'))) makers.push(entry.name);
  } };
  walk(lib.replace(/\/$/u, ''));
  assert.deepEqual(makers, ['phone-sqlite.ts']);
});
