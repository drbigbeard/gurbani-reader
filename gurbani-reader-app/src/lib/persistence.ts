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
  places?: Record<string, ReadingPlace>;
  noteOrigins?: Record<string, Pick<ReadingPlace,'kind'|'id'|'subtitle'>>;
  bookmarkOrigins?: Record<string, Pick<ReadingPlace,'kind'|'id'|'subtitle'>>;
  origins?: Record<string, Pick<ReadingPlace,'kind'|'id'|'subtitle'>>;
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

export function usePersistentState<T>(key: string, initial: T) {
  const native = personalStoreSupported();
  const [value, setValue] = useState<T>(() => readValue(key,initial));
  const [status, setStatus] = useState<'loading'|'ready'|'blocked'|'saving'|'failed'>(native?'loading':'ready');
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState(!native);
  const journal = key + ':pending';
  useEffect(() => {
    if (!native || loaded) return;
    let live = true;
    setStatus('loading');
    void readPersonalState<T>(key).then(stored => {
      if (!live) return;
      const pending = localStorage.getItem(journal);
      let next = stored ? mergeValue(initial, stored) : readValue(key,initial);
      if (pending) {
        const draft = JSON.parse(pending);
        if (draft && typeof draft === 'object' && !Array.isArray(draft) && pending !== JSON.stringify(stored)) {
          const recover = window.confirm('A previous save was interrupted. Recover the pending '+(key.includes('personal')?'notes and history':'reading preferences')+'? Cancel keeps the last database copy. A recovery copy will be retained.');
          localStorage.setItem(key+':recovery:'+Date.now(), recover ? JSON.stringify(next) : pending);
          if (recover) next = mergeValue(initial,draft);
        }
      }
      setValue(next);
      setLoaded(true);
    }).catch(()=>{if(live)setStatus('blocked')});
    return ()=>{live=false};
  },[key,native,initial,loaded,journal,attempt]);

  useEffect(()=>{
    if (!loaded) return;
    let live=true;
    const text=JSON.stringify(value);
    setStatus('saving');
    const persist=async()=>{
      if(native){
        // Leave the newest outstanding revision recoverable across a crash.
        try { localStorage.setItem(journal,text); }
        catch {
          // Never discard a previous uncommitted save just because the mirror is full.
          if(localStorage.getItem(journal)!==null)throw new Error('Pending save could not be updated');
        }
        await writePersonalState(key,value);
        if(!live)return;
        if(localStorage.getItem(journal)===text)localStorage.removeItem(journal);
      }
      localStorage.setItem(key,text);
      if(localStorage.getItem(key)!==text)throw new Error('Save verification failed');
      if(live)setStatus('ready');
    };
    void persist().catch(()=>{if(live)setStatus('failed')});
    return ()=>{live=false};
  },[value,loaded,attempt,key,journal,native]);
  return [value,setValue,status,()=>retry(n=>n+1)] as const;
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
