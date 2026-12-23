// Tap a word: its meaning from the dictionary in the database, how often it occurs (in one
// source, one Bani or everywhere), and what can be done with the line. The text stays in view.

import { useEffect, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { CanonicalLine, WordCount, WordMeaning, WordScope } from '../types';
import { Sheet } from './Appearance';
import { sisterSpellings } from '../lib/word-forms';
import { copyText, sourceName, tidyGurmukhi, whereLine } from './common';
import { romanInLine } from './where';
import { useStore } from './store';

export interface Tapped {
  lineId: string;
  line: CanonicalLine;
  /** Position of the word in the line, or -1 when the line itself was tapped. */
  index: number;
  word: string;
}

/** Grammar and etymology, each named and in text large enough to read. */
export function WordDetail({ meaning }: { meaning: WordMeaning }) {
  return (
    <dl className="worddetail">
      {meaning.grammarEn && <><dt>Grammar</dt><dd>{meaning.grammarEn}</dd></>}
      {meaning.etymologyEn && <><dt>Etymology</dt><dd>{meaning.etymologyEn}</dd></>}
    </dl>
  );
}

export function OtherEntries({meaning}:{meaning:WordMeaning}){
  return meaning.alternatives?.length?<details><summary>Other entries for this line ({meaning.alternatives.length})</summary>
    {meaning.alternatives.map((item,i)=><div key={i}>{item.meaningEn&&<p>{item.meaningEn}</p>}{item.meaningPa&&<p className="g" lang="pa-Guru">{item.meaningPa}</p>}<WordDetail meaning={item}/></div>)}
  </details>:null;
}

export const cleanWord = (text: string) => (text.normalize('NFC').match(/[\p{L}\p{M}]+/u)?.[0] ?? '');

export interface ScopeChoice {
  label: string;
  scope: WordScope;
}

export function scopeChoices(sourceWorkId: string, baniId?: string, baniLabel?: string): ScopeChoice[] {
  const choices: ScopeChoice[] = [];
  if (baniId && baniLabel) choices.push({ label: baniLabel, scope: { baniId } });
  choices.push({ label: sourceWorkId==='source:B'?'Vaaran':sourceName(sourceWorkId) || 'Guru Granth Sahib', scope: { sourceWorkId: sourceWorkId || 'source:G' } });
  choices.push({ label: 'All three', scope: {} });
  return choices;
}

export function WordSheet({ pick, origin,tapped, close, baniId, baniLabel, inShabad }: { pick:(word:string,index:number)=>void; origin: Pick<import('../lib/persistence').ReadingPlace,'kind'|'id'|'subtitle'>; tapped: Tapped; close: () => void; baniId?: string; baniLabel?: string; inShabad: boolean }) {
  const { router, personal,setPersonal, toggleBookmark, setNote, say } = useStore();
  const word = cleanWord(tapped.word);
  const line = tapped.line;
  const choices = scopeChoices(line.sourceWorkId, baniId, baniLabel);
  const [chosen, setChosen] = useState(baniId ? 1 : 0);
  const [meaning, setMeaning] = useState<WordMeaning | null | undefined>(undefined);
  const [lookupError,fail]=useState(false);
  const [count, setCount] = useState<WordCount | null>(null);
  const [sisters, setSisters] = useState<Array<{ form: string; times: number }>>([]);
  const [noting, setNoting] = useState(false);
  const [note, setNoteText] = useState(personal.notes[line.id] ?? '');
  const scope = choices[Math.min(chosen, choices.length - 1)];

  useEffect(() => {
    setNoting(false);
    setNoteText(personal.notes[line.id] ?? '');
    // Only when another line is tapped.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line.id]);

  useEffect(() => {
    if (!word) return;
    let live = true;
    setMeaning(undefined);fail(false);
    void corpusGateway.wordMeaning?.(word, line.id).then(found => { if (live) setMeaning(found); }).catch(() => { if (live) fail(true); });
    return () => { live = false; };
  }, [word, line.id]);

  useEffect(() => {
    if (!word) return;
    let live = true;
    setCount(null);
    setSisters([]);
    void corpusGateway.wordCount?.(word, scope.scope).then(found => { if (live) setCount(found); }).catch(() => undefined);
    // The same word with another closing vowel, counted in the same place.
    void Promise.all(sisterSpellings(word).map(form => corpusGateway.wordCount?.(form, scope.scope).then(found => ({ form, times: found.occurrences }))))
      .then(found => { if (live) setSisters(found.filter((row): row is { form: string; times: number } => Boolean(row && row.times))); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word, chosen, baniId, line.sourceWorkId]);

  // Where the line was kept from is remembered when it is kept, never when it is let go.
  const keepOrigin=(key:'noteOrigins'|'bookmarkOrigins')=>setPersonal(p=>({...p,[key]:{...p[key],[line.id]:origin},origins:{...p.origins,[line.id]:p.origins?.[line.id]??origin}}));
  const dismiss=()=>{if(noting){if(note!==(personal.notes[line.id]??'')&&!window.confirm('Discard this note?'))return;setNoting(false);setNoteText(personal.notes[line.id]??'');return;}close()};
  const marked = personal.bookmarks.includes(line.id);
  const bookmark = () => {
    if (marked) { toggleBookmark(line.id); say('Bookmark removed.', { label: 'Undo', run: () => toggleBookmark(line.id) }); }
    else { keepOrigin("bookmarkOrigins"); toggleBookmark(line.id); say('Bookmarked.'); }
  };
  const saveNote = () => {
    const before = personal.notes[line.id] ?? '';
    if (note.trim()) keepOrigin("noteOrigins");
    setNote(line.id, note);
    setNoting(false);
    if (note.trim()) say('Note updated.');
    else if (before) say('Note removed.', { label: 'Undo', run: () => setNote(line.id, before) });
  };
  const source=line.sourceWorkId==='source:G'?'Sri Guru Granth Sahib Ji':origin.subtitle;
  const reference = `${tidyGurmukhi(line.gurmukhi)}\n${source} · ${whereLine({ lineId: line.id, sourceWorkId: line.sourceWorkId, ang: line.ang, raag: line.raag, contributor: line.contributorName })}`;
  const roman = word ? romanInLine(line, tapped.index) || meaning?.transliteration || '' : '';
  const times = (value: number) => `${value.toLocaleString('en-GB')} ${value === 1 ? 'time' : 'times'}`;

  return (
    <Sheet close={dismiss} clear={!noting} label={noting?"Note":word||"This line"} gurmukhi={!noting&&Boolean(word)} title={noting?'Note':word?<>{word}{roman&&<small lang="pa-Latn">{roman}</small>}</>:'This line'}>
      {!noting&&(word ? (
        <>
          {lookupError?<p role="alert">The dictionary could not be opened.</p>:meaning === undefined && <p className="muted small">Looking in the dictionary…</p>}
          {meaning === null && <p className="muted small">No dictionary entry for this word.</p>}
          {meaning && (
            <>
              {meaning.relatedForm?<p className="small muted">Close spelling · <span className="g" lang="pa-Guru">{meaning.relatedForm}</span></p>:!meaning.forThisLine?<p className="small muted">From another line · the meaning here may differ</p>:null}
              {meaning.meaningEn && <p>{meaning.meaningEn}</p>}
              {meaning.meaningPa && <p className="g pa" lang="pa-Guru">{meaning.meaningPa}</p>}
              <OtherEntries meaning={meaning}/>
              {(meaning.grammarEn||meaning.etymologyEn)&&<details><summary>Grammar and origin</summary><WordDetail meaning={meaning} /></details>}
            </>
          )}
          <div className="count">
            <b>{count ? times(count.occurrences) : '…'}</b>
            <span className="muted small">{count ? `in this spelling, in ${count.lines.toLocaleString('en-GB')} ${count.lines === 1 ? 'line' : 'lines'}` : 'counting'}</span>
          </div>
          <div className="chips" role="group" aria-label="Count this word in">
            {choices.map((choice, index) => (
              <button key={choice.label} className="chip" aria-pressed={index === chosen} onClick={() => setChosen(index)}>{choice.label}</button>
            ))}
          </div>
          {sisters.length > 0 && (
            <div className="sisters" role="group" aria-label="Other spellings of this word">
              {sisters.map(row => (
                <button key={row.form} className="chip" aria-label={`${row.form}, ${times(row.times)}`} onClick={() => { close(); router.push({ name: 'word', word: row.form, scope: scope.scope, scopeLabel: scope.label }); }}>
                  <span className="g" lang="pa-Guru">{row.form}</span>&nbsp;· {row.times.toLocaleString('en-GB')}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="chips" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi).split(/[\s\u00a0]+/u).filter(cleanWord).map((word,index)=><button className="chip g" key={index} onClick={()=>pick(cleanWord(word),index)}>{cleanWord(word)}</button>)}</div>
      ))}
      {noting && (
        <>
          <p className="g quote" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</p>
          <textarea autoFocus value={note} onChange={event => setNoteText(event.target.value)} placeholder="Your note on this line" aria-label="Your note on this line" />
          <div className="pair"><button className="pbtn" onClick={dismiss}>Cancel</button><button className="pbtn main" onClick={saveNote}>Save</button></div>
        </>
      )}
      {!noting&&<div className="rowbtns">
        {word && <button className="pbtn" onClick={() => { close(); router.push({ name: 'word', word, lineId:line.id, scope: scope.scope, scopeLabel: scope.label }); }}>Every line</button>}
        <button className="pbtn" aria-pressed={marked} aria-label={marked ? 'Remove bookmark' : 'Bookmark this line'} onClick={bookmark}>{marked ? 'Bookmarked' : 'Bookmark'}</button>
        <button className="pbtn" onClick={() => setNoting(true)}>{personal.notes[line.id] ? 'Edit note' : 'Add note'}</button>
        <button className="pbtn" onClick={() => void copyText(reference).then(done => say(done ? 'Line copied.' : 'Copying is not allowed here.'))}>Copy line</button>
        {!inShabad && line.textUnitId && <button className="pbtn" onClick={() => { close(); router.push({ name: 'reader', kind: 'shabad', id: line.textUnitId, lineId: line.id }); }}>Open Shabad</button>}
      </div>}
    </Sheet>
  );
}
