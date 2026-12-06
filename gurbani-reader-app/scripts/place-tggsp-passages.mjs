// Places every TGGSP passage of the capture that the first import left out, and stops the
// build if one that has an English translation still cannot be placed.
//
// The first import (upgrade-mobile-db-v11.mjs, then v5) asked for a letter-for-letter match
// between TGGSP's Gurbani and the canonical text, one Shabad per passage. A passage that did
// not give one was dropped without a word: Asa Ki Var lost a 26-line salok that way, and its
// lines showed BaniDB's English. This step looks for the closest run of canonical lines
// instead (scripts/lib/locate-gurbani.mjs) and:
//   * adds each left-out passage that has a translation, whole, in TGGSP's own words;
//   * links the first or last Gurbani line of a passage where the first import missed it;
//   * leaves alone every passage the owner has settled, and lists it instead;
//   * returns `unplaced`: passages with English that could not be placed. The build treats
//     any entry there as an error. Nothing is dropped silently again.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildIndex, locateAll, providerGurmukhi } from './lib/locate-gurbani.mjs';
import { houseStyle } from './tggsp-house-style.mjs';

const PLACEHOLDER = /^\s*(?:<[^>]+>\s*)*Type Text Here[.…]*\s*(?:<[^>]+>\s*)*$/iu;
/** A translation as lines of plain text: the same cleaning the first import applies. */
export function passageLines(content) {
  if (PLACEHOLDER.test(String(content ?? ''))) return [];
  // TGGSP sometimes closes and reopens italics in the middle of a word ("th</i><i>e"); that is not a space.
  return String(content ?? '').trim().replace(/<\/(i|b|em|strong)><\1>/giu, '').replace(/<bani:[^>]*>/giu, '').replace(/<br\s*\/?\s*>/giu, '\n').replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>')
    .replace(/&#39;/giu, "'").replace(/&quot;/giu, '"').replace(/[ \t]+/gu, ' ')
    .split(/\r?\n/gu).map(line => line.replace(/\s+/gu, ' ').trim()).filter(line => line && !/^Type Text Here/iu.test(line));
}
const comparable = value => String(value).normalize('NFC').replace(/੍/gu, 'ੑ').replace(/[​-‍﻿ \s]/gu, '');
const clean = value => (typeof value === 'string' ? value.trim() : '');

/** Similarity a match needs before it is used without the owner seeing it. */
export const CLOSE_ENOUGH = 0.95;

/** Passages the owner has held back (data/owner-layer/tggsp-held-back.json): their captured English is an unfinished draft. */
export function heldBackPassages(file = new URL('../data/owner-layer/tggsp-held-back.json', import.meta.url)) {
  return new Set(Object.keys(JSON.parse(readFileSync(file, 'utf8')).passages ?? {}));
}
/** Passages of which only TGGSP's translation lines are used (same file, translationLinesOnly): key -> the lines kept. */
export function translationLinesOnly(file = new URL('../data/owner-layer/tggsp-held-back.json', import.meta.url)) {
  return new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')).translationLinesOnly ?? {}));
}
/** The English used for a passage: all of TGGSP's lines, or the listed translation lines, each of which must be in the capture word for word, in order. */
export function englishLines(key, content, lifted = new Map()) {
  const lines = passageLines(content);
  if (!lifted.has(key)) return lines;
  let from = 0;
  for (const kept of lifted.get(key)) {
    const at = lines.indexOf(kept, from);
    if (at < 0) throw new Error(`${key}: a line listed in translationLinesOnly is not in the capture word for word: ${kept}`);
    from = at + 1;
  }
  return lifted.get(key);
}
/** Puts the listed translation lines, and nothing else, as the English of each such passage. Returns the passages changed. */
export function useTranslationLinesOnly(db, snapshotRoot, lifted) {
  const provider = JSON.parse(readFileSync(resolve(snapshotRoot, 'tggsp-provider.json'), 'utf8'));
  const clear = db.prepare(`UPDATE tggsp_line_alignment SET literal_translation_en='' WHERE collection_code=? AND section_id=? AND subsection_id=?`);
  const last = db.prepare(`SELECT a.id FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id JOIN canonical_line l ON l.id=m.canonical_line_id
    WHERE a.collection_code=? AND a.section_id=? AND a.subsection_id=? ORDER BY l.ang DESC, l.line_order DESC, CAST(l.upstream_id AS INTEGER) DESC LIMIT 1`);
  const set = db.prepare(`UPDATE tggsp_line_alignment SET literal_translation_en=?, translation_scope='passage' WHERE id=?`);
  const changed = [];
  for (const row of provider.records) {
    if (row.contentType !== 'literal_translation_en') continue;
    const code = String(row.compositionId).replace(/^tggsp:bani:/u, ''), key = `${code}:${Number(row.sectionId)}:${Number(row.subsectionId)}`;
    if (!lifted.has(key)) continue;
    const holder = last.get(code, Number(row.sectionId), Number(row.subsectionId));
    if (!holder) continue;                       // not in the database yet: the placing step adds it
    clear.run(code, Number(row.sectionId), Number(row.subsectionId));
    set.run(houseStyle(englishLines(key, row.content, lifted).join('\n')), holder.id);
    changed.push(key);
  }
  return changed;
}
/** Takes the English of every held-back passage out of the database. Returns the passages it emptied. */
export function holdBack(db, held) {
  const clear = db.prepare(`UPDATE tggsp_line_alignment SET literal_translation_en='', translation_scope=CASE WHEN literal_translation_pa<>'' THEN translation_scope ELSE 'none' END
    WHERE collection_code=? AND section_id=? AND subsection_id=? AND literal_translation_en<>''`);
  return [...held].filter(key => { const [code, section, subsection] = key.split(':'); return clear.run(code, Number(section), Number(subsection)).changes > 0; });
}

export function placeTggspPassages(db, snapshotRoot, layer = null, held = new Set(), lifted = new Map()) {
  const provider = JSON.parse(readFileSync(resolve(snapshotRoot, 'tggsp-provider.json'), 'utf8'));
  const collections = new Set(db.prepare('SELECT code FROM tggsp_collection').all().map(row => row.code));
  const settled = new Set((layer?.lines ?? []).map(row => row.passage));
  // Lines the owner approved as part of a passage after this step had linked them (no "linkToPassage" of their own).
  const approvedAsMember = new Set((layer?.lines ?? []).filter(row => !row.linkToPassage).map(row => `${row.passage}|${row.canonicalLineId}`));
  const lines = db.prepare(`SELECT id, text_unit_id AS textUnitId, ang, gurmukhi FROM canonical_line WHERE source_work_id='source:G'
    ORDER BY ang, line_order, CAST(upstream_id AS INTEGER), id`).all();
  const index = buildIndex(lines);
  const position = new Map(lines.map((line, at) => [line.id, at]));

  const groups = new Map();
  for (const row of provider.records) {
    const code = String(row.compositionId).replace(/^tggsp:bani:/u, '');
    if (!collections.has(code)) continue;
    const key = `${code}:${Number(row.sectionId)}:${Number(row.subsectionId)}`;
    const group = groups.get(key) ?? groups.set(key, { key, code }).get(key);
    group[row.contentType] = row;
  }
  const passages = [...groups.values()].filter(group => group.reference_gurmukhi)
    .sort((a, b) => a.code.localeCompare(b.code) || a.reference_gurmukhi.sectionOrder - b.reference_gurmukhi.sectionOrder
      || a.reference_gurmukhi.subsectionOrder - b.reference_gurmukhi.subsectionOrder);
  const placed = locateAll(index, passages.map(group => ({ key: group.key, group: group.code,
    text: providerGurmukhi(group.reference_gurmukhi.content), expectedAng: Number(group.reference_gurmukhi.expectedAngStart) || 0 })));

  const membersOf = db.prepare(`SELECT DISTINCT m.canonical_line_id AS id FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id
    WHERE a.collection_code=? AND a.section_id=? AND a.subsection_id=?`);
  const elsewhere = db.prepare(`SELECT a.section_id AS s, a.subsection_id AS u FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id
    WHERE m.canonical_line_id=? AND a.collection_code=? LIMIT 1`);
  const addAlignment = db.prepare(`INSERT INTO tggsp_line_alignment (id, collection_code, section_id, subsection_id, section_order, subsection_order,
    provider_line_order, text_unit_id, anchor_line_id, reference_gurmukhi, tggsp_transliteration, literal_translation_en, literal_translation_pa,
    translation_scope, mapping_status) VALUES (?,?,?,?,?,?,?,?,?,?,'',?,?,?,?)`);
  const clearPassage = db.prepare(`UPDATE tggsp_line_alignment SET literal_translation_en='', literal_translation_pa='', translation_scope='none'
    WHERE collection_code=? AND section_id=? AND subsection_id=?`);
  const holderOf = db.prepare(`SELECT a.id FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id
    WHERE a.collection_code=? AND a.section_id=? AND a.subsection_id=? AND m.canonical_line_id=? LIMIT 1`);
  const setPassage = db.prepare(`UPDATE tggsp_line_alignment SET literal_translation_en=?, literal_translation_pa=?, translation_scope='passage' WHERE id=?`);
  const addMember = db.prepare('INSERT OR IGNORE INTO tggsp_line_member (alignment_id, canonical_line_id, member_order, is_anchor) VALUES (?,?,0,?)');

  const report = { passagesInCapture: passages.length, alreadyPlaced: 0, added: [], linesLinked: [], englishRestored: [], withoutTranslation: 0,
    unplaced: [], unplacedPanjabiOnly: [], settledByOwnerWithUnlinkedLines: [], weakMatches: [], linesClaimedByAnotherPassage: [] };
  const touched = new Set(), newLocations = [];
  for (const group of passages) {
    const { key, code } = group;
    const reference = group.reference_gurmukhi;
    const sectionId = Number(reference.sectionId), subsectionId = Number(reference.subsectionId);
    const english = held.has(key) ? '' : englishLines(key, group.literal_translation_en?.content, lifted).join('\n');
    const panjabi = passageLines(group.literal_translation_pa?.content).join('\n');
    const have = new Set(membersOf.all(code, sectionId, subsectionId).map(row => row.id));
    const hit = placed.get(key);
    const place = hit.place;
    const sure = place && place.similarity >= CLOSE_ENOUGH && place.startsOnLine && place.endsOnLine;
    const where = place ? { ang: place.firstAng, alike: Number(place.similarity.toFixed(4)), lines: place.lines.length } : {};

    if (have.size) {
      report.alreadyPlaced += 1;
      if (!place) continue;
      const missing = place.lines.filter(line => !have.has(line.id));
      if (!missing.length) continue;
      if (!sure) { report.weakMatches.push({ passage: key, ...where, note: 'lines may be missing from this passage; the match is not close enough to add them unseen' }); continue; }
      const toLink = settled.has(key) ? missing.filter(line => approvedAsMember.has(`${key}|${line.id}`)) : missing;
      if (settled.has(key) && toLink.length < missing.length) report.settledByOwnerWithUnlinkedLines.push({ passage: key, ...where,
        lines: missing.filter(line => !toLink.includes(line)).map(line => ({ id: line.id, ang: line.ang, gurmukhi: line.gurmukhi })) });
      if (!toLink.length) continue;
      for (const line of toLink) {
        const other = elsewhere.get(line.id, code);
        if (other) { report.linesClaimedByAnotherPassage.push({ passage: key, line: line.id, gurmukhi: line.gurmukhi, alreadyIn: `${code}:${other.s}:${other.u}` }); continue; }
        const id = `tggsp:${key}:placed:${line.id}`;
        addAlignment.run(id, code, sectionId, subsectionId, reference.sectionOrder, reference.subsectionOrder,
          8000 + position.get(line.id) - position.get(place.lines[0].id), line.textUnitId, line.id, line.gurmukhi, '', '', 'none', 'linked_by_close_match');
        addMember.run(id, line.id, 0);
        touched.add(line.id);
        report.linesLinked.push({ passage: key, line: line.id, ang: line.ang, gurmukhi: line.gurmukhi });
      }
      // The first import kept only the English of the lines it had matched. Put the whole of TGGSP's English
      // back, as one passage on the last line, to be divided between all the lines.
      if (missing.some(line => touched.has(line.id)) && (english || panjabi)) {
        const last = place.lines.filter(line => !elsewhere.get(line.id, code) || have.has(line.id) || touched.has(line.id)).at(-1);
        const holder = holderOf.get(code, sectionId, subsectionId, last.id);
        if (holder) {
          clearPassage.run(code, sectionId, subsectionId);
          setPassage.run(houseStyle(english), panjabi, holder.id);
          report.englishRestored.push(key);
        }
      }
      continue;
    }

    if (!english && !panjabi) { report.withoutTranslation += 1; continue; }
    if (!sure) {
      (english ? report.unplaced : report.unplacedPanjabiOnly).push({ passage: key, ...where,
        reason: hit.note || (place ? 'the closest place in Guru Granth Sahib is not close enough to use unseen' : 'not found in Guru Granth Sahib'),
        firstLine: providerGurmukhi(reference.content)[0] ?? '' });
      continue;
    }
    const free = place.lines.filter(line => {
      const other = elsewhere.get(line.id, code);
      if (other) report.linesClaimedByAnotherPassage.push({ passage: key, line: line.id, gurmukhi: line.gurmukhi, alreadyIn: `${code}:${other.s}:${other.u}` });
      return !other;
    });
    if (!free.length) { (english ? report.unplaced : report.unplacedPanjabiOnly).push({ passage: key, ...where, reason: 'every line already belongs to another passage of this composition', firstLine: free[0]?.gurmukhi ?? '' }); continue; }
    free.forEach((line, order) => {
      const last = order === free.length - 1;
      const id = `tggsp:${key}:reference_gurmukhi:line:${order}`;
      addAlignment.run(id, code, sectionId, subsectionId, reference.sectionOrder, reference.subsectionOrder, order, line.textUnitId, line.id, line.gurmukhi,
        last ? houseStyle(english) : '', last ? panjabi : '', last ? 'passage' : 'none',
        last ? 'placed_by_close_match' : 'passage_member_no_inferred_line_translation');
      addMember.run(id, line.id, 1);
      touched.add(line.id);
    });
    newLocations.push({ code, sectionOrder: Number(reference.sectionOrder), subsectionOrder: Number(reference.subsectionOrder), lines: free });
    report.added.push({ passage: key, ...where, english: Boolean(english), severalShabads: new Set(free.map(line => line.textUnitId)).size > 1,
      exact: place.similarity === 1, firstLine: free[0].gurmukhi });
    if (hit.alternatives) report.weakMatches.push({ passage: key, ...where, note: hit.note });
  }

  // Word meanings for the passages just added, by the same rule the first import uses.
  report.wordMeaningsAdded = 0;
  if (newLocations.length) {
    const directory = resolve(snapshotRoot, 'tggsp-raw', 'sikhri-baniwordrefdict-sql-index');
    const dictionary = readdirSync(directory).filter(file => file.endsWith('.json')).sort()
      .flatMap(file => JSON.parse(readFileSync(resolve(directory, file), 'utf8')).value ?? []);
    const englishTerms = new Map(dictionary.filter(row => row.BaniLanguage === 'english' && row.WordId != null).map(row => [`${row.BaniCode ?? ''}|${row.WordId}`, row]));
    const byLocation = new Map(newLocations.map(location => [`${location.code}|${location.sectionOrder}|${location.subsectionOrder}`, location.lines]));
    const addTerm = db.prepare(`INSERT OR IGNORE INTO tggsp_line_term(id,collection_code,canonical_line_id,word_id,headword,transliteration,meaning_en,grammar_en,etymology_en,meaning_pa,grammar_pa,etymology_pa)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const term of dictionary) {
      if (term.BaniLanguage !== 'panjabi' || !term.BaniCode || !term.WordName) continue;
      const location = byLocation.get(`${term.BaniCode}|${Number(term.SectionSequence) || 0}|${Number(term.SubSectionSequence) || 0}`);
      if (!location) continue;
      const word = comparable(term.WordName), en = englishTerms.get(`${term.BaniCode}|${term.WordId}`);
      for (const line of location.filter(line => comparable(line.gurmukhi).includes(word))) {
        report.wordMeaningsAdded += Number(addTerm.run(`tggsp:term-line:${term.BaniCode}:${term.RowID}:${line.id}`, term.BaniCode, line.id, Number(term.WordId) || 0, clean(term.WordName),
          clean(en?.Spelling || en?.WordName), houseStyle(clean(en?.WordMeaning)), houseStyle(clean(en?.WordGrammar)), houseStyle(clean(en?.WordEtymology)),
          clean(term.WordMeaning), clean(term.WordGrammar), clean(term.WordEtymology)).changes);
      }
    }
  }
  const coverage = db.prepare(`UPDATE provider_line_coverage SET has_sikhri_translation=1,
    has_sikhri_terms=CASE WHEN EXISTS (SELECT 1 FROM tggsp_line_term t WHERE t.canonical_line_id=provider_line_coverage.canonical_line_id) THEN 1 ELSE 0 END
    WHERE canonical_line_id=?`);
  for (const id of touched) coverage.run(id);
  db.exec(`UPDATE tggsp_collection_section SET mapped_unit_count=(SELECT COUNT(DISTINCT a.text_unit_id) FROM tggsp_line_alignment a
    WHERE a.collection_code=tggsp_collection_section.collection_code AND a.section_id=tggsp_collection_section.section_id)`);
  return report;
}

/** Every captured passage with English, in a composition the app carries, that has no English in the database. */
export function passagesWithoutTheirEnglish(db, snapshotRoot, held = new Set()) {
  const provider = JSON.parse(readFileSync(resolve(snapshotRoot, 'tggsp-provider.json'), 'utf8'));
  const collections = new Set(db.prepare('SELECT code FROM tggsp_collection').all().map(row => row.code));
  const has = db.prepare(`SELECT 1 FROM tggsp_line_alignment WHERE collection_code=? AND section_id=? AND subsection_id=? AND literal_translation_en<>'' LIMIT 1`);
  const missing = [];
  for (const row of provider.records) {
    if (row.contentType !== 'literal_translation_en' || !passageLines(row.content).length) continue;
    const code = String(row.compositionId).replace(/^tggsp:bani:/u, '');
    if (held.has(`${code}:${Number(row.sectionId)}:${Number(row.subsectionId)}`)) continue;
    if (collections.has(code) && !has.get(code, Number(row.sectionId), Number(row.subsectionId))) missing.push(`${code}:${Number(row.sectionId)}:${Number(row.subsectionId)}`);
  }
  return missing;
}
