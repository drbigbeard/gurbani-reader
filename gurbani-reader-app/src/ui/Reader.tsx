// Reading, in the Pothi look. Gurbani is the largest text; transliteration and meaning sit
// beneath and can each be switched off. Tap a word for its meaning. One slim bar that hides.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { corpusGateway } from '../lib/gateway';
import { translationPlan } from '../lib/translation-plan';
import type { BaniLine, BaniSection, CanonicalLine } from '../types';
import { moveSaved } from '../lib/presentation';
import { parseNote, shabadNotes, type NoteNode } from '../lib/provider-notes';
import type { ProviderLayer } from '../types';
import { Appearance, Sheet } from './Appearance';
import { digits, personName } from './rules';
import { tidyGurmukhi, tidyRoman, Top, whereLine } from './common';
import { baniName } from './data';
import { Icon } from './icons';
import { useStore } from './store';
import { WordSheet, type Tapped } from './WordSheet';

type Kind = 'bani' | 'shabad' | 'ang' | 'vaar';
// How fast the page moves by itself, in screen points a second, and the step of Slower and Faster.
const SLOWEST = 5;
const FASTEST = 60;
const PACE_STEP = 3;
type Line = CanonicalLine & {displayRole?:string} & Partial<Pick<BaniLine, 'headerLevel' | 'paragraphNumber' | 'sharedFrom'>>;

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
  /** Rows that are no longer shown, and the row each one's bookmark or opening place goes to. */
  moved?: Record<string, string>;
  /** The Project's commentary and poetical dimension, held for a Shabad opened by itself. */
  notes?: { commentary: ProviderLayer[]; poetical: ProviderLayer[] };
}

async function load(kind: Kind, id: string): Promise<Loaded> {
  if (kind === 'bani') {
    const bani = await corpusGateway.getBani(id);
    const name = bani.collectionType === 'bani' ? baniName(bani) : bani.transliteration;
    return {
      title: bani.gurmukhi.replace(/ — .*/u, '') || name, gurmukhiTitle: Boolean(bani.gurmukhi), placeTitle: bani.gurmukhi.replace(/ — .*/u, '') || name,
      subtitle: name, lines: bani.lines as unknown as Line[],
      sections: new Map((bani.sections ?? []).map(section => [section.firstLineOrder, section])),
      introduction: bani.introduction ?? '', baniToken: bani.token, maxAng: 0, moved: bani.moved,
    };
  }
  if (kind === 'shabad') {
    const unit = await corpusGateway.getTextUnit(id);
    const where = whereLine({ sourceWorkId: unit.sourceWorkId, ang: unit.firstAng, raag: unit.raag, contributor: unit.contributorName });
    return { title: where, gurmukhiTitle: false, placeTitle: (unit.lines as Line[]).find(l=>l.displayRole==='text')?.gurmukhi ?? 'Shabad', subtitle: where, lines: unit.lines, sections: new Map(), introduction: '', baniToken: '', maxAng: 0, notes: shabadNotes(unit.providerLayers, unit.lines.map(line => line.id)) };
  }
  if(kind==='vaar'&&id==='singh'){
    const lines=await corpusGateway.separateVaar?.()??[];
    return {title:'Vaar Bhai Gurdas Singh Ji',placeTitle:'Vaar Bhai Gurdas Singh Ji',gurmukhiTitle:false,lines,subtitle:'28 Pauris',sections:new Map(),introduction:'',baniToken:'',maxAng:1};
  }
  const source = kind === 'vaar' ? 'source:B' : 'source:G';
  const [lines, sources] = await Promise.all([corpusGateway.getLines(Number(id), source), corpusGateway.sources()]);
  const label = kind === 'vaar' ? `Vaar ${id}` : `Ang ${id}`;
  return {
    title: label, gurmukhiTitle: false, placeTitle: (lines as Line[]).find(l=>l.displayRole==='text')?.gurmukhi ?? label,
    subtitle: kind === 'vaar' ? `Vaaran Bhai Gurdas · ${label}` : `Guru Granth Sahib · ${label}`,
    lines, sections: new Map(), introduction: '', baniToken: '', maxAng: sources.find(row => row.id === source)?.maxAng ?? 1430,
  };
}

/** The Project's words, laid out as it wrote them: italics, bold, and its few small tables. */
function NoteParts({ nodes }: { nodes: NoteNode[] }) {
  return <>{nodes.map((node, at) => {
    if (node.kind === 'text') return node.text;
    if (node.kind === 'table') return <table key={at}><tbody>{node.rows.map((cells, r) => <tr key={r}>{cells.map((cell, c) => <td key={c}><NoteParts nodes={cell} /></td>)}</tr>)}</tbody></table>;
    const inside = <NoteParts nodes={node.children} />;
    return node.kind === 'i' ? <i key={at}>{inside}</i> : node.kind === 'b' ? <b key={at}>{inside}</b> : <span key={at} className="gap">{inside}</span>;
  })}</>;
}

/** One folded row at the foot of a Shabad, built like the Introduction: a line until opened. */
function Notes({ title, passages, lines }: { title: string; passages: ProviderLayer[]; lines: Line[] }) {
  const [open, setOpen] = useState(false);
  if (!passages.length) return null;
  return (
    <details className="sectionhead" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary><b>{title}</b></summary>
      {open && <>
        <div className="note"><p className="small muted">The Guru Granth Sahib Project.</p>
          {passages.map((passage, at) => {
            // With several passages, each is headed by the first line it is about, so the reader can tell them apart.
            const about = passages.length > 1 ? lines.find(line => line.id === passage.anchorLineId) : undefined;
            return (
              <div key={passage.id} className={at ? 'intro next' : 'intro'}>
                {!passage.anchorLineId && <p className="small muted">For this Shabad · exact line unconfirmed</p>}
                {about && passages.filter(p=>p.anchorLineId===passage.anchorLineId).length>1 && <p className="small muted">Passage {at+1} of {passages.length}</p>}
                {about && <p className="g about" lang="pa-Guru">{tidyGurmukhi(about.gurmukhi)}</p>}
                <NoteParts nodes={parseNote(passage.content)} />
              </div>
            );
          })}
        </div>
        <button className="pbtn" onClick={event => { const row = event.currentTarget.closest('details'); setOpen(false); row?.scrollIntoView({ block: 'nearest' }); }}>Close {title.toLowerCase()}</button>
      </>}
    </details>
  );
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

export function Reader({ kind, id, lineId: requested, active }: { kind: Kind; id: string; lineId?: string | null; active: boolean }) {
  const { router, prefs, setPrefs, personal, setPersonal, rememberPlace, say } = useStore();
  const previous=personal.places?.[kind==='bani'?id:kind==='vaar'&&id==='singh'?'singh':kind];
  const [asked]=useState(()=>requested??(previous?.id===id&&previous.fraction<.999?previous.lineId:null));
  const [focusId,setFocusId]=useState(asked);
  const [goTo,setGoTo]=useState(false);
  const [angBox,setAngBox]=useState('');
  const [retry,setRetry]=useState(0);
  const userScroll=useRef(false);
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
  const place = useRef<{ lineId: string | null; fraction: number }>({ lineId: asked ?? null, fraction: 0 });

  useEffect(() => {
    let live = true;
    setData(null);
    setFailed('');
    userScroll.current = false;
    load(kind, id)
      .then(result => {
        if (!live) return;
        setData(result);
        // A bookmark or note on a row that is no longer shown moves to the row that stands for it.
        if (result.moved && Object.keys(result.moved).length) setPersonal(current => moveSaved(current, result.moved!));
      })
      .catch(() => { if (live) setFailed('This could not be opened.'); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id,retry]);
  const lineId = asked ? data?.moved?.[asked] ?? asked : asked;

  // Open at the line asked for (the match from search, or where reading was left).
  useEffect(() => {
    if (!data || !lineId) return;
    const go = () => !userScroll.current && scroller.current?.querySelector(`[data-line="${CSS.escape(lineId)}"]`)?.scrollIntoView({ block: 'center' });
    const first = window.setTimeout(go, 60);
    const second = window.setTimeout(go, 420);
    return () => { window.clearTimeout(first); window.clearTimeout(second); };
  }, [data, lineId]);

  const save = useCallback(() => {
    if (!data || !data.lines.length) return;
    rememberPlace({ kind, id, title: data.placeTitle, subtitle: data.subtitle, lineId: place.current.lineId, fraction: place.current.fraction });
  }, [data, kind, id, rememberPlace]);

  useEffect(() => {
    if (!data||!active) return;
    const hide=()=>{if(document.hidden){setPlaying(false);save()}};
    document.addEventListener('visibilitychange',hide);
    save();
    return ()=>{document.removeEventListener('visibilitychange',hide);window.clearTimeout(saveTimer.current);save()};
    // Saved when opened and again when left; scrolling saves through onScroll below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data,active]);

  const saveTimer = useRef(0);
  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    const top = box.scrollTop;
    const delta = top - lastTop.current;
    // The bar goes only on the reader's own scroll, and is back at the top and at the end of the page.
    const atEnd = top + box.clientHeight >= box.scrollHeight - 40;
    if (atEnd || top <= 80) setBarHidden(false);
    else if (Math.abs(delta) > 8) {
      if (userScroll.current&&!playing&&!tapped&&!sheet) setBarHidden(delta > 0);
      lastTop.current = top;
    }
    if (Math.abs(delta) > 8) lastTop.current = top;
    const fraction = box.scrollHeight > box.clientHeight ? top / (box.scrollHeight - box.clientHeight) : 0;
    setProgress(fraction);
    const rect = box.getBoundingClientRect();
    const element = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(160, rect.height / 3));
    const line = element?.closest('[data-line]')?.getAttribute('data-line') ?? place.current.lineId;
    if(!active||tapped||sheet||goTo)return;
    place.current = { lineId: !userScroll.current && !playing && lineId ? lineId : line, fraction };
    if(userScroll.current||playing)setFocusId(line);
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
    if (target.closest('button, a, summary, input, .sectionhead')) return;
    setBarHidden(false);
    // While the page is moving, the first tap only stops it.
    if (playing) { setPlaying(false); return; }
    const row = target.closest('[data-line]');
    const line = data?.lines.find(candidate => candidate.id === row?.getAttribute('data-line'));
    if (!line) { setTapped(null); return; }
    if(tapped&&(!target.closest('[data-w]')||document.querySelector('.sheet textarea'))){setTapped(null);return;}
    const word = target.closest('[data-w]');
    setTapped({ lineId: line.id, line, index: word ? Number(word.getAttribute('data-w')) : -1, word: word?.textContent ?? '' });
    // The page moves only if the tapped line would be hidden, and only as far as needed. It is
    // measured again once the meaning has loaded, as the panel may then be taller.
    const clear=()=>{
      const bottom=(word??row)?.getBoundingClientRect().bottom;
      const ceiling=document.querySelector('.screen[aria-hidden=false] .sheet')?.getBoundingClientRect().top;
      if(bottom&&ceiling&&bottom>ceiling-10)scroller.current?.scrollBy({top:bottom-ceiling+16,behavior:'smooth'});
    };
    window.requestAnimationFrame(clear);
    window.setTimeout(clear,520);
  };

  const current=data?.lines.find(l=>l.id===focusId)??data?.lines[0];
  // Two lines in the bar: where the reader is, then the Bani's name and whose words they are (E9).
  const singh=kind==='vaar'&&id==='singh';
  const spot=current&&!singh?whereLine({lineId:current.id,sourceWorkId:current.sourceWorkId,ang:current.ang,raag:current.raag||''}).replace(/^Guru Granth Sahib · /u,''):'';
  const location=spot||data?.title||'';
  const second=!data?'':singh?data.subtitle:[kind==='bani'?data.subtitle:kind==='vaar'?'Vaaran Bhai Gurdas':'',current&&kind!=='vaar'?personName(current.contributorName||''):''].filter(Boolean).join(' · ');
  const last=data?.lines[data.lines.length-1];
  const adjacent=async(step:number)=>{
    const next=await corpusGateway.adjacent?.(id,step).catch(()=>null);
    if(next)router.replace({name:'reader',kind:'shabad',id:next});
    else say(step<0?'This is the first Shabad here.':'This is the last Shabad here.');
  };
  const pace = (by: number) => setPrefs(current => ({ ...current, autoScrollSpeed: Math.min(FASTEST, Math.max(SLOWEST, current.autoScrollSpeed + by)) }));
  const startAgain=()=>{place.current={lineId:data?.lines[0]?.id??null,fraction:0};setFocusId(place.current.lineId);userScroll.current=true;setGoTo(false);setBarHidden(false);scroller.current?.scrollTo({top:0});};
  const angWanted=Number(angBox);
  const angOk=Number.isInteger(angWanted)&&angWanted>=1&&angWanted<=1430;
  const turn = (by: number) => router.replace({ name: 'reader', kind, id: String(Math.min(data?.maxAng || 1430, Math.max(1, Number(id) + by))) });

  return (
    <div className={['reader', barHidden ? 'barhidden' : '', tapped || sheet || goTo ? 'sheetopen' : ''].filter(Boolean).join(' ')}>
      <Top title={location} sub={second} titleLabel={`${location}. ${second}. Go to another place`} onTitle={data ? () => { setPlaying(false); setTapped(null); setAngBox(current?.sourceWorkId === 'source:G' && current.ang ? String(current.ang) : ''); setGoTo(true); } : undefined}>
        {data&&data.lines.length>12&&<button className="iconbtn" aria-label={playing?'Stop the page moving':'Move the page by itself'} aria-pressed={playing} onClick={()=>setPlaying(v=>!v)}><Icon name="scroll"/></button>}
        <button className="chipbtn" aria-label="Appearance" onClick={() => {setPlaying(false);setTapped(null);setSheet(true)}}>Aa</button>
      </Top>
      <div className="prog" role="progressbar" aria-label="How far through" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${data&&data.lines.length>15?progress*100:0}%` }} />
      </div>
      <div
        className="scroll"
        ref={scroller}
        onClick={onTap}
        onScroll={onScroll}
        onKeyDown={e=>{if(["ArrowUp","ArrowDown","PageUp","PageDown","Home","End"].includes(e.key))userScroll.current=true}} onWheel={()=>{userScroll.current=true}} onTouchMove={()=>{userScroll.current=true}} onTouchStart={() => { touching.current = true; }}
        onTouchEnd={() => { window.setTimeout(() => { touching.current = false; }, 900); }}
        style={{ ['--gscale' as string]: prefs.textScale, ['--lscale' as string]: prefs.transliterationScale }}
      >
        <div className="lines">
          {failed && <p className="empty">{failed} <button className="chip" onClick={()=>setRetry(n=>n+1)}>Try again</button></p>}
          {!data && !failed && <p className="empty">Opening…</p>}
          {data && !data.lines.length && <p className="empty">There is no text here.</p>}
          {data?.introduction && (
            <details className="sectionhead">
              <summary><b>Introduction</b></summary>
              <p className="intro">{data.introduction}</p><button className="pbtn" onClick={e=>{const el=e.currentTarget.closest('details');if(el){el.open=false;el.scrollIntoView()}}}>Close introduction</button>
            </details>
          )}
          {data?.lines.map((line,i) => {
            if(line.displayRole==='editorial')return <p key={line.id} className="g muted editor" lang="pa-Guru" data-editor={line.id}>{line.gurmukhi}</p>;
            const section = data.sections.get(line.order);
            const plan = translationPlan(line, planPrefs, visibleIds);
            // Rows borrowed from another Bani keep that Bani's own English (Chaupai Sahib's ending).
            const owner = prefs.translationSource!=='banidb' && prefs.tggspLanguage==='panjabi' ? undefined : line.sharedFrom ? __OWNER_DASAM__?.[line.sharedFrom.token]?.[String(line.sharedFrom.order)] : ownerDasam?.[String(line.order)];
            const english = prefs.tggspLanguage !== 'panjabi';
            const panjabi = prefs.tggspLanguage !== 'english';
            const hasOtherLayer=(prefs.showTransliteration&&line.transliteration)||(prefs.showMeaning&&(owner||(plan.tggspHere&&((english&&line.tggspTranslation)||(panjabi&&line.tggspTranslationPa)))||(plan.baniDb&&line.bdbTranslation)));
            const classes = ['rline', line.id === lineId ? 'here' : '', bookmarks.has(line.id) || personal.notes[line.id] ? 'marked' : '', (line.headerLevel ?? 0) > 0||line.displayRole==='heading' ? 'head' : '', kind==='ang'&&i>0&&data.lines[i-1].textUnitId!==line.textUnitId?'newunit':''].filter(Boolean).join(' ');
            return (
              <div key={line.id}>
                {section && (
                  <div className="sectionhead">
                    <b>{section.title}</b>
                    {section.author && <p className="small muted">{section.author}</p>}
                  </div>
                )}
                <div className={classes} data-line={line.id} tabIndex={0} role="button" aria-description="Open line actions and choose a word" onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.currentTarget.click()}}}>
                  {(prefs.showGurmukhi||!hasOtherLayer) && <Gurmukhi text={line.gurmukhi} lineId={line.id} tapped={tapped} />}
                  {prefs.showTransliteration && line.transliteration && (
                    <p className="tr" lang="pa-Latn">{tidyRoman(prefs.transliterationStyle === 'tggsp' && line.tggspTransliteration ? line.tggspTransliteration : line.transliteration)}</p>
                  )}
                  {prefs.showMeaning && (owner
                    ? <p className="en owner">{owner}</p>
                    : (
                      <>
                        {plan.tggspHere && english && line.tggspTranslation && <p className="en"><span className="sourcecue" aria-label="The Guru Granth Sahib Project">SikhRI </span>{line.tggspTranslation}</p>}
                        {plan.tggspHere && panjabi && line.tggspTranslationPa && <p className="en pa" lang="pa-Guru"><span lang="en" className="sourcecue">SikhRI </span>{line.tggspTranslationPa}</p>}
                        {plan.baniDb && line.bdbTranslation && <p className="en banidb"><span className="sourcecue">BaniDB </span>{line.bdbTranslation}</p>}
                      </>
                    ))}
                </div>
              </div>
            );
          })}
          {data&&<div className="endrule"/>}
          {data?.notes && <Notes title="Commentary" passages={data.notes.commentary} lines={data.lines} />}
          {data?.notes && <Notes title="Poetical dimension" passages={data.notes.poetical} lines={data.lines} />}
          {data&&kind==='shabad'&&<div className="rowbtns"><button className="pbtn" onClick={()=>void adjacent(-1)}>Previous Shabad</button><button className="pbtn" onClick={()=>void adjacent(1)}>Next Shabad</button>
            {last?.sourceWorkId==='source:G'&&<button className="pbtn" onClick={()=>router.push({name:'reader',kind:'ang',id:String(last.ang),lineId:last.id})}>Read on from Ang {last.ang}</button>}</div>}
          {data&&kind==='bani'&&data.lines.length>12&&<button className="pbtn" onClick={startAgain}>Start again</button>}
          {data && id!=='singh'&&(kind === 'ang' || kind === 'vaar') && (
            <div className="pager">
              <button className="pbtn" disabled={Number(id) <= 1} onClick={() => turn(-1)}><Icon name="back" />{kind === 'ang' ? 'Ang' : 'Vaar'} {Number(id) - 1}</button>
              <button className="pbtn" disabled={Number(id) >= data.maxAng} onClick={() => turn(1)}>{kind === 'ang' ? 'Ang' : 'Vaar'} {Number(id) + 1}<Icon name="forward" /></button>
            </div>
          )}
        </div>
      </div>
      {playing && active && (
        <div className="mover" role="group" aria-label="The page is moving">
          <button disabled={prefs.autoScrollSpeed <= SLOWEST} onClick={() => pace(-PACE_STEP)}>Slower</button>
          <button aria-label="Stop the page moving" onClick={() => setPlaying(false)}><Icon name="pause" /></button>
          <button disabled={prefs.autoScrollSpeed >= FASTEST} onClick={() => pace(PACE_STEP)}>Faster</button>
        </div>
      )}
      {sheet && active && <Appearance close={() => setSheet(false)} reading />}
      {goTo && active && data && (
        <Sheet close={() => setGoTo(false)} label="Go to">
          {(kind === 'ang' || current?.sourceWorkId === 'source:G') && (
            <form className="readrow" onSubmit={event => { event.preventDefault(); if (!angOk) return; setGoTo(false); if (kind === 'ang') router.replace({ name: 'reader', kind: 'ang', id: String(angWanted) }); else router.push({ name: 'reader', kind: 'ang', id: String(angWanted) }); }}>
              <span className="words"><span className="name">Ang</span><span className="meta">1 to 1,430</span></span>
              <input inputMode="numeric" pattern="[0-9]*" value={angBox} onFocus={event => event.target.select()} onChange={event => setAngBox(digits(event.target.value).replace(/\D/gu, '').slice(0, 4))} aria-label="Ang number, 1 to 1,430" />
              <button className="pbtn" disabled={!angOk}>Open</button>
            </form>
          )}
          <button className="pbtn" onClick={startAgain}>{kind === 'bani' ? 'Start again' : 'Back to the top'}</button>
        </Sheet>
      )}
      {tapped && active && data && (
        <WordSheet pick={(word,index)=>setTapped({...tapped,word,index})} origin={{kind,id,subtitle:data.subtitle}} tapped={tapped} close={() => setTapped(null)} baniId={kind === 'bani' ? id : undefined} baniLabel={kind === 'bani' ? data.subtitle : undefined} inShabad={kind === 'shabad'} />
      )}
    </div>
  );
}
