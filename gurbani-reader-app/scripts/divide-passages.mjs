// Divides TGGSP passage translations line by line.
//
// TGGSP's English arrives with a line break after each Gurbani line's translation. Earlier
// builds joined those lines into one block per passage. This step puts each English line back
// under its Gurbani line, in the owner's table (owner_line_text), never in the TGGSP tables.
//
// Order of authority, highest first:
//   1. The owner's workbook (applied before this step; a passage it has divided is left alone).
//   2. A one-to-one division that the verse numbers and rahau marks confirm ('provider-line').
//   3. A proposed division for the owner to check ('proposed'): counts match but nothing
//      confirms them, or one English sentence covers two or more Gurbani lines.
// Anything else stays as a whole passage and is listed for review.
//
// It also links Gurbani lines that sit inside a passage but were never matched to it, and
// blanks TGGSP's draft placeholder text ("Type Text Here").
import { houseStyle } from './tggsp-house-style.mjs';

const form = text => String(text ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
const PLACEHOLDER = /^\s*(?:<[^>]+>\s*)*Type Text Here[.…]*\s*(?:<[^>]+>\s*)*$/iu;
const digits = text => text.replace(/[੦-੯]/gu, digit => String(digit.charCodeAt(0) - 0x0a66));

/** Verse numbers and rahau on a Gurbani line, e.g. "2.1" or "1r". */
export function gurbaniMarks(gurmukhi) {
  const numbers = [...digits(gurmukhi).matchAll(/॥\s*(\d+)\s*(?=॥)/gu)].map(match => match[1]).join('.');
  return numbers + (/ਰਹਾਉ/u.test(gurmukhi) ? 'r' : '');
}

/** Verse numbers and rahau at the end of an English line. */
export function englishMarks(english) {
  const text = english.replace(/<[^>]+>/gu, '').trim();
  const tail = text.match(/((?:\d+\.\s*)+)?\s*((?:rahau|pause)\.?(?:\s*second\.?)?)?\s*((?:\d+\.\s*)+)?$/iu);
  const numbers = [...((tail?.[1] ?? '') + (tail?.[3] ?? '')).matchAll(/\d+/gu)].map(match => match[0]).join('.');
  return numbers + (tail?.[2] ? 'r' : '');
}

const HARD = 1e6;
const COMMON = new Set('the and of to is are in a an who that this with by for from they you your his her its it as be was not all one there have has had o on at into their them he she i my me we our so do does but or if then those these which what when will shall also only own self'.split(' '));
/** Meaning words of an English sentence, for comparing two translations of the same line. */
const meaning = text => new Set((text.replace(/<[^>]+>/gu, '').toLowerCase().match(/[a-z]{3,}/gu) ?? []).filter(word => !COMMON.has(word)).map(word => word.slice(0, 5)));
/** 0 (nothing shared) to 1: how far another translation of these lines says the same as this sentence. */
function similarity(hint, sentence) {
  const a = meaning(hint), b = meaning(sentence);
  if (a.size < 2 || b.size < 2) return 0.25;                 // too little to compare: stay neutral
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / Math.min(a.size, b.size);
}
const HINT = 1.6;
/** 0 when the marks agree, a small cost when only Gurbani carries one, HARD when they conflict. */
/** "4" agrees with "4.2": TGGSP often gives only one of the numbers that close a Shabad. */
const marksAgree = (gurbani, english) => gurbani === english
  || (english !== '' && !english.endsWith('r') && (gurbani.startsWith(`${english}.`) || gurbani.endsWith(`.${english}`)));
function markCost(gurbani, english) {
  if (marksAgree(gurbani, english)) return 0;
  if (!english) return 0.6;          // TGGSP often leaves the stanza number off
  return HARD;                       // English carries a mark this line does not have
}

/** A heading line such as "ਮਃ ੧ ॥", "ਸਲੋਕੁ ॥", "ਸੋਰਠਿ ਮਹਲਾ ੯ ॥": names the form or author, carries no verse. */
export function isHeadingLine(gurmukhi, ownerHeadings) {
  const text = form(gurmukhi);
  if (ownerHeadings?.has(text)) return true;
  if (/॥\s*[੦-੯]+\s*॥/u.test(text) || text.split(' ').length > 10) return false;
  if (/^ੴ/u.test(text)) return true;
  return /(?:^|\s)(?:ਮਹਲਾ|ਮਹਲੁ|ਮਃ)\s*[੧-੯]/u.test(text) || /(?:^|\s)ਮਹਲੇ\s/u.test(text) || /^(?:ਸਲੋਕੁ?|ਪਉੜੀ|ਛੰਤੁ?|ਡਖਣੇ?|ਦੋਹਰਾ)\s*॥$/u.test(text);
}

const words = text => new Set(text.replace(/<[^>]+>/gu, '').toLowerCase().replace(/raag/gu, 'rag').match(/[\p{L}\p{N}]+/gu) ?? []);
const overlap = (left, right) => {
  const a = words(left), b = words(right);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / Math.max(a.size, b.size);
};

/**
 * The English of a heading line: "First Embodiment.", "Salok.", "(Raag) Sorath, Ninth Embodiment.",
 * or a sentence that says the same as the owner's English for one of this passage's headings.
 */
export function isHeadingSentence(english, ownerHeadingEnglish = []) {
  const text = english.replace(/<[^>]+>/gu, '').trim();
  if (ownerHeadingEnglish.some(owner => overlap(owner, text) >= 0.6)) return true;
  if (/^(?:1|One) creative and all-pervasive/iu.test(text) && text.length < 130) return true;
  if (text.length > 70 || /\d\.?\s*$/u.test(text) && !/\b(?:Ghar|House)\s+\d+\.?$/iu.test(text)) return false;
  return /\b(?:First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth)\s+Embodiment\b/iu.test(text) || /^(?:Salok|Pauri|Chhant|Chant|Dakhane|Dakhana|Dohra)\b[^a-z]{0,3}$/u.test(text)
    || /^\(?Raa?g\)? [A-Z][a-z]+\.$/u.test(text);
}

/**
 * Lines up Gurbani lines with English sentences in order. Each step is one line with one
 * sentence, several lines sharing one sentence, one line taking several sentences, or a
 * heading line taking a heading sentence or none. Returns null when the verse numbers
 * cannot be reconciled.
 */
export function alignPassage(lines, sentences, ownerHeadingEnglish = []) {
  const body = lines.filter(line => !line.heading);
  const totalG = body.reduce((sum, line) => sum + line.gurmukhi.length, 0) || 1;
  const headingSentence = sentences.map(sentence => isHeadingSentence(sentence, ownerHeadingEnglish));
  const totalE = sentences.reduce((sum, sentence, index) => sum + (headingSentence[index] ? 0 : sentence.length), 0) || 1;
  const ratio = totalE / totalG;
  // Join only in the direction the counts require: fewer sentences than lines means lines share a
  // sentence; more sentences than lines means a line takes several.
  const bodySentences = headingSentence.filter(flag => !flag).length;
  const maxLines = body.length > bodySentences ? 4 : 1, maxSentences = bodySentences > body.length ? 3 : 1;
  const lengthCost = (g, e) => Math.abs(Math.log((g * ratio + 12) / (e + 12)));
  const n = lines.length, m = sentences.length;
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
  const back = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null));
  best[0][0] = 0;
  const gMark = lines.map(line => gurbaniMarks(line.gurmukhi));
  const eMark = sentences.map(englishMarks);
  for (let i = 0; i <= n; i += 1) for (let j = 0; j <= m; j += 1) {
    const here = best[i][j];
    if (!Number.isFinite(here)) continue;
    const relax = (di, dj, cost) => {
      if (here + cost < best[i + di][j + dj]) { best[i + di][j + dj] = here + cost; back[i + di][j + dj] = [di, dj]; }
    };
    // A heading sentence whose Gurbani line belongs to the passage before (or is not linked): set it aside.
    if (j < m && headingSentence[j]) relax(0, 1, 0.5);
    if (i < n && lines[i].heading) {
      if (j < m && headingSentence[j]) relax(1, 1, 0);
      relax(1, 0, 0.3);
      continue;
    }
    for (let k = 1; k <= maxLines && i + k <= n && j < m; k += 1) {              // k lines share one sentence
      if (headingSentence[j]) break;
      const group = lines.slice(i, i + k);
      if (group.some(line => line.heading)) break;
      if (group.slice(0, -1).some((_, index) => gMark[i + index])) break; // a numbered line ends its own sentence
      const g = group.reduce((sum, line) => sum + line.gurmukhi.length, 0);
      relax(k, 1, lengthCost(g, sentences[j].length) + markCost(gMark[i + k - 1], eMark[j]) + (k - 1) * 0.35
        + HINT * (1 - similarity(group.map(line => line.hint ?? '').join(' '), sentences[j])));
    }
    for (let k = 2; k <= maxSentences && i < n && j + k <= m; k += 1) {              // one line takes k sentences
      if (headingSentence.slice(j, j + k).some(Boolean)) break;
      if (eMark.slice(j, j + k - 1).some(Boolean)) break;
      const e = sentences.slice(j, j + k).reduce((sum, sentence) => sum + sentence.length, 0);
      relax(1, k, lengthCost(lines[i].gurmukhi.length, e) + markCost(gMark[i], eMark[j + k - 1]) + (k - 1) * 0.35
        + HINT * (1 - similarity(lines[i].hint ?? '', sentences.slice(j, j + k).join(' '))));
    }
  }
  if (!Number.isFinite(best[n][m]) || best[n][m] >= HARD) return null;
  const steps = [];
  for (let i = n, j = m; i > 0 || j > 0;) { const [di, dj] = back[i][j]; steps.push({ i: i - di, j: j - dj, di, dj }); i -= di; j -= dj; }
  return { steps: steps.reverse(), cost: best[n][m] };
}

/**
 * Decides how one passage is divided. `lines` are its Gurbani lines in order ({id, gurmukhi}),
 * `sentences` TGGSP's English lines. Returns { basis, rows } or null. Each row is
 * { line, english, origin, anchor, size }.
 */
export function planPassage(lines, sentences, headingEnglish) {
  const marked = lines.map(line => ({ ...line, heading: isHeadingLine(line.gurmukhi, headingEnglish) }));
  const ownerHeadingEnglish = marked.filter(line => line.heading).map(line => headingEnglish.get(form(line.gurmukhi))).filter(Boolean);
  const headingRow = (line, sentence) => {
    const owner = headingEnglish.get(form(line.gurmukhi));
    if (owner) return { line, english: owner, origin: 'owner-heading', anchor: line.id, size: 1 };
    // No English of its own: the row marks the line as part of a divided passage, and the app shows BaniDB there.
    return sentence ? { line, english: houseStyle(sentence), origin: 'provider-line', anchor: line.id, size: 1 }
      : { line, english: '', origin: 'untranslated', anchor: line.id, size: 1 };
  };

  // One English line per Gurbani line, headings paired with heading sentences in order.
  const direct = [];
  let next = 0, agreed = 0, ok = true;
  for (const line of marked) {
    const sentence = sentences[next];
    const sentenceIsHeading = sentence !== undefined && isHeadingSentence(sentence, ownerHeadingEnglish);
    if (line.heading) { direct.push(headingRow(line, sentenceIsHeading ? sentence : null)); if (sentenceIsHeading) next += 1; continue; }
    if (sentence === undefined || sentenceIsHeading) { ok = false; break; }
    const g = gurbaniMarks(line.gurmukhi), e = englishMarks(sentence);
    if (g && marksAgree(g, e)) agreed += 1; else if (e && !marksAgree(g, e)) { ok = false; break; }
    direct.push({ line, english: houseStyle(sentence), origin: 'provider-line', anchor: line.id, size: 1 });
    next += 1;
  }
  if (ok && next === sentences.length) {
    const rows = direct.filter(Boolean);
    if (!agreed) rows.forEach(row => { if (row.origin === 'provider-line' && !isHeadingLine(row.line.gurmukhi, headingEnglish)) row.origin = 'proposed'; });
    return { basis: agreed ? 'confirmed' : 'proposed-count', rows, groups: 0 };
  }

  // Otherwise propose which lines each sentence covers.
  const aligned = alignPassage(marked, sentences, ownerHeadingEnglish);
  if (!aligned) return null;
  const rows = [];
  let groups = 0;
  for (const step of aligned.steps) {
    const group = marked.slice(step.i, step.i + step.di);
    if (!group.length) continue;
    if (group[0].heading) { const row = headingRow(group[0], step.dj ? sentences[step.j] : null); if (row) rows.push(row); continue; }
    const english = houseStyle(sentences.slice(step.j, step.j + step.dj).join(' '));
    const anchor = group.at(-1);
    for (const line of group) rows.push(line === anchor
      ? { line, english, origin: 'proposed', anchor: anchor.id, size: group.length }
      : { line, english: '', origin: 'covered', anchor: anchor.id, size: group.length });
    if (group.length > 1) groups += 1;
  }
  return { basis: 'proposed-pairing', rows, groups };
}

/** TGGSP's draft placeholder text is not a translation. Run before the owner layer is applied. */
export function removePlaceholders(db) {
  let removed = 0;
  for (const column of ['literal_translation_en', 'literal_translation_pa', 'tggsp_transliteration']) {
    for (const row of db.prepare(`SELECT id, ${column} AS text FROM tggsp_line_alignment WHERE ${column} LIKE '%Type Text Here%'`).all())
      if (PLACEHOLDER.test(row.text)) { db.prepare(`UPDATE tggsp_line_alignment SET ${column}='' WHERE id=?`).run(row.id); removed += 1; }
  }
  for (const row of db.prepare(`SELECT id, content FROM provider_content WHERE content LIKE '%Type Text Here%'`).all())
    if (PLACEHOLDER.test(row.content)) { db.prepare('DELETE FROM provider_content WHERE id=?').run(row.id); removed += 1; }
  return removed;
}

/**
 * Links Gurbani lines that sit inside a passage's own run but were never matched to it.
 * Run before the owner layer is applied, so that the owner's lines for them are found.
 */
export function linkLinesInsidePassages(db) {
  const ordered = db.prepare(`SELECT l.id, l.gurmukhi, l.text_unit_id FROM canonical_line l WHERE l.source_work_id='source:G'
    ORDER BY l.ang, l.line_order, CAST(l.upstream_id AS INTEGER), l.id`).all();
  const position = new Map(ordered.map((line, index) => [line.id, index]));
  const memberIds = db.prepare(`SELECT DISTINCT m.canonical_line_id id FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id
    WHERE a.collection_code=? AND a.section_id=? AND a.subsection_id=?`);
  const inCollection = db.prepare(`SELECT 1 FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id
    WHERE m.canonical_line_id=? AND a.collection_code=? LIMIT 1`);
  const addAlignment = db.prepare(`INSERT INTO tggsp_line_alignment (id, collection_code, section_id, subsection_id, section_order, subsection_order,
    provider_line_order, text_unit_id, anchor_line_id, reference_gurmukhi, tggsp_transliteration, literal_translation_en, literal_translation_pa,
    translation_scope, mapping_status) VALUES (?,?,?,?,?,?,?,?,?,?,'','','','none','linked_inside_passage_span')`);
  const addMember = db.prepare('INSERT OR IGNORE INTO tggsp_line_member (alignment_id, canonical_line_id, member_order, is_anchor) VALUES (?,?,0,0)');
  let linked = 0;
  for (const passage of db.prepare(`SELECT collection_code c, section_id s, subsection_id u, section_order so, subsection_order uo
      FROM tggsp_line_alignment WHERE translation_scope='passage'`).all()) {
    const at = memberIds.all(passage.c, passage.s, passage.u).map(row => position.get(row.id)).filter(index => index !== undefined).sort((a, b) => a - b);
    if (!at.length) continue;
    const first = at[0], last = at.at(-1), have = new Set(at);
    if (last - first + 1 <= at.length || last - first >= 80) continue;
    for (let index = first; index <= last; index += 1) {
      const line = ordered[index];
      if (have.has(index) || inCollection.get(line.id, passage.c)) continue;
      const id = `tggsp:${passage.c}:${passage.s}:${passage.u}:linked:${line.id}`;
      addAlignment.run(id, passage.c, passage.s, passage.u, passage.so, passage.uo, 9000 + index - first, line.text_unit_id, line.id, line.gurmukhi);
      addMember.run(id, line.id);
      linked += 1;
    }
  }
  return linked;
}

export function dividePassages(db, layer) {
  const label = layer?.label ?? 'TGGSP';
  const headingEnglish = new Map((layer?.headings ?? []).map(row => [form(row.gurmukhi), houseStyle(row.english)]));
  const ownerLines = new Map((layer?.lines ?? []).filter(row => row.english?.trim()).map(row => [row.canonicalLineId, houseStyle(row.english.trim())]));
  const report = { placeholdersBlanked: removePlaceholders(db), linesLinked: 0, passages: 0, alreadyByOwner: 0, noEnglish: 0,
    dividedConfirmed: 0, linesConfirmed: 0, dividedProposed: 0, linesProposed: 0, groupsProposed: 0,
    keptWhole: 0, review: [] };

  const columns = new Set(db.prepare('PRAGMA table_info(owner_line_text)').all().map(column => column.name));
  if (!columns.has('group_anchor_id')) db.exec('ALTER TABLE owner_line_text ADD COLUMN group_anchor_id TEXT');
  if (!columns.has('group_size')) db.exec('ALTER TABLE owner_line_text ADD COLUMN group_size INTEGER NOT NULL DEFAULT 1');
  if (!columns.has('basis')) db.exec("ALTER TABLE owner_line_text ADD COLUMN basis TEXT NOT NULL DEFAULT ''");

  // BaniDB's English for the same line is a second opinion on which sentence belongs to which line.
  const ordered = db.prepare(`SELECT l.id, l.gurmukhi, l.ang, l.text_unit_id,
      COALESCE((SELECT t.content FROM line_translation t WHERE t.canonical_line_id=l.id AND t.provider='banidb' AND t.language='en'), '') AS hint
    FROM canonical_line l WHERE l.source_work_id='source:G'
    ORDER BY l.ang, l.line_order, CAST(l.upstream_id AS INTEGER), l.id`).all();
  const position = new Map(ordered.map((line, index) => [line.id, index]));
  const passages = db.prepare(`SELECT id, collection_code c, section_id s, subsection_id u, section_order so, subsection_order uo,
    anchor_line_id anchor, literal_translation_en en FROM tggsp_line_alignment WHERE translation_scope='passage'`).all();
  const memberIds = db.prepare(`SELECT DISTINCT m.canonical_line_id id FROM tggsp_line_alignment a JOIN tggsp_line_member m ON m.alignment_id=a.id
    WHERE a.collection_code=? AND a.section_id=? AND a.subsection_id=?`);
  const inCollection = db.prepare(`SELECT 1 FROM tggsp_line_member m JOIN tggsp_line_alignment a ON a.id=m.alignment_id
    WHERE m.canonical_line_id=? AND a.collection_code=? LIMIT 1`);
  const addAlignment = db.prepare(`INSERT INTO tggsp_line_alignment (id, collection_code, section_id, subsection_id, section_order, subsection_order,
    provider_line_order, text_unit_id, anchor_line_id, reference_gurmukhi, tggsp_transliteration, literal_translation_en, literal_translation_pa,
    translation_scope, mapping_status) VALUES (?,?,?,?,?,?,?,?,?,?,'','','','none','linked_inside_passage_span')`);
  const addMember = db.prepare('INSERT OR IGNORE INTO tggsp_line_member (alignment_id, canonical_line_id, member_order, is_anchor) VALUES (?,?,0,0)');
  const ownerPassage = db.prepare(`SELECT 1 FROM owner_line_text WHERE passage_key=? AND kind='line' LIMIT 1`);
  const insert = db.prepare(`INSERT OR REPLACE INTO owner_line_text
    (canonical_line_id, english, transliteration, kind, origin, passage_key, label, group_anchor_id, group_size, basis) VALUES (?,?,'','line',?,?,?,?,?,?)`);

  // A line the owner has settled is never rewritten here, whichever passage is being divided.
  const settledByOwner = new Set(db.prepare(`SELECT canonical_line_id AS id FROM owner_line_text WHERE kind='line' AND basis='owner'`).all().map(row => row.id));

  for (const passage of passages) {
    const key = `${passage.c}:${passage.s}:${passage.u}`;
    report.passages += 1;
    let lines = memberIds.all(passage.c, passage.s, passage.u).map(row => ordered[position.get(row.id)]).filter(Boolean)
      .sort((left, right) => position.get(left.id) - position.get(right.id));
    if (!lines.length) continue;

    // 2. Lines inside the passage's own run that were never matched to it.
    const first = position.get(lines[0].id), last = position.get(lines.at(-1).id);
    if (last - first + 1 > lines.length && last - first < 80) {
      const have = new Set(lines.map(line => line.id));
      for (let index = first; index <= last; index += 1) {
        const line = ordered[index];
        if (have.has(line.id) || inCollection.get(line.id, passage.c)) continue;
        const id = `tggsp:${key}:linked:${line.id}`;
        addAlignment.run(id, passage.c, passage.s, passage.u, passage.so, passage.uo, 9000 + index - first, line.text_unit_id, line.id, line.gurmukhi);
        addMember.run(id, line.id);
        report.linesLinked += 1;
      }
      lines = memberIds.all(passage.c, passage.s, passage.u).map(row => ordered[position.get(row.id)]).filter(Boolean)
        .sort((left, right) => position.get(left.id) - position.get(right.id));
    }

    if (ownerPassage.get(key)) { report.alreadyByOwner += 1; continue; }
    const sentences = passage.en.split('\n').map(text => text.trim()).filter(Boolean);
    if (!sentences.length) { report.noEnglish += 1; continue; }
    const planned = planPassage(lines, sentences, headingEnglish);
    const plan = planned?.rows, basis = planned?.basis ?? '';
    report.groupsProposed += planned?.groups ?? 0;
    // A passage the owner began in the workbook but left unfinished: the lines the owner wrote keep the owner's words.
    for (const row of plan ?? []) if (row.size === 1 && row.origin !== 'owner-heading' && ownerLines.has(row.line.id)) { row.english = ownerLines.get(row.line.id); row.origin = 'owner'; }

    if (!plan) {
      report.keptWhole += 1;
      report.review.push({ passage: key, ang: lines[0].ang, lines: lines.length, englishLines: sentences.length, reason: 'verse numbers could not be reconciled' });
      continue;
    }
    for (const row of plan) if (!settledByOwner.has(row.line.id)) insert.run(row.line.id, row.english ?? '', row.origin, key, label, row.anchor, row.size, basis);
    if (basis === 'confirmed') { report.dividedConfirmed += 1; report.linesConfirmed += plan.length; }
    else { report.dividedProposed += 1; report.linesProposed += plan.length; }
  }
  return report;
}
