// The decisions of the listening journey that do not need a phone: what a failed listen is
// called, which Shabads may still be offered after one was refused, and how a refused match
// is taken back out of the reader's own history. Kept free of screens so each can be tested.

import sharedIndex from './shared-v18.json' with {type:'json'};
import type { CanonicalLine, CorpusSearchResult } from '../types';
import { heardWords, heardVerdict, identifyHeard, wordsHeardIn, type HeardCandidate, type HeardResultLike, type HeardVerdict } from './heard-match';
import type { HeardEntry, PersonalData } from './persistence';

/** Why a listen could not be carried out. Each has its own words and its own way forward. */
export type ProblemKind =
  | 'refused'      // the microphone question was answered "Don't allow"; Android will ask again
  | 'blocked'      // refused for good: only the phone's settings can allow it now
  | 'no-service'   // the phone has no speech service at all
  | 'no-language'  // the speech service has no Punjabi
  | 'offline'      // the speech service needed the internet and could not reach it
  | 'interrupted'  // a call, another app or leaving the screen ended the listen
  | 'service'      // the speech service itself stopped or did not answer
  | 'preview'      // the browser preview, which has no microphone
  | 'failed';      // anything else, with the phone's own words

export interface Problem {
  kind: ProblemKind;
  title: string;
  /** One plain sentence. Empty when the title says it all. */
  text: string;
  /** What the first button does. */
  action: 'listen' | 'settings';
}

const PROBLEMS: Record<Exclude<ProblemKind, 'failed'>, Omit<Problem, 'kind'>> = {
  refused: { title: 'The microphone was not allowed', text: 'Listen again and choose Allow.', action: 'listen' },
  blocked: { title: 'The microphone is switched off for Shabad Sojhi', text: 'It can be allowed in the phone’s settings.', action: 'settings' },
  'no-service': { title: 'This phone has no speech service', text: 'Listening uses the phone’s own speech service, and none is installed.', action: 'listen' },
  'no-language': { title: 'Punjabi is not set up for speech on this phone', text: 'Add Punjabi to the phone’s speech service, then listen again.', action: 'listen' },
  offline: { title: 'No connection', text: 'This phone’s speech service needs the internet to recognise Punjabi.', action: 'listen' },
  interrupted: { title: 'Listening was interrupted', text: '', action: 'listen' },
  service: { title: 'The phone’s speech service stopped', text: '', action: 'listen' },
  preview: { title: 'Listening could not start', text: 'This preview has no microphone.', action: 'listen' },
};

/** The words for a failed listen, from the code the phone side gave. */
export function listenProblem(code: string, message = ''): Problem {
  const kind: ProblemKind =
    code === 'PERMISSION' ? 'refused'
      : code === 'PERMISSION_BLOCKED' ? 'blocked'
        : code === 'UNAVAILABLE' ? 'no-service'
          : code === 'LANGUAGE' ? 'no-language'
            : code === 'OFFLINE' ? 'offline'
              : code === 'INTERRUPTED' || code === 'REPLACED' ? 'interrupted'
                : code === 'SERVICE' ? 'service'
                  : code === 'PREVIEW' ? 'preview'
                    : 'failed';
  if (kind === 'failed') return { kind, title: 'Listening could not start', text: message, action: 'listen' };
  return { kind, ...PROBLEMS[kind] };
}

export type SettledPhase = 'found' | 'choices' | 'nothing' | 'problem';

/**
 * What the reader is shown once a listen has ended. A Shabad the reader has already said
 * "Not this Shabad" to is never opened by itself again and is not offered again in the same
 * attempt; the others stay.
 */
export function settle<C extends { textUnitId: string }>(
  view: { phase: string; candidates: C[] },
  rejected: readonly string[],
): { phase: SettledPhase; candidates: C[] } {
  const candidates = view.candidates.filter(row => !rejected.includes(row.textUnitId));
  if (view.phase === 'problem' && !candidates.length) return { phase: 'problem', candidates };
  if (view.phase === 'found' && candidates[0] && candidates[0] === view.candidates[0]) return { phase: 'found', candidates };
  if (view.phase === 'nothing' && !view.candidates.length) return { phase: 'nothing', candidates };
  // Something was offered and refused, or the match was not strong: the reader chooses.
  return { phase: 'choices', candidates };
}

/** What "Not this Shabad" hands back to the listening screen: the same attempt, one fewer. */
export function afterRejection<C extends { textUnitId: string }>(
  rejectedUnitId: string,
  alternatives: readonly C[],
  rejectedBefore: readonly string[],
): { candidates: C[]; rejected: string[] } {
  const rejected = [...new Set([...rejectedBefore, rejectedUnitId])];
  return { candidates: alternatives.filter(row => !rejected.includes(row.textUnitId)), rejected };
}

type History = Pick<PersonalData, 'heard' | 'history' | 'readingPosition'>;

/**
 * Takes a refused match back out of the reader's own record. Whatever was held for that
 * Shabad before this listen (an earlier "heard" entry at its own line, an earlier read)
 * is put back exactly as it was; anything the refused match added is removed.
 */
export function undoMatch<P extends History>(now: P, before: History, unitId: string): P {
  const byNewest = <T>(rows: T[], at: (row: T) => string) => [...rows].sort((left, right) => at(right).localeCompare(at(left)));
  const displaced = <T extends {textUnitId:string}>(previous:T[],current:T[],limit:number) =>
    previous.length===limit && current.length===limit && current.some(r=>r.textUnitId===unitId)
      && !previous.some(r=>r.textUnitId===unitId)
      ? previous.filter(r=>!current.some(c=>c.textUnitId===r.textUnitId)).slice(0,1) : [];
  const heardBefore = (before.heard ?? []).filter(row => row.textUnitId === unitId);
  const heard: HeardEntry[] = byNewest([...(now.heard ?? []).filter(row => row.textUnitId !== unitId), ...heardBefore, ...displaced(before.heard,now.heard,200)], row => row.at);
  const readBefore = (before.history ?? []).filter(row => row.textUnitId === unitId);
  const history = byNewest([...(now.history ?? []).filter(row => row.textUnitId !== unitId), ...readBefore, ...displaced(before.history,now.history,100)], row => row.visitedAt);
  const readingPosition = now.readingPosition === unitId ? before.readingPosition : now.readingPosition;
  return { ...now, heard, history, readingPosition };
}

const GURMUKHI = /[\u0A00-\u0A7F]/u;

/**
 * The words handed to Search by "Type the words": what was heard, tidied, ready to correct.
 * Punctuation the recogniser adds is dropped; the words themselves are never changed.
 */
export function wordsForSearch(heard: string): { q: string; gurmukhi: boolean } {
  const q = String(heard ?? '').replace(/[.,;:!?"“”|।॥]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  return { q, gurmukhi: !q || GURMUKHI.test(q) };
}

// ---- From the recogniser's words to the Shabads offered ----------------------------------------
// Everything after recognition, in one place, so the phone and the test bench run the same steps.

export const OFFERED = 3;

/**
 * The owner's ruling of 23 December 2026: "Offer them, open none". When the line heard stands, word
 * for word, in more than one Shabad, the words alone cannot say which Shabad is being sung.
 *   true (the ruling): none is opened by itself; each Shabad holding the line is offered, told apart by
 *         its place and its own first line.
 *   false (as Previews 2 to 4): the likeliest was opened by itself and the others were not listed.
 * Nothing else about when a Shabad opens by itself depends on this.
 */
export const SHARED_LINE_CHOOSES = true;

export interface Offer<T> {
  verdict: HeardVerdict;
  /** Fuzzy choices are ranked. Verified shared lines retain every place. */
  rows: Array<{ found: HeardCandidate<T>; verdict: HeardVerdict; strength: number }>;
  /** True when the likeliest line stands in more than one of the Shabads found. */
  sharedLine: boolean;
}

const sameWords = (gurmukhi: string) => gurmukhi.replace(/[\s॥੦-੯]+/gu, '');

/**
 * Searches the reading database for what was heard and decides what may be offered.
 * "strong" is the only verdict that opens a Shabad by itself.
 */
export async function offerForHeard<T extends HeardResultLike & { gurmukhi: string }>(
  transcripts: string[],
  search: (query: string) => Promise<T[]>,
  sharedLineChooses: boolean = SHARED_LINE_CHOOSES,
  resolveShared?: (ids: string[]) => Promise<T[]>,
): Promise<Offer<T>> {
  const heard = transcripts.filter(Boolean);
  if (!heard.length) return { verdict: 'nothing', rows: [], sharedLine: false };
  // A whole repeated line must not lose places to the fuzzy ranking limit.
  if (resolveShared && sharedLineChooses) {
    const key=heardWords(heard[0]).map(w=>w.replace(/[ਿੁ]$/u,'')).join(' ');
    const ids=(sharedIndex as Record<string,string[]>)[key];
    if(Array.isArray(ids)){
      const matches=await resolveShared(ids);
      const rows: Offer<T>['rows']=[];
      for(const best of matches) if(best.textUnitId) rows.push({
        found:{best,textUnitId:best.textUnitId,windows:1,windowsSearched:1,score:1},
        verdict:'possible', strength:1
      });
      return {verdict:rows.length?'likely':'nothing',rows,sharedLine:true};
    }
  }
  const ranked = await identifyHeard(heard, search, 5);
  const topWords = ranked[0] ? sameWords(ranked[0].best.gurmukhi) : '';
  const sharedLine = new Set(ranked.filter(found => sameWords(found.best.gurmukhi) === topWords).map(found => found.textUnitId)).size > 1;
  const choose = sharedLineChooses && sharedLine;
  const judged = heardVerdict(ranked, wordsHeardIn(heard));
  const verdict: HeardVerdict = choose && judged === 'strong' ? 'likely' : judged;
  const seen = new Set<string>();
  const rows: Offer<T>['rows'] = [];
  for (const [index, found] of ranked.entries()) {
    const key = sameWords(found.best.gurmukhi);
    // The same line standing in two places is shown once, unless the reader is being asked which place.
    if (seen.has(key) && !(choose && key === topWords)) continue;
    seen.add(key);
    rows.push({ found, verdict: index === 0 ? verdict : 'possible', strength: Math.max(0.12, Math.min(1, found.windows / Math.max(1, found.windowsSearched))) });
  }
  // Every Shabad holding a shared line is listed (the search returns up to five), so that none is out of reach.
  return { verdict, rows: rows.slice(0, choose ? Math.max(OFFERED, rows.filter(row => sameWords(row.found.best.gurmukhi) === topWords).length) : OFFERED), sharedLine };
}

// ---- What Found shows around the heard line -------------------------------------------------------

interface UnitIdentityLike { preview?: string; previewIsHeading?: boolean; openingLineId?: string | null; rahaoLineIds?: string[]; rahao?: string[] }

/**
 * The two small lines on Found. Above the heard line, the Shabad's own first line of Gurbani,
 * unless that is the line heard or the Shabad has none (a heading is never shown in its place).
 * Beneath, the Shabad's Rahao verse as the shared identity rule holds it, unless the heard line
 * is part of it or the Shabad has none. Nothing is made up when either is absent.
 */
export function foundContext(unit: UnitIdentityLike, heardLineId: string | null, sameLine: (left: string, right: string) => boolean, heardGurmukhi: string): { first: string; rahao: string } {
  const span = unit.rahaoLineIds ?? [];
  const rahaoLines = (unit.rahao ?? []).filter(Boolean);
  const opening = unit.preview && !unit.previewIsHeading ? unit.preview : '';
  const heardIsOpening = Boolean(opening) && ((heardLineId !== null && heardLineId === unit.openingLineId) || sameLine(opening, heardGurmukhi));
  const heardInRahao = heardLineId !== null && span.includes(heardLineId);
  return {
    first: opening && !heardIsOpening ? opening : '',
    rahao: span.length && rahaoLines.length === span.length && !heardInRahao ? rahaoLines.join(' ') : '',
  };
}

export function sharedRows(lines: CanonicalLine[]): CorpusSearchResult[] {
  return lines.map(l=>({id:l.id,resultType:'sabad',lineId:l.id,textUnitId:l.textUnitId,
    sourceWorkId:l.sourceWorkId,ang:l.ang,contributorName:l.contributorName??'',
    gurmukhi:l.gurmukhi,transliteration:l.transliteration??'',english:'',title:'',subtitle:'',matchKind:'text'}));
}
