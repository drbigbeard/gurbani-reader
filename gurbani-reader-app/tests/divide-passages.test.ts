// How TGGSP passage translations are divided line by line (scripts/divide-passages.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { englishMarks, gurbaniMarks, isHeadingLine, isHeadingSentence, planPassage } from '../scripts/divide-passages.mjs';

const lines = (...gurmukhi: string[]) => gurmukhi.map((text, index) => ({ id: `l${index}`, gurmukhi: text, hint: '' }));
const headings = new Map([['ਮਃ ੧ ॥', 'First Embodiment.']]);

test('verse numbers and rahau are read the same way on both sides', () => {
  assert.equal(gurbaniMarks('ਜੋ ਮਰਿ ਜੰਮੇ ਸੁ ਕਚੁ ਨਿਕਚੁ ॥੧॥'), '1');
  assert.equal(gurbaniMarks('ਜਿਨਿ ਕੀਤਾ ਤਿਸੈ ਨ ਜਾਣਈ ॥੧॥ ਰਹਾਉ ॥'), '1r');
  assert.equal(gurbaniMarks('ਨਾਨਕ ਸਚੁ ਧਿਆਇਨਿ ਸਚੁ ॥'), '');
  assert.equal(englishMarks('that (person remains) unripe.1.'), '1');
  assert.equal(englishMarks('(they) do not know the One.1. rahau.'), '1r');
});

test('heading lines and heading sentences are recognised, ordinary ones are not', () => {
  assert.ok(isHeadingLine('ਮਹਲਾ ੨ ॥'));
  assert.ok(isHeadingLine('ਸਲੋਕੁ ॥'));
  assert.ok(isHeadingLine('ੴ ਸਤਿਗੁਰ ਪ੍ਰਸਾਦਿ ॥'));
  assert.ok(!isHeadingLine('ਸਚੇ ਤੇਰੇ ਖੰਡ ਸਚੇ ਬ੍ਰਹਮੰਡ ॥'));
  assert.ok(isHeadingSentence('(Raag) Sorath, Ninth Embodiment.'));
  assert.ok(isHeadingSentence('Pauri.'));
  assert.ok(!isHeadingSentence('the Embodiment of light, of incomparable essence.'));
});

test('one English line per Gurbani line, confirmed by the verse number', () => {
  const plan = planPassage(lines('ਮਃ ੧ ॥', 'ਵਡੀ ਵਡਿਆਈ ਜਾ ਵਡਾ ਨਾਉ ॥', 'ਕੀਤਾ ਕਰਣਾ ਸਰਬ ਰਜਾਇ ॥੨॥'),
    ['First Embodiment.', 'Great is the glory, whose Naam is great.', 'All is in the Will.2.'], headings)!;
  assert.equal(plan.basis, 'confirmed');
  assert.deepEqual(plan.rows.map(row => row.origin), ['owner-heading', 'provider-line', 'provider-line']);
  assert.equal(plan.rows[1].english, 'Great is the glory, whose Naam is great.');
});

test('a heading sentence never slides onto the first verse line', () => {
  // TGGSP gives no sentence for the heading here: the count still matches the body lines.
  const plan = planPassage(lines('ਮਃ ੧ ॥', 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', 'ਦੂਜੀ ਪੰਕਤੀ ॥੧॥'), ['First line.', 'Second line.1.'], headings)!;
  assert.equal(plan.rows[0].english, 'First Embodiment.');
  assert.equal(plan.rows[1].english, 'First line.');
  assert.equal(plan.rows[2].english, 'Second line.1.');
});

test('a sentence that covers two lines is shown once, on the second', () => {
  const plan = planPassage(lines('ਜੇ ਸਉ ਚੰਦਾ ਉਗਵਹਿ ਸੂਰਜ ਚੜਹਿ ਹਜਾਰ ॥', 'ਏਤੇ ਚਾਨਣ ਹੋਦਿਆਂ ਗੁਰ ਬਿਨੁ ਘੋਰ ਅੰਧਾਰ ॥੨॥', 'ਨਾਨਕ ਗੁਰੂ ਨ ਚੇਤਨੀ ਮਨਿ ਆਪਣੈ ਸੁਚੇਤ ॥੩॥'),
    ['If hundreds of moons arise and thousands of suns ascend, even then without the Guru there is extreme darkness.2.', 'Nanak! Those who do not remember the Guru.3.'], headings)!;
  assert.equal(plan.basis, 'proposed-pairing');
  assert.deepEqual(plan.rows.map(row => [row.origin, row.size, row.anchor]), [['covered', 2, 'l1'], ['proposed', 2, 'l1'], ['proposed', 1, 'l2']]);
  assert.equal(plan.rows[0].english, '');
});

test('verse numbers that cannot be reconciled leave the passage whole', () => {
  assert.equal(planPassage(lines('ਪਹਿਲੀ ॥੧॥', 'ਦੂਜੀ ॥੨॥'), ['Second.2.', 'First.1.'], headings), null);
});
