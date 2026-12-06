import type { ReactNode } from 'react';
import { Icon } from './icons';
import { useStore } from './store';

/** Keeps ॥ and verse numbers on the same line as the word before them. */
const NBSP = String.fromCharCode(160);
export function tidyGurmukhi(text: string): string {
  return text.normalize('NFC').replace(/\s+(?=[॥੦-੯])/gu, NBSP);
}

/** Transliteration as people read it: no "||" marks, no verse numbers, no "(n)". */
export function tidyRoman(text: string): string {
  return text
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
export function whereLine(parts: { sourceWorkId?: string | null; ang?: number | null; raag?: string; contributor?: string }): string {
  const source = sourceName(parts.sourceWorkId);
  const place = parts.sourceWorkId === 'source:B'
    ? (parts.ang ? `Vaar ${parts.ang}` : '')
    : parts.ang ? `Ang ${parts.ang}` : '';
  const raag = parts.raag && !/^(unclassified|no raag|vaaran|dasam granth)$/iu.test(parts.raag) ? parts.raag : '';
  return [source, place, raag, parts.contributor].filter(Boolean).join(' · ');
}

export function Top({ title, gurmukhi, children, onBack }: { title?: ReactNode; gurmukhi?: boolean; children?: ReactNode; onBack?: () => void }) {
  const { router } = useStore();
  return (
    <header className="top">
      <button className="iconbtn" aria-label="Back" onClick={onBack ?? router.back}><Icon name="back" /></button>
      <span className={gurmukhi ? 't g' : 't'} lang={gurmukhi ? 'pa-Guru' : undefined}>{title}</span>
      {children}
    </header>
  );
}

export function Bars({ count = 14, short = false, moving = true }: { count?: number; short?: boolean; moving?: boolean }) {
  const heights = [30, 60, 90, 50, 75, 40, 85, 55, 35, 70, 45, 80];
  return (
    <div className={`bars${short ? ' short' : ''}${moving ? ' moving' : ''}`} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <i key={index} style={{ height: `${heights[index % 12]}%` }} />)}
    </div>
  );
}

export function timeAgo(iso: string): string {
  const then = new Date(iso);
  const now = new Date();
  const time = then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(then.toDateString()).getTime()) / 86_400_000);
  if (days <= 0) return `today, ${time}`;
  if (days === 1) return `yesterday, ${time}`;
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
