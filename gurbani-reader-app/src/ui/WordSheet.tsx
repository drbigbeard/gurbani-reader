// Tap a word: its meaning from the dictionary in the database, how often it occurs (in one
// source, one Bani or everywhere), and what can be done with the line. The text stays in view.

import { useEffect, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { CanonicalLine, WordCount, WordMeaning, WordScope } from '../types';
import { Sheet } from './Appearance';
import { copyText, sourceName, tidyGurmukhi, whereLine } from './common';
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

export const cleanWord = (text: string) => (text.normalize('NFC').match(/[\p{L}\p{M}]+/u)?.[0] ?? '');

export interface ScopeChoice {
  label: string;
  scope: WordScope;
}

export function scopeChoices(sourceWorkId: string, baniId?: string, baniLabel?: string): ScopeChoice[] {
  const choices: ScopeChoice[] = [];
  if (baniId && baniLabel) choices.push({ label: baniLabel, scope: { baniId } });
  choices.push({ label: sourceName(sourceWorkId) || 'Guru Granth Sahib', scope: { sourceWorkId: sourceWorkId || 'source:G' } });
  choices.push({ label: 'Everything', scope: {} });
  return choices;
}

export function WordSheet({ tapped, close, baniId, baniLabel, inShabad }: { tapped: Tapped; close: () => void; baniId?: string; baniLabel?: string; inShabad: boolean }) {
  const { router, personal, toggleBookmark, setNote, say } = useStore();
  const word = cleanWord(tapped.word);
  const line = tapped.line;
  const choices = scopeChoices(line.sourceWorkId, baniId, baniLabel);
  const [chosen, setChosen] = useState(baniId ? 1 : 0);
  const [meaning, setMeaning] = useState<WordMeaning | null | undefined>(undefined);
  const [count, setCount] = useState<WordCount | null>(null);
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
    setMeaning(undefined);
    void corpusGateway.wordMeaning?.(word, line.id).then(found => { if (live) setMeaning(found); }).catch(() => { if (live) setMeaning(null); });
    return () => { live = false; };
  }, [word, line.id]);

  useEffect(() => {
    if (!word) return;
    let live = true;
    setCount(null);
    void corpusGateway.wordCount?.(word, scope.scope).then(found => { if (live) setCount(found); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word, chosen, baniId, line.sourceWorkId]);

  const marked = personal.bookmarks.includes(line.id);
  const reference = `${tidyGurmukhi(line.gurmukhi)}\n${whereLine({ sourceWorkId: line.sourceWorkId, ang: line.ang, raag: line.raag, contributor: line.contributorName })}`;

  return (
    <Sheet close={close} clear label={word ? `Meaning of ${word}` : 'This line'}>
      {word ? (
        <>
          <p className="g word" lang="pa-Guru">{word}{meaning?.transliteration && <span>{meaning.transliteration}</span>}</p>
          {meaning === undefined && <p className="muted small">Looking in the dictionary…</p>}
          {meaning === null && <p className="muted small">The dictionary in this app has no entry for this word yet.</p>}
          {meaning && (
            <>
              {meaning.meaningEn && <p>{meaning.meaningEn}</p>}
              {meaning.meaningPa && <p className="g pa" lang="pa-Guru">{meaning.meaningPa}</p>}
              <WordDetail meaning={meaning} />
              {meaning.relatedForm
                ? <p className="small muted">From a related form: <span className="g" lang="pa-Guru">{meaning.relatedForm}</span>. The dictionary has no entry for this exact spelling.</p>
                : !meaning.forThisLine && <p className="small muted">This is its meaning in another line; here it may differ.</p>}
            </>
          )}
          <div className="count">
            <b>{count ? count.occurrences.toLocaleString('en-GB') : '…'}</b>
            <span className="muted small">{count ? `${count.occurrences === 1 ? 'time' : 'times'}, in ${count.lines.toLocaleString('en-GB')} ${count.lines === 1 ? 'line' : 'lines'}` : 'counting'}</span>
          </div>
          <div className="chips" role="group" aria-label="Count this word in">
            {choices.map((choice, index) => (
              <button key={choice.label} className="chip" aria-pressed={index === chosen} onClick={() => setChosen(index)}>{choice.label}</button>
            ))}
          </div>
        </>
      ) : (
        <p className="g" lang="pa-Guru" style={{ fontSize: 19 }}>{tidyGurmukhi(line.gurmukhi)}</p>
      )}
      {noting && (
        <>
          <textarea value={note} onChange={event => setNoteText(event.target.value)} placeholder="Your note on this line" aria-label="Your note on this line" />
          <button className="pbtn main" onClick={() => { setNote(line.id, note); setNoting(false); say(note.trim() ? 'Note kept under Saved.' : 'Note removed.'); }}>Keep note</button>
        </>
      )}
      <div className="rowbtns">
        {word && <button className="pbtn" onClick={() => { close(); router.push({ name: 'word', word, scope: scope.scope, scopeLabel: scope.label }); }}>Every line with it</button>}
        <button className="pbtn" aria-pressed={marked} onClick={() => { toggleBookmark(line.id); say(marked ? 'Bookmark removed.' : 'Bookmarked under Saved.'); }}>{marked ? 'Remove bookmark' : 'Bookmark line'}</button>
        {!noting && <button className="pbtn" onClick={() => setNoting(true)}>{personal.notes[line.id] ? 'Edit note' : 'Add note'}</button>}
        <button className="pbtn" onClick={() => void copyText(reference).then(done => say(done ? 'Line copied.' : 'Copying is not allowed here.'))}>Copy line</button>
        {!inShabad && line.textUnitId && <button className="pbtn" onClick={() => { close(); router.push({ name: 'reader', kind: 'shabad', id: line.textUnitId, lineId: line.id }); }}>Open the Shabad</button>}
      </div>
    </Sheet>
  );
}
