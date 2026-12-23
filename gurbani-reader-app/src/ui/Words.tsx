// Words: how often each word occurs and what it means, counted in everything, in one source,
// or in one Bani.

import {matchesBani} from './rules';
import { useEffect, useMemo, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { RankedForm, WordCount, WordLine, WordMeaning, WordScope } from '../types';
import { Sheet } from './Appearance';
import { tidyGurmukhi, Top } from './common';
import { baniEntries, fold, GURMUKHI_LETTERS, type BaniEntry } from './data';
import { PagedFoot, usePaged } from './paged';
import { placeWithSource } from './Search';
import { useStore } from './store';
import { cleanWord, OtherEntries, WordDetail } from './WordSheet';

const SOURCES: Array<[string, WordScope]> = [
  ['All three', {}],
  ['Guru Granth Sahib', { sourceWorkId: 'source:G' }],
  ['Vaaran', { sourceWorkId: 'source:B' }],
  ['Dasam Bani', { sourceWorkId: 'source:D' }],
];
const scopeKey = (scope: WordScope) => scope.baniId ?? scope.sourceWorkId ?? 'all';

/** The chips that say where a word is counted. "One Bani" opens the list of Banis to choose from. */
export function ScopeChips({ scope, label, set }: { scope: WordScope; label: string; set: (scope: WordScope, label: string) => void }) {
  const [picking, setPicking] = useState(false);
  const [banis, setBanis] = useState<BaniEntry[]>([]);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    if (picking && !banis.length) void baniEntries().then(result => setBanis([...result.list.filter(row => row.id !== 'mahala9'), ...result.mahala9.map(row => ({ ...row, name: `Bani Mahala 9 · ${row.name}` }))])).catch(() => undefined);
  }, [picking, banis.length]);
  const wanted = fold(filter.trim());
  return (
    <>
      <div className="chips" role="group" aria-label="Count words in">
        {SOURCES.map(([name, value]) => (
          <button key={name} className="chip" aria-pressed={!scope.baniId && scopeKey(scope) === scopeKey(value)} onClick={() => set(value, name)}>{name}</button>
        ))}
        <button className="chip" aria-pressed={Boolean(scope.baniId)} onClick={() => setPicking(true)}>{scope.baniId ? label : 'One Bani…'}</button>
      </div>
      {picking && (
        <Sheet close={() => setPicking(false)} label="Choose a Bani">
          <h2>Count words in one Bani</h2>
          <input className="filter" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Find a Bani by name" aria-label="Find a Bani by name" />
          <div className="list">
            {!banis.length && <p className="empty">Loading…</p>}
            {banis.filter(row => matchesBani(row,wanted)).map(row => (
              <button key={row.id} className="item" onClick={() => { set({ baniId: row.id }, row.name); setPicking(false); }}>
                <span className="name">{row.name}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

export function Words({ scope: firstScope, scopeLabel }: { scope?: WordScope; scopeLabel?: string }) {
  const { router } = useStore();
  const [scope, setScope] = useState<WordScope>(firstScope ?? {sourceWorkId:'source:G'});
  const [label, setLabel] = useState(scopeLabel ?? 'Guru Granth Sahib');
  const [letter, setLetter] = useState('');
  const [total, setTotal] = useState<number | null>(null);
  const paged = usePaged<RankedForm>(async (limit, offset) => {
    const page = await corpusGateway.rankedWords?.(scope, letter, limit, offset);
    setTotal(page?.total ?? null);
    return page?.forms ?? [];
  }, `${scopeKey(scope)}|${letter}`, 80);
  return (
    <>
      <Top title="Words" />
      <div className="scroll">
        <div className="page" style={{ gap: 10, paddingTop: 4 }}>
          <ScopeChips scope={scope} label={label} set={(next, name) => { setScope(next); setLabel(name); }} />
          <div className="chips letters" role="group" aria-label="Words beginning with">
            <button className="chip plain" aria-pressed={!letter} onClick={() => setLetter('')}>Most used</button>
            {GURMUKHI_LETTERS.map(value => (
              <button key={value} className="chip" lang="pa-Guru" aria-pressed={letter === value} onClick={() => setLetter(value)}>{value}</button>
            ))}
          </div>
          <p className="muted small">
            {total === null ? ' ' : `${total.toLocaleString('en-GB')} different spellings${letter ? ` beginning with ${letter}` : ''} in ${label}, most used first.`}
          </p>
          <div className="list">
            {paged.rows.map(row => (
              <button key={row.form} className="item side" onClick={() => router.push({ name: 'word', word: row.form, scope, scopeLabel: label })}>
                <span className="g" lang="pa-Guru">{row.form}</span>
                <span className="num">{row.frequency.toLocaleString('en-GB')}</span>
              </button>
            ))}
          </div>
          <PagedFoot state={paged.state} more={paged.more} count={paged.rows.length} empty="No words here." />
        </div>
      </div>
    </>
  );
}

// Only the very spelling that was counted is marked, so the marks and the count agree.
function markWord(line: string, word: string) {
  const wanted = word.normalize('NFC');
  return tidyGurmukhi(line).split(/([\s\u00a0]+)/u).map((part, index) =>
    cleanWord(part) === wanted ? <mark key={index}>{part}</mark> : part);
}

export function Word({ lineId, word, scope: firstScope, scopeLabel }: { lineId?:string; word: string; scope?: WordScope; scopeLabel?: string }) {
  const { router } = useStore();
  const [scope, setScope] = useState<WordScope>(firstScope ?? {});
  const [label, setLabel] = useState(scopeLabel ?? 'All three');
  const [failed,fail]=useState(false);
  const [meaning, setMeaning] = useState<WordMeaning | null | undefined>(undefined);
  const [count, setCount] = useState<WordCount | null>(null);
  const key = useMemo(() => `${word}|${scopeKey(scope)}`, [word, scope]);

  useEffect(() => {
    let live = true;
    void corpusGateway.wordMeaning?.(word,lineId).then(found => { if (live) setMeaning(found); }).catch(() => { if (live) fail(true); });
    return () => { live = false; };
  }, [word,lineId]);
  useEffect(() => {
    let live = true;
    setCount(null);
    void corpusGateway.wordCount?.(word, scope).then(found => { if (live) setCount(found); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const paged = usePaged<WordLine>((limit, offset) => corpusGateway.wordLines?.(word, scope, limit, offset) ?? Promise.resolve([]), key, 40);

  return (
    <>
      <Top title="Word" />
      <div className="scroll">
        <div className="page" style={{ gap: 12, paddingTop: 4 }}>
          <div className="wordhead">
            <p className="g head" lang="pa-Guru">{word}</p>
            {meaning?.transliteration && <p className="muted">{meaning.transliteration}</p>}
            {failed&&<p role="alert">The dictionary could not be opened.</p>}
            {meaning?.relatedForm?<p className="small">Close spelling · {meaning.relatedForm}</p>:meaning&&!meaning.forThisLine&&lineId?<p className="small">From another line</p>:null}
            {meaning === null && <p className="muted small">No dictionary entry for this word.</p>}
            {meaning?.meaningEn && <p>{meaning.meaningEn}</p>}
            {meaning?.meaningPa && <p className="g pa" lang="pa-Guru" style={{ fontSize: 'var(--g-small)' }}>{meaning.meaningPa}</p>}
            {meaning && <WordDetail meaning={meaning} />}
            {meaning&&<OtherEntries meaning={meaning}/>}
            {meaning && <p className="small muted">Meaning from The Guru Granth Sahib Project's dictionary. A word can mean different things in different lines.</p>}
          </div>
          <ScopeChips scope={scope} label={label} set={(next, name) => { setScope(next); setLabel(name); }} />
          <p>
            {count
              ? <><b>{count.occurrences.toLocaleString('en-GB')}</b> {count.occurrences === 1 ? 'time' : 'times'} in {label}: {count.lines.toLocaleString('en-GB')} {count.lines === 1 ? 'line' : 'lines'}, {count.shabads.toLocaleString('en-GB')} {count.shabads === 1 ? 'Shabad' : 'Shabads'}.</>
              : 'Counting…'}
          </p>
          <div className="list">
            {paged.rows.map(row => (
              <button key={row.id} className="result" onClick={() => router.push({ name: 'reader', kind: scope.baniId?'bani':'shabad', id: scope.baniId||row.textUnitId, lineId: row.id })}>
                <span className="g" lang="pa-Guru">{markWord(row.gurmukhi, word)}</span>
                {row.english && <span className="en">{row.english}</span>}
                <span className="meta">{placeWithSource({ sourceWorkId: row.sourceWorkId, ang: row.ang, raag: row.raag, contributor: row.contributorName })}</span>
              </button>
            ))}
          </div>
          <PagedFoot state={paged.state} more={paged.more} count={paged.rows.length} empty={`This word does not occur in ${label}.`} />
        </div>
      </div>
    </>
  );
}
