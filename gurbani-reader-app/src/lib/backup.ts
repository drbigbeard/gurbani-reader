import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { PersonalData, ReaderPreferences } from './persistence';
import { HEARD_KEPT, HISTORY_KEPT, SEARCHES_KEPT } from './personal-changes';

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
  if (data.length>MAX_BACKUP_CHARACTERS) throw new Error('This backup is too large to restore.');
  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({ path: name, data, directory: Directory.Cache, encoding: Encoding.UTF8 });
    const uri = await Filesystem.getUri({ path: name, directory: Directory.Cache });
    await Share.share({ title: 'Shabad Sojhi backup', text: 'Bookmarks, notes, collections and preferences', url: uri.uri, dialogTitle: 'Save or share backup' });
    return;
  }
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
}

export const MAX_BACKUP_CHARACTERS = 20_000_000;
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
  if (!isRecord(parsed) || parsed.format !== 'gurbani-reader-backup' || (parsed.version !== 1 && parsed.version !== 2) || !isRecord(parsed.personal) || !isRecord(parsed.preferences))
    throw new Error('This file is not a Shabad Sojhi backup.');
  const personal = parsed.personal as unknown as Record<string, unknown>;
  const strings = (item:unknown,...fields:string[])=>isRecord(item)&&fields.every(field=>typeof item[field]==='string');
  const line = (v:unknown)=>isRecord(v)&&(v.lineId===null||typeof v.lineId==='string');
  const origin = (v:unknown)=>isRecord(v)&&strings(v,'id','subtitle')&&['ang','vaar','bani','shabad'].includes(String(v.kind));
  const place = (v:unknown)=>isRecord(v)&&origin(v)&&strings(v,'title','at')&&line(v)&&typeof v.fraction==='number'&&v.fraction>=0&&v.fraction<=1;
  const prefs=parsed.preferences as unknown as Record<string, unknown>;
  if (!Object.keys(personal).some(k=>['notes','bookmarks','history','collections','savedTerms','myBaniIds'].includes(k)))
    throw new Error('The backup contains no recognisable personal data.');
  for(const key of ['textScale','transliterationScale','interpretationScale','lineSpacing','autoScrollSpeed']){
    const n=prefs[key];
    if(n!==undefined&&(typeof n!=='number'||!Number.isFinite(n)||n<=0||n>(key==='autoScrollSpeed'?120:5)))throw new Error('Invalid reading size or speed.');
  }
  for(const key of ['showGurmukhi','showMeaning','keepAwake','showTransliteration','wordMode']){
    if(prefs[key]!==undefined&&typeof prefs[key]!=='boolean')throw new Error('Invalid reading preference.');
  }
  if(prefs.look!==undefined&&!['auto','night','paper'].includes(String(prefs.look)))throw new Error('Invalid appearance.');
  const options:Record<string,string[]> = {
    translationSource:['off','banidb','tggsp'], tggspLanguage:['english','panjabi','both'],
    transliterationSource:['banidb','tggsp'],transliterationStyle:['banidb','tggsp'],
    readerMode:['reading','study'],theme:['light','paper','sepia','dark','black'],
    accent:['indigo','burgundy','slate','forest'],gurmukhiWeight:['normal','bold'],look:['paper','night','auto'],
  };
  for (const [key,values] of Object.entries(options)) if(key in prefs && !values.some(v=>v===prefs[key])) throw new Error('Invalid preference '+key);
  const shape:Record<string,(v:unknown)=>boolean>={
    seenGuideTips:stringList,homeOrder:stringList,hiddenHomeModules:stringList,
    filterViews:v=>isRecord(v)&&isRecord(v.search)&&isRecord(v.browse),
    providerLayerVisibility:v=>isRecord(v)&&Object.values(v).every(item=>typeof item==='boolean'),
    baniOrderVersion:v=>Number.isSafeInteger(v), showProviderLayers:v=>typeof v==='boolean',
    showWordAnalysis:v=>typeof v==='boolean', onboardingComplete:v=>typeof v==='boolean',showExperimentalFeatures:v=>typeof v==='boolean',
    gurmukhiColor:v=>typeof v==='string',latinColor:v=>typeof v==='string',backgroundColor:v=>typeof v==='string',
  };
  for(const [key,valid] of Object.entries(shape))if(key in prefs&&!valid(prefs[key]))throw new Error('Invalid preference '+key);
  if(prefs.showGurmukhi===false&&prefs.showTransliteration===false&&prefs.showMeaning===false)throw new Error('No reading layer is enabled.');
  const checks: Array<[string, (value: unknown) => boolean]> = [
    ['bookmarks', stringList], ['savedTerms', stringList], ['myBaniIds', stringList],
    ['notes', value => isRecord(value) && Object.values(value).every(item => typeof item === 'string')],
    ['collections', value => recordList(value) && (value as Array<Record<string, unknown>>).every(item => typeof item.id === 'string' && typeof item.title === 'string' && stringList(item.lineIds))],
    ['place',v=>v===null||place(v)],['places',v=>isRecord(v)&&Object.values(v).every(place)],
    ['noteOrigins',v=>isRecord(v)&&Object.values(v).every(origin)],
    ['bookmarkOrigins',v=>isRecord(v)&&Object.values(v).every(origin)],
    ['origins',v=>isRecord(v)&&Object.values(v).every(origin)],
    ['heard',v=>Array.isArray(v)&&v.every(r=>strings(r,'id','textUnitId','at','gurmukhi','where','heardText')&&line(r))],
    ['history',v=>Array.isArray(v)&&v.every(r=>strings(r,'textUnitId','visitedAt')&&line(r))],
    ['searchHistory',v=>Array.isArray(v)&&v.every(r=>strings(r,'id','query','searchedAt'))],
    ['savedSearches',v=>Array.isArray(v)&&v.every(r=>strings(r,'id','query','title'))], ['keertanTests', recordList], ['feedbackRecords', recordList],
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

const once = <T>(rows: readonly T[] | undefined, key: (row: T) => string): T[] => {
  const seen = new Set<string>();
  return (rows ?? []).filter(row => { const k = key(row); if (seen.has(k)) return false; seen.add(k); return true; });
};

/**
 * What a checked backup becomes on this phone. Anything the backup does not hold is filled from
 * the defaults; an entry that appears twice is kept once, the first time it appears; the lists
 * the app caps stay within their caps. No entry is altered, and a reference this version does
 * not recognise is kept as it is, so a later version can still open it.
 */
export function prepareRestore(backup: GurbaniReaderBackup, defaults: { personal: PersonalData; preferences: ReaderPreferences }): { personal: PersonalData; preferences: ReaderPreferences } {
  const personal: PersonalData = { ...defaults.personal, ...backup.personal };
  personal.bookmarks = once(personal.bookmarks, id => id);
  personal.savedTerms = once(personal.savedTerms, id => id);
  personal.myBaniIds = once(personal.myBaniIds, id => id);
  personal.collections = once(personal.collections, row => row.id).map(row => ({ ...row, lineIds: once(row.lineIds, id => id) }));
  personal.history = once(personal.history, row => row.textUnitId).slice(0, HISTORY_KEPT);
  personal.heard = once(personal.heard, row => row.id).slice(0, HEARD_KEPT);
  personal.searchHistory = once(personal.searchHistory, row => row.id).slice(0, SEARCHES_KEPT);
  personal.savedSearches = once(personal.savedSearches, row => row.id);
  return { personal, preferences: { ...defaults.preferences, ...backup.preferences, onboardingComplete: true } };
}
