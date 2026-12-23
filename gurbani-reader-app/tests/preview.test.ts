import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const path=process.env.GURBANI_DB??'public/assets/databases/gurbani_reader_v18SQLite.db';
const db=existsSync(path)?new DatabaseSync(path,{readOnly:true}):null;
const count=(sql:string)=>Number(Object.values(db!.prepare(sql).get()!)[0]);
for(const [title,query,n] of [
 ['all portable references retained','SELECT COUNT(*) FROM stable_line_reference',69191],
 ['one opening per unit','SELECT count(distinct unit_id) FROM display_line WHERE lead=1',6521],
 ['Bhai Gurdas Ji Vaaran',"SELECT count(distinct ang) FROM canonical_line WHERE contributor_id='contributor:banidb:22'",40],
 ['separate Vaar lines',"SELECT count(*) FROM display_line WHERE work='contributor:banidb:49'",352],
 ['separate opening group',"SELECT count(*) FROM canonical_line WHERE contributor_id='contributor:banidb:49' AND ang=1",8],
 ['provisional editorial lines',"SELECT count(*) FROM display_line WHERE role='editorial'",911],
 ['no editorial words counted',"SELECT count(*) FROM reading_token t JOIN display_line d ON d.id=t.line_id WHERE d.role='editorial'",0],
 ['short Anand Sahib lookup',"SELECT count(distinct seq) FROM reading_word WHERE bani_id='reading:anand-short'",35],
 ['local Jaap Sahib line reachable',"SELECT count(*)>0 FROM reading_word WHERE line_id='bani-line:bani:banidb:4:20'",1],
 ['original Bani rows preserved','SELECT count(*) FROM bani_collection_line',22533]
] as const)test(title,{skip:!db},()=>assert.equal(count(query),n));
