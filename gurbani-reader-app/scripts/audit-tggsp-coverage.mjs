#!/usr/bin/env node
// Checks a reading database against the TGGSP capture, line by line.
//
// For every passage of the capture it finds the Gurbani lines the passage covers (tolerant
// match, scripts/lib/locate-gurbani.mjs) and asks what the app will show under each line.
// A line of a passage that has TGGSP English must show TGGSP English (its own sentence, or
// the sentence it shares with the next line). Every line that does not is listed with the
// reason. Exit code 1 if a line is listed without an accepted reason.
//
// Usage: node scripts/audit-tggsp-coverage.mjs <database> <TGGSP capture folder> [report.json]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildIndex, locateAll, providerGurmukhi } from './lib/locate-gurbani.mjs';
import { CLOSE_ENOUGH, englishLines, heldBackPassages, passageLines, translationLinesOnly } from './place-tggsp-passages.mjs';
import { houseStyle } from './tggsp-house-style.mjs';

// Letters and digits only, with the owner's spellings folded, for comparing two copies of the same English.
const fold = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/<[^>]+>/gu, '').replace(/[^\p{L}\p{N}]+/gu, '').replaceAll('raag', 'rag').replaceAll('naam', 'nam');

const [dbPath, capture, reportPath] = process.argv.slice(2);
if (!dbPath || !capture) throw new Error('Usage: node scripts/audit-tggsp-coverage.mjs <database> <TGGSP capture folder> [report.json]');
const db = new DatabaseSync(resolve(dbPath), { readOnly: true });
const provider = JSON.parse(readFileSync(resolve(capture, 'tggsp-provider.json'), 'utf8'));
const catalogueDir = resolve(capture, 'tggsp-raw', 'sikhri-bani-sql-index');
const catalogue = readdirSync(catalogueDir).filter(file => file.endsWith('.json')).sort()
  .flatMap(file => JSON.parse(readFileSync(resolve(catalogueDir, file), 'utf8')).value ?? []);
const title = new Map(catalogue.filter(row => row.BaniLanguage === 'english').map(row => [row.BaniCode, row.BaniName]));
const published = new Map(catalogue.map(row => [row.BaniCode, row.IsPublished === true]));
const inApp = new Set(db.prepare('SELECT code FROM tggsp_collection').all().map(row => row.code));
const lines = db.prepare(`SELECT id, text_unit_id AS textUnitId, ang, gurmukhi FROM canonical_line WHERE source_work_id='source:G'
  ORDER BY ang, line_order, CAST(upstream_id AS INTEGER), id`).all();
const index = buildIndex(lines);
const shown = new Map(db.prepare('SELECT canonical_line_id AS id, english, origin, basis, passage_key AS passage, group_anchor_id AS anchor FROM owner_line_text').all().map(row => [row.id, row]));
const memberOf = new Map();
for (const row of db.prepare(`SELECT m.canonical_line_id AS id, a.collection_code||':'||a.section_id||':'||a.subsection_id AS k
    FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id`).all()) (memberOf.get(row.id) ?? memberOf.set(row.id, new Set()).get(row.id)).add(row.k);
// A passage of one Gurbani line carries its English on that line itself, not in the owner's table.
const ownLine = new Set(db.prepare(`SELECT m.canonical_line_id AS id FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id
  WHERE a.translation_scope='line' AND a.literal_translation_en<>''`).all().map(row => row.id));
const englishText = new Map();
for (const row of db.prepare(`SELECT collection_code||':'||section_id||':'||subsection_id AS k, literal_translation_en AS en FROM tggsp_line_alignment
    WHERE literal_translation_en<>'' ORDER BY section_order, subsection_order, provider_line_order`).all()) englishText.set(row.k, `${englishText.get(row.k) ?? ''}${row.en}\n`);
const englishInDb = new Set(db.prepare(`SELECT collection_code||':'||section_id||':'||subsection_id AS k FROM tggsp_line_alignment WHERE literal_translation_en<>''`).all().map(row => row.k));

const heldBack = heldBackPassages(), lifted = translationLinesOnly();
const groups = new Map();
for (const row of provider.records) {
  const code = String(row.compositionId).replace(/^tggsp:bani:/u, '');
  const key = `${code}:${Number(row.sectionId)}:${Number(row.subsectionId)}`;
  (groups.get(key) ?? groups.set(key, { key, code }).get(key))[row.contentType] = row;
}
const passages = [...groups.values()].filter(group => group.reference_gurmukhi)
  .sort((a, b) => a.code.localeCompare(b.code) || a.reference_gurmukhi.sectionOrder - b.reference_gurmukhi.sectionOrder || a.reference_gurmukhi.subsectionOrder - b.reference_gurmukhi.subsectionOrder);
const placed = locateAll(index, passages.map(group => ({ key: group.key, group: group.code, text: providerGurmukhi(group.reference_gurmukhi.content),
  expectedAng: Number(group.reference_gurmukhi.expectedAngStart) || 0 })));

const report = { database: dbPath, passagesInCapture: passages.length, withEnglish: 0, withEnglishInAppCompositions: 0, withEnglishNotCarried: {},
  heldBackByOwnerDecision: [], translationLinesOnly: [...lifted.keys()], heldBackButShowingEnglish: [], passagesFullyShown: 0, linesChecked: 0, linesShowingTggsp: 0, passagesNotInDatabase: [], passagesNotPlaced: [], passagesWithEnglishCutShort: [], linesNotShowingTggsp: [], headingLinesWithoutEnglish: {} };
for (const group of passages) {
  if (!passageLines(group.literal_translation_en?.content).length) continue;
  report.withEnglish += 1;
  // Draft passages the owner has held back must show no TGGSP English at all.
  if (heldBack.has(group.key)) { report.heldBackByOwnerDecision.push(group.key); if (englishInDb.has(group.key)) report.heldBackButShowingEnglish.push(group.key); continue; }
  if (!inApp.has(group.code)) {
    const entry = report.withEnglishNotCarried[group.code] ?? (report.withEnglishNotCarried[group.code] = { title: title.get(group.code) ?? group.code, publishedByTggsp: published.get(group.code) ?? false, passages: 0 });
    entry.passages += 1; continue;
  }
  report.withEnglishInAppCompositions += 1;
  const hit = placed.get(group.key);
  if (!englishInDb.has(group.key)) { report.passagesNotInDatabase.push(group.key); continue; }
  // The database must hold the whole of TGGSP's English for the passage, not part of it.
  const whole = fold(houseStyle(englishLines(group.key, group.literal_translation_en.content, lifted).join('\n'))), held = fold(englishText.get(group.key));
  if (whole !== held) report.passagesWithEnglishCutShort.push({ passage: group.key, composition: title.get(group.code) ?? group.code,
    lettersInCapture: whole.length, lettersInDatabase: held.length, kind: whole.includes(held) ? 'part of TGGSP’s text is missing' : 'differs from TGGSP’s text' });
  if (!hit.place || hit.place.similarity < CLOSE_ENOUGH) { report.passagesNotPlaced.push({ passage: group.key, note: hit.note || `closest match ${Math.round((hit.place?.similarity ?? 0) * 100)}% alike` }); continue; }
  let gaps = 0;
  for (const line of hit.place.lines) {
    report.linesChecked += 1;
    const row = shown.get(line.id);
    const anchor = row && row.origin === 'covered' ? shown.get(row.anchor) : null;
    if ((row && (row.english.trim() || anchor?.english.trim())) || (ownLine.has(line.id) && hit.place.lines.length === 1)) { report.linesShowingTggsp += 1; continue; }
    const member = memberOf.get(line.id)?.has(group.key);
    const heading = row?.origin === 'untranslated';
    if (heading) report.headingLinesWithoutEnglish[line.gurmukhi] = (report.headingLinesWithoutEnglish[line.gurmukhi] ?? 0) + 1;
    gaps += 1;
    report.linesNotShowingTggsp.push({ passage: group.key, composition: title.get(group.code) ?? group.code, ang: line.ang, line: line.id, gurmukhi: line.gurmukhi,
      reason: heading ? 'heading line: TGGSP gives no English for it and the owner has set none'
        : !member ? 'the line is not linked to its passage in the database'
        : !row ? 'the passage is not divided line by line' : `no English on this line (${row.origin})` });
  }
  if (!gaps) report.passagesFullyShown += 1;
}
const unexplained = report.linesNotShowingTggsp.filter(row => !row.reason.startsWith('heading line')).length + report.passagesNotInDatabase.length + report.passagesNotPlaced.length + report.passagesWithEnglishCutShort.length + report.heldBackButShowingEnglish.length;
report.status = unexplained ? 'gaps' : 'pass';
if (reportPath) writeFileSync(resolve(reportPath), `${JSON.stringify(report, null, 2)}\n`);
const { linesNotShowingTggsp, ...summary } = report;
console.log(JSON.stringify({ ...summary, linesNotShowingTggsp: linesNotShowingTggsp.length }, null, 2));
process.exitCode = unexplained ? 1 : 0;
