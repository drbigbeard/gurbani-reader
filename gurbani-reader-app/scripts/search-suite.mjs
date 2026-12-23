// The repeatable Search query suite for Preview 3. Runs the app's real search (the gateway code,
// unchanged) against the reading database and compares it with expectations worked out
// INDEPENDENTLY of the search: from the Gurmukhi text itself (first letters recomputed here from
// the words), from exact-text lookups, and from the stored English. Nothing here calls the search
// to learn what it should find. Read-only.
// Usage: node scripts/search-suite.mjs [output folder]   (GURBANI_DB may name the database)
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGateway } from './lib/node-gateway.mjs';
import { angNumber, buildBaniEntries, matchesBani } from '../src/ui/rules.ts';
import { identifyUnits } from '../src/lib/shabad-identity.ts';
import { lettersTyped, badAng } from '../src/ui/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const FAMILY = { ਅ: 'ਅ', ਆ: 'ਅ', ਐ: 'ਅ', ਔ: 'ਅ', ੲ: 'ੲ', ਇ: 'ੲ', ਈ: 'ੲ', ਏ: 'ੲ', ੳ: 'ੳ', ਉ: 'ੳ', ਊ: 'ੳ', ਓ: 'ੳ', ਖ਼: 'ਖ', ਗ਼: 'ਗ', ਜ਼: 'ਜ', ਫ਼: 'ਫ', ਸ਼: 'ਸ', ਲ਼: 'ਲ' };
/** First letters of a line, from its words alone. */
export function ownInitials(gurmukhi) {
  return gurmukhi.normalize('NFC').split(/[\s॥।]+/u).map(word => {
    const letter = [...word].find(c => /[\u0A05-\u0A39\u0A59-\u0A5E\u0A72-\u0A74]/u.test(c));
    return letter ? (FAMILY[letter] ?? letter) : '';
  }).join('');
}
const ownLatin = roman => roman.toLowerCase().replace(/[()']/gu, '').split(/[^a-z]+/u).filter(Boolean).map(word => word[0]).join('');
const foldKey = text => text.normalize('NFC').replace(/[॥੦-੯\s]+/gu, ' ').trim();


export async function runSuite() {
  const { gateway, db, close } = await openGateway();
  // ---- independent ground truth -------------------------------------------------------------
  const rows = db.prepare(`SELECT l.id, l.text_unit_id AS unitId, d.work, d.pos, d.role AS provisional, l.ang, l.gurmukhi, COALESCE(l.transliteration,'') AS roman,
    l.source_work_id AS source, COALESCE(l.contributor_id,'') AS contributorId, COALESCE(t.content,'') AS gloss
    FROM display_line d JOIN canonical_line l ON l.id=d.id
    LEFT JOIN line_translation t ON t.canonical_line_id=l.id AND t.provider='banidb' AND t.language='en' ORDER BY d.pos`).all();
  const units = identifyUnits(rows);
  const roleOf = new Map();
  for (const unit of units.values()) for (const [id, found] of unit.roles) roleOf.set(id, found.role);
  const searchable = rows.filter(row => !['editorial', 'heading', 'label'].includes(roleOf.get(row.id)));
  for (const row of searchable) { row.own = ownInitials(row.gurmukhi); row.ownLatin = ownLatin(row.roman); }
  const byText = text => { const found = rows.filter(row => row.gurmukhi.replace(/\s+/gu, ' ').trim() === text); if (!found.length) throw new Error('No line reads: ' + text); return found; };
  const english = db.prepare('SELECT line_id AS id, provider, words, original FROM search_english').all();
  const banis = buildBaniEntries(await gateway.namedBanis('all'), await gateway.tggspCollections()).list;

  const results = [];
  const timed = async (query, options) => {
    const start = performance.now(); const first = await gateway.searchCorpus(query, undefined, 40, 'auto', options ?? {}); const cold = performance.now() - start;
    const again = performance.now(); await gateway.searchCorpus(query, undefined, 40, 'auto', options ?? {}); const warm = performance.now() - again;
    return { response: first, cold: Math.round(cold), warm: Math.round(warm) };
  };
  const lines = response => response.results.filter(row => row.resultType === 'sabad');
  const meanings = response => response.results.filter(row => row.resultType === 'translation');
  const destination = async row => (await gateway.getTextUnit(row.textUnitId)).lines.some(line => line.id === row.lineId);
  const record = (entry) => { results.push({ expectedIds: '', actualIds: '', rank: '', hits: '', cutOff: '', note: '', cold: '', warm: '', ...entry, pass: entry.problems.length === 0 }); };

  // ---- 1. Gurmukhi first letters: whole set, order, and nothing lost to a cut ----------------
  for (const query of ['ਗਪ', 'ਕਜਭਕਪ', 'ਮਜਮਕਬ', 'ਤਸਸਨ', 'ੴ', 'ੲਸਨਕਪ', 'ੳਸਨਕਪ', 'ਨਅ', 'ਹਕਹਦਰ']) {
    const want = [...query].map(c => FAMILY[c] ?? c).join('').replace(/^[ੲੳ](?=ਸਨਕਪ)/u, 'ੴ');
    const expected = searchable.filter(row => row.own.includes(want));
    const starting = expected.filter(row => row.own.startsWith(want));
    const { response, cold, warm } = await timed(query);
    const found = lines(response);
    const everyPlace = found.flatMap(row => [row.lineId, ...(row.places ?? []).map(place => place.lineId)]);
    const all = await gateway.searchCorpus(query, undefined, 100000);
    const allIds = new Set(lines(all).flatMap(row => [row.lineId, ...(row.places ?? []).map(place => place.lineId)]));
    const problems = [];
    const missing = expected.filter(row => !allIds.has(row.id));
    const wanted = new Set(expected.map(row => row.id));
    const extra = lines(all).filter(row => row.matchKind === 'first-letters').flatMap(row => [row.lineId, ...(row.places ?? []).map(place => place.lineId)]).filter(id => !wanted.has(id));
    if (missing.length) problems.push(`${missing.length} expected lines not returned, e.g. ${missing.slice(0, 3).map(row => row.id).join(' ')}`);
    if (extra.length) problems.push(`${extra.length} unexpected lines, e.g. ${extra.slice(0, 3).join(' ')}`);
    const startIds = new Set(starting.map(row => row.id));
    const firstOther = found.findIndex(row => !startIds.has(row.lineId));
    if (firstOther >= 0 && found.slice(firstOther).some(row => startIds.has(row.lineId))) problems.push('a line that only contains the letters is above one that begins with them');
    for (const row of found) if (!(await destination(row))) problems.push(`${row.lineId} does not open in its Shabad`);
    // Owner, 21 December 2026: Guru Granth Sahib lines come before Dasam Bani and the Vaars; an exact
    // line leads only within its source. So tiers are checked inside each source.
    const beginning = found.filter(row => startIds.has(row.lineId));
    for (const band of [beginning, found.filter(row => !startIds.has(row.lineId))]) {
      const firstOther = band.findIndex(row => row.sourceWorkId !== 'source:G');
      if (firstOther >= 0 && band.slice(firstOther).some(row => row.sourceWorkId === 'source:G')) problems.push('a line from another source is above a Guru Granth Sahib line');
    }
    for (const source of new Set(beginning.map(row => row.sourceWorkId))) {
      const tiers = beginning.filter(row => row.sourceWorkId === source).map(row => row.matchTier);
      if (tiers.some((tier, index) => index && tier < tiers[index - 1])) problems.push('tier order broken within ' + source);
    }
    record({ group: 'Gurmukhi first letters', query, expectedIds: starting.slice(0, 3).map(row => row.id).join(' ') + (starting.length > 3 ? ` … (${starting.length} begin, ${expected.length} contain)` : ''),
      actualIds: found.slice(0, 3).map(row => row.lineId).join(' '), rank: found[0] ? `first: tier ${found[0].matchTier}, Ang ${found[0].ang}` : 'none', hits: `${allIds.size} lines in ${all.total} rows`, cutOff: String(Boolean(response.cutOff)), cold, warm, problems });
  }
  // ---- 2. Named lines reached by exact text, each at its own line ---------------------------
  const named = [
    ['ਕਜਭਕਪ', 'ਕਈ ਜਨਮ ਭਏ ਕੀਟ ਪਤੰਗਾ ॥', 'Ang 176 opening'], ['ਮਜਮਕਬ', 'ਮਿਲੁ ਜਗਦੀਸ ਮਿਲਨ ਕੀ ਬਰੀਆ ॥', 'Ang 176 Rahao'],
    ['tum maat pita', 'ਤੁਮ ਮਾਤ ਪਿਤਾ ਹਮ ਬਾਰਿਕ ਤੇਰੇ ॥', 'Roman words'], ['ੴ', 'ੴ ਸਤਿ ਨਾਮੁ ਕਰਤਾ ਪੁਰਖੁ ਨਿਰਭਉ ਨਿਰਵੈਰੁ ਅਕਾਲ ਮੂਰਤਿ ਅਜੂਨੀ ਸੈਭੰ ਗੁਰ ਪ੍ਰਸਾਦਿ ॥', 'Mool Mantar first'],
    ['ੲਸਨਕਪ', 'ੴ ਸਤਿ ਨਾਮੁ ਕਰਤਾ ਪੁਰਖੁ ਨਿਰਭਉ ਨਿਰਵੈਰੁ ਅਕਾਲ ਮੂਰਤਿ ਅਜੂਨੀ ਸੈਭੰ ਗੁਰ ਪ੍ਰਸਾਦਿ ॥', 'ੴ typed as ੲ'], ['ੳਸਨਕਪ', 'ੴ ਸਤਿ ਨਾਮੁ ਕਰਤਾ ਪੁਰਖੁ ਨਿਰਭਉ ਨਿਰਵੈਰੁ ਅਕਾਲ ਮੂਰਤਿ ਅਜੂਨੀ ਸੈਭੰ ਗੁਰ ਪ੍ਰਸਾਦਿ ॥', 'ੴ typed as ੳ'],
    ['ਹਕਹਦਰ', 'ਹਮਰੀ ਕਰੋ ਹਾਥ ਦੈ ਰੱਛਾ ॥', 'Dasam: Chaupai Sahib'], ['ਨਅ', 'ਨਮਸਤ੍ਵੰ ਅਕਾਲੇ ॥', 'Dasam: Jaap Sahib'], ['hkhdr', 'ਹਮਰੀ ਕਰੋ ਹਾਥ ਦੈ ਰੱਛਾ ॥', 'Dasam by Roman first letters'],
  ];
  for (const [query, text, note] of named) {
    const expected = byText(text).sort((a, b) => a.pos - b.pos);
    const { response, cold, warm } = await timed(query);
    // Owner's answer (Preview 4): Guru Granth Sahib lines always come first, so a two-letter Dasam line can
    // sit below many of them. It must still be the first line of its own source, so it is looked for there.
    const jaap = note.startsWith('Dasam: Jaap');
    const found = jaap ? lines(await gateway.searchCorpus(query, undefined, 100000)).filter(row => row.sourceWorkId !== 'source:G') : lines(response);
    const at = found.findIndex(row => [row.lineId, ...(row.places ?? []).map(place => place.lineId)].includes(expected[0].id));
    const limitRank = 1;
    const problems = at < 0 ? [jaap ? 'not found in its source' : 'not in the first 40'] : at >= limitRank ? [`at rank ${at + 1}`] : [];
    if (at >= 0 && !(await destination(found[at]))) problems.push('does not open at its line');
    record({ group: 'Named line', query, note, expectedIds: expected.map(row => row.id).slice(0, 4).join(' '), actualIds: found.slice(0, 3).map(row => row.lineId).join(' '), rank: at < 0 ? 'absent' : String(at + 1), hits: String(response.total), cutOff: String(Boolean(response.cutOff)), cold, warm, problems });
  }
  // ---- 3. Roman first letters ---------------------------------------------------------------
  for (const query of ['hjkh', 'gp', 'tmp']) {
    const want = query.replaceAll('w', 'v');
    const expected = searchable.filter(row => row.ownLatin.replaceAll('w', 'v').includes(want));
    const all = await gateway.searchCorpus(query, undefined, 100000);
    const { response, cold, warm } = await timed(query);
    const got = lines(all).filter(row => row.matchKind === 'first-letters').flatMap(row => [row.lineId, ...(row.places ?? []).map(place => place.lineId)]);
    const ids = new Set(expected.map(row => row.id));
    const stray = got.filter(id => !ids.has(id));
    const missing = expected.filter(row => !got.includes(row.id) && !lines(all).some(found => found.lineId === row.id || found.textUnitId === row.unitId));
    const problems = [];
    if (stray.length) problems.push(`${stray.length} first-letter results whose words do not carry these letters, e.g. ${stray.slice(0, 3).join(' ')}`);
    if (missing.length) problems.push(`${missing.length} expected lines absent, e.g. ${missing.slice(0, 3).map(row => row.id).join(' ')}`);
    record({ group: 'Roman first letters', query, expectedIds: `${expected.length} lines carry these first letters`, actualIds: lines(response).slice(0, 3).map(row => row.lineId).join(' '), rank: lines(response)[0]?.matchKind ?? 'none', hits: `${got.length} first-letter lines of ${all.total} rows`, cutOff: String(Boolean(response.cutOff)), cold, warm, problems });
  }
  // ---- 4. Roman words -----------------------------------------------------------------------
  {
    const { response, cold, warm } = await timed('har');
    const found = lines(response);
    const problems = found.length && found.slice(0, 10).every(row => /^har/iu.test(row.transliteration)) ? [] : ['the first ten do not begin with har'];
    record({ group: 'Roman word', query: 'har', expectedIds: 'lines beginning har…', actualIds: found.slice(0, 3).map(row => row.lineId).join(' '), rank: `first: tier ${found[0]?.matchTier}`, hits: String(response.total), cutOff: String(Boolean(response.cutOff)), cold, warm, problems });
  }
  // ---- 5. English meaning: whole words, five shown, each opens where the words are ----------
  const wholeWord = (words, list) => list.every(word => words.includes(` ${word} `));
  for (const [query, options, expectShown] of [['mother father', {}, true], ['truth', {}, true], ['moth', {}, true], ['fath', {}, false], ['god', {}, false], ['god', { english: true }, true], ['the of', {}, false]]) {
    const typed = [...new Set(query.toLowerCase().match(/[a-z]+/gu) ?? [])];
    const long = typed.filter(word => word.length >= 4);
    const used = long.length ? long : options.english ? typed : [];
    const expected = used.length ? english.filter(row => wholeWord(row.words, used) && !['editorial', 'heading', 'label'].includes(roleOf.get(row.id))) : [];
    const { response, cold, warm } = await timed(query, options);
    const found = meanings(response);
    const problems = [];
    if (found.length > 5) problems.push('more than five shown');
    if ((response.englishTotal ?? 0) !== expected.length) problems.push(`count ${response.englishTotal} but ${expected.length} stored translations hold these whole words`);
    if (expectShown && expected.length && !found.length) problems.push('none shown');
    for (const row of found) {
      const stored = english.find(entry => entry.id === row.lineId && entry.provider === row.title);
      if (!stored || stored.original !== row.english) problems.push(`${row.lineId}: the English shown is not the stored ${row.title} wording`);
      else if (!wholeWord(stored.words, used)) problems.push(`${row.lineId}: the words are not there`);
      if (!(await destination(row))) problems.push(`${row.lineId} does not open in its Shabad`);
    }
    if (query === 'god' && !options.english && !response.englishHeld) problems.push('the short English word is not offered separately');
    record({ group: 'English meaning', query: query + (options.english ? ' (asked for)' : ''), expectedIds: `${expected.length} stored translations`, actualIds: found.map(row => row.lineId).join(' '),
      rank: response.englishFirst ? 'English first' : found.length ? 'English beneath' : response.englishHeld ? 'offered, not run' : 'none', hits: String(response.englishTotal ?? 0), cutOff: found.length < expected.length ? 'five shown' : 'false', cold, warm, problems });
  }
  // ---- 6. Bani names: one list for Search, Banis and the Words chooser ---------------------
  for (const [query, token] of [['japji', 'japji'], ['Jap Ji Sahib', 'japji'], ['ਜਪੁ', 'japji'], ['Kirtan Sohila', 'kirtan-sohila'], ['sohila', 'kirtan-sohila'], ['ਸੋਹਿਲਾ', 'kirtan-sohila'], ['Benti Chaupai', 'benti-chaupai'], ['chopai', 'benti-chaupai'],
    ['rehraas', 'rehras'], ['sukhmanee', 'sukhmani'], ['asa ki vaar', 'asadivar'], ['barah maha', 'baarehmaha'], ['salok mahalla 9', 'salokm9'], ['slok mahala ੯', 'salokm9'], ['anand sahib', 'anand'], ['jaap', 'jaap']]) {
    const want = db.prepare('SELECT id FROM bani_collection WHERE token=?').get(token)?.id;
    const hits = banis.filter(row => matchesBani(row, query));
    const at = hits.findIndex(row => row.id === want);
    record({ group: 'Bani name', query, expectedIds: want ?? '(no such Bani)', actualIds: hits.slice(0, 3).map(row => row.id).join(' '), rank: at < 0 ? 'absent' : String(at + 1), hits: String(hits.length), problems: at < 0 ? ['Bani not found by this name'] : at > 2 ? ['below the three names Search shows'] : [] });
  }
  // ---- 7. Ang numbers -----------------------------------------------------------------------
  for (const [query, want] of [['ang 917', 917], ['੯੧੭', 917], ['ਅੰਗ ੯੧੭', 917], ['1', 1], ['1430', 1430], ['0', 0], ['1431', 0], ['ang 0', 0]]) {
    const got = angNumber(query);
    const problems = got === want ? [] : [`gave ${got}`];
    if (!want && !badAng(query)) problems.push('an Ang outside 1 to 1430 is not answered as such');
    if (want && !db.prepare("SELECT 1 FROM canonical_line WHERE source_work_id='source:G' AND ang=? LIMIT 1").get(want)) problems.push('that Ang holds no lines');
    record({ group: 'Ang', query, expectedIds: want ? `Ang ${want}` : 'no Ang; "Ang 1 to 1430"', actualIds: got ? `Ang ${got}` : badAng(query) ? 'no Ang; "Ang 1 to 1430"' : 'no Ang', problems });
  }
  // ---- 8. Repeat places are folded, never lost ----------------------------------------------
  for (const text of ['ਤੂ ਸਦਾ ਸਲਾਮਤਿ ਨਿਰੰਕਾਰ ॥੧੬॥', 'ੴ ਸਤਿਗੁਰ ਪ੍ਰਸਾਦਿ ॥']) {
    const key = foldKey(text);
    const expected = searchable.filter(row => foldKey(row.gurmukhi) === key);
    const query = ownInitials(text);
    const all = await gateway.searchCorpus(query, undefined, 100000);
    const row = lines(all).find(found => foldKey(found.gurmukhi) === key);
    const got = row ? [row.lineId, ...(row.places ?? []).map(place => place.lineId)] : [];
    const problems = got.length === expected.length && expected.every(want => got.includes(want.id)) ? [] : [`${got.length} places kept of ${expected.length}`];
    if (lines(all).filter(found => foldKey(found.gurmukhi) === key).length > 1) problems.push('the same words are listed more than once');
    record({ group: 'Repeat places', query, note: text, expectedIds: `${expected.length} places`, actualIds: `${got.length} places under ${row?.lineId ?? 'none'}`, hits: String(all.total), problems });
  }
  // ---- 9. The two Vaar works stay apart; editors' titles are never results -------------------
  for (const [work, label] of [['contributor:banidb:22', "Bhai Gurdas Ji's Vaars"], ['contributor:banidb:49', "Bhai Gurdas Singh Ji's Vaar"]]) {
    const line = searchable.find(row => row.work === work && row.own.length >= 5 && searchable.filter(other => other.own.startsWith(row.own)).length === 1);
    const query = line.own;
    const { response, cold, warm } = await timed(query);
    const found = lines(response);
    const problems = found[0]?.lineId === line.id ? [] : ['not first'];
    const detail = found[0] ? rows.find(row => row.id === found[0].lineId) : null;
    if (detail && detail.contributorId !== work) problems.push('opens under the other work');
    record({ group: 'Vaar', query, note: label, expectedIds: line.id, actualIds: found.slice(0, 3).map(row => row.lineId).join(' '), rank: found[0]?.lineId === line.id ? '1' : 'absent', hits: String(response.total), cutOff: String(Boolean(response.cutOff)), cold, warm, problems });
  }
  {
    const editorial = rows.filter(row => row.provisional === 'editorial');
    const title = rows.filter(row => ['heading', 'label'].includes(roleOf.get(row.id)));
    const problems = [];
    for (const query of ['ਪਮ', 'ਪਜ', 'pauri', 'ਆਮ', 'ਮ', 'aasaa mahalaa', 'god']) {
      const all = lettersTyped(query) < 2 ? { results: [] } : await gateway.searchCorpus(query, undefined, 100000);
      const ids = new Set(all.results.flatMap(row => [row.lineId, ...(row.places ?? []).map(place => place.lineId)]));
      const leaked = [...editorial, ...title].filter(row => ids.has(row.id));
      if (leaked.length) problems.push(`${query}: ${leaked.length} title lines returned, e.g. ${leaked[0].id}`);
    }
    record({ group: 'Titles', query: 'ਪਮ, ਪਜ, pauri, ਆਮ, aasaa mahalaa, god', note: `${editorial.length} editors' titles and ${title.length} scriptural titles must never be results`, expectedIds: 'none', actualIds: problems.length ? 'some' : 'none', problems });
  }
  close();
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? resolve(here, '../../working/preview3/search'));
  mkdirSync(out, { recursive: true });
  const results = await runSuite();
  const head = ['Group', 'Query', 'Note', 'Expected (independent)', 'Actual', 'Rank', 'Hits', 'Cut-off', 'First run ms', 'Second run ms', 'Result', 'Problems'];
  const body = results.map(row => [row.group, row.query, row.note, row.expectedIds, row.actualIds, row.rank, row.hits, row.cutOff, row.cold, row.warm, row.pass ? 'pass' : 'FAIL', row.problems.join('; ')].map(cell => String(cell ?? '').replace(/[\t\n]/gu, ' ')).join('\t'));
  writeFileSync(resolve(out, 'query-suite.tsv'), [head.join('\t'), ...body].join('\n') + '\n');
  const failed = results.filter(row => !row.pass);
  console.log(`${results.length} queries, ${results.length - failed.length} pass, ${failed.length} fail`);
  for (const row of failed) console.log(`FAIL  ${row.group} · ${row.query} · ${row.problems.join('; ')}`);
  process.exitCode = failed.length ? 1 : 0;
}
