// Preview 3: the repeatable Search query suite (scripts/search-suite.mjs) must pass in full.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSuite } from '../scripts/search-suite.mjs';
import { BANI_ALIASES, matchesBani, angNumber, type BaniEntry } from '../src/ui/rules.ts';
import { lettersTyped, badAng } from '../src/ui/rules.ts';

test('every query in the suite gives what the text itself says it should', async () => {
  const results = await runSuite();
  assert.ok(results.length >= 58);
  assert.deepEqual(results.filter(row => !row.pass).map(row => `${row.group} · ${row.query} · ${row.problems.join('; ')}`), []);
});

test('one Bani name rule: shown name, older spelling, well-known names and Gurmukhi', () => {
  const sohila: BaniEntry = { id: 'x', gurmukhi: 'ਸੋਹਿਲਾ ਸਾਹਿਬ', name: 'Sohila Sahib', detail: '', group: 'nitnem', dasam: false, order: 0, aliases: ['sohilaa saahib', 'kirtan-sohila', ...BANI_ALIASES['kirtan-sohila']] };
  for (const typed of ['sohila', 'Kirtan Sohila', 'keertan sohilaa', 'ਸੋਹਿਲਾ', 'ਸੋਹਲਾ'.slice(0, 2), 'SOHILA SAHIB']) assert.equal(matchesBani(sohila, typed), true, typed);
  const prabhati: BaniEntry = { ...sohila, gurmukhi: 'ਰਾਗੁ ਪ੍ਰਭਾਤੀ', name: 'Bhagat Bani · Raag Prabhaatee', aliases: [] };
  assert.equal(matchesBani(prabhati, 'ਗਪ'), false, 'first letters are not a Bani name');
  assert.equal(matchesBani(prabhati, 'ਪ੍ਰਭਾਤੀ'), true);
  for (const typed of ['rehras', 'ਜਪੁ', 'sohilax']) assert.equal(matchesBani(sohila, typed), false, typed);
  assert.equal(matchesBani(sohila, ''), true);
});

test('Ang numbers in either script, and none outside 1 to 1430', () => {
  assert.deepEqual(['ang 917', '੯੧੭', 'ਅੰਗ ੯੧੭', '1', '1430', '0', '1431'].map(angNumber), [917, 917, 917, 1, 1430, 0, 0]);
});

test('when a search runs: two letters, vowel signs not counted, ੴ on its own, never an Ang out of range', () => {
  assert.deepEqual(['ਗ', 'ਗੁ', 'ਗੁਰ', 'ੴ', 'ha', ' h '].map(lettersTyped), [1, 1, 2, 2, 2, 1]);
  assert.deepEqual(['0', '1431', 'ang 0', '917', 'har', '੧੪੩੧'].map(badAng), [true, true, true, false, false, true]);
});
