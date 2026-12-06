// The Read place: Banis, Ang, Raags, contributors, Vaaran, words.

import { useState } from 'react';
import { useStore } from './store';

function NumberRow({ label, max, start, go }: { label: string; max: number; start: number; go: (value: number) => void }) {
  const [value, setValue] = useState(String(start || ''));
  const number = Number(value);
  const valid = Number.isInteger(number) && number >= 1 && number <= max;
  return (
    <form className="anginput" onSubmit={event => { event.preventDefault(); if (valid) go(number); }}>
      <input inputMode="numeric" pattern="[0-9]*" value={value} onChange={event => setValue(event.target.value.replace(/\D/gu, '').slice(0, 4))} placeholder={`1 to ${max}`} aria-label={`${label} number, 1 to ${max}`} />
      <button className="pbtn main" disabled={!valid}>Open {label}</button>
    </form>
  );
}

export function Read() {
  const { router, personal } = useStore();
  const rows: Array<[string, string, () => void]> = [
    ['Banis', 'Nitnem, Vaaran, Bhagat Bani, Dasam Banis and the rest', () => router.push({ name: 'banis' })],
    ['Raags', 'Guru Granth Sahib by Raag', () => router.push({ name: 'raags' })],
    ['Contributors', 'Gurus, Bhagats, Bhatts and Gursikhs', () => router.push({ name: 'contributors' })],
    ['Words', 'Every word, how often it occurs, and its meaning', () => router.push({ name: 'words' })],
    ['Sanskar readings', 'Readings for a birth, Amrit Sanchar, Anand Karaj and the last rites', () => router.push({ name: 'sanskar' })],
  ];
  return (
    <div className="scroll">
      <div className="page">
        <h1 className="h1">Read</h1>
        <div className="list">
          {rows.slice(0, 1).map(([name, meta, go]) => (
            <button key={name} className="item" onClick={go}><span className="name"><b>{name}</b></span><span className="meta">{meta}</span></button>
          ))}
        </div>
        <div className="panel">
          <h2>Guru Granth Sahib by Ang</h2>
          <NumberRow label="Ang" max={1430} start={personal.lastAngBySource?.['source:G'] ?? 1} go={value => router.push({ name: 'reader', kind: 'ang', id: String(value) })} />
        </div>
        <div className="list">
          {rows.slice(1).map(([name, meta, go]) => (
            <button key={name} className="item" onClick={go}><span className="name"><b>{name}</b></span><span className="meta">{meta}</span></button>
          ))}
        </div>
        <div className="panel">
          <h2>Vaaran Bhai Gurdas</h2>
          <NumberRow label="Vaar" max={40} start={personal.lastAngBySource?.['source:B'] ?? 1} go={value => router.push({ name: 'reader', kind: 'vaar', id: String(value) })} />
        </div>
      </div>
    </div>
  );
}
