import { useCallback, useEffect, useState } from "react";
import {
  personalStoreSupported,
  readPersonalState,
  writePersonalState,
} from "./personal-store";
import type { SearchFilters, SearchMode } from "../types";
import type { BrowseFilterState } from "../types";
import {
  defaultBrowseFilters,
  defaultSearchFilters,
  type RememberedFilter,
} from "./filters";

export interface ReaderPreferences {
  showTransliteration: boolean;
  /** Replaced by transliterationStyle in RC7; kept so an old backup still loads. */
  transliterationSource?: "banidb" | "tggsp";
  transliterationStyle: "banidb" | "tggsp";
  translationSource: "off" | "banidb" | "tggsp";
  showProviderLayers: boolean;
  showWordAnalysis: boolean;
  tggspLanguage: "english" | "panjabi" | "both";
  theme: "light" | "paper" | "sepia" | "dark" | "black";
  accent: "indigo" | "burgundy" | "slate" | "forest";
  textScale: number;
  transliterationScale: number;
  interpretationScale: number;
  lineSpacing: number;
  wordMode: boolean;
  readerMode: "reading" | "study";
  providerLayerVisibility: Record<string, boolean>;
  gurmukhiColor: string;
  latinColor: string;
  backgroundColor: string;
  gurmukhiWeight: "normal" | "bold";
  homeOrder: HomeModule[];
  hiddenHomeModules: HomeModule[];
  onboardingComplete: boolean;
  showExperimentalFeatures: boolean;
  baniOrderVersion: number;
  filterViews: {
    search: RememberedFilter<SearchFilters>;
    browse: RememberedFilter<BrowseFilterState>;
  };
  seenGuideTips: string[];
  /** The redesign's two reading looks. "auto" follows the phone's dark setting. */
  look: "paper" | "night" | "auto";
  showGurmukhi: boolean;
  showMeaning: boolean;
  /** Auto-scroll speed in screen points a second. */
  autoScrollSpeed: number;
  keepAwake: boolean;
}

export type HomeModule =
  "search" | "banis" | "ang" | "dictionary" | "recent" | "explore";

export interface PersonalData {
  bookmarks: string[];
  notes: Record<string, string>;
  savedTerms: string[];
  readingPosition: string | null;
  collections: PersonalCollection[];
  history: ReadingHistoryEntry[];
  searchHistory: SearchHistoryEntry[];
  savedSearches: SavedSearch[];
  lastAngBySource: Record<string, number>;
  keertanTests: KeertanIdentificationTest[];
  feedbackRecords: FeedbackRecord[];
  myBaniIds: string[];
  /** Every Shabad found by listening, newest first. Kept automatically. */
  heard: HeardEntry[];
  /** Where reading was left, for "Continue reading" on Home. */
  place: ReadingPlace | null;
}

export interface HeardEntry {
  id: string;
  at: string;
  textUnitId: string;
  lineId: string | null;
  gurmukhi: string;
  where: string;
  /** The words the recogniser heard, as shown under the results. */
  heardText: string;
}

export interface ReadingPlace {
  kind: "bani" | "shabad" | "ang" | "vaar";
  id: string;
  /** Gurmukhi title where there is one. */
  title: string;
  subtitle: string;
  lineId: string | null;
  /** 0 to 1: how far through. */
  fraction: number;
  at: string;
}

export interface PersonalCollection {
  id: string;
  title: string;
  lineIds: string[];
  createdAt: string;
}
export interface ReadingHistoryEntry {
  textUnitId: string;
  lineId: string | null;
  visitedAt: string;
}
export interface SearchHistoryEntry {
  id: string;
  query: string;
  filters: SearchFilters;
  mode: SearchMode;
  searchedAt: string;
}
export interface SavedSearch {
  id: string;
  title: string;
  query: string;
  filters: SearchFilters;
  mode: SearchMode;
}
export interface KeertanIdentificationTest {
  id: string;
  createdAt: string;
  source: "nearby-audio" | "same-device-speaker";
  heard: string[];
  resultLineIds: string[];
  verdict: "unreviewed" | "correct" | "wrong" | "no-match";
}

export type FeedbackKind =
  | "written-search"
  | "voice-search"
  | "keertan"
  | "theme"
  | "general";

export type FeedbackVerdict =
  | "correct"
  | "partly-correct"
  | "wrong"
  | "no-match"
  | "not-relevant"
  | "missing";

export interface FeedbackCandidate {
  textUnitId: string;
  lineId: string | null;
  title: string;
  gurmukhi: string;
  transliteration: string;
  score: number | null;
}

export interface FeedbackRecord {
  schemaVersion: 1;
  id: string;
  createdAt: string;
  appVersion: string;
  platform: string;
  kind: FeedbackKind;
  verdict: FeedbackVerdict;
  query: string;
  correctedQuery: string;
  voiceAlternatives: string[];
  audioSource?: "nearby-audio" | "same-device-speaker";
  filters?: SearchFilters;
  candidateResults: FeedbackCandidate[];
  selectedResult: FeedbackCandidate | null;
  comment: string;
}

export const defaultPreferences: ReaderPreferences = {
  showTransliteration: true,
  transliterationStyle: "banidb",
  translationSource: "tggsp",
  showProviderLayers: true,
  showWordAnalysis: false,
  tggspLanguage: "english",
  theme: "paper",
  accent: "indigo",
  textScale: 1,
  transliterationScale: 1,
  interpretationScale: 1,
  lineSpacing: 1.7,
  wordMode: false,
  readerMode: "reading",
  providerLayerVisibility: {
    reference_gurmukhi: false,
    transliteration: true,
    literal_translation_pa: false,
    literal_translation_en: true,
    interpretive_transcreation_pa: false,
    interpretive_transcreation_en: true,
    commentary_pa: false,
    commentary_en: false,
    poetical_dimension_pa: false,
    poetical_dimension_en: false,
  },
  gurmukhiColor: "#18231f",
  latinColor: "#52635c",
  backgroundColor: "#fbf7ed",
  gurmukhiWeight: "normal",
  homeOrder: ["search", "banis", "ang", "dictionary", "recent", "explore"],
  hiddenHomeModules: [],
  onboardingComplete: false,
  showExperimentalFeatures: true,
  baniOrderVersion: 0,
  filterViews: {
    search: {
      current: defaultSearchFilters,
      defaultValue: defaultSearchFilters,
    },
    browse: {
      current: defaultBrowseFilters,
      defaultValue: defaultBrowseFilters,
    },
  },
  seenGuideTips: [],
  look: "paper",
  showGurmukhi: true,
  showMeaning: true,
  autoScrollSpeed: 14,
  keepAwake: true,
};

export const defaultPersonalData: PersonalData = {
  bookmarks: [],
  notes: {},
  savedTerms: [],
  readingPosition: null,
  collections: [],
  history: [],
  searchHistory: [],
  savedSearches: [],
  lastAngBySource: {},
  keertanTests: [],
  feedbackRecords: [],
  myBaniIds: [],
  heard: [],
  place: null,
};

export function usePersistentState<T>(
  key: string,
  initial: T,
): [T, (next: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readValue(key, initial));
  const [nativeReady, setNativeReady] = useState(!personalStoreSupported());

  useEffect(() => {
    if (!personalStoreSupported()) return;
    let active = true;
    void readPersonalState<T>(key)
      .then((stored) => {
        if (!active) return;
        if (stored) setValue((current) => mergeValue(current, stored));
        else void writePersonalState(key, readValue(key, initial));
        setNativeReady(true);
      })
      .catch(() => setNativeReady(true));
    return () => {
      active = false;
    };
  }, [initial, key]);

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* The application remains usable when private storage is unavailable. */
    }
    if (nativeReady) void writePersonalState(key, value);
  }, [key, nativeReady, value]);

  const update = useCallback((next: T | ((current: T) => T)) => {
    setValue((current) =>
      typeof next === "function" ? (next as (current: T) => T)(current) : next,
    );
  }, []);

  return [value, update];
}

function mergeValue<T>(fallback: T, stored: T): T {
  if (
    fallback &&
    stored &&
    typeof fallback === "object" &&
    typeof stored === "object" &&
    !Array.isArray(fallback)
  ) {
    return { ...fallback, ...stored };
  }
  return stored;
}

function readValue<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored ? { ...fallback, ...JSON.parse(stored) } : fallback;
  } catch {
    return fallback;
  }
}

export function toggleValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}
