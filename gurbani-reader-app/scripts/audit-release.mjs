#!/usr/bin/env node
// The release audit: the data and library audits carried forward from v0.16, then the
// checks that belong to the December 2026 redesign.
import { spawnSync } from 'node:child_process';

// The Banis as the app shows them: no line may show BaniDB where its line of Guru Granth Sahib has TGGSP English.
const baniCheck = ['scripts/audit-bani-coverage.mjs', 'public/assets/databases/gurbani_reader_v16SQLite.db'];

for (const script of [
  'scripts/audit-v015.mjs', 'scripts/audit-themes-v016.mjs', 'scripts/audit-backup-v016.mjs',
  'scripts/audit-filters-v016-rc2.mjs', 'scripts/audit-feedback-v016-rc3.mjs', 'scripts/audit-v016-rc4.mjs',
  'scripts/audit-v016-rc5.mjs', 'scripts/audit-redesign.mjs', baniCheck,
]) {
  const result = spawnSync(process.execPath, [script].flat(), { cwd: new URL('../', import.meta.url), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error(`${[script].flat()[0]} failed`);
}
console.log('\nRelease audit passed.');
