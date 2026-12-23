// The checked-in receipt pins the review, the approved display and passage memberships.
// Never regenerate the receipt inside a refresh or a build.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { houseStyle } from './tggsp-house-style.mjs';

export const hash = data => createHash('sha256').update(data).digest('hex');
const file = name => readFileSync(new URL('../data/owner-layer/'+name,import.meta.url));
export const signedInputs = ['tggsp-owner-layer.json','tggsp-approved-baseline.json','tggsp-held-back.json'];
export const approved = () => JSON.parse(file('review-v18.json'));
export function signatures(db){
  const rows=sql=>hash(JSON.stringify(db.prepare(sql).all()));
  return {
    inputs:Object.fromEntries(signedInputs.map(name=>[name,hash(file(name))])),
    style:hash(readFileSync(new URL('./tggsp-house-style.mjs',import.meta.url))),
    display:rows('SELECT * FROM owner_line_text ORDER BY canonical_line_id'),
    passages:rows('SELECT * FROM tggsp_line_alignment ORDER BY id'),
    membership:rows('SELECT * FROM tggsp_line_member ORDER BY alignment_id,canonical_line_id,member_order'),
    text:rows('SELECT id,gurmukhi,text_unit_id,ang,line_order,contributor_id FROM canonical_line ORDER BY id')
  };
}
export function protect(db){
  const receipt=approved();
  assert.deepEqual(signatures(db),receipt.signatures,'Approved inputs, display, positions or source changed. Stop for review.');
  const prior=db.prepare("SELECT value FROM metadata WHERE key='tggsp_snapshot_checksum'").get().value;
  assert.equal(prior,receipt.base);
  assert.equal(receipt.identical,true,'New material needs a reviewed import before promotion.');
  const layer=JSON.parse(file(signedInputs[0]));
  const baseline=JSON.parse(file(signedInputs[1])).passages;
  const placed=db.prepare("SELECT DISTINCT passage_key AS p FROM owner_line_text WHERE basis='owner' ORDER BY p").all();
  assert.deepEqual(placed.map(x=>x.p),Object.keys(baseline).sort());
  db.exec(`CREATE TABLE refresh_receipt(id INTEGER PRIMARY KEY,version INTEGER,checked TEXT,source_hash TEXT,locked_hash TEXT);
  CREATE TABLE reviewed_line(line_id TEXT PRIMARY KEY,passage TEXT NOT NULL,exact_english TEXT NOT NULL,display_english TEXT NOT NULL,decision TEXT NOT NULL);
  CREATE TABLE reviewed_heading(ordinal INTEGER PRIMARY KEY,gurmukhi TEXT NOT NULL,exact_english TEXT NOT NULL);`);
  const get=db.prepare('SELECT * FROM owner_line_text WHERE canonical_line_id=?');
  const add=db.prepare('INSERT INTO reviewed_line VALUES(?,?,?,?,?)');
  for(const row of layer.lines){
    if(!row.english?.trim())continue;
    const item=get.get(row.canonicalLineId);
    assert.equal(item?.origin,'owner');
    assert.equal(item.passage_key,row.passage);
    assert.equal(item.english,houseStyle(row.english.trim()));
    add.run(row.canonicalLineId,row.passage,row.english,item.english,row.status);
  }
  const heading=db.prepare('INSERT INTO reviewed_heading VALUES(?,?,?)');
  layer.headings.forEach((r,i)=>heading.run(i,r.gurmukhi,r.english));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM reviewed_line').get().n,1523);
  db.prepare('INSERT INTO refresh_receipt VALUES(1,18,?,?,?)').run(receipt.checked,receipt.fresh,receipt.signatures.display);
}
export function verifySearch(db){
  const lost=db.prepare(`SELECT count(*) n FROM owner_line_text o WHERE o.english<>'' AND NOT EXISTS
    (SELECT 1 FROM search_english s WHERE s.provider='tggsp' AND s.line_id=o.canonical_line_id AND s.original=o.english)`).get().n;
  assert.equal(lost,0,'Search disagrees with approved display');
}
