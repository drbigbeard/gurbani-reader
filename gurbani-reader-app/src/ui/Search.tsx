// Search from Home. Any spelling, as you type; the words that matched are marked; English is
// shown beneath; first letters still work. Every result is a line from the reading database.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import { containsGurmukhi, excerptAround } from '../lib/search-core';
import { chosenMeaning, meaningSource } from '../lib/chosen-meaning';
import type { CanonicalLine, CorpusSearchResult, LineSummary, SearchCandidate } from '../types';
import { tidyGurmukhi, whereLine } from './common';
import {matchesBani,angNumber} from './rules';
import { baniEntries, type BaniEntry } from './data';
import { markEnglish, markMatch } from './highlight';
import { GurmukhiKeyboard } from './GurmukhiKeyboard';
import { Icon } from './icons';
import { useStore } from './store';
import { badAng, lettersTyped } from './rules';

interface Found {
  query: string;
  lines: CorpusSearchResult[];
  english: CorpusSearchResult[];
  words: SearchCandidate[];
  meaningLines:CanonicalLine[];
  summaries: Map<string, LineSummary>;
  total: number;
  englishFirst: boolean;
  /** Only short words were typed and English holds them: offered, searched when asked for. */
  englishHeld: boolean;
}

const sourceOf = (id: string | null | undefined) =>
  id === 'source:B' ? '' : id === 'source:D' ? '' : 'Guru Granth Sahib';

export function placeWithSource(row: { sourceWorkId?: string | null; ang?: number | null; raag?: string; contributor?: string }): string {
  return [sourceOf(row.sourceWorkId), whereLine(row)].filter(Boolean).join(' · ');
}

export function Search({ q, active }: { q?: string; active: boolean }) {
  const { prefs, router, personal,setPersonal, rememberSearch } = useStore();
  const [text, setText] = useState(q ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys,setKeys]=useState(true);
  const [custom,setCustom]=useState(true);
  const [limit,setLimit]=useState(40);
  const [retry,setRetry]=useState(0);
  const [failed,fail]=useState(false);
  const [phone,setPhone]=useState(false);
  const [asked,setAsked]=useState('');
  const [opened,setOpened]=useState('');
  const [dragging,setDragging]=useState(false);
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const moved = useRef(0);
  const [banis, setBanis] = useState<BaniEntry[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const run = useRef(0);

  useEffect(() => { void baniEntries().then(result => setBanis(result.list)).catch(() => undefined); }, []);
  useEffect(()=>{if(!active){setKeys(false);setPhone(false);input.current?.blur()};},[active]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opening Search puts the cursor in the box, at the end of any words handed over, with the
  // Gurmukhi keys up. Once only: coming back from a result leaves the list as it was.
  const entered = useRef(false);
  useEffect(() => {
    if (!active || entered.current) return;
    entered.current = true;
    const box = input.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    try { box.setSelectionRange(box.value.length, box.value.length); } catch { /* some boxes cannot hold a cursor position */ }
  }, [active]);

  useEffect(() => {
    const query = text.trim();
    const mine = ++run.current;
    fail(false);
    if (lettersTyped(query) < 2 || badAng(query)) { setFound(null); setBusy(false); return; }
    setBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await corpusGateway.searchCorpus(query, undefined, limit, 'auto', { english: asked === query });
        const lines = response.results.filter(row => row.resultType === 'sabad');
        const english = response.results.filter(row => row.resultType === 'translation').slice(0, 20);
        const ids = lines.map(row => row.lineId).filter((id): id is string => Boolean(id));
        const summaries = (await corpusGateway.lineSummaries?.(ids)) ?? new Map<string, LineSummary>();
        if (mine !== run.current) return;
        setFound({ query, meaningLines:[], lines, english, words: response.candidateForms.slice(0, 4), summaries, total: response.total ?? lines.length, englishFirst: Boolean(response.englishFirst), englishHeld: Boolean(response.englishHeld) });
        if (prefs.showMeaning && prefs.translationSource==='tggsp' && ids.length) {
          const meaningLines=await corpusGateway.meaningLines?.(ids)??[];
          if(mine===run.current)setFound(current=>current?.query===query?{...current,meaningLines}:current);
        }
      } catch {
        // A failed search is not an empty one: what was last found stays, with the way to try again.
        if(mine===run.current)fail(true)
      } finally {
        if (mine === run.current) setBusy(false);
      }
    }, 170);
    return () => window.clearTimeout(timer);
  }, [text,retry,limit,asked,prefs.translationSource,prefs.showMeaning]);
  useEffect(()=>{setLimit(40);setOpened('')},[text]);

  const query = text.trim();
  const baniHits = useMemo(() => {
    if (query.length < 2) return [];
    return banis.filter(row=>matchesBani(row,query)).slice(0,3);
  }, [banis, query]);
  const ang=angNumber(query);
  const recent = personal.searchHistory.slice(0, 8);

  // Putting the keyboard away by dragging must not change which result is under the finger:
  // rows keep their short form until the finger lifts, and the first one in view stays where it was.
  const compact = keys || phone || dragging;
  const hold = () => {
    const box = list.current;
    const first = box && [...box.querySelectorAll<HTMLElement>('[data-row]')].find(row => row.getBoundingClientRect().bottom > box.getBoundingClientRect().top);
    anchor.current = box && first ? { id: first.dataset.row ?? '', top: first.getBoundingClientRect().top - box.getBoundingClientRect().top } : null;
  };
  useLayoutEffect(() => {
    const box = list.current;
    const kept = anchor.current;
    anchor.current = null;
    if (!box || !kept || compact) return;
    const row = [...box.querySelectorAll<HTMLElement>('[data-row]')].find(found => found.dataset.row === kept.id);
    if (row) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - kept.top;
  }, [compact]);
  const drag = () => { moved.current = Date.now(); if (keys || phone) { setDragging(true); setKeys(false); input.current?.blur(); } };
  const lift = () => { if (dragging) { hold(); setDragging(false); } };

  const open = (row: Pick<CorpusSearchResult, 'textUnitId' | 'lineId'>) => {
    if (!row.textUnitId || Date.now() - moved.current < 350) return;
    rememberSearch(query);
    router.push({ name: 'reader', kind: 'shabad', id: row.textUnitId, lineId: row.lineId || null });
  };

  return (
    <>
      <div className="searchbar">
        <button className="iconbtn" aria-label="Back" onClick={router.back}><Icon name="back" /></button>
        <input
          ref={input}
          value={text}
          onChange={event => setText(event.target.value)}
          placeholder="First letter of each word"
          aria-label="Search Gurbani"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onFocus={()=>custom?setKeys(true):setPhone(true)} onClick={()=>custom&&setKeys(true)} onBlur={()=>setPhone(false)} inputMode={custom ? 'none' : undefined}
          onKeyDown={event => { if (event.key === 'Enter') input.current?.blur(); }}
        />
        {text && <button className="iconbtn" aria-label="Clear" onClick={() => { setText(''); if (!keys) input.current?.focus(); }}><Icon name="close" /></button>}
        <button className="chipbtn" aria-label={custom?'English keyboard':'Gurmukhi keyboard'} onClick={()=>{input.current?.blur();setCustom(!custom);setKeys(!custom);requestAnimationFrame(()=>input.current?.focus())}}>{custom?'abc':'ੳ ਅ'}</button>
      </div>
      <div ref={list} className={'scroll results'+(compact?' compact':'')} onTouchMove={drag} onTouchEnd={lift} onTouchCancel={lift} onWheel={()=>{if(keys){hold();setKeys(false);input.current?.blur()}}}>
        <div className="page" style={{ gap: 0, paddingTop: 6 }}>
          {!query && (
            <>

              {recent.length > 0 && <button className="chip" onClick={()=>setPersonal(p=>({...p,searchHistory:[]}))}>Clear recent searches</button>}
              {recent.map(row => (
                <button key={row.id} className="item" onClick={() => setText(row.query)}>
                  <span className="name" lang={containsGurmukhi(row.query) ? 'pa-Guru' : undefined}>{row.query}</span>
                </button>
              ))}
            </>
          )}
          {query&&lettersTyped(query)<2&&!ang&&!badAng(query)&&<p className="muted small">Type one more letter</p>}
          {badAng(query)&&<p className="muted small">Ang 1 to 1430</p>}
          {failed&&<button className="pbtn" onClick={()=>setRetry(n=>n+1)}>Search failed · Try again</button>}
          {ang > 0 && (
            <button className="item" onClick={()=>{rememberSearch(query);router.push({ name: 'reader', kind: 'ang', id: String(ang) })}}>
              <span className="name">Open Ang {ang}</span><span className="meta">Guru Granth Sahib</span>
            </button>
          )}
          {baniHits.map(row => (
            <button key={row.id} className="item" onClick={()=>{rememberSearch(query);router.push(row.id === 'mahala9' ? { name: 'mahala9' } : { name: 'reader', kind: 'bani', id: row.id })}}>
              <span className="g" lang="pa-Guru">{row.gurmukhi}</span>
              <span className="meta">Bani · {row.name}</span>
            </button>
          ))}
          {found && found.query === query && !compact && found.words.length > 0 && (
            <>
              <p className="grouphead">Words</p>
              <div className="chips" style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                {found.words.map(word => (
                  <button key={word.gurmukhi} className="chip" onClick={()=>{rememberSearch(query);router.push({ name: 'word', word: word.gurmukhi })}}>
                    <span className="g" lang="pa-Guru" style={{ color: 'var(--ink)' }}>{word.gurmukhi}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {found && found.query === query && found.englishHeld && asked !== query && (
            <button className="item" data-english onClick={() => setAsked(query)}><span className="name">“{query}” in English</span></button>
          )}
          <div className="hits">
          {found && found.lines.map((row,index) => {
            const summary = row.lineId ? found.summaries.get(row.lineId) : undefined;
            const selected=found.meaningLines.find(line=>line.id===row.lineId);
            const snippet=selected?chosenMeaning(selected,found.meaningLines,prefs):prefs.showMeaning&&prefs.translationSource==='banidb'?summary?.english:'';
            const marked = markMatch(query, tidyGurmukhi(row.gurmukhi), row.transliteration, row.matchKind === 'first-letters');
            return (
              <Fragment key={row.id}>
              <button data-row={row.id} disabled={found.query!==query} className="result" onClick={() => open(row)}>
                {index>0&&found.lines[index-1].matchKind==='first-letters'&&row.matchKind!=='first-letters'&&<span className="grouphead">As a word</span>}<span className="g" lang="pa-Guru">{marked.gurmukhi}</span>
                {row.transliteration && <span className="tr">{marked.roman}</span>}
                {snippet && <span className="en" lang={prefs.tggspLanguage==='panjabi' && prefs.translationSource==='tggsp'?'pa-Guru':undefined}><small className="sourcecue" lang="en">{selected?meaningSource(selected,found.meaningLines,prefs):'BaniDB'} </small>{snippet}</span>}
                <span className="meta">
                  {whereLine({ lineId: row.lineId, sourceWorkId: row.sourceWorkId, ang: summary?.ang ?? row.ang, raag: summary?.raag, contributor: summary?.contributorName || row.contributorName })}

                </span>
              </button>
              {row.places && row.places.length > 0 && (opened === row.id
                ? row.places.slice(0, 60).map(place => (
                  <button key={place.lineId} className="item place" disabled={found.query!==query} onClick={() => open(place)}>
                    {tidyGurmukhi(place.gurmukhi) !== tidyGurmukhi(row.gurmukhi) && <span className="g" lang="pa-Guru">{tidyGurmukhi(place.gurmukhi)}</span>}
                    <span className="meta">{whereLine({ lineId: place.lineId, sourceWorkId: place.sourceWorkId, ang: place.ang, contributor: place.contributorName })}</span>
                  </button>
                ))
                : <button className="item place" data-places={row.places.length} onClick={() => setOpened(row.id)}><span className="meta">and {row.places.length} more {row.places.length === 1 ? 'place' : 'places'}</span></button>)}
              </Fragment>
            );
          })}
          {found&&found.total>found.lines.length&&<button className="pbtn" onClick={()=>setLimit(limit+40)}>Show more</button>}
          {found && found.query === query && found.english.length > 0 && (
            <>
              <div className={'englishHits'+(found.englishFirst?' priority':'')}><p className="grouphead">English meaning</p>
              {found.english.map(row => (
                <button key={row.id} className="result" onClick={() => open(row)}>
                  <span className="g" lang="pa-Guru">{tidyGurmukhi(row.gurmukhi)}</span>
                  <span className="en"><small className="sourcecue">{row.title==='tggsp'?'SikhRI':'BaniDB'} </small>{markEnglish(query, excerptAround(row.english, query, 110) || row.english.slice(0, 160))}</span>
                  <span className="meta">{placeWithSource({ sourceWorkId: row.sourceWorkId, ang: row.ang, contributor: row.contributorName })}</span>
                </button>
              ))}
              </div>
            </>
          )}
          </div>
          {lettersTyped(query) >= 2 && busy && !found && <p className="empty">Searching…</p>}
          {found && found.query === query && !busy && !failed && !found.lines.length && !found.english.length && !found.words.length && !found.englishHeld && !baniHits.length && !ang && (
            <p className="empty">Nothing found. Try the first letter of each word, or fewer words.</p>
          )}
        </div>
      </div>
      {keys && <GurmukhiKeyboard input={input} value={text} onChange={setText} close={() => setKeys(false)} />}
    </>
  );
}
