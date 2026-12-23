// Review tool: runs the app's own identity rule (src/lib/shabad-identity.ts) over every line of
// the reading database and writes the owner's review queue. Read-only. Changes nothing.
// Usage: node scripts/identity-review.mjs [database] [output folder]
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { identifyUnits, contributorLabel } from '../src/lib/shabad-identity.ts';

const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const dbPath = resolve(args[0] ?? process.env.GURBANI_DB ?? 'public/assets/databases/gurbani_reader_v18SQLite.db');
const out = resolve(args[1] ?? '../working/preview3/identity');
const writing = process.argv[1]?.endsWith('identity-review.mjs');
if (writing) mkdirSync(out, { recursive: true });
const db = new DatabaseSync(dbPath, { readOnly: true });
export const IDENTITY_SQL = `SELECT l.id, l.text_unit_id AS unitId, d.work, l.ang, l.gurmukhi, d.role AS provisional, d.lead, d.pos,
  COALESCE(t.content,'') AS gloss, COALESCE(l.contributor_id,'') AS contributorId, COALESCE(c.preferred_name,'') AS contributorName
  FROM display_line d JOIN canonical_line l ON l.id=d.id LEFT JOIN contributor c ON c.id=l.contributor_id
  LEFT JOIN line_translation t ON t.canonical_line_id=l.id AND t.provider='banidb' AND t.language='en' ORDER BY d.pos`;
const rows = db.prepare(IDENTITY_SQL).all();
const units = identifyUnits(rows);
const byId = new Map(rows.map((row, index) => [row.id, index]));
const tsv = (name, header, lines) => writing && writeFileSync(resolve(out, name), [header.join('\t'), ...lines.map(line => line.map(cell => String(cell ?? '').replace(/[\t\n]/gu, ' ')).join('\t'))].join('\n') + '\n');
const context = (index, span = 2) => rows.slice(Math.max(0, index - span), index + span + 1).map(row => (row.id === rows[index].id ? '>> ' : '') + row.gurmukhi).join(' ⏎ ');

const counts = {}; const changed = []; const openings = []; const noOpening = []; const mixed = []; const rahaoMany = []; const rahaoUnverified = []; const crossing = [];
let openingDiffers = 0;
for (const unit of units.values()) {
  for (const [id, found] of unit.roles) {
    const key = `${unit.work} ${found.role}`; counts[key] = (counts[key] ?? 0) + 1;
    const row = rows[byId.get(id)];
    const was = row.provisional === 'text' ? 'gurbani' : row.provisional;
    const now = found.role === 'label' ? 'heading' : found.role === 'rahao' ? 'gurbani' : found.role;
    if (was !== now) changed.push([id, unit.work, row.ang, row.provisional, found.role, row.gurmukhi, row.gloss, context(byId.get(id))]);
  }
  const lead = rows.find(row => row.unitId === unit.unitId && row.lead === 1);
  const opening = unit.openingLineId ? rows[byId.get(unit.openingLineId)] : null;
  if (opening && lead && lead.id !== opening.id) { openingDiffers += 1; openings.push([unit.unitId, unit.work, opening.ang, lead.id, lead.gurmukhi, opening.id, opening.gurmukhi]); }
  if (!opening) { const f = rows[byId.get(unit.fallbackLineId)]; noOpening.push([unit.unitId, unit.work, f.ang, unit.lineCount, f.id, f.gurmukhi, context(byId.get(f.id), 3)]); }
  if (unit.contributors.length > 1) mixed.push([unit.unitId, unit.work, unit.firstAng, unit.lastAng, contributorLabel(unit), opening?.gurmukhi ?? '']);
  if (unit.rahao.length > 1) rahaoMany.push([unit.unitId, unit.work, unit.firstAng, unit.rahao.length, unit.rahao.map(span => span.lineIds.map(id => rows[byId.get(id)].gurmukhi).join(' / ')).join(' ‖ ')]);
  for (const span of unit.rahao) if (!span.verified) rahaoUnverified.push([unit.unitId, unit.firstAng, span.lineIds.join(' '), context(byId.get(span.lineIds[0]), 4)]);
  if (unit.firstAng !== unit.lastAng) crossing.push(unit.unitId);
}
tsv('01-roles-changed.tsv', ['Line', 'Work', 'Ang or Vaar', 'Database role', 'Role now shown', 'Gurmukhi', 'Provider gloss (signal only)', 'Context (>> marks the line)'], changed);
tsv('02-openings-changed.tsv', ['Unit', 'Work', 'Ang or Vaar', 'Database opening line', 'Its text', 'Opening line now', 'Its text'], openings);
tsv('03-units-without-opening.tsv', ['Unit', 'Work', 'Ang or Vaar', 'Lines', 'First line', 'Its text', 'Context'], noOpening);
tsv('04-units-several-contributors.tsv', ['Unit', 'Work', 'First Ang', 'Last Ang', 'Contributors in order of appearance', 'Opening line'], mixed);
tsv('05-units-several-rahao.tsv', ['Unit', 'Work', 'Ang', 'Rahao verses', 'Their lines'], rahaoMany);
tsv('06-rahao-start-not-fixed.tsv', ['Unit', 'Ang', 'Line', 'Context'], rahaoUnverified);
const withRahao = [...units.values()].filter(unit => unit.rahao.length);
const multiLine = withRahao.filter(unit => unit.rahao.some(span => span.lineIds.length > 1)).length;
const summary = { database: dbPath.split('/').pop(), lines: rows.length, units: units.size, unitsGuruGranthSahib: [...units.values()].filter(u => u.work === 'source:G').length,
  roles: counts, rolesChangedFromDatabase: changed.length, openingsChangedFromDatabase: openingDiffers, unitsWithoutOpening: noOpening.length,
  unitsSeveralContributors: mixed.length, unitsWithRahao: withRahao.length, unitsWithRahaoOfSeveralLines: multiLine, unitsSeveralRahao: rahaoMany.length,
  rahaoStartNotFixed: rahaoUnverified.length, unitsCrossingAnAng: crossing.length, unitsCrossingAnAngGuruGranthSahib: crossing.filter(id => units.get(id).work === 'source:G').length };
if (writing) writeFileSync(resolve(out, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
// The compact index the app's search ranks by: reading positions (display_line.pos) of every
// opening line, every line of a Rahao verse and every title line. Made by the same rule, from the
// same database, and tied to that database by its refresh receipt. tests/identity-index.test.ts
// rebuilds it and fails if the stored copy differs.
const receipt = db.prepare('SELECT * FROM refresh_receipt').get();
const pos = id => rows[byId.get(id)].pos;
const index = { database: receipt.locked_hash, version: 18, opening: [], rahao: [], title: [] };
for (const unit of units.values()) {
  if (unit.openingLineId) index.opening.push(pos(unit.openingLineId));
  for (const [id, found] of unit.roles) {
    if (found.role === 'rahao') index.rahao.push(pos(id));
    if (found.role === 'heading' || found.role === 'label') index.title.push(pos(id));
  }
}
for (const key of ['opening', 'rahao', 'title']) index[key].sort((a, b) => a - b);
if (process.argv.includes('--write-index')) writeFileSync(resolve('src/lib/shabad-identity-index.json'), JSON.stringify(index) + '\n');
export const builtIndex = index;
export const reviewSummary = summary;
if (writing) console.log(JSON.stringify(summary, null, 1));
