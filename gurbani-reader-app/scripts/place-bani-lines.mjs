// Ties every line of every named Bani to the line of Guru Granth Sahib it is.
//
// A Bani screen reads BaniDB's own copy of the Bani (bani_collection_line) and finds the line of
// the main text through bani_line_crosswalk. The first crosswalk matched by words alone and
// dropped any line whose words occur in more than one place (the invocation, "ਪਉੜੀ ॥", a Shabad
// that is also written elsewhere), and it tied a few such lines to the wrong place. A line with
// no tie shows BaniDB's English even where the same line has TGGSP English.
//
// This places each line by its position instead. A Bani is a run of lines in reading order, so:
//   1. a line of 12 letters or more whose words occur once only in Guru Granth Sahib is that line;
//   2. any other line is the line that continues the run from the line before it, or leads into
//      the line after it, and has the same words (letters and vowel signs; see letters());
//   3. one Bani line that is two or more lines of the main text joined records all of them;
//   4. two or more Bani lines that together are one line of the main text record that line, and
//      its English is shown once, on the last of them;
//   5. a heading that BaniDB adds where the main text has none (the invocation before a title)
//      is tied to no place. If the same words are a line of this Bani within three lines of it,
//      it takes that line's English; otherwise it takes the owner's English for that heading,
//      which is the same wherever the heading occurs.
// Nothing is guessed. A line that fits none of these is left as it is and listed with the reason.
// Banis from outside Guru Granth Sahib (Jaap Sahib and the other Dasam Banis) are not touched.
import { letters } from './lib/locate-gurbani.mjs';

const LONG = 12;       // letters; shorter lines (headings) are never placed by their words alone
const MOST = 6;        // most lines of the main text one Bani line may join, or Bani lines one line may be split into

export const MEMBER_TABLE = `CREATE TABLE bani_line_member (
  bani_id TEXT NOT NULL,
  line_order INTEGER NOT NULL,
  member_order INTEGER NOT NULL,
  canonical_line_id TEXT NOT NULL REFERENCES canonical_line(id),
  -- 'joined': this Bani line is several lines of the main text; one row for each, in order.
  -- 'part':   this Bani line is the earlier part of that line; its English is shown on the last part.
  -- 'words':  not tied to a place; the same heading words, shown with the owner's English for them.
  role TEXT NOT NULL CHECK (role IN ('joined','part','words')),
  PRIMARY KEY (bani_id, line_order, member_order)
)`;

/** The canonical Guru Granth Sahib text in reading order, with lookups by words. */
export function readingOrder(db) {
  const lines = db.prepare(`SELECT id, text_unit_id AS textUnitId, ang, gurmukhi FROM canonical_line
    WHERE source_work_id='source:G' ORDER BY ang, CAST(upstream_id AS INTEGER)`).all();
  const keys = lines.map(line => letters(line.gurmukhi));
  const position = new Map(lines.map((line, at) => [line.id, at]));
  const byKey = new Map();
  keys.forEach((key, at) => { if (key) (byKey.get(key) ?? byKey.set(key, []).get(key)).push(at); });
  /** Last line of the run that starts at `from` and spells `wanted`, or -1. */
  const runFrom = (from, wanted) => {
    let text = '';
    for (let at = from; at >= 0 && at < lines.length && at < from + MOST; at += 1) {
      text += keys[at];
      if (text === wanted) return at;
      if (!wanted.startsWith(text)) return -1;
    }
    return -1;
  };
  /** First line of the run that ends at `to` and spells `wanted`, or -1. */
  const runTo = (to, wanted) => {
    let text = '';
    for (let at = to; at >= 0 && at < lines.length && at > to - MOST; at -= 1) {
      text = keys[at] + text;
      if (text === wanted) return at;
      if (!wanted.endsWith(text)) return -1;
    }
    return -1;
  };
  return { lines, keys, position, byKey, runFrom, runTo };
}

/** English the owner layer holds for each line (heading rulings and TGGSP line by line). */
function ownerEnglish(db) {
  return new Map(db.prepare(`SELECT canonical_line_id AS id, english, kind, origin FROM owner_line_text`).all().map(row => [row.id, row]));
}

/**
 * Works out the place of every line of one Bani. Returns one entry per line:
 * { order, first, last (positions in reading order) | null, how, role?, reason? }.
 */
export function placeOneBani(text, rows, english) {
  const { lines, keys, byKey, runFrom, runTo } = text;
  const key = rows.map(row => letters(row.gurmukhi));
  const placed = rows.map(() => null);
  const sameEnglish = (a, b) => (english.get(lines[a].id)?.english ?? '') === (english.get(lines[b].id)?.english ?? '');

  // 1. Long lines whose words occur once only.
  key.forEach((wanted, at) => {
    const places = byKey.get(wanted);
    if (wanted.length >= LONG && places?.length === 1) placed[at] = { first: places[0], last: places[0], how: 'only_place' };
  });
  // 1b. Long lines that are two or more lines of the main text joined, where that happens once only.
  const starts = new Map();
  keys.forEach((value, at) => { if (value.length >= 8) (starts.get(value.slice(0, 8)) ?? starts.set(value.slice(0, 8), []).get(value.slice(0, 8))).push(at); });
  key.forEach((wanted, at) => {
    if (placed[at] || wanted.length < LONG || byKey.has(wanted)) return;
    const runs = (starts.get(wanted.slice(0, 8)) ?? []).map(from => ({ first: from, last: runFrom(from, wanted) })).filter(run => run.last > run.first);
    if (runs.length === 1) placed[at] = { ...runs[0], how: 'only_place', role: 'joined' };
  });

  // 2 to 4. Continue the run from a placed neighbour, until nothing more can be placed.
  const before = at => { for (let i = at - 1; i >= 0; i -= 1) { if (key[i]) return placed[i]; } return null; };       // skips lines with no letters (❁)
  const after = at => { for (let i = at + 1; i < rows.length; i += 1) { if (key[i]) return placed[i]; } return null; };
  for (let again = true; again;) {
    again = false;
    for (let at = 0; at < rows.length; at += 1) {
      if (placed[at] || !key[at]) continue;
      const previous = before(at), next = after(at);
      let forward = null, backward = null;
      if (previous) { const last = runFrom(previous.last + 1, key[at]); if (last >= 0) forward = { first: previous.last + 1, last }; }
      if (next) { const first = runTo(next.first - 1, key[at]); if (first >= 0) backward = { first, last: next.first - 1 }; }
      let place = null;
      if (forward && backward) {
        if (forward.first === backward.first && forward.last === backward.last) place = { ...forward, how: 'between_neighbours' };
        // Both neighbours offer a line with these words, in two places. Where the two carry the
        // same English it makes no difference to the reader: take the one that leads into the
        // next line, as a heading does. Otherwise it stays open.
        else if (forward.first === forward.last && backward.first === backward.last && sameEnglish(forward.first, backward.first)) place = { ...backward, how: 'before_next' };
        else rows[at].open = `fits after the line before it (Ang ${lines[forward.first].ang}) and before the line after it (Ang ${lines[backward.first].ang}), and the two have different English`;
      } else if (forward) place = { ...forward, how: 'after_previous' };
      else if (backward) place = { ...backward, how: 'before_next' };
      if (place) { if (place.last > place.first) place.role = 'joined'; placed[at] = place; delete rows[at].open; again = true; continue; }

      // 4. This line and the next few together are one line of the main text.
      if (byKey.has(key[at])) continue;
      for (let end = at + 1; end < rows.length && end < at + MOST; end += 1) {
        if (placed[end] || !key[end]) break;
        const whole = key.slice(at, end + 1).join('');
        const places = byKey.get(whole);
        if (!places) continue;
        const following = after(end);
        const fits = places.filter(place => (previous && previous.last + 1 === place) || (following && following.first - 1 === place));
        const chosen = fits.length === 1 ? fits[0] : places.length === 1 && whole.length >= LONG ? places[0] : -1;
        if (chosen < 0) break;
        for (let part = at; part <= end; part += 1) placed[part] = { first: chosen, last: chosen, how: 'part_of_line', role: part < end ? 'part' : 'last_part' };
        again = true;
        break;
      }
    }
  }

  // 5. Headings BaniDB adds where the main text has none.
  return rows.map((row, at) => {
    if (placed[at]) return { order: row.lineOrder, ...placed[at] };
    if (!key[at]) return { order: row.lineOrder, first: null, reason: 'no_letters' };
    const places = byKey.get(key[at]) ?? [];
    if (!places.length) return { order: row.lineOrder, first: null, reason: 'not_in_guru_granth_sahib' };
    if (row.open) return { order: row.lineOrder, first: null, reason: 'open', detail: row.open };
    // BaniDB opens some Banis with the invocation that the main text has a line or two further on.
    for (let near = 1; near <= 3; near += 1) {
      for (const other of [at + near, at - near]) {
        if (placed[other] && key[other] === key[at] && placed[other].first === placed[other].last && !placed[other].role)
          return { order: row.lineOrder, first: placed[other].first, last: placed[other].first, how: 'repeats_line_nearby', role: 'words' };
      }
    }
    // A heading that stands among lines from outside Guru Granth Sahib (the Dasam part of Rehras) is left as it is.
    const around = [at - 1, at + 1].map(step => { for (let i = step; i >= 0 && i < rows.length; i += step < at ? -1 : 1) { if (key[i]) return i; } return -1; }).filter(i => i >= 0);
    const amongOutsideLines = around.length > 0 && around.every(i => !placed[i] && !byKey.has(key[i]));
    const wordings = new Map();
    for (const place of places) {
      const held = english.get(lines[place].id);
      if (!held?.english) continue;
      const isHeading = held.kind === 'heading' || held.origin === 'owner-heading';
      if (!wordings.has(held.english) || (wordings.get(held.english) < 0 && isHeading)) wordings.set(held.english, isHeading ? place : -1);
    }
    const heading = wordings.size === 1 ? [...wordings.values()][0] : -1;
    if (amongOutsideLines) return { order: row.lineOrder, first: null, reason: 'among_lines_outside_guru_granth_sahib', occursTimes: places.length };
    if (heading >= 0) return { order: row.lineOrder, first: heading, last: heading, how: 'heading_words', role: 'words' };
    if (!wordings.size) return { order: row.lineOrder, first: null, reason: 'no_tggsp_english_for_these_words', occursTimes: places.length };
    return { order: row.lineOrder, first: null, reason: 'open',
      detail: `these words occur in ${places.length} places in Guru Granth Sahib and neither neighbouring line shows which one this is` };
  });
}

/** Rebuilds bani_line_crosswalk and bani_line_member for every Bani of Guru Granth Sahib. Returns the report. */
export function placeBaniLines(db) {
  const text = readingOrder(db);
  const english = ownerEnglish(db);
  db.exec(`DROP TABLE IF EXISTS bani_line_member; ${MEMBER_TABLE};`);
  const banis = db.prepare(`SELECT id, token, source_work_id AS sourceWorkId FROM bani_collection ORDER BY upstream_id`).all();
  const readLines = db.prepare(`SELECT b.line_order AS lineOrder, b.gurmukhi, x.canonical_line_id AS was, x.text_unit_id AS wasUnit
    FROM bani_collection_line b LEFT JOIN bani_line_crosswalk x ON x.bani_id=b.bani_id AND x.line_order=b.line_order WHERE b.bani_id=? ORDER BY b.line_order`);
  const drop = db.prepare('DELETE FROM bani_line_crosswalk WHERE bani_id=? AND line_order=?');
  const tie = db.prepare('INSERT INTO bani_line_crosswalk(bani_id,line_order,canonical_line_id,text_unit_id,mapping_status) VALUES (?,?,?,?,?)');
  const member = db.prepare('INSERT INTO bani_line_member(bani_id,line_order,member_order,canonical_line_id,role) VALUES (?,?,?,?,?)');
  const report = { banis: 0, banisOutsideGuruGranthSahib: [], lines: 0, tied: 0, tiedBefore: 0, newlyTied: 0, movedFromAWrongLine: [], keptFromBefore: [],
    how: {}, joined: [], splitLines: [], headingWords: 0, notTied: {}, open: [], sameLineTwiceInOneBani: [] };
  for (const bani of banis) {
    if (bani.sourceWorkId !== 'source:G') { report.banisOutsideGuruGranthSahib.push(bani.token); continue; }
    report.banis += 1;
    const rows = readLines.all(bani.id);
    const places = placeOneBani(text, rows, english);
    const used = new Map();
    places.forEach((place, at) => {
      const row = rows[at];
      report.lines += 1;
      if (row.was) report.tiedBefore += 1;
      const where = { bani: bani.token, line: row.lineOrder, gurmukhi: row.gurmukhi };
      // A line the earlier crosswalk tied and this one cannot place keeps its tie, if the words still agree.
      if (place.first === null && row.was && text.position.has(row.was) && text.keys[text.position.get(row.was)] === letters(row.gurmukhi)) {
        report.keptFromBefore.push({ ...where, ang: text.lines[text.position.get(row.was)].ang, why: place.detail ?? place.reason });
        report.tied += 1;
        return;
      }
      // Tied before to a line of another source (Dasam lines inside Rehras): not ours to change.
      if (place.first === null && row.was && !text.position.has(row.was)) { report.notTied.tied_outside_guru_granth_sahib = (report.notTied.tied_outside_guru_granth_sahib ?? 0) + 1; return; }
      drop.run(bani.id, row.lineOrder);
      if (place.first === null) {
        tie.run(bani.id, row.lineOrder, null, row.wasUnit ?? null, 'unmapped');
        report.notTied[place.reason] = (report.notTied[place.reason] ?? 0) + 1;
        if (place.reason === 'open') report.open.push({ ...where, why: place.detail });
        return;
      }
      const first = text.lines[place.first];
      report.how[place.how] = (report.how[place.how] ?? 0) + 1;
      if (place.role === 'words') {
        tie.run(bani.id, row.lineOrder, null, null, 'heading_words');
        member.run(bani.id, row.lineOrder, 0, first.id, 'words');
        report.headingWords += 1;
        return;
      }
      if (place.role === 'part') {
        tie.run(bani.id, row.lineOrder, null, first.textUnitId, 'part_of_line');
        member.run(bani.id, row.lineOrder, 0, first.id, 'part');
        report.splitLines.push({ ...where, ang: first.ang, canonicalLineId: first.id });
        report.tied += 1;
        return;
      }
      tie.run(bani.id, row.lineOrder, first.id, first.textUnitId, place.role === 'joined' ? 'joined_lines' : place.role === 'last_part' ? 'part_of_line' : `placed_${place.how}`);
      report.tied += 1;
      if (!row.was) report.newlyTied += 1;
      else if (row.was !== first.id) report.movedFromAWrongLine.push({ ...where, from: row.was, to: first.id, ang: first.ang });
      if (place.role === 'joined') {
        for (let at2 = place.first; at2 <= place.last; at2 += 1) member.run(bani.id, row.lineOrder, at2 - place.first, text.lines[at2].id, 'joined');
        report.joined.push({ ...where, ang: first.ang, canonicalLineIds: text.lines.slice(place.first, place.last + 1).map(line => line.id) });
      }
      if (place.role === 'last_part') report.splitLines.push({ ...where, ang: first.ang, canonicalLineId: first.id, showsTheEnglish: true });
      if (used.has(first.id)) report.sameLineTwiceInOneBani.push({ ...where, alsoLine: used.get(first.id), canonicalLineId: first.id });
      used.set(first.id, row.lineOrder);
    });
  }
  return report;
}
