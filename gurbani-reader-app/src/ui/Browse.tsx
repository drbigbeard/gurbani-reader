// Contributors and Raags, and the Shabads under each.

import { useEffect, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { ContributorSummary, RaagSummary, TextUnitSummary } from '../types';
import { tidyGurmukhi, Top, whereLine } from './common';
import { allContributors, allRaags, CONTRIBUTOR_GROUPS, contributorSource, orderContributors, splitRaags, type ContributorGroup } from './data';
import { PagedFoot, usePaged } from './paged';
import { useStore } from './store';

const count = (value: number, one: string, many: string) => `${value.toLocaleString('en-GB')} ${value === 1 ? one : many}`;

export function Contributors() {
  const { router } = useStore();
  const [groups, setGroups] = useState<Record<ContributorGroup, ContributorSummary[]> | null>(null);
  const [chosen, setChosen] = useState<ContributorGroup | 'all'>('all');
  useEffect(() => { void allContributors().then(rows => setGroups(orderContributors(rows))).catch(() => setGroups({ guru: [], bhagat: [], bhatt: [], gursikh: [] })); }, []);
  return (
    <>
      <Top title="Contributors" />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <div className="chips row" role="group" aria-label="Show">
            <button className="chip" aria-pressed={chosen === 'all'} onClick={() => setChosen('all')}>All</button>
            {CONTRIBUTOR_GROUPS.map(([key, label]) => (
              <button key={key} className="chip" aria-pressed={chosen === key} onClick={() => setChosen(key)}>{label}</button>
            ))}
          </div>
          <div className="list">
            {!groups && <p className="empty">Loading…</p>}
            {groups && CONTRIBUTOR_GROUPS.filter(([key]) => chosen === 'all' || chosen === key).map(([key, label]) => (
              <div key={key} className="list">
                <p className="grouphead">{label}{key === 'guru' ? ' · in order of Guruship' : ' · largest contribution first'}</p>
                {groups[key].map(row => (
                  <button key={row.id} className="item" onClick={() => router.push({ name: 'contributor', id: row.id, title: row.name, count: row.unitCount })}>
                    <span className="name">{row.name}</span>
                    <span className="meta">{count(row.unitCount, 'Shabad', 'Shabads')} · {count(row.lineCount, 'line', 'lines')}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Units({ rows }: { rows: TextUnitSummary[] }) {
  const { router } = useStore();
  return (
    <>
      {rows.map(row => (
        <button key={row.id} className="item" onClick={() => router.push({ name: 'reader', kind: 'shabad', id: row.id })}>
          <span className="g" lang="pa-Guru">{tidyGurmukhi(row.preview)}</span>
          <span className="meta">{whereLine({ sourceWorkId: row.sourceWorkId, ang: row.firstAng, raag: row.raag, contributor: row.contributorName })}</span>
        </button>
      ))}
    </>
  );
}

export function Contributor({ id, title, count: total }: { id: string; title: string; count: number }) {
  const paged = usePaged(
    (limit, offset) => corpusGateway.contributorUnits(id, contributorSource(id), limit, offset),
    id,
  );
  return (
    <>
      <Top title={title} />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <p className="muted small">{count(total, 'Shabad', 'Shabads')}, in the order they stand.</p>
          <div className="list"><Units rows={paged.rows} /></div>
          <PagedFoot state={paged.state} more={paged.more} count={paged.rows.length} empty="Nothing is listed here." />
        </div>
      </div>
    </>
  );
}

export function Raags() {
  const { router } = useStore();
  const [rows, setRows] = useState<{ principal: RaagSummary[]; other: RaagSummary[] } | null>(null);
  useEffect(() => { void allRaags().then(found => setRows(splitRaags(found))).catch(() => setRows({ principal: [], other: [] })); }, []);
  const item = (row: RaagSummary) => (
    <button key={row.id || row.name} className="item side" onClick={() => router.push({ name: 'raag', raag: row.name })}>
      <span className="name">{row.name}</span>
      <span className="num">{count(row.unitCount, 'Shabad', 'Shabads')}</span>
    </button>
  );
  return (
    <>
      <Top title="Raags" />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <div className="list">
            {!rows && <p className="empty">Loading…</p>}
            {rows && <p className="grouphead">The thirty-one Raags, in the order of Guru Granth Sahib</p>}
            {rows?.principal.map(item)}
            {rows && rows.other.length > 0 && <p className="grouphead">Before and after the Raags</p>}
            {rows?.other.map(item)}
          </div>
        </div>
      </div>
    </>
  );
}

export function Raag({ raag }: { raag: string }) {
  const paged = usePaged((limit, offset) => corpusGateway.raagUnits(raag, 'source:G', limit, offset), raag);
  return (
    <>
      <Top title={raag} />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <div className="list"><Units rows={paged.rows} /></div>
          <PagedFoot state={paged.state} more={paged.more} count={paged.rows.length} empty="Nothing is listed here." />
        </div>
      </div>
    </>
  );
}
