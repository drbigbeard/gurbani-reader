import {matchesBani} from './rules';
// Banis: only Banis. The groups are chips that are always in view; a star pins a Bani to the top.

import { useEffect, useMemo, useState } from 'react';
import type { TggspCollectionSummary } from '../types';
import { Failed } from './Browse';
import { Top } from './common';
import { BANI_GROUPS, baniEntries, fold, sanskarEntries, type BaniEntry } from './data';
import { Icon } from './icons';
import { useStore } from './store';

function BaniRow({ row, starred, star, open }: { row: BaniEntry; starred?: boolean; star?: () => void; open: () => void }) {
  return (
    <div className="itemrow">
      <button className="item" onClick={open}>
        <span className="g" lang="pa-Guru">{row.gurmukhi}</span>
        <span className="meta">{[row.name, row.detail].filter(Boolean).join(' · ')}</span>
      </button>
      {star && (
        <button className="iconbtn" aria-pressed={starred} aria-label={starred ? `Remove ${row.name} from your Banis` : `Keep ${row.name} at the top`} onClick={star}>
          <Icon name="star" />
        </button>
      )}
    </div>
  );
}

export function Banis({ group }: { group?: string }) {
  const { router, personal, setPersonal } = useStore();
  const [list, setList] = useState<BaniEntry[] | null>(null);
  const [chosen, setChosen] = useState(group ?? 'all');
  const [filter, setFilter] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { void baniEntries().then(result => setList(result.list)).catch(() => setFailed(true)); }, [attempt]);

  const mine = useMemo(() => new Set(personal.myBaniIds ?? []), [personal.myBaniIds]);
  const star = (id: string) => setPersonal(current => ({
    ...current,
    myBaniIds: (current.myBaniIds ?? []).includes(id) ? current.myBaniIds.filter(row => row !== id) : [...(current.myBaniIds ?? []), id],
  }));
  const open = (row: BaniEntry) => router.push(row.id === 'mahala9' ? { name: 'mahala9' } : { name: 'reader', kind: 'bani', id: row.id });

  const wanted = fold(filter.trim());
  const shown = (list ?? []).filter(row =>
    (chosen === 'all' || (chosen === 'mine' ? mine.has(row.id) : chosen === 'dasam' ? row.dasam : row.group === chosen))
    && matchesBani(row,filter.trim()));
  const byNitnem = (rows: BaniEntry[]) => [...rows].sort((left, right) => left.order - right.order);
  const starred = chosen === 'all' && !wanted ? shown.filter(row => mine.has(row.id)) : [];
  const ardas=chosen==='nitnem'?list?.find(r=>r.name==='Ardaas'):null;
  const nitnem = chosen === 'all' && !wanted ? byNitnem(shown.filter(row => row.group === 'nitnem')) : [];
  const rest = chosen === 'nitnem' ? byNitnem(shown) : chosen === 'all' && !wanted ? shown.filter(row => row.group !== 'nitnem') : shown;

  return (
    <>
      <Top title={group==="nitnem"?"Nitnem":"Banis"} />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          {group!=='nitnem'&&<><div className="chips" role="group" aria-label="Show">
            <button className="chip" aria-pressed={chosen === 'all'} onClick={() => setChosen('all')}>All</button>
            {mine.size > 0 && <button className="chip" aria-pressed={chosen === 'mine'} onClick={() => setChosen('mine')}>Starred</button>}
            {BANI_GROUPS.map(([key, label]) => (
              <button key={key} className="chip" aria-pressed={chosen === key} onClick={() => setChosen(key)}>{label}</button>
            ))}
          </div>
          <input className="filter" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Find a Bani by name" aria-label="Find a Bani by name" autoCapitalize="none" autoCorrect="off" /></>}
          {chosen === 'dasam' && (
            <p className="muted small">
              These are Banis from the Dasam Granth; the whole Granth is not in this app.
              {__OWNER_DASAM__ ? ' Your own English shows beneath each line wherever you have added it.' : ''}
            </p>
          )}
          <div className="list">
            {failed && !list && <Failed again={() => { setFailed(false); setAttempt(n => n + 1); }} />}
            {!list && !failed && <p className="empty">Loading…</p>}
            {starred.length > 0 && <p className="grouphead">Starred</p>}
            {starred.map(row => <BaniRow key={`s-${row.id}`} row={row} starred star={() => star(row.id)} open={() => open(row)} />)}
            {nitnem.length > 0 && <p className="grouphead">Nitnem</p>}
            {nitnem.map(row => <BaniRow key={row.id} row={row} starred={mine.has(row.id)} star={() => star(row.id)} open={() => open(row)} />)}
            {nitnem.length > 0 && rest.length > 0 && <p className="grouphead">All other Banis, A to Z</p>}
            {rest.map(row => <BaniRow key={row.id} row={row} starred={mine.has(row.id)} star={() => star(row.id)} open={() => open(row)} />)}
            {ardas&&!wanted&&<><p className="grouphead">Ardaas</p><BaniRow row={ardas} open={()=>open(ardas)}/></>}
            {list && !shown.length && <p className="empty">{chosen === 'mine' ? 'Tap the star beside a Bani to keep it here.' : 'No Bani with that name.'}</p>}
          </div>
        </div>
      </div>
    </>
  );
}

export function Mahala9() {
  const { router } = useStore();
  const [list, setList] = useState<BaniEntry[] | null>(null);
  useEffect(() => { void baniEntries().then(result => setList(result.mahala9)).catch(() => setList([])); }, []);
  return (
    <>
      <Top title="Bani Mahala 9" />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <p className="muted small">Guru Teg Bahadar Sahib's Bani, Raag by Raag, with The Guru Granth Sahib Project's meaning.</p>
          <div className="list">
            {!list && <p className="empty">Loading…</p>}
            {list?.map(row => <BaniRow key={row.id} row={row} open={() => router.push({ name: 'reader', kind: 'bani', id: row.id })} />)}
          </div>
        </div>
      </div>
    </>
  );
}

export function Sanskar() {
  const { router } = useStore();
  const [list, setList] = useState<TggspCollectionSummary[] | null>(null);
  useEffect(() => { void sanskarEntries().then(setList).catch(() => setList([])); }, []);
  return (
    <>
      <Top title="Sanskar readings" />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <p className="muted small">Readings set out by The Guru Granth Sahib Project for each occasion.</p>
          <div className="list">
            {!list && <p className="empty">Loading…</p>}
            {list?.map(row => (
              <button key={row.code} className="item" onClick={() => router.push({ name: 'reader', kind: 'bani', id: `tggsp:collection:${row.code}` })}>
                <span className="g" lang="pa-Guru">{row.titlePa}</span>
                <span className="meta">{row.titleEn}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
