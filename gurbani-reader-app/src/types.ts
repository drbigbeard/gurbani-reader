export type Screen =
  | "home"
  | "read"
  | "sabad"
  | "bani"
  | "search"
  | "word"
  | "browse"
  | "contributor"
  | "raag"
  | "tggsp"
  | "glossary"
  | "saved"
  | "feedback"
  | "help"
  | "settings"
  | "sources";
export type SearchMode = "auto" | "theme";

export interface SearchFilters {
  /** Multi-select facets. Empty means no restriction for that facet. */
  sourceWorkIds: string[];
  raags: string[];
  contributorIds: string[];
  resultTypes: SearchResultType[];
  tggspCoverages: Array<"any" | "translation" | "word-analysis" | "extended">;
  /** Legacy scalar fields are retained so v0.15/v0.16 histories still import. */
  sourceWorkId: "all" | string;
  raag: string;
  contributorId: string;
  tggspOnly: boolean;
  tggspCoverage?: "" | "any" | "translation" | "word-analysis" | "extended";
  providerContentTypes: string[];
}

export interface BrowseFilterState {
  baniCollections: Array<"nitnem" | "vaaran" | "life">;
  baniAvailability: Array<"tggsp">;
  baniPersonal: Array<"saved">;
  baniSort: "common" | "name" | "count";
  contributorTypes: Array<"guru" | "bhagat" | "bhatt" | "other">;
  contributorSort: "name" | "count";
  raagGroups: Array<"principal" | "other">;
  raagSort: "scripture" | "name" | "count";
  wordLetters: string[];
  wordSort: "count" | "name";
}

export interface CanonicalLine {
  id: string;
  sourceWorkId: string;
  textUnitId: string;
  order: number;
  ang: number;
  gurmukhi: string;
  transliteration: string;
  bdbTranslation?: string;
  contributorId: string;
  contributorName?: string;
  providerLayers?: ProviderLayer[];
  raagId?: string;
  raag?: string;
  tggspTranslation?: string;
  tggspTransliteration?: string;
  tggspTranslationPa?: string;
  tggspTranslationScope?: "line" | "passage" | "none";
  tggspCollectionCode?: string;
  tggspPassageId?: string;
  tggspPassageMemberCount?: number;
  tggspPassageAnchorId?: string;
  /** Set when the Panjabi shown on this line is the translation of the whole passage. */
  tggspTranslationPaScope?: "line" | "passage";
  /** True when the passage has Panjabi that is shown on its last line, not on this one. */
  tggspPassagePaElsewhere?: boolean;
  /** This line shares one English sentence with the lines after it; the sentence is shown on that line. */
  tggspCoveredByLineId?: string;
  /** Name shown beside the translation. Text from the owner layer carries its own label. */
  tggspLabel?: string;
  tggspTerms?: TggspLineTerm[];
}

export interface TggspLineTerm {
  id: string;
  headword: string;
  transliteration: string;
  meaningEn: string;
  grammarEn: string;
  etymologyEn: string;
  meaningPa: string;
  grammarPa: string;
  etymologyPa: string;
}

export interface ProviderLayer {
  id: string;
  contentType: string;
  content: string;
  attributionLabel: string;
  mappingStatus: string;
  /** Commentary and poetical dimension: the first line of the Shabad this passage is about, from the Project's own sections. */
  anchorLineId?: string;
}

export interface TextUnitSummary {
  id: string;
  sourceWorkId: string;
  title: string;
  contributorId: string;
  contributorName: string;
  firstAng: number;
  lastAng: number;
  lineCount: number;
  preview: string;
  transliteration: string;
  raag: string;
  tggspAvailable?: boolean;
  /** The first ordinary line of Gurbani; null when the unit holds only headings. */
  openingLineId?: string | null;
  /** True when `preview` is a heading shown for want of an opening line (never a title of record). */
  previewIsHeading?: boolean;
  /** The first Rahao verse: its line ids and their text, in order. Empty when there is none. */
  rahaoLineIds?: string[];
  rahao?: string[];
}

export interface ShabadView extends TextUnitSummary {
  lines: CanonicalLine[];
  providerLayers: ProviderLayer[];
}

export type SearchResultType = "sabad" | "translation" | "glossary" | "theme";

export interface CorpusSearchResult {
  id: string;
  resultType: SearchResultType;
  textUnitId: string | null;
  sourceWorkId: string | null;
  title: string;
  subtitle: string;
  gurmukhi: string;
  transliteration: string;
  english: string;
  ang: number | null;
  contributorName: string;
  lineId: string | null;
  matchKind: "text" | "phonetic" | "first-letters" | "analysis" | "theme";
  providerContentTypes?: string[];
  searchScore?: number;
  /** 0 the exact line, 1 a Rahao or opening line, 2 a line of a Nitnem Bani, 3 any other. */
  matchTier?: number;
  /** Other places where the very same words occur, in rank order. */
  places?: Array<{ gurmukhi: string; lineId: string; textUnitId: string; sourceWorkId: string; ang: number; contributorName: string }>;
}

export interface CorpusSearchResponse {
  query: string;
  mode: "gurmukhi" | "latin" | "english" | "first-letters" | "theme";
  results: CorpusSearchResult[];
  candidateForms: SearchCandidate[];
  /** Gurbani results found in all, before the list was shortened to the number asked for. */
  total?: number;
  /** True when the database query itself reached its ceiling, so `total` is a lower bound. */
  cutOff?: boolean;
  englishTotal?: number;
  /** English meaning leads the list: the typing is plainly English. */
  englishFirst?: boolean;
  /** Only short words were typed and English holds them; searched when asked for. */
  englishHeld?: boolean;
  englishWords?: string[];
}

export interface ConcordancePage {
  total: number;
  offset: number;
  limit: number;
  matches: CanonicalLine[];
}

export interface ProviderCoverage {
  totalLayers: number;
  mappedLayers: number;
  unmappedLayers: number;
  mappedTextUnits: number;
  unmappedGroups: number;
}

export interface ProviderAnalysis {
  id: string;
  title: string;
  mappingStatus: string;
  layers: ProviderLayer[];
}

export interface RelatedForm {
  form: string;
  relationType: string;
  provider: string;
}

export interface RaagSummary {
  id: string;
  name: string;
  unitCount: number;
  lineCount: number;
}

export interface RaagContributorSummary {
  id: string;
  name: string;
  unitCount: number;
}

export interface BaniSummary {
  id: string;
  token: string;
  sourceWorkId: string;
  gurmukhi: string;
  transliteration: string;
  verseCount: number;
  attributionLabel: string;
  tggspAvailable?: boolean;
  tggspTranslatedLines?: number;
}

export interface BaniLine {
  /** Set on a row shown here from another Bani (the ending of Chaupai Sahib): where it is stored. */
  sharedFrom?: { token: string; order: number };
  id: string;
  sourceWorkId: string;
  textUnitId: string;
  order: number;
  ang: number;
  headerLevel: number;
  paragraphNumber: number | null;
  gurmukhi: string;
  transliteration: string;
  contributorId: string;
  contributorName?: string;
  tggspTranslation?: string;
  tggspTranslationScope?: "line" | "passage" | "none";
  tggspCollectionCode?: string;
  tggspTerms?: TggspLineTerm[];
}

export interface BaniSection {
  order: number;
  title: string;
  author: string;
  firstLineOrder: number;
}
export interface BaniView extends BaniSummary {
  lines: BaniLine[];
  /** Rows not shown (an added Mangal, a name line): the id of each, and the row a bookmark on it moves to. */
  moved?: Record<string, string>;
  introduction?: string;
  sections?: BaniSection[];
  collectionType?: "bani" | "composition" | "ceremonial";
}

export interface TggspCollectionSummary {
  code: string;
  titleEn: string;
  titlePa: string;
  collectionType: "composition" | "ceremonial";
  collectionOrder: number;
  sectionCount: number;
  translatedLineCount: number;
}

export interface GroupedFrequency {
  forms: Array<{ form: string; frequency: number }>;
  totalFrequency: number;
  distinctLines: number;
  distinctUnits: number;
}

export interface CorpusInfo {
  buildKind: string;
  corpusReleaseId: string;
  providerReleaseId: string;
  lineCount: number;
  occurrenceCount: number;
}

export interface SourceWorkOption {
  id: string;
  title: string;
  maxAng: number;
}

export interface RankedForm {
  form: string;
  frequency: number;
  distinctLines: number;
}
export interface FrequencyPage {
  total: number;
  offset: number;
  limit: number;
  forms: RankedForm[];
}
export interface ContributorSummary {
  id: string;
  name: string;
  type: string;
  unitCount: number;
  lineCount: number;
}
export interface GlossaryResult {
  id: string;
  headword: string;
  transliteration?: string;
  meaningEn?: string;
  grammarEn?: string;
  etymologyEn?: string;
  meaningPa?: string;
  grammarPa?: string;
  etymologyPa?: string;
  frequency?: number;
  matchKind?: "gurmukhi" | "roman" | "english-concept";
  content: string;
  provider: string;
  reviewStatus: string;
}

export interface Contributor {
  id: string;
  name: string;
  type: "guru" | "bhagat" | "bhatt" | "author";
}

export interface SearchCandidate {
  gurmukhi: string;
  transliteration: string;
  note: string;
}

export interface WordStats {
  query: string;
  verified: boolean;
  rawFrequency: number | null;
  distinctLines: number | null;
  distinctUnits: number | null;
  perTenThousand: number | null;
  matches: CanonicalLine[];
}

export interface CoverageState {
  contentType: string;
  provider: string;
  status: "available" | "not_published" | "not_available" | "alignment_review";
}

/** Where a word is counted: the whole library, one source, or one Bani. */
export interface WordScope {
  sourceWorkId?: string;
  baniId?: string;
}
export interface WordCount {
  occurrences: number;
  lines: number;
  shabads: number;
}
export interface WordLine {
  id: string;
  sourceWorkId: string;
  textUnitId: string;
  ang: number;
  gurmukhi: string;
  transliteration: string;
  raag: string;
  contributorName: string;
  english: string;
}
export interface WordMeaning {
  alternatives?: WordMeaning[];
  headword: string;
  transliteration: string;
  meaningEn: string;
  grammarEn: string;
  etymologyEn: string;
  meaningPa: string;
  grammarPa: string;
  etymologyPa: string;
  /** True when the entry was written for the very line the word was tapped in. */
  forThisLine: boolean;
  /** Set when the exact spelling has no entry and this related form's entry is shown instead. */
  relatedForm?: string;
}
export interface LineSummary {
  id: string;
  sourceWorkId: string;
  ang: number;
  raag: string;
  contributorName: string;
  english: string;
}
