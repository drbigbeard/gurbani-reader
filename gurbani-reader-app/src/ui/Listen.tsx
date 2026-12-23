// The listening screens: listening, getting closer, found, choices, nothing found, and the
// separate ways a listen can fail. One listen at a time; it always ends by itself, and it
// stops the moment this screen is no longer the one in front.

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { chosenMeaning, meaningSource } from '../lib/chosen-meaning';
import { corpusGateway } from '../lib/gateway';
import { afterRejection, foundContext, listenProblem, settle, wordsForSearch } from '../lib/listen-flow';
import {
  listenPlatform,
  startListen,
  whereTheSoundGoes,
  type ListenCandidate,
  type ListenHandle,
  type ListenView,
} from '../lib/listen-session';
import { openAppSettings } from '../lib/voice-search';
import { Bars, tidyGurmukhi, Top } from './common';
import { Icon } from './icons';
import { useStore } from './store';
import type { ShabadView } from '../types';

const OPEN_AFTER_MS = 3200;

/** The same attempt, handed back by "Not this Shabad" on the opened Shabad. */
export interface ListenResume {
  heard: string;
  candidates: ListenCandidate[];
  rejected: string[];
}

function previewWords(): string[] {
  if (listenPlatform() !== 'web') return [];
  const match = /heard=([^&]+)/u.exec(location.hash);
  return match ? [decodeURIComponent(match[1])] : [];
}

export function Listen({ active, resume }: { active: boolean; resume?: ListenResume }) {
  const { router, prefs } = useStore();
  const [view, setView] = useState<ListenView>(() => resume
    ? { phase: resume.candidates.length ? 'choices' : 'nothing', candidates: resume.candidates, heard: resume.heard, problem: '' }
    : { phase: 'listening', candidates: [], heard: '', problem: '' });
  const [rejected, setRejected] = useState<string[]>(resume?.rejected ?? []);
  // The Shabads on offer, read from the database: for the first line, the Rahao and the meaning.
  const [units, setUnits] = useState<ReadonlyMap<string, ShabadView>>(new Map());
  const [held, hold] = useState(false);
  const handle = useRef<ListenHandle | null>(null);
  const alive = useRef(true);

  const begin = useCallback(() => {
    hold(false);
    setView({ phase: 'listening', candidates: [], heard: '', problem: '' });
    const session = startListen(next => { if (alive.current && handle.current === session) setView(next); }, previewWords());
    handle.current = session;
    void session.done.then(result => {
      // An answer from a listen that is no longer the present one is thrown away.
      if (!alive.current || handle.current !== session) return;
      handle.current = null;
      setView(result);
    });
  }, []);

  useEffect(() => {
    alive.current = true;
    if (!resume) begin();
    return () => { alive.current = false; handle.current?.stop(); };
    // The attempt handed back is read once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [begin]);

  // Nothing listens out of sight: another screen in front, or the app left, ends the listen.
  useEffect(() => { if (!active) handle.current?.stop(); }, [active]);
  useEffect(() => {
    const leave = () => { if (document.hidden) { hold(true); handle.current?.stop(); } };
    document.addEventListener('visibilitychange', leave);
    return () => document.removeEventListener('visibilitychange', leave);
  }, []);

  const listening = view.phase === 'listening' || view.phase === 'closer';
  const settled = settle(view, rejected);
  const offered = settled.candidates;
  const best = offered[0];
  const found = !listening && settled.phase === 'found' && Boolean(best);

  const open = useCallback((row: ListenCandidate) => {
    handle.current?.stop();
    router.replace({
      name: 'heard', unitId: row.textUnitId, lineId: row.lineId, heardText: view.heard, liveMatch: true,
      alternatives: offered.filter(other => other.textUnitId !== row.textUnitId), rejected,
    });
  }, [router, view.heard, offered, rejected]);

  // Each Shabad on offer is read once. From it come the small lines on Found (the Shabad's own
  // first line above, its Rahao beneath, by the shared identity rule), the first line that tells
  // apart two Shabads holding the same line, and the meaning in the reader's chosen source.
  const offeredIds = listening ? '' : offered.map(row => row.textUnitId).join('|');
  useEffect(() => {
    if (!offeredIds) return;
    let current = true;
    for (const id of offeredIds.split('|')) {
      void corpusGateway.getTextUnit(id).then(unit => {
        if (current) setUnits(now => (now.has(id) ? now : new Map(now).set(id, unit)));
      }).catch(() => undefined);
    }
    return () => { current = false; };
  }, [offeredIds]);
  const sameLine = (left: string, right: string) => tidyGurmukhi(left).replace(/[\s॥੦-੯]+/gu, '') === tidyGurmukhi(right).replace(/[\s॥੦-੯]+/gu, '');
  const meaningOf = (row: ListenCandidate) => {
    const unit = units.get(row.textUnitId);
    const line = unit?.lines.find(item => item.id === row.lineId);
    if(!line||!unit)return null;
    const words=chosenMeaning(line,unit.lines,prefs);
    return words ? <><small className="sourcecue">{meaningSource(line,unit.lines,prefs)} </small><span lang={prefs.translationSource==='tggsp'&&prefs.tggspLanguage==='panjabi'?'pa-Guru':undefined}>{words}</span></> : null;
  };
  const bestUnit = best ? units.get(best.textUnitId) : undefined;
  const shabad = found && best && bestUnit ? foundContext(bestUnit, best.lineId ?? null, sameLine, best.gurmukhi) : null;

  // It opens by itself unless the reader has touched the page, a screen reader has moved to
  // it, the phone asks for less motion, or the screen is not in front.
  const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const opening = found && active && !held && !still;
  useEffect(() => {
    if (!opening || !best) return;
    const timer = window.setTimeout(() => open(best), OPEN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [opening, best, open]);

  const refuse = (row: ListenCandidate) => {
    hold(true);
    setRejected(afterRejection(row.textUnitId, offered, rejected).rejected);
  };

  // Most likely first. With more than one, words say which is which (no meter).
  // Where the same line stands in more than one of them, no one is likelier than another: each is
  // shown with its Shabad's own first line, so the reader can tell which is being sung.
  const twin = (row: ListenCandidate, rows: ListenCandidate[]) => rows.some(other => other !== row && sameLine(other.gurmukhi, row.gurmukhi));
  const firstOf = (row: ListenCandidate) => {
    const unit = units.get(row.textUnitId);
    return unit ? foundContext(unit, row.lineId ?? null, sameLine, row.gurmukhi).first : '';
  };
  const candidates = (rows: ListenCandidate[], rankedWanted: boolean) => {
    const ranked = rankedWanted && !twin(rows[0], rows);
    return rows.map((row, index) => {
      const english = meaningOf(row);
      const first = twin(row, rows) ? firstOf(row) : '';
      return (
        <Fragment key={row.textUnitId}>
          {ranked && index === 0 && <p className="grouphead">Most likely</p>}
          {ranked && index === 1 && <p className="grouphead">{rows.length > 2 ? 'Other possibilities' : 'Other possibility'}</p>}
          <button className="cand" onClick={() => open(row)}>
            {first && <span className="g first" lang="pa-Guru">{tidyGurmukhi(first)}</span>}
            <span className="g" lang="pa-Guru">{tidyGurmukhi(row.gurmukhi)}</span>
            {english && <span className="en">{english}</span>}
            <span className="meta">{row.where}</span>
          </button>
        </Fragment>
      );
    });
  };
  const again = <button className="pbtn main" onClick={begin}><Icon name="mic" />Listen again</button>;
  const words = wordsForSearch(view.heard);
  const type = <button className="pbtn" onClick={() => router.replace({ name: 'search', q: words.q })}><Icon name="search" />Type the words</button>;
  const problem = settled.phase === 'problem' ? listenProblem(view.problemCode ?? '', view.problem) : null;
  const pause = () => hold(true);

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
            {candidates(offered, false)}
            <div className="grow" />
            <Bars count={9} short />
            <p className="muted small">Still listening. Tap a line to open its Shabad.</p>
            <button className="pbtn" onClick={() => handle.current?.stop()}><Icon name="stop" />Stop</button>
          </div>
        )}
        {found && best && (
          <div className="page found" onPointerDown={pause} onKeyDown={pause} onFocus={pause} onWheel={pause}>
            <p className="lab">{best.where}</p>
            {shabad?.first && <p className="g ctx" lang="pa-Guru">{tidyGurmukhi(shabad.first)}</p>}
            <button className="dline cur" onClick={() => open(best)}><span className="g" lang="pa-Guru">{tidyGurmukhi(best.gurmukhi)}</span></button>
            {meaningOf(best) && <p>{meaningOf(best)}</p>}
            {shabad?.rahao && <p className="g ctx" lang="pa-Guru">{tidyGurmukhi(shabad.rahao)}</p>}
            <div className="grow" />
            {/* Kept at the foot of the screen however long the lines above are, so it can be reached before the Shabad opens. */}
            <div className="foundfoot">
              {opening
                ? <p className="opening" role="status">Opening the Shabad…</p>
                : <button className="pbtn main" onClick={() => open(best)}>Open the Shabad</button>}
              <button className="pbtn" onClick={() => refuse(best)}>Not this Shabad</button>
            </div>
          </div>
        )}
        {!listening && settled.phase === 'choices' && (
          <div className="page">
            <p className="big">{!offered.length ? 'Try another line' : offered.length > 1 ? 'It may be one of these' : 'It may be this'}</p>
            {candidates(offered, offered.length > 1)}
            <div className="grow" />
            {again}
            {type}
          </div>
        )}
        {!listening && settled.phase === 'nothing' && (
          <div className="page">
            <div className="grow" />
            <p className="big">Not found yet</p>
            {words.q
              ? <p className="muted" lang={words.gurmukhi ? 'pa-Guru' : undefined}>{words.q}</p>
              : <p className="muted">Shabad Sojhi listened and could not place this. It has stopped listening.</p>}
            <div className="helpcard">
              <p className="lab">What helps</p>
              <p>Wait until the singing begins.</p>
              <p>Move nearer to the sound, or away from people talking.</p>
              <p>Try again when a line is repeated.</p>
            </div>
            <div className="grow" />
            {again}
            {type}
          </div>
        )}
        {!listening && problem && (
          <div className="page">
            <p className="big">{problem.title}</p>
            {problem.text && <p className="muted">{problem.text}</p>}
            <div className="grow" />
            {problem.action === 'settings' && <button className="pbtn main" onClick={() => void openAppSettings()}>Open the phone’s settings</button>}
            {problem.action === 'settings' ? <button className="pbtn" onClick={begin}><Icon name="mic" />Listen again</button> : again}
            {type}
          </div>
        )}
      </div>
    </>
  );
}
