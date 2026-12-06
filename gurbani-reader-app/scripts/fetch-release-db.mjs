#!/usr/bin/env node
// Installs the approved reading database from a pinned, checksummed release asset.
//
// Builds used to regenerate the database by fetching BaniDB live. Upstream text is
// corrected from time to time, so that fetch stopped matching its own checksum and
// no build could complete. The database below is byte-for-byte the one shipped in
// v0.16 RC5. A new corpus is adopted deliberately: publish a new asset, review the
// differences, then change the three constants here.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

export const RELEASE_DB = {
  url: 'https://github.com/drbigbeard/gurbani-reader/releases/download/corpus-v11.2-2026-12/gurbani_reader_v11SQLite.db.gz',
  archiveSha256: '3db4f5c73f65cb76783559a9aebb546924c95de0047dccfcd118c39e0757e199',
  databaseSha256: 'f79303e3ac66279a6f09dd0d9102f602efbf6b20e9b716a9c898094c358989a6',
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
  const target = process.argv[2] ?? 'public/assets/databases/gurbani_reader_v11SQLite.db';
  console.log(JSON.stringify(await installReleaseDatabase(target), null, 2));
}
