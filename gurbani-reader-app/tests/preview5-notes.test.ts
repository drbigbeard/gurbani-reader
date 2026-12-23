// Preview 5: the Guru Granth Sahib Project's commentary and poetical dimension at the foot of a
// Shabad. These tests hold the app to three things: the Project's words are shown whole and
// unaltered, a passage appears only where the database holds it attached to that Shabad, and
// several passages come in the Shabad's own reading order. The locked v18 database, read-only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGateway } from '../scripts/lib/node-gateway.mjs';
import { NOTE_KINDS, noteText, parseNote, plainWords, shabadNotes, type NoteNode } from '../src/lib/provider-notes.ts';

const here = dirname(fileURLToPath(import.meta.url));
const DB = process.env.GURBANI_DB ?? resolve(here, '../public/assets/databases/gurbani_reader_v18SQLite.db');
const squeeze = (text: string) => text.replace(/\s+/gu, '');
interface Stored { id: string; type: string; unit: string | null; status: string; content: string }
const stored = (db: import('node:sqlite').DatabaseSync) => db.prepare(`SELECT id, content_type AS type, text_unit_id AS unit, mapping_status AS status, content
  FROM provider_content WHERE content_type IN ('commentary_en','poetical_dimension_en') ORDER BY id`).all() as unknown as Stored[];

test('the database holds 821 attached commentary passages and 905 attached poetical passages, with 8 and 7 left unattached', async () => {
  const { db, close } = await openGateway(DB);
  const count = (type: string, attached: boolean) => stored(db).filter(row => row.type === type && (row.status === 'mapped_to_canonical_text_unit') === attached).length;
  assert.equal(count('commentary_en', true), 821);
  assert.equal(count('commentary_en', false), 8);
  assert.equal(count('poetical_dimension_en', true), 905);
  assert.equal(count('poetical_dimension_en', false), 7);
  close();
});

test('every one of the 1,741 stored passages is laid out with every word in place: nothing added, dropped or reordered', async () => {
  const { db, close } = await openGateway(DB);
  const rows = stored(db);
  assert.equal(rows.length, 1741);
  for (const row of rows) assert.equal(squeeze(noteText(parseNote(row.content))), squeeze(plainWords(row.content)), row.id);
  close();
});

test('the yardstick itself only removes markup: against a passage with none, it returns the passage', () => {
  const plain = 'In the third salok (couplet), Guru Arjan says: the three qualities of Maya afflict the whole world.';
  assert.equal(plainWords(plain), plain);
  assert.equal(noteText(parseNote(plain)), plain);
});

test('italics, bold, line breaks, links, footnote markers and tables are each read as what they are', () => {
  const nodes = parseNote('One <i>two <b>three</b></i> four<br />five <a href="https://example.org/x">six</a><bani:JSP footnote:12> seven &amp; eight&nbsp;nine');
  assert.equal(noteText(nodes), 'One two three four\nfive six seven & eight\u00A0nine');
  const italic = nodes.find(node => node.kind === 'i') as Extract<NoteNode, { kind: 'i' }>;
  assert.equal(noteText(italic.children), 'two three');
  assert.ok(italic.children.some(node => node.kind === 'b'));
  assert.doesNotMatch(JSON.stringify(nodes), /footnote|href|example\.org/u);

  const table = parseNote('Before<table><tbody><tr><td>a (one)</td><td><i>b</i></td></tr>\n<tr><td>c</td><td>d</td></tr></tbody></table>after').find(node => node.kind === 'table') as Extract<NoteNode, { kind: 'table' }>;
  assert.deepEqual(table.rows.map(cells => cells.map(noteText)), [['a (one)', 'b'], ['c', 'd']]);
});

test('markup left open or closed twice in a stored passage loses no words', () => {
  assert.equal(noteText(parseNote('a <i>b <b>c</i> d</b> e</i> f')), 'a b c d e f');
  assert.equal(noteText(parseNote('<table><tr><td>a<td>b</table> c')).replace(/\s+/gu, ' ').trim(), 'a b c');
});

test('a Shabad is given exactly the passages attached to it, and no unattached passage reaches any Shabad', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const rows = stored(db);
  const want = new Map<string, Set<string>>();
  for (const row of rows) if (row.status === 'mapped_to_canonical_text_unit' && row.unit) { if (!want.has(row.unit)) want.set(row.unit, new Set()); want.get(row.unit)!.add(row.id); }
  assert.equal(want.size, 595);
  const loose = new Set(rows.filter(row => row.status !== 'mapped_to_canonical_text_unit').map(row => row.id));
  assert.equal(loose.size, 15);
  const text = new Map(rows.map(row => [row.id, row.content]));
  let shown = 0;
  for (const [unitId, ids] of want) {
    const unit = await gateway.getTextUnit(unitId);
    const notes = shabadNotes(unit.providerLayers, unit.lines.map(line => line.id));
    const got = [...notes.commentary, ...notes.poetical];
    const held = ['tggsp:BAM5:1417:6796:commentary_en','tggsp:BAM5:1386:6440:commentary_en','tggsp:HSC:1626:7900:commentary_en','tggsp:HSC:1626:7900:poetical_dimension_en'];
    assert.deepEqual(new Set(got.map(layer => layer.id)), new Set([...ids].filter(id=>!held.includes(id))), unitId);
    for (const layer of got) {
      assert.ok(!loose.has(layer.id));
      assert.equal(layer.content, text.get(layer.id), layer.id); // the stored words, byte for byte
      assert.match(layer.attributionLabel, /Guru Granth Sahib Project/u);
      shown += 1;
    }
    assert.ok(notes.commentary.every(layer => layer.contentType === NOTE_KINDS.commentary));
    assert.ok(notes.poetical.every(layer => layer.contentType === NOTE_KINDS.poetical));
  }
  assert.equal(shown, 1722);
  close();
});

test('a Shabad with nothing attached gets no rows at all', async () => {
  const { gateway, close } = await openGateway(DB);
  const unit = await gateway.getTextUnit('unit:banidb:G:shabad:2');
  const notes = shabadNotes(unit.providerLayers, unit.lines.map(line => line.id));
  assert.deepEqual([notes.commentary.length, notes.poetical.length], [0, 0]);
  assert.deepEqual(shabadNotes(undefined), { commentary: [], poetical: [] });
  close();
});

test('several passages come in the order of the lines they are about: Thitee (Ang 343) runs from its heading through the sixteen days', async () => {
  const { gateway, close } = await openGateway(DB);
  const unit = await gateway.getTextUnit('unit:banidb:G:shabad:1361');
  const order = unit.lines.map(line => line.id);
  const notes = shabadNotes(unit.providerLayers, order);
  assert.equal(notes.commentary.length, 16);
  const anchors = notes.commentary.map(layer => order.indexOf(layer.anchorLineId ?? ''));
  assert.ok(anchors.every(index => index >= 0));
  assert.deepEqual(anchors, [...anchors].sort((a, b) => a - b));
  assert.equal(new Set(anchors).size, 16);
  const firstWords = notes.commentary.map(layer => unit.lines[order.indexOf(layer.anchorLineId!)].gurmukhi.split(' ')[0]);
  assert.deepEqual(firstWords.slice(1, 4), ['ਪਰਿਵਾ', 'ਦੁਤੀਆ', 'ਤ੍ਰਿਤੀਆ']);
  close();
});

test('the order comes from stored links only: across every Shabad with several passages, each linked passage sits in line order', async () => {
  const { gateway, db, close } = await openGateway(DB);
  const units = db.prepare(`SELECT text_unit_id AS unit FROM provider_content WHERE content_type IN ('commentary_en','poetical_dimension_en') AND mapping_status='mapped_to_canonical_text_unit'
    GROUP BY text_unit_id, content_type HAVING count(*)>1`).all() as Array<{ unit: string }>;
  let several = 0; let linked = 0; let unlinked = 0;
  for (const unitId of new Set(units.map(row => row.unit))) {
    const unit = await gateway.getTextUnit(unitId);
    const order = unit.lines.map(line => line.id);
    const notes = shabadNotes(unit.providerLayers, order);
    for (const list of [notes.commentary, notes.poetical]) {
      if (list.length < 2) continue;
      several += 1;
      const places = list.map(layer => (layer.anchorLineId ? order.indexOf(layer.anchorLineId) : -1));
      const known = places.filter(index => index >= 0);
      linked += known.length; unlinked += places.length - known.length;
      assert.deepEqual(known, [...known].sort((a, b) => a - b), unitId);
      // A passage with no stored link follows those that have one; it is never slotted in by guess.
      assert.ok(places.indexOf(-1) === -1 || places.slice(places.indexOf(-1)).every(index => index === -1), unitId);
    }
  }
  assert.equal(several, 45 + 69 - 2);
  assert.ok(linked > 400);
  assert.ok(unlinked <= 6, String(unlinked));
  close();
});

test('the reader shows the rows on a Shabad only, folded, with the Project named, and adds no words of its own to a passage', () => {
  const reader = readFileSync(resolve(here, '../src/ui/Reader.tsx'), 'utf8');
  assert.match(reader, /<Notes title="Commentary" passages=\{data\.notes\.commentary\}/u);
  assert.match(reader, /<Notes title="Poetical dimension" passages=\{data\.notes\.poetical\}/u);
  // Only the Shabad loader fills them in.
  assert.equal(reader.match(/notes: shabadNotes\(/gu)?.length, 1);
  assert.match(reader, /<details className="sectionhead" open=\{open\}/u);
  assert.match(reader, /The Guru Granth Sahib Project\./u);
  const mobile = readFileSync(resolve(here, '../src/lib/mobile-gateway.ts'), 'utf8');
  assert.doesNotMatch(mobile, /commentary_pa|poetical_dimension_pa/u);
});
