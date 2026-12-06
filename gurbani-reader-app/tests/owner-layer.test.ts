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
