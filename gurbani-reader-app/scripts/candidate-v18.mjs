// Add display and lookup data to a verified copy. Never rewrite a source line or owner division.
import {protect, verifySearch} from './protect-v18.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createReadStream, copyFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import assert from 'node:assert/strict';
const input=resolve(process.argv[2]||'public/assets/databases/gurbani_reader_v16SQLite.db');
const output=resolve(process.argv[3]||'public/assets/databases/gurbani_reader_v18SQLite.db');
assert.notEqual(input,output);
const digest=createHash('sha256');
for await(const chunk of createReadStream(input)) digest.update(chunk);
assert.equal(digest.digest('hex'),'1eb7a57e33fea6807833dcffaa5fea4a3203e55d6aa83fc11ba1dd9d063cf012');
mkdirSync(dirname(output),{recursive:true});
const temp=output+'.candidate-'+process.pid;
assert(!existsSync(temp));
copyFileSync(input,temp);
const db=new DatabaseSync(temp);
const rows=sql=>db.prepare(sql).all();
const scalar=sql=>Object.values(rows(sql)[0])[0];
try {
db.exec('BEGIN');
protect(db);
db.exec(`
CREATE TABLE display_line(id TEXT PRIMARY KEY, role TEXT NOT NULL, work TEXT NOT NULL, unit_id TEXT NOT NULL, pos INTEGER NOT NULL, lead INTEGER DEFAULT 0);
CREATE INDEX display_units ON display_line(unit_id,role);
CREATE INDEX display_work ON display_line(work,pos);
CREATE TABLE reading_word(bani_id TEXT,line_id TEXT, text_unit_id TEXT,exact_form TEXT,comparison_form TEXT,token_class TEXT,seq INTEGER);
CREATE TABLE search_english(line_id TEXT,provider TEXT,words TEXT,original TEXT);
CREATE TABLE display_unit(unit_id TEXT PRIMARY KEY, title TEXT, pos INTEGER, work TEXT);
CREATE INDEX unit_position ON display_unit(work,pos);`);
const add=db.prepare('INSERT INTO display_line(id,role,work,unit_id,pos) VALUES(?,?,?,?,?)');
const sequences=new Map(), leads=new Map(), first=new Map(), counts={};
let pos=0;
for(const l of rows('SELECT * FROM canonical_line ORDER BY source_work_id,ang,line_order,CAST(upstream_id AS INTEGER),id')){
 const g=l.gurmukhi.trim(),u=l.text_unit_id;
 const work=l.source_work_id==='source:B'?l.contributor_id:l.source_work_id;
 const n=sequences.get(u)||0;
 const editorial=work==='contributor:banidb:22' && (g.includes(':')||g.startsWith('ਪਉੜੀ'));
 const mangal=g.startsWith('ੴ');
 const heading=/^(?:ਸਲੋਕੁ?|ਪਉੜੀ|ਅਸਟਪਦੀ|ਮਃ|ਮਹਲਾ|ਰਾਗੁ|ਰਾਗ)\s/u.test(g)&&g.length<46&&!g.includes('ਰਹਾਉ') || /ਮਹਲਾ [੦-੯]/u.test(g)&&g.length<72;
 const role=editorial?'editorial':mangal?'mangal':heading?'heading':'text';
 counts[role]=(counts[role]||0)+1;
 add.run(l.id,role,work,u,++pos);
 sequences.set(u,n+1);
 if(!first.has(u))first.set(u,{g,pos,work,id:l.id});
 if(role==='text'&&!leads.has(u))leads.set(u,{g,id:l.id});
}
const unit=db.prepare('INSERT INTO display_unit VALUES(?,?,?,?)');
const lead=db.prepare('UPDATE display_line SET lead=1 WHERE id=?');
for(const [id,f] of first){const chosen=leads.get(id)||f;unit.run(id,chosen.g,f.pos,f.work);lead.run(chosen.id)}
const w=db.prepare("INSERT INTO reading_word VALUES(?,?,?,?,?,'lexical_gurmukhi',?)");
for(const l of rows(`SELECT b.*,x.canonical_line_id AS cid,c.text_unit_id AS uid FROM bani_collection_line b LEFT JOIN bani_line_crosswalk x USING(bani_id,line_order) LEFT JOIN canonical_line c ON c.id=x.canonical_line_id ORDER BY b.bani_id,b.line_order`)){
 const targets=[l.bani_id];
 if(l.bani_id==='bani:banidb:10'&&(l.line_order<=28||l.paragraph_number===43))targets.push('reading:anand-short');
 const ref=l.cid||'bani-line:'+l.bani_id+':'+l.line_order;
 for(const form of l.gurmukhi.match(/[\p{L}\p{M}]+/gu)||[]) for(const target of targets)w.run(target,ref,l.uid,form,form.normalize('NFC'),l.line_order);
}
const e=db.prepare('INSERT INTO search_english VALUES(?,?,?,?)');
for(const l of rows(`SELECT canonical_line_id id,content en,provider FROM line_translation WHERE language='en' AND provider='banidb' UNION ALL SELECT canonical_line_id,english,'tggsp' FROM owner_line_text WHERE english<>''`)){
 e.run(l.id,l.provider,' '+l.en.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ',l.en);
}
db.exec(`CREATE INDEX reading_lookup ON reading_word(bani_id,comparison_form,seq);
CREATE INDEX reading_rank ON reading_word(bani_id,exact_form);
CREATE INDEX english_lookup ON search_english(line_id);
CREATE VIEW reading_token AS SELECT t.* FROM token_occurrence t JOIN display_line d ON d.id=t.line_id WHERE d.role<>'editorial';
COMMIT;`);
verifySearch(db);
assert.equal(scalar('pragma quick_check'),'ok');
assert.equal(scalar('select count(*) from display_line'),69191);
assert.equal(scalar("SELECT COUNT(*) FROM display_line WHERE work='contributor:banidb:49'"),352);
assert.equal(scalar("SELECT COUNT(*) FROM display_line d JOIN canonical_line l ON d.id=l.id WHERE work='contributor:banidb:22' AND ang=1"),439);
assert.equal(scalar("SELECT COUNT(DISTINCT seq) FROM reading_word WHERE bani_id='reading:anand-short'"),35);
assert.equal(scalar("select count(*) from pragma_foreign_key_check"),0);
const review=rows("SELECT l.id,l.ang,l.gurmukhi,d.role,d.lead FROM display_line d JOIN canonical_line l ON d.id=l.id WHERE d.role<>'text' OR d.lead=1 ORDER BY d.pos");
writeFileSync(resolve(process.argv[4]||'candidate.review.tsv'),['Reference\tAng or Vaar\tText\tProvisional role\tIdentifying line',...review.map(r=>Object.values(r).join('\t'))].join('\n'));
console.log({counts,units:first.size,withoutProposedLead:first.size-leads.size});
db.close();renameSync(temp,output);
} catch(e){db.close();rmSync(temp,{force:true});throw e}
