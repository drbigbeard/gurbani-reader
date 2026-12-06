import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translationPlan } from '../src/lib/translation-plan.ts';

const tggsp = (language = 'both') => ({ translationSource: 'tggsp', tggspLanguage: language });
const onScreen = (...ids: string[]) => new Set(ids);

test('BaniDB or off is honoured as chosen', () => {
  const line = { id: 'a', tggspTranslation: 'T', bdbTranslation: 'B' };
  assert.deepEqual(translationPlan(line, { translationSource: 'banidb', tggspLanguage: 'both' }, onScreen('a')), { tggspChosen: false, tggspHere: false, baniDb: true });
  assert.deepEqual(translationPlan(line, { translationSource: 'off', tggspLanguage: 'both' }, onScreen('a')), { tggspChosen: false, tggspHere: false, baniDb: false });
});

test('a line with its own TGGSP English shows TGGSP and not BaniDB', () => {
  const plan = translationPlan({ id: 'a', tggspTranslation: 'T', tggspTranslationScope: 'line', bdbTranslation: 'B' }, tggsp(), onScreen('a'));
  assert.deepEqual(plan, { tggspChosen: true, tggspHere: true, baniDb: false });
});

test('a passage translation is drawn once, on its last line', () => {
  const member = { id: 'a', tggspTranslation: 'P', tggspTranslationScope: 'passage' as const, tggspPassageAnchorId: 'c', bdbTranslation: 'B' };
  assert.deepEqual(translationPlan(member, tggsp(), onScreen('a', 'b', 'c')), { tggspChosen: true, tggspHere: false, baniDb: false });
  assert.deepEqual(translationPlan({ ...member, id: 'c' }, tggsp(), onScreen('a', 'b', 'c')), { tggspChosen: true, tggspHere: true, baniDb: false });
});

test('a passage whose last line is on another Ang falls back to BaniDB (P-02)', () => {
  const member = { id: 'a', tggspTranslation: 'P', tggspTranslationScope: 'passage' as const, tggspPassageAnchorId: 'z', bdbTranslation: 'B' };
  assert.equal(translationPlan(member, tggsp(), onScreen('a', 'b')).baniDb, true);
});

test('Panjabi-only TGGSP text: BaniDB supplies the English on every line (Jap Ji Sahib)', () => {
  const member = { id: 'a', tggspTranslationPa: 'ਪ', tggspTranslationScope: 'passage' as const, tggspPassageAnchorId: 'c', bdbTranslation: 'B' };
  assert.deepEqual(translationPlan(member, tggsp('both'), onScreen('a', 'c')), { tggspChosen: true, tggspHere: false, baniDb: true });
  assert.deepEqual(translationPlan({ ...member, id: 'c' }, tggsp('both'), onScreen('a', 'c')), { tggspChosen: true, tggspHere: true, baniDb: true });
  // English only: no empty TGGSP box (P-03), BaniDB instead.
  assert.deepEqual(translationPlan({ ...member, id: 'c' }, tggsp('english'), onScreen('a', 'c')), { tggspChosen: true, tggspHere: false, baniDb: true });
  // Panjabi only: the passage Panjabi covers the line; no English is forced in.
  assert.equal(translationPlan(member, tggsp('panjabi'), onScreen('a', 'c')).baniDb, false);
});

test('owner-divided passage: English on every line, Panjabi once at the end', () => {
  const line = { id: 'a', tggspTranslation: 'owner line', tggspTranslationScope: 'line' as const, tggspPassageAnchorId: 'c', tggspPassagePaElsewhere: true, bdbTranslation: 'B' };
  assert.deepEqual(translationPlan(line, tggsp('both'), onScreen('a', 'c')), { tggspChosen: true, tggspHere: true, baniDb: false });
  assert.deepEqual(translationPlan(line, tggsp('panjabi'), onScreen('a', 'c')), { tggspChosen: true, tggspHere: false, baniDb: false });
});

test('no TGGSP at all: BaniDB', () => {
  assert.deepEqual(translationPlan({ id: 'a', bdbTranslation: 'B' }, tggsp(), onScreen('a')), { tggspChosen: false, tggspHere: false, baniDb: true });
  assert.equal(translationPlan({ id: 'a' }, tggsp(), onScreen('a')).baniDb, false);
});

test('one sentence for two Gurbani lines: shown once, on the second line, never BaniDB above it', () => {
  const first = { id: 'a', tggspTranslation: '', tggspTranslationScope: 'line' as const, tggspCoveredByLineId: 'b', bdbTranslation: 'BaniDB a' };
  const second = { id: 'b', tggspTranslation: 'One sentence for both lines.', tggspTranslationScope: 'line' as const, bdbTranslation: 'BaniDB b' };
  const tggsp = { translationSource: 'tggsp', tggspLanguage: 'english' };
  const both = new Set(['a', 'b']);
  assert.deepEqual(translationPlan(first, tggsp, both), { tggspChosen: true, tggspHere: false, baniDb: false });
  assert.deepEqual(translationPlan(second, tggsp, both), { tggspChosen: true, tggspHere: true, baniDb: false });
  // The second line is on the next Ang: the first line must not be left bare.
  assert.equal(translationPlan(first, tggsp, new Set(['a'])).baniDb, true);
});
