import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildGurmukhiFtsQuery,
  buildRomanFtsQuery,
  excerptAround,
  foldCarrierVowels,
  gurmukhiInitialFamily,
  gurmukhiInitialGlob,
  normalizeGurmukhi,
} from '../src/lib/search-core.ts';

test('carrier + vowel sign folds to the independent vowel the corpus stores', () => {
  assert.equal(foldCarrierVowels('ੲਿਕ'), 'ਇਕ');
  assert.equal(foldCarrierVowels('ਅਾਪੇ'), 'ਆਪੇ');
  assert.equal(foldCarrierVowels('ੳੁਦਮ'), 'ਉਦਮ');
  assert.equal(foldCarrierVowels('ੳੋਅੰਕਾਰ'), 'ਓਅੰਕਾਰ');
  assert.equal(normalizeGurmukhi('ੲੇਕ ਅੈਸਾ ਅੌਰ ੲੀ ੳੂ'), 'ਏਕ ਐਸਾ ਔਰ ਈ ਊ');
});

test('folding leaves correctly typed and unrelated text untouched', () => {
  for (const text of ['ਇਕ ਓਅੰਕਾਰ', 'ਸਤਿ ਨਾਮੁ ਕਰਤਾ ਪੁਰਖੁ', 'ਅ', 'ੳ ਅ ੲ', 'ਕਾ ਕਿ ਕੀ'])
    assert.equal(foldCarrierVowels(text), text);
});

test('first-letter search widens each vowel to its family', () => {
  assert.equal(gurmukhiInitialFamily('ਇਹਬਆਉ'), 'ੲਹਬਅੳ');
  assert.equal(gurmukhiInitialGlob('ੲਹਬ'), '[ੲਇਈਏ]ਹਬ');
  assert.equal(gurmukhiInitialGlob('ਆਬ'), '[ਅਆਐਔ]ਬ');
  assert.equal(gurmukhiInitialGlob('ਸ*ਹ['), 'ਸਹ', 'GLOB wildcards are never passed through');
});

test('queries with nothing searchable produce an empty FTS query, not a syntax error', () => {
  for (const query of ['123', '!!!', '   ', 'नमस्ते', '٣٤'])
    assert.equal(buildRomanFtsQuery(query), '');
  assert.equal(buildGurmukhiFtsQuery('॥ । ,'), '');
  assert.notEqual(buildRomanFtsQuery('satnam'), '');
});

test('passage excerpts stay short, keep the match and cut on word boundaries', () => {
  const passage = `${'alpha '.repeat(120)}the Creative Being is here ${'omega '.repeat(120)}`;
  const excerpt = excerptAround(passage, 'creative');
  assert.ok(excerpt.length < 340, `excerpt was ${excerpt.length} characters`);
  assert.match(excerpt, /Creative Being/);
  assert.ok(excerpt.startsWith('… ') && excerpt.endsWith(' …'));
  assert.ok(!/\Salpha|omeg\s…$/u.test(excerpt));
  assert.equal(excerptAround('A short line.', 'short'), 'A short line.');
});

test('heard text matches Gurbani spelling when only sound-alike letters differ', async () => {
  const { soundGurmukhi, soundVariants, scoreSearchCandidate, buildGurmukhiFtsQuery } = await import('../src/lib/search-core.ts');
  // What the owner's phone wrote, against the line as it is written (Ang 878).
  const heard = 'ਦੇ ਭਗਤ ਪੂਰਨ ਅਬਿਨਾਸੀ ਹੋ ਤੁਝ ਕੋ ਬਲਹਾਰਿਆ';
  const line = 'ਦੇਹਿ ਭਗਤਿ ਪੂਰਨ ਅਵਿਨਾਸੀ ਹਉ ਤੁਝ ਕਉ ਬਲਿਹਾਰਿਆ ॥੧॥ ਰਹਾਉ ॥';
  assert.ok(soundGurmukhi(line).startsWith(soundGurmukhi(heard)));
  assert.ok(scoreSearchCandidate(heard, line, '', true).score >= 860);
  assert.ok(scoreSearchCandidate(heard, line, '', true).score > scoreSearchCandidate(heard, line, '').score);
  assert.deepEqual(soundVariants('ਅਬਿਨਾਸੀ').sort(), ['ਅਬਣਸ', 'ਅਬਨਸ', 'ਅਵਣਸ', 'ਅਵਨਸ'].sort());
  assert.ok(buildGurmukhiFtsQuery('ਅਬਿਨਾਸੀ', false, true).includes('gurmukhi_loose:"ਅਵਨਸ"*'));
  // Typed search is unchanged.
  assert.ok(!buildGurmukhiFtsQuery('ਅਬਿਨਾਸੀ').includes('ਅਵਨਸ'));
});
