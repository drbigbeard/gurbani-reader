// Yours: what was heard and read (kept automatically), bookmarks and notes.

import { useEffect, useMemo, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { CanonicalLine, TextUnitSummary } from '../types';
import { Sheet } from './Appearance';
import { tidyGurmukhi, timeAgo, whereLine } from './common';
import { Icon } from './icons';
import { useStore } from './store';

type Tab = 'history' | 'bookmarks' | 'notes';

function useLines(ids: string[], attempt=0) {
  const [lines, setLines] = useState<Map<string, CanonicalLine> | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    let live = true;
    if (!ids.length) { setLines(new Map()); return; }
    void corpusGateway.linesByIds(ids).then(found => { if (live) setLines(new Map(found.map(line => [line.id, line]))); }).catch(() => { if (live) setLines(new Map()); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key,attempt]);
  return lines;
}

const lineWhere = (line: CanonicalLine) => whereLine({ lineId: line.id, sourceWorkId: line.sourceWorkId, ang: line.ang, raag: line.raag, contributor: line.contributorName });

export function Yours() {
  const { router, personal, toggleBookmark, setNote, say } = useStore();
  const [editing, setEditing] = useState<{ id: string; gurmukhi: string; text: string } | null>(null);
  const [attempt,retry]=useState(0);
  const [tab, setTab] = useState<Tab>('history');
  const [units, setUnits] = useState<Map<string, TextUnitSummary>>(new Map());
  const dismissEdit=()=>{
    if(editing && editing.text!==personal.notes[editing.id] && !window.confirm('Discard changes to this note?'))return;
    setEditing(null);
  };
  const originFor=(id:string)=>(tab==='notes'?personal.noteOrigins:personal.bookmarkOrigins)?.[id]??personal.origins?.[id];
  const go=(line:CanonicalLine)=>{
    const origin=originFor(line.id);
    const local=line.id.match(/^bani-line:(.*):\d+$/u);
    router.push({name:'reader',kind:origin?.kind??(local?'bani':'shabad'),id:origin?.id??local?.[1]??line.textUnitId,lineId:line.id});
  };
  const heard = personal.heard ?? [];
  // Every Bani, Ang or Vaar being read keeps its own place, newest first.
  const places = Object.values(personal.places ?? {}).filter(row => row && row.kind !== 'shabad').sort((left, right) => right.at.localeCompare(left.at));
  const place = places[0] ?? (personal.place?.kind !== 'shabad' ? personal.place : undefined);
  const read = personal.history.slice(0, 100);
  const readLines = useLines(read.flatMap(row=>row.lineId?[row.lineId]:[]),attempt);
  const readKey = read.map(row => row.textUnitId).join('|');

  useEffect(() => {
    let live = true;
    if (!read.length) return;
    void corpusGateway.textUnitsByIds(read.map(row => row.textUnitId)).then(found => { if (live) setUnits(new Map(found.map(unit => [unit.id, unit]))); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readKey,attempt]);

  const noteIds = useMemo(() => Object.keys(personal.notes).reverse(), [personal.notes]);
  const bookmarkLines = useLines(tab === 'bookmarks' ? personal.bookmarks : [],attempt);
  const noteLines = useLines(tab === 'notes' ? noteIds : [],attempt);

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
        {((tab==='bookmarks'&&bookmarkLines&&personal.bookmarks.some(id=>!bookmarkLines.has(id)))||
          (tab==='notes'&&noteLines&&noteIds.some(id=>!noteLines.has(id)))||
          (tab==='history'&&read.some(entry=>!units.has(entry.textUnitId)))) &&
          <button className="pbtn" onClick={()=>retry(n=>n+1)}>Retry missing references</button>}
        <div className="list">
          {tab === 'history' && (
            <>
              {(places.length ? places : place ? [place] : []).map(row => (
                <button key={`${row.kind}-${row.id}`} className="item" onClick={() => router.push({ name: 'reader', kind: row.kind, id: row.id, lineId: row.lineId })}>
                  <span className="g" lang="pa-Guru">{tidyGurmukhi(row.title)}</span>
                  <span className="meta">Reading {timeAgo(row.at)} · {row.subtitle}</span>
                </button>
              ))}
              {!history.length && !place && <p className="empty">What you hear and read is kept here for you.</p>}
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
                if (!unit) return <p key={row.key} className="muted">Reading reference {entry.textUnitId} · <button className="chip" onClick={()=>router.push({name:'reader',kind:'shabad',id:entry.textUnitId,lineId:entry.lineId})}>Open</button></p>;
                const target=entry.lineId?readLines?.get(entry.lineId):undefined;
                return (
                  <button key={row.key} className="item" onClick={() => router.push({ name: 'reader', kind: 'shabad', id: entry.textUnitId, lineId: entry.lineId })}>
                    <span className={unit.previewIsHeading ? 'g muted headonly' : 'g'} lang="pa-Guru">{tidyGurmukhi(unit.preview)}</span>
                    <span className="meta">Read {timeAgo(entry.visitedAt)} · {target ? lineWhere(target) : whereLine({ sourceWorkId: unit.sourceWorkId, ang: unit.firstAng, raag: unit.raag, contributor: unit.contributorName })}</span>
                  </button>
                );
              })}
            </>
          )}
          {tab === 'bookmarks' && (
            <>
              {!personal.bookmarks.length && <p className="empty">Tap a line while reading, then “Bookmark”.</p>}
              {personal.bookmarks.length > 0 && !bookmarkLines && <p className="empty">Loading…</p>}
              {personal.bookmarks.map(id => {
                const line = bookmarkLines?.get(id);
                if (!line && !bookmarkLines) return null;
                if (!line) return <p className="muted" key={id}>Saved line unavailable · {personal.notes[id]||id}</p>;
                return (
                  <div className="itemrow" key={id}>
                    <button className="item" onClick={() => go(line)}>
                      <span className="g" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</span>
                      <span className="meta">{originFor(line.id)?.subtitle||lineWhere(line)}</span>
                    </button>
                    <button className="iconbtn" aria-label="Remove this bookmark" onClick={() => { toggleBookmark(id); say('Bookmark removed.', { label: 'Undo', run: () => toggleBookmark(id) }); }}><Icon name="close" /></button>
                  </div>
                );
              })}
            </>
          )}
          {tab === 'notes' && (
            <>
              {!noteIds.length && <p className="empty">Tap a line while reading, then “Add note”.</p>}
              {noteIds.length > 0 && !noteLines && <p className="empty">Loading…</p>}
              {noteIds.map(id => {
                const line = noteLines?.get(id);
                if (!line && !noteLines) return null;
                if (!line) return <p className="muted" key={id}>Saved line unavailable · {personal.notes[id]||id}</p>;
                return (
                  <div className="itemrow" key={id}>
                    <button className="item" onClick={() => go(line)}>
                      <span className="g" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</span>
                      <span className="noteitem">{personal.notes[id]}</span>
                      <span className="meta">{originFor(line.id)?.subtitle||lineWhere(line)}</span>
                    </button>
                    <button className="iconbtn" aria-label="Edit this note" onClick={() => setEditing({ id, gurmukhi: line.gurmukhi, text: personal.notes[id] })}><Icon name="edit" /></button>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
      {editing && (
        <Sheet close={dismissEdit} label="Note">
          <p className="g quote" lang="pa-Guru">{tidyGurmukhi(editing.gurmukhi)}</p>
          <textarea autoFocus value={editing.text} onChange={event => setEditing({ ...editing, text: event.target.value })} aria-label="Your note on this line" />
          <div className="pair">
            <button className="pbtn" onClick={dismissEdit}>Cancel</button>
            <button className="pbtn main" onClick={() => {
              const before = personal.notes[editing.id];
              setNote(editing.id, editing.text);
              setEditing(null);
              if (editing.text.trim()) say('Note updated.'); else say('Note removed.', { label: 'Undo', run: () => setNote(editing.id, before) });
            }}>Save</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
