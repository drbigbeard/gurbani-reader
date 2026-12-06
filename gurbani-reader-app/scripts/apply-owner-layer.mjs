// Applies the owner layer (data/owner-layer/tggsp-owner-layer.json) to a reading database.
//
// The owner layer is the owner's manual work on TGGSP text: translations divided line by
// line, English for repeated heading lines, and corrected wording. It is written to its own
// table, owner_line_text, and never into the TGGSP tables. A TGGSP refresh replaces the
// TGGSP tables and then this step runs again, so the owner's text always wins and nothing
// of it is lost. Where TGGSP has changed a sentence underneath an owner edit, the build
// reports it instead of choosing silently.
//
// A passage is divided line by line only when every one of its lines ends up with English.
// Otherwise it stays as the whole TGGSP passage and is listed in the report, so the reading
// screen never shows a half-divided passage.
//
// Lines the owner approved in the passage review (scripts/owner-layer-from-review.py) can also
// carry: sharedWith (the line shares the sentence shown on that other line), noEnglish (TGGSP
// has no English for the line) and linkToPassage (TGGSP never matched the line to its passage).
//
// The baseline (data/owner-layer/tggsp-approved-baseline.json) holds a fingerprint of TGGSP's
// English for each passage as it was when the owner's division was applied. When a later TGGSP
// pull differs, the owner's text is still used and the passage is listed as a conflict for the
// owner to resolve. The build stops on conflicts; nothing chooses for the owner.
import { createHash } from 'node:crypto';
import { houseStyle } from './tggsp-house-style.mjs';

const form = text => String(text ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
const comparable = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/<[^>]+>/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');
// The owner's spelling differs from the provider's on purpose; fold it before comparing.
const folded = text => comparable(text).replaceAll('raag', 'rag').replaceAll('naam', 'nam');

/** Fingerprint of TGGSP's English for a passage, ignoring case, punctuation and the house spellings. */
export const providerFingerprint = english => createHash('sha256').update(folded(english)).digest('hex').slice(0, 24);

export function applyOwnerLayer(db, layer, baseline = null) {
  const label = layer.label ?? 'TGGSP';
  db.exec(`DROP TABLE IF EXISTS owner_line_text;
    CREATE TABLE owner_line_text (
      canonical_line_id TEXT PRIMARY KEY NOT NULL REFERENCES canonical_line(id),
      english TEXT NOT NULL,
      transliteration TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,          -- 'line' (inside a divided passage) or 'heading'
      origin TEXT NOT NULL,        -- 'owner', 'owner-heading' or 'provider-line'
      passage_key TEXT,
      label TEXT NOT NULL,
      group_anchor_id TEXT,
      group_size INTEGER NOT NULL DEFAULT 1,
      basis TEXT NOT NULL DEFAULT ''
    );`);
  const insert = db.prepare(`INSERT OR REPLACE INTO owner_line_text
    (canonical_line_id, english, transliteration, kind, origin, passage_key, label, group_anchor_id, group_size, basis) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const headingEnglish = new Map(layer.headings.map(row => [form(row.gurmukhi), houseStyle(row.english)]));

  const members = db.prepare(`SELECT m.canonical_line_id AS id, l.gurmukhi
    FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id JOIN canonical_line l ON l.id=m.canonical_line_id
    WHERE a.collection_code=? AND a.section_id=? AND a.subsection_id=?
    GROUP BY m.canonical_line_id ORDER BY l.ang, l.line_order, CAST(l.upstream_id AS INTEGER), l.id`);
  const passageEnglish = db.prepare(`SELECT literal_translation_en AS en FROM tggsp_line_alignment
    WHERE collection_code=? AND section_id=? AND subsection_id=? AND translation_scope='passage' AND literal_translation_en<>''`);

  const byPassage = new Map();
  for (const row of layer.lines) {
    const list = byPassage.get(row.passage) ?? [];
    list.push(row);
    byPassage.set(row.passage, list);
  }

  const report = { passagesInLayer: byPassage.size, passagesDivided: 0, linesDivided: 0, linesFromOwner: 0,
    linesFromHeadings: 0, linesFromProviderOwnLines: 0, linesSharingASentence: 0, linesWithoutEnglish: 0, linesLinked: 0,
    headingLines: 0, passagesKeptWhole: [], providerChangedUnderOwnerEdit: [], providerChangedSinceApproval: [],
    approvedPassagesNoLongerDivided: [], fingerprints: {} };
  const approved = baseline?.passages ?? {};

  // Gurbani lines the owner placed in a passage that TGGSP never matched to it.
  const passageRow = { get: (...key) => db.prepare(`SELECT section_order AS so, subsection_order AS uo FROM tggsp_line_alignment
    WHERE collection_code=? AND section_id=? AND subsection_id=? LIMIT 1`).get(...key) };
  const inCollection = db.prepare(`SELECT a.section_id AS s, a.subsection_id AS u FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id
    WHERE m.canonical_line_id=? AND a.collection_code=? LIMIT 1`);
  const lineRow = db.prepare('SELECT id, gurmukhi, text_unit_id FROM canonical_line WHERE id=?');
  const linkProblems = new Map();
  for (const [passage, rows] of byPassage) {
    if (!rows.some(row => row.linkToPassage)) continue;
    const [code, section, subsection] = passage.split(':');
    let order = 9500;
    for (const row of rows.filter(row => row.linkToPassage)) {
      const elsewhere = inCollection.get(row.canonicalLineId, code);
      if (elsewhere) {
        if (elsewhere.s !== Number(section) || elsewhere.u !== Number(subsection))
          linkProblems.set(passage, [...(linkProblems.get(passage) ?? []), `TGGSP now places this line in passage ${code}:${elsewhere.s}:${elsewhere.u}: ${row.gurmukhi}`]);
        continue;
      }
      const target = passageRow.get(code, Number(section), Number(subsection)), line = lineRow.get(row.canonicalLineId);
      if (!target || !line) continue;
      const id = `tggsp:${passage}:owner-linked:${line.id}`;
      db.prepare(`INSERT INTO tggsp_line_alignment (id, collection_code, section_id, subsection_id, section_order, subsection_order,
        provider_line_order, text_unit_id, anchor_line_id, reference_gurmukhi, tggsp_transliteration, literal_translation_en, literal_translation_pa,
        translation_scope, mapping_status) VALUES (?,?,?,?,?,?,?,?,?,?,'','','','none','linked_by_owner')`)
        .run(id, code, Number(section), Number(subsection), target.so, target.uo, order++, line.text_unit_id, line.id, line.gurmukhi);
      db.prepare('INSERT OR IGNORE INTO tggsp_line_member (alignment_id, canonical_line_id, member_order, is_anchor) VALUES (?,?,0,0)').run(id, line.id);
      report.linesLinked += 1;
    }
  }

  for (const [passage, rows] of byPassage) {
    const [code, section, subsection] = passage.split(':');
    const lines = members.all(code, Number(section), Number(subsection));
    const reasons = [...(linkProblems.get(passage) ?? [])];
    const keptWhole = why => {
      report.passagesKeptWhole.push({ passage, reasons: why });
      if (approved[passage]) report.approvedPassagesNoLongerDivided.push({ passage, reasons: why });
    };
    if (!lines.length) { keptWhole(['passage is not in this TGGSP release']); continue; }
    const ownerById = new Map(rows.map(row => [row.canonicalLineId, row]));
    const strays = rows.filter(row => !lines.some(line => line.id === row.canonicalLineId));
    if (strays.length) reasons.push(`workbook rows ${strays.map(row => row.workbookRow).join(', ')} belong to a different TGGSP passage`);
    const provider = passageEnglish.all(code, Number(section), Number(subsection)).map(row => row.en).join('\n');
    const providerLines = provider.split('\n').map(text => text.trim()).filter(Boolean);
    const providerFolded = folded(provider);
    const fingerprint = providerFingerprint(provider);
    if (approved[passage] && approved[passage].fingerprint !== fingerprint)
      report.providerChangedSinceApproval.push({ passage, approved: approved[passage].approved ?? '', tggspNow: provider });
    const lineIds = new Set(lines.map(line => line.id));
    const hasEnglish = id => Boolean(ownerById.get(id)?.english?.trim());
    const sharing = rows.filter(row => !row.english?.trim() && row.sharedWith && lineIds.has(row.sharedWith) && hasEnglish(row.sharedWith));
    const groupSize = id => 1 + sharing.filter(row => row.sharedWith === id).length;
    const planned = [];
    lines.forEach((line, index) => {
      const owner = ownerById.get(line.id);
      const ownerEnglish = owner?.english?.trim() ? houseStyle(owner.english.trim()) : '';
      if (ownerEnglish) {
        planned.push({ id: line.id, english: ownerEnglish, transliteration: owner.transliteration ?? '', origin: 'owner', size: groupSize(line.id) });
        if (owner.fromProviderText && provider && !providerFolded.includes(folded(ownerEnglish)))
          report.providerChangedUnderOwnerEdit.push({ passage, workbookRow: owner.workbookRow, ownerEnglish });
        return;
      }
      // Approved in the passage review: this line shares the sentence shown on another line of the passage.
      if (owner && sharing.includes(owner)) {
        planned.push({ id: line.id, english: '', transliteration: '', origin: 'covered', anchor: owner.sharedWith, size: groupSize(owner.sharedWith) });
        return;
      }
      const heading = headingEnglish.get(form(line.gurmukhi));
      if (heading) { planned.push({ id: line.id, english: heading, transliteration: owner?.transliteration ?? '', origin: 'owner-heading' }); return; }
      // TGGSP's own text already has one line of English per Gurbani line: use its line.
      if (providerLines.length === lines.length) {
        planned.push({ id: line.id, english: providerLines[index], transliteration: owner?.transliteration ?? '', origin: 'provider-line' });
        return;
      }
      // Approved in the passage review: TGGSP has no English for this line (the app shows BaniDB there).
      if (owner?.noEnglish) { planned.push({ id: line.id, english: '', transliteration: '', origin: 'untranslated' }); return; }
      reasons.push(owner
        ? `workbook row ${owner.workbookRow} has no English${owner.status === 'Amend' ? ' (marked Amend)' : ''}: ${line.gurmukhi}`
        : `this Gurbani line is not in the workbook: ${line.gurmukhi}`);
    });
    if (reasons.length) { keptWhole(reasons); continue; }
    for (const row of planned) {
      insert.run(row.id, row.english, row.transliteration, 'line', row.origin, passage, label, row.anchor ?? row.id, row.size ?? 1, 'owner');
      if (row.origin === 'owner') report.linesFromOwner += 1;
      else if (row.origin === 'owner-heading') report.linesFromHeadings += 1;
      else if (row.origin === 'covered') report.linesSharingASentence += 1;
      else if (row.origin === 'untranslated') report.linesWithoutEnglish += 1;
      else report.linesFromProviderOwnLines += 1;
    }
    report.fingerprints[passage] = fingerprint;
    report.passagesDivided += 1;
    report.linesDivided += planned.length;
  }

  // Heading lines everywhere in Guru Granth Sahib (owner ruling 2026-12-06: all of them, TGGSP label).
  const taken = new Set(db.prepare('SELECT canonical_line_id AS id FROM owner_line_text').all().map(row => row.id));
  // A heading inside a TGGSP passage that is still shown whole is already translated in that
  // passage's English; adding it again on the heading line would show it twice.
  const insideWholePassage = new Set(db.prepare(`SELECT DISTINCT m.canonical_line_id AS id
    FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id
    JOIN tggsp_line_alignment p ON p.collection_code=a.collection_code AND p.section_id=a.section_id
      AND p.subsection_id=a.subsection_id AND p.translation_scope='passage' AND p.literal_translation_en<>''`).all().map(row => row.id));
  report.headingsLeftToPassage = 0;
  for (const line of db.prepare(`SELECT id, gurmukhi FROM canonical_line WHERE source_work_id='source:G'`).all()) {
    if (taken.has(line.id)) continue;
    if (insideWholePassage.has(line.id)) { if (headingEnglish.has(form(line.gurmukhi))) report.headingsLeftToPassage += 1; continue; }
    const english = headingEnglish.get(form(line.gurmukhi));
    if (!english) continue;
    insert.run(line.id, english, '', 'heading', 'owner-heading', null, label, line.id, 1, '');
    report.headingLines += 1;
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_owner_line_passage ON owner_line_text(passage_key)');
  report.conflicts = report.providerChangedUnderOwnerEdit.length + report.providerChangedSinceApproval.length + report.approvedPassagesNoLongerDivided.length;
  return report;
}
