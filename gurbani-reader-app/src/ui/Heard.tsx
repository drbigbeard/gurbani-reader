// The Shabad, opened at the line that was heard. Darbar look. Nothing is listening here
// unless "Find the line again" is tapped, which listens for a few seconds only.

import { useEffect, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import { startFindLineAgain } from '../lib/listen-session';
import type { CanonicalLine, ShabadView } from '../types';
import { Appearance } from './Appearance';
import { tidyGurmukhi, tidyRoman, Top, whereLine } from './common';
import { Icon } from './icons';
import { useStore } from './store';

function meaningOf(line: CanonicalLine, all: CanonicalLine[]): string {
  if (line.tggspTranslation && line.tggspTranslationScope !== 'passage') return line.tggspTranslation;
  // One English sentence can cover this line and the next: it is held on the later line.
  if (line.tggspCoveredByLineId) {
    const holder = all.find(row => row.id === line.tggspCoveredByLineId);
    if (holder?.tggspTranslation) return holder.tggspTranslation;
  }
  return line.bdbTranslation ?? line.tggspTranslation ?? '';
}

export function Heard({ unitId, lineId, active }: { unitId: string; lineId: string | null; active: boolean }) {
  const { router, prefs, say } = useStore();
  const [unit, setUnit] = useState<ShabadView | null>(null);
  const [failed, setFailed] = useState('');
  const [current, setCurrent] = useState<string | null>(lineId);
  const [sheet, setSheet] = useState(false);
  const [finding, setFinding] = useState(false);
  const finder = useRef<{ stop: () => void } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    corpusGateway.getTextUnit(unitId)
      .then(result => { if (live) { setUnit(result); setCurrent(now => now ?? result.lines[0]?.id ?? null); } })
      .catch(() => { if (live) setFailed('This Shabad could not be opened.'); });
    return () => { live = false; finder.current?.stop(); };
  }, [unitId]);

  useEffect(() => {
    if (!unit || !current) return;
    const frame = requestAnimationFrame(() => {
      scroller.current?.querySelector(`[data-line="${CSS.escape(current)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [unit, current]);

  const findAgain = () => {
    if (!unit) return;
    if (finding) { finder.current?.stop(); return; }
    setFinding(true);
    const preview = /again=([^&]+)/u.exec(location.hash);
    const session = startFindLineAgain(unit.lines, preview ? [decodeURIComponent(preview[1])] : []);
    finder.current = session;
    void session.done.then(found => {
      finder.current = null;
      setFinding(false);
      if (found) setCurrent(found);
      else say('Could not place the line. Try again while it is being sung.');
    });
  };

  const where = unit ? whereLine({ sourceWorkId: unit.sourceWorkId, ang: unit.firstAng, raag: unit.raag, contributor: unit.contributorName }) : '';
  return (
    <>
      <Top title={<span className="lab">{where}</span>} />
      <div className="scroll" ref={scroller} style={{ ['--gscale' as string]: prefs.textScale, ['--lscale' as string]: prefs.transliterationScale }}>
        <div className="page" style={{ paddingTop: '24vh', paddingBottom: '36vh', gap: 20 }}>
          {failed && <p className="muted">{failed}</p>}
          {!unit && !failed && <p className="muted">Opening…</p>}
          {unit?.lines.map(line => {
            const isCurrent = line.id === current;
            const meaning = isCurrent ? meaningOf(line, unit.lines) : '';
            return (
              <button key={line.id} data-line={line.id} className={isCurrent ? 'dline cur' : 'dline'} onClick={() => (isCurrent ? router.push({ name: 'reader', kind: 'shabad', id: unitId, lineId: line.id }) : setCurrent(line.id))} aria-current={isCurrent ? 'true' : undefined}>
                {(prefs.showGurmukhi || !isCurrent) && <span className="g" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</span>}
                {isCurrent && prefs.showTransliteration && <span className="tr" lang="pa-Latn">{tidyRoman(line.transliteration)}</span>}
                {isCurrent && prefs.showMeaning && meaning && <span className="en">{meaning}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="dfoot">
        <button className="pbtn" onClick={findAgain} disabled={!unit}>
          <Icon name={finding ? 'stop' : 'mic'} />{finding ? 'Listening for a few seconds…' : 'Find the line again'}
        </button>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="chipbtn" onClick={() => router.push({ name: 'reader', kind: 'shabad', id: unitId, lineId: current })}>Read</button>
          <button className="chipbtn" aria-label="Appearance" onClick={() => setSheet(true)}>Aa</button>
        </span>
      </div>
      {sheet && active && <Appearance close={() => setSheet(false)} reading={false} />}
    </>
  );
}
