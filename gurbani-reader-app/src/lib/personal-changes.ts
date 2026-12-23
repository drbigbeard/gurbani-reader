// Every change the app makes to the reader's own data, as plain functions of what is held now.
// The screens call these through the store, and the tests call them directly, so the limits and
// the clearing that are tested are the ones the phone runs.

import { defaultSearchFilters } from './filters';
import type { HeardEntry, PersonalData, ReadingPlace } from './persistence';

export const HEARD_KEPT = 200;
export const HISTORY_KEPT = 100;
export const SEARCHES_KEPT = 100;

const newId = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

export function withHeard(current: PersonalData, entry: Omit<HeardEntry, 'id' | 'at'>, at = nowIso(), id = newId()): PersonalData {
  return {
    ...current,
    heard: [{ ...entry, id, at }, ...(current.heard ?? []).filter(row => row.textUnitId !== entry.textUnitId)].slice(0, HEARD_KEPT),
  };
}

export function withPlace(current: PersonalData, place: Omit<ReadingPlace, 'at'>, at = nowIso()): PersonalData {
  const history = place.kind === 'shabad'
    ? [{ textUnitId: place.id, lineId: place.lineId, visitedAt: at }, ...current.history.filter(row => row.textUnitId !== place.id)].slice(0, HISTORY_KEPT)
    : current.history;
  const readingPosition = place.kind === 'bani'
    ? place.id.startsWith('tggsp:collection:') ? `tggsp|${place.id.slice('tggsp:collection:'.length)}` : `bani|${place.id}`
    : place.kind === 'shabad' ? place.id : current.readingPosition;
  if (place.kind === 'shabad') return { ...current, history, readingPosition };
  const next = { ...place, at };
  const key = place.kind === 'bani' ? place.id : place.kind === 'vaar' && place.id === 'singh' ? 'singh' : place.kind;
  const lastAngBySource = { ...current.lastAngBySource };
  if (place.kind === 'ang' || (place.kind === 'vaar' && place.id !== 'singh')) lastAngBySource[place.kind === 'ang' ? 'source:G' : 'source:B'] = Number(place.id);
  return { ...current, place: next, places: { ...current.places, [key]: next }, lastAngBySource, history, readingPosition };
}

export function withSearch(current: PersonalData, query: string, at = nowIso(), id = newId()): PersonalData {
  const text = query.trim();
  if (text.length < 2) return current;
  return {
    ...current,
    searchHistory: [
      { id, query: text, filters: defaultSearchFilters, mode: 'auto' as const, searchedAt: at },
      ...current.searchHistory.filter(row => row.query.toLowerCase() !== text.toLowerCase()),
    ].slice(0, SEARCHES_KEPT),
  };
}

export function withBookmarkToggled(current: PersonalData, lineId: string): PersonalData {
  return { ...current, bookmarks: current.bookmarks.includes(lineId) ? current.bookmarks.filter(id => id !== lineId) : [lineId, ...current.bookmarks] };
}

export function withNote(current: PersonalData, lineId: string, text: string): PersonalData {
  const notes = { ...current.notes };
  if (text.trim()) notes[lineId] = text.trim();
  else delete notes[lineId];
  return { ...current, notes };
}

/** "Clear listening and searches": the heard words and the searches go; nothing else is touched. */
export function withListeningCleared(current: PersonalData): PersonalData {
  return { ...current, heard: [], searchHistory: [] };
}
