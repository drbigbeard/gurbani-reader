// The Read place: Banis, Ang, Raags, contributors, Vaaran, words.

import { useState } from 'react';
import { useStore } from './store';

function NumberRow({ title, range, label, max, start, go }: { title: string; range: string; label: string; max: number; start: number; go: (value: number) => void }) {
  const [value, setValue] = useState(String(start || ''));
  const number = Number(value);
  const valid = Number.isInteger(number) && number >= 1 && number <= max;
  return (
    <form className="readrow" onSubmit={event => { event.preventDefault(); if (valid) go(number); }}>
      <span className="words"><span className="name">{title}</span><span className="meta">{range}</span></span>
      <input inputMode="numeric" pattern="[0-9]*" value={value} onChange={event => setValue(event.target.value.replace(/\D/gu, '').slice(0, 4))} aria-label={`${label} number, ${range}`} />
      <button className="pbtn" disabled={!valid} aria-label={`Open ${label} ${value}`}>Open</button>
    </form>
  );
}

export function Read() {
  const { router, personal } = useStore();
  const row = (name: string, meta: string, go: () => void) => (
    <button key={name} className="readrow" onClick={go}>
      <span className="words"><span className="name">{name}</span><span className="meta">{meta}</span></span>
    </button>
  );
  return (
    <div className="scroll">
      <div className="page" style={{ gap: 6 }}>
        <h1 className="h1 ruled">Read</h1>
        <div className="list">
          {row('Banis', 'Nitnem, Vars of Guru Granth Sahib, Bhagat Bani, Dasam Banis and the rest', () => router.push({ name: 'banis' }))}
          <NumberRow title="Guru Granth Sahib by Ang" range="Ang 1 to 1,430" label="Ang" max={1430} start={personal.lastAngBySource?.['source:G'] ?? 1} go={value => router.push({ name: 'reader', kind: 'ang', id: String(value) })} />
          {row('Raags', 'Guru Granth Sahib by Raag, in its own order', () => router.push({ name: 'raags' }))}
          {row('Contributors', 'Gurus, Bhagats, Bhatts and Gursikhs', () => router.push({ name: 'contributors' }))}
          <NumberRow title="Vaaran Bhai Gurdas" range="Vaar 1 to 40" label="Vaar" max={40} start={personal.lastAngBySource?.['source:B'] ?? 1} go={value => router.push({ name: 'reader', kind: 'vaar', id: String(value) })} />
          {row('Words', 'Every word, how often it occurs, and its meaning', () => router.push({ name: 'words' }))}
          {row('Sanskar readings', 'For a birth, Amrit Sanchar, Anand Karaj and the last rites', () => router.push({ name: 'sanskar' }))}
        </div>
      </div>
    </div>
  );
}
