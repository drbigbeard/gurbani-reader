// Preview 3: one rule for what a line is and how a Shabad is identified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { identifyUnit, lineKind, glossIsTitle, type IdentityRow } from '../src/lib/shabad-identity.ts';
import { builtIndex, reviewSummary } from '../scripts/identity-review.mjs';
import { openGateway } from '../scripts/lib/node-gateway.mjs';

const path = process.env.GURBANI_DB ?? 'public/assets/databases/gurbani_reader_v18SQLite.db';
const db = new DatabaseSync(path, { readOnly: true });
const row = (id: string, gurmukhi: string, provisional: IdentityRow['provisional'], gloss = '', extra: Partial<IdentityRow> = {}): IdentityRow =>
  ({ id, unitId: 'u', work: 'source:G', ang: 1, gurmukhi, provisional, gloss, contributorId: 'c1', contributorName: 'One', ...extra });

test('a title needs the gloss written as a title and a second signal; length never decides', () => {
  assert.equal(lineKind(row('a', 'ਆਸਾ ॥', 'text', 'Aasaa:')).kind, 'title');
  assert.equal(lineKind(row('a', 'ਮਾਝ ਮਹਲਾ ੫ ॥', 'heading', 'Maajh, Fifth Mehla')).kind, 'title');
  assert.equal(lineKind(row('a', 'ਮਹਲਾ ਅੰਦਰਿ ਹੋਦੀਆ ਹੁਣਿ ਬਹਣਿ ਨ ਮਿਲਨਿੑ ਹਦੂਰਿ ॥੧॥', 'heading', 'They lived in palatial mansions, but now, they cannot even sit near the palaces. ||1||')).kind, 'gurbani');
  assert.equal(lineKind(row('a', 'ਸੁਣਿ ਸਾਜਨ ਮੇਰੇ ਮੀਤ ਪਿਆਰੇ ॥', 'text', 'Listen, O my beloved friends and companions:')).kind, 'gurbani');
  assert.equal(lineKind(row('a', 'ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ਸਚੁ ॥', 'text', 'True In The Primal Beginning. True Throughout The Ages.')).kind, 'gurbani');
  assert.equal(glossIsTitle('Raag Gauree, Ninth Mehla'), true);
});

test('opening line, Rahao verse and contributors in order of appearance', () => {
  const unit = identifyUnit([
    row('m', 'ੴ ਸਤਿਗੁਰ ਪ੍ਰਸਾਦਿ ॥', 'mangal'), row('h', 'ਗਉੜੀ ਮਹਲਾ ੫ ॥', 'heading', 'Gauree, Fifth Mehla:'),
    row('1', 'ਪਹਿਲੀ ਪੰਕਤੀ ॥', 'text', 'x', { contributorId: 'z', contributorName: 'Zed' }), row('2', 'ਦੂਜੀ ਪੰਕਤੀ ॥੧॥', 'text'),
    row('3', 'ਤੀਜੀ ਪੰਕਤੀ ॥', 'text', 'y', { contributorId: 'a', contributorName: 'Aye', ang: 2 }), row('4', 'ਚੌਥੀ ਪੰਕਤੀ ॥੧॥ ਰਹਾਉ ॥', 'text'), row('l', 'ਪਉੜੀ ॥', 'text', 'Pauree:'),
  ]);
  assert.equal(unit.openingLineId, '1');
  assert.deepEqual(unit.rahao, [{ lineIds: ['3', '4'], verified: true }]);
  assert.deepEqual(unit.contributors.map(found => found.name), ['One', 'Zed', 'Aye']);
  assert.equal(unit.roles.get('h')?.role, 'heading');
  assert.equal(unit.roles.get('l')?.role, 'label');
  assert.deepEqual([unit.firstAng, unit.lastAng], [1, 2]);
});

test('a unit of headings only has no opening line, and its fallback is marked as such', () => {
  const unit = identifyUnit([row('h', 'ਆਸਾ ਮਹਲਾ ੫ ॥', 'heading', 'Aasaa, Fifth Mehla:')]);
  assert.equal(unit.openingLineId, null);
  assert.equal(unit.fallbackLineId, 'h');
});

test('whole database: every line has a role, counts are as recorded', () => {
  assert.equal(reviewSummary.lines, 69191);
  assert.equal(reviewSummary.units, 6521);
  assert.equal(reviewSummary.unitsGuruGranthSahib, 5542);
  assert.equal(reviewSummary.roles['contributor:banidb:22 editorial'], 911);
  assert.equal(reviewSummary.unitsSeveralContributors, 9);
  assert.equal(Object.values(reviewSummary.roles as Record<string, number>).reduce((sum, count) => sum + count, 0), 69191);
});

test('the search index in the app is exactly what the rule gives for this database', () => {
  assert.deepEqual(JSON.parse(readFileSync('src/lib/shabad-identity-index.json', 'utf8')), JSON.parse(JSON.stringify(builtIndex)));
  assert.equal(builtIndex.database, db.prepare('SELECT locked_hash AS h FROM refresh_receipt WHERE id=1').get()?.h);
});

test('Ang 176: the opening line and the Rahao reach one Shabad at their own lines', async () => {
  const { gateway, close } = await openGateway(path);
  const opening = db.prepare("SELECT id, text_unit_id AS unit FROM canonical_line WHERE gurmukhi='ਕਈ ਜਨਮ ਭਏ ਕੀਟ ਪਤੰਗਾ ॥' AND ang=176").get() as { id: string; unit: string };
  const rahao = db.prepare("SELECT id, text_unit_id AS unit FROM canonical_line WHERE gurmukhi='ਮਿਲੁ ਜਗਦੀਸ ਮਿਲਨ ਕੀ ਬਰੀਆ ॥' AND ang=176").get() as { id: string; unit: string };
  assert.equal(opening.unit, rahao.unit);
  const unit = await gateway.getTextUnit(opening.unit);
  assert.equal(unit.openingLineId, opening.id);
  assert.equal(unit.preview, 'ਕਈ ਜਨਮ ਭਏ ਕੀਟ ਪਤੰਗਾ ॥');
  assert.equal(unit.rahaoLineIds?.[0], rahao.id);
  assert.equal(unit.rahaoLineIds?.length, 2);
  const [listed] = await gateway.textUnitsByIds([opening.unit]);
  assert.equal(listed.preview, unit.preview);
  const typedOpening = (await gateway.searchCorpus('ਕਜਭਕਪ')).results[0];
  const typedRahao = (await gateway.searchCorpus('ਮਜਮਕਬ')).results[0];
  assert.deepEqual([typedOpening.lineId, typedOpening.textUnitId], [opening.id, opening.unit]);
  assert.deepEqual([typedRahao.lineId, typedRahao.textUnitId], [rahao.id, opening.unit]);
  close();
});

test('a Shabad by two contributors names both in order, and a list never shows a heading as its name unmarked', async () => {
  const { gateway, close } = await openGateway(path);
  const mixed = db.prepare(`SELECT text_unit_id AS unit FROM canonical_line GROUP BY 1 HAVING count(DISTINCT contributor_id)>1`).all() as Array<{ unit: string }>;
  assert.equal(mixed.length, 9);
  for (const unit of await gateway.textUnitsByIds(mixed.map(found => found.unit))) {
    const order = (db.prepare(`SELECT c.preferred_name AS name FROM canonical_line l JOIN display_line d ON d.id=l.id JOIN contributor c ON c.id=l.contributor_id WHERE l.text_unit_id=? ORDER BY d.pos`).all(unit.id) as Array<{ name: string }>).map(found => found.name);
    assert.equal(unit.contributorName, [...new Set(order)].join(', '));
  }
  const [bare] = await gateway.textUnitsByIds(['unit:banidb:G:shabad:470']);
  assert.equal(bare.previewIsHeading, true);
  assert.equal(bare.openingLineId, null);
  close();
});

test('the two Vaar works stay apart, and the Vaar 1 transition falls after Pauri 23', async () => {
  const count = (work: string) => db.prepare('SELECT count(*) AS lines, count(DISTINCT unit_id) AS units FROM display_line WHERE work=?').get(work) as { lines: number; units: number };
  assert.deepEqual({ ...count('contributor:banidb:49') }, { lines: 352, units: 28 });
  assert.equal(count('contributor:banidb:22').units, 911);
  assert.equal(db.prepare("SELECT count(*) AS n FROM display_line d JOIN canonical_line l ON l.id=d.id WHERE d.work='contributor:banidb:22' AND l.ang=1").get()?.n, 439);
  assert.equal(db.prepare("SELECT count(DISTINCT l.ang) AS n FROM display_line d JOIN canonical_line l ON l.id=d.id WHERE d.work='contributor:banidb:22'").get()?.n, 40);
  const { gateway, close } = await openGateway(path);
  const other = await gateway.separateVaar();
  assert.equal(other.length, 352);
  assert.ok(other.every(line => line.contributorId === 'contributor:banidb:49'));
  const vaars = await gateway.contributorUnits('contributor:banidb:22', 'source:B', 2000, 0);
  assert.equal(vaars.length, 911);
  assert.ok(vaars.every(unit => unit.contributorId === 'contributor:banidb:22'));
  // Vaar 1 read through: 439 lines, none of the other work among them, Pauri 24 straight after Pauri 23.
  const vaar1 = await gateway.getLines(1, 'source:B');
  assert.equal(vaar1.length, 439);
  assert.ok(vaar1.every(line => line.contributorId === 'contributor:banidb:22'));
  assert.equal(await gateway.adjacent('unit:banidb:B:shabad:40023', 1), 'unit:banidb:B:shabad:40024');
  assert.equal(await gateway.adjacent('unit:banidb:B:shabad:40024', -1), 'unit:banidb:B:shabad:40023');
  const order = [...new Set(vaar1.map(line => line.textUnitId))];
  assert.equal(order.indexOf('unit:banidb:B:shabad:40024') - order.indexOf('unit:banidb:B:shabad:40023'), 1);
  close();
});

test("editors' titles are kept for reading and never used as a name, a search result or a count", async () => {
  const { gateway, close } = await openGateway(path);
  const editorial = new Set((db.prepare("SELECT id FROM display_line WHERE role='editorial'").all() as Array<{ id: string }>).map(found => found.id));
  assert.equal(editorial.size, 911);
  const vaars = await gateway.contributorUnits('contributor:banidb:22', 'source:B', 2000, 0);
  assert.equal(vaars.filter(unit => unit.openingLineId && editorial.has(unit.openingLineId)).length, 0);
  const onlyTitle = vaars.filter(unit => unit.previewIsHeading).map(unit => unit.id).sort();
  assert.deepEqual(onlyTitle, ['unit:banidb:B:shabad:40889', 'unit:banidb:B:shabad:40908']);
  const shown = (await gateway.getTextUnit(vaars[0].id)).lines as Array<{ id: string; displayRole?: string }>;
  assert.ok(shown.some(line => editorial.has(line.id) && line.displayRole === 'editorial'));
  close();
});
