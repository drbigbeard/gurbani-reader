#!/usr/bin/env node
// Records what TGGSP's English said for each passage when the owner's division was applied.
//
// The build compares every later TGGSP pull with this record. Where a passage differs, the
// owner's text is kept and the build stops with a list, so that the owner decides what to do.
// After the owner has decided (and the owner layer has been changed if the owner wanted that),
// run this with --accept to record the decision for that passage.
//
// Usage: node scripts/owner-layer-baseline.mjs <build report.json> [--accept <passage> ...]
//   With no --accept: adds a record for passages that have none. Existing records are never changed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../data/owner-layer/tggsp-approved-baseline.json', import.meta.url);
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const fingerprints = report.ownerLayer?.fingerprints ?? {};
const accept = new Set(process.argv.slice(3).filter(value => value !== '--accept'));
const baseline = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8'))
  : { about: "Fingerprint of TGGSP's English for each passage the owner has divided, as it was when the division was applied. A TGGSP pull that differs is a conflict for the owner to resolve; the owner's text is never overwritten.", passages: {} };
const today = new Date().toISOString().slice(0, 10);
let added = 0, accepted = 0;
for (const [passage, fingerprint] of Object.entries(fingerprints)) {
  if (!baseline.passages[passage]) { baseline.passages[passage] = { fingerprint, approved: today }; added += 1; }
  else if (accept.has(passage) && baseline.passages[passage].fingerprint !== fingerprint) {
    baseline.passages[passage] = { fingerprint, approved: baseline.passages[passage].approved, conflictResolved: today }; accepted += 1;
  }
}
const unknown = [...accept].filter(passage => !fingerprints[passage]);
if (unknown.length) throw new Error(`Not a divided passage in this report: ${unknown.join(', ')}`);
baseline.passages = Object.fromEntries(Object.entries(baseline.passages).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(file, `${JSON.stringify(baseline, null, 1)}\n`);
console.log(JSON.stringify({ passagesOnRecord: Object.keys(baseline.passages).length, added, accepted }));
