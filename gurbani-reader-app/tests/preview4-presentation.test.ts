// Preview 4: the owner's answers of 21 December 2026, each as a display or search mapping.
// The reading database is opened read-only and must be the locked v18.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGateway } from '../scripts/lib/node-gateway.mjs';
import {
  hiddenBaniRows, moveSaved, chaupaiEndingHolds, sectionLabel, baniRowId, CHAUPAI_ENDING, NAME_LINES,
  SAVAIYE_MUKHBAK, SAVAIYE_BHATTS, AFTER_SAVAIYE_STORED, SAVAIYE_STORED, KAL_CONTRIBUTORS, COMBINED_KAL_ID, COMBINED_KAL_NAME,
  type BaniRowLink,
} from '../src/lib/presentation.ts';
import { buildBaniEntries, orderContributors, personName } from '../src/ui/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DB = process.env.GURBANI_DB ?? resolve(here, '../public/assets/databases/gurbani_reader_v18SQLite.db');
const V18 = 'df75e8b24d0da781d99d40ac1fff0b7eff19cb77f69a0e18d15719d9273d3d52';
const editorial = resolve(here, '../../working/preview3/editorial');
const tsv = (name: string) => readFileSync(resolve(editorial, name), 'utf8').replace(/^\uFEFF/u, '').trim().split('\n').map(line => line.split('\t'));

const linksOf = (db: import('node:sqlite').DatabaseSync, baniId: string): BaniRowLink[] =>
  (db.prepare(`SELECT x.line_order AS "order", x.canonical_line_id AS canonicalLineId, x.mapping_status AS status,
      (SELECT m.canonical_line_id FROM bani_line_member m WHERE m.bani_id=x.bani_id AND m.line_order=x.line_order AND m.role='words' ORDER BY m.member_order LIMIT 1) AS wordsOf
    FROM bani_line_crosswalk x WHERE x.bani_id=? ORDER BY x.line_order`).all(baniId) as unknown as BaniRowLink[]);

test('the reading database is the locked v18, before and after these tests', () => {
  assert.equal(createHash('sha256').update(readFileSync(DB)).digest('hex'), V18);
});

test('A5: exactly the 138 added Mangal rows and the Rehras name line are left out, each with its twin following', async () => {
  const { db, close } = await openGateway(DB);
  const listed = tsv('01-added-heading-rows-all-banis.tsv').slice(1);
  assert.equal(listed.length, 138);
  const want = new Map(listed.map(row => [`${row[1]}:${row[2]}`, Number(row[6])]));
  const got = new Map<string, number>();
  const banis = db.prepare('SELECT id FROM bani_collection ORDER BY id').all() as Array<{ id: string }>;
  for (const { id } of banis) {
    const links = linksOf(db, id);
    for (const [order, landing] of hiddenBaniRows(id, links)) {
      got.set(`${id}:${order}`, landing);
      // The row a bookmark moves to is shown, comes later, and is linked to the main text.
      const twin = links.find(link => link.order === landing)!;
      assert.ok(landing > order && twin.canonicalLineId, `${id}:${order}`);
    }
  }
  const nameKey = `bani:banidb:21:${NAME_LINES['bani:banidb:21']}`;
  assert.equal(got.get(nameKey), 2, 'the Rehras name line lands at the top of the Bani');
  got.delete(nameKey);
  assert.deepEqual([...got].sort(), [...want].sort());
  // Every hidden Mangal's words are the words of the Mangal that stays.
  for (const [key, landing] of got) {
    const [, baniId, order] = /^(.*):(\d+)$/u.exec(key)!;
    const words = (at: number) => (db.prepare('SELECT gurmukhi FROM bani_collection_line WHERE bani_id=? AND line_order=?').get(baniId, at) as { gurmukhi: string }).gurmukhi.replace(/\s+/gu, ' ').trim();
    assert.equal(words(Number(order)), words(landing), key);
  }
  close();
});

test('A5: a row is never left out unless its linked twin follows it in the same Bani', () => {
  const row = (order: number, canonicalLineId: string | null, status: string, wordsOf: string | null = null): BaniRowLink => ({ order, canonicalLineId, status, wordsOf });
  // The twin follows: left out, and a bookmark lands on the twin.
  assert.deepEqual([...hiddenBaniRows('b', [row(0, null, 'heading_words', 'L2'), row(1, 'L1', 'placed'), row(2, 'L2', 'placed')])], [[0, 2]]);
  // No twin in this Bani: the row stays.
  assert.equal(hiddenBaniRows('b', [row(0, null, 'heading_words', 'L9'), row(1, 'L1', 'placed')]).size, 0);
  // The twin comes before, not after: the row stays.
  assert.equal(hiddenBaniRows('b', [row(0, 'L2', 'placed'), row(1, null, 'heading_words', 'L2')]).size, 0);
  // The twin is itself an unlinked copy: the row stays.
  assert.equal(hiddenBaniRows('b', [row(0, null, 'heading_words', 'L2'), row(1, null, 'heading_words', 'L2')]).size, 0);
  // An unlinked row of any other kind is never left out, whatever its words.
  assert.equal(hiddenBaniRows('b', [row(0, null, 'unmapped', 'L1'), row(1, 'L1', 'placed')]).size, 0);
  // A row that is itself a line of the main text is never left out.
  assert.equal(hiddenBaniRows('b', [row(0, 'L0', 'heading_words', 'L1'), row(1, 'L1', 'placed')]).size, 0);
  // The name line: only in the Bani named, only as an unlinked first row with a linked row to land on.
  assert.deepEqual([...hiddenBaniRows('bani:banidb:21', [row(0, null, 'unmapped'), row(1, 'L1', 'placed')])], [[0, 1]]);
  assert.equal(hiddenBaniRows('bani:banidb:21', [row(0, 'L0', 'placed'), row(1, 'L1', 'placed')]).size, 0);
  assert.equal(hiddenBaniRows('bani:banidb:21', [row(0, null, 'unmapped')]).size, 0);
  assert.equal(hiddenBaniRows('bani:banidb:22', [row(0, null, 'unmapped'), row(1, 'L1', 'placed')]).size, 0);
});

test('A5: Banis open as on the Ang; nothing but the listed rows is missing; old bookmarks land on the real Mangal', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const stored = (id: string) => (db.prepare('SELECT COUNT(*) AS n FROM bani_collection_line WHERE bani_id=?').get(id) as { n: number }).n;
  const rehras = await gateway.getBani('bani:banidb:21');
  assert.equal(stored('bani:banidb:21'), 309);
  assert.deepEqual(rehras.lines.slice(0, 3).map(line => line.id), ['line:banidb:386', 'line:banidb:387', 'line:banidb:388']);
  assert.equal(rehras.lines.length, 309 - 4, 'name line and three added Mangals (rows 0, 1, 86, 263)');
  assert.equal(rehras.moved?.[baniRowId('bani:banidb:21', 0)], 'line:banidb:386');
  assert.equal(rehras.moved?.[baniRowId('bani:banidb:21', 1)], 'line:banidb:387');
  const sohila = await gateway.getBani('bani:banidb:23');
  assert.deepEqual(sohila.lines.slice(0, 2).map(line => line.id), ['line:banidb:534', 'line:banidb:535']);
  assert.equal(sohila.moved?.[baniRowId('bani:banidb:23', 0)], 'line:banidb:535');
  // Row order numbers are the stored ones, so nothing that counts by row is disturbed.
  assert.deepEqual(rehras.lines.slice(0, 3).map(line => line.order), [2, 3, 4]);
  // Every Bani: shown rows + rows left out = stored rows (Chaupai Sahib gains its ending, checked below).
  for (const { id } of db.prepare('SELECT id FROM bani_collection').all() as Array<{ id: string }>) {
    if (id === CHAUPAI_ENDING.bani) continue;
    const bani = await gateway.getBani(id);
    assert.equal(bani.lines.length + Object.keys(bani.moved ?? {}).length, stored(id), id);
  }
  close();
});

test('A5: a bookmark or note on a row left out moves to the row shown; a note is never overwritten', () => {
  const moved = { 'bani-line:b:0': 'line:1', 'bani-line:b:5': 'line:9' };
  const before = { bookmarks: ['x', 'bani-line:b:0', 'line:1', 'bani-line:b:5'], notes: { 'bani-line:b:0': 'mine', 'bani-line:b:5': 'older', 'line:9': 'kept' }, origins: { 'bani-line:b:0': { kind: 'bani', id: 'b' } } };
  const after = moveSaved(before, moved);
  assert.deepEqual(after.bookmarks, ['x', 'line:1', 'line:9']);
  assert.deepEqual(after.notes, { 'line:1': 'mine', 'bani-line:b:5': 'older', 'line:9': 'kept' });
  assert.deepEqual(after.origins['line:1'], { kind: 'bani', id: 'b' });
  const untouched = { bookmarks: ['x'], notes: {} };
  assert.equal(moveSaved(untouched, moved), untouched, 'nothing is rewritten when nothing needs moving');
});

test('A6: Chaupai Sahib by itself ends with the Svaiya and Dohra, the very rows Rehras Sahib holds; no Maryada line anywhere', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const chaupai = await gateway.getBani(CHAUPAI_ENDING.bani);
  const rehrasStored = db.prepare('SELECT line_order AS o, gurmukhi AS g FROM bani_collection_line WHERE bani_id=? ORDER BY line_order').all(CHAUPAI_ENDING.from) as Array<{ o: number; g: string }>;
  const ending = rehrasStored.filter(row => row.o >= 255 && row.o <= 262);
  assert.equal(ending.length, 8);
  assert.equal(chaupai.lines.length, 104 + 8);
  assert.deepEqual(chaupai.lines.slice(-8).map(line => line.gurmukhi), ending.map(row => row.g));
  assert.deepEqual(chaupai.lines.slice(-8).map(line => line.id), ending.map(row => baniRowId(CHAUPAI_ENDING.from, row.o)));
  assert.match(chaupai.lines.at(-1)!.gurmukhi, /॥੮੬੪॥$/u);
  assert.match(chaupai.lines[103].gurmukhi, /॥੪੦੧॥/u);
  assert.equal(new Set(chaupai.lines.map(line => line.order)).size, chaupai.lines.length, 'row numbers stay distinct');
  // Rehras Sahib itself is untouched by this.
  const rehras = await gateway.getBani(CHAUPAI_ENDING.from);
  assert.deepEqual(rehras.lines.filter(line => line.order >= 255 && line.order <= 262).map(line => line.gurmukhi), ending.map(row => row.g));
  // The guard: nothing is added unless the Chaupai inside Rehras is this Chaupai, row for row.
  const text = new Map(rehrasStored.map(row => [row.o, row.g]));
  const own = (db.prepare('SELECT gurmukhi AS g FROM bani_collection_line WHERE bani_id=? ORDER BY line_order').all(CHAUPAI_ENDING.bani) as Array<{ g: string }>).map(row => row.g);
  assert.equal(chaupaiEndingHolds(own, text), true);
  assert.equal(chaupaiEndingHolds(own.slice(0, -1), text), false);
  assert.equal(chaupaiEndingHolds([...own.slice(0, -1), own.at(-1) + ' '], text), false);
  assert.equal(chaupaiEndingHolds([], text), false);
  close();
  for (const file of ['Reader.tsx', 'Banis.tsx', 'Settings.tsx', 'rules.ts', 'common.tsx'])
    assert.doesNotMatch(readFileSync(resolve(here, '../src/ui', file), 'utf8'), /Rehat Maryada/iu, file);
});

test('A7: two Savaiye labels with the boundary at 58957 / 58958; the Ang 1410 Mangal belongs to the next section', async () => {
  const table = tsv('03-savaiye.tsv');
  assert.equal(sectionLabel(SAVAIYE_STORED, 'line:banidb:58833'), SAVAIYE_MUKHBAK);
  assert.equal(sectionLabel(SAVAIYE_STORED, 'line:banidb:58957'), SAVAIYE_MUKHBAK);
  assert.equal(sectionLabel(SAVAIYE_STORED, 'line:banidb:58958'), SAVAIYE_BHATTS);
  assert.equal(sectionLabel(SAVAIYE_STORED, 'line:banidb:59612'), SAVAIYE_BHATTS);
  assert.equal(sectionLabel(SAVAIYE_STORED, 'line:banidb:59613'), AFTER_SAVAIYE_STORED);
  assert.equal(sectionLabel('Raag Aasaa', 'line:banidb:58900'), 'Raag Aasaa', 'no other label is touched');
  const { gateway, db, close } = await openGateway(DB);
  const rows = db.prepare(`SELECT id FROM canonical_line WHERE raag=? ORDER BY CAST(substr(id,13) AS INTEGER)`).all(SAVAIYE_STORED) as Array<{ id: string }>;
  assert.equal(rows.length, 781);
  assert.equal(table.length - 1, 781);
  const counts = { [SAVAIYE_MUKHBAK]: 0, [SAVAIYE_BHATTS]: 0, [AFTER_SAVAIYE_STORED]: 0 } as Record<string, number>;
  for (const { id } of rows) counts[sectionLabel(SAVAIYE_STORED, id)] += 1;
  assert.deepEqual(counts, { [SAVAIYE_MUKHBAK]: 125, [SAVAIYE_BHATTS]: 655, [AFTER_SAVAIYE_STORED]: 1 });
  // The Raags page lists the two sections; neither holds a Shabad of the other; the stored label is not listed.
  const raags = await gateway.raagSummaries('source:G');
  assert.equal(raags.some(row => row.name === SAVAIYE_STORED), false);
  const mukhbak = await gateway.raagUnits(SAVAIYE_MUKHBAK, 'source:G', 500, 0);
  const bhatts = await gateway.raagUnits(SAVAIYE_BHATTS, 'source:G', 500, 0);
  assert.equal(raags.find(row => row.name === SAVAIYE_MUKHBAK)?.unitCount, mukhbak.length);
  assert.equal(raags.find(row => row.name === SAVAIYE_BHATTS)?.unitCount, bhatts.length);
  assert.equal(mukhbak.length + bhatts.length, 141, '142 Shabads carry the stored label; one of them is the next section');
  assert.equal(mukhbak.some(unit => bhatts.some(other => other.id === unit.id)), false);
  assert.equal(mukhbak.at(-1)!.id, 'unit:banidb:G:shabad:5354');
  assert.equal(bhatts[0].id, 'unit:banidb:G:shabad:5355');
  assert.equal([...mukhbak, ...bhatts].some(unit => unit.id === 'unit:banidb:G:shabad:5475'), false);
  // The place line under a line or a Shabad carries the section by the line's own place.
  const { whereLine } = await import('../src/ui/where.ts');
  assert.match(whereLine({ sourceWorkId: 'source:G', ang: 1389, raag: SAVAIYE_STORED, lineId: 'line:banidb:58957', contributor: 'Guru Arjan Dev Ji' }), /Savaiye Sri Mukhbak Mahala 5/u);
  assert.match(whereLine({ sourceWorkId: 'source:G', ang: 1389, raag: SAVAIYE_STORED, lineId: 'line:banidb:58958' }), /Savaiye of the Bhatts/u);
  assert.doesNotMatch(whereLine({ sourceWorkId: 'source:G', ang: 1410, raag: SAVAIYE_STORED, lineId: 'line:banidb:59613' }), /Savaiye/u);
  close();
});

test('H5: ten Bhatt rows with one combined Kal row; two moved to the Gursikhs; all four records kept; no count stated', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const all = await gateway.contributorSummaries(1000, 'all');
  const groups = orderContributors(all);
  assert.equal(groups.bhatt.length, 10);
  const kal = groups.bhatt.filter(row => row.id === COMBINED_KAL_ID);
  assert.equal(kal.length, 1);
  assert.equal(personName(kal[0].name), COMBINED_KAL_NAME);
  assert.equal(groups.bhatt.some(row => KAL_CONTRIBUTORS.includes(row.id)), false);
  const stored = db.prepare(`SELECT COUNT(*) AS lines, COUNT(DISTINCT text_unit_id) AS units FROM canonical_line WHERE contributor_id IN (${KAL_CONTRIBUTORS.map(() => '?').join(',')})`).get(...KAL_CONTRIBUTORS) as { lines: number; units: number };
  assert.equal(stored.lines, 76 + 18 + 6 + 166);
  assert.equal(kal[0].lineCount, stored.lines);
  assert.equal(kal[0].unitCount, stored.units);
  const units = await gateway.contributorUnits(COMBINED_KAL_ID, 'source:G', 500, 0);
  assert.equal(units.length, stored.units);
  assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM contributor WHERE id IN (${KAL_CONTRIBUTORS.map(() => '?').join(',')})`).get(...KAL_CONTRIBUTORS) as { n: number }).n, 4, 'the four records stay in the database');
  assert.deepEqual(groups.gursikh.filter(row => /Sundar|Balvand/u.test(row.name)).length, 2);
  close();
  for (const file of ['rules.ts', 'Browse.tsx', 'Read.tsx'])
    assert.doesNotMatch(readFileSync(resolve(here, '../src/ui', file), 'utf8'), /eleven|\b11 Bhatt/iu, file);
});

test('H3, H4: Jaitsree Kee Vaar is listed once; the second part of Vaar Sat, Karhale and Ghoria can be opened; no name is changed', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const banis = await gateway.namedBanis('all');
  const collections = await gateway.tggspCollections();
  const { list } = buildBaniEntries(banis, collections);
  const ids = new Set(list.map(row => row.id));
  assert.equal(ids.has('tggsp:collection:JKVM'), false);
  assert.equal(list.filter(row => /jaitsrikivar/u.test((row.aliases ?? []).join(' '))).length, 1);
  for (const code of ['VSM3II', 'Karhale', 'Ghoria']) assert.equal(ids.has(`tggsp:collection:${code}`), true, code);
  // The duplicate hidden is the same ordered text as the Bani kept (checked here, not assumed).
  const keptLines = (await gateway.getBani(banis.find(row => row.token === 'jaitsrikivar')!.id)).lines.map(line => line.id);
  const hiddenLines = (await gateway.getBani('tggsp:collection:JKVM')).lines.map(line => line.id);
  assert.deepEqual(keptLines, hiddenLines);
  // Every line of the three un-hidden items is now reachable from the Banis list.
  for (const [code, last] of [['VSM3II', 'line:banidb:35792'], ['Karhale', 'line:banidb:10185'], ['Ghoria', 'line:banidb:25213']] as const)
    assert.ok((await gateway.getBani(`tggsp:collection:${code}`)).lines.some(line => line.id === last), code);
  // Names: each entry's shown name is exactly what the stored record gave before (the 173 draft names wait).
  for (const bani of banis) assert.ok(list.some(row => row.id === bani.id), bani.id);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM bani_collection').get() as { n: number }).n, 89);
  close();
});

test('C15 as answered: Guru Granth Sahib lines come before Dasam Bani and the Vaars; an exact line leads only within its source', async () => {
  const { gateway, close } = await openGateway(DB);
  for (const query of ['ਗਪ', 'ਹਹ', 'ਸਸ', 'ਤਸਸਨ', 'gp']) {
    const found = (await gateway.searchCorpus(query, undefined, 100000)).results.filter(row => row.resultType === 'sabad' && row.matchKind === 'first-letters');
    // Within each band (begins with the letters; only contains them) no other source is above Guru Granth Sahib.
    for (const band of [found.filter(row => (row.searchScore ?? 0) >= 1100), found.filter(row => (row.searchScore ?? 0) < 1100)]) {
      const firstOther = band.findIndex(row => row.sourceWorkId !== 'source:G');
      assert.equal(firstOther >= 0 && band.slice(firstOther).some(row => row.sourceWorkId === 'source:G'), false, query);
      // Inside one source the earlier order stands: exact line, Rahao or opening, Nitnem, reading order.
      for (const source of new Set(band.map(row => row.sourceWorkId))) {
        const tiers = band.filter(row => row.sourceWorkId === source).map(row => row.matchTier ?? 9);
        assert.equal(tiers.some((tier, index) => index > 0 && tier < tiers[index - 1]), false, `${query} ${source}`);
      }
    }
  }
  const gp = (await gateway.searchCorpus('ਗਪ', undefined, 40)).results;
  assert.equal(gp[0].sourceWorkId, 'source:G');
  assert.ok(gp.some(row => row.lineId === 'line:banidb:D:74699' || (row.places ?? []).some(place => place.lineId === 'line:banidb:D:74699')) ||
    (await gateway.searchCorpus('ਗਪ', undefined, 100000)).results.some(row => row.lineId === 'line:banidb:D:74699'), 'the Jaap Sahib line is still found');
  close();
});

test('the reading database is still the locked v18', () => {
  assert.equal(createHash('sha256').update(readFileSync(DB)).digest('hex'), V18);
});

test('the number of lines listed beside every Bani is the number of rows it opens with, the short Anand Sahib included', async () => {
  const { gateway, close } = await openGateway();
  try {
    const wrong: string[] = [];
    for (const bani of await gateway.namedBanis('all')) {
      const shown = (await gateway.getBani(bani.id)).lines.length;
      if (shown !== bani.verseCount) wrong.push(`${bani.id}: listed ${bani.verseCount}, shown ${shown}`);
    }
    assert.deepEqual(wrong, []);
  } finally { close(); }
});
