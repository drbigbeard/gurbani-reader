// The listening screens, in the Darbar look: listening, getting closer, found, choices,
// nothing found. One listen; it always ends by itself.

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import {
  listenPlatform,
  matchHeard,
  startListen,
  whereTheSoundGoes,
  type ListenCandidate,
  type ListenHandle,
  type ListenView,
} from '../lib/listen-session';
import { Bars, tidyGurmukhi, Top } from './common';
import { Icon } from './icons';
import { useStore } from './store';

const OPEN_AFTER_MS = 3200;

function previewWords(): string[] {
  if (listenPlatform() !== 'web') return [];
  const match = /heard=([^&]+)/u.exec(location.hash);
  return match ? [decodeURIComponent(match[1])] : [];
}

export function Listen({ active }: { active: boolean }) {
  const { router, rememberHeard } = useStore();
  const [view, setView] = useState<ListenView>({ phase: 'listening', candidates: [], heard: '', problem: '' });
  const [rahao, setRahao] = useState<{ gurmukhi: string } | null>(null);
  const [refused, setRefused] = useState(false);
  const [edited, setEdited] = useState('');
  const [searching, setSearching] = useState(false);
  const handle = useRef<ListenHandle | null>(null);
  const alive = useRef(true);

  const begin = useCallback(() => {
    setRefused(false);
    setRahao(null);
    setView({ phase: 'listening', candidates: [], heard: '', problem: '' });
    const session = startListen(next => { if (alive.current) setView(next); }, previewWords());
    handle.current = session;
    void session.done.then(result => {
      if (!alive.current || handle.current !== session) return;
      handle.current = null;
      setView(result);
      setEdited(result.heard);
    });
  }, []);

  useEffect(() => {
    alive.current = true;
    begin();
    return () => { alive.current = false; handle.current?.stop(); };
  }, [begin]);

  const open = useCallback((row: ListenCandidate) => {
    rememberHeard({ textUnitId: row.textUnitId, lineId: row.lineId, gurmukhi: row.gurmukhi, where: row.where, heardText: view.heard });
    router.replace({ name: 'heard', unitId: row.textUnitId, lineId: row.lineId, heardText: view.heard });
  }, [rememberHeard, router, view.heard]);

  const best = view.candidates[0];
  const found = view.phase === 'found' && !refused && Boolean(best);

  // Found on strong evidence: name the Shabad by its rahao line, then open it by itself.
  useEffect(() => {
    if (!found || !best) return;
    let current = true;
    void corpusGateway.getTextUnit(best.textUnitId).then(unit => {
      if (!current) return;
      // The rahao is often a couplet: name the Shabad by its first line.
      const marked = unit.lines.findIndex(row => /ਰਹਾਉ/u.test(row.gurmukhi));
      const before = marked > 0 ? unit.lines[marked - 1] : undefined;
      const line = before && !/[੦-੯]/u.test(before.gurmukhi) ? before : unit.lines[Math.max(0, marked)];
      setRahao(line ? { gurmukhi: line.gurmukhi } : null);
    }).catch(() => undefined);
    const timer = active ? window.setTimeout(() => open(best), OPEN_AFTER_MS) : 0;
    return () => { current = false; window.clearTimeout(timer); };
  }, [found, best, open, active]);

  const searchEdited = async () => {
    if (!edited.trim()) return;
    setSearching(true);
    try {
      const matched = await matchHeard([edited.trim()]);
      setRefused(true);
      setView({ phase: matched.candidates.length ? 'choices' : 'nothing', candidates: matched.candidates, heard: edited.trim(), problem: '' });
    } finally { setSearching(false); }
  };

  const listening = view.phase === 'listening' || view.phase === 'closer';
  const heardBox = !listening && (
    <div className="heardbox">
      <label className="lab" htmlFor="heard-words">{view.heard ? 'Words heard. Correct them if you can read Gurmukhi:' : 'No words were heard. You can type some:'}</label>
      <input id="heard-words" lang="pa-Guru" value={edited} onChange={event => setEdited(event.target.value)} />
      {edited.trim() !== view.heard && edited.trim() && (
        <button className="pbtn" disabled={searching} onClick={() => void searchEdited()}>{searching ? 'Searching…' : 'Search these words'}</button>
      )}
    </div>
  );
  // Most likely first. With more than one, words say which is which (no meter).
  const candidates = (rows: ListenCandidate[], ranked: boolean) => rows.map((row, index) => (
    <Fragment key={row.textUnitId}>
      {ranked && index === 0 && <p className="grouphead">Most likely</p>}
      {ranked && index === 1 && <p className="grouphead">{rows.length > 2 ? 'Other possibilities' : 'Other possibility'}</p>}
      <button className="cand" onClick={() => { handle.current?.stop(); open(row); }}>
        <span className="g" lang="pa-Guru">{tidyGurmukhi(row.gurmukhi)}</span>
        {row.english && <span className="en">{row.english}</span>}
        <span className="meta">{row.where}</span>
      </button>
    </Fragment>
  ));
  const again = <button className="pbtn main" onClick={begin}><Icon name="mic" />Listen again</button>;
  const type = <button className="pbtn" onClick={() => router.replace({ name: 'search' })}><Icon name="search" />Type a few words you can hear</button>;

  return (
    <>
      <Top onBack={() => { handle.current?.stop(); router.back(); }}>
        {listening ? <span className="live" role="status">Listening</span> : <span className="lab" style={{ paddingRight: 12 }}>Listening has stopped</span>}
      </Top>
      <div className="scroll">
        {view.phase === 'listening' && (
          <div className="page">
            <div className="grow" />
            <p className="big">Listening…</p>
            <Bars />
            <p className="muted">Hold the phone towards the sound.</p>
            <div className="grow" />
            <p className="small muted">{whereTheSoundGoes()}</p>
            <button className="pbtn" onClick={() => handle.current?.stop()}><Icon name="stop" />Stop</button>
          </div>
        )}
        {view.phase === 'closer' && (
          <div className="page">
            <p className="big">It may be one of these</p>
            {candidates(view.candidates, view.candidates.length > 1)}
            <div className="grow" />
            <Bars count={9} short />
            <p className="muted small">Still listening. Tap a line to open its Shabad.</p>
            <button className="pbtn" onClick={() => handle.current?.stop()}><Icon name="stop" />Stop</button>
          </div>
        )}
        {found && best && (
          <div className="page">
            <p className="lab">Found</p>
            <div className="dline cur"><p className="g" lang="pa-Guru">{tidyGurmukhi(rahao?.gurmukhi ?? best.gurmukhi)}</p></div>
            <p className="lab">{best.where}</p>
            <p className="lab" style={{ marginTop: 8 }}>The line heard</p>
            <button className="cand" onClick={() => open(best)}>
              <span className="g" lang="pa-Guru">{tidyGurmukhi(best.gurmukhi)}</span>
              {best.english && <span className="en">{best.english}</span>}
            </button>
            <div className="grow" />
            <button className="pbtn main" onClick={() => open(best)}>Open the Shabad</button>
            <button className="pbtn" onClick={() => setRefused(true)}>Not this Shabad</button>
          </div>
        )}
        {(view.phase === 'choices' || (view.phase === 'found' && refused)) && (
          <div className="page">
            <p className="big">{view.candidates.length > 1 ? 'It may be one of these' : 'It may be this'}</p>
            {candidates(view.candidates, view.candidates.length > 1)}
            <div className="grow" />
            {heardBox}
            {again}
            {type}
          </div>
        )}
        {view.phase === 'nothing' && (
          <div className="page">
            <div className="grow" />
            <p className="big">Not found yet</p>
            <p className="muted">Shabad Sojhi listened and could not place this. It has stopped listening.</p>
            <div className="helpcard">
              <p className="lab">What helps</p>
              <p>Wait until the singing begins; music alone cannot be matched.</p>
              <p>Move nearer to the sound, or away from people talking.</p>
              <p>Katha and announcements are not Gurbani, so nothing will match.</p>
            </div>
            <div className="grow" />
            {heardBox}
            {again}
            {type}
          </div>
        )}
        {view.phase === 'problem' && (
          <div className="page">
            <div className="grow" />
            <p className="big">Listening could not start</p>
            <p className="muted">{view.problem}</p>
            <p className="muted small">If the phone asked to use the microphone and was refused, allow it in the phone's settings for Shabad Sojhi and try again.</p>
            <div className="grow" />
            {heardBox}
            {again}
            {type}
          </div>
        )}
      </div>
    </>
  );
}
