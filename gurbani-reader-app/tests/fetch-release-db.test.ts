import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
// @ts-expect-error plain JavaScript build script
import { RELEASE_DB, installReleaseDatabase } from '../scripts/fetch-release-db.mjs';

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'release-db-'));
  const database = Buffer.from('approved reading database');
  const archive = gzipSync(database);
  writeFileSync(join(dir, 'db.gz'), archive);
  return { dir, database, archivePath: join(dir, 'db.gz'), output: join(dir, 'out', 'reading.db'),
    source: { url: 'unused', archiveSha256: sha(archive), databaseSha256: sha(database) } };
}

test('the pinned release is the v16 database (every Bani line tied to its line of Guru Granth Sahib)', () => {
  assert.equal(RELEASE_DB.databaseSha256, '1eb7a57e33fea6807833dcffaa5fea4a3203e55d6aa83fc11ba1dd9d063cf012');
  assert.match(RELEASE_DB.url, /^https:\/\/github\.com\/drbigbeard\/gurbani-reader\/releases\/download\/corpus-v16-2026-12\//);
});

test('a verified archive is installed, and a second run reuses it', async () => {
  const f = fixture();
  const first = await installReleaseDatabase(f.output, f.source, f.archivePath);
  assert.equal(first.reused, false);
  assert.deepEqual(readFileSync(f.output), f.database);
  assert.deepEqual(readdirSync(join(f.dir, 'out')), ['reading.db'], 'no temporary files are left behind');
  assert.equal((await installReleaseDatabase(f.output, f.source, join(f.dir, 'missing.gz'))).reused, true);
});

test('a tampered archive is rejected and nothing is installed', async () => {
  const f = fixture();
  await assert.rejects(
    installReleaseDatabase(f.output, { ...f.source, archiveSha256: '0'.repeat(64) }, f.archivePath),
    /archive checksum mismatch/);
  assert.equal(existsSync(f.output), false);
});

test('an archive whose contents differ from the approved database is rejected', async () => {
  const f = fixture();
  await assert.rejects(
    installReleaseDatabase(f.output, { ...f.source, databaseSha256: 'f'.repeat(64) }, f.archivePath),
    /Reading database checksum mismatch/);
  assert.equal(existsSync(f.output), false);
  assert.deepEqual(readdirSync(join(f.dir, 'out')), []);
});
