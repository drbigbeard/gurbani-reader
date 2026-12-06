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
import { houseStyle } from './tggsp-house-style.mjs';

const form = text => String(text ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
const comparable = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/<[^>]+>/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');
// The owner's spelling differs from the provider's on purpose; fold it before comparing.
const folded = text => comparable(text).replaceAll('raag', 'rag').replaceAll('naam', 'nam');

export function applyOwnerLayer(db, layer) {
  const label = layer.label ?? 'TGGSP';
  db.exec(`DROP TABLE IF EXISTS owner_line_text;
    CREATE TABLE owner_line_text (
      canonical_line_id TEXT PRIMARY KEY NOT NULL REFERENCES canonical_line(id),
      english TEXT NOT NULL,
      transliteration TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,          -- 'line' (inside a divided passage) or 'heading'
      origin TEXT NOT NULL,        -- 'owner', 'owner-heading' or 'provider-line'
      passage_key TEXT,
      label TEXT NOT NULL
    );`);
  const insert = db.prepare(`INSERT OR REPLACE INTO owner_line_text
    (canonical_line_id, english, transliteration, kind, origin, passage_key, label) VALUES (?,?,?,?,?,?,?)`);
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
    linesFromHeadings: 0, linesFromProviderOwnLines: 0, headingLines: 0, passagesKeptWhole: [], providerChangedUnderOwnerEdit: [] };

  for (const [passage, rows] of byPassage) {
    const [code, section, subsection] = passage.split(':');
    const lines = members.all(code, Number(section), Number(subsection));
    const reasons = [];
    if (!lines.length) { report.passagesKeptWhole.push({ passage, reasons: ['passage is not in this TGGSP release'] }); continue; }
    const ownerById = new Map(rows.map(row => [row.canonicalLineId, row]));
    const strays = rows.filter(row => !lines.some(line => line.id === row.canonicalLineId));
    if (strays.length) reasons.push(`workbook rows ${strays.map(row => row.workbookRow).join(', ')} belong to a different TGGSP passage`);
    const provider = passageEnglish.all(code, Number(section), Number(subsection)).map(row => row.en).join('\n');
    const providerLines = provider.split('\n').map(text => text.trim()).filter(Boolean);
    const providerFolded = folded(provider);
    const planned = [];
    lines.forEach((line, index) => {
      const owner = ownerById.get(line.id);
      const ownerEnglish = owner?.english?.trim() ? houseStyle(owner.english.trim()) : '';
      if (ownerEnglish) {
        planned.push({ id: line.id, english: ownerEnglish, transliteration: owner.transliteration ?? '', origin: 'owner' });
        if (owner.fromProviderText && provider && !providerFolded.includes(folded(ownerEnglish)))
          report.providerChangedUnderOwnerEdit.push({ passage, workbookRow: owner.workbookRow, ownerEnglish });
        return;
      }
      const heading = headingEnglish.get(form(line.gurmukhi));
      if (heading) { planned.push({ id: line.id, english: heading, transliteration: owner?.transliteration ?? '', origin: 'owner-heading' }); return; }
      // TGGSP's own text already has one line of English per Gurbani line: use its line.
      if (providerLines.length === lines.length) {
        planned.push({ id: line.id, english: providerLines[index], transliteration: owner?.transliteration ?? '', origin: 'provider-line' });
        return;
      }
      reasons.push(owner
        ? `workbook row ${owner.workbookRow} has no English${owner.status === 'Amend' ? ' (marked Amend)' : ''}: ${line.gurmukhi}`
        : `this Gurbani line is not in the workbook: ${line.gurmukhi}`);
    });
    if (reasons.length) { report.passagesKeptWhole.push({ passage, reasons }); continue; }
    for (const row of planned) {
      insert.run(row.id, row.english, row.transliteration, 'line', row.origin, passage, label);
      if (row.origin === 'owner') report.linesFromOwner += 1;
      else if (row.origin === 'owner-heading') report.linesFromHeadings += 1;
      else report.linesFromProviderOwnLines += 1;
    }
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
    insert.run(line.id, english, '', 'heading', 'owner-heading', null, label);
    report.headingLines += 1;
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_owner_line_passage ON owner_line_text(passage_key)');
  return report;
}
