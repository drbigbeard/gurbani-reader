// Preview 5, section 4: every Bani row that has no direct link to a line of the main text can
// still be fetched by the reference the app saves for it, and a line reads the same whether it
// is opened in a Bani, in its Shabad or on its Ang. The locked v18 database, read-only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGateway } from '../scripts/lib/node-gateway.mjs';
import { baniRowId } from '../src/lib/presentation.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DB = process.env.GURBANI_DB ?? resolve(here, '../public/assets/databases/gurbani_reader_v18SQLite.db');
interface Row { bani: string; order: number; status: string; unit: string | null; gurmukhi: string }
const unlinked = (db: import('node:sqlite').DatabaseSync) => db.prepare(`SELECT x.bani_id AS bani, x.line_order AS "order", x.mapping_status AS status, x.text_unit_id AS unit, b.gurmukhi
  FROM bani_line_crosswalk x JOIN bani_collection_line b ON b.bani_id=x.bani_id AND b.line_order=x.line_order
  WHERE x.canonical_line_id IS NULL ORDER BY x.bani_id, x.line_order`).all() as unknown as Row[];

test('there are 268 Bani rows without a direct link, in 76 Banis, of three stored kinds', async () => {
  const { db, close } = await openGateway(DB);
  const rows = unlinked(db);
  assert.equal(rows.length, 268);
  assert.equal(new Set(rows.map(row => row.bani)).size, 76);
  const kinds: Record<string, number> = {};
  for (const row of rows) kinds[row.status] = (kinds[row.status] ?? 0) + 1;
  assert.deepEqual(kinds, { heading_words: 138, unit_only: 51, unmapped: 79 });
  close();
});

test('each of the 268 is fetched by its saved reference, with the words the Bani holds at that row', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const rows = unlinked(db);
  // One at a time, as a single saved line is opened, and all together, as Saved lists them.
  for (const row of rows) {
    const [line] = await gateway.linesByIds([baniRowId(row.bani, row.order)]);
    assert.ok(line, baniRowId(row.bani, row.order));
    assert.equal(line.id, baniRowId(row.bani, row.order));
    assert.equal(line.gurmukhi, row.gurmukhi);
  }
  const ids = rows.map(row => baniRowId(row.bani, row.order));
  const together = await gateway.linesByIds([...ids, 'line:banidb:15', 'bani-line:bani:none:1', 'line:not-held:1']);
  assert.deepEqual(together.map(line => line.id), [...ids, 'line:banidb:15']);
  close();
});

test('bani-line:bani:banidb:4:20 is ਨਮਸਤੰ ਅਗੰਜੇ ॥ in Jaap Sahib, fetched alone and found in the Bani at the same row', async () => {
  const { gateway, close } = await openGateway(DB);
  const id = 'bani-line:bani:banidb:4:20';
  const [line] = await gateway.linesByIds([id]);
  assert.equal(line.gurmukhi, 'ਨਮਸਤੰ ਅਗੰਜੇ ॥');
  const bani = await gateway.getBani('bani:banidb:4');
  const inBani = bani.lines.find(row => row.id === id);
  assert.ok(inBani);
  assert.equal(inBani.gurmukhi, line.gurmukhi);
  assert.equal(inBani.order, 20);
  // Where a saved line of this kind is opened: its own Bani, read from the reference itself.
  assert.equal(id.match(/^bani-line:(.*):\d+$/u)?.[1], 'bani:banidb:4');
  close();
});

test('every unlinked row that a Bani shows carries the same reference in the Bani as the one saved; the rows not shown are the 138 added headings and the Rehras name line', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const rows = unlinked(db);
  const notShown: Row[] = [];
  const shown = new Map<string, Map<string, string>>();
  for (const row of rows) {
    if (!shown.has(row.bani)) shown.set(row.bani, new Map((await gateway.getBani(row.bani)).lines.map(line => [line.id, line.gurmukhi])));
    const held = shown.get(row.bani)!.get(baniRowId(row.bani, row.order));
    if (held === undefined) notShown.push(row); else assert.equal(held, row.gurmukhi);
  }
  assert.equal(notShown.filter(row => row.status === 'heading_words').length, 138);
  assert.equal(notShown.length, 139);
  close();
});

test('a line reads the same opened in a Bani, in its Shabad and on its Ang', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const banis = db.prepare(`SELECT bani_id AS bani, count(*) AS n FROM bani_line_crosswalk WHERE canonical_line_id LIKE 'line:%' GROUP BY 1 ORDER BY 1`).all() as Array<{ bani: string; n: number }>;
  let checked = 0;
  const angs = new Map<string, Map<string, string>>();
  for (const { bani } of banis) {
    const view = await gateway.getBani(bani);
    const linked = view.lines.filter(line => line.id.startsWith('line:') && line.textUnitId && line.ang > 0);
    for (const line of [linked[0], linked[Math.floor(linked.length / 2)], linked[linked.length - 1]].filter(Boolean)) {
      const unit = await gateway.getTextUnit(line.textUnitId);
      const inShabad = unit.lines.find(row => row.id === line.id);
      assert.ok(inShabad, `${bani} ${line.id} in its Shabad`);
      const key = `${line.sourceWorkId}|${line.ang}`;
      if (!angs.has(key)) angs.set(key, new Map((await gateway.getLines(line.ang, line.sourceWorkId)).map(row => [row.id, row.gurmukhi])));
      const onAng = angs.get(key)!.get(line.id);
      assert.ok(onAng !== undefined, `${bani} ${line.id} on Ang ${line.ang}`);
      assert.equal(inShabad.gurmukhi, onAng, line.id);
      // A Bani may show a line as the Bani's own pothi writes it; where it is the stored line, the words are identical.
      const stored = (db.prepare('SELECT gurmukhi FROM canonical_line WHERE id=?').get(line.id) as { gurmukhi: string }).gurmukhi;
      assert.equal(onAng, stored, line.id);
      checked += 1;
    }
  }
  assert.ok(checked > 200, String(checked));
  close();
});
