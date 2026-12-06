import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { applyOwnerLayer } from '../scripts/apply-owner-layer.mjs';

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE canonical_line (id TEXT PRIMARY KEY, source_work_id TEXT, text_unit_id TEXT, ang INTEGER, line_order INTEGER, upstream_id TEXT, gurmukhi TEXT);
    CREATE TABLE tggsp_line_alignment (id TEXT PRIMARY KEY, collection_code TEXT, section_id INTEGER, subsection_id INTEGER, translation_scope TEXT, literal_translation_en TEXT);
    CREATE TABLE tggsp_line_member (alignment_id TEXT, canonical_line_id TEXT);`);
  const line = db.prepare('INSERT INTO canonical_line VALUES (?,?,?,?,?,?,?)');
  const align = db.prepare('INSERT INTO tggsp_line_alignment VALUES (?,?,?,?,?,?)');
  const member = db.prepare('INSERT INTO tggsp_line_member VALUES (?,?)');
  const add = (id: string, order: number, gurmukhi: string, sub: number, scope: string, en: string) => {
    line.run(id, 'source:G', 'u1', 1, order, String(order), gurmukhi);
    align.run(`a:${id}`, 'X', 1, sub, scope, en);
    member.run(`a:${id}`, id);
  };
  add('l1', 1, 'ਪਉੜੀ ॥', 10, 'none', '');
  add('l2', 2, 'ਪਹਿਲੀ ਤੁਕ ॥', 10, 'none', '');
  add('l3', 3, 'ਦੂਜੀ ਤੁਕ ॥', 10, 'passage', 'First line of the Nam .\nSecond line.');
  add('l4', 4, 'ਤੀਜੀ ਤੁਕ ॥', 11, 'none', '');
  add('l5', 5, 'ਚੌਥੀ ਤੁਕ ॥', 11, 'passage', 'A passage that stays whole, in three sentences.');
  line.run('l6', 'source:G', 'u2', 9, 1, '9', 'ਪਉੜੀ ॥');
  return db;
}

const layer = {
  label: 'TGGSP',
  headings: [{ gurmukhi: 'ਪਉੜੀ ॥', english: 'Pauri .' }],
  lines: [
    { passage: 'X:1:10', canonicalLineId: 'l2', english: 'First line of the Naam.', transliteration: 'pahilī tuk', status: 'Approve', fromProviderText: true, workbookRow: 7 },
    { passage: 'X:1:10', canonicalLineId: 'l3', english: 'Second line.', transliteration: '', status: 'Approve', fromProviderText: true, workbookRow: 8 },
    { passage: 'X:1:11', canonicalLineId: 'l4', english: '', transliteration: '', status: 'Amend', fromProviderText: false, workbookRow: 9 },
    { passage: 'X:1:11', canonicalLineId: 'l5', english: 'Fourth.', transliteration: '', status: 'Approve', fromProviderText: false, workbookRow: 10 },
  ],
};

test('a fully covered passage is divided; a passage with a gap stays whole', () => {
  const db = database();
  const before = db.prepare('SELECT * FROM tggsp_line_alignment ORDER BY id').all();
  const report = applyOwnerLayer(db, layer);
  assert.equal(report.passagesDivided, 1);
  assert.equal(report.linesDivided, 3);
  assert.deepEqual(report.passagesKeptWhole.map(row => row.passage), ['X:1:11']);
  assert.match(report.passagesKeptWhole[0].reasons[0], /workbook row 9 has no English \(marked Amend\)/);
  const rows = Object.fromEntries(db.prepare('SELECT canonical_line_id, english, transliteration, kind, origin FROM owner_line_text').all().map(row => [row.canonical_line_id, row]));
  assert.equal(rows.l1.english, 'Pauri.');           // heading inside the passage, house style applied
  assert.equal(rows.l1.origin, 'owner-heading');
  assert.equal(rows.l2.english, 'First line of the Naam.');
  assert.equal(rows.l2.transliteration, 'pahilī tuk'); // transliteration is never restyled
  assert.equal(rows.l4, undefined);
  assert.equal(rows.l5, undefined);
  // the heading also applies outside TGGSP collections
  assert.equal(rows.l6.kind, 'heading');
  assert.equal(report.headingLines, 1);
  // the owner's respelling (Naam for Nam) is not reported as the provider changing its text
  assert.deepEqual(report.providerChangedUnderOwnerEdit, []);
  // the TGGSP tables are never written to
  assert.deepEqual(db.prepare('SELECT * FROM tggsp_line_alignment ORDER BY id').all(), before);
});

test('a provider sentence that changes under an owner edit is reported, and the owner text still wins', () => {
  const db = database();
  db.prepare(`UPDATE tggsp_line_alignment SET literal_translation_en='A completely new first sentence.\nSecond line.' WHERE id='a:l3'`).run();
  const report = applyOwnerLayer(db, layer);
  assert.equal(report.providerChangedUnderOwnerEdit.length, 1);
  assert.equal(report.providerChangedUnderOwnerEdit[0].workbookRow, 7);
  assert.equal(db.prepare(`SELECT english FROM owner_line_text WHERE canonical_line_id='l2'`).get().english, 'First line of the Naam.');
});

test('applying the layer again after a refresh gives the same result', () => {
  const db = database();
  const first = applyOwnerLayer(db, layer);
  const second = applyOwnerLayer(db, layer);
  assert.deepEqual(second, first);
});

// ---- Lines approved in the passage review, and protection against a later TGGSP pull ----
import { providerFingerprint } from '../scripts/apply-owner-layer.mjs';
import { dividePassages, linkLinesInsidePassages } from '../scripts/divide-passages.mjs';

function reviewDatabase(english = 'Heading words.\nOne sentence over two lines. Third line, first clause; second clause.') {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE canonical_line (id TEXT PRIMARY KEY, source_work_id TEXT, text_unit_id TEXT, ang INTEGER, line_order INTEGER, upstream_id TEXT, gurmukhi TEXT);
    CREATE TABLE tggsp_line_alignment (id TEXT PRIMARY KEY, collection_code TEXT, section_id INTEGER, subsection_id INTEGER, section_order INTEGER, subsection_order INTEGER,
      provider_line_order INTEGER, text_unit_id TEXT, anchor_line_id TEXT, reference_gurmukhi TEXT, tggsp_transliteration TEXT, literal_translation_en TEXT,
      literal_translation_pa TEXT, translation_scope TEXT, mapping_status TEXT);
    CREATE TABLE tggsp_line_member (alignment_id TEXT, canonical_line_id TEXT, member_order INTEGER, is_anchor INTEGER, PRIMARY KEY (alignment_id, canonical_line_id));
    CREATE TABLE line_translation (canonical_line_id TEXT, provider TEXT, language TEXT, content TEXT);
    CREATE TABLE provider_content (id TEXT, content TEXT);`);
  const line = db.prepare('INSERT INTO canonical_line VALUES (?,?,?,?,?,?,?)');
  ['ਦੋਹਰਾ ਅਜਬ ॥', 'ਪਹਿਲੀ ਤੁਕ ॥', 'ਦੂਜੀ ਤੁਕ ॥', 'ਤੀਜੀ ਤੁਕ ॥', 'ਚੌਥੀ ਤੁਕ ॥੧॥'].forEach((text, index) => line.run(`r${index}`, 'source:G', 'u1', 5, index, String(index), text));
  const align = db.prepare(`INSERT INTO tggsp_line_alignment VALUES (?,?,?,?,1,1,?,'u1',?,?,'',?,'',?,'x')`);
  const member = db.prepare('INSERT INTO tggsp_line_member VALUES (?,?,0,0)');
  // r0 is never matched by TGGSP (it sits before the passage); r1..r3 are members; r4 follows and is unmatched too.
  [1, 2, 3].forEach(index => { align.run(`a${index}`, 'Y', 2, 20, index, `r${index}`, 'x', index === 3 ? english : '', index === 3 ? 'passage' : 'none'); member.run(`a${index}`, `r${index}`); });
  return db;
}
const reviewLayer = () => ({ label: 'TGGSP', headings: [], lines: [
  { passage: 'Y:2:20', canonicalLineId: 'r0', gurmukhi: 'ਦੋਹਰਾ ਅਜਬ ॥', english: '', status: 'Approve', fromProviderText: true, review: 'x', linkToPassage: true, noEnglish: true },
  { passage: 'Y:2:20', canonicalLineId: 'r1', gurmukhi: 'ਪਹਿਲੀ ਤੁਕ ॥', english: '', status: 'Approve', fromProviderText: true, review: 'x', sharedWith: 'r2' },
  { passage: 'Y:2:20', canonicalLineId: 'r2', gurmukhi: 'ਦੂਜੀ ਤੁਕ ॥', english: 'One sentence over two lines.', status: 'Approve', fromProviderText: true, review: 'x' },
  { passage: 'Y:2:20', canonicalLineId: 'r3', gurmukhi: 'ਤੀਜੀ ਤੁਕ ॥', english: 'Third line, first clause;', status: 'Approve', fromProviderText: true, review: 'x' },
  { passage: 'Y:2:20', canonicalLineId: 'r4', gurmukhi: 'ਚੌਥੀ ਤੁਕ ॥੧॥', english: 'second clause.', status: 'Approve', fromProviderText: true, review: 'x', linkToPassage: true },
] });
const ownerRows = (db: DatabaseSync) => db.prepare(`SELECT canonical_line_id AS id, english, origin, group_anchor_id AS anchor, group_size AS size, basis FROM owner_line_text WHERE kind='line' ORDER BY id`).all();

test('review lines: shared sentence, line with no English and lines linked to the passage', () => {
  const db = reviewDatabase();
  const report = applyOwnerLayer(db, reviewLayer());
  assert.equal(report.passagesDivided, 1);
  assert.equal(report.linesLinked, 2);
  assert.equal(report.conflicts, 0);
  assert.deepEqual(ownerRows(db).map(row => [row.id, row.origin, row.english, row.anchor, row.size]), [
    ['r0', 'untranslated', '', 'r0', 1],
    ['r1', 'covered', '', 'r2', 2],
    ['r2', 'owner', 'One sentence over two lines.', 'r2', 2],
    ['r3', 'owner', 'Third line, first clause;', 'r3', 1],
    ['r4', 'owner', 'second clause.', 'r4', 1],
  ]);
  // Applying again changes nothing, and the later steps leave the owner's lines alone.
  const before = ownerRows(db);
  applyOwnerLayer(db, reviewLayer());
  assert.equal(linkLinesInsidePassages(db), 0);
  const division = dividePassages(db, reviewLayer());
  assert.equal(division.alreadyByOwner, 1);
  assert.deepEqual(ownerRows(db), before);
});

test('a new TGGSP pull never replaces the owner\'s lines; a changed passage is reported as a conflict', () => {
  const first = applyOwnerLayer(reviewDatabase(), reviewLayer());
  const baseline = { passages: { 'Y:2:20': { fingerprint: first.fingerprints['Y:2:20'], approved: '2026-12-06' } } };
  // The same text again: no conflict.
  assert.equal(applyOwnerLayer(reviewDatabase(), reviewLayer(), baseline).conflicts, 0);
  // Respelling by the house style is not a change.
  assert.equal(providerFingerprint('The Nam of the Rag.'), providerFingerprint('The Naam of the Raag .'));
  // TGGSP rewrites a sentence the owner has divided.
  const changed = reviewDatabase('Heading words.\nA new sentence from TGGSP. Third line, first clause; second clause.');
  const report = applyOwnerLayer(changed, reviewLayer(), baseline);
  assert.equal(report.providerChangedSinceApproval.length, 1);
  assert.equal(report.providerChangedUnderOwnerEdit.length, 1);
  assert.ok(report.conflicts >= 2);
  assert.equal(ownerRows(changed).find(row => row.id === 'r2').english, 'One sentence over two lines.');
  // TGGSP adds a sentence without touching the owner's lines: still a conflict to resolve.
  const added = applyOwnerLayer(reviewDatabase('Heading words.\nOne sentence over two lines. Third line, first clause; second clause. An extra sentence.'), reviewLayer(), baseline);
  assert.equal(added.providerChangedSinceApproval.length, 1);
  // TGGSP drops the passage: reported, not silently lost.
  const dropped = reviewDatabase();
  dropped.exec(`DELETE FROM tggsp_line_member; DELETE FROM tggsp_line_alignment`);
  assert.equal(applyOwnerLayer(dropped, reviewLayer(), baseline).approvedPassagesNoLongerDivided.length, 1);
});
