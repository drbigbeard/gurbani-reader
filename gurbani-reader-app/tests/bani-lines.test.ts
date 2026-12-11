import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { composeBaniLines, sameComposition, type BaniMember } from '../src/lib/bani-english.ts';
import { translationPlan } from '../src/lib/translation-plan.ts';
// @ts-expect-error plain JavaScript build script
import { placeBaniLines } from '../scripts/place-bani-lines.mjs';
// @ts-expect-error plain JavaScript build script
import { auditBaniCoverage } from '../scripts/audit-bani-coverage.mjs';

const tggsp = { translationSource: 'tggsp', tggspLanguage: 'english' };

// ---- The rule the Bani screen and the release check share ----

test('a Bani line that joins two lines of the main text shows the English of each, in order', () => {
  const lines = [{ id: 'c1', order: 0, tggspTranslation: 'First.', tggspTranslationScope: 'line' as const }];
  const members: BaniMember[] = [
    { lineOrder: 0, memberOrder: 0, canonicalLineId: 'c1', role: 'joined' },
    { lineOrder: 0, memberOrder: 1, canonicalLineId: 'c2', role: 'joined' },
  ];
  const memberLines = new Map([
    ['c1', { id: 'c1', order: 0, tggspTranslation: 'First.', tggspTranslationScope: 'line' as const }],
    ['c2', { id: 'c2', order: 0, tggspTranslation: 'Second.', tggspTranslationScope: 'line' as const }],
  ]);
  assert.equal(composeBaniLines(lines, members, memberLines)[0].tggspTranslation, 'First. Second.');
});

test('joined lines that share one sentence show it once, and a line above that shares it points at the joined line', () => {
  // c0 and c1 share the sentence shown on c2; the Bani writes c1 and c2 as one line.
  const lines = [
    { id: 'c0', order: 0, tggspTranslation: '', tggspTranslationScope: 'line' as const, tggspCoveredByLineId: 'c2', bdbTranslation: 'B0' },
    { id: 'c1', order: 1, tggspTranslation: '', tggspTranslationScope: 'line' as const, tggspCoveredByLineId: 'c2', bdbTranslation: 'B1' },
  ];
  const members: BaniMember[] = [
    { lineOrder: 1, memberOrder: 0, canonicalLineId: 'c1', role: 'joined' },
    { lineOrder: 1, memberOrder: 1, canonicalLineId: 'c2', role: 'joined' },
  ];
  const memberLines = new Map([
    ['c1', { id: 'c1', order: 0, tggspTranslation: '', tggspTranslationScope: 'line' as const, tggspCoveredByLineId: 'c2' }],
    ['c2', { id: 'c2', order: 0, tggspTranslation: 'One sentence.', tggspTranslationScope: 'line' as const }],
  ]);
  const [above, joined] = composeBaniLines(lines, members, memberLines);
  assert.equal(joined.tggspTranslation, 'One sentence.');
  assert.equal(joined.tggspCoveredByLineId, undefined);
  assert.equal(above.tggspCoveredByLineId, 'c1');
  const visible = new Set(['c0', 'c1']);
  assert.deepEqual(translationPlan(above, tggsp, visible), { tggspChosen: true, tggspHere: false, baniDb: false });
  assert.equal(translationPlan(joined, tggsp, visible).tggspHere, true);
});

test('the earlier part of a split line shows nothing of its own; the last part shows the whole sentence', () => {
  const lines = [
    { id: 'bani-line:b:0', order: 0, bdbTranslation: 'BaniDB first half' },
    { id: 'c1', order: 1, tggspTranslation: 'The whole sentence.', tggspTranslationScope: 'line' as const, bdbTranslation: 'BaniDB second half' },
  ];
  const members: BaniMember[] = [{ lineOrder: 0, memberOrder: 0, canonicalLineId: 'c1', role: 'part' }];
  const memberLines = new Map([['c1', lines[1]]]);
  const [first, last] = composeBaniLines(lines, members, memberLines);
  const visible = new Set(lines.map(line => line.id));
  assert.deepEqual(translationPlan(first, tggsp, visible), { tggspChosen: true, tggspHere: false, baniDb: false });
  assert.equal(translationPlan(last, tggsp, visible).tggspHere, true);
  // With no TGGSP English for the line, each part keeps its own BaniDB English.
  const plain = composeBaniLines([lines[0], { ...lines[1], tggspTranslation: undefined }], members, new Map([['c1', { id: 'c1', order: 1 }]]));
  assert.equal(translationPlan(plain[0], tggsp, visible).baniDb, true);
});

test('a heading BaniDB adds takes the English of the same words, and BaniDB English where there is none', () => {
  const members: BaniMember[] = [{ lineOrder: 0, memberOrder: 0, canonicalLineId: 'c9', role: 'words' }];
  const line = { id: 'bani-line:b:0', order: 0, bdbTranslation: 'BaniDB heading' };
  const withEnglish = composeBaniLines([line], members, new Map([['c9', { id: 'c9', order: 0, tggspTranslation: 'Heading.', tggspTranslationScope: 'line' as const, tggspLabel: 'TGGSP' }]]));
  assert.equal(withEnglish[0].tggspTranslation, 'Heading.');
  assert.equal(withEnglish[0].id, 'bani-line:b:0');
  const without = composeBaniLines([line], members, new Map([['c9', { id: 'c9', order: 0 }]]));
  assert.equal(without[0].tggspTranslation, undefined);
});

// ---- Placing Bani lines, and the check that walks a Bani as the app shows it ----
// Placeholder words only: these are not lines of Gurbani.

const MAIN = [
  'ਮੰਗਲ ਸਿਰਲੇਖ ॥',                       // 0 a heading that occurs twice (also 6)
  'ਪਹਿਲੀ ਤੁਕ ਦੇ ਕੁਝ ਅੱਖਰ ਇਥੇ ॥',            // 1
  'ਦੁਹਰਾਈ ਜਾਂਦੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥੧॥',           // 2 same words as 8
  'ਤੀਜੀ ਵੱਖਰੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥',              // 3
  'ਚੌਥੀ ਵੱਖਰੀ ਤੁਕ ਦਾ ਪਹਿਲਾ ਅੱਧ ਦੂਜਾ ਅੱਧ ਵੀ ॥', // 4 the Bani splits this in two
  'ਪੰਜਵੀਂ ਵੱਖਰੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥੨॥',           // 5
  'ਮੰਗਲ ਸਿਰਲੇਖ ॥',                       // 6
  'ਦੂਜੇ ਸ਼ਬਦ ਦੀ ਪਹਿਲੀ ਤੁਕ ਅੱਖਰ ॥',          // 7
  'ਦੁਹਰਾਈ ਜਾਂਦੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥੧॥',           // 8
  'ਦੂਜੇ ਸ਼ਬਦ ਦੀ ਅਖੀਰਲੀ ਤੁਕ ਅੱਖਰ ॥੨॥',        // 9
];
const BANI = [
  'ਮੰਗਲ ਸਿਰਲੇਖ ॥',                                              // 0 added by the Bani's publisher: repeats line 1
  'ਮੰਗਲ ਸਿਰਲੇਖ ॥',                                              // 1 -> main 6
  'ਦੂਜੇ ਸ਼ਬਦ ਦੀ ਪਹਿਲੀ ਤੁਕ ਅੱਖਰ ॥',                                 // 2 -> main 7
  'ਦੁਹਰਾਈ ਜਾਂਦੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥੧॥',                                  // 3 -> main 8, not main 2
  'ਦੂਜੇ ਸ਼ਬਦ ਦੀ ਅਖੀਰਲੀ ਤੁਕ ਅੱਖਰ ॥੨॥',                               // 4 -> main 9
  'ਪਹਿਲੀ ਤੁਕ ਦੇ ਕੁਝ ਅੱਖਰ ਇਥੇ ॥ ਦੁਹਰਾਈ ਜਾਂਦੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥੧॥',          // 5 -> main 1 and 2 joined
  'ਤੀਜੀ ਵੱਖਰੀ ਤੁਕ ਦੇ ਅੱਖਰ ॥',                                     // 6 -> main 3
  'ਚੌਥੀ ਵੱਖਰੀ ਤੁਕ ਦਾ ਪਹਿਲਾ ਅੱਧ',                                   // 7 -> part of main 4
  'ਦੂਜਾ ਅੱਧ ਵੀ ॥',                                               // 8 -> last part of main 4
  'ਬਾਹਰਲੀ ਰਚਨਾ ਦੀ ਤੁਕ ਜੋ ਮੁੱਖ ਪਾਠ ਵਿਚ ਨਹੀਂ ॥',                       // 9 not in the main text
];

function baniDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE canonical_line (id TEXT PRIMARY KEY, source_work_id TEXT, text_unit_id TEXT, ang INTEGER, line_order INTEGER, upstream_id TEXT, gurmukhi TEXT);
    CREATE TABLE bani_collection (id TEXT PRIMARY KEY, upstream_id INTEGER, token TEXT, source_work_id TEXT);
    CREATE TABLE bani_collection_line (bani_id TEXT, line_order INTEGER, gurmukhi TEXT, translation_bdb_en TEXT, PRIMARY KEY (bani_id, line_order));
    CREATE TABLE bani_line_crosswalk (bani_id TEXT, line_order INTEGER, canonical_line_id TEXT, text_unit_id TEXT, mapping_status TEXT, PRIMARY KEY (bani_id, line_order));
    CREATE TABLE owner_line_text (canonical_line_id TEXT PRIMARY KEY, english TEXT, kind TEXT, origin TEXT, label TEXT, group_anchor_id TEXT);
    CREATE TABLE tggsp_collection (code TEXT, collection_type TEXT, collection_order INTEGER);
    CREATE TABLE tggsp_line_alignment (id TEXT, collection_code TEXT, section_id INTEGER, subsection_id INTEGER, anchor_line_id TEXT, tggsp_transliteration TEXT,
      literal_translation_en TEXT, literal_translation_pa TEXT, translation_scope TEXT);
    CREATE TABLE tggsp_line_member (alignment_id TEXT, canonical_line_id TEXT);
    CREATE TABLE line_translation (canonical_line_id TEXT, provider TEXT, language TEXT, content TEXT);
    INSERT INTO bani_collection VALUES ('b', 1, 'made-up', 'source:G');`);
  const line = db.prepare('INSERT INTO canonical_line VALUES (?,?,?,?,?,?,?)');
  const english = db.prepare(`INSERT INTO owner_line_text VALUES (?,?,?,?,'TGGSP',?)`);
  MAIN.forEach((text, at) => {
    line.run(`m${at}`, 'source:G', at < 6 ? 'u1' : 'u2', at < 6 ? 5 : 9, at, String(at + 1), text);
    english.run(`m${at}`, `English of main line ${at}.`, at === 0 || at === 6 ? 'heading' : 'line', at === 0 || at === 6 ? 'owner-heading' : 'owner', `m${at}`);
  });
  const baniLine = db.prepare('INSERT INTO bani_collection_line VALUES (?,?,?,?)');
  BANI.forEach((text, at) => baniLine.run('b', at, text, `BaniDB ${at}`));
  // The first crosswalk: by words alone. Line 3 is tied to the wrong place; the rest are not tied.
  const tie = db.prepare('INSERT INTO bani_line_crosswalk VALUES (?,?,?,?,?)');
  BANI.forEach((_, at) => tie.run('b', at, at === 3 ? 'm2' : at === 2 ? 'm7' : null, null, at === 3 || at === 2 ? 'verified_exact_within_paragraph_unit' : 'unmapped'));
  return db;
}

test('before placing, the Bani check fails: lines show BaniDB where the main text has TGGSP English', () => {
  const db = baniDatabase();
  const report = auditBaniCoverage(db);
  assert.equal(report.status, 'fail');
  assert.ok(report.failures.some((failure: { line: number; kind: string }) => failure.line === 4 && failure.kind === 'shows BaniDB'));
  assert.ok(report.failures.some((failure: { line: number; kind: string }) => failure.line === 3 && failure.kind === 'place not confirmed'));
});

test('every Bani line is placed by its position: repeated words, joined lines, parts of a line, added headings', () => {
  const db = baniDatabase();
  const report = placeBaniLines(db);
  const ties = db.prepare('SELECT line_order AS line, canonical_line_id AS id, mapping_status AS status FROM bani_line_crosswalk ORDER BY line_order').all() as { line: number; id: string | null; status: string }[];
  assert.deepEqual(ties.map(row => row.id), [null, 'm6', 'm7', 'm8', 'm9', 'm1', 'm3', null, 'm4', null]);
  assert.equal(ties[3].status, 'placed_between_neighbours');
  assert.deepEqual(report.movedFromAWrongLine.map((row: { line: number; from: string; to: string }) => [row.line, row.from, row.to]), [[3, 'm2', 'm8']]);
  const members = db.prepare('SELECT line_order AS line, member_order AS n, canonical_line_id AS id, role FROM bani_line_member ORDER BY line_order, member_order').all();
  assert.deepEqual(members.map(row => ({ ...row })), [
    { line: 0, n: 0, id: 'm6', role: 'words' },
    { line: 5, n: 0, id: 'm1', role: 'joined' },
    { line: 5, n: 1, id: 'm2', role: 'joined' },
    { line: 7, n: 0, id: 'm4', role: 'part' },
  ]);
  assert.equal(report.open.length, 0);
  assert.deepEqual(report.notTied, { not_in_guru_granth_sahib: 1 });

  const check = auditBaniCoverage(db, { listLines: true });
  assert.equal(check.status, 'pass', JSON.stringify(check.failures));
  const shown = check.byBani['made-up'].shown as { line: number; shows: string; english: string }[];
  assert.equal(shown[0].english, 'English of main line 6.');
  assert.equal(shown[3].english, 'English of main line 8.');
  assert.equal(shown[5].english, 'English of main line 1. English of main line 2.');
  assert.equal(shown[7].shows, 'tggsp (sentence shared with a line below)');
  assert.equal(shown[8].english, 'English of main line 4.');
  assert.equal(shown[9].shows, 'banidb');
  assert.deepEqual(check.leftOnBaniDb, { 'not a line of Guru Granth Sahib': 1 });
  assert.equal(check.joinedLines, 1);
  assert.equal(check.partLines, 2);
});

test('a repeated line that neither neighbour places is left open, never guessed', () => {
  const db = baniDatabase();
  // A Bani of one line whose words occur twice with different English.
  db.exec(`INSERT INTO bani_collection VALUES ('lone', 2, 'lone', 'source:G')`);
  db.prepare('INSERT INTO bani_collection_line VALUES (?,?,?,?)').run('lone', 0, MAIN[2], 'BaniDB');
  db.prepare('INSERT INTO bani_line_crosswalk VALUES (?,?,?,?,?)').run('lone', 0, null, null, 'unmapped');
  const report = placeBaniLines(db);
  assert.deepEqual(report.open.map((row: { bani: string; line: number }) => [row.bani, row.line]), [['lone', 0]]);
  assert.equal(auditBaniCoverage(db).status, 'fail');
});

test('a Bani takes a composition\'s introduction only when they are the same text', () => {
  assert.equal(sameComposition(210, 210, 210), true); // the same lines
  assert.equal(sameComposition(631, 734, 631), true); // the Bani adds lines to the whole composition
  assert.equal(sameComposition(23, 23, 45), true); // the Bani is one half of the composition
  assert.equal(sameComposition(15, 15, 458), false); // a few lines of a large composition
  assert.equal(sameComposition(30, 309, 30), false); // a Bani made of many compositions
  assert.equal(sameComposition(0, 55, 0), false);
});
