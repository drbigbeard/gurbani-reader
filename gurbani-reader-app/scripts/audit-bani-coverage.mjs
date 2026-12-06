#!/usr/bin/env node
// Checks every named Bani the way the app shows it, line by line.
//
// The other TGGSP check (audit-tggsp-coverage.mjs) walks the lines of Guru Granth Sahib. A Bani
// screen does not read those lines directly: it reads BaniDB's copy of the Bani and reaches the
// main text through bani_line_crosswalk and bani_line_member. A Bani line with no tie shows
// BaniDB's English even where the very same line has TGGSP English, and the other check cannot
// see that. This one can.
//
// For every Bani and every line, in the order the app shows them, it works out what English the
// screen would show, by the app's own rule (src/lib/bani-english.ts and
// src/lib/translation-plan.ts are imported, the queries are those of getBani and enrichTggsp in
// src/lib/mobile-gateway.ts), with TGGSP chosen and English wanted. Then:
//   * a line that shows BaniDB, or nothing, while its Gurmukhi is a line of Guru Granth Sahib
//     that has TGGSP English, fails;
//   * a line tied to a line with different words, or to a place that neither its neighbours nor
//     its words confirm, fails;
//   * every other line left on BaniDB is listed with the reason.
// Exit code 1 if any line fails.
//
// Usage: node scripts/audit-bani-coverage.mjs <database> [report.json] [--lines]
//   --lines  also writes, for every Bani, each line with what it shows (to read a Bani through).
// "englishFoundByWordsWhenTheScreenOpens" counts untied lines with no BaniDB English, for which the
// app looks up the owner's English for the same words as it opens the Bani. Since v16 that is
// only left for the Banis from outside Guru Granth Sahib.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { composeBaniLines } from '../src/lib/bani-english.ts';
import { translationPlan } from '../src/lib/translation-plan.ts';
import { letters } from './lib/locate-gurbani.mjs';
import { readingOrder } from './place-bani-lines.mjs';

const PREFERENCES = { translationSource: 'tggsp', tggspLanguage: 'english' };
const LONG = 12;

function tableExists(db, name) { return Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(name)); }

/** What enrichTggsp in mobile-gateway.ts gives a line of the main text. */
function mainTextEnglish(db) {
  const owner = new Map();
  if (tableExists(db, 'owner_line_text')) {
    const grouped = db.prepare(`SELECT name FROM pragma_table_info('owner_line_text')`).all().some(row => row.name === 'group_anchor_id');
    for (const row of db.prepare(`SELECT canonical_line_id AS id, english, label${grouped ? ', origin, group_anchor_id AS anchor' : ''} FROM owner_line_text`).all()) owner.set(row.id, row);
  }
  const collections = new Map(db.prepare('SELECT code, collection_type AS type, collection_order AS position FROM tggsp_collection').all().map(row => [row.code, row]));
  const alignments = db.prepare(`SELECT id, collection_code AS code, section_id AS section, subsection_id AS subsection, anchor_line_id AS anchor,
    tggsp_transliteration AS roman, literal_translation_en AS en, literal_translation_pa AS pa, translation_scope AS scope FROM tggsp_line_alignment`).all();
  const byId = new Map(alignments.map(row => [row.id, row]));
  const passages = new Map();
  for (const row of alignments) if (row.scope === 'passage') { const key = `${row.code}|${row.section}|${row.subsection}`; (passages.get(key) ?? passages.set(key, []).get(key)).push(row); }
  const offered = new Map();
  for (const member of db.prepare('SELECT alignment_id AS alignment, canonical_line_id AS id FROM tggsp_line_member').all()) {
    const current = byId.get(member.alignment);
    if (!current || !collections.has(current.code)) continue;
    const list = offered.get(member.id) ?? offered.set(member.id, []).get(member.id);
    if (current.scope !== 'passage' && (current.roman || current.en || current.pa)) list.push(current);
    for (const passage of passages.get(`${current.code}|${current.section}|${current.subsection}`) ?? []) list.push(passage);
  }
  const rank = row => (collections.get(row.code).type === 'composition' ? 1 : 2);
  const chosen = new Map();
  for (const [id, list] of offered) if (list.length) chosen.set(id, list.slice().sort((a, b) => rank(a) - rank(b) || collections.get(a.code).position - collections.get(b.code).position)[0]);
  const banidb = new Map(db.prepare(`SELECT canonical_line_id AS id, content FROM line_translation WHERE provider='banidb' AND language='en'`).all().map(row => [row.id, row.content]));
  /** The fields the translation rule reads, for one line of the main text. */
  const enrich = line => {
    const translation = chosen.get(line.id), held = owner.get(line.id);
    const bdbTranslation = line.bdbTranslation || banidb.get(line.id);
    if (held) return { ...line, bdbTranslation, tggspTranslation: held.english, tggspTranslationScope: 'line', tggspLabel: held.label || 'TGGSP',
      tggspCoveredByLineId: held.origin === 'covered' && held.anchor ? held.anchor : undefined, tggspPassageAnchorId: translation?.anchor };
    return { ...line, bdbTranslation, tggspTranslation: translation ? translation.en : undefined, tggspTranslationScope: translation?.scope, tggspPassageAnchorId: translation?.anchor };
  };
  /** True when the reader sees TGGSP English for this line of the main text, on it or on the line it shares a sentence with. */
  const hasTggsp = id => { const line = enrich({ id }); return Boolean(line.tggspTranslation || line.tggspCoveredByLineId); };
  const sentence = id => { const line = enrich({ id }); return line.tggspTranslation || (line.tggspCoveredByLineId ? `(with ${line.tggspCoveredByLineId})` : ''); };
  return { enrich, hasTggsp, sentence, owner };
}

/** Walks every Bani as the app shows it. Returns the report; `report.failures` is empty when all is well. */
export function auditBaniCoverage(db, { listLines = false } = {}) {
  const text = readingOrder(db);
  const english = mainTextEnglish(db);
  const hasMembers = tableExists(db, 'bani_line_member');
  const ownerByWords = db.prepare(`SELECT COALESCE((SELECT o.english FROM owner_line_text o WHERE o.canonical_line_id=l.id AND o.english<>''),'') AS owner,
      COALESCE((SELECT t.content FROM line_translation t WHERE t.canonical_line_id=l.id AND t.provider='banidb' AND t.language='en'),'') AS banidb
    FROM canonical_line l WHERE l.gurmukhi=? ORDER BY owner='' LIMIT 1`);
  // The query of getBani in mobile-gateway.ts.
  const readBani = db.prepare(`SELECT COALESCE(c.id,'bani-line:'||b.bani_id||':'||b.line_order) AS id, b.line_order AS 'order', COALESCE(c.ang,0) AS ang, b.gurmukhi,
      COALESCE(NULLIF(b.translation_bdb_en,''),(SELECT content FROM line_translation t WHERE t.canonical_line_id=c.id AND t.provider='banidb' AND t.language='en'),'') AS bdbTranslation
    FROM bani_collection_line b LEFT JOIN bani_line_crosswalk x ON x.bani_id=b.bani_id AND x.line_order=b.line_order
    LEFT JOIN canonical_line c ON c.id=x.canonical_line_id WHERE b.bani_id=? ORDER BY b.line_order`);
  const readMembers = hasMembers ? db.prepare(`SELECT line_order AS lineOrder, member_order AS memberOrder, canonical_line_id AS canonicalLineId, role
    FROM bani_line_member WHERE bani_id=? ORDER BY line_order, member_order`) : null;
  // Runs of two or more lines of the main text, to recognise a Bani line that joins them.
  const starts = new Map();
  text.keys.forEach((key, at) => { if (key.length >= 8) (starts.get(key.slice(0, 8)) ?? starts.set(key.slice(0, 8), []).get(key.slice(0, 8))).push(at); });
  const placesOf = wanted => {
    const whole = (text.byKey.get(wanted) ?? []).map(at => ({ first: at, last: at }));
    const joined = wanted.length >= LONG ? (starts.get(wanted.slice(0, 8)) ?? []).map(first => ({ first, last: text.runFrom(first, wanted) })).filter(run => run.last > run.first) : [];
    return [...whole, ...joined];
  };
  const placeHasTggsp = place => { for (let at = place.first; at <= place.last; at += 1) if (english.hasTggsp(text.lines[at].id)) return true; return false; };
  const placeEnglish = place => { const parts = []; for (let at = place.first; at <= place.last; at += 1) parts.push(english.sentence(text.lines[at].id)); return parts.join(' | '); };

  const report = { banis: 0, lines: 0, show: { tggsp: 0, tggspOnTheLineItSharesASentenceWith: 0, banidb: 0, nothing: 0 },
    joinedLines: 0, partLines: 0, addedHeadings: 0, englishFoundByWordsWhenTheScreenOpens: 0, englishFoundByWordsLines: [], failures: [], failuresByKind: {}, leftOnBaniDb: {}, leftOnBaniDbLines: [], byBani: {} };
  const fail = (kind, where, reason) => { report.failures.push({ kind, ...where, reason }); report.failuresByKind[kind] = (report.failuresByKind[kind] ?? 0) + 1; };

  for (const bani of db.prepare('SELECT id, token, source_work_id AS sourceWorkId FROM bani_collection ORDER BY upstream_id').all()) {
    report.banis += 1;
    const inGuruGranthSahib = bani.sourceWorkId === 'source:G';
    const rows = readBani.all(bani.id);
    const members = readMembers ? readMembers.all(bani.id) : [];
    const membersOf = new Map();
    for (const member of members) (membersOf.get(member.lineOrder) ?? membersOf.set(member.lineOrder, []).get(member.lineOrder)).push(member);
    // enrichTggsp: lines tied to the main text take its English; an untied line with no BaniDB
    // English takes the owner's English for the same words (translateUnmappedBaniLines).
    const tied = rows.map(row => {
      if (!row.id.startsWith('bani-line:')) return english.enrich(row);
      if (row.bdbTranslation || !row.gurmukhi) return row;
      const found = ownerByWords.get(row.gurmukhi);
      if (found?.owner) return { ...row, tggspTranslation: found.owner, tggspTranslationScope: 'line' };
      return found?.banidb ? { ...row, bdbTranslation: found.banidb } : row;
    });
    const memberLines = new Map([...new Set(members.map(member => member.canonicalLineId))].map(id => [id, english.enrich({ id })]));
    const lines = composeBaniLines(tied, members, memberLines);
    const byWordsAtRunTime = new Set(tied.filter((line, at) => line.id.startsWith('bani-line:') && line.tggspTranslation && !rows[at].tggspTranslation && !membersOf.has(line.order)).map(line => line.order));
    const visible = new Set(lines.map(line => line.id));
    const byId = new Map(lines.map(line => [line.id, line]));
    const key = lines.map(line => letters(line.gurmukhi));
    // Where each line sits in the main text, as the database ties it.
    const place = lines.map(line => {
      const own = membersOf.get(line.order);
      if (own?.[0].role === 'joined') return { first: text.position.get(own[0].canonicalLineId), last: text.position.get(own.at(-1).canonicalLineId), role: 'joined' };
      if (own?.[0].role === 'part') return { first: text.position.get(own[0].canonicalLineId), last: text.position.get(own[0].canonicalLineId), role: 'part' };
      if (own?.[0].role === 'words') return { first: text.position.get(own[0].canonicalLineId), last: text.position.get(own[0].canonicalLineId), role: 'words' };
      return text.position.has(line.id) ? { first: text.position.get(line.id), last: text.position.get(line.id) } : null;
    });
    // The last part of a split line carries the line's own id; the parts before it say which line that is.
    place.forEach((here, at) => { if (here && !here.role && at > 0 && place[at - 1]?.role === 'part' && place[at - 1].first === here.first) here.role = 'last part'; });
    const neighbour = (at, step) => { for (let i = at + step; i >= 0 && i < lines.length; i += step) if (key[i]) return i; return -1; };
    const tally = report.byBani[bani.token] = { lines: lines.length, tggsp: 0, banidb: 0, nothing: 0, failures: 0, ...(listLines ? { shown: [] } : {}) };
    const seen = new Map();

    lines.forEach((line, at) => {
      report.lines += 1;
      const where = { bani: bani.token, line: line.order, gurmukhi: line.gurmukhi };
      const plan = translationPlan(line, PREFERENCES, visible);
      const holder = line.tggspCoveredByLineId && line.tggspCoveredByLineId !== line.id ? byId.get(line.tggspCoveredByLineId) : undefined;
      const anchor = line.tggspTranslationScope === 'passage' && line.tggspPassageAnchorId !== line.id ? byId.get(line.tggspPassageAnchorId) : undefined;
      let shows = 'nothing';
      if (plan.tggspHere && line.tggspTranslation) shows = 'tggsp';
      else if (holder?.tggspTranslation && translationPlan(holder, PREFERENCES, visible).tggspHere) shows = 'shared';
      else if (anchor?.tggspTranslation && line.tggspTranslation) shows = 'shared';
      else if (plan.baniDb && line.bdbTranslation) shows = 'banidb';
      if (shows === 'tggsp') { report.show.tggsp += 1; tally.tggsp += 1; }
      else if (shows === 'shared') { report.show.tggspOnTheLineItSharesASentenceWith += 1; tally.tggsp += 1; }
      else { report.show[shows] += 1; tally[shows] += 1; }
      const here = place[at];
      if (here?.role === 'joined') report.joinedLines += 1;
      if (here?.role === 'part' || here?.role === 'last part') report.partLines += 1;
      if (here?.role === 'words') report.addedHeadings += 1;
      if (byWordsAtRunTime.has(line.order)) { report.englishFoundByWordsWhenTheScreenOpens += 1; report.englishFoundByWordsLines.push({ ...where, inGuruGranthSahibBani: inGuruGranthSahib }); }
      if (listLines) tally.shown.push({ line: line.order, ang: here ? text.lines[here.first].ang : 0, shows: shows === 'shared' ? 'tggsp (sentence shared with a line below)' : shows,
        tie: here ? (here.role ?? 'line') : 'none', gurmukhi: line.gurmukhi, english: shows === 'banidb' ? line.bdbTranslation : shows === 'nothing' ? '' : (line.tggspTranslation || holder?.tggspTranslation || '') });
      if (!key[at]) return;                                   // an ornament between sections: no words to translate
      const places = placesOf(key[at]);
      const failBefore = report.failures.length;

      // The same line of the main text twice in one Bani: the screen cannot tell the two apart.
      if (here && !here.role) {
        if (seen.has(here.first)) fail('same line twice', where, `tied to the same line of Guru Granth Sahib (Ang ${text.lines[here.first].ang}) as line ${seen.get(here.first)} of this Bani`);
        seen.set(here.first, line.order);
      }
      // Tied to a line: the words must be that line's words, and its place must be confirmed.
      if (here && here.role !== 'words') {
        const there = text.keys.slice(here.first, here.last + 1).join('');
        const wordsAgree = here.role === 'part' ? there.startsWith(key[at]) || there.includes(key[at]) : here.role === 'last part' ? there.endsWith(key[at]) : there === key[at];
        if (!wordsAgree) fail('different words', where, `tied to Ang ${text.lines[here.first].ang}, whose words are different: ${text.lines[here.first].gurmukhi}`);
        else if (!here.role || here.role === 'joined') {
          const elsewhere = places.filter(other => other.first !== here.first && placeEnglish(other) !== placeEnglish(here));
          if (elsewhere.length) {
            const before = neighbour(at, -1), after = neighbour(at, 1);
            const confirmed = (before >= 0 && place[before] && place[before].role !== 'words' && place[before].last + 1 === here.first)
              || (after >= 0 && place[after] && place[after].role !== 'words' && place[after].first - 1 === here.last);
            if (!confirmed) fail('place not confirmed', where,
              `tied to Ang ${text.lines[here.first].ang}, but the same words are also on Ang ${[...new Set(elsewhere.map(other => text.lines[other.first].ang))].slice(0, 6).join(', ')} with other English, and neither neighbouring line confirms which it is`);
          }
        }
      }
      if (here?.role === 'words' && text.keys[here.first] !== key[at]) fail('different words', where, `takes the English of different words: ${text.lines[here.first].gurmukhi}`);

      if (shows === 'tggsp' || shows === 'shared') { if (report.failures.length > failBefore) tally.failures += 1; return; }
      // Shows BaniDB or nothing. Is there TGGSP English it should be showing?
      const withTggsp = places.filter(placeHasTggsp);
      const angs = [...new Set(withTggsp.map(other => text.lines[other.first].ang))].slice(0, 6).join(', ');
      let reason = '';
      if (here && here.role !== 'words') {
        if (placeHasTggsp(here)) fail('shows BaniDB', where, `the line it is tied to (Ang ${text.lines[here.first].ang}) has TGGSP English, but the screen would not show it`);
        else reason = withTggsp.length ? 'TGGSP has no English for this line here (the same words have it elsewhere)' : 'TGGSP has no English for this line';
      } else if (!places.length) reason = inGuruGranthSahib ? 'not a line of Guru Granth Sahib' : 'Bani from outside Guru Granth Sahib';
      else if (!withTggsp.length) reason = 'TGGSP has no English for these words anywhere';
      else if (!inGuruGranthSahib) reason = 'Bani from outside Guru Granth Sahib; left as it is';
      else {
        const before = neighbour(at, -1), after = neighbour(at, 1);
        const around = [before, after].filter(i => i >= 0);
        if (around.length && around.every(i => !place[i] && !placesOf(key[i]).length)) reason = 'heading among lines that are not in Guru Granth Sahib; left as it is';
        else fail('shows BaniDB', where, `not tied to its line of Guru Granth Sahib; the same words have TGGSP English on Ang ${angs}`);
      }
      if (report.failures.length > failBefore) tally.failures += 1;
      if (reason && shows === 'banidb') {
        report.leftOnBaniDb[reason] = (report.leftOnBaniDb[reason] ?? 0) + 1;
        report.leftOnBaniDbLines.push({ ...where, ang: here ? text.lines[here.first].ang : 0, reason });
      }
    });
  }
  report.status = report.failures.length ? 'fail' : 'pass';
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const listLines = process.argv.includes('--lines');
  const [dbPath, reportPath] = process.argv.slice(2).filter(value => value !== '--lines');
  if (!dbPath) throw new Error('Usage: node scripts/audit-bani-coverage.mjs <database> [report.json] [--lines]');
  const db = new DatabaseSync(resolve(dbPath), { readOnly: true });
  const report = auditBaniCoverage(db, { listLines });
  db.close();
  if (reportPath) writeFileSync(resolve(reportPath), `${JSON.stringify({ database: dbPath, ...report }, null, 1)}\n`);
  const { failures, leftOnBaniDbLines, englishFoundByWordsLines, byBani, ...summary } = report;
  console.log(JSON.stringify({ database: dbPath, ...summary,
    mainBanis: Object.fromEntries(['japji', 'rehras', 'kirtan-sohila', 'sukhmani', 'asadivar', 'anand'].map(token => { const { shown, ...counts } = byBani[token] ?? {}; return [token, counts]; })) }, null, 2));
  for (const failure of failures.slice(0, 40)) console.log(`FAIL  ${failure.bani} line ${failure.line}  ${failure.gurmukhi}\n      ${failure.reason}`);
  if (failures.length > 40) console.log(`… and ${failures.length - 40} more${reportPath ? ` (all in ${reportPath})` : '; give a report path to see them all'}`);
  console.log(failures.length ? `\nBani check FAILED: ${failures.length} line(s).` : `\nBani check passed: ${report.lines} lines of ${report.banis} Banis.`);
  process.exit(failures.length ? 1 : 0);
}
