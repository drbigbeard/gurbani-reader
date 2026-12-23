import {personName,raagName} from './rules';
// Contributors and Raags, and the Shabads under each.

import { useEffect, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import type { ContributorSummary, RaagSummary, TextUnitSummary } from '../types';
import { Sheet } from './Appearance';
import { tidyGurmukhi, Top, whereLine } from './common';
import { allContributors, allRaags, CONTRIBUTOR_GROUPS, contributorSource, orderContributors, splitRaags, type ContributorGroup } from './data';
import { PagedFoot, usePaged } from './paged';
import { useStore } from './store';

/** Said plainly when a list could not be read, with a way to try once more (B8). */
export function Failed({ again }: { again: () => void }) {
  return <p className="empty" role="alert">This could not be opened.<button className="pbtn" onClick={again}>Try again</button></p>;
}

const count = (value: number, one: string, many: string) => `${value.toLocaleString('en-GB')} ${value === 1 ? one : many}`;

export function Contributors() {
  const { router } = useStore();
  const [groups, setGroups] = useState<Record<ContributorGroup, ContributorSummary[]> | null>(null);
  const [chosen, setChosen] = useState<ContributorGroup | 'all'>('all');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { void allContributors().then(rows => setGroups(orderContributors(rows))).catch(() => setFailed(true)); }, [attempt]);
  return (
    <>
      <Top title="Contributors" />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <div className="chips" role="group" aria-label="Show">
            <button className="chip" aria-pressed={chosen === 'all'} onClick={() => setChosen('all')}>All</button>
            {CONTRIBUTOR_GROUPS.map(([key, label]) => (
              <button key={key} className="chip" aria-pressed={chosen === key} onClick={() => setChosen(key)}>{label}</button>
            ))}
          </div>
          <div className="list">
            {failed && !groups && <Failed again={() => { setFailed(false); setAttempt(n => n + 1); }} />}
            {!groups && !failed && <p className="empty">Loading…</p>}
            {groups && CONTRIBUTOR_GROUPS.filter(([key]) => chosen === 'all' || chosen === key).map(([key, label]) => (
              <div key={key} className="list">
                <p className="grouphead">{label}{key === 'guru' ? ' · in order of Guruship' : ' · most Bani first'}</p>
                {groups[key].map(row => (
                  <button key={row.id} className="item" onClick={() => router.push({ name: 'contributor', id: row.id, title: personName(row.name), count: row.unitCount })}>
                    <span className="name">{personName(row.name)}</span>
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
          <span className={row.previewIsHeading ? 'g muted headonly' : 'g'} lang="pa-Guru">{tidyGurmukhi(row.preview)}</span>
          <span className="meta">{whereLine({ sourceWorkId: row.sourceWorkId, ang: row.firstAng, raag: row.raag, contributor: row.contributorName })}</span>
        </button>
      ))}
    </>
  );
}

export function Contributor({ id, title, count: total }: { id: string; title: string; count: number }) {
  const source = contributorSource(id);
  const [raag, setRaag] = useState('');
  const [raags, setRaags] = useState<Array<{ name: string; unitCount: number }>>([]);
  const [picking, setPicking] = useState(false);
  useEffect(() => { void corpusGateway.contributorRaags?.(id, source).then(setRaags).catch(() => setRaags([])); }, [id, source]);
  const paged = usePaged(
    (limit, offset) => raag ? corpusGateway.raagUnits(raag, source, limit, offset, id) : corpusGateway.contributorUnits(id, source, limit, offset),
    `${id}|${raag}`,
  );
  return (
    <>
      <Top title={title} />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          {raags.length > 1 ? (
            <div className="chips" role="group" aria-label="Show">
              <button className="chip" aria-pressed={!raag} onClick={() => setRaag('')}>All · {total.toLocaleString('en-GB')}</button>
              <button className="chip" aria-pressed={Boolean(raag)} onClick={() => setPicking(true)}>{raag ? raagName(raag) : 'One Raag…'}</button>
            </div>
          ) : <p className="muted small">{count(total, 'Shabad', 'Shabads')}</p>}
          <div className="list"><Units rows={paged.rows} /></div>
          <PagedFoot state={paged.state} more={paged.more} count={paged.rows.length} empty="Nothing is listed here." />
        </div>
      </div>
      {picking && (
        <Sheet close={() => setPicking(false)} label="Raag">
          <div className="list">
            {raags.map(row => (
              <button key={row.name} className="item side" onClick={() => { setRaag(row.name); setPicking(false); }}>
                <span className="name">{raagName(row.name)}</span><span className="num">{row.unitCount.toLocaleString('en-GB')}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

export function Raags() {
  const { router } = useStore();
  const [rows, setRows] = useState<{ principal: RaagSummary[]; other: RaagSummary[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { void allRaags().then(found => setRows(splitRaags(found))).catch(() => setFailed(true)); }, [attempt]);
  const item = (row: RaagSummary) => (
    <button key={row.id || row.name} className="item side" onClick={() => router.push({ name: 'raag', raag: row.name })}>
      <span className="name">{raagName(row.name)}</span>
      <span className="num">{count(row.unitCount, 'Shabad', 'Shabads')}</span>
    </button>
  );
  return (
    <>
      <Top title="Raags" />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <div className="list">
            {failed && !rows && <Failed again={() => { setFailed(false); setAttempt(n => n + 1); }} />}
            {!rows && !failed && <p className="empty">Loading…</p>}
            {rows && <p className="grouphead">The Raags, in order</p>}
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
      <Top title={raagName(raag)} />
      <div className="scroll">
        <div className="page" style={{ gap: 8, paddingTop: 4 }}>
          <div className="list"><Units rows={paged.rows} /></div>
          <PagedFoot state={paged.state} more={paged.more} count={paged.rows.length} empty="Nothing is listed here." />
        </div>
      </div>
    </>
  );
}
