// Plain text rules for places and lines, with no screen code, so they can be tested.
import { personName, raagName } from './rules';
import { AFTER_SAVAIYE_STORED, SAVAIYE_BHATTS, SAVAIYE_MUKHBAK, SAVAIYE_STORED, sectionLabel } from '../lib/presentation';

/** Keeps ॥ and verse numbers on the same line as the word before them. */
const NBSP = String.fromCharCode(160);
export function tidyGurmukhi(text: string): string {
  return text.normalize('NFC').replace(/\s+(?=[॥੦-੯])/gu, NBSP);
}

/** Transliteration as people read it: no "||" marks, no verse numbers, no "(n)". */
export function tidyRoman(text: string): string {
  return text.replace(/ikOankaar/gu,"ik oankaar")
    .replace(/\|\|?/gu, ' ')
    .replace(/[॥।]/gu, ' ')
    .replace(/\((n|N|m|M)\)/gu, 'n')
    .replace(/(^|\s)\d+(?=\s|$)/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function sourceName(sourceWorkId: string | null | undefined): string {
  if (sourceWorkId === 'source:B') return 'Vaaran Bhai Gurdas';
  if (sourceWorkId === 'source:D') return 'Dasam Bani';
  return '';
}

/** "Ang 44 · Siree Raag · Guru Arjan Dev Ji", with the source named when it is not Guru Granth Sahib. */
export function whereLine(parts: { sourceWorkId?: string | null; ang?: number | null; raag?: string; contributor?: string; lineId?: string | null }): string {
  const source = sourceName(parts.sourceWorkId);
  const place = parts.sourceWorkId === 'source:B'
    ? (parts.ang ? `Vaar ${parts.ang}` : '')
    : parts.ang ? `Ang ${parts.ang}` : '';
  const raag = parts.raag && !/^(unclassified|no raag|vaaran|dasam granth)$/iu.test(parts.raag) ? parts.raag : '';
  if(parts.sourceWorkId==='source:B'&&parts.contributor==='Bhai Gurdas Singh Ji')return ['Vaar Bhai Gurdas Singh Ji',parts.ang?'Pauri '+parts.ang:''].filter(Boolean).join(' · ');
  // The Savaiye carry one stored label; the section shown goes by the line's own place (A7). Without a
  // line to go by, the Ang decides, and on Ang 1389, where both sections stand, no section is named.
  const section = raag === SAVAIYE_STORED
    ? parts.lineId ? raagName(sectionLabel(raag, parts.lineId))
      : !parts.ang || parts.ang === 1389 ? '' : parts.ang < 1389 ? SAVAIYE_MUKHBAK : parts.ang <= 1409 ? SAVAIYE_BHATTS : raagName(AFTER_SAVAIYE_STORED)
    : raagName(raag);
  return [source, place, section, personName(parts.contributor||'')].filter(Boolean).join(' · ');
}


/** The word as this line's own transliteration writes it, when the two scripts run word for word. */
export function romanInLine(line: { gurmukhi: string; transliteration?: string | null }, index: number): string {
  const isWord = (part: string) => /[\p{L}\p{M}]/u.test(part) && !/^[॥।੦-੯\d|]+$/u.test(part);
  const gurmukhi = tidyGurmukhi(line.gurmukhi).split(/[\s\u00a0]+/u).filter(isWord);
  const roman = tidyRoman(line.transliteration ?? '').split(/\s+/u).filter(isWord);
  return index >= 0 && gurmukhi.length === roman.length ? roman[index] ?? '' : '';
}

