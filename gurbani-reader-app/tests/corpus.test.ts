// Runs the app's search helpers against a real reading database.
// Set GURBANI_DB to a v10 database file; the tests are skipped without it.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  buildGurmukhiFtsQuery,
  gurmukhiInitialGlob,
  normalizeGurmukhi,
} from '../src/lib/search-core.ts';

const path = process.env.GURBANI_DB ?? 'public/assets/databases/gurbani_reader_v18SQLite.db';
const skip = existsSync(path) ? false : `no database at ${path}`;
const db = skip ? null : new DatabaseSync(path, { readOnly: true });
const ANG_ORDER = 'ORDER BY line_order, CAST(upstream_id AS INTEGER), id';

test('a word typed on the built-in keyboard finds the same lines as the stored spelling', { skip }, () => {
  const count = (typed: string) => Number(db!.prepare(
    'SELECT COUNT(*) AS n FROM line_search_fts WHERE line_search_fts MATCH ?').get(buildGurmukhiFtsQuery(typed))!.n);
  assert.ok(count('ਇਕ') > 1000);
  assert.equal(count('ੲਿਕ'), count('ਇਕ'));
  assert.equal(count('ਅਾਪੇ'), count('ਆਪੇ'));
});

test('first letters typed with ੳ ਅ ੲ find vowel-initial lines', { skip }, () => {
  const find = (typed: string) => db!.prepare(
    `SELECT l.gurmukhi FROM line_search_index idx JOIN canonical_line l ON l.id = idx.line_id
     WHERE idx.initials_gurmukhi GLOB ? LIMIT 50`).all(`${gurmukhiInitialGlob(normalizeGurmukhi(typed).replaceAll(' ', ''))}*`)
    .map(row => String(row.gurmukhi));
  assert.ok(find('ੲਹਬੲਹਸਭ').some(line => line.startsWith('ਇਕਨਾ ਹੁਕਮੀ ਬਖਸੀਸ')));
  assert.ok(find('ਅਬਅਹਖ').some(line => line.startsWith('ਆਪੇ ਬੀਜਿ ਆਪੇ ਹੀ ਖਾਹੁ')));
  assert.ok(find('ਸਨਕਪ').length > 0, 'consonant-only queries still work');
});

test('reading by number returns every line, in a stable order', { skip }, () => {
  const lines = (source: string, ang: number) => db!.prepare(
    `SELECT id FROM canonical_line WHERE source_work_id = ? AND ang = ? AND contributor_id IS NOT 'contributor:banidb:49' ${ANG_ORDER}`).all(source, ang).map(row => String(row.id));
  assert.equal(lines('source:B', 1).length, 439, 'Bhai Gurdas Vaar 1 is no longer cut at 120 lines');
  const ang3 = lines('source:G', 3);
  const position = (id: string) => ang3.indexOf(`line:banidb:${id}`);
  assert.ok(position('99') >= 0 && position('99') < position('100'), 'line 99 comes before 100');
  for (let ang = 1; ang <= 1430; ang += 97) {
    const total = Number(db!.prepare(
      "SELECT COUNT(*) AS n FROM canonical_line WHERE source_work_id='source:G' AND ang = ?").get(ang)!.n);
    assert.equal(lines('source:G', ang).length, total);
  }
});

test('a passage-level translation is identified as such for search results', { skip }, () => {
  const row = db!.prepare(
    `SELECT a.translation_scope AS scope, length(a.literal_translation_en) AS size,
       (SELECT COUNT(DISTINCT pm.canonical_line_id) FROM tggsp_line_alignment pa
        JOIN tggsp_line_member pm ON pm.alignment_id = pa.id
        WHERE pa.collection_code = a.collection_code AND pa.section_id = a.section_id
          AND pa.subsection_id = a.subsection_id) AS passageLines
     FROM tggsp_line_member tm JOIN tggsp_line_alignment a ON a.id = tm.alignment_id
     WHERE tm.canonical_line_id = 'line:banidb:496' AND lower(a.literal_translation_en) LIKE '%creative%'`).get()!;
  assert.notEqual(row.scope, 'line');
  assert.ok(Number(row.size) > 1000 && Number(row.passageLines) > 1);
});
