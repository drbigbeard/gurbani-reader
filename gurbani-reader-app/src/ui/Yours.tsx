// Yours: what was heard and read (kept automatically), bookmarks and notes.

import { useEffect, useMemo, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { CanonicalLine, TextUnitSummary } from '../types';
import { tidyGurmukhi, timeAgo, whereLine } from './common';
import { Icon } from './icons';
import { useStore } from './store';

type Tab = 'history' | 'bookmarks' | 'notes';

function useLines(ids: string[]) {
  const [lines, setLines] = useState<Map<string, CanonicalLine> | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    let live = true;
    if (!ids.length) { setLines(new Map()); return; }
    void corpusGateway.linesByIds(ids).then(found => { if (live) setLines(new Map(found.map(line => [line.id, line]))); }).catch(() => { if (live) setLines(new Map()); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return lines;
}

const lineWhere = (line: CanonicalLine) => whereLine({ sourceWorkId: line.sourceWorkId, ang: line.ang, raag: line.raag, contributor: line.contributorName });

export function Yours() {
  const { router, personal, toggleBookmark, say } = useStore();
  const [tab, setTab] = useState<Tab>('history');
  const [units, setUnits] = useState<Map<string, TextUnitSummary>>(new Map());
  const heard = personal.heard ?? [];
  const place = personal.place;
  const read = personal.history.slice(0, 60);
  const readKey = read.map(row => row.textUnitId).join('|');

  useEffect(() => {
    let live = true;
    if (!read.length) return;
    void corpusGateway.textUnitsByIds(read.map(row => row.textUnitId)).then(found => { if (live) setUnits(new Map(found.map(unit => [unit.id, unit]))); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readKey]);

  const noteIds = useMemo(() => Object.keys(personal.notes), [personal.notes]);
  const bookmarkLines = useLines(tab === 'bookmarks' ? personal.bookmarks : []);
  const noteLines = useLines(tab === 'notes' ? noteIds : []);

  const history = useMemo(() => [
    ...heard.map(row => ({ at: row.at, key: `h-${row.id}`, heard: row, read: null as null | typeof read[number] })),
    ...read.map(row => ({ at: row.visitedAt, key: `r-${row.textUnitId}`, heard: null as null | typeof heard[number], read: row })),
  ].sort((left, right) => right.at.localeCompare(left.at)), [heard, read]);

  return (
    <div className="scroll">
      <div className="page" style={{ gap: 10 }}>
        <div className="h1row">
          <h1 className="h1">Saved</h1>
          <button className="iconbtn" aria-label="Settings" onClick={() => router.push({ name: 'settings' })}><Icon name="gear" size={22} /></button>
        </div>
        <div className="tabs" role="group" aria-label="Show">
          <button aria-pressed={tab === 'history'} onClick={() => setTab('history')}>History</button>
          <button aria-pressed={tab === 'bookmarks'} onClick={() => setTab('bookmarks')}>Bookmarks</button>
          <button aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>Notes</button>
        </div>
        <div className="list">
          {tab === 'history' && (
            <>
              {place && place.kind !== 'shabad' && (
                <button className="item" onClick={() => router.push({ name: 'reader', kind: place.kind, id: place.id, lineId: place.lineId })}>
                  <span className="g" lang="pa-Guru">{tidyGurmukhi(place.title)}</span>
                  <span className="meta">Reading {timeAgo(place.at)} · {place.subtitle}</span>
                </button>
              )}
              {!history.length && !place && <p className="empty">Every Shabad you find by listening, and every Shabad you read, is kept here by itself.</p>}
              {history.map(row => {
                if (row.heard) {
                  const entry = row.heard;
                  return (
                    <button key={row.key} className="item" onClick={() => router.push({ name: 'heard', unitId: entry.textUnitId, lineId: entry.lineId, heardText: entry.heardText })}>
                      <span className="g" lang="pa-Guru">{tidyGurmukhi(entry.gurmukhi)}</span>
                      <span className="meta">Heard {timeAgo(entry.at)} · {entry.where}</span>
                    </button>
                  );
                }
                const entry = row.read!;
                const unit = units.get(entry.textUnitId);
                if (!unit) return null;
                return (
                  <button key={row.key} className="item" onClick={() => router.push({ name: 'reader', kind: 'shabad', id: entry.textUnitId, lineId: entry.lineId })}>
                    <span className="g" lang="pa-Guru">{tidyGurmukhi(unit.preview)}</span>
                    <span className="meta">Read {timeAgo(entry.visitedAt)} · {whereLine({ sourceWorkId: unit.sourceWorkId, ang: unit.firstAng, raag: unit.raag, contributor: unit.contributorName })}</span>
                  </button>
                );
              })}
            </>
          )}
          {tab === 'bookmarks' && (
            <>
              {!personal.bookmarks.length && <p className="empty">Tap any line while reading, then “Bookmark line”, to keep it here.</p>}
              {personal.bookmarks.length > 0 && !bookmarkLines && <p className="empty">Loading…</p>}
              {personal.bookmarks.map(id => {
                const line = bookmarkLines?.get(id);
                if (!line) return null;
                return (
                  <div className="itemrow" key={id}>
                    <button className="item" onClick={() => router.push({ name: 'reader', kind: 'shabad', id: line.textUnitId, lineId: line.id })}>
                      <span className="g" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</span>
                      <span className="meta">{lineWhere(line)}</span>
                    </button>
                    <button className="iconbtn" aria-label="Remove this bookmark" onClick={() => { toggleBookmark(id); say('Bookmark removed.'); }}><Icon name="close" /></button>
                  </div>
                );
              })}
            </>
          )}
          {tab === 'notes' && (
            <>
              {!noteIds.length && <p className="empty">Tap any line while reading, then “Add note”, to write beside it.</p>}
              {noteIds.length > 0 && !noteLines && <p className="empty">Loading…</p>}
              {noteIds.map(id => {
                const line = noteLines?.get(id);
                if (!line) return null;
                return (
                  <button key={id} className="item" onClick={() => router.push({ name: 'reader', kind: 'shabad', id: line.textUnitId, lineId: line.id })}>
                    <span className="g" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</span>
                    <span className="noteitem">{personal.notes[id]}</span>
                    <span className="meta">{lineWhere(line)}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
