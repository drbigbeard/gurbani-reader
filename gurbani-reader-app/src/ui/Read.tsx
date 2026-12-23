// The Read place: Banis, Ang, Raags, contributors, Vaaran, words.

import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { useStore } from './store';

import {digits,type BaniEntry} from './rules';
import {baniEntries} from './data';

function NumberRow({ title, range, label, max, start, go }: { title: string; range: string; label: string; max: number; start: number; go: (value: number) => void }) {
  const [value, setValue] = useState(String(start || ''));
  useEffect(()=>setValue(String(start)),[start]);
  const number = Number(value);
  const valid = Number.isInteger(number) && number >= 1 && number <= max;
  return (
    <form className="readrow" onSubmit={event => { event.preventDefault(); if (valid) go(number); }}>
      <span className="words"><span className="name">{title}</span><span className="meta">{range}</span></span>
      <input inputMode="numeric" pattern="[0-9]*" value={value} onFocus={e=>e.target.select()} onChange={event => setValue(digits(event.target.value).replace(/\D/gu, '').slice(0, 4))} aria-label={`${label} number, ${range}`} />
      <button className="pbtn" disabled={!valid} aria-label={`Open ${label} ${value}`}>Open</button>
    </form>
  );
}

export function Read() {
  const { router, personal } = useStore();
  const [pins,setPins]=useState<BaniEntry[]>([]);
  useEffect(()=>{void baniEntries().then(r=>setPins(r.list.filter(b=>personal.myBaniIds.includes(b.id)))).catch(()=>setPins([]))},[personal.myBaniIds]);
  const row = (name: string, meta: string, go: () => void) => (
    <button key={name} className="readrow" onClick={go}>
      <span className="words"><span className="name">{name}</span>{meta && <span className="meta" lang={/[\u0A00-\u0A7F]/u.test(meta) ? 'pa-Guru' : undefined}>{meta}</span>}</span><Icon name="forward" />
    </button>
  );
  return (
    <div className="scroll">
      <div className="page" style={{ gap: 6 }}>
        <h1 className="h1">Read</h1>
        <div className="list">
          {pins.map(b=>row(b.name,b.gurmukhi,()=>router.push(b.id==='mahala9'?{name:'mahala9'}:{name:'reader',kind:'bani',id:b.id})))}
          {row('Nitnem','Morning, evening and night',()=>router.push({name:'banis',group:'nitnem'}))}
          {row('Banis', 'Every Bani, by name', () => router.push({ name: 'banis' }))}
          <NumberRow title="Guru Granth Sahib" range="By Ang, 1 to 1,430" label="Ang" max={1430} start={personal.lastAngBySource?.['source:G'] ?? 1} go={value => router.push({ name: 'reader', kind: 'ang', id: String(value) })} />
          {row('Raags', 'Guru Granth Sahib in its own order', () => router.push({ name: 'raags' }))}
          {row('Contributors', 'Gurus, Bhagats, Bhatts and Gursikhs', () => router.push({ name: 'contributors' }))}
          <NumberRow title="Vaaran Bhai Gurdas" range="Vaar 1 to 40" label="Vaar" max={40} start={personal.lastAngBySource?.['source:B'] ?? 1} go={value => router.push({ name: 'reader', kind: 'vaar', id: String(value) })} />
          {row('Vaar Bhai Gurdas Singh Ji','28 Pauris',()=>router.push({name:'reader',kind:'vaar',id:'singh'}))}
          {row('Words', 'Meanings and counts', () => router.push({ name: 'words' }))}
          {row('Sanskar readings', 'Readings for each occasion', () => router.push({ name: 'sanskar' }))}
          {row('Help and settings','',()=>router.push({name:'settings'}))}
        </div>
      </div>
    </div>
  );
}
