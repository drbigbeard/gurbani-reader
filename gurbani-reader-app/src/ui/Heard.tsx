// The Shabad, opened at the line that was heard. Darbar look. Nothing is listening here
// unless "Find line again" is tapped, which listens for a few seconds only.

import { useEffect, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import { afterRejection, undoMatch } from '../lib/listen-flow';
import { listenPlatform, startFindLineAgain, type ListenCandidate } from '../lib/listen-session';
import type { CanonicalLine, ShabadView } from '../types';
import { Appearance } from './Appearance';
import { tidyGurmukhi, tidyRoman, Top, whereLine } from './common';
import { Icon } from './icons';
import { personName } from './rules';
import { chosenMeaning, meaningSource } from '../lib/chosen-meaning';
import { useStore } from './store';

export function Heard({ liveMatch, alternatives, rejected, heardText, unitId, lineId, active }: { liveMatch?: boolean; alternatives?: ListenCandidate[]; rejected?: string[]; heardText: string; unitId: string; lineId: string | null; active: boolean }) {
  const { router, prefs, say, rememberHeard, personal, setPersonal } = useStore();
  // What the reader's own record held before this match, so a refusal can put it back.
  const before = useRef(personal);
  const refused = useRef(false);
  const kept = useRef(false);
  const latest = useRef<{ lineId: string | null; gurmukhi: string; where: string } | null>(null);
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
      scroller.current?.querySelector(`[data-line="${CSS.escape(current)}"]`)?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth' });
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
      if(finder.current!==session)return;
      finder.current = null;
      setFinding(false);
      if (found) setCurrent(found);
      else say('Could not place the line. Try again while it is being sung.');
    });
  };

  useEffect(()=>{
    const cancel=()=>{finder.current?.stop();finder.current=null;setFinding(false)};
    const hide=()=>{if(document.hidden)cancel()};
    if(!active)cancel();
    document.addEventListener('visibilitychange',hide);
    return ()=>document.removeEventListener('visibilitychange',hide);
  },[active]);
  const chosen=unit?.lines.find(l=>l.id===current);
  const where = unit ? whereLine({ lineId: chosen?.id, sourceWorkId: unit.sourceWorkId, ang: chosen?.ang??unit.firstAng, raag: unit.raag, contributor: chosen?.contributorName??unit.contributorName }) : '';
  // The bar's two lines, as on the reading page: where the line is, then whose words they are.
  const spot = unit ? whereLine({ lineId: chosen?.id, sourceWorkId: unit.sourceWorkId, ang: chosen?.ang ?? unit.firstAng, raag: unit.raag }) : '';
  const whose = unit ? personName(chosen?.contributorName ?? unit.contributorName ?? '') : '';
  latest.current = chosen ? { lineId: current, gurmukhi: chosen.gurmukhi, where } : null;

  // A match found by listening is kept as "heard" once the reader has stayed with it: on Read,
  // on leaving the screen, or when the app is put away. One that is refused is never kept, and
  // whatever was held for that Shabad before is put back as it was.
  const keep = () => {
    if (!liveMatch || refused.current || kept.current || !latest.current) return;
    kept.current = true;
    rememberHeard({ textUnitId: unitId, ...latest.current, heardText: '' });
  };
  const keepRef = useRef(keep);
  keepRef.current = keep;
  useEffect(() => {
    const away = () => { if (document.hidden) keepRef.current(); };
    document.addEventListener('visibilitychange', away);
    return () => { document.removeEventListener('visibilitychange', away); keepRef.current(); };
  }, []);
  const refuse = () => {
    finder.current?.stop();
    refused.current = true;
    setPersonal(now => undoMatch(now, before.current, unitId));
    router.replace({ name: 'listen', resume: { heard: heardText, ...afterRejection(unitId, alternatives ?? [], rejected ?? []) } });
  };
  return (
    <>
      <Top title={spot} sub={whose}>
        {liveMatch && <button className="chipbtn two" onClick={refuse}>Not this Shabad</button>}
        <button className="chipbtn" aria-label="Appearance" onClick={()=>setSheet(true)}>Aa</button>
      </Top>
      <div className="scroll" ref={scroller} style={{ ['--gscale' as string]: prefs.textScale, ['--lscale' as string]: prefs.transliterationScale }}>
        <div className="page" style={{ paddingTop: '24vh', paddingBottom: '36vh', gap: 20 }}>
          {failed && <p className="muted">{failed}</p>}
          {!unit && !failed && <p className="muted">Opening…</p>}
          {unit?.lines.map(line => {
            const isCurrent = line.id === current;
            const meaning = isCurrent ? chosenMeaning(line, unit.lines, prefs) : '';
            return (
              <button key={line.id} data-line={line.id} className={isCurrent ? 'dline cur' : 'dline'} onClick={()=>setCurrent(line.id)} aria-current={isCurrent ? 'true' : undefined}>
                {(prefs.showGurmukhi || !isCurrent || (!(prefs.showMeaning&&meaning)&&!(prefs.showTransliteration&&line.transliteration))) && <span className="g" lang="pa-Guru">{tidyGurmukhi(line.gurmukhi)}</span>}
                {isCurrent && prefs.showTransliteration && <span className="tr" lang="pa-Latn">{tidyRoman(prefs.transliterationStyle==='tggsp'&&line.tggspTransliteration||line.transliteration)}</span>}
                {isCurrent && prefs.showMeaning && meaning && <span className="en" lang={prefs.translationSource==='tggsp'&&prefs.tggspLanguage==='panjabi'?'pa-Guru':undefined}><small lang="en" className="sourcecue">{meaningSource(line,unit.lines,prefs)} </small>{meaning}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="dfoot">
        <button className="pbtn" onClick={findAgain} disabled={!unit}>
          <Icon name={finding ? 'stop' : 'mic'} />{finding ? 'Stop' : 'Find line again'}
        </button>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="chipbtn" disabled={!unit} onClick={()=>{finder.current?.stop();keep();router.push({name:'reader',kind:'shabad',id:unitId,lineId:current})}}>Read</button>
        </span>
      </div>
      {sheet && active && <Appearance close={() => setSheet(false)} reading={false} />}
    </>
  );
}
