// Marks the words of a result that matched what was typed. Display only: it never
// changes which lines are found.

import type { ReactNode } from 'react';
import {
  containsGurmukhi,
  gurmukhiInitials,
  latinInitials,
  looseGurmukhi,
  normalizeRoman,
  phoneticWord,
  wordSimilarity,
} from '../lib/search-core';
import { tidyRoman } from './common';

const isWord = (part: string) => /[\p{L}\p{M}]/u.test(part) && !/^[॥।੦-੯\d|]+$/u.test(part);

function matchedIndexes(queryWords: string[], lineWords: string[]): Set<number> {
  const hit = new Set<number>();
  for (const wanted of queryWords) {
    let best = -1;
    let bestScore = 0.68;
    lineWords.forEach((word, index) => {
      if (hit.has(index)) return;
      // Between two words that both match, the one nearer in length is the one meant.
      const score = wordSimilarity(wanted, word) - 0.15 * Math.abs(wanted.length - word.length) / Math.max(wanted.length, word.length, 1);
      if (score > bestScore) { best = index; bestScore = score; }
    });
    if (best >= 0) hit.add(best);
  }
  return hit;
}

function initialsRun(initials: string, typed: string): Set<number> {
  const at = initials.indexOf(typed);
  const hit = new Set<number>();
  if (at >= 0) for (let index = at; index < at + typed.length; index += 1) hit.add(index);
  return hit;
}

function paint(words: string[], hit: Set<number>): ReactNode[] {
  const out: ReactNode[] = [];
  let wordIndex = 0;
  words.forEach((part, index) => {
    if (index) out.push(' ');
    if (isWord(part)) {
      out.push(hit.has(wordIndex) ? <mark key={index}>{part}</mark> : part);
      wordIndex += 1;
    } else out.push(part);
  });
  return out;
}

export interface Marked {
  gurmukhi: ReactNode;
  roman: ReactNode;
}

export function markMatch(query: string, gurmukhi: string, transliteration: string, firstLetters: boolean): Marked {
  // Only ordinary spaces part the words: the hard space that holds a word to its ॥ is kept.
  const gWords = gurmukhi.normalize('NFC').split(/[ \t\n]+/u).filter(Boolean);
  const roman = tidyRoman(transliteration);
  const rWords = roman.split(/\s+/u).filter(Boolean);
  const gLex = gWords.filter(isWord);
  let hit = new Set<number>();
  const typed = query.trim();
  if (firstLetters) {
    hit = containsGurmukhi(typed)
      ? initialsRun(gurmukhiInitials(gLex.join(' ')), typed.replace(/\s+/gu, ''))
      : initialsRun(latinInitials(rWords.join(' ')), normalizeRoman(typed).replaceAll(' ', ''));
  } else if (containsGurmukhi(typed)) {
    hit = matchedIndexes(looseGurmukhi(typed).split(' ').filter(Boolean), gLex.map(word => looseGurmukhi(word)));
  } else {
    hit = matchedIndexes(
      normalizeRoman(typed).split(' ').filter(Boolean).map(phoneticWord),
      rWords.map(word => phoneticWord(normalizeRoman(word))),
    );
  }
  // The two scripts run word for word; when they do not, only the script that was typed is marked.
  const aligned = gLex.length === rWords.length;
  const typedGurmukhi = containsGurmukhi(typed);
  return {
    gurmukhi: paint(gWords, aligned || typedGurmukhi ? hit : new Set()),
    roman: paint(rWords, aligned || !typedGurmukhi ? hit : new Set()),
  };
}

export function markEnglish(query: string, english: string): ReactNode {
  const wanted = query.toLowerCase().split(/\s+/u).filter(word => word.length > 2);
  if (!wanted.length) return english;
  return english.split(/(\s+)/u).map((part, index) =>
    wanted.some(word => part.toLowerCase().replace(/[^a-z]/gu, '').startsWith(word))
      ? <mark key={index}>{part}</mark>
      : part);
}
