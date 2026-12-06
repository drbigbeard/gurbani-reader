const GURMUKHI_MARKS = /[\u0A01-\u0A03\u0A3C\u0A3E-\u0A4D\u0A51\u0A70-\u0A71\u0A75]/gu;
const GURMUKHI_PUNCTUATION = /[^\u0A00-\u0A7F\s]/gu;

export type SearchScore = {
  score: number;
  kind: 'text' | 'phonetic' | 'first-letters';
};

export function containsGurmukhi(value: string): boolean {
  return /[\u0A00-\u0A7F]/u.test(value);
}

export function normalizeRoman(value: string): string {
  return value.normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .replace(/\(([a-z])\)/gu, '$1')
    .replace(/[^a-z\s]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function phoneticWord(value: string): string {
  let word = normalizeRoman(value)
    .replace(/aa|aah/gu, 'a')
    .replace(/ee|ii/gu, 'i')
    .replace(/oo|uu/gu, 'u')
    .replace(/ai|ae/gu, 'e')
    .replace(/au/gu, 'o')
    .replace(/chh/gu, 'ch')
    .replace(/kh/gu, 'k')
    .replace(/gh/gu, 'g')
    .replace(/th/gu, 't')
    .replace(/dh/gu, 'd')
    .replace(/ph/gu, 'p')
    .replace(/bh/gu, 'b')
    .replace(/jh/gu, 'j')
    .replace(/sh/gu, 's')
    .replace(/ng/gu, 'g')
    .replace(/n(?=[mb])/gu, '')
    .replace(/w/gu, 'v')
    .replace(/y/gu, 'i')
    .replace(/q/gu, 'k')
    .replace(/x/gu, 'k')
    .replace(/([aeiou])\1+/gu, '$1');
  if (word.length > 3) word = word.replace(/(?:u|a|i|e|o|eh|ahi)$/u, '');
  return word;
}

export function phoneticRoman(value: string): string {
  const optionalNasals = value.replace(/\(n\)(?=h[aeiou])/giu, ' ').replace(/\(n\)/giu, '');
  return normalizeRoman(optionalNasals).split(' ').filter(Boolean).map(phoneticWord).join(' ');
}

export function consonantWord(value: string): string {
  return phoneticWord(value).replace(/[aeiou]/gu, '');
}

export function consonantRoman(value: string): string {
  return phoneticRoman(value).split(' ').filter(Boolean).map(word => word.replace(/[aeiou]/gu, '')).join(' ');
}

export function phoneticIndexText(value: string): string {
  const withoutOptionalNasals = phoneticRoman(value);
  const withOptionalNasals = phoneticRoman(value.replace(/\(n\)/giu, 'n'));
  return [...new Set(`${withoutOptionalNasals} ${withOptionalNasals}`.split(' ').filter(Boolean))].join(' ');
}

export function consonantIndexText(value: string): string {
  return [...new Set(phoneticIndexText(value).split(' ').map(word => word.replace(/[aeiou]/gu, '')).filter(Boolean))].join(' ');
}

// A vowel carrier followed by a vowel sign is how the on-screen keyboard (and many
// people) type an independent vowel. The corpus stores the single code point, so
// fold the typed pair to it before any comparison. Canonical text is never changed.
const CARRIER_VOWEL_PAIRS: Record<string, string> = {
  '\u0A05\u0A3E': '\u0A06', // ਅ + ਾ -> ਆ
  '\u0A72\u0A3F': '\u0A07', // ੲ + ਿ -> ਇ
  '\u0A72\u0A40': '\u0A08', // ੲ + ੀ -> ਈ
  '\u0A73\u0A41': '\u0A09', // ੳ + ੁ -> ਉ
  '\u0A73\u0A42': '\u0A0A', // ੳ + ੂ -> ਊ
  '\u0A72\u0A47': '\u0A0F', // ੲ + ੇ -> ਏ
  '\u0A05\u0A48': '\u0A10', // ਅ + ੈ -> ਐ
  '\u0A73\u0A4B': '\u0A13', // ੳ + ੋ -> ਓ
  '\u0A05\u0A4C': '\u0A14', // ਅ + ੌ -> ਔ
};
const CARRIER_VOWEL_PATTERN = /[\u0A05\u0A72\u0A73][\u0A3E-\u0A42\u0A47\u0A48\u0A4B\u0A4C]/gu;

export function foldCarrierVowels(value: string): string {
  return value.replace(CARRIER_VOWEL_PATTERN, pair => CARRIER_VOWEL_PAIRS[pair] ?? pair);
}

// First-letter search treats each vowel family as one key: ੳ, ਅ and ੲ.
const VOWEL_FAMILIES = ['\u0A73\u0A09\u0A0A\u0A13', '\u0A05\u0A06\u0A10\u0A14', '\u0A72\u0A07\u0A08\u0A0F'];

export function gurmukhiInitialFamily(value: string): string {
  return [...value].map(letter => VOWEL_FAMILIES.find(family => family.includes(letter))?.[0] ?? letter).join('');
}

/** GLOB pattern matching first-letter strings, with each vowel widened to its family. */
export function gurmukhiInitialGlob(initials: string): string {
  return [...initials].map(letter => {
    const family = VOWEL_FAMILIES.find(candidate => candidate.includes(letter));
    if (family) return `[${family}]`;
    return /[*?[\]]/u.test(letter) ? '' : letter;
  }).join('');
}

export function normalizeGurmukhi(value: string): string {
  return foldCarrierVowels(value.normalize('NFC')).replace(GURMUKHI_PUNCTUATION, ' ').replace(/\s+/gu, ' ').trim();
}

export function looseGurmukhi(value: string): string {
  return normalizeGurmukhi(value).replace(GURMUKHI_MARKS, '').replace(/\s+/gu, ' ').trim();
}

// ── Sound-alike folding, for text that was heard rather than typed ───────────────────
// A speech recogniser writes modern Punjabi spelling and confuses letters that sound
// alike: ਬ for ਵ, ਨ for ਣ, ਰ for ੜ; it drops a final ਹ (ਦੇ for ਦੇਹਿ) and writes a final
// vowel its own way (ਕੋ for ਕਉ, ਜਾਈਏ for ਜਾਈਐ). Folding both sides the same way lets
// those match. It is used only for heard text; typed search is unchanged.
const SOUND_ALIKE: Record<string, string> = {
  'ਵ': 'ਬ', 'ਣ': 'ਨ', 'ੜ': 'ਰ', 'ਙ': 'ਨ', 'ਞ': 'ਨ',
  'ਆ': 'ਅ', 'ਐ': 'ਅ', 'ਔ': 'ਅ',
  'ਈ': 'ਇ', 'ਏ': 'ਇ',
  'ਊ': 'ਉ', 'ਓ': 'ਉ',
};
const INDEPENDENT_VOWEL = /[ਅਇਉ]/u;

/** One word, marks removed, reduced to how it sounds. */
export function soundWord(word: string): string {
  let folded = [...looseGurmukhi(word)].map(letter => SOUND_ALIKE[letter] ?? letter).join('')
    .replace(/([ਅਇਉ])[ਅਇਉ]+/gu, '$1');
  if (folded.length >= 2 && INDEPENDENT_VOWEL.test(folded.at(-1) ?? '')) folded = folded.slice(0, -1);
  if (folded.length >= 2 && folded.endsWith('ਹ')) folded = folded.slice(0, -1);
  return folded;
}

export function soundGurmukhi(value: string): string {
  return normalizeGurmukhi(value).split(' ').filter(Boolean).map(soundWord).filter(Boolean).join(' ');
}

/** The spellings the corpus may hold for a heard word: each sound-alike letter either way. */
export function soundVariants(word: string, maxVariants = 8): string[] {
  const swaps: Record<string, string> = { 'ਬ': 'ਵ', 'ਵ': 'ਬ', 'ਨ': 'ਣ', 'ਣ': 'ਨ', 'ਰ': 'ੜ', 'ੜ': 'ਰ' };
  let stem = looseGurmukhi(word);
  if (stem.length >= 2 && /[ਅਆਇਈਉਊਏਐਓਔ]$/u.test(stem)) stem = stem.slice(0, -1);
  if (stem.length >= 2 && stem.endsWith('ਹ')) stem = stem.slice(0, -1);
  let variants = [''];
  for (const letter of stem) {
    const other = swaps[letter];
    variants = variants.flatMap(prefix => other && variants.length * 2 <= maxVariants
      ? [prefix + letter, prefix + other]
      : [prefix + letter]);
  }
  return [...new Set(variants)].filter(Boolean);
}

export function gurmukhiInitials(value: string): string {
  return normalizeGurmukhi(value).split(' ').filter(Boolean).map(word => looseGurmukhi(word)[0] ?? '').join('');
}

export function latinInitials(value: string): string {
  return normalizeRoman(value).split(' ').filter(Boolean).map(word => phoneticWord(word)[0] ?? '').join('');
}

export function buildRomanFtsQuery(value: string, allowOneOmission = false): string {
  const words = normalizeRoman(value).split(' ').filter(Boolean).slice(0, 12);
  const groups = words.map(word => {
    const exact = ftsToken(word);
    const phonetic = ftsToken(phoneticWord(word));
    const consonants = ftsToken(consonantWord(word));
    const options = [`roman:${exact}*`, `roman_phonetic:${phonetic}*`];
    if (consonants.length >= 3) options.push(`roman_consonants:${consonants}*`);
    // People often write a closing nasal ("khushian", "patshahian") that the stored
    // transliteration leaves out, so the word is also looked for without it.
    if (word.length > 4 && /[aeiou]n$/u.test(word)) {
      const bare = word.slice(0, -1);
      options.push(`roman_phonetic:${ftsToken(phoneticWord(bare))}*`);
      const bareConsonants = ftsToken(consonantWord(bare));
      if (bareConsonants.length >= 3) options.push(`roman_consonants:${bareConsonants}*`);
    }
    return `(${[...new Set(options)].join(' OR ')})`;
  });
  return faultTolerantFts(groups, allowOneOmission);
}

export function buildGurmukhiFtsQuery(value: string, allowOneOmission = false, heard = false): string {
  const words = normalizeGurmukhi(value).split(' ').filter(Boolean).slice(0, 12);
  const groups = words.map(word => {
    const exact = ftsToken(word);
    const loose = ftsToken(looseGurmukhi(word));
    const options = [`gurmukhi:${exact}*`, `gurmukhi_loose:${loose}*`];
    if (heard) for (const variant of soundVariants(word)) options.push(`gurmukhi_loose:${ftsToken(variant)}*`);
    return `(${[...new Set(options)].join(' OR ')})`;
  });
  return faultTolerantFts(groups, allowOneOmission);
}

export function scoreSearchCandidate(query: string, candidateGurmukhi: string, candidateRoman: string, heard = false): SearchScore {
  if (containsGurmukhi(query)) return scoreGurmukhi(query, candidateGurmukhi, heard);
  return scoreRoman(query, candidateRoman);
}

function scoreRoman(query: string, candidate: string): SearchScore {
  const wanted = normalizeRoman(query);
  const text = normalizeRoman(candidate);
  if (!wanted || !text) return { score: 0, kind: 'phonetic' };
  if (text === wanted) return { score: 1000, kind: 'text' };
  if (text.startsWith(`${wanted} `) || text.startsWith(wanted)) return { score: 960, kind: 'text' };
  if (text.includes(` ${wanted} `) || text.endsWith(` ${wanted}`)) return { score: 930, kind: 'text' };

  const wantedWords = wanted.split(' ');
  const textWords = text.split(' ');
  const phoneticWanted = phoneticRoman(query).split(' ').filter(Boolean);
  const phoneticText = phoneticRoman(candidate).split(' ').filter(Boolean);
  let ordered = orderedWordScore(phoneticWanted, phoneticText);
  let omittedRecognitionWord = false;
  if (ordered === 0 && phoneticWanted.length >= 4) {
    ordered = bestScoreWithOneOmission(phoneticWanted, phoneticText);
    omittedRecognitionWord = ordered > 0;
  }
  if (ordered > 0) {
    const atStart = orderedWordStart(phoneticWanted, phoneticText) === 0;
    return { score: (omittedRecognitionWord ? 590 : 700) + ordered * (omittedRecognitionWord ? 190 : 220) + (atStart ? 28 : 0), kind: 'phonetic' };
  }

  const initials = latinInitials(candidate);
  const compact = wanted.replaceAll(' ', '');
  if (compact.length >= 2 && compact.length <= 14 && /^[a-z]+$/u.test(compact)) {
    if (initials.startsWith(compact)) return { score: 740, kind: 'first-letters' };
    if (initials.includes(compact)) return { score: 650, kind: 'first-letters' };
  }
  return { score: 0, kind: 'phonetic' };
}

function scoreGurmukhi(query: string, candidate: string, heard = false): SearchScore {
  const wanted = normalizeGurmukhi(query);
  const text = normalizeGurmukhi(candidate);
  if (!wanted || !text) return { score: 0, kind: 'text' };
  if (text === wanted) return { score: 1000, kind: 'text' };
  if (text.startsWith(wanted)) return { score: 970, kind: 'text' };
  if (text.includes(wanted)) return { score: 940, kind: 'text' };
  const looseWanted = heard ? soundGurmukhi(wanted) : looseGurmukhi(wanted);
  const looseText = heard ? soundGurmukhi(text) : looseGurmukhi(text);
  if (looseText.startsWith(looseWanted)) return { score: 900, kind: 'phonetic' };
  if (looseText.includes(looseWanted)) return { score: 860, kind: 'phonetic' };
  const wantedWords = looseWanted.split(' ').filter(Boolean);
  const textWords = looseText.split(' ').filter(Boolean);
  let ordered = orderedWordScore(wantedWords, textWords, 0.74);
  let omittedRecognitionWord = false;
  if (ordered === 0 && wantedWords.length >= 4) {
    ordered = bestScoreWithOneOmission(wantedWords, textWords, 0.74);
    omittedRecognitionWord = ordered > 0;
  }
  if (ordered > 0) return { score: (omittedRecognitionWord ? 560 : 610) + ordered * (omittedRecognitionWord ? 190 : 230), kind: 'phonetic' };
  const compact = wanted.replaceAll(' ', '');
  const initials = gurmukhiInitials(text);
  if (compact.length >= 2 && compact.length <= 14 && !/[\u0A01-\u0A03\u0A3C\u0A3E-\u0A4D\u0A51\u0A70-\u0A71\u0A75]/u.test(compact)) {
    if (initials.startsWith(compact)) return { score: 750, kind: 'first-letters' };
    if (initials.includes(compact)) return { score: 660, kind: 'first-letters' };
  }
  return { score: 0, kind: 'phonetic' };
}

function orderedWordScore(wanted: string[], available: string[], minimum = 0.68): number {
  if (!wanted.length || !available.length) return 0;
  const memo = new Map<string, number>();
  const visit = (wantedIndex: number, cursor: number): number => {
    if (wantedIndex === wanted.length) return 0;
    const key = `${wantedIndex}:${cursor}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let best = Number.NEGATIVE_INFINITY;
    const maximum = Math.min(available.length, cursor + 7);
    for (let index = cursor; index < maximum; index += 1) {
      const similarity = wordSimilarity(wanted[wantedIndex], available[index]);
      if (similarity < minimum) continue;
      const rest = visit(wantedIndex + 1, index + 1);
      if (Number.isFinite(rest)) best = Math.max(best, similarity - Math.min(0.12, Math.max(0, index - cursor) * 0.025) + rest);
    }
    memo.set(key, best);
    return best;
  };
  const total = visit(0, 0);
  return Number.isFinite(total) ? total / wanted.length : 0;
}

function orderedWordStart(wanted: string[], available: string[]): number {
  if (!wanted.length) return -1;
  for (let index = 0; index < available.length; index += 1) {
    if (wordSimilarity(wanted[0], available[index]) >= 0.68) return index;
  }
  return -1;
}

function bestScoreWithOneOmission(wanted: string[], available: string[], minimum = 0.68): number {
  let best = 0;
  for (let index = 0; index < wanted.length; index += 1) {
    best = Math.max(best, orderedWordScore(wanted.filter((_, wordIndex) => wordIndex !== index), available, minimum));
  }
  return best;
}

export function wordSimilarity(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.length >= 3 && (left.startsWith(right) || right.startsWith(left))) return 0.9;
  const distance = levenshtein(left, right);
  const direct = 1 - distance / Math.max(left.length, right.length);
  const leftSkeleton = left.replace(/[aeiou]/gu, '');
  const rightSkeleton = right.replace(/[aeiou]/gu, '');
  const skeletonDistance = levenshtein(leftSkeleton, rightSkeleton);
  const skeleton = 1 - skeletonDistance / Math.max(1, leftSkeleton.length, rightSkeleton.length);
  return Math.max(direct, skeleton * 0.86);
}

function levenshtein(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[right.length];
}

function ftsToken(value: string): string {
  return `"${value.replaceAll('"', '').trim()}"`;
}

function faultTolerantFts(groups: string[], allowOneOmission: boolean): string {
  const exact = groups.join(' AND ');
  if (!allowOneOmission || groups.length < 4) return exact;
  const omissions = groups.map((_, omitted) => `(${groups.filter((__, index) => index !== omitted).join(' AND ')})`);
  return `(${exact}) OR ${omissions.join(' OR ')}`;
}

/** A short excerpt of a long passage around the matched words, cut on word boundaries. */
export function excerptAround(content: string, query: string, radius = 140): string {
  const text = content.replace(/\s+/gu, ' ').trim();
  if (text.length <= radius * 2) return text;
  const at = Math.max(0, text.toLowerCase().indexOf(query.trim().toLowerCase()));
  let start = Math.max(0, at - radius);
  let end = Math.min(text.length, at + query.length + radius);
  if (start > 0) start = text.indexOf(' ', start) + 1 || start;
  if (end < text.length) end = text.lastIndexOf(' ', end) > start ? text.lastIndexOf(' ', end) : end;
  return `${start > 0 ? '… ' : ''}${text.slice(start, end)}${end < text.length ? ' …' : ''}`;
}
