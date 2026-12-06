#!/usr/bin/env node
// v16: v15, with every line of every named Bani tied to its line of Guru Granth Sahib.
//
// v15 put TGGSP English on every line of Guru Granth Sahib that a TGGSP passage covers. The Bani
// screens (Sohila, Rehras, the Vars) still showed BaniDB English on some of those very lines,
// because a Bani is stored as BaniDB's own copy and 2,500 of its lines had no tie to the main
// text, and a few were tied to the wrong line. See scripts/place-bani-lines.mjs.
//
//  1. Runs the whole v15 build, unchanged (scripts/upgrade-mobile-db-v15.mjs). If that build
//     stops (a TGGSP passage not placed, or a conflict with text the owner has settled), this
//     one stops too. There is no switch to carry on regardless.
//  2. Places every Bani line by its position in the Bani and rebuilds bani_line_crosswalk; adds
//     the table bani_line_member for Bani lines that join lines, are part of a line, or are a
//     heading BaniDB adds.
//  3. Walks every Bani as the app shows it (scripts/audit-bani-coverage.mjs). If any line would
//     show BaniDB where its line of Guru Granth Sahib has TGGSP English, no database is written.
//
// Usage: node scripts/upgrade-mobile-db-v16.mjs <v11 db> <v16 db> <BaniDB snapshot folder> <TGGSP capture folder> [report.json]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { auditBaniCoverage } from './audit-bani-coverage.mjs';
import { placeBaniLines } from './place-bani-lines.mjs';

const [input, output, snapshot, capture, reportArgument] = process.argv.slice(2);
if (!input || !output || !snapshot || !capture) throw new Error('Usage: node scripts/upgrade-mobile-db-v16.mjs <v11 db> <v16 db> <BaniDB snapshot folder> <TGGSP capture folder> [report.json]');
const outputPath = resolve(output);
const reportPath = reportArgument ? resolve(reportArgument) : null;
const buildingPath = `${outputPath}.v16-building`;
const v15ReportPath = `${outputPath}.v15-steps.json`;
const clear = () => { for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${buildingPath}${suffix}`, { force: true }); rmSync(v15ReportPath, { force: true }); };
clear();

// 1. The v15 build, as it is.
const v15 = spawnSync(process.execPath, [fileURLToPath(new URL('./upgrade-mobile-db-v15.mjs', import.meta.url)), resolve(input), buildingPath, resolve(snapshot), resolve(capture), v15ReportPath],
  { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
if (v15.status !== 0) {
  process.stderr.write(v15.stderr);
  if (reportPath && existsSync(v15ReportPath)) writeFileSync(reportPath, readFileSync(v15ReportPath));
  clear();
  throw new Error('The v15 steps stopped; no v16 database was written. The reason is above.');
}
const v15Report = JSON.parse(readFileSync(v15ReportPath, 'utf8'));

const db = new DatabaseSync(buildingPath);
try {
  // 2. Bani lines.
  db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;');
  const baniLines = placeBaniLines(db);
  const metadata = db.prepare('INSERT OR REPLACE INTO metadata(key,value) VALUES (?,?)');
  metadata.run('schema_release', 'v16');
  metadata.run('bani_lines', `v16: ${baniLines.tied} of ${baniLines.lines} lines of ${baniLines.banis} Banis tied to their line of Guru Granth Sahib by position; `
    + `${baniLines.headingWords} added headings; ${baniLines.joined.length} joined; ${baniLines.splitLines.length} parts of a line; ${baniLines.open.length} open`);
  db.exec('COMMIT');

  // 3. The Banis as the app shows them.
  const baniCheck = auditBaniCoverage(db);
  const { fingerprints, ...ownerLayer } = v15Report.ownerLayer ?? {};
  const report = { ...v15Report, ownerLayer, baniLines, baniCheck };
  if (baniLines.open.length || baniCheck.failures.length) {
    if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ status: 'stopped: Bani lines would show BaniDB where TGGSP English exists, or could not be placed', baniLines, baniCheck }, null, 1)}\n`);
    throw new Error(`${baniCheck.failures.length} Bani line(s) fail the Bani check and ${baniLines.open.length} could not be placed with certainty. No database was written. `
      + `First: ${[...baniCheck.failures, ...baniLines.open].slice(0, 5).map(row => `${row.bani} line ${row.line} (${row.reason ?? row.why})`).join('; ')}`);
  }
  db.exec('PRAGMA journal_mode=DELETE; VACUUM; ANALYZE;');
  const integrity = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
  if (integrity !== 'ok') throw new Error(`SQLite integrity check failed: ${integrity}`);
  db.close();
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${outputPath}${suffix}`, { force: true });
  renameSync(buildingPath, outputPath);
  if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 1)}\n`);
  rmSync(v15ReportPath, { force: true });
  console.log(JSON.stringify({ status: 'pass', v15Steps: 'pass',
    baniLines: { banis: baniLines.banis, lines: baniLines.lines, tied: baniLines.tied, tiedBefore: baniLines.tiedBefore, newlyTied: baniLines.newlyTied,
      movedFromAWrongLine: baniLines.movedFromAWrongLine.length, addedHeadings: baniLines.headingWords, joined: baniLines.joined.length, partsOfALine: baniLines.splitLines.length,
      how: baniLines.how, notTied: baniLines.notTied, open: baniLines.open.length },
    baniCheck: { status: baniCheck.status, lines: baniCheck.lines, show: baniCheck.show, leftOnBaniDb: baniCheck.leftOnBaniDb } }, null, 2));
} catch (error) {
  try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
  try { db.close(); } catch { /* already closed */ }
  clear();
  throw error;
}
