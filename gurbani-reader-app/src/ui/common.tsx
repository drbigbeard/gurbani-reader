import type { ReactNode } from 'react';
import { Icon } from './icons';
import { useStore } from './store';

export { tidyGurmukhi, tidyRoman, sourceName, whereLine } from './where';

export function Top({ title, gurmukhi, sub, onTitle, titleLabel, children, onBack }: { title?: ReactNode; gurmukhi?: boolean; sub?: string; onTitle?: () => void; titleLabel?: string; children?: ReactNode; onBack?: () => void }) {
  const { router } = useStore();
  return (
    <header className="top">
      <button className="iconbtn" aria-label="Back" onClick={onBack ?? router.back}><Icon name="back" /></button>
      {sub !== undefined || onTitle
        ? (() => {
            const lines = <><span className={gurmukhi ? 'g' : undefined} lang={gurmukhi ? 'pa-Guru' : undefined}>{title}</span>{sub && <small>{sub}</small>}</>;
            return <span className="t">{onTitle ? <button className="t2" aria-label={titleLabel} onClick={onTitle}>{lines}</button> : <span className="t2">{lines}</span>}</span>;
          })()
        : <span className={gurmukhi ? 't g' : 't'} lang={gurmukhi ? 'pa-Guru' : undefined}>{title}</span>}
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
