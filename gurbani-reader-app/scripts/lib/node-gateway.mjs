// Test tool only: runs the app's real database gateway in Node against a reading database file,
// so search, naming and reading queries can be checked without a phone or a browser.
// The gateway source is loaded unchanged; only the phone's SQLite plugin is replaced by node:sqlite.
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const STUB = 'data:text/javascript,' + encodeURIComponent(
  'export const Capacitor={isNativePlatform:()=>false};export const CapacitorSQLite={};export class SQLiteConnection{constructor(){}}');
let hooked = false;
function hook() {
  if (hooked) return; hooked = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (/^@capacitor(-community)?\//.test(specifier)) return { url: STUB, shortCircuit: true };
      if (/\.sql(\?raw)?$/.test(specifier) && context.parentURL?.startsWith('file:')) {
        const text = readFileSync(fileURLToPath(new URL(specifier.replace(/\?raw$/, ''), context.parentURL)), 'utf8');
        return { url: 'data:text/javascript,' + encodeURIComponent('export default ' + JSON.stringify(text)), shortCircuit: true };
      }
      if (/^\.\.?\//.test(specifier) && context.parentURL?.startsWith('file:') && !/\.(m?js|ts|json)$/.test(specifier)) {
        const base = fileURLToPath(new URL(specifier, context.parentURL));
        for (const ext of ['.ts', '.tsx', '/index.ts']) if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
}

export async function openGateway(dbPath = process.env.GURBANI_DB ?? resolve(root, 'public/assets/databases/gurbani_reader_v18SQLite.db')) {
  hook();
  const mod = await import(pathToFileURL(resolve(root, 'src/lib/mobile-gateway.ts')).href);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const connection = { query: async (sql, params = []) => ({ values: db.prepare(sql).all(...params) }) };
  class NodeGateway extends mod.MobileCorpusGateway { db() { return Promise.resolve(connection); } }
  return { gateway: new NodeGateway(), db, close: () => db.close() };
}
