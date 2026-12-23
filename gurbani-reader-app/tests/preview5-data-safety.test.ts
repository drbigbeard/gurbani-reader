// Preview 5, section 4: the reader's own data. Backups old and new, a restore that fails part-way,
// the limits on what is kept, and clearing. Everything here uses made-up data and a database held
// in memory; no real personal data and no phone. What only a phone can show is in the phone script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startPhone, fakeLocalStorage } from './support/phone-stubs.mjs';

const phone = startPhone({ native: true });
const { parseBackup, prepareRestore, exportBackup, describePersonal } = await import('../src/lib/backup.ts');
const { restorePair, readPersonalState, writePersonalState } = await import('../src/lib/personal-store.ts');
const { defaultPersonalData, defaultPreferences } = await import('../src/lib/persistence.ts');
const changes = await import('../src/lib/personal-changes.ts');
type Personal = typeof defaultPersonalData;

const KEYS = ['gurbani:personal:v1', 'gurbani:preferences:v3'] as const;
const place = (kind: 'bani' | 'ang' | 'vaar' | 'shabad', id: string, lineId: string | null) => ({ kind, id, title: 'ਜਪੁ', subtitle: 'Jap Ji Sahib', lineId, fraction: 0.25 });
const sample = (): Personal => ({
  ...defaultPersonalData,
  bookmarks: ['line:banidb:15', 'bani-line:bani:banidb:4:20'],
  notes: { 'line:banidb:15': 'A made-up note for testing.', 'bani-line:bani:banidb:4:20': 'A second made-up note.' },
  origins: { 'line:banidb:15': { kind: 'bani', id: 'bani:banidb:2', subtitle: 'Jap Ji Sahib' } },
  collections: [{ id: 'c1', title: 'Test collection', description: '', lineIds: ['line:banidb:15'], createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' }] as Personal['collections'],
  history: [{ textUnitId: 'unit:banidb:G:shabad:2', lineId: 'line:banidb:15', visitedAt: '2026-12-20T10:00:00.000Z' }] as Personal['history'],
  heard: [{ id: 'h1', at: '2026-12-21T10:00:00.000Z', textUnitId: 'unit:banidb:G:shabad:2', lineId: 'line:banidb:15', gurmukhi: 'ਹੁਕਮੈ ਅੰਦਰਿ ਸਭੁ ਕੋ ਬਾਹਰਿ ਹੁਕਮ ਨ ਕੋਇ ॥', where: 'Ang 1', heardText: 'made-up heard words' }],
  place: { ...place('bani', 'bani:banidb:2', 'line:banidb:15'), at: '2026-12-22T10:00:00.000Z' },
  places: { 'bani:banidb:2': { ...place('bani', 'bani:banidb:2', 'line:banidb:15'), at: '2026-12-22T10:00:00.000Z' } },
  myBaniIds: ['bani:banidb:2'],
  readingPosition: 'bani|bani:banidb:2',
});
const backupText = (version: 1 | 2, personal: unknown, preferences: unknown = { ...defaultPreferences, textScale: 1.2 }) =>
  JSON.stringify({ format: 'gurbani-reader-backup', version, ...(version === 2 ? { referenceModel: 'portable-upstream-ids' } : {}), exportedAt: '2026-12-23T09:00:00.000Z', personal, preferences }, null, 2);
const held = async () => [await readPersonalState<Personal>(KEYS[0]), await readPersonalState<typeof defaultPreferences>(KEYS[1])] as const;

// ---- Reading a backup file ------------------------------------------------------------------------

test('a current backup (version 2) is read whole, links and places included', () => {
  const read = parseBackup(backupText(2, sample()));
  assert.deepEqual(read.personal, sample());
  assert.equal(read.preferences.textScale, 1.2);
});

test('an old backup (version 1), which holds only the earlier fields, is read and the rest filled from defaults', () => {
  const old = { bookmarks: ['line:banidb:15'], notes: { 'line:banidb:15': 'A made-up note.' }, savedTerms: [], readingPosition: null, collections: [], history: [], searchHistory: [], savedSearches: [], lastAngBySource: { 'source:G': 12 } };
  const read = parseBackup(backupText(1, old, { textScale: 1 }));
  assert.equal(read.version, 1);
  const { personal, preferences } = prepareRestore(read, { personal: defaultPersonalData, preferences: defaultPreferences });
  assert.deepEqual(personal.bookmarks, ['line:banidb:15']);
  assert.deepEqual(personal.heard, []);
  assert.equal(personal.place, null);
  assert.deepEqual(personal.myBaniIds, []);
  assert.equal(personal.lastAngBySource['source:G'], 12);
  assert.equal(preferences.onboardingComplete, true);
  for (const key of Object.keys(defaultPreferences)) assert.notEqual((preferences as Record<string, unknown>)[key], undefined, key);
});

test('a file cut short at any point is refused, and so is anything that is not a backup', () => {
  const whole = backupText(2, sample());
  let tried = 0;
  for (let cut = 0; cut < whole.length; cut += Math.max(1, Math.floor(whole.length / 400))) { tried += 1; assert.throws(() => parseBackup(whole.slice(0, cut)), `cut at ${cut}`); }
  assert.ok(tried >= 400);
  for (const bad of ['', 'not json', '[]', 'null', '{"format":"other","version":2,"personal":{},"preferences":{}}', backupText(3 as 2, sample()), backupText(2, [], {}), backupText(2, {}, {}), backupText(2, sample(), null)])
    assert.throws(() => parseBackup(bad), bad.slice(0, 40));
});

test('a backup with a damaged part is refused by name, before anything is replaced', () => {
  const damage: Array<[string, (p: Record<string, unknown>) => void]> = [
    ['bookmarks', p => { p.bookmarks = ['a', 5]; }],
    ['notes', p => { p.notes = { a: { text: 'x' } }; }],
    ['collections', p => { p.collections = [{ id: 'c', title: 't', lineIds: 'a' }]; }],
    ['history', p => { p.history = [{ textUnitId: 'u', lineId: null }]; }],
    ['heard', p => { p.heard = [{ id: 'h', textUnitId: 'u' }]; }],
    ['place', p => { p.place = { kind: 'bani', id: 'b', title: 't', subtitle: 's', lineId: null, fraction: 2, at: 'x' }; }],
    ['places', p => { p.places = { b: { kind: 'somewhere', id: 'b', title: 't', subtitle: 's', lineId: null, fraction: 0.5, at: 'x' } }; }],
    ['origins', p => { p.origins = { a: { kind: 'bani' } }; }],
    ['searchHistory', p => { p.searchHistory = [{ id: 's' }]; }],
    ['readingPosition', p => { p.readingPosition = 5; }],
    ['lastAngBySource', p => { p.lastAngBySource = { 'source:G': 'twelve' }; }],
    ['myBaniIds', p => { p.myBaniIds = 'bani:banidb:2'; }],
  ];
  for (const [field, spoil] of damage) {
    const personal = JSON.parse(JSON.stringify(sample())) as Record<string, unknown>;
    spoil(personal);
    assert.throws(() => parseBackup(backupText(2, personal)), new RegExp(`\\(${field}\\)`, 'u'), field);
  }
  for (const preferences of [{ textScale: 'big' }, { textScale: 0 }, { textScale: 50 }, { autoScrollSpeed: 1000 }, { showMeaning: 'yes' }, { look: 'purple' }])
    assert.throws(() => parseBackup(backupText(2, sample(), preferences)), JSON.stringify(preferences));
});

test('an entry that appears twice in a backup is kept once; a reference this version does not know is kept as it is', () => {
  const twice = sample();
  twice.bookmarks = ['line:banidb:15', 'line:from-a-later-version:9', 'line:banidb:15', 'bani-line:bani:banidb:4:20'];
  twice.myBaniIds = ['bani:banidb:2', 'bani:banidb:2'];
  twice.history = [...twice.history, { ...twice.history[0], visitedAt: '2026-01-01T00:00:00.000Z' }];
  twice.heard = [...twice.heard, { ...twice.heard[0] }];
  twice.collections = [{ ...twice.collections[0], lineIds: ['line:banidb:15', 'line:banidb:15'] }, { ...twice.collections[0] }];
  twice.notes['line:from-a-later-version:9'] = 'A made-up note on a line this version does not hold.';
  const { personal } = prepareRestore(parseBackup(backupText(2, twice)), { personal: defaultPersonalData, preferences: defaultPreferences });
  assert.deepEqual(personal.bookmarks, ['line:banidb:15', 'line:from-a-later-version:9', 'bani-line:bani:banidb:4:20']);
  assert.deepEqual(personal.myBaniIds, ['bani:banidb:2']);
  assert.equal(personal.history.length, 1);
  assert.equal(personal.history[0].visitedAt, '2026-12-20T10:00:00.000Z');
  assert.equal(personal.heard.length, 1);
  assert.equal(personal.collections.length, 1);
  assert.deepEqual(personal.collections[0].lineIds, ['line:banidb:15']);
  assert.equal(personal.notes['line:from-a-later-version:9'], 'A made-up note on a line this version does not hold.');
});

test('a backup holding more history than the app keeps is brought within the limits, newest kept', () => {
  const many = sample();
  many.history = Array.from({ length: 150 }, (_, i) => ({ textUnitId: `unit:test:${i}`, lineId: null, visitedAt: new Date(Date.UTC(2026, 11, 20) - i * 60000).toISOString() })) as Personal['history'];
  many.heard = Array.from({ length: 260 }, (_, i) => ({ ...many.heard[0], id: `h${i}`, textUnitId: `unit:test:${i}` }));
  const { personal } = prepareRestore(parseBackup(backupText(2, many)), { personal: defaultPersonalData, preferences: defaultPreferences });
  assert.equal(personal.history.length, changes.HISTORY_KEPT);
  assert.equal(personal.history[0].textUnitId, 'unit:test:0');
  assert.equal(personal.heard.length, changes.HEARD_KEPT);
});

test('what the reader is told before a replace counts what is really held', () => {
  assert.equal(describePersonal(sample()), '2 bookmarks, 2 reflections, 1 collection, 1 saved Bani');
  assert.equal(describePersonal({}), '0 bookmarks, 0 reflections, 0 collections, 0 saved Banis');
});

// ---- Saving a backup ----------------------------------------------------------------------------------

test('a backup saved on the phone reads back as exactly what was held', async () => {
  await exportBackup(sample(), { ...defaultPreferences, textScale: 1.4 });
  const [name] = Object.keys(phone.files);
  assert.match(name, /^Shabad-Sojhi-backup-\d{4}-\d{2}-\d{2}\.json$/u);
  const read = parseBackup(phone.files[name]);
  assert.equal(read.version, 2);
  assert.deepEqual(read.personal, sample());
  assert.equal(read.preferences.textScale, 1.4);
  assert.equal(phone.shared.url, 'file:///cache/' + name);
});

// ---- Restoring on the phone (a real SQLite database, held in memory) ---------------------------

const existing = (): Personal => ({ ...defaultPersonalData, bookmarks: ['line:banidb:1'], notes: { 'line:banidb:1': 'What was on the phone before.' } });

test('a restore is stored, and is still there when the store is read afresh', async () => {
  await writePersonalState(KEYS[0], existing());
  await writePersonalState(KEYS[1], defaultPreferences);
  const { personal, preferences } = prepareRestore(parseBackup(backupText(2, sample())), { personal: defaultPersonalData, preferences: defaultPreferences });
  await restorePair(personal, preferences);
  const [nowPersonal, nowPreferences] = await held();
  assert.deepEqual(nowPersonal, personal);
  assert.deepEqual(nowPreferences, preferences);
  // Straight from the database file, as a restart would read it.
  const rows = phone.db.prepare('SELECT key, value_json FROM user_state ORDER BY key').all() as Array<{ key: string; value_json: string }>;
  assert.deepEqual(rows.map(row => row.key), [...KEYS]);
  assert.deepEqual(JSON.parse(rows[0].value_json), personal);
});

test('a write that fails (a full phone) leaves what was there untouched, and says so', async () => {
  await restorePair(existing(), defaultPreferences);
  const before = await held();
  phone.fault = 'run';
  await assert.rejects(restorePair(sample(), { ...defaultPreferences, textScale: 2 }), /full/u);
  phone.fault = null;
  assert.deepEqual(await held(), before);
  assert.equal(phone.db.isTransaction, false);
});

test('a restore that does not read back as written is undone, and what was there stays', async () => {
  await restorePair(existing(), defaultPreferences);
  const before = await held();
  phone.fault = 'readback';
  await assert.rejects(restorePair(sample(), { ...defaultPreferences, textScale: 2 }), /could not be verified/u);
  phone.fault = null;
  assert.deepEqual(await held(), before);
  assert.equal(phone.db.isTransaction, false);
});

test('after a failed restore the store still works: the next save and the next restore go through', async () => {
  phone.fault = 'run';
  await assert.rejects(restorePair(sample(), defaultPreferences));
  phone.fault = null;
  await writePersonalState(KEYS[0], existing());
  assert.deepEqual((await held())[0], existing());
  await restorePair(sample(), defaultPreferences);
  assert.deepEqual((await held())[0], sample());
});

test('a save still on its way when a restore begins cannot land after it', async () => {
  const late = writePersonalState(KEYS[0], existing());
  const restored = restorePair(sample(), defaultPreferences);
  await Promise.all([late, restored]);
  assert.deepEqual((await held())[0], sample());
});

// ---- Restoring in a browser (the preview) -------------------------------------------------------

test('in a browser, a restore that cannot be completed puts both halves back as they were', async () => {
  phone.native = false;
  const storage = fakeLocalStorage();
  (globalThis as Record<string, unknown>).localStorage = storage;
  storage.setItem(KEYS[0], JSON.stringify(existing()));
  storage.setItem(KEYS[1], JSON.stringify(defaultPreferences));
  try {
    storage.failOnWrite = storage.writes + 2; // the personal half is written, the preferences half fails
    await assert.rejects(restorePair(sample(), { ...defaultPreferences, textScale: 2 }), /Quota/u);
    assert.deepEqual(JSON.parse(storage.getItem(KEYS[0])!), existing());
    assert.deepEqual(JSON.parse(storage.getItem(KEYS[1])!), defaultPreferences);
    storage.failOnWrite = 0;
    await restorePair(sample(), defaultPreferences);
    assert.deepEqual(JSON.parse(storage.getItem(KEYS[0])!), sample());
  } finally { phone.native = true; delete (globalThis as Record<string, unknown>).localStorage; }
});

// ---- What is kept, and clearing -------------------------------------------------------------------

test('heard Shabads, Shabads read and searches each stop at their limit, the newest first and none twice', () => {
  let data = defaultPersonalData;
  for (let i = 0; i < 230; i += 1) data = changes.withHeard(data, { textUnitId: `unit:test:${i}`, lineId: null, gurmukhi: 'ਸਤਿ ਨਾਮੁ', where: 'Ang 1', heardText: 'made-up' }, new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(), `h${i}`);
  assert.equal(data.heard.length, changes.HEARD_KEPT);
  assert.equal(data.heard[0].textUnitId, 'unit:test:229');
  data = changes.withHeard(data, { textUnitId: 'unit:test:100', lineId: 'l', gurmukhi: 'ਸਤਿ ਨਾਮੁ', where: 'Ang 1', heardText: 'again' });
  assert.equal(data.heard.length, changes.HEARD_KEPT);
  assert.equal(data.heard.filter(row => row.textUnitId === 'unit:test:100').length, 1);
  assert.equal(data.heard[0].heardText, 'again');

  for (let i = 0; i < 130; i += 1) data = changes.withPlace(data, place('shabad', `unit:test:${i}`, null));
  assert.equal(data.history.length, changes.HISTORY_KEPT);
  assert.equal(data.history[0].textUnitId, 'unit:test:129');
  data = changes.withPlace(data, place('shabad', 'unit:test:60', 'l'));
  assert.equal(data.history.filter(row => row.textUnitId === 'unit:test:60').length, 1);

  for (let i = 0; i < 120; i += 1) data = changes.withSearch(data, `query ${i}`);
  assert.equal(data.searchHistory.length, changes.SEARCHES_KEPT);
  data = changes.withSearch(data, 'QUERY 119');
  assert.equal(data.searchHistory.filter(row => row.query.toLowerCase() === 'query 119').length, 1);
  assert.equal(changes.withSearch(data, ' a ').searchHistory, data.searchHistory);
});

test('opening a Shabad does not move “Continue reading”, and each Bani, Ang and Vaar keeps its own place', () => {
  let data = changes.withPlace(defaultPersonalData, place('bani', 'bani:banidb:2', 'line:banidb:15'));
  data = changes.withPlace(data, place('ang', '297', 'line:banidb:13541'));
  const before = data;
  data = changes.withPlace(data, place('shabad', 'unit:banidb:G:shabad:1091', 'line:banidb:13541'));
  assert.equal(data.place, before.place);
  assert.deepEqual(data.places, before.places);
  assert.equal(data.places!['bani:banidb:2'].lineId, 'line:banidb:15');
  assert.equal(data.places!.ang.id, '297');
  assert.equal(data.lastAngBySource['source:G'], 297);
  assert.equal(data.history[0].textUnitId, 'unit:banidb:G:shabad:1091');
});

test('“Clear listening and searches” removes heard words and searches and nothing else', () => {
  let data = sample();
  data = changes.withSearch(data, 'made-up search');
  const cleared = changes.withListeningCleared(data);
  assert.deepEqual(cleared.heard, []);
  assert.deepEqual(cleared.searchHistory, []);
  const { heard: _h, searchHistory: _s, ...rest } = cleared;
  const { heard: _h2, searchHistory: _s2, ...restBefore } = data;
  assert.deepEqual(rest, restBefore);
});

test('a note is kept trimmed and removed when emptied; a bookmark goes on and comes off, with or without a link to the main text', () => {
  let data = defaultPersonalData;
  for (const id of ['line:banidb:15', 'bani-line:bani:banidb:4:20']) {
    data = changes.withBookmarkToggled(data, id);
    data = changes.withNote(data, id, '  A made-up note.  ');
    assert.ok(data.bookmarks.includes(id));
    assert.equal(data.notes[id], 'A made-up note.');
    data = changes.withNote(data, id, 'Edited.');
    assert.equal(data.notes[id], 'Edited.');
  }
  const round = prepareRestore(parseBackup(backupText(2, data)), { personal: defaultPersonalData, preferences: defaultPreferences }).personal;
  assert.deepEqual(round.bookmarks, data.bookmarks);
  assert.deepEqual(round.notes, data.notes);
  for (const id of ['line:banidb:15', 'bani-line:bani:banidb:4:20']) {
    data = changes.withNote(data, id, '   ');
    data = changes.withBookmarkToggled(data, id);
  }
  assert.deepEqual(data.notes, {});
  assert.deepEqual(data.bookmarks, []);
});

test('no message in the app tells a reader to remove it or to clear its storage', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { resolve, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
  const files = (readdirSync(src, { recursive: true }) as string[]).filter(name => /\.(ts|tsx)$/u.test(name));
  assert.ok(files.length > 30);
  for (const name of files) {
    const text = readFileSync(resolve(src, name), 'utf8');
    assert.doesNotMatch(text, /uninstall|reinstall|remove the app|delete the app|clear (the )?(app'?s? )?(storage|data)/iu, name);
  }
  const app = readFileSync(resolve(src, 'App.tsx'), 'utf8');
  assert.match(app, /Keep this installation to protect your notes\./u);
  assert.match(app, /Save a backup/u);
});

test('Preview 6 checks restored language, origins, hidden layers and settings before replacing anything',()=>{
  for(const invalid of [{translationSource:'unrecognised'},{tggspLanguage:'unknown'},{showGurmukhi:false,showMeaning:false,showTransliteration:false},{look:['paper']},{providerLayerVisibility:{test:0}}]){
    assert.throws(()=>parseBackup(backupText(2,sample(),invalid)));
  }
  const data={...sample(),noteOrigins:sample().origins,bookmarkOrigins:sample().origins};
  assert.deepEqual(parseBackup(backupText(2,data)).personal,data);
  assert.throws(()=>parseBackup(backupText(2,{...data,noteOrigins:{line:{id:12}}})));
});
