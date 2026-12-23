// The owner's rulings on how Banis, contributors and Raags are named, grouped and ordered.
// Pure: nothing here reads the database, so every rule can be tested.

import type { BaniSummary, ContributorSummary, RaagSummary, TggspCollectionSummary } from '../types';

export const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase();

// ---------- Banis ----------

const NITNEM = ['japji', 'jaap', 'tav-prasad-savaiye', 'benti-chaupai', 'anand', 'rehras', 'kirtan-sohila'];
const COMMON_NAMES: Record<string, string> = {
  japji: 'Jap Ji Sahib',
  jaap: 'Jaap Sahib',
  'shabad-hazare-patshahi-10': 'Shabad Hazare Patshahi 10',
  'tav-prasad-savaiye': 'Tav Prasad Savaiye',
  'benti-chaupai': 'Chaupai Sahib',
  anand: 'Anand Sahib',
  'anand-short': 'Anand Sahib (first five Pauris and the last)',
  rehras: 'Rehras Sahib',
  ardas: 'Ardaas',
  'kirtan-sohila': 'Sohila Sahib',
  sukhmani: 'Sukhmani Sahib',
  sukhmana: 'Sukhmana Sahib',
  salokm9: 'Salok Mahala 9',
  asadivar: 'Asa Di Vaar',
  baarehmaha: 'Barah Maha (Majh, Mahala 5)',
  sidhgosht: 'Sidh Gosht',
  dhakhnioankar: 'Dakhni Oankar',
  bavanakhree: 'Bavan Akhri',
  raagmala: 'Raag Mala',
};
/**
 * The Guru Granth Sahib Project compositions that are the same Bani as one already listed.
 * Checked line by line against the database (working/preview3/editorial/06): JKVM is the same
 * ordered text as Jaitsree Kee Vaar, so it is listed once. VSM3II (the second part of Vaar Sat),
 * Karhale and Ghoria are NOT the same as a listed Bani and are listed, so every line can be reached.
 */
const SAME_AS_BANI: Record<string, string> = {
  JJS: 'japji', ASahib: 'anand', GSukh: 'sukhmani', AKV: 'asadivar', BMM5: 'baarehmaha', Sohila: 'kirtan-sohila',
  SalokMahala9: 'salokm9', Kuchaji: 'kuchji', Suchaji: 'suchji', Gunvanti: 'gunvanti', CBLE: 'chaubole',
  BRH: 'birharre', RAM1P: 'patteelikhee', PM3: 'patteem3', Sadd: 'sadd',
  TGM5: 'thitteem5', TM1: 'thitteem1', THKJ: 'thitteekabirjee', Vanjara: 'vanjaara', VSKJ: 'vaarkabirjee',
  VSM3I: 'vaarsat', JKVM: 'jaitsrikivar', SSMI: 'sirimukhbaakm1a', SSMII: 'sirimukhbaakm1b', SMPK1: 'svaiyem1',
  SMDK2: 'svaiyem2', SMTK: 'svaiyem3', RKV: 'ramkalikivar', SSFJ: 'salokfareed', BKVM5: 'basantkivar',
};
const MAHALA9 = /^Bani Mahala 9 - /u;

export type BaniGroup = 'nitnem' | 'vaaran' | 'bhagat' | 'dasam' | 'other';
export const BANI_GROUPS: Array<[BaniGroup, string]> = [
  ['nitnem', 'Nitnem'], ['vaaran', 'Vars of Guru Granth Sahib'], ['bhagat', 'Bhagat Bani'], ['dasam', 'Dasam Banis'],
];

export interface BaniEntry {
  /** The id the reader opens: a Bani id, or "tggsp:collection:CODE". "mahala9" opens the fifteen. */
  id: string;
  gurmukhi: string;
  name: string;
  detail: string;
  group: BaniGroup;
  /** A Dasam Bani (also true of the Nitnem Banis that are). */
  dasam: boolean;
  order: number;
  /** Other names this Bani is looked for by: the provider's older spelling and well-known names. Never shown. */
  aliases?: string[];
}

/**
 * Names a Bani is commonly asked for by, beside the name shown. One list for Search, the Banis
 * page and the Bani chooser on Words. Proposed, awaiting the owner's approval (DECISIONS.md).
 */
export const BANI_ALIASES: Record<string, string[]> = {
  japji: ['Japji', 'Japuji', 'Jup Ji'],
  jaap: ['Jaap Sahib', 'Jap Sahib Patshahi 10'],
  'tav-prasad-savaiye': ['Tav Prasad Swaiye', 'Tva Prasad Savaiye', 'Savaiye', 'Swayye'],
  'benti-chaupai': ['Benti Chaupai', 'Chopai Sahib', 'Kabyo Bach Benti Chaupai'],
  anand: ['Anand', 'Anandu Sahib'],
  rehras: ['Rehraas', 'Rahras', 'Sodar Rehras', 'So Dar'],
  'kirtan-sohila': ['Kirtan Sohila', 'Keertan Sohila', 'Sohila'],
  sukhmani: ['Sukhmani', 'Sukhmanee'],
  asadivar: ['Asa Ki Vaar', 'Aasaa Dee Vaar', 'Asa Di War'],
  baarehmaha: ['Barah Maha', 'Bara Maha', 'Baramaha', 'Barah Mah Majh'],
  salokm9: ['Salok Mahalla 9', 'Shalok Mehla 9', 'Slok Mahala 9', 'Slok Mahala Nauvan', 'Salok M 9'],
  sidhgosht: ['Sidh Gost', 'Siddh Gosht'],
  dhakhnioankar: ['Dakhni Onkar', 'Oankar', 'Onkar'],
  bavanakhree: ['Bawan Akhri', 'Bavan Akhree'],
  raagmala: ['Ragmala', 'Raagmaala'],
  ardas: ['Ardas'],
};

const MAHALA: Record<string, string> = { pehilaa: '1', dhoojaa: '2', teejaa: '3', chauthhaa: '4', panjavaa: '5' };
const titleCase = (text: string) =>
  text.replace(/\((n|N)\)/gu, 'n').replace(/'/gu, '').toLowerCase()
    .replace(/mahalaa? (pehilaa|dhoojaa|teejaa|chauthhaa|panjavaa)/gu, (_, which: string) => `mahala ${MAHALA[which]}`)
    .replace(/(^|[\s(])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());

export function baniName(row: Pick<BaniSummary, 'token' | 'transliteration'>): string {
  if (COMMON_NAMES[row.token]) return COMMON_NAMES[row.token];
  const plain = titleCase(row.transliteration);
  // BaniDB's "Raag Gauree" entries are the Bhagats' Bani in that Raag (the Vaars are not).
  return /^raag /iu.test(row.transliteration) && !/vaar/u.test(row.token) ? `Bhagat Bani · ${plain}` : plain;
}

function baniGroupOf(row: BaniSummary): BaniGroup {
  if (NITNEM.includes(row.token)) return 'nitnem';
  if (row.sourceWorkId === 'source:D') return 'dasam';
  if (/vaar|kivar$|^asadivar$/u.test(row.token) && !/kabir/u.test(row.token)) return 'vaaran';
  if (/^raag /iu.test(row.transliteration) || /kabir|kabeer|fareed|farid/u.test(row.token)) return 'bhagat';
  return 'other';
}

export function buildBaniEntries(banis: BaniSummary[], collections: TggspCollectionSummary[]): { list: BaniEntry[]; mahala9: BaniEntry[] } {
  const tokens = new Set(banis.map(row => row.token));
  const list: BaniEntry[] = banis.map(row => ({
    id: row.id,
    gurmukhi: row.gurmukhi.replace(/ — .*/u, ''),
    name: baniName(row),
    detail: `${row.verseCount} ${row.verseCount === 1 ? 'line' : 'lines'}`,
    group: baniGroupOf(row),
    dasam: row.sourceWorkId === 'source:D',
    order: NITNEM.indexOf(row.token),
    aliases: [row.transliteration, row.token, ...(BANI_ALIASES[row.token] ?? [])],
  }));
  const mahala9: BaniEntry[] = [];
  for (const row of collections) {
    if (row.collectionType !== 'composition') continue;
    const twin = SAME_AS_BANI[row.code];
    if (twin && tokens.has(twin)) continue;
    const entry: BaniEntry = {
      id: `tggsp:collection:${row.code}`,
      gurmukhi: row.titlePa,
      name: row.titleEn,
      detail: '',
      group: /^Bani (Bhagat|Sheikh)/u.test(row.titleEn) ? 'bhagat' : 'other',
      dasam: false,
      order: -1,
      aliases: [row.titleEn, row.code],
    };
    if (MAHALA9.test(row.titleEn)) mahala9.push({ ...entry, name: row.titleEn.replace(MAHALA9, '') });
    else list.push(entry);
  }
  if (mahala9.length)
    list.push({ id: 'mahala9', gurmukhi: 'ਬਾਣੀ ਮਹਲਾ ੯', name: 'Bani Mahala 9', detail: `${mahala9.length} Raags`, group: 'other', dasam: false, order: -1, aliases: ['Bani Mahalla 9', 'Mehla 9', 'Guru Tegh Bahadur Ji'] });
  list.sort((left, right) => fold(left.name).localeCompare(fold(right.name)));
  return { list, mahala9 };
}

const SANSKAR_ORDER: Record<string, number> = { BANC: 1, IntCer: 2, AnandSanskar: 3, ASFC: 4 };
export function orderSanskar(collections: TggspCollectionSummary[]): TggspCollectionSummary[] {
  return collections
    .filter(row => row.collectionType === 'ceremonial' && SANSKAR_ORDER[row.code])
    .sort((left, right) => SANSKAR_ORDER[left.code] - SANSKAR_ORDER[right.code]);
}

// ---------- Contributors ----------

export type ContributorGroup = 'guru' | 'bhagat' | 'bhatt' | 'gursikh';
export const CONTRIBUTOR_GROUPS: Array<[ContributorGroup, string]> = [
  ['guru', 'Gurus'], ['bhagat', 'Bhagats'], ['bhatt', 'Bhatts'], ['gursikh', 'Gursikhs'],
];
/** Order of Guruship. */
const GURUSHIP = ['banidb:1', 'banidb:2', 'banidb:3', 'banidb:4', 'banidb:5', 'banidb:6', 'banidb:D:47'];

export function contributorGroupOf(row: ContributorSummary): ContributorGroup {
  // The source files label Satta and Balvand and Baba Sundar "Bhatt". By custom they are counted
  // with the Gursikhs (with Bhai Mardana), not among the Bhatts.
  if (/sath?a|balvand|sundar/u.test(fold(row.name))) return 'gursikh';
  const type = fold(row.type);
  if (type.includes('guru')) return 'guru';
  if (type.includes('bhagat')) return 'bhagat';
  if (type.includes('bhatt')) return 'bhatt';
  return 'gursikh';
}

/** Gurus in order of Guruship; every other group with the largest contribution first. */
export function orderContributors(rows: ContributorSummary[]): Record<ContributorGroup, ContributorSummary[]> {
  const grouped: Record<ContributorGroup, ContributorSummary[]> = { guru: [], bhagat: [], bhatt: [], gursikh: [] };
  for (const row of rows) grouped[contributorGroupOf(row)].push(row);
  const rank = (row: ContributorSummary) => {
    const index = GURUSHIP.findIndex(id => row.id.endsWith(`:${id}`));
    return index < 0 ? 99 : index;
  };
  grouped.guru.sort((left, right) => rank(left) - rank(right));
  for (const key of ['bhagat', 'bhatt', 'gursikh'] as const)
    grouped[key].sort((left, right) => right.lineCount - left.lineCount || left.name.localeCompare(right.name));
  return grouped;
}

export function contributorSource(id: string): string {
  if (['contributor:combined:bhai-gurdas','contributor:banidb:22','contributor:banidb:49'].includes(id)) return 'source:B';
  if (id.startsWith('contributor:banidb:D:')) return 'source:D';
  return 'source:G';
}

// ---------- Raags ----------

export const RAAG_ORDER = [
  'Siree Raag', 'Raag Maajh', 'Raag Gauree', 'Raag Aasaa', 'Raag Gujri', 'Raag Dayv Gandhaaree', 'Raag Bihaagraa',
  'Raag Vadhans', 'Raag Sorath', 'Raag Dhanaasree', 'Raag Jaithsree', 'Raag Todee', 'Raag Baihaaree', 'Raag Tilang',
  'Raag Soohee', 'Raag Bilaaval', 'Raag Gond', 'Raag Raamkalee', 'Raag Nat Naaraayan', 'Raag Maalee Gauraa',
  'Raag Maaroo', 'Raag Tukhaari', 'Raag Kaydaaraa', 'Raag Bhairao', 'Raag Basant', 'Raag Saarang', 'Raag Malaar',
  'Raag Kaanraa', 'Raag Kalyaan', 'Raag Prabhaatee', 'Raag Jaijaavantee',
];

export function splitRaags(rows: RaagSummary[]): { principal: RaagSummary[]; other: RaagSummary[] } {
  const principal = rows.filter(row => RAAG_ORDER.includes(row.name)).sort((left, right) => RAAG_ORDER.indexOf(left.name) - RAAG_ORDER.indexOf(right.name));
  const other = rows.filter(row => !RAAG_ORDER.includes(row.name) && row.name && !/^(no raag|unclassified)$/iu.test(row.name));
  return { principal, other };
}

export const GURMUKHI_LETTERS = 'ੳ ਅ ੲ ਸ ਹ ਕ ਖ ਗ ਘ ਙ ਚ ਛ ਜ ਝ ਞ ਟ ਠ ਡ ਢ ਣ ਤ ਥ ਦ ਧ ਨ ਪ ਫ ਬ ਭ ਮ ਯ ਰ ਲ ਵ ੜ'.split(' ');

export const digits=(text:string)=>text.replace(/[੦-੯]/gu,c=>String(c.charCodeAt(0)-0xa66));
export function angNumber(text:string){
 const x=digits(text.trim()).match(/^(?:(?:ang|ਅੰਗ|a)\s*)?(\d{1,4})$/iu);
 return x&&Number(x[1])<=1430?Number(x[1]):0;
}
// One way of comparing names: spelling habits (aa/a, ee/i, oo/u, w/v, doubled letters) and Gurmukhi
// digits never decide whether a Bani is found.
const compact=(s:string)=>digits(fold(s)).replace(/[^a-z0-9]/g,'').replace(/w/g,'v').replace(/aa/g,'a').replace(/ee/g,'i').replace(/oo/g,'u').replace(/([a-z])\1+/g,'$1');
// Gurmukhi names are matched as written (spaces evened out, the dot under a letter ignored); a run of first letters is not a name.
const plainGurmukhi=(s:string)=>/[\u0A05-\u0A39\u0A59-\u0A5E\u0A72-\u0A74]/u.test(s)?s.normalize('NFD').replace(/\u0A3C/gu,'').normalize('NFC').replace(/\s+/gu,' ').trim():'';
export function matchesBani(row:BaniEntry,query:string){
 if(!query.trim())return true;
 const g=plainGurmukhi(query);
 if(g)return plainGurmukhi(row.gurmukhi).includes(g);
 const q=compact(query);
 return Boolean(q&&[row.name,...(row.aliases??[])].some(n=>compact(n).includes(q)));
}
export const raagName=(s:string)=>s==='Raag Baihaaree'?'Raag Bairaaree':s;
export const personName=(s:string)=>s==='Bhatt Sathaa & Balvand'?'Bhai Satta Ji and Rai Balvand Ji':s==='Bhatt (Baba) Sundar'?'Baba Sundar Ji':/ Ji\b/u.test(s)?s.trim():s.trim().replace(/^(Bhatt .+|Bhai Mardana)$/u,'$1 Ji');

// ---------- When a search runs ----------
/** Letters typed, not counting vowel signs, spaces or marks: ਗੁ is one letter, not two. */
export const lettersTyped = (text: string) => Array.from(text.normalize('NFC')).reduce((count, c) => count + (c === 'ੴ' ? 2 : /[\p{L}\p{N}]/u.test(c) ? 1 : 0), 0);
/** A number, with or without "ang", that is not an Ang of Guru Granth Sahib. */
export const badAng = (text: string) => /^\s*(?:(?:ang|ਅੰਗ|a)\s*)?[\d੦-੯]+\s*$/iu.test(text) && !angNumber(text);
