import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collapseRepeats, heardConfidence, heardQueries, heardWindows, heardWords, identifyHeard, rankHeard } from '../src/lib/heard-match.ts';

test('punctuation, dandas and numbers are not words', () => {
  assert.deepEqual(heardWords('ਨਾਨਕ ਨਾਮੁ ਚੜ੍ਹਦੀ ਕਲਾ ॥੧॥ ਰਹਾਉ, ok.'), ['ਨਾਨਕ', 'ਨਾਮੁ', 'ਚੜ੍ਹਦੀ', 'ਕਲਾ', 'ਰਹਾਉ', 'ok']);
});

test('a phrase sung twice is searched once', () => {
  assert.deepEqual(collapseRepeats('a b c a b c d e'.split(' ')), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(collapseRepeats('a a a b'.split(' ')), ['a', 'b']);
  assert.deepEqual(collapseRepeats('a b c d'.split(' ')), ['a', 'b', 'c', 'd']);
});

test('a short phrase is searched whole', () => {
  assert.deepEqual(heardWindows('one two three four five'), ['one two three four five']);
  assert.deepEqual(heardWindows('  '), []);
});

const letters = 'abcdefghijklmnopqrstuvwxyz';
const word = (index: number) => `w${letters[Math.floor(index / 26)]}${letters[index % 26]}`;
const phrase = (count: number) => Array.from({ length: count }, (_, index) => word(index)).join(' ');

test('a long transcript is cut into overlapping windows that reach the end', () => {
  const windows = heardWindows(phrase(9));
  assert.equal(windows[0], phrase(9));
  assert.ok(windows.includes('waa wab wac wad'));
  assert.ok(windows.includes('wac wad wae waf'));
  assert.ok(windows.includes('waf wag wah wai'), 'the last words are covered');
});

test('the number of searches is bounded for a very long transcript', () => {
  const long = phrase(60);
  const windows = heardWindows(long, { max: 7 });
  assert.ok(windows.length <= 7);
  assert.ok(windows.at(-1)!.endsWith(word(59)));
  assert.ok(heardQueries([long, long.replace('wad ', 'xxd ')], 10).length <= 10);
});

test('agreement between windows outranks one strong match', () => {
  const row = (unit: string, score: number, line = `${unit}-line`) =>
    ({ resultType: 'sabad', textUnitId: unit, lineId: line, searchScore: score });
  const ranked = rankHeard([
    [row('common', 1000), row('right', 900)],
    [row('right', 880)],
    [row('right', 940, 'right-best')],
    [],
  ]);
  assert.equal(ranked[0].textUnitId, 'right');
  assert.equal(ranked[0].windows, 3);
  assert.equal(ranked[0].best.lineId, 'right-best');
  assert.equal(ranked[0].windowsSearched, 4);
  assert.equal(heardConfidence(ranked[0], ranked[1]), 'strong');
  assert.equal(heardConfidence(ranked[1]), 'possible');
});

test('non-Shabad results are ignored', () => {
  assert.deepEqual(rankHeard([[{ resultType: 'bani', textUnitId: 'x', searchScore: 999 }]]), []);
});

test('a phrase found whole is answered with one search; otherwise the windows are searched', async () => {
  const hit = { resultType: 'sabad', textUnitId: 'u1', lineId: 'l1', searchScore: 940 };
  const weak = { resultType: 'sabad', textUnitId: 'u2', lineId: 'l2', searchScore: 700 };
  const asked: string[] = [];
  const direct = await identifyHeard([phrase(9)], async query => { asked.push(query); return [hit]; });
  assert.equal(asked.length, 1);
  assert.equal(direct[0].textUnitId, 'u1');

  asked.length = 0;
  const windowed = await identifyHeard([phrase(9)], async query => { asked.push(query); return query === phrase(9) ? [] : [weak]; });
  assert.ok(asked.length > 1);
  assert.equal(windowed[0].textUnitId, 'u2');
  assert.ok(windowed[0].windows >= 2);
});

test('a long listen is searched in windows from end to end, never as one impossible phrase', () => {
  // Found on the owner's phone: 34 words heard in 30 seconds, five alternatives, nothing shown.
  const long = phrase(34);
  const alternatives = [long, long.replace('wab', 'wzz'), long.replace('wac', 'wzy'), long.replace('wad', 'wzx'), long.replace('wae', 'wzw')];
  const queries = heardQueries(alternatives);
  assert.ok(queries.every(query => query.split(' ').length <= 4), 'no whole-passage searches');
  assert.ok(queries.length <= 16);
  for (const expected of ['waa wab wac wad', 'wam wan wao wap', 'wbe wbf wbg wbh'])
    assert.ok(queries.includes(expected), `covers ${expected}`);
});

test('a single spoken line of up to twelve words is still tried whole first', () => {
  assert.equal(heardQueries([phrase(10)])[0], phrase(10));
  assert.notEqual(heardQueries([phrase(13)])[0], phrase(13));
});
