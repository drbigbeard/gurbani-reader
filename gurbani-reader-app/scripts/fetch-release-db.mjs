#!/usr/bin/env node
// Installs the approved reading database from a pinned, checksummed release asset.
//
// Builds used to regenerate the database by fetching BaniDB live. Upstream text is
// corrected from time to time, so that fetch stopped matching its own checksum and
// no build could complete. The database below is byte-for-byte the one shipped in
// v0.16 RC7 with every captured TGGSP passage placed and the owner's approved reviews (v15). A new corpus is adopted deliberately: publish a new asset, review the
// differences, then change the three constants here.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

export const RELEASE_DB = {
  url: 'https://github.com/drbigbeard/gurbani-reader/releases/download/corpus-v15-2026-12/gurbani_reader_v15SQLite.db.gz',
  archiveSha256: '69bd27fc9ddfdac03b34bda56ac3244e95a34d80175c052db53953b6028d5f73',
  databaseSha256: 'd9aaf321c21bc14e6734c1c94683938a113b6606fc976fd894cf0cf0e918e917',
};

export async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function installReleaseDatabase(outputPath, source = RELEASE_DB, archiveSource = process.env.GURBANI_DB_ARCHIVE) {
  const output = resolve(outputPath);
  if (existsSync(output) && (await sha256File(output)) === source.databaseSha256)
    return { outputPath: output, sha256: source.databaseSha256, reused: true };

  mkdirSync(dirname(output), { recursive: true });
  const archive = `${output}.download.gz`;
  const building = `${output}.building`;
  try {
    if (archiveSource) {
      await pipeline(createReadStream(resolve(archiveSource)), createWriteStream(archive));
    } else {
      const response = await fetch(source.url, { redirect: 'follow' });
      if (!response.ok || !response.body)
        throw new Error(`Reading database download failed: HTTP ${response.status} from ${source.url}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(archive));
    }
    const archiveSha = await sha256File(archive);
    if (archiveSha !== source.archiveSha256)
      throw new Error(`Reading database archive checksum mismatch: expected ${source.archiveSha256}, received ${archiveSha}`);
    await pipeline(createReadStream(archive), createGunzip(), createWriteStream(building));
    const databaseSha = await sha256File(building);
    if (databaseSha !== source.databaseSha256)
      throw new Error(`Reading database checksum mismatch: expected ${source.databaseSha256}, received ${databaseSha}`);
    // Only a fully verified file ever appears under the final name.
    renameSync(building, output);
    return { outputPath: output, sha256: databaseSha, reused: false };
  } finally {
    rmSync(archive, { force: true });
    rmSync(building, { force: true });
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  const target = process.argv[2] ?? 'public/assets/databases/gurbani_reader_v15SQLite.db';
  console.log(JSON.stringify(await installReleaseDatabase(target), null, 2));
}
