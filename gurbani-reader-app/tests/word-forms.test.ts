import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relatedFormKey, relatedHeadwords } from '../src/lib/word-forms.ts';

test('related forms share a key: the word without its closing aunkar or sihari', () => {
  assert.equal(relatedFormKey('ਨਾਮੁ'), 'ਨਾਮ');
  assert.equal(relatedFormKey('ਨਾਮਿ'), 'ਨਾਮ');
  assert.equal(relatedFormKey('ਨਾਮ'), 'ਨਾਮ');
  // Other endings are different words, and very short words are left whole.
  assert.equal(relatedFormKey('ਨਾਮਾ'), 'ਨਾਮਾ');
  assert.equal(relatedFormKey('ਤੁ'), 'ਤੁ');
  assert.equal(relatedFormKey('ਤਿ'), 'ਤਿ');
});

test('an exact dictionary entry is always used before a related one', () => {
  const find = relatedHeadwords([
    { headword: 'ਨਾਮੁ', uses: 900 },
    { headword: 'ਨਾਮ', uses: 300 },
    { headword: 'ਪ੍ਰਭ', uses: 50 },
  ]);
  assert.equal(find('ਨਾਮ'), 'ਨਾਮ');
  assert.equal(find('ਨਾਮੁ'), 'ਨਾਮੁ');
  // No entry for this spelling: the most used related form is offered.
  assert.equal(find('ਨਾਮਿ'), 'ਨਾਮੁ');
  assert.equal(find('ਪ੍ਰਭਿ'), 'ਪ੍ਰਭ');
  assert.equal(find('ਪ੍ਰਭੁ'), 'ਪ੍ਰਭ');
});

test('a word with no related entry gets none, never a guess', () => {
  const find = relatedHeadwords([{ headword: 'ਨਾਮ', uses: 1 }]);
  assert.equal(find('ਹਰਿ'), null);
  assert.equal(find('ਨਾਮਾ'), null);
});
