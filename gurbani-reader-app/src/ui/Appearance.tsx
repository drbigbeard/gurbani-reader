// One appearance sheet for reading and for the heard Shabad: layers, size, look, scrolling.

import { useEffect } from 'react';
import { OVERLAY_CLOSE_EVENT } from './router';
import { useStore } from './store';

export function Sheet({ close, children, clear = false, label }: { close: () => void; children: React.ReactNode; clear?: boolean; label: string }) {
  useEffect(() => {
    window.addEventListener(OVERLAY_CLOSE_EVENT, close);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(OVERLAY_CLOSE_EVENT, close); window.removeEventListener('keydown', onKey); };
  }, [close]);
  return (
    <div className={clear ? 'backdrop clear' : 'backdrop'} data-overlay onClick={clear ? undefined : close}>
      <div className="sheet" role="dialog" aria-label={label} onClick={event => event.stopPropagation()}>{children}</div>
    </div>
  );
}

export function Switch({ on, set, label }: { on: boolean; set: (value: boolean) => void; label: string }) {
  return <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} />;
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
      <h2>Layers</h2>
      <div className="setrow"><span className="g" lang="pa-Guru">ਗੁਰਬਾਣੀ</span><Switch label="Gurbani" on={prefs.showGurmukhi} set={value => layer('showGurmukhi', value)} /></div>
      <div className="setrow"><span>Transliteration</span><Switch label="Transliteration" on={prefs.showTransliteration} set={value => layer('showTransliteration', value)} /></div>
      <div className="setrow"><span>Meaning</span><Switch label="Meaning" on={prefs.showMeaning} set={value => layer('showMeaning', value)} /></div>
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
      <h2>Size</h2>
      <div className="setrow">
        <span>Gurbani</span>
        <span className="seg">
          <button aria-label="Smaller Gurbani" onClick={() => set({ textScale: clamp(prefs.textScale - 0.1, 0.7, 2) })}>A−</button>
          <button aria-label="Larger Gurbani" onClick={() => set({ textScale: clamp(prefs.textScale + 0.1, 0.7, 2) })}>A+</button>
        </span>
      </div>
      <div className="setrow">
        <span>Transliteration and meaning</span>
        <span className="seg">
          <button aria-label="Smaller transliteration and meaning" onClick={() => set({ transliterationScale: clamp(prefs.transliterationScale - 0.1, 0.7, 1.8) })}>A−</button>
          <button aria-label="Larger transliteration and meaning" onClick={() => set({ transliterationScale: clamp(prefs.transliterationScale + 0.1, 0.7, 1.8) })}>A+</button>
        </span>
      </div>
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
          <div className="setrow">
            <span>Auto-scroll speed</span>
            <span className="seg">
              <button aria-label="Slower" onClick={() => set({ autoScrollSpeed: clamp(prefs.autoScrollSpeed - 3, 5, 60) })}>Slower</button>
              <button aria-label="Faster" onClick={() => set({ autoScrollSpeed: clamp(prefs.autoScrollSpeed + 3, 5, 60) })}>Faster</button>
            </span>
          </div>
          <div className="setrow"><span>Keep the screen awake while reading</span><Switch label="Keep the screen awake" on={prefs.keepAwake} set={value => set({ keepAwake: value })} /></div>
        </>
      )}
      <button className="pbtn" onClick={close}>Done</button>
    </Sheet>
  );
}
