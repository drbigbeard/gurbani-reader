// What every screen shares: the reader's preferences, their own data, and navigation.

import { createContext, useEffect, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  defaultPersonalData,
  defaultPreferences,
  usePersistentState,
  type HeardEntry,
  type PersonalData,
  type ReaderPreferences,
  type ReadingPlace,
} from '../lib/persistence';
import { withBookmarkToggled, withHeard, withNote, withPlace, withSearch } from '../lib/personal-changes';
import type { Router } from './router';

type Update<T> = (next: T | ((current: T) => T)) => void;

export interface Store {
  prefs: ReaderPreferences;
  setPrefs: Update<ReaderPreferences>;
  personal: PersonalData;
  setPersonal: Update<PersonalData>;
  router: Router;
  /** A short message at the foot of the screen. */
  say: (message: string, action?: SayAction) => void;
  message: string;
  action: SayAction | null;
  rememberHeard: (entry: Omit<HeardEntry, 'id' | 'at'>) => void;
  rememberPlace: (place: Omit<ReadingPlace, 'at'>) => void;
  rememberSearch: (query: string) => void;
  toggleBookmark: (lineId: string) => void;
  setNote: (lineId: string, text: string) => void;
}

/** One thing the reader can do from the message, such as Undo. */
export interface SayAction { label: string; run: () => void }

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('The store is not ready.');
  return store;
}

export function StoreProvider({ router, children }: { router: Router; children: ReactNode }) {
  const [prefs, setPrefs, prefStatus, retryPrefs] = usePersistentState<ReaderPreferences>('gurbani:preferences:v3', defaultPreferences);
  const [personal, setPersonal, dataStatus, retryData] = usePersistentState<PersonalData>('gurbani:personal:v1', defaultPersonalData);
  const [message, setMessage] = useState('');
  const [action, setAction] = useState<SayAction | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(()=>setMessage(''),[router.top]);
  const say = useCallback((text: string, act?: SayAction) => {
    setMessage(text);
    setAction(act ?? null);
    window.setTimeout(() => setMessage(current => (current === text ? '' : current)), act ? 6000 : 2600);
  }, []);

  const rememberHeard = useCallback((entry: Omit<HeardEntry, 'id' | 'at'>) => setPersonal(current => withHeard(current, entry)), [setPersonal]);
  const rememberPlace = useCallback((place: Omit<ReadingPlace, 'at'>) => setPersonal(current => withPlace(current, place)), [setPersonal]);
  const rememberSearch = useCallback((query: string) => setPersonal(current => withSearch(current, query)), [setPersonal]);
  const toggleBookmark = useCallback((lineId: string) => setPersonal(current => withBookmarkToggled(current, lineId)), [setPersonal]);
  const setNote = useCallback((lineId: string, text: string) => setPersonal(current => withNote(current, lineId, text)), [setPersonal]);

  const store = useMemo<Store>(() => ({
    prefs, setPrefs, personal, setPersonal, router, say, message, action,
    rememberHeard, rememberPlace, rememberSearch, toggleBookmark, setNote,
  }), [prefs, setPrefs, personal, setPersonal, router, say, message, action, rememberHeard, rememberPlace, rememberSearch, toggleBookmark, setNote]);

  const states = [prefStatus,dataStatus];
  // The reader can close the warning. It comes back only when a later save fails.
  const failing = states.includes('failed');
  useEffect(()=>{ if(!failing) setClosed(false); },[failing]);
  const retry = () => {retryPrefs();retryData()};
  if (states.includes('blocked') || states.includes('loading')) {
    return <div className="app"><div className="page center" role="status">
      {states.includes('blocked') ? <><p>Your saved data could not be opened. No replacement was made.</p>
      <button className="pbtn" onClick={retry}>Try again</button></> : 'Opening saved data…'}
    </div></div>;
  }
  return <StoreContext.Provider value={store}>{children}
    {states.includes('failed') && !closed && <div className="toast" role="alert"><span>Not saved yet</span><button onClick={retry}>Try again</button><button aria-label="Close" onClick={()=>setClosed(true)}>✕</button></div>}
    {states.includes('saving') && <span role="status" className="sr">Saving changes</span>}
  </StoreContext.Provider>;
}

