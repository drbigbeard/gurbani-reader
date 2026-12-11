// Search from Home. Any spelling, as you type; the words that matched are marked; English is
// shown beneath; first letters still work. Every result is a line from the reading database.

import { useEffect, useMemo, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import { containsGurmukhi, excerptAround } from '../lib/search-core';
import type { CorpusSearchResult, LineSummary, SearchCandidate } from '../types';
import { tidyGurmukhi, whereLine } from './common';
import { baniEntries, fold, type BaniEntry } from './data';
import { markEnglish, markMatch } from './highlight';
import { GurmukhiKeyboard } from './GurmukhiKeyboard';
import { Icon } from './icons';
import { useStore } from './store';

interface Found {
  query: string;
  lines: CorpusSearchResult[];
  english: CorpusSearchResult[];
  words: SearchCandidate[];
  summaries: Map<string, LineSummary>;
}

const sourceOf = (id: string | null | undefined) =>
  id === 'source:B' ? '' : id === 'source:D' ? '' : 'Guru Granth Sahib';

export function placeWithSource(row: { sourceWorkId?: string | null; ang?: number | null; raag?: string; contributor?: string }): string {
  return [sourceOf(row.sourceWorkId), whereLine(row)].filter(Boolean).join(' · ');
}

export function Search({ q, active }: { q?: string; active: boolean }) {
  const { router, personal, rememberSearch } = useStore();
  const [text, setText] = useState(q ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState(false);
  const [banis, setBanis] = useState<BaniEntry[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const run = useRef(0);

  useEffect(() => { void baniEntries().then(result => setBanis(result.list)).catch(() => undefined); }, []);
  useEffect(() => { if (active && !text) input.current?.focus(); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) { setFound(null); setBusy(false); return; }
    const mine = ++run.current;
    setBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await corpusGateway.searchCorpus(query, undefined, 40);
        const lines = response.results.filter(row => row.resultType === 'sabad');
        const english = response.results.filter(row => row.resultType === 'translation').slice(0, 20);
        const ids = lines.map(row => row.lineId).filter((id): id is string => Boolean(id));
        const summaries = (await corpusGateway.lineSummaries?.(ids)) ?? new Map<string, LineSummary>();
        if (mine !== run.current) return;
        setFound({ query, lines, english, words: response.candidateForms.slice(0, 4), summaries });
      } catch {
        if (mine === run.current) setFound({ query, lines: [], english: [], words: [], summaries: new Map() });
      } finally {
        if (mine === run.current) setBusy(false);
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [text]);

  const query = text.trim();
  const baniHits = useMemo(() => {
    if (query.length < 2) return [];
    const wanted = fold(query);
    return banis.filter(row => fold(row.name).includes(wanted) || (containsGurmukhi(query) && row.gurmukhi.includes(query))).slice(0, 3);
  }, [banis, query]);
  const ang = /^\d{1,4}$/u.test(query) && Number(query) >= 1 && Number(query) <= 1430 ? Number(query) : 0;
  const recent = personal.searchHistory.slice(0, 8);

  const open = (row: CorpusSearchResult) => {
    if (!row.textUnitId) return;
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
          placeholder="Any spelling, or first letters"
          aria-label="Search Gurbani"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode={keys ? 'none' : undefined}
          onKeyDown={event => { if (event.key === 'Enter') input.current?.blur(); }}
        />
        {text && <button className="iconbtn" aria-label="Clear" onClick={() => { setText(''); if (!keys) input.current?.focus(); }}><Icon name="close" /></button>}
        <button className={keys ? 'chipbtn on' : 'chipbtn'} lang="pa-Guru" aria-label="Gurmukhi keyboard" aria-pressed={keys} onClick={() => { input.current?.blur(); setKeys(!keys); }}>ੳ ਅ</button>
      </div>
      <div className="scroll">
        <div className="page" style={{ gap: 0, paddingTop: 6 }}>
          {!query && (
            <>
              <p className="muted small" style={{ padding: '12px 0', textAlign: 'center' }}>
                Type a line as you remember it, in English letters or ਗੁਰਮੁਖੀ (tap ੳ ਅ for a Gurmukhi keyboard). The first letter of each word also works: <i>hjkh</i> or ਹਜਕਹ.
              </p>
              {recent.length > 0 && <p className="grouphead">Recent</p>}
              {recent.map(row => (
                <button key={row.id} className="item" onClick={() => setText(row.query)}>
                  <span className="name" lang={containsGurmukhi(row.query) ? 'pa-Guru' : undefined}>{row.query}</span>
                </button>
              ))}
            </>
          )}
          {ang > 0 && (
            <button className="item" onClick={() => router.push({ name: 'reader', kind: 'ang', id: String(ang) })}>
              <span className="name">Open Ang {ang}</span><span className="meta">Guru Granth Sahib</span>
            </button>
          )}
          {baniHits.map(row => (
            <button key={row.id} className="item" onClick={() => router.push(row.id === 'mahala9' ? { name: 'mahala9' } : { name: 'reader', kind: 'bani', id: row.id })}>
              <span className="g" lang="pa-Guru">{row.gurmukhi}</span>
              <span className="meta">Bani · {row.name}</span>
            </button>
          ))}
          {found && found.query === query && found.words.length > 0 && (
            <div className="chips" style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
              {found.words.map(word => (
                <button key={word.gurmukhi} className="chip" onClick={() => router.push({ name: 'word', word: word.gurmukhi })}>
                  <span className="g" lang="pa-Guru" style={{ color: 'var(--ink)', marginRight: 6 }}>{word.gurmukhi}</span>the word
                </button>
              ))}
            </div>
          )}
          {found && found.query === query && found.lines.map(row => {
            const summary = row.lineId ? found.summaries.get(row.lineId) : undefined;
            const marked = markMatch(query, tidyGurmukhi(row.gurmukhi), row.transliteration, row.matchKind === 'first-letters');
            return (
              <button key={row.id} className="result" onClick={() => open(row)}>
                <span className="g" lang="pa-Guru">{marked.gurmukhi}</span>
                {row.transliteration && <span className="tr">{marked.roman}</span>}
                {summary?.english && <span className="en">{summary.english}</span>}
                <span className="meta">
                  {placeWithSource({ sourceWorkId: row.sourceWorkId, ang: summary?.ang ?? row.ang, raag: summary?.raag, contributor: summary?.contributorName || row.contributorName })}
                  {row.matchKind === 'first-letters' ? ' · first letters' : ''}
                </span>
              </button>
            );
          })}
          {found && found.query === query && found.english.length > 0 && (
            <>
              <p className="grouphead">These words in the English meaning</p>
              {found.english.map(row => (
                <button key={row.id} className="result left" onClick={() => open(row)}>
                  <span className="g" lang="pa-Guru">{tidyGurmukhi(row.gurmukhi)}</span>
                  <span className="en">{markEnglish(query, excerptAround(row.english, query, 110) || row.english.slice(0, 160))}</span>
                  <span className="meta">{placeWithSource({ sourceWorkId: row.sourceWorkId, ang: row.ang, contributor: row.contributorName })}</span>
                </button>
              ))}
              <p className="muted small" style={{ padding: '10px 0' }}>English is matched word for word. Searching by meaning is not in this build.</p>
            </>
          )}
          {query.length >= 2 && busy && !found && <p className="empty">Searching…</p>}
          {found && found.query === query && !busy && !found.lines.length && !found.english.length && !baniHits.length && !ang && (
            <p className="empty">Nothing found for this. Try fewer words, or the first letter of each word.</p>
          )}
        </div>
      </div>
      {keys && <GurmukhiKeyboard value={text} onChange={setText} close={() => setKeys(false)} />}
    </>
  );
}
