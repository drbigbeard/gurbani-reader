import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {protect,signatures,approved,verifySearch} from '../scripts/protect-v18.mjs';
const path=process.env.GURBANI_DB??'public/assets/databases/gurbani_reader_v18SQLite.db';
const db=new DatabaseSync(path,{readOnly:true});
const ledger=JSON.parse(readFileSync('data/owner-layer/tggsp-owner-layer.json','utf8'));
test('v18 receipt and exact approved display',()=>{
 assert.deepEqual(signatures(db),approved().signatures);
 assert.equal(db.prepare('select version from refresh_receipt').get()?.version,18);
 verifySearch(db);
});
test('verbatim reviewed English retained beside the display spelling',()=>{
 const rows=db.prepare('SELECT exact_english FROM reviewed_line WHERE line_id=?');
 for(const row of ledger.lines)if(row.english?.trim())assert.equal(rows.get(row.canonicalLineId)?.exact_english,row.english);
 assert.deepEqual(db.prepare('SELECT exact_english FROM reviewed_heading ORDER BY ordinal').all().map(r=>r.exact_english),ledger.headings.map((x:any)=>x.english));
});
test('the current approved divisions are all represented',()=>{
 const keys=db.prepare("SELECT DISTINCT passage_key p FROM owner_line_text WHERE basis='owner' ORDER BY p").all().map(r=>r.p);
 assert.deepEqual(keys,Object.keys(JSON.parse(readFileSync('data/owner-layer/tggsp-approved-baseline.json','utf8')).passages).sort());
});
for(const [desc,sql] of [
 ['punctuation in approved text',"UPDATE owner_line_text SET english=english||'.' WHERE origin='owner'"],
 ['missing reviewed row',"DELETE FROM owner_line_text WHERE origin='owner-heading'"],
 ['lost shared sentence',"UPDATE owner_line_text SET group_anchor_id=NULL WHERE origin='covered'"],
 ['changed provider punctuation',"UPDATE tggsp_line_alignment SET literal_translation_en=literal_translation_en||',' WHERE collection_code='JJS'"],
 ['lost passage member',"DELETE FROM tggsp_line_member WHERE rowid=(SELECT min(rowid) FROM tggsp_line_member)"]
])test('stop when detecting '+desc,()=>{
 // Copy only the four inputs into a temporary in-memory database.
 const scratch=new DatabaseSync(':memory:');
 try{
   scratch.prepare('ATTACH DATABASE ? AS source').run(path);
   for(const table of ['owner_line_text','canonical_line','tggsp_line_alignment','tggsp_line_member'])
     scratch.exec('CREATE TABLE main.'+table+' AS SELECT * FROM source.'+table);
   scratch.exec('DETACH DATABASE source');
   assert.deepEqual(signatures(scratch),approved().signatures);
   assert.ok(scratch.prepare(sql).run().changes>0);
   assert.throws(()=>protect(scratch),/Stop for review/);
 }finally{scratch.close()}
});
