// The owner's rulings for the December 2026 redesign: how Banis and contributors are named,
// grouped and ordered, where a word is counted, and how a heard line is judged.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { DECISIVE_SCORE, heardVerdict, locateLine, wordsHeardIn, type HeardCandidate } from '../src/lib/heard-match.ts';
import { buildRomanFtsQuery } from '../src/lib/search-core.ts';
import { wordScopeSql } from '../src/lib/word-scope.ts';
import { baniName, buildBaniEntries, contributorSource, orderContributors, orderSanskar, splitRaags } from '../src/ui/rules.ts';

const bani = (token: string, transliteration: string, sourceWorkId = 'source:G', id = `bani:banidb:${token}`) =>
  ({ id, token, sourceWorkId, gurmukhi: `ਗ ${token}`, transliteration, verseCount: 10, attributionLabel: '' });
const collection = (code: string, titleEn: string, collectionType: 'composition' | 'ceremonial' = 'composition') =>
  ({ code, titleEn, titlePa: `ਪ ${code}`, collectionType, collectionOrder: 1, sectionCount: 1, translatedLineCount: 5 });

test('Banis carry their common names; BaniDB Raag entries are named as Bhagat Bani, Vaars are not', () => {
  assert.equal(baniName({ token: 'japji', transliteration: 'japujee saahib' }), 'Jap Ji Sahib');
  assert.equal(baniName({ token: 'benti-chaupai', transliteration: 'benatee chauapiee saahib' }), 'Chaupai Sahib');
  assert.equal(baniName({ token: 'gauri', transliteration: 'raag gauRee' }), 'Bhagat Bani · Raag Gauree');
  assert.equal(baniName({ token: 'gujrikivaarm5', transliteration: 'raag goojaree vaar mahalaa panjavaa' }), 'Raag Goojaree Vaar Mahala 5');
  assert.equal(baniName({ token: 'x', transliteration: "bilaaval kee vaar mahalaa chauthhaa" }), 'Bilaaval Kee Vaar Mahala 4');
});

test('the fifteen "Bani Mahala 9 - Raag" compositions become one entry that opens to the fifteen', () => {
  const collections = [
    ...['Gauri', 'Asa', 'Sorath'].map(raag => collection(`M9${raag}`, `Bani Mahala 9 - Raag ${raag}`)),
    collection('JJS', 'Japji Sahib'),
    collection('BBB', 'Bani Bhagat Beni Ji'),
    collection('BANC', 'Birth and Naming Ceremony', 'ceremonial'),
  ];
  const { list, mahala9 } = buildBaniEntries([bani('japji', 'japujee saahib'), bani('jaap', 'jaap saahib', 'source:D')], collections);
  assert.equal(mahala9.length, 3);
  assert.deepEqual(mahala9.map(row => row.name), ['Raag Gauri', 'Raag Asa', 'Raag Sorath']);
  const entry = list.filter(row => row.id === 'mahala9');
  assert.equal(entry.length, 1);
  assert.equal(entry[0].name, 'Bani Mahala 9');
  assert.equal(entry[0].detail, '3 Raags');
  assert.ok(!list.some(row => row.name.startsWith('Bani Mahala 9 - ')), 'no separate Mahala 9 Raag entries in the list');
  // The Project's Japji is the same Bani as the one already listed, so it is not listed twice.
  assert.equal(list.filter(row => /jap ?ji/iu.test(row.name)).length, 1);
  // Only Banis: ceremonial readings are kept out of the Bani list.
  assert.ok(!list.some(row => row.id === 'tggsp:collection:BANC'));
  assert.equal(list.find(row => row.id === 'tggsp:collection:BBB')?.group, 'bhagat');
  // A Nitnem Bani from the Dasam Granth is in Nitnem and is also shown under Dasam Banis.
  const jaap = list.find(row => row.name === 'Jaap Sahib');
  assert.equal(jaap?.group, 'nitnem');
  assert.equal(jaap?.dasam, true);
});

test('Sanskar readings come in the order of a life', () => {
  const rows = orderSanskar([collection('ASFC', 'Last rites', 'ceremonial'), collection('BANC', 'Birth', 'ceremonial'), collection('JJS', 'Japji'), collection('AnandSanskar', 'Anand', 'ceremonial'), collection('IntCer', 'Initiation', 'ceremonial')]);
  assert.deepEqual(rows.map(row => row.code), ['BANC', 'IntCer', 'AnandSanskar', 'ASFC']);
});

test('Gurus are in order of Guruship; every other group has the largest contribution first', () => {
  const person = (id: string, name: string, type: string, lineCount: number) => ({ id, name, type, unitCount: 1, lineCount });
  const grouped = orderContributors([
    person('contributor:banidb:5', 'Guru Arjan Dev Ji', 'Guru', 22574),
    person('contributor:banidb:D:47', 'Guru Gobind Singh Ji', 'Guru', 1053),
    person('contributor:banidb:1', 'Guru Nanak Dev Ji', 'Guru', 11300),
    person('contributor:banidb:6', 'Guru Tegh Bahaadur Ji', 'Guru', 513),
    person('contributor:banidb:2', 'Guru Angad Dev Ji', 'Guru', 411),
    person('contributor:banidb:3', 'Guru Amar Daas Ji', 'Guru', 9631),
    person('contributor:banidb:4', 'Guru Raam Daas Ji', 'Guru', 5199),
    person('contributor:banidb:20', 'Bhagat Naam Dev Ji', 'Bhagat', 699),
    person('contributor:banidb:21', 'Bhagat Kabeer Ji', 'Bhagat', 3057),
    person('contributor:banidb:30', 'Bhatt Nal', 'Bhatt', 62),
    person('contributor:banidb:31', 'Bhatt Kal', 'Bhatt', 166),
    person('contributor:banidb:40', 'Bhai Mardana', 'Gursikh', 18),
    person('contributor:banidb:131', 'Bhatt Sathaa & Balvand', 'bhatt', 8),
    person('contributor:banidb:132', 'Bhatt (Baba) Sundar', 'bhatt', 6),
    person('contributor:combined:bhai-gurdas', 'Bhai Gurdas Ji', 'Gursikh', 7735),
  ]);
  assert.deepEqual(grouped.guru.map(row => row.name), [
    'Guru Nanak Dev Ji', 'Guru Angad Dev Ji', 'Guru Amar Daas Ji', 'Guru Raam Daas Ji', 'Guru Arjan Dev Ji', 'Guru Tegh Bahaadur Ji', 'Guru Gobind Singh Ji',
  ]);
  assert.deepEqual(grouped.bhagat.map(row => row.name), ['Bhagat Kabeer Ji', 'Bhagat Naam Dev Ji']);
  assert.deepEqual(grouped.bhatt.map(row => row.name), ['Bhatt Kal', 'Bhatt Nal']);
  assert.deepEqual(grouped.gursikh.map(row => row.name), ['Bhai Gurdas Ji', 'Bhai Mardana', 'Bhatt Sathaa & Balvand', 'Bhatt (Baba) Sundar']);
  assert.equal(contributorSource('contributor:combined:bhai-gurdas'), 'source:B');
  assert.equal(contributorSource('contributor:banidb:D:47'), 'source:D');
  assert.equal(contributorSource('contributor:banidb:1'), 'source:G');
});

test('Raags are listed in the order of Guru Granth Sahib, with the other headings after', () => {
  const raag = (name: string) => ({ id: name, name, unitCount: 1, lineCount: 1 });
  const { principal, other } = splitRaags([raag('Raag Aasaa'), raag('Jap'), raag('Siree Raag'), raag('No Raag'), raag('Raag Jaijaavantee'), raag('Raag Maajh')]);
  assert.deepEqual(principal.map(row => row.name), ['Siree Raag', 'Raag Maajh', 'Raag Aasaa', 'Raag Jaijaavantee']);
  assert.deepEqual(other.map(row => row.name), ['Jap']);
});

test('a word can be counted in everything, one source, or one Bani', () => {
  assert.deepEqual(wordScopeSql({}), { clause: '', params: [] });
  assert.deepEqual(wordScopeSql({ sourceWorkId: 'all' }), { clause: '', params: [] });
  assert.deepEqual(wordScopeSql({ sourceWorkId: 'source:D' }).params, ['source:D']);
  assert.match(wordScopeSql({ baniId: 'bani:banidb:2' }).clause, /bani_line_crosswalk/u);
  assert.deepEqual(wordScopeSql({ baniId: 'bani:banidb:2', sourceWorkId: 'source:G' }).params, ['bani:banidb:2']);
  const project = wordScopeSql({ baniId: 'tggsp:collection:JJS' });
  assert.match(project.clause, /tggsp_line_member/u);
  assert.deepEqual(project.params, ['JJS']);
});

const database = process.env.GURBANI_DB;
test('word counts narrow from everything to a source to a Bani', { skip: !database || !existsSync(database) }, () => {
  const db = new DatabaseSync(database!, { readOnly: true });
  const count = (scope: Parameters<typeof wordScopeSql>[0]) => {
    const where = wordScopeSql(scope);
    const row = db.prepare(
      `SELECT COUNT(*) AS n FROM token_occurrence t WHERE t.token_class = 'lexical_gurmukhi' AND t.comparison_form = ? ${where.clause}`,
    ).get('ਨਾਮੁ', ...(where.params as string[])) as { n: number };
    return row.n;
  };
  const all = count({});
  const granth = count({ sourceWorkId: 'source:G' });
  const japji = count({ baniId: 'bani:banidb:2' });
  assert.ok(all > granth && granth > japji && japji > 0, `everything ${all} > Guru Granth Sahib ${granth} > Jap Ji Sahib ${japji} > 0`);
  assert.equal(all, granth + count({ sourceWorkId: 'source:B' }) + count({ sourceWorkId: 'source:D' }));
  db.close();
});

const candidate = (textUnitId: string, gurmukhi: string, searchScore: number, windows = 1, windowsSearched = 1): HeardCandidate<{ textUnitId: string; gurmukhi: string; searchScore: number }> =>
  ({ textUnitId, best: { textUnitId, gurmukhi, searchScore }, windows, windowsSearched, score: searchScore } as never);

test('a spoken line found whole, with no equal rival, is a strong match', () => {
  const line = candidate('a', 'ਲਖ ਖੁਸੀਆ ਪਾਤਿਸਾਹੀਆ ਜੇ ਸਤਿਗੁਰੁ ਨਦਰਿ ਕਰੇਇ ॥', DECISIVE_SCORE + 40);
  const weaker = candidate('b', 'ਲਾਖ ਕੋਟ ਖੁਸੀਆ ਰੰਗ ਰਾਵੈ ॥', DECISIVE_SCORE - 60);
  assert.equal(heardVerdict([line, weaker], 5), 'strong');
  // Too few words to be sure of.
  assert.notEqual(heardVerdict([line, weaker], 3), 'strong');
  // A rival that matches just as well: the reader chooses.
  assert.notEqual(heardVerdict([line, candidate('c', 'ਹੋਰ ਪੰਕਤੀ ॥', DECISIVE_SCORE + 10)], 5), 'strong');
  // The same line standing in two places is not a rival to itself.
  assert.equal(heardVerdict([line, candidate('d', 'ਲਖ ਖੁਸੀਆ ਪਾਤਿਸਾਹੀਆ ਜੇ ਸਤਿਗੁਰੁ ਨਦਰਿ ਕਰੇਇ ॥੧॥', DECISIVE_SCORE + 40)], 5), 'strong');
  assert.equal(heardVerdict([], 5), 'nothing');
});

test('words heard are counted once however often they were sung', () => {
  assert.equal(wordsHeardIn(['ਹਰਿ ਕਾ ਨਾਮੁ ਹਰਿ ਕਾ ਨਾਮੁ ਧਿਆਈਐ']), 4);
  assert.equal(wordsHeardIn([]), 0);
});

test('find the line again picks the line that was heard, or nothing', () => {
  const lines = [
    { id: '1', text: 'ਸਿਰੀਰਾਗੁ ਮਹਲਾ ੫' },
    { id: '2', text: 'ਲਖ ਖੁਸੀਆ ਪਾਤਿਸਾਹੀਆ ਜੇ ਸਤਿਗੁਰੁ ਨਦਰਿ ਕਰੇਇ' },
    { id: '3', text: 'ਨਿਮਖ ਏਕ ਹਰਿ ਨਾਮੁ ਦੇਇ ਮੇਰਾ ਮਨੁ ਤਨੁ ਸੀਤਲੁ ਹੋਇ' },
  ];
  const score = (query: string, line: { text: string }) => {
    const words = query.split(' ');
    return 1000 * words.filter(word => line.text.includes(word)).length / words.length;
  };
  assert.equal(locateLine(['ਨਿਮਖ ਏਕ ਹਰਿ ਨਾਮੁ ਦੇਇ'], lines, score)?.id, '3');
  assert.equal(locateLine(['ਕੁਝ ਹੋਰ ਬੋਲ ਰਿਹਾ ਹੈ'], lines, score), null);
  assert.equal(locateLine([], lines, score), null);
});

test('a typed word with a closing nasal is also looked for without it', () => {
  const query = buildRomanFtsQuery('khushian');
  assert.match(query, /roman_phonetic:"kusian"\*/u);
  assert.match(query, /roman_phonetic:"kusi"\*/u);
  // Short words and words that do not end in a vowel and n are left as they are.
  assert.doesNotMatch(buildRomanFtsQuery('man'), /roman_phonetic:"m"\*/u);
});
