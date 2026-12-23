import { Capacitor } from '@capacitor/core';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { phoneSqlite } from './phone-sqlite';

const DATABASE = 'gurbani_reader_personal';
const VERSION = 1;
const sqlite = phoneSqlite;
let connection: Promise<SQLiteDBConnection> | null = null;

const PERSONAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS user_state (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookmark (
  id TEXT PRIMARY KEY NOT NULL,
  reference_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_note (
  id TEXT PRIMARY KEY NOT NULL,
  reference_json TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_collection (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS collection_item (
  collection_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  reference_json TEXT NOT NULL,
  item_order INTEGER NOT NULL,
  PRIMARY KEY (collection_id, item_id)
);
CREATE TABLE IF NOT EXISTS saved_search (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  query_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reading_history (
  id TEXT PRIMARY KEY NOT NULL,
  reference_json TEXT NOT NULL,
  visited_at TEXT NOT NULL
);`;

export function personalStoreSupported() { return Capacitor.isNativePlatform(); }

export async function readPersonalState<T>(key: string): Promise<T | null> {
  if (!personalStoreSupported()) return null;
  const db = await openPersonalDatabase();
  const result = await db.query('SELECT value_json AS value FROM user_state WHERE key = ?', [key]);
  const raw = result.values?.[0]?.value;
  if (typeof raw !== 'string') return null;
  return JSON.parse(raw) as T;
}

let pending=Promise.resolve();
function serial(action:()=>Promise<void>){
  const next=pending.then(action);
  pending=next.catch(()=>{});
  return next;
}

export function writePersonalState<T>(key:string,value:T){
  return serial(()=>writeOne(key,value));
}

export function restorePair(personal:unknown,preferences:unknown){
  const keys=['gurbani:personal:v1','gurbani:preferences:v3'];
  const data=[JSON.stringify(personal),JSON.stringify(preferences)];
  return serial(async()=>{
    if(!personalStoreSupported()){
      const old=keys.map(k=>localStorage.getItem(k));
      try{
        keys.forEach((k,i)=>localStorage.setItem(k,data[i]));
        if(keys.some((k,i)=>localStorage.getItem(k)!==data[i]))throw new Error('Restore could not be verified.');
      }catch(error){
        keys.forEach(k=>localStorage.removeItem(k));
        old.forEach((v,i)=>{if(v!==null)localStorage.setItem(keys[i],v)});
        throw error;
      }
      return;
    }
    const db=await openPersonalDatabase();
    const now=new Date().toISOString();
    await db.beginTransaction();
    try{
      await db.run('INSERT OR REPLACE INTO user_state(key,value_json,updated_at) VALUES (?,?,?),(?,?,?)',
        [keys[0],data[0],now,keys[1],data[1],now],false);
      for(const [i,k] of keys.entries()){
        const row=await db.query('SELECT value_json FROM user_state WHERE key=?',[k]);
        if(row.values?.[0]?.value_json!==data[i])throw new Error('Restore could not be verified.');
      }
      await db.commitTransaction();
    }catch(error){await db.rollbackTransaction();throw error}
  });
}

async function writeOne<T>(key: string, value: T): Promise<void> {
  if (!personalStoreSupported()) return;
  const write = async () => {
    const db = await openPersonalDatabase();
    await db.run(`INSERT INTO user_state(key, value_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), new Date().toISOString()]);
  };
  try { await write(); }
  catch {
    // The phone may have dropped the connection (the app was in the background, say).
    // Open it afresh and try once more before reporting a failed save.
    connection = null;
    await write();
  }
}

async function openPersonalDatabase(): Promise<SQLiteDBConnection> {
  if (connection) return connection;
  connection = (async () => {
    const consistent = await sqlite.checkConnectionsConsistency();
    const exists = await sqlite.isConnection(DATABASE, false);
    const db = consistent.result && exists.result
      ? await sqlite.retrieveConnection(DATABASE, false)
      : await sqlite.createConnection(DATABASE, false, 'no-encryption', VERSION, false);
    await db.open();
    await db.execute(PERSONAL_SCHEMA, true);
    return db;
  })();
  try { return await connection; }
  catch (error) { connection=null; throw error; }
}
