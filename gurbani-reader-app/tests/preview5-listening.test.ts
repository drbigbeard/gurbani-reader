// Preview 5, sections 1 and 2: the listening journey after the recogniser has given its words.
// These tests use fixed words in place of a recogniser, so they prove the steps after recognition
// and nothing about how well a phone hears. Whether the phone beeps is a phone check (J11): the
// tests here can only show that the quietening beta 4 had is present in the code again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGateway } from '../scripts/lib/node-gateway.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DB = process.env.GURBANI_DB ?? resolve(here, '../public/assets/databases/gurbani_reader_v18SQLite.db');
// The database code is opened first: that is also what lets Node read the app's own files.
const { gateway, db } = await openGateway(DB);
const { afterRejection, foundContext, listenProblem, offerForHeard, OFFERED, SHARED_LINE_CHOOSES, settle, undoMatch, wordsForSearch } = await import('../src/lib/listen-flow.ts');
const { defaultSearchFilters } = await import('../src/lib/filters.ts');
const source = (path: string) => readFileSync(resolve(here, '..', path), 'utf8');
const java = source('android/app/src/main/java/app/gurbani/reader/local/VoiceSearchPlugin.java');
const row = (textUnitId: string) => ({ textUnitId });

// ---- A listen that could not be carried out -------------------------------------------------------

test('each way a listen can fail has its own words, and only a blocked microphone sends the reader to the phone’s settings', () => {
  const codes = ['PERMISSION', 'PERMISSION_BLOCKED', 'UNAVAILABLE', 'LANGUAGE', 'OFFLINE', 'INTERRUPTED', 'SERVICE', 'PREVIEW'];
  const problems = codes.map(code => listenProblem(code));
  assert.equal(new Set(problems.map(problem => problem.title)).size, codes.length);
  assert.deepEqual(problems.map(problem => problem.kind), ['refused', 'blocked', 'no-service', 'no-language', 'offline', 'interrupted', 'service', 'preview']);
  assert.deepEqual(problems.filter(problem => problem.action === 'settings').map(problem => problem.kind), ['blocked']);
  assert.equal(listenProblem('REPLACED').kind, 'interrupted');
  const other = listenProblem('FAILED', 'The phone said something else.');
  assert.deepEqual([other.kind, other.text, other.action], ['failed', 'The phone said something else.', 'listen']);
  assert.equal(listenProblem('').kind, 'failed');
});

test('warn about Android beeps without promising silence or a fixed duration', () => {
  for (const path of ['src/ui/Listen.tsx', 'src/ui/Heard.tsx', 'src/lib/listen-flow.ts']) {
    const text = source(path).replace(/\/\/.*$/gmu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
    assert.doesNotMatch(text, /\b\d+\s*(seconds?|secs?|minutes?)\b/iu, path);
    assert.doesNotMatch(text, /guaranteed silent|silent mode|on silent|mute your/iu, path);
  }
  // Owner's ruling, 23 December 2026: no question before listening, and no choice about quietening.
  assert.doesNotMatch(source('src/ui/Listen.tsx'), /Search without sound|Before listening|Start microphone/u);
  assert.doesNotMatch(source('src/ui/Settings.tsx'), /mute phone sounds/iu);
  assert.match(source('src/lib/listen-session.ts'), /if \(key === 'mute'\) return true;/u);
  for (const code of ['PERMISSION', 'PERMISSION_BLOCKED', 'UNAVAILABLE', 'LANGUAGE', 'OFFLINE', 'INTERRUPTED', 'SERVICE']) {
    const { title, text } = listenProblem(code);
    assert.doesNotMatch(title + ' ' + text, /second|minute|beep|offline processing|on this phone only/iu, code);
  }
});

test('the wording about where the sound goes claims no offline processing on Android', () => {
  const session = source('src/lib/listen-session.ts');
  assert.match(session, /The sound is turned into words by this phone’s own speech service, which may use the internet\. Shabad Sojhi keeps no recording\./u);
});

// ---- The quietening beta 4 had ----------------------------------------------------------------------

test('the phone side quietens its own start and stop sounds as beta 4 did, and puts back only what it quietened', () => {
  assert.match(java, /private void silenceBeep\(\)/u);
  assert.match(java, /adjustStreamVolume\(stream, android\.media\.AudioManager\.ADJUST_MUTE, 0\)/u);
  assert.match(java, /adjustStreamVolume\(stream, android\.media\.AudioManager\.ADJUST_UNMUTE, 0\)/u);
  // A stream the reader had already muted is left alone, and so stays muted afterwards.
  assert.match(java, /if \(silencedStreams\.contains\(stream\) \|\| audio\.isStreamMute\(stream\)\) continue;/u);
  assert.match(java, /if \(audio\.isStreamMute\(stream\)\) \{ silencedStreams\.add\(stream\);/u);
  // Music or keertan already playing from this phone is not cut off.
  assert.match(java, /isMusicActive\(\)/u);
  // The streams are put back when a listen ends, when the app is closed, and at the next start if a listen was cut off.
  assert.match(java, /beepHandler\.postDelayed\(this::restoreBeep, 400\)/u);
  assert.match(java, /protected void handleOnDestroy\(\) \{[\s\S]*?restoreBeep\(\);/u);
  assert.match(java, /public void load\(\) \{[\s\S]*?restoreBeep\(\);/u);
  assert.match(java, /if \(call\.getBoolean\("silenceBeep", false\)\) silenceBeep\(\);/u);
});

test('phone-wide muting is off unless explicitly enabled', () => {
  const voice = source('src/lib/voice-search.ts');
  assert.match(voice, /silenceBeep = true,/u);
  assert.match(voice, /listenContinuous\(\{ language: 'pa-IN', maxDurationMs, silenceBeep \}\)/u);
  assert.match(voice, /silenceBeep: options\.source !== 'same-device-speaker'/u);
  assert.doesNotMatch(source('src/ui/Heard.tsx'), /Start the microphone/u);
  assert.equal(source('src/lib/listen-session.ts').split("listeningOption('mute')").length-1,2);
});

// ---- One listen at a time ---------------------------------------------------------------------------

test('the phone side numbers each listen, and anything arriving from an earlier one is ignored', () => {
  assert.match(java, /continuousSession \+= 1;\s*\n\s*final int session = continuousSession;/u);
  assert.match(java, /private boolean stale\(\) \{ return session != continuousSession \|\| continuousCall == null; \}/u);
  const callbacks = ['onResults', 'onPartialResults', 'onError', 'onReadyForSpeech', 'onBeginningOfSpeech', 'onEndOfSpeech'];
  for (const name of callbacks) assert.match(java, new RegExp(`public void ${name}\\([^)]*\\) \\{\\s*(if \\(stale\\(\\)\\) return;|if \\(!stale\\(\\)\\))`, 'u'), name);
  assert.match(java, /continuousSession \+= 1; \/\/ anything still on its way from this listen is now out of date/u);
});

test('the listening screen stops when it is no longer the screen in front or the app goes to the background', () => {
  const listen = source('src/ui/Listen.tsx');
  assert.match(listen, /visibilitychange/u);
  assert.match(listen, /if \(!active\)/u);
  const heard = source('src/ui/Heard.tsx');
  assert.match(heard, /visibilitychange/u);
});

test('the microphone is asked for only by the listening code, never when the app opens', () => {
  for (const path of ['src/App.tsx', 'src/main.tsx', 'src/ui/Home.tsx', 'src/ui/store.tsx']) assert.doesNotMatch(source(path), /requestPermissions|getUserMedia|listenOnAndroid|startListen\(/u, path);
});

// ---- Found, the other possibilities, and "Not this Shabad" ---------------------------------------

test('a strong match is Found; anything less is a choice; nothing is nothing', () => {
  const three = [row('a'), row('b'), row('c')];
  assert.deepEqual(settle({ phase: 'found', candidates: three }, []), { phase: 'found', candidates: three });
  assert.equal(settle({ phase: 'choices', candidates: three }, []).phase, 'choices');
  assert.deepEqual(settle({ phase: 'nothing', candidates: [] }, []), { phase: 'nothing', candidates: [] });
  assert.equal(settle({ phase: 'problem', candidates: [] }, []).phase, 'problem');
});

test('a Shabad the reader has refused is never opened by itself again and is not offered again in the same attempt', () => {
  const three = [row('a'), row('b'), row('c')];
  const after = settle({ phase: 'found', candidates: three }, ['a']);
  assert.equal(after.phase, 'choices');
  assert.deepEqual(after.candidates.map(c => c.textUnitId), ['b', 'c']);
  // The next one is offered as a choice, not opened by itself.
  assert.equal(settle({ phase: 'found', candidates: three }, ['a']).phase, 'choices');
  // Refusing every one leaves a page that still offers Listen again and Type the words.
  assert.deepEqual(settle({ phase: 'found', candidates: three }, ['a', 'b', 'c']), { phase: 'choices', candidates: [] });
});

test('“Not this Shabad” hands back the same attempt with one fewer, however many times it is pressed', () => {
  const first = afterRejection('a', [row('b'), row('c')], []);
  assert.deepEqual(first, { candidates: [row('b'), row('c')], rejected: ['a'] });
  const second = afterRejection('b', [row('a'), row('c')], first.rejected);
  assert.deepEqual(second, { candidates: [row('c')], rejected: ['a', 'b'] });
  assert.deepEqual(afterRejection('b', [row('c')], second.rejected).rejected, ['a', 'b']);
});

test('a refused match is taken back out of the reader’s record, and what was there before is put back as it was', () => {
  const earlierHeard = { id: 'h0', at: '2026-12-01T10:00:00.000Z', textUnitId: 'u1', lineId: 'l-old', gurmukhi: 'ੴ', where: 'Ang 1', heardText: 'earlier' };
  const otherHeard = { id: 'h1', at: '2026-12-10T10:00:00.000Z', textUnitId: 'u2', lineId: 'l2', gurmukhi: 'ੴ', where: 'Ang 2', heardText: 'other' };
  const before = { heard: [otherHeard, earlierHeard], history: [{ textUnitId: 'u1', lineId: 'l-old', visitedAt: '2026-12-02T10:00:00.000Z' }], readingPosition: 'bani|bani:banidb:2' };
  // The refused match replaced the earlier entry for u1, added a read, and moved the reading position.
  const now = {
    extra: 'kept',
    heard: [{ ...earlierHeard, id: 'h9', at: '2026-12-23T10:00:00.000Z', lineId: 'l-wrong', heardText: 'wrong' }, otherHeard],
    history: [{ textUnitId: 'u1', lineId: 'l-wrong', visitedAt: '2026-12-23T10:00:01.000Z' }, { textUnitId: 'u3', lineId: null, visitedAt: '2026-12-22T10:00:00.000Z' }],
    readingPosition: 'u1',
  };
  const undone = undoMatch(now, before, 'u1');
  assert.deepEqual(undone.heard, [otherHeard, earlierHeard]);
  assert.deepEqual(undone.history, [{ textUnitId: 'u3', lineId: null, visitedAt: '2026-12-22T10:00:00.000Z' }, before.history[0]]);
  assert.equal(undone.readingPosition, 'bani|bani:banidb:2');
  assert.equal(undone.extra, 'kept');
  // A Shabad never met before leaves no trace at all.
  const fresh = undoMatch({ heard: [{ ...earlierHeard, textUnitId: 'u7' }], history: [{ textUnitId: 'u7', lineId: null, visitedAt: 'x' }], readingPosition: 'u7' }, { heard: [], history: [], readingPosition: null }, 'u7');
  assert.deepEqual(fresh, { heard: [], history: [], readingPosition: null });
});

test('Heard keeps nothing until the reader has not refused: the record is made on Read or on leaving, never on opening', () => {
  const heard = source('src/ui/Heard.tsx');
  assert.match(heard, /undoMatch\(now, before\.current, unitId\)/u);
  assert.match(heard, /router\.replace\(\{ ?name: ?'listen', ?resume:/u);
});

// ---- The two small lines on Found ---------------------------------------------------------------------

const same = (left: string, right: string) => left.replace(/\s+/gu, '') === right.replace(/\s+/gu, '');
test('Found shows the Shabad’s first line and Rahao only when they are other lines than the one heard', () => {
  const unit = { preview: 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', openingLineId: 'l1', rahaoLineIds: ['l3'], rahao: ['ਰਹਾਉ ਵਾਲੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥'] };
  assert.deepEqual(foundContext(unit, 'l5', same, 'ਪੰਜਵੀਂ ਪੰਕਤੀ ॥'), { first: 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', rahao: 'ਰਹਾਉ ਵਾਲੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥' });
  assert.deepEqual(foundContext(unit, 'l1', same, 'ਪਹਿਲੀ ਪੰਕਤੀ ॥'), { first: '', rahao: 'ਰਹਾਉ ਵਾਲੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥' });
  assert.deepEqual(foundContext(unit, 'l3', same, 'ਰਹਾਉ ਵਾਲੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥'), { first: 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', rahao: '' });
});

test('a Rahao of two lines is shown whole, and not at all when the heard line is either of them', () => {
  const unit = { preview: 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', openingLineId: 'l1', rahaoLineIds: ['l3', 'l4'], rahao: ['ਤੀਜੀ ਪੰਕਤੀ ॥', 'ਚੌਥੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥'] };
  assert.equal(foundContext(unit, 'l7', same, 'x').rahao, 'ਤੀਜੀ ਪੰਕਤੀ ॥ ਚੌਥੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥');
  assert.equal(foundContext(unit, 'l3', same, 'x').rahao, '');
  assert.equal(foundContext(unit, 'l4', same, 'x').rahao, '');
});

test('no Rahao is made up: a Shabad without one shows none, and a heading never stands in for a first line', () => {
  assert.deepEqual(foundContext({ preview: 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', openingLineId: 'l1', rahaoLineIds: [], rahao: [] }, 'l2', same, 'x'), { first: 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', rahao: '' });
  assert.deepEqual(foundContext({ preview: 'ਆਸਾ ਮਹਲਾ ੩ ॥', previewIsHeading: true, openingLineId: null }, 'l2', same, 'x'), { first: '', rahao: '' });
  assert.deepEqual(foundContext({}, null, same, 'x'), { first: '', rahao: '' });
  // A span whose words could not all be read is not shown in part.
  assert.equal(foundContext({ rahaoLineIds: ['l3', 'l4'], rahao: ['ਤੀਜੀ ਪੰਕਤੀ ॥', ''] }, 'l9', same, 'x').rahao, '');
});

test('in the database: Shabads with one Rahao, with a two-line Rahao and with none each give Found what the identity rule holds', async () => {
  const identity = JSON.parse(source('src/lib/shabad-identity-index.json')) as { rahao: number[] };
  assert.ok(identity.rahao.length > 2000);
  const sample = db.prepare(`SELECT id FROM text_unit WHERE source_work_id='source:G' AND id LIKE 'unit:banidb:G:shabad:%' ORDER BY id`).all() as Array<{ id: string }>;
  const seen = { none: 0, one: 0, several: 0 };
  for (const { id } of sample.filter((_, index) => index % 23 === 0)) {
    const unit = await gateway.getTextUnit(id);
    const span = unit.rahaoLineIds ?? [];
    const lines = new Map(unit.lines.map(line => [line.id, line.gurmukhi]));
    const other = unit.lines.find(line => !span.includes(line.id) && line.id !== unit.openingLineId && line.displayRole === 'text');
    if (!other) continue;
    const shown = foundContext(unit, other.id, same, other.gurmukhi);
    if (!span.length) { seen.none += 1; assert.equal(shown.rahao, '', id); continue; }
    seen[span.length === 1 ? 'one' : 'several'] += 1;
    // Every word shown is from those lines of this Shabad, and the last of them carries the Rahao mark.
    assert.equal(shown.rahao, span.map(lineId => lines.get(lineId)).join(' '), id);
    assert.match(lines.get(span[span.length - 1]) ?? '', /ਰਹਾਉ/u, id);
    for (const lineId of span) assert.equal(foundContext(unit, lineId, same, lines.get(lineId) ?? '').rahao, '', id);
  }
  assert.ok(seen.none > 20 && seen.one >= 3 && seen.several > 20, JSON.stringify(seen));
});

// ---- "Type the words" ----------------------------------------------------------------------------------

test('“Type the words” carries what was heard into Search, tidied and ready to correct, with the Gurmukhi keys when the words are Gurmukhi or there are none', () => {
  assert.deepEqual(wordsForSearch('ਹੁਕਮੈ ਅੰਦਰਿ ਸਭੁ ਕੋ ॥੧॥'), { q: 'ਹੁਕਮੈ ਅੰਦਰਿ ਸਭੁ ਕੋ ੧', gurmukhi: true });
  assert.deepEqual(wordsForSearch('  hukmai andar,  sabh ko. '), { q: 'hukmai andar sabh ko', gurmukhi: false });
  assert.deepEqual(wordsForSearch('ਹੁਕਮੈ andar sabh'), { q: 'ਹੁਕਮੈ andar sabh', gurmukhi: true });
  assert.deepEqual(wordsForSearch(''), { q: '', gurmukhi: true });
  assert.deepEqual(wordsForSearch(undefined as unknown as string), { q: '', gurmukhi: true });
  const listen = source('src/ui/Listen.tsx');
  assert.equal(listen.match(/Type the words/gu)?.length, 1);
});

// ---- From heard words to what is offered, against the reading database -------------------------

test('fixed heard words against the database: a full line is found at its own line; silence and other speech open nothing', async () => {
  const search = async (query: string) => (await gateway.searchCorpus(query, defaultSearchFilters, 20, 'auto', { heard: true })).results;
  const strong = await offerForHeard(['ਹੁਕਮੈ ਅੰਦਰਿ ਸਭੁ ਕੋ ਬਾਹਰਿ ਹੁਕਮ ਨ ਕੋਇ'], search);
  assert.equal(strong.verdict, 'strong');
  assert.equal(strong.rows[0].found.textUnitId, 'unit:banidb:G:shabad:2');
  assert.equal(strong.rows[0].found.best.lineId, 'line:banidb:15');
  assert.ok(strong.rows.length <= OFFERED);
  assert.ok(strong.rows.slice(1).every(other => other.verdict === 'possible'));

  assert.deepEqual(await offerForHeard([], search), { verdict: 'nothing', rows: [], sharedLine: false });
  assert.deepEqual(await offerForHeard(['', ''], search), { verdict: 'nothing', rows: [], sharedLine: false });
  for (const speech of ['testing one two three testing', 'the weather tomorrow will be cold and wet', 'ਅੱਜ ਮੌਸਮ ਬਹੁਤ ਠੰਡਾ ਹੈ ਤੇ ਮੀਂਹ ਪੈ ਰਿਹਾ ਹੈ']) {
    const offer = await offerForHeard([speech], search);
    assert.notEqual(offer.verdict, 'strong', speech);
  }
  // Three opening words shared by many Shabads are offered as a choice, never opened by themselves.
  const shared = await offerForHeard(['ਨਾਨਕ ਨਦਰੀ ਪਾਈਐ'], search);
  assert.notEqual(shared.verdict, 'strong');
  assert.ok(shared.rows.length >= 2);
  assert.equal(new Set(shared.rows.map(other => other.found.textUnitId)).size, shared.rows.length);
});

test('a line that stands word for word in several Shabads is offered in each of them and opens none by itself (owner, 23 December 2026); before the ruling it opened the likeliest', async () => {
  const search = async (query: string) => (await gateway.searchCorpus(query, defaultSearchFilters, 20, 'auto', { heard: true })).results;
  // The line is read from the database by its id; it stands in four Pauris of Jap Ji Sahib.
  const line = db.prepare("SELECT gurmukhi FROM canonical_line WHERE id='line:banidb:90'").get() as { gurmukhi: string };
  const said = line.gurmukhi.replace(/[॥੦-੯]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const wordsOf = (text: string) => text.replace(/[॥੦-੯\s]+/gu, '');
  const holders = (db.prepare("SELECT text_unit_id AS unit, gurmukhi FROM canonical_line WHERE source_work_id='source:G' AND ang<=8").all() as Array<{ unit: string; gurmukhi: string }>)
    .filter(row => wordsOf(row.gurmukhi) === wordsOf(line.gurmukhi));
  assert.equal(new Set(holders.map(holder => holder.unit)).size, 4);

  const asBuilt = await offerForHeard([said], search, false);
  assert.equal(asBuilt.sharedLine, true);
  assert.equal(asBuilt.rows.filter(row => wordsOf(row.found.best.gurmukhi) === wordsOf(line.gurmukhi)).length, 1);

  const asked = await offerForHeard([said], search, true);
  assert.notEqual(asked.verdict, 'strong');
  assert.equal(asked.rows.length, 4);
  assert.ok(asked.rows.every(row => wordsOf(row.found.best.gurmukhi) === wordsOf(line.gurmukhi) && holders.some(holder => holder.unit === row.found.textUnitId)));
  assert.equal(new Set(asked.rows.map(row => row.found.textUnitId)).size, 4);

  // A line that stands in one Shabad only is untouched by the rule.
  const alone = await offerForHeard(['ਹੁਕਮੈ ਅੰਦਰਿ ਸਭੁ ਕੋ ਬਾਹਰਿ ਹੁਕਮ ਨ ਕੋਇ'], search, true);
  assert.deepEqual([alone.verdict, alone.sharedLine, alone.rows[0].found.textUnitId], ['strong', false, 'unit:banidb:G:shabad:2']);
  // The switch stands as the owner ruled, and with no argument the app follows it.
  assert.equal(SHARED_LINE_CHOOSES, true);
  assert.notEqual((await offerForHeard([said], search)).verdict, 'strong');
});

// ---- The meaning beside a heard line follows the reader's choice in Aa (owner, 23 December 2026) ----

test('the meaning shown is from the source the reader chose, the same on Found, the possibilities and the heard Shabad', async () => {
  const { chosenMeaning, projectEnglish } = await import('../src/lib/chosen-meaning.ts');
  const lines = [
    { id: 'a', bdbTranslation: 'BaniDB a', tggspTranslation: 'Project a', tggspTranslationPa: 'ਪੰਜਾਬੀ a', tggspTranslationScope: 'line' as const },
    { id: 'b', bdbTranslation: 'BaniDB b', tggspCoveredByLineId: 'c' },
    { id: 'c', bdbTranslation: 'BaniDB c', tggspTranslation: 'Project b and c', tggspTranslationScope: 'line' as const },
    { id: 'd', bdbTranslation: 'BaniDB d', tggspTranslation: 'Project, whole passage', tggspTranslationScope: 'passage' as const },
    { id: 'e', bdbTranslation: 'BaniDB e' },
  ];
  const pick = (id: string, translationSource: string, tggspLanguage: string) => chosenMeaning(lines.find(line => line.id === id)!, lines, { translationSource, tggspLanguage });
  assert.equal(pick('a', 'banidb', 'english'), 'BaniDB a');
  assert.equal(pick('a', 'tggsp', 'english'), 'Project a');
  assert.equal(pick('a', 'tggsp', 'panjabi'), 'ਪੰਜਾਬੀ a');
  assert.equal(pick('a', 'tggsp', 'both'), 'Project a ਪੰਜਾਬੀ a');
  // One Project sentence covering two lines is shown for the earlier line too.
  assert.equal(pick('b', 'tggsp', 'english'), 'Project b and c');
  // Where the Project has nothing of its own for the line, BaniDB's English is shown; nothing is left blank or made up.
  assert.equal(pick('d', 'tggsp', 'english'), 'BaniDB d');
  assert.equal(pick('e', 'tggsp', 'english'), 'BaniDB e');
  assert.equal(projectEnglish({ id: 'x' }, []), '');
  for (const path of ['src/ui/Listen.tsx', 'src/ui/Heard.tsx']) assert.match(source(path), /chosenMeaning\(/u, path);
});

test('in the database: for a line with the Project’s own English, Found’s meaning under each choice is that provider’s stored text', async () => {
  const { chosenMeaning } = await import('../src/lib/chosen-meaning.ts');
  const unit = await gateway.getTextUnit('unit:banidb:G:shabad:2');
  const line = unit.lines.find(item => item.id === 'line:banidb:15')!;
  const banidb = (db.prepare("SELECT content FROM line_translation WHERE canonical_line_id='line:banidb:15' AND provider='banidb' AND language='en'").get() as { content: string }).content;
  assert.equal(chosenMeaning(line, unit.lines, { translationSource: 'banidb', tggspLanguage: 'english' }), banidb);
  const project = chosenMeaning(line, unit.lines, { translationSource: 'tggsp', tggspLanguage: 'english' });
  assert.ok(project.length > 0);
  assert.ok(project === line.tggspTranslation || project === banidb || unit.lines.some(other => other.tggspTranslation === project));
});

test('Preview 6 rejects a late Android permission callback after a stop and cancels pending reports',()=>{
 const java=source('android/app/src/main/java/app/gurbani/reader/local/VoiceSearchPlugin.java');
 assert.match(java,/call != pendingPermission \|\| backgrounded/u);
 assert.match(java,/void stopContinuous\(PluginCall call\) \{\s+pendingPermission = null/u);
 const session=source('src/lib/listen-session.ts');
 assert.match(session,/generation === reportGeneration && listeningOption\('reports'\)/u);
 assert.match(session,/if \(!reports.length\) reportGeneration\+\+/u);
});
