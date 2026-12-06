// Reading, in the Pothi look. Gurbani is the largest text; transliteration and meaning sit
// beneath and can each be switched off. Tap a word for its meaning. One slim bar that hides.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import { translationPlan } from '../lib/translation-plan';
import type { BaniLine, BaniSection, CanonicalLine } from '../types';
import { Appearance } from './Appearance';
import { tidyGurmukhi, tidyRoman, Top, whereLine } from './common';
import { baniName } from './data';
import { Icon } from './icons';
import { useStore } from './store';
import { WordSheet, type Tapped } from './WordSheet';

type Kind = 'bani' | 'shabad' | 'ang' | 'vaar';
type Line = CanonicalLine & Partial<Pick<BaniLine, 'headerLevel' | 'paragraphNumber'>>;

interface Loaded {
  title: string;
  gurmukhiTitle: boolean;
  placeTitle: string;
  subtitle: string;
  lines: Line[];
  sections: Map<number, BaniSection>;
  introduction: string;
  baniToken: string;
  maxAng: number;
}

async function load(kind: Kind, id: string): Promise<Loaded> {
  if (kind === 'bani') {
    const bani = await corpusGateway.getBani(id);
    const name = bani.collectionType === 'bani' ? baniName(bani) : bani.transliteration;
    return {
      title: bani.gurmukhi.replace(/ — .*/u, '') || name, gurmukhiTitle: Boolean(bani.gurmukhi), placeTitle: bani.gurmukhi.replace(/ — .*/u, '') || name,
      subtitle: name, lines: bani.lines as unknown as Line[],
      sections: new Map((bani.sections ?? []).map(section => [section.firstLineOrder, section])),
      introduction: bani.introduction ?? '', baniToken: bani.token, maxAng: 0,
    };
  }
  if (kind === 'shabad') {
    const unit = await corpusGateway.getTextUnit(id);
    const where = whereLine({ sourceWorkId: unit.sourceWorkId, ang: unit.firstAng, raag: unit.raag, contributor: unit.contributorName });
    return { title: where, gurmukhiTitle: false, placeTitle: unit.lines[0]?.gurmukhi ?? 'Shabad', subtitle: where, lines: unit.lines, sections: new Map(), introduction: '', baniToken: '', maxAng: 0 };
  }
  const source = kind === 'vaar' ? 'source:B' : 'source:G';
  const [lines, sources] = await Promise.all([corpusGateway.getLines(Number(id), source), corpusGateway.sources()]);
  const label = kind === 'vaar' ? `Vaar ${id}` : `Ang ${id}`;
  return {
    title: label, gurmukhiTitle: false, placeTitle: lines[0]?.gurmukhi ?? label,
    subtitle: kind === 'vaar' ? `Vaaran Bhai Gurdas · ${label}` : `Guru Granth Sahib · ${label}`,
    lines, sections: new Map(), introduction: '', baniToken: '', maxAng: sources.find(row => row.id === source)?.maxAng ?? 1430,
  };
}

const WORD = /[\p{L}\p{M}]/u;
const MARK = /^[॥।੦-੯\d]+$/u;

function Gurmukhi({ text, lineId, tapped }: { text: string; lineId: string; tapped: Tapped | null }) {
  const parts = tidyGurmukhi(text).split(/( )/u);
  let index = -1;
  return (
    <p className="g" lang="pa-Guru">
      {parts.map((part, at) => {
        if (part === ' ') return ' ';
        // A word and the ॥ marks joined to it stay on one line; only the word can be tapped.
        const pieces = part.split(String.fromCharCode(160));
        return (
          <span className="nb" key={at}>
            {pieces.map((piece, inner) => {
              const gap = inner ? String.fromCharCode(160) : '';
              if (!WORD.test(piece) || MARK.test(piece)) return gap + piece;
              index += 1;
              const on = tapped?.lineId === lineId && tapped.index === index;
              return <span key={inner}>{gap}<span className={on ? 'w on' : 'w'} data-w={index}>{piece}</span></span>;
            })}
          </span>
        );
      })}
    </p>
  );
}

export function Reader({ kind, id, lineId, active }: { kind: Kind; id: string; lineId?: string | null; active: boolean }) {
  const { router, prefs, personal, rememberPlace } = useStore();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState('');
  const [barHidden, setBarHidden] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [tapped, setTapped] = useState<Tapped | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const lastTop = useRef(0);
  const touching = useRef(false);
  const place = useRef<{ lineId: string | null; fraction: number }>({ lineId: lineId ?? null, fraction: 0 });

  useEffect(() => {
    let live = true;
    setData(null);
    setFailed('');
    load(kind, id)
      .then(result => { if (live) setData(result); })
      .catch(() => { if (live) setFailed('This could not be opened.'); });
    return () => { live = false; };
  }, [kind, id]);

  // Open at the line asked for (the match from search, or where reading was left).
  useEffect(() => {
    if (!data || !lineId) return;
    const go = () => scroller.current?.querySelector(`[data-line="${CSS.escape(lineId)}"]`)?.scrollIntoView({ block: 'center' });
    const first = window.setTimeout(go, 60);
    const second = window.setTimeout(go, 420);
    return () => { window.clearTimeout(first); window.clearTimeout(second); };
  }, [data, lineId]);

  const save = useCallback(() => {
    if (!data || !data.lines.length) return;
    rememberPlace({ kind, id, title: data.placeTitle, subtitle: data.subtitle, lineId: place.current.lineId, fraction: place.current.fraction });
  }, [data, kind, id, rememberPlace]);

  useEffect(() => {
    if (!data) return;
    save();
    return save;
    // Saved when opened and again when left; scrolling saves through onScroll below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const saveTimer = useRef(0);
  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    const top = box.scrollTop;
    const delta = top - lastTop.current;
    if (Math.abs(delta) > 8) {
      if (!playing) setBarHidden(delta > 0 && top > 80);
      lastTop.current = top;
    }
    const fraction = box.scrollHeight > box.clientHeight ? top / (box.scrollHeight - box.clientHeight) : 0;
    setProgress(fraction);
    const rect = box.getBoundingClientRect();
    const element = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(160, rect.height / 3));
    const line = element?.closest('[data-line]')?.getAttribute('data-line') ?? place.current.lineId;
    place.current = { lineId: line, fraction };
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(save, 1500);
  };

  // Auto-scroll: steady, and it waits while a finger is on the page.
  useEffect(() => {
    if (!playing || !active) return;
    let frame = 0;
    let last = performance.now();
    let carry = 0;
    const step = (now: number) => {
      const box = scroller.current;
      if (box && !touching.current) {
        carry += prefs.autoScrollSpeed * (now - last) / 1000;
        const whole = Math.floor(carry);
        if (whole >= 1) { box.scrollTop += whole; carry -= whole; }
        if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) { setPlaying(false); return; }
      }
      last = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, active, prefs.autoScrollSpeed]);

  // Stay awake while this page is the one being read.
  useEffect(() => {
    if (!active || !prefs.keepAwake || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let wanted = true;
    const take = () => {
      if (!wanted || document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(sentinel => { if (wanted) lock = sentinel; else void sentinel.release(); }).catch(() => undefined);
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => { wanted = false; document.removeEventListener('visibilitychange', take); void lock?.release().catch(() => undefined); };
  }, [active, prefs.keepAwake]);

  const visibleIds = useMemo(() => new Set((data?.lines ?? []).map(line => line.id)), [data]);
  const ownerDasam = data?.baniToken ? __OWNER_DASAM__?.[data.baniToken] : undefined;
  const planPrefs = { translationSource: prefs.translationSource === 'off' ? 'tggsp' : prefs.translationSource, tggspLanguage: prefs.tggspLanguage };
  const bookmarks = useMemo(() => new Set(personal.bookmarks), [personal.bookmarks]);

  const onTap = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    const row = target.closest('[data-line]');
    const line = data?.lines.find(candidate => candidate.id === row?.getAttribute('data-line'));
    if (!line) { setTapped(null); return; }
    const word = target.closest('[data-w]');
    setTapped({ lineId: line.id, line, index: word ? Number(word.getAttribute('data-w')) : -1, word: word?.textContent ?? '' });
    setBarHidden(false);
    // The tapped line moves up so the sheet does not cover it.
    window.setTimeout(() => row?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  };

  const turn = (by: number) => router.replace({ name: 'reader', kind, id: String(Math.min(data?.maxAng || 1430, Math.max(1, Number(id) + by))) });

  return (
    <div className={barHidden ? 'reader barhidden' : 'reader'} style={{ display: 'contents' }}>
      <Top title={data?.title ?? ''} gurmukhi={data?.gurmukhiTitle}>
        <button className="chipbtn" aria-label="Appearance" onClick={() => setSheet(true)}>Aa</button>
      </Top>
      <div className="prog" role="progressbar" aria-label="How far through" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${Math.max(1, progress * 100)}%` }} />
      </div>
      <div
        className="scroll"
        ref={scroller}
        onScroll={onScroll}
        onTouchStart={() => { touching.current = true; }}
        onTouchEnd={() => { window.setTimeout(() => { touching.current = false; }, 900); }}
        style={{ ['--gscale' as string]: prefs.textScale, ['--lscale' as string]: prefs.transliterationScale }}
      >
        <div className="lines" onClick={onTap}>
          {failed && <p className="empty">{failed}</p>}
          {!data && !failed && <p className="empty">Opening…</p>}
          {data && !data.lines.length && <p className="empty">There is no text here.</p>}
          {data?.introduction && (
            <details className="sectionhead" style={{ textAlign: 'left' }}>
              <summary><b>Introduction</b></summary>
              <p style={{ whiteSpace: 'pre-wrap', paddingTop: 8 }}>{data.introduction}</p>
            </details>
          )}
          {data?.lines.map(line => {
            const section = data.sections.get(line.order);
            const plan = translationPlan(line, planPrefs, visibleIds);
            const owner = ownerDasam?.[String(line.order)];
            const english = prefs.tggspLanguage !== 'panjabi';
            const panjabi = prefs.tggspLanguage !== 'english';
            const classes = ['rline', line.id === lineId ? 'here' : '', bookmarks.has(line.id) ? 'marked' : '', (line.headerLevel ?? 0) > 0 ? 'head' : ''].filter(Boolean).join(' ');
            return (
              <div key={line.id}>
                {section && (
                  <div className="sectionhead">
                    <b>{section.title}</b>
                    {section.author && <p className="small muted">{section.author}</p>}
                  </div>
                )}
                <div className={classes} data-line={line.id}>
                  {prefs.showGurmukhi && <Gurmukhi text={line.gurmukhi} lineId={line.id} tapped={tapped} />}
                  {prefs.showTransliteration && line.transliteration && (
                    <p className="tr" lang="pa-Latn">{tidyRoman(prefs.transliterationStyle === 'tggsp' && line.tggspTransliteration ? line.tggspTransliteration : line.transliteration)}</p>
                  )}
                  {prefs.showMeaning && (owner
                    ? <p className="en owner">{owner}</p>
                    : (
                      <>
                        {plan.tggspHere && english && line.tggspTranslation && <p className="en">{line.tggspTranslation}</p>}
                        {plan.tggspHere && panjabi && line.tggspTranslationPa && <p className="en pa" lang="pa-Guru">{line.tggspTranslationPa}</p>}
                        {plan.baniDb && line.bdbTranslation && <p className="en banidb">{line.bdbTranslation}</p>}
                      </>
                    ))}
                </div>
              </div>
            );
          })}
          {data && (kind === 'ang' || kind === 'vaar') && (
            <div className="pager">
              <button className="pbtn" disabled={Number(id) <= 1} onClick={() => turn(-1)}><Icon name="back" />{kind === 'ang' ? 'Ang' : 'Vaar'} {Number(id) - 1}</button>
              <button className="pbtn" disabled={Number(id) >= data.maxAng} onClick={() => turn(1)}>{kind === 'ang' ? 'Ang' : 'Vaar'} {Number(id) + 1}<Icon name="forward" /></button>
            </div>
          )}
        </div>
      </div>
      {data && data.lines.length > 12 && !tapped && (
        <div className="playbar">
          <button className="fab" aria-label={playing ? 'Pause auto-scroll' : 'Start auto-scroll'} aria-pressed={playing} onClick={() => { setPlaying(now => !now); setBarHidden(true); }}>
            <Icon name={playing ? 'pause' : 'play'} />
          </button>
        </div>
      )}
      {sheet && active && <Appearance close={() => setSheet(false)} reading />}
      {tapped && active && data && (
        <WordSheet tapped={tapped} close={() => setTapped(null)} baniId={kind === 'bani' ? id : undefined} baniLabel={kind === 'bani' ? data.subtitle : undefined} inShabad={kind === 'shabad'} />
      )}
    </div>
  );
}
