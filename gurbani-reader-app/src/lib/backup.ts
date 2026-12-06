import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { PersonalData, ReaderPreferences } from './persistence';

export interface GurbaniReaderBackup {
  format: 'gurbani-reader-backup';
  version: 1 | 2;
  exportedAt: string;
  referenceModel?: 'portable-upstream-ids';
  personal: PersonalData;
  preferences: ReaderPreferences;
}

export async function exportBackup(personal: PersonalData, preferences: ReaderPreferences): Promise<void> {
  const backup: GurbaniReaderBackup = { format: 'gurbani-reader-backup', version: 2, referenceModel: 'portable-upstream-ids', exportedAt: new Date().toISOString(), personal, preferences };
  const data = JSON.stringify(backup, null, 2); const name = `Shabad-Sojhi-backup-${new Date().toISOString().slice(0, 10)}.json`;
  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({ path: name, data, directory: Directory.Cache, encoding: Encoding.UTF8 });
    const uri = await Filesystem.getUri({ path: name, directory: Directory.Cache });
    await Share.share({ title: 'Shabad Sojhi backup', text: 'Bookmarks, notes, collections and preferences', url: uri.uri, dialogTitle: 'Save or share backup' });
    return;
  }
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
}

const MAX_BACKUP_CHARACTERS = 20_000_000;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const stringList = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string');
const recordList = (value: unknown) => Array.isArray(value) && value.every(isRecord);

/**
 * Reads a backup file and checks its shape before anything is replaced. A field that is
 * present must have the right type; a field that is absent is filled from defaults by the
 * caller. Throws with a plain reason when the file cannot be trusted.
 */
export function parseBackup(text: string): GurbaniReaderBackup {
  if (text.length > MAX_BACKUP_CHARACTERS) throw new Error('This file is too large to be a Shabad Sojhi backup.');
  let parsed: Partial<GurbaniReaderBackup>;
  try { parsed = JSON.parse(text) as Partial<GurbaniReaderBackup>; } catch { throw new Error('This file is not a Shabad Sojhi backup.'); }
  if (!isRecord(parsed) || parsed.format !== 'gurbani-reader-backup' || ![1, 2].includes(Number(parsed.version)) || !isRecord(parsed.personal) || !isRecord(parsed.preferences))
    throw new Error('This file is not a Shabad Sojhi backup.');
  const personal = parsed.personal as unknown as Record<string, unknown>;
  const checks: Array<[string, (value: unknown) => boolean]> = [
    ['bookmarks', stringList], ['savedTerms', stringList], ['myBaniIds', stringList],
    ['notes', value => isRecord(value) && Object.values(value).every(item => typeof item === 'string')],
    ['collections', value => recordList(value) && (value as Array<Record<string, unknown>>).every(item => typeof item.id === 'string' && typeof item.title === 'string' && stringList(item.lineIds))],
    ['history', recordList], ['searchHistory', recordList], ['savedSearches', recordList], ['keertanTests', recordList], ['feedbackRecords', recordList],
    ['lastAngBySource', value => isRecord(value) && Object.values(value).every(item => typeof item === 'number')],
    ['readingPosition', value => value === null || typeof value === 'string'],
  ];
  for (const [field, valid] of checks)
    if (personal[field] !== undefined && !valid(personal[field])) throw new Error(`This backup is damaged (${field}). Nothing was changed.`);
  return parsed as GurbaniReaderBackup;
}

/** What a set of personal data holds, in the words shown to the reader before a replace. */
export function describePersonal(personal: Partial<PersonalData>): string {
  const count = (value: unknown) => (Array.isArray(value) ? value.length : isRecord(value) ? Object.keys(value).length : 0);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return [
    plural(count(personal.bookmarks), 'bookmark', 'bookmarks'),
    plural(count(personal.notes), 'reflection', 'reflections'),
    plural(count(personal.collections), 'collection', 'collections'),
    plural(count(personal.myBaniIds), 'saved Bani', 'saved Banis'),
  ].join(', ');
}
