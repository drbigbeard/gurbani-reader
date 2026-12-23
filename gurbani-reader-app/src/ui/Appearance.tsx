// One appearance sheet for reading and for the heard Shabad: layers, size, look, scrolling.

import { useEffect,useRef,useState } from 'react';
import { OVERLAY_CLOSE_EVENT } from './router';
import { Icon } from './icons';
import { useStore } from './store';

export function Sheet({ close, children, clear = false, label, title, gurmukhi }: { close: () => void; children: React.ReactNode; clear?: boolean; label: string; title?: React.ReactNode; gurmukhi?: boolean }) {
  const [expanded,setExpanded]=useState(false);
  const start=useRef(0);
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const last=document.activeElement as HTMLElement|null;
    const dialog=panel.current;
    if (!dialog?.contains(document.activeElement)) dialog?.focus({preventScroll:true});
    return ()=>last?.focus({preventScroll:true});
  },[]);
  useEffect(() => {
    window.addEventListener(OVERLAY_CLOSE_EVENT, close);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(OVERLAY_CLOSE_EVENT, close); window.removeEventListener('keydown', onKey); };
  }, [close]);
  const containFocus = (event:React.KeyboardEvent) => {
    if (event.key!=='Tab'||clear||!panel.current) return;
    const controls=[...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);
    const first=controls[0], last=controls.at(-1);
    if (event.shiftKey && (event.target===first || event.target===panel.current)){event.preventDefault();last?.focus();}
    if (!event.shiftKey && event.target===last){event.preventDefault();first?.focus();}
  };
  return (
    <div className={clear ? 'backdrop clear' : 'backdrop'} data-overlay onClick={clear ? undefined : close}>
      <div ref={panel} tabIndex={-1} className={'sheet'+(expanded?' expanded':'')} role="dialog" aria-modal={!clear} onKeyDown={containFocus} aria-label={label} onClick={event => event.stopPropagation()}>
        <div className="sheethead" onTouchStart={e=>{start.current=e.touches[0].clientY}} onTouchEnd={e=>{if(e.changedTouches[0].clientY-start.current>55)close()}}>
          <button className="iconbtn" aria-label={expanded?'Reduce panel':'Expand panel'} onClick={()=>setExpanded(v=>!v)}><Icon name={expanded?'down':'up'}/></button>
          <span className={gurmukhi ? 'title g' : 'title'} lang={gurmukhi ? 'pa-Guru' : undefined}>{title ?? label}</span><button className="iconbtn" aria-label="Close" onClick={close}><Icon name="close"/></button>
        </div>{children}</div>
    </div>
  );
}

/** A whole row that switches something on or off: the row is the control, 48px high. */
export function SwitchRow({ on, set, label }: { on: boolean; set: (value: boolean) => void; label: string }) {
  return <button className="setrow" role="switch" aria-checked={on} onClick={() => set(!on)}><span>{label}</span><span className="switch" aria-hidden="true" /></button>;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Math.round(value * 100) / 100));

export function Appearance({ close, reading }: { close: () => void; reading: boolean }) {
  const { prefs, setPrefs } = useStore();
  const set = (change: Partial<typeof prefs>) => setPrefs(current => ({ ...current, ...change }));
  const layer = (key: 'showGurmukhi' | 'showTransliteration' | 'showMeaning', value: boolean) => {
    const next = { showGurmukhi: prefs.showGurmukhi, showTransliteration: prefs.showTransliteration, showMeaning: prefs.showMeaning, [key]: value };
    // At least one layer stays on.
    if (!next.showGurmukhi && !next.showTransliteration && !next.showMeaning) return;
    set(next);
  };
  return (
    <Sheet close={close} label="Appearance">
      <h2>Size</h2>
      <div className="setrow">
        <span>Gurbani</span>
        <span className="seg">
          <button aria-label="Smaller Gurbani" onClick={() => set({ textScale: clamp(prefs.textScale - 0.1, 0.7, 2) })}>A−</button>
          <button aria-label="Larger Gurbani" onClick={() => set({ textScale: clamp(prefs.textScale + 0.1, 0.7, 2) })}>A+</button>
        </span>
      </div>
      <div className="setrow">
        <span>Other text</span>
        <span className="seg">
          <button aria-label="Smaller transliteration and meaning" onClick={() => set({ transliterationScale: clamp(prefs.transliterationScale - 0.1, 0.7, 1.8) })}>A−</button>
          <button aria-label="Larger transliteration and meaning" onClick={() => set({ transliterationScale: clamp(prefs.transliterationScale + 0.1, 0.7, 1.8) })}>A+</button>
        </span>
      </div>
      <h2>Show</h2>
      <div className="chips" role="group" aria-label="Show">
        <button className="chip g" lang="pa-Guru" aria-label="Gurbani" aria-pressed={prefs.showGurmukhi} onClick={() => layer('showGurmukhi', !prefs.showGurmukhi)}>ਗੁਰਬਾਣੀ</button>
        <button className="chip" aria-pressed={prefs.showTransliteration} onClick={() => layer('showTransliteration', !prefs.showTransliteration)}>Transliteration</button>
        <button className="chip" aria-pressed={prefs.showMeaning} onClick={() => layer('showMeaning', !prefs.showMeaning)}>Meaning</button>
      </div>
      {prefs.showMeaning && (
        <>
          <div className="setrow">
            <span>Meaning from</span>
            <span className="seg">
              <button aria-pressed={prefs.translationSource !== 'banidb'} onClick={() => set({ translationSource: 'tggsp' })}>SikhRI first</button>
              <button aria-pressed={prefs.translationSource === 'banidb'} onClick={() => set({ translationSource: 'banidb' })}>BaniDB</button>
            </span>
          </div>
          {prefs.translationSource !== 'banidb' && (
            <div className="setrow">
              <span>Language</span>
              <span className="seg">
                <button aria-pressed={prefs.tggspLanguage === 'english'} onClick={() => set({ tggspLanguage: 'english' })}>English</button>
                <button aria-pressed={prefs.tggspLanguage === 'panjabi'} onClick={() => set({ tggspLanguage: 'panjabi' })}>ਪੰਜਾਬੀ</button>
                <button aria-pressed={prefs.tggspLanguage === 'both'} onClick={() => set({ tggspLanguage: 'both' })}>Both</button>
              </span>
            </div>
          )}
          <div className="key">
            <span>The Guru Granth Sahib Project (SikhRI)</span>
            <span className="banidb">BaniDB, where the Project has no meaning for a line</span>
          </div>
        </>
      )}
      {reading && (
        <>
          <h2>Page</h2>
          <div className="setrow">
            <span>Look</span>
            <span className="seg">
              <button aria-pressed={prefs.look === 'paper'} onClick={() => set({ look: 'paper' })}>Paper</button>
              <button aria-pressed={prefs.look === 'night'} onClick={() => set({ look: 'night' })}>Night</button>
              <button aria-pressed={prefs.look === 'auto'} onClick={() => set({ look: 'auto' })}>As phone</button>
            </span>
          </div>
          <SwitchRow label="Keep the screen awake" on={prefs.keepAwake} set={value => set({ keepAwake: value })} />
        </>
      )}

    </Sheet>
  );
}
