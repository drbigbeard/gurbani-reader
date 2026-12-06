#!/usr/bin/env node
// v11: refresh the TGGSP (SikhRI) layer from a newer provider snapshot.
//
// Canonical Gurmukhi, BaniDB translations, search tables and Bani readings are not
// touched. The provider layers (provider_content, glossary_entry, term_form) are
// replaced from the snapshot, each provider subsection is mapped to a Shabad with the
// same rule the original import used, and the TGGSP tables are then rebuilt by the
// existing v5, v9 and v10 steps so the RC5 "line or passage, never inferred" rule
// still holds.
//
// Usage: node scripts/upgrade-mobile-db-v11.mjs <v10 db> <v11 db> <snapshot folder> [report.json]
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { WORDS, houseStyle, houseStyleJson } from './tggsp-house-style.mjs';
import { applyOwnerLayer } from './apply-owner-layer.mjs';
import { DatabaseSync } from 'node:sqlite';

const here = dirname(fileURLToPath(import.meta.url));
const inputPath = resolve(process.argv[2] ?? 'public/assets/databases/gurbani_reader_v10SQLite.db');
const outputPath = resolve(process.argv[3] ?? 'public/assets/databases/gurbani_reader_v11SQLite.db');
const snapshotRoot = resolve(process.argv[4] ?? '../gurbani-corpus-poc/imports');
const reportPath = process.argv[5] && !process.argv[5].startsWith('--') ? resolve(process.argv[5]) : null;
if (!existsSync(inputPath)) throw new Error(`v10 database is missing: ${inputPath}`);

const includeUnpublished = process.argv.includes('--include-unpublished');
// Collections the owner releases as full collections although TGGSP still lists them as
// unpublished, for example --release-collections=JJS,GSukh (Jap Ji Sahib, Sukhmani Sahib).
const releaseCollections = (process.argv.find(arg => arg.startsWith('--release-collections='))?.split('=')[1] ?? '')
  .split(',').map(code => code.trim()).filter(Boolean);
const skipHouseStyle = process.argv.includes('--no-house-style');
// The owner's manual work (line division, headings, corrections). Applied last, so it always wins.
const ownerLayerPath = resolve(process.argv.find(arg => arg.startsWith('--owner-layer='))?.split('=')[1]
  ?? resolve(here, '../data/owner-layer/tggsp-owner-layer.json'));
const skipOwnerLayer = process.argv.includes('--no-owner-layer');
const provider = readJson('tggsp-provider.json');
const enrichment = readJson('tggsp-mobile-enrichment.json');

// The provider's catalogue marks each collection as published or not. Work that SikhRI
// has not released (drafts still in preparation) is left out unless asked for.
const catalogueDir = resolve(snapshotRoot, 'tggsp-raw', 'sikhri-bani-sql-index');
const catalogue = readdirSync(catalogueDir).filter(file => file.endsWith('.json')).sort()
  .flatMap(file => JSON.parse(readFileSync(resolve(catalogueDir, file), 'utf8')).value ?? []);
const allCodes = new Set(catalogue.map(row => row.BaniCode));
const publishedCodes = new Set(catalogue.filter(row => row.IsPublished === true).map(row => row.BaniCode));
for (const code of releaseCollections) {
  if (!allCodes.has(code)) throw new Error(`--release-collections names an unknown collection: ${code}`);
  publishedCodes.add(code);
}
const codeOf = id => String(id).split(':')[1];
const publication = { publishedCollections: publishedCodes.size, unpublishedCollections: allCodes.size - publishedCodes.size,
  includeUnpublished, ownerReleasedCollections: releaseCollections, contentRecordsLeftOut: 0, dictionaryEntriesLeftOut: 0 };
if (!includeUnpublished) {
  const keep = row => publishedCodes.has(codeOf(row.id));
  publication.contentRecordsLeftOut = enrichment.providerContent.filter(row => !keep(row)).length;
  provider.records = provider.records.filter(keep);
  enrichment.providerContent = enrichment.providerContent.filter(keep);
  const droppedEntries = new Set();
  enrichment.glossaryEntries = enrichment.glossaryEntries.filter(row => {
    let code = null;
    try { code = JSON.parse(row.content).baniCode; } catch { /* keep entries without readable metadata */ }
    if (code && allCodes.has(code) && !publishedCodes.has(code)) { droppedEntries.add(row.id); return false; }
    return true;
  });
  publication.dictionaryEntriesLeftOut = droppedEntries.size;
  enrichment.termForms = enrichment.termForms.filter(row => !droppedEntries.has(row.glossaryEntryId));
}
const releaseId = provider.providerRelease?.id;
if (!releaseId) throw new Error('Snapshot has no provider release id');

const stage = suffix => `${outputPath}.${suffix}.tmp`;
const cleanup = path => { for (const s of ['', '-wal', '-shm', '-journal']) rmSync(`${path}${s}`, { force: true }); };
for (const path of [stage('a'), stage('b'), stage('c'), outputPath]) cleanup(path);
copyFileSync(inputPath, stage('a'));

// ── 1. Map each provider subsection to one Shabad (original align-tggsp rule) ──────
let db = new DatabaseSync(stage('a'));
db.exec('PRAGMA foreign_keys = ON;');
const canonicalByForm = new Map();
for (const line of db.prepare(`SELECT id, text_unit_id AS textUnitId, ang, gurmukhi
    FROM canonical_line WHERE source_work_id='source:G'`).all()) {
  const form = comparable(line.gurmukhi);
  const list = canonicalByForm.get(form) ?? [];
  list.push(line);
  canonicalByForm.set(form, list);
}
// One long string of every Guru Granth Sahib line in reading order, with the offsets
// at which each line starts, for the contiguous-run rule below.
const ordered = db.prepare(`SELECT id, text_unit_id AS textUnitId, ang, gurmukhi FROM canonical_line
  WHERE source_work_id='source:G' ORDER BY ang, line_order, CAST(upstream_id AS INTEGER), id`).all();
let stream = '';
const lineStart = new Map();
const lineEnd = new Map();
for (const line of ordered) {
  const key = letters(line.gurmukhi);
  if (!key) continue;
  lineStart.set(stream.length, line);
  stream += key;
  lineEnd.set(stream.length, line);
}
function unitByContiguousRun(content, expectedAng) {
  const wanted = letters(splitProviderLines(content).filter(line => !/^[-–—]\s*ਗੁਰੂ ਗ੍ਰੰਥ ਸਾਹਿਬ/u.test(line)).join(''));
  if (wanted.length < 12) return null;
  const runs = [];
  for (let at = stream.indexOf(wanted); at !== -1; at = stream.indexOf(wanted, at + 1)) {
    const first = lineStart.get(at);
    const last = lineEnd.get(at + wanted.length);
    if (first && last) runs.push({ first, last, at });
  }
  const near = expectedAng ? runs.filter(run => run.first.ang >= expectedAng - 2 && run.first.ang <= expectedAng + 3) : runs;
  const chosen = near.length === 1 ? near[0] : runs.length === 1 ? runs[0] : null;
  if (!chosen) return null;
  if (chosen.first.textUnitId !== chosen.last.textUnitId) { mappingReport.runSpansSeveralShabads += 1; return null; }
  return chosen.first.textUnitId;
}
const previous = new Map(db.prepare('SELECT id, text_unit_id AS textUnitId, content FROM provider_content').all()
  .map(row => [String(row.id), row]));

const unitByRecordId = new Map();
const mappingReport = { subsections: 0, mappedByContiguousRun: 0, runSpansSeveralShabads: 0, mapped: 0, unmapped: 0, unmappedNoLineMatched: 0, unmappedSeveralShabads: 0,
  carriedSame: 0, carriedChanged: [], previouslyMappedNowUnmapped: [], newlyMapped: 0, newSubsectionsMapped: 0,
  newSubsectionsUnmapped: [] };
for (const group of groupBySubsection(provider.records).values()) {
  const reference = group.find(row => row.contentType === 'reference_gurmukhi');
  if (!reference) continue;
  mappingReport.subsections += 1;
  const expectedAng = Number.parseInt(String(reference.expectedAngStart ?? ''), 10) || 0;
  const units = new Set();
  for (const text of splitProviderLines(reference.content)) {
    const candidates = canonicalByForm.get(comparable(text)) ?? [];
    let hit = candidates.length === 1 ? candidates[0] : null;
    if (!hit && candidates.length > 1 && expectedAng) {
      const near = candidates.filter(row => row.ang >= expectedAng - 2 && row.ang <= expectedAng + 80);
      if (near.length === 1) hit = near[0];
    }
    if (hit) units.add(hit.textUnitId);
  }
  let unitId = units.size === 1 ? [...units][0] : null;
  if (!unitId && units.size === 0) {
    // Second rule. TGGSP often prints two or more canonical lines on one line, so no
    // single line matches. Accept the subsection when its whole reference text is,
    // letter for letter, one unbroken run of complete canonical lines inside one Shabad.
    unitId = unitByContiguousRun(reference.content, expectedAng);
    if (unitId) mappingReport.mappedByContiguousRun += 1;
  }
  for (const record of group) unitByRecordId.set(record.id, unitId);

  const before = previous.get(reference.id);
  if (unitId) mappingReport.mapped += 1;
  else {
    mappingReport.unmapped += 1;
    if (units.size === 0) mappingReport.unmappedNoLineMatched += 1; else mappingReport.unmappedSeveralShabads += 1;
  }
  if (before) {
    if (before.textUnitId && unitId === before.textUnitId) mappingReport.carriedSame += 1;
    else if (before.textUnitId && unitId) mappingReport.carriedChanged.push({ id: reference.id, was: before.textUnitId, now: unitId });
    else if (before.textUnitId && !unitId) mappingReport.previouslyMappedNowUnmapped.push(reference.id);
    else if (!before.textUnitId && unitId) mappingReport.newlyMapped += 1;
  } else if (unitId) mappingReport.newSubsectionsMapped += 1;
  else mappingReport.newSubsectionsUnmapped.push(reference.id);
}

// ── 2. Replace the provider layers ───────────────────────────────────────────────
const nullable = value => (value == null || value === 'null' || value === 'None' || value === '' ? null : value);
db.exec(`CREATE TABLE _v11_crosswalk_keep AS SELECT * FROM bani_line_crosswalk;`);
db.exec('BEGIN IMMEDIATE');
db.exec('DELETE FROM token_mapping; DELETE FROM term_form; DELETE FROM glossary_entry; DELETE FROM provider_content;');
const insertContent = db.prepare(`INSERT INTO provider_content
  (id, provider, provider_release_id, content_type, canonical_line_id, text_unit_id, content, attribution_label, mapping_status)
  VALUES (?,?,?,?,?,?,?,?,?)`);
for (const row of enrichment.providerContent ?? []) {
  const unitId = unitByRecordId.get(row.id) ?? null;
  insertContent.run(row.id, row.provider, row.providerReleaseId ?? releaseId, row.contentType, null, unitId,
    row.content, row.attributionLabel, unitId ? 'mapped_to_canonical_text_unit' : 'unmapped_provider_subsection');
}
const insertGlossary = db.prepare(`INSERT INTO glossary_entry
  (id, headword, provider, provider_release_id, content, review_status) VALUES (?,?,?,?,?,?)`);
for (const row of enrichment.glossaryEntries ?? [])
  insertGlossary.run(row.id, row.headword, row.provider, row.providerReleaseId ?? releaseId, row.content, row.reviewStatus);
const insertTerm = db.prepare(`INSERT INTO term_form
  (id, glossary_entry_id, written_form, comparison_form, transliteration, relation_type) VALUES (?,?,?,?,?,?)`);
for (const row of enrichment.termForms ?? [])
  insertTerm.run(row.id, nullable(row.glossaryEntryId), row.writtenForm,
    row.comparisonForm ?? String(row.writtenForm).normalize('NFC'), nullable(row.transliteration), row.relationType);
db.exec('COMMIT');
db.close();

// ── 3. Rebuild TGGSP tables with the existing, already-reviewed steps ─────────────
const run = (script, ...args) => JSON.parse(execFileSync(process.execPath, [resolve(here, script), ...args],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, TGGSP_RELEASE_COLLECTIONS: releaseCollections.join(',') } }));
const v5 = run('upgrade-mobile-db-v5.mjs', stage('a'), snapshotRoot);

// v5 rebuilds the Bani crosswalk for Guru Granth Sahib only; put back the full one.
db = new DatabaseSync(stage('a'));
db.exec(`BEGIN IMMEDIATE; DELETE FROM bani_line_crosswalk;
  INSERT INTO bani_line_crosswalk SELECT * FROM _v11_crosswalk_keep; DROP TABLE _v11_crosswalk_keep; COMMIT;`);
db.close();

const v9 = run('upgrade-mobile-db-v9.mjs', stage('a'), stage('b'));
const v10 = run('upgrade-mobile-db-v10.mjs', stage('b'), stage('c'));

// ── 4. Coverage flags, metadata, checks ──────────────────────────────────────────
db = new DatabaseSync(stage('c'));
// A passage must carry the provider's whole translation for that subsection. The line-count
// alignment in v5 can drop sentences (register C-01), so rebuild every passage from the
// stored provider text and count what that restores.
db.exec('BEGIN IMMEDIATE');
const passageRows = db.prepare(`SELECT id, literal_translation_en AS en, literal_translation_pa AS pa
  FROM tggsp_line_alignment WHERE translation_scope='passage' ORDER BY id`).all();
const passagesPerGroup = new Map();
for (const row of passageRows) {
  const key = row.id.replace(/:reference_gurmukhi:line:\d+$/u, '');
  passagesPerGroup.set(key, (passagesPerGroup.get(key) ?? 0) + 1);
}
const contentById = db.prepare('SELECT content FROM provider_content WHERE id=?');
const setPassage = db.prepare('UPDATE tggsp_line_alignment SET literal_translation_en=?, literal_translation_pa=? WHERE id=?');
const passageRepair = { passages: passageRows.length, englishRestored: 0, panjabiRestored: 0, skippedSplitGroups: 0 };
for (const row of passageRows) {
  const key = row.id.replace(/:reference_gurmukhi:line:\d+$/u, '');
  if (passagesPerGroup.get(key) !== 1) { passageRepair.skippedSplitGroups += 1; continue; }
  const full = type => passageLines(contentById.get(`${key}:${type}`)?.content ?? '').join('\n');
  const en = full('literal_translation_en') || row.en;
  const pa = full('literal_translation_pa') || row.pa;
  if (en !== row.en) passageRepair.englishRestored += 1;
  if (pa !== row.pa) passageRepair.panjabiRestored += 1;
  if (en !== row.en || pa !== row.pa) setPassage.run(en, pa, row.id);
}
db.exec(`
  DELETE FROM provider_line_coverage;
  INSERT INTO provider_line_coverage(canonical_line_id,has_sikhri_translation,has_sikhri_terms,has_banidb_translation)
  SELECT l.id,
    CASE WHEN EXISTS (
      SELECT 1 FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id
      JOIN tggsp_line_alignment g ON g.collection_code=a.collection_code AND g.section_id=a.section_id
        AND g.subsection_id=a.subsection_id
      WHERE m.canonical_line_id=l.id AND (g.literal_translation_en<>'' OR g.literal_translation_pa<>'')
    ) THEN 1 ELSE 0 END,
    CASE WHEN EXISTS (SELECT 1 FROM tggsp_line_term t WHERE t.canonical_line_id=l.id) THEN 1 ELSE 0 END,
    CASE WHEN EXISTS (
      SELECT 1 FROM line_translation t WHERE t.canonical_line_id=l.id AND t.provider='banidb' AND t.language='en'
    ) THEN 1 ELSE 0 END
  FROM canonical_line l;`);
// ── 5. House spelling and spacing for all TGGSP English (see tggsp-house-style.mjs) ──
const houseStyleReport = { applied: !skipHouseStyle, words: WORDS.map(([from, to]) => `${from} -> ${to}`), changed: {} };
if (!skipHouseStyle) {
  const restyle = (table, key, columns, where = '1=1', styler = houseStyle) => {
    const rows = db.prepare(`SELECT ${key} AS k, ${columns.join(', ')} FROM ${table} WHERE ${where}`).all();
    let changed = 0;
    for (const column of columns) {
      const update = db.prepare(`UPDATE ${table} SET ${column}=? WHERE ${key}=?`);
      for (const row of rows) {
        const styled = styler(row[column]);
        if (styled !== row[column]) { update.run(styled, row.k); changed += 1; }
      }
    }
    houseStyleReport.changed[table] = (houseStyleReport.changed[table] ?? 0) + changed;
  };
  restyle('provider_content', 'id', ['content'], "content_type LIKE '%\\_en' ESCAPE '\\'");
  restyle('tggsp_line_alignment', 'id', ['literal_translation_en']);
  restyle('tggsp_collection', 'code', ['title_en', 'navigation_title', 'introduction_en']);
  restyle('tggsp_collection_section', 'rowid', ['title_en', 'author_en']);
  restyle('tggsp_line_term', 'id', ['meaning_en', 'grammar_en', 'etymology_en']);
  restyle('glossary_entry', 'id', ['content'], "content LIKE '%\"language\":\"english\"%'", houseStyleJson);
}
// ── 6. Owner layer: the owner's manual work, applied on top of whatever TGGSP supplied ──
let ownerLayerReport = { applied: false };
if (!skipOwnerLayer && existsSync(ownerLayerPath)) {
  const layer = JSON.parse(readFileSync(ownerLayerPath, 'utf8'));
  ownerLayerReport = { applied: true, workbookSha256: layer.source?.workbookSha256, ...applyOwnerLayer(db, layer) };
} else db.exec('DROP TABLE IF EXISTS owner_line_text');
// Every search result looks up which TGGSP layers its Shabad has. Without this index that
// lookup read the whole provider table once per result (up to 9 seconds for a common phrase).
db.exec('CREATE INDEX IF NOT EXISTS idx_provider_content_unit ON provider_content(text_unit_id, content_type)');
const metadata = db.prepare('INSERT OR REPLACE INTO metadata(key,value) VALUES (?,?)');
metadata.run('owner_layer', ownerLayerReport.applied
  ? `workbook ${String(ownerLayerReport.workbookSha256).slice(0, 12)}: ${ownerLayerReport.passagesDivided} passages divided, ${ownerLayerReport.headingLines} heading lines`
  : 'none');
metadata.run('tggsp_house_style', skipHouseStyle ? 'none' : `owner spelling and spacing: ${WORDS.map(([from, to]) => `${from}>${to}`).join(', ')}`);
metadata.run('tggsp_owner_released_collections', releaseCollections.join(','));
metadata.run('schema_release', 'v11');
metadata.run('provider_release_id', releaseId);
metadata.run('tggsp_content_refresh', `v11 from ${releaseId}`);
metadata.run('tggsp_unpublished_included', includeUnpublished ? 'yes' : 'no');
db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE; VACUUM; ANALYZE;');
const count = sql => Number(db.prepare(sql).get().n);
const integrity = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
const foreignKeys = db.prepare('PRAGMA foreign_key_check').all().length;
if (integrity !== 'ok') throw new Error(`SQLite integrity check failed: ${integrity}`);
if (foreignKeys) throw new Error(`Foreign key check failed: ${foreignKeys} rows`);
const summary = {
  status: 'pass', database: basename(outputPath), providerReleaseId: releaseId,
  providerContent: count('SELECT COUNT(*) n FROM provider_content'),
  providerContentMapped: count('SELECT COUNT(*) n FROM provider_content WHERE text_unit_id IS NOT NULL'),
  glossaryEntries: count('SELECT COUNT(*) n FROM glossary_entry'),
  termForms: count('SELECT COUNT(*) n FROM term_form'),
  collections: count('SELECT COUNT(*) n FROM tggsp_collection'),
  lineAlignments: count('SELECT COUNT(*) n FROM tggsp_line_alignment'),
  shabadsWithTggsp: count('SELECT COUNT(DISTINCT text_unit_id) n FROM tggsp_line_alignment'),
  linesWithSikhriTranslation: count('SELECT COUNT(*) n FROM provider_line_coverage WHERE has_sikhri_translation=1'),
  linesWithSikhriTerms: count('SELECT COUNT(*) n FROM provider_line_coverage WHERE has_sikhri_terms=1'),
  baniCrosswalkRows: count('SELECT COUNT(*) n FROM bani_line_crosswalk'),
  canonicalLines: count('SELECT COUNT(*) n FROM canonical_line'),
  mapping: { ...mappingReport, carriedChanged: mappingReport.carriedChanged.length,
    previouslyMappedNowUnmapped: mappingReport.previouslyMappedNowUnmapped.length,
    newSubsectionsUnmapped: mappingReport.newSubsectionsUnmapped.length },
  publication,
  passageRepair,
  houseStyle: houseStyleReport,
  ownerLayer: ownerLayerReport,
  steps: { v5, v9, v10 },
};
db.close();
renameSync(stage('c'), outputPath);
cleanup(stage('a')); cleanup(stage('b')); cleanup(stage('c'));
if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ ...summary, mappingDetail: mappingReport }, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));

function readJson(name) { return JSON.parse(readFileSync(resolve(snapshotRoot, name), 'utf8')); }
function groupBySubsection(records) {
  const groups = new Map();
  for (const row of records) {
    const key = `${row.compositionId}|${row.sectionId}|${row.subsectionId}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}
function splitProviderLines(content) {
  return String(content).replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>')
    .replace(/&#39;/giu, "'").replace(/&quot;/giu, '"')
    .replace(/<bani:[^>]*>/giu, '').replace(/<br\s*\/?\s*>/giu, '\n').replace(/<[^>]+>/gu, '')
    .split(/\r?\n/gu).map(line => line.replace(/\s+/gu, ' ').trim())
    .filter(line => line && /[਀-੿]/u.test(line));
}
function passageLines(content) {
  // Same cleaning the v5 step applies to provider translations.
  return String(content ?? '').trim().replace(/<bani:[^>]*>/giu, '').replace(/<br\s*\/?\s*>/giu, '\n').replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>')
    .replace(/&#39;/giu, "'").replace(/&quot;/giu, '"').replace(/[ \t]+/gu, ' ')
    .split(/\r?\n/gu).map(line => line.replace(/\s+/gu, ' ').trim()).filter(Boolean);
}
function letters(value) {
  // Letters and vowel signs only: spacing, dandas and numerals differ between the two sources.
  return String(value).normalize('NFC').replace(/\u0A4D/gu, '\u0A51').replace(/[\u200B-\u200D\uFEFF\u00A0\s।॥|੦-੯0-9]/gu, '');
}
function comparable(value) {
  return String(value).normalize('NFC').replace(/[​-‍﻿]/gu, '').replace(/\s+/gu, ' ').trim();
}
