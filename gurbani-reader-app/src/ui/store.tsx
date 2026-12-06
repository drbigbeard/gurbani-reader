// What every screen shares: the reader's preferences, their own data, and navigation.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  defaultPersonalData,
  defaultPreferences,
  usePersistentState,
  type HeardEntry,
  type PersonalData,
  type ReaderPreferences,
  type ReadingPlace,
} from '../lib/persistence';
import type { Router } from './router';

type Update<T> = (next: T | ((current: T) => T)) => void;

export interface Store {
  prefs: ReaderPreferences;
  setPrefs: Update<ReaderPreferences>;
  personal: PersonalData;
  setPersonal: Update<PersonalData>;
  router: Router;
  /** A short message at the foot of the screen. */
  say: (message: string) => void;
  message: string;
  rememberHeard: (entry: Omit<HeardEntry, 'id' | 'at'>) => void;
  rememberPlace: (place: Omit<ReadingPlace, 'at'>) => void;
  rememberSearch: (query: string) => void;
  toggleBookmark: (lineId: string) => void;
  setNote: (lineId: string, text: string) => void;
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('The store is not ready.');
  return store;
}

export function StoreProvider({ router, children }: { router: Router; children: ReactNode }) {
  const [prefs, setPrefs] = usePersistentState<ReaderPreferences>('gurbani:preferences:v3', defaultPreferences);
  const [personal, setPersonal] = usePersistentState<PersonalData>('gurbani:personal:v1', defaultPersonalData);
  const [message, setMessage] = useState('');

  const say = useCallback((text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(current => (current === text ? '' : current)), 2600);
  }, []);

  const rememberHeard = useCallback((entry: Omit<HeardEntry, 'id' | 'at'>) => {
    setPersonal(current => ({
      ...current,
      heard: [
        { ...entry, id: crypto.randomUUID(), at: new Date().toISOString() },
        ...(current.heard ?? []).filter(row => row.textUnitId !== entry.textUnitId),
      ].slice(0, 200),
    }));
  }, [setPersonal]);

  const rememberPlace = useCallback((place: Omit<ReadingPlace, 'at'>) => {
    setPersonal(current => {
      const at = new Date().toISOString();
      const history = place.kind === 'shabad'
        ? [
            { textUnitId: place.id, lineId: place.lineId, visitedAt: at },
            ...current.history.filter(row => row.textUnitId !== place.id),
          ].slice(0, 100)
        : current.history;
      const readingPosition = place.kind === 'bani'
        ? place.id.startsWith('tggsp:collection:') ? `tggsp|${place.id.slice('tggsp:collection:'.length)}` : `bani|${place.id}`
        : place.kind === 'shabad' ? place.id : current.readingPosition;
      return { ...current, place: { ...place, at }, history, readingPosition };
    });
  }, [setPersonal]);

  const rememberSearch = useCallback((query: string) => {
    const text = query.trim();
    if (text.length < 2) return;
    setPersonal(current => ({
      ...current,
      searchHistory: [
        { id: crypto.randomUUID(), query: text, filters: defaultSearchFiltersLike, mode: 'auto' as const, searchedAt: new Date().toISOString() },
        ...current.searchHistory.filter(row => row.query.toLowerCase() !== text.toLowerCase()),
      ].slice(0, 100),
    }));
  }, [setPersonal]);

  const toggleBookmark = useCallback((lineId: string) => {
    setPersonal(current => ({
      ...current,
      bookmarks: current.bookmarks.includes(lineId)
        ? current.bookmarks.filter(id => id !== lineId)
        : [lineId, ...current.bookmarks],
    }));
  }, [setPersonal]);

  const setNote = useCallback((lineId: string, text: string) => {
    setPersonal(current => {
      const notes = { ...current.notes };
      if (text.trim()) notes[lineId] = text.trim();
      else delete notes[lineId];
      return { ...current, notes };
    });
  }, [setPersonal]);

  const store = useMemo<Store>(() => ({
    prefs, setPrefs, personal, setPersonal, router, say, message,
    rememberHeard, rememberPlace, rememberSearch, toggleBookmark, setNote,
  }), [prefs, setPrefs, personal, setPersonal, router, say, message, rememberHeard, rememberPlace, rememberSearch, toggleBookmark, setNote]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

import { defaultSearchFilters as defaultSearchFiltersLike } from '../lib/filters';
