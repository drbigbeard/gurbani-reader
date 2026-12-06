#!/usr/bin/env node
// v15: v14 plus every TGGSP passage the first import left out.
//
// The first import dropped, without saying so, any passage whose Gurbani did not match the
// canonical text letter for letter (a 26-line salok of Asa Ki Var among them), and any line
// written with a different half-letter sign. Before anything else this build places those
// passages and lines (scripts/place-tggsp-passages.mjs) and then checks that every passage of
// the capture that has English has it in the database. If one does not, the build stops.
//
// The same build as v12, from the same TGGSP capture, with two differences:
//   * the owner layer now holds the line-by-line division the owner approved for the 138
//     passages that v12 only proposed or showed whole;
//   * it checks the owner's text against TGGSP's. If a TGGSP pull has changed a passage the
//     owner has settled, the owner's text is kept, the conflict is written to the report, and
//     the build stops until the owner has resolved it (see scripts/owner-layer-baseline.mjs).
//     There is no switch to carry on regardless.
//
//  1. Re-applies the owner layer (workbook divisions, heading English, spellings).
//  2. Divides the remaining TGGSP passages line by line (scripts/divide-passages.mjs),
//     links Gurbani lines that were never matched to their passage, and removes TGGSP's
//     draft placeholder text.
//  3. Puts BaniDB's transliteration back on every Guru Granth Sahib line. About 5,500 lines
//     carried TGGSP's academic style instead ("sace" for "sache"), which mixed two styles on
//     one screen and stopped ordinary Roman spellings from finding those lines in search.
//     The TGGSP style is kept in its own table and offered only for a Shabad that has it on
//     every line.
//  4. Rebuilds the Roman search entries for the lines changed in step 3, and the Roman
//     first-letter entries for every line (they were split at brackets).
//
// Usage: node scripts/upgrade-mobile-db-v15.mjs <v11 db> <v15 db> <BaniDB snapshot folder> <TGGSP capture folder> [report.json]
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { consonantIndexText, normalizeRoman, phoneticIndexText } from '../src/lib/search-core.ts';
import { applyOwnerLayer } from './apply-owner-layer.mjs';
import { dividePassages, linkLinesInsidePassages, removePlaceholders } from './divide-passages.mjs';
import { heldBackPassages, holdBack, passagesWithoutTheirEnglish, placeTggspPassages, translationLinesOnly, useTranslationLinesOnly } from './place-tggsp-passages.mjs';

const inputPath = resolve(process.argv[2] ?? 'public/assets/databases/gurbani_reader_v11SQLite.db');
const outputPath = resolve(process.argv[3] ?? 'public/assets/databases/gurbani_reader_v15SQLite.db');
const snapshotPath = resolve(process.argv[4] ?? '.cache/banidb-v013');
const capturePath = resolve(process.argv[5] ?? '.cache/tggsp-capture');
const reportPath = process.argv[6] ? resolve(process.argv[6]) : null;
const buildingPath = `${outputPath}.building`;
if (!existsSync(inputPath)) throw new Error(`v11 database is missing: ${inputPath}`);
if (!existsSync(`${snapshotPath}/angs/G`)) throw new Error(`BaniDB snapshot is missing: ${snapshotPath}/angs/G`);
if (!existsSync(`${capturePath}/tggsp-provider.json`)) throw new Error(`TGGSP capture is missing: ${capturePath}/tggsp-provider.json`);
mkdirSync(dirname(outputPath), { recursive: true });
for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${buildingPath}${suffix}`, { force: true });
copyFileSync(inputPath, buildingPath);

const layer = JSON.parse(readFileSync(new URL('../data/owner-layer/tggsp-owner-layer.json', import.meta.url), 'utf8'));
const baselineFile = new URL('../data/owner-layer/tggsp-approved-baseline.json', import.meta.url);
const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : null;
// First letter of each word. Earlier releases split words at brackets, so BaniDB's "ana(n)dh"
// counted as three words and first-letter search in Roman missed those lines.
const latinInitials = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase()
  .split(/\s+/u).map(word => word.replace(/[^a-z]/gu, '')[0] ?? '').join('');

const db = new DatabaseSync(buildingPath);
try {
  db.exec('PRAGMA foreign_keys=OFF; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE;');
  const placeholdersRemoved = removePlaceholders(db);
  // 0. Passages and lines the first import left out. Nothing with English may be left unplaced.
  const held = heldBackPassages();
  const heldBack = holdBack(db, held);
  const lifted = translationLinesOnly();
  const translationLinesOnlyUsed = useTranslationLinesOnly(db, capturePath, lifted);
  const placing = placeTggspPassages(db, capturePath, layer, held, lifted);
  placing.heldBackByOwnerDecision = heldBack;
  placing.translationLinesOnly = translationLinesOnlyUsed;
  const stillWithoutEnglish = passagesWithoutTheirEnglish(db, capturePath, held);
  if (placing.unplaced.length || stillWithoutEnglish.length) {
    if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ status: 'stopped: TGGSP passages with English could not be placed', placing, stillWithoutEnglish }, null, 2)}\n`);
    throw new Error(`${stillWithoutEnglish.length} TGGSP passage(s) that have English are not in the database: ${stillWithoutEnglish.join(', ')}. `
      + 'Each must be placed (or the owner told why it cannot be) before a database is written.');
  }
  const linesLinkedInsidePassages = linkLinesInsidePassages(db);
  const report = { placeholdersRemoved, placing, linesLinkedInsidePassages, ownerLayer: applyOwnerLayer(db, layer, baseline) };
  if (report.ownerLayer.conflicts) {
    const { fingerprints, ...conflictReport } = report.ownerLayer;
    if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ status: 'stopped: TGGSP differs from text the owner has settled', ownerLayer: conflictReport }, null, 2)}\n`);
    throw new Error(`${report.ownerLayer.conflicts} conflict(s) between a TGGSP pull and the owner's settled text. Nothing was overwritten and no database was written. `
      + `Changed under an owner line: ${report.ownerLayer.providerChangedUnderOwnerEdit.map(row => row.passage).join(', ') || 'none'}. `
      + `Passage changed since approval: ${report.ownerLayer.providerChangedSinceApproval.map(row => row.passage).join(', ') || 'none'}. `
      + `Approved passage that can no longer be divided: ${report.ownerLayer.approvedPassagesNoLongerDivided.map(row => row.passage).join(', ') || 'none'}. `
      + 'The owner decides each one; then record the decision with scripts/owner-layer-baseline.mjs --accept <passage>.');
  }
  report.division = dividePassages(db, layer);
  // Every passage that has TGGSP English must be shown line by line: none whole, none half-divided.
  report.wholePassages = db.prepare(`SELECT a.collection_code || ':' || a.section_id || ':' || a.subsection_id AS passage, COUNT(DISTINCT m.canonical_line_id) AS lines,
      COUNT(DISTINCT o.canonical_line_id) AS divided
    FROM tggsp_line_alignment p JOIN tggsp_line_alignment a ON a.collection_code=p.collection_code AND a.section_id=p.section_id AND a.subsection_id=p.subsection_id
    JOIN tggsp_line_member m ON m.alignment_id=a.id LEFT JOIN owner_line_text o ON o.canonical_line_id=m.canonical_line_id AND o.kind='line'
    WHERE p.translation_scope='passage' AND p.literal_translation_en<>'' GROUP BY 1 HAVING divided<lines`).all();

  // 3. Transliteration.
  const banidb = new Map();
  for (const file of readdirSync(`${snapshotPath}/angs/G`)) {
    for (const verse of JSON.parse(readFileSync(`${snapshotPath}/angs/G/${file}`, 'utf8')).page ?? []) {
      const text = String(verse.transliteration?.english || verse.transliteration?.en || '').trim();
      if (text) banidb.set(String(verse.verseId), text);
    }
  }
  db.exec(`DROP TABLE IF EXISTS line_transliteration_style;
    CREATE TABLE line_transliteration_style (
      canonical_line_id TEXT PRIMARY KEY NOT NULL REFERENCES canonical_line(id),
      tggsp TEXT NOT NULL,
      shabad_complete INTEGER NOT NULL DEFAULT 0   -- 1 when every line of the Shabad has TGGSP style
    );`);
  const keepStyle = db.prepare('INSERT INTO line_transliteration_style(canonical_line_id, tggsp) VALUES (?,?)');
  const setLine = db.prepare('UPDATE canonical_line SET transliteration=? WHERE id=?');
  const setIndex = db.prepare('UPDATE line_search_index SET normalized_roman=?, phonetic_roman=?, consonant_roman=?, initials_latin=? WHERE line_id=?');
  const dropFts = db.prepare('DELETE FROM line_search_fts WHERE rowid=?');
  const addFts = db.prepare(`INSERT INTO line_search_fts(line_id,text_unit_id,roman,roman_phonetic,roman_consonants,gurmukhi,gurmukhi_loose,initials_gurmukhi,initials_latin)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  // line_search_fts has no index on line_id; read it once.
  const fts = new Map(db.prepare('SELECT rowid, line_id, text_unit_id, gurmukhi, gurmukhi_loose, initials_gurmukhi FROM line_search_fts').all().map(row => [row.line_id, row]));
  report.transliteration = { restored: 0, notInSnapshot: 0 };
  for (const line of db.prepare(`SELECT id, upstream_id, COALESCE(transliteration,'') AS text FROM canonical_line WHERE source_work_id='source:G'`).all()) {
    const original = banidb.get(String(line.upstream_id));
    if (original === undefined) { report.transliteration.notInSnapshot += 1; continue; }
    if (original === line.text) continue;
    if (line.text) keepStyle.run(line.id, line.text);
    setLine.run(original, line.id);
    const roman = normalizeRoman(original), phonetic = phoneticIndexText(original), consonants = consonantIndexText(original), initials = latinInitials(original);
    setIndex.run(roman, phonetic, consonants, initials, line.id);
    const old = fts.get(line.id);
    if (!old) throw new Error(`No search entry for ${line.id}`);
    dropFts.run(old.rowid);
    addFts.run(line.id, old.text_unit_id, roman, phonetic, consonants, old.gurmukhi, old.gurmukhi_loose, old.initials_gurmukhi, initials);
    report.transliteration.restored += 1;
  }
  // 4b. First letters for every line in the database, by whole words.
  const setInitials = db.prepare('UPDATE line_search_index SET initials_latin=? WHERE line_id=?');
  report.transliteration.firstLettersCorrected = 0;
  for (const line of db.prepare(`SELECT l.id, COALESCE(l.transliteration,'') AS text, i.initials_latin AS initials
      FROM canonical_line l JOIN line_search_index i ON i.line_id=l.id`).all()) {
    const initials = latinInitials(line.text);
    if (initials === line.initials) continue;
    setInitials.run(initials, line.id);
    report.transliteration.firstLettersCorrected += 1;
  }
  db.exec(`UPDATE line_search_fts SET initials_latin=(SELECT i.initials_latin FROM line_search_index i WHERE i.line_id=line_search_fts.line_id)
    WHERE initials_latin IS NOT (SELECT i.initials_latin FROM line_search_index i WHERE i.line_id=line_search_fts.line_id)`);
  db.exec(`UPDATE line_transliteration_style SET shabad_complete=1 WHERE canonical_line_id IN (
      SELECT l.id FROM canonical_line l WHERE l.text_unit_id IN (
        SELECT u.text_unit_id FROM canonical_line u LEFT JOIN line_transliteration_style s ON s.canonical_line_id=u.id
        WHERE u.source_work_id='source:G' GROUP BY u.text_unit_id HAVING COUNT(*)=COUNT(s.canonical_line_id)));`);
  report.transliteration.shabadsWithFullTggspStyle = Number(db.prepare(`SELECT COUNT(DISTINCT l.text_unit_id) n FROM line_transliteration_style s
    JOIN canonical_line l ON l.id=s.canonical_line_id WHERE s.shabad_complete=1`).get().n);

  const owner = report.ownerLayer, division = report.division;
  const metadata = db.prepare('INSERT OR REPLACE INTO metadata(key,value) VALUES (?,?)');
  metadata.run('schema_release', 'v15');
  metadata.run('owner_layer', `workbook ${layer.source?.workbookSha256?.slice(0, 12) ?? ''} and passage review: ${owner.passagesDivided} passages divided, ${owner.headingLines} heading lines`);
  metadata.run('passage_division', `v15: ${owner.passagesDivided} by the owner, ${division.dividedConfirmed} confirmed by verse numbers, ${division.dividedProposed} proposed, ${division.keptWhole} kept whole, ${division.noEnglish} without TGGSP English`);
  metadata.run('transliteration_model', 'BaniDB on every line; TGGSP style kept separately for complete Shabads');
  db.exec('COMMIT');
  db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE; VACUUM; ANALYZE;');
  const integrity = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
  if (integrity !== 'ok') throw new Error(`SQLite integrity check failed: ${integrity}`);
  const lines = Number(db.prepare('SELECT COUNT(*) n FROM canonical_line').get().n);
  if (Number(db.prepare('SELECT COUNT(*) n FROM line_search_fts').get().n) !== lines) throw new Error('Search index and line count differ');
  db.close();
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${outputPath}${suffix}`, { force: true });
  renameSync(buildingPath, outputPath);
  if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const { review, ...counts } = division;
  console.log(JSON.stringify({ status: 'pass', placeholdersRemoved,
    placing: { passagesAdded: placing.added.length, linesLinked: placing.linesLinked.length, unplacedPanjabiOnly: placing.unplacedPanjabiOnly.length, wordMeaningsAdded: placing.wordMeaningsAdded }, wholePassages: report.wholePassages.length,
    ownerLayer: { ...owner, fingerprints: Object.keys(owner.fingerprints).length, passagesKeptWhole: owner.passagesKeptWhole.length, providerChangedUnderOwnerEdit: owner.providerChangedUnderOwnerEdit.length },
    division: { ...counts, forReview: review.length }, transliteration: report.transliteration }, null, 2));
} catch (error) {
  try { db.exec('ROLLBACK'); } catch { /* transaction may already be closed */ }
  db.close();
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${buildingPath}${suffix}`, { force: true });
  throw error;
}
