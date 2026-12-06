// Matching for text that was *heard* rather than typed: recited Gurbani and Keertan.
//
// A typed query is one phrase from one line. A heard transcript is not. A raagi repeats
// a phrase, returns to the rahao, and sings straight across line breaks, so searching
// the whole transcript as a single phrase finds nothing even when every word was
// recognised correctly. Instead the transcript is cut into short overlapping windows,
// each window is searched on its own, and the Shabads are ranked by how many windows
// agree. No platform calls live here, so the rules can be unit-tested.

const NOT_A_WORD = /[॥।|.,;:!?"'“”‘’()[\]{}<>0-9੦-੯]+/gu;

export function heardWords(transcript: string): string[] {
  return transcript.normalize('NFC').replace(NOT_A_WORD, ' ').split(/\s+/u).filter(Boolean);
}

/** Removes a phrase that is immediately sung again: "a b c a b c d" becomes "a b c d". */
export function collapseRepeats(words: string[], longestPhrase = 6): string[] {
  const out = [...words];
  for (let size = Math.min(longestPhrase, Math.floor(out.length / 2)); size >= 1; size -= 1) {
    let index = 0;
    while (index + 2 * size <= out.length) {
      let same = true;
      for (let offset = 0; offset < size; offset += 1) {
        if (out[index + offset] !== out[index + size + offset]) { same = false; break; }
      }
      if (same) out.splice(index, size);
      else index += 1;
    }
  }
  return out;
}

export interface WindowOptions {
  /** Words per window. Four is long enough to be distinctive and short enough to sit inside one line. */
  size?: number;
  stride?: number;
  /** Upper limit on searches for one transcript, to bound the time on a phone. */
  max?: number;
}

/**
 * A transcript longer than this is never one line, so searching it whole cannot match and
 * only uses up a search. (A 30-second listen once spent half its searches this way and
 * showed nothing, although the right line was in it.)
 */
export const WHOLE_PHRASE_MAX_WORDS = 12;

/** The whole transcript as one search, when it is short enough to be a single line. */
export function wholePhrase(transcript: string): string | null {
  const words = collapseRepeats(heardWords(transcript));
  return words.length && words.length <= WHOLE_PHRASE_MAX_WORDS ? words.join(' ') : null;
}

/**
 * The searches to run for one transcript, most informative first: the whole phrase
 * (when it is short enough to be a single spoken line), then overlapping windows across it.
 */
export function heardWindows(transcript: string, options: WindowOptions = {}): string[] {
  const { size = 4, stride = 2, max = 15 } = options;
  const words = collapseRepeats(heardWords(transcript));
  if (!words.length) return [];
  const whole = words.join(' ');
  if (words.length <= size + 1) return [whole];
  const leading = words.length <= WHOLE_PHRASE_MAX_WORDS ? [whole] : [];
  const starts: number[] = [];
  for (let start = 0; start + size <= words.length; start += stride) starts.push(start);
  if (starts.at(-1) !== words.length - size) starts.push(words.length - size);
  // Too many windows for the budget: keep them evenly spread across the transcript.
  const budget = Math.max(1, max - leading.length);
  const chosen = starts.length <= budget
    ? starts
    : Array.from({ length: budget }, (_, index) => starts[Math.round(index * (starts.length - 1) / (budget - 1 || 1))]);
  const windows = [...new Set(chosen)].map(start => words.slice(start, start + size).join(' '));
  return [...new Set([...leading, ...windows])];
}

/**
 * The searches for several alternative transcripts of the same audio, without duplicates.
 * The first transcript is the recogniser's best, so it is covered from end to end before
 * the alternatives add the places where they heard something different.
 */
export function heardQueries(transcripts: string[], maxTotal = 16, options: WindowOptions = {}): string[] {
  const perTranscript = transcripts.map(transcript => heardWindows(transcript, options));
  const queries: string[] = [];
  for (const query of perTranscript[0] ?? []) if (queries.length < maxTotal) queries.push(query);
  perTranscript.shift();
  for (let position = 0; queries.length < maxTotal; position += 1) {
    let added = false;
    for (const windows of perTranscript) {
      const query = windows[position];
      if (query === undefined) continue;
      added = true;
      if (!queries.includes(query) && queries.length < maxTotal) queries.push(query);
    }
    if (!added) break;
  }
  return queries;
}

export interface HeardResultLike {
  resultType?: string;
  textUnitId?: string | null;
  lineId?: string | null;
  searchScore?: number;
}

export interface HeardCandidate<T> {
  textUnitId: string;
  /** The best-matching line, used as the place to open the Shabad. */
  best: T;
  /** How many of the searched windows found this Shabad. */
  windows: number;
  windowsSearched: number;
  score: number;
}

/**
 * Combines the results of every window. A Shabad earns its best score from each
 * window that found it, so agreement between windows outranks one lucky match on a
 * common phrase.
 */
export function rankHeard<T extends HeardResultLike>(perWindow: T[][], limit = 5): HeardCandidate<T>[] {
  const byUnit = new Map<string, HeardCandidate<T>>();
  const windowsSearched = perWindow.length;
  for (const results of perWindow) {
    const bestInWindow = new Map<string, T>();
    for (const row of results) {
      if (row.resultType !== 'sabad' || !row.textUnitId) continue;
      const current = bestInWindow.get(row.textUnitId);
      if (!current || (row.searchScore ?? 0) > (current.searchScore ?? 0)) bestInWindow.set(row.textUnitId, row);
    }
    for (const [textUnitId, row] of bestInWindow) {
      const score = row.searchScore ?? 0;
      const candidate = byUnit.get(textUnitId);
      if (!candidate) byUnit.set(textUnitId, { textUnitId, best: row, windows: 1, windowsSearched, score });
      else {
        candidate.windows += 1;
        candidate.score += score;
        if (score > (candidate.best.searchScore ?? 0)) candidate.best = row;
      }
    }
  }
  return [...byUnit.values()]
    .sort((left, right) => right.score - left.score || right.windows - left.windows)
    .slice(0, limit);
}

/** A plain-language strength for a candidate, so the screen never implies certainty it lacks. */
export function heardConfidence(candidate: Pick<HeardCandidate<unknown>, 'windows' | 'windowsSearched'>, runnerUp?: Pick<HeardCandidate<unknown>, 'windows'>): 'strong' | 'likely' | 'possible' {
  const lead = candidate.windows - (runnerUp?.windows ?? 0);
  if (candidate.windows >= 3 && lead >= 2) return 'strong';
  if (candidate.windows >= 2 && lead >= 1) return 'likely';
  return 'possible';
}

/** A whole phrase found inside one line (exactly or by sound) needs no further searching. */
const DECISIVE_SCORE = 860;

/**
 * Finds the Shabads for what was heard. The whole phrase is tried first, because for a
 * single recited line that answers in one search; only if it does not are the
 * overlapping windows searched and combined.
 */
export async function identifyHeard<T extends HeardResultLike>(
  transcripts: string[],
  search: (query: string) => Promise<T[]>,
  limit = 5,
): Promise<HeardCandidate<T>[]> {
  const queries = heardQueries(transcripts);
  const wholePhrases = new Set(transcripts.map(wholePhrase).filter((phrase): phrase is string => Boolean(phrase)));
  const perWindow: T[][] = [];
  for (const query of queries.filter(query => wholePhrases.has(query))) perWindow.push(await search(query));
  const decisive = perWindow.some(results =>
    results.some(row => row.resultType === 'sabad' && (row.searchScore ?? 0) >= DECISIVE_SCORE));
  if (!decisive)
    for (const query of queries.filter(query => !wholePhrases.has(query))) perWindow.push(await search(query));
  return rankHeard(perWindow, limit);
}
