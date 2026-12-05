export type QuestionUid = string;

export type KnownQuestionType =
  | "MCQ"
  | "MSQ"
  | "NAT"
  | "MULTI_NAT"
  | "MULTI_BLANK_NAT"
  | "SUBJECTIVE"
  | "AMBIGUOUS"
  | "MARKS_TO_ALL"
  | "MTA"
  | "UNSUPPORTED";

export type QuestionType = KnownQuestionType | (string & {});

export type OptionLabel = "A" | "B" | "C" | "D" | "E" | (string & {});

export type AnswerValue = OptionLabel | OptionLabel[] | number | number[] | (number | string)[] | string | null;

export type AnswerTolerance =
  | {
      abs?: number;
      lower?: number;
      upper?: number;
      [key: string]: unknown;
    }
  | Array<{
      abs?: number;
      lower?: number;
      upper?: number;
      [key: string]: unknown;
    }>
  | null;

export type AnswerSource =
  | string
  | {
      kind?: string;
      question_uid?: QuestionUid;
      [key: string]: unknown;
    };

export interface AnswerRecord {
  answer_uid?: string;
  question_uid?: QuestionUid;
  type: QuestionType;
  answer: AnswerValue;
  tolerance?: AnswerTolerance;
  source?: AnswerSource | null;
  labels?: string[];
  blank_labels?: string[];
  [key: string]: unknown;
}

export type AnswerRecordMap = Record<QuestionUid, AnswerRecord>;

export interface QuestionOption {
  label?: OptionLabel;
  value?: string;
  text?: string;
  html?: string;
  image?: string;
  [key: string]: unknown;
}

export interface QuestionExamMeta {
  track?: 'cse' | 'da' | 'it' | 'isro' | null;
  year?: number | null;
  set?: number | null;
  yearSetKey?: string | null;
  yearSetIdentity?: string | null;
  yearSetLabel?: string | null;
  exam_uid?: string | null;
  paper?: string | null;
  label?: string | null;
  [key: string]: unknown;
}

export interface QuestionSubtopic {
  slug: string;
  label: string;
  count?: number;
  [key: string]: unknown;
}

export interface TaxonomyPath {
  subjectSlug: string;
  subjectLabel?: string;
  topicSlug?: string;
  topicLabel?: string;
  subtopicSlug?: string;
  subtopicLabel?: string;
  [key: string]: unknown;
}

export interface QuestionTaxonomy {
  primary: TaxonomyPath;
  secondary?: TaxonomyPath[];
  conceptTags?: string[];
  [key: string]: unknown;
}

export interface QuestionRow {
  question_uid: QuestionUid;
  uid?: QuestionUid;
  id?: string;
  title?: string;
  question?: string;
  questionHtml?: string;
  preview?: string;
  subject?: string;
  subjectSlug?: string;
  subjectLabel?: string;
  topicSlug?: string;
  topicLabel?: string;
  type?: QuestionType;
  options?: Array<QuestionOption | string>;
  normalizedOptions?: QuestionOption[];
  answerMeta?: AnswerRecord;
  exam?: QuestionExamMeta;
  track?: 'cse' | 'da' | 'it' | 'isro' | 'ec' | 'ee' | 'me' | 'ce' | null;
  yearSetKey?: string | null;
  yearSetIdentity?: string | null;
  yearSetLabel?: string | null;
  legacy_uid?: string | null;
  group_key?: string;
  alias_uids?: string[];
  alias_streams?: Record<string, 'standard' | 'da' | 'both'>;
  source_track?: string;
  source_tracks?: string[];
  source_papers?: Array<{
    track: string;
    year: number;
    set: number | null;
    yearSetIdentity: string;
    uid: string;
    number: number;
    label: string;
  }>;
  sourceSubjectSlug?: string;
  detailSource?: 'branch-shard' | 'da-shard' | 'cse-shard';
  number?: number;
  _isGaOverlay?: boolean;
  subtopics?: QuestionSubtopic[];
  taxonomy?: QuestionTaxonomy;
  tags?: string[];
  link?: string;
  canonicalExamUid?: string;
  rawExamUid?: string;
  malformed?: boolean;
  canonical?: any;
  detailShardKey?: string;
  _detailShard?: string;
  [key: string]: unknown;
}

export interface QuestionSearchIndexRow {
  question_uid: QuestionUid;
  title: string;
  subjectSlug?: string;
  subjectLabel?: string;
  track?: 'cse' | 'da' | 'it' | 'isro' | null;
  year?: number | null;
  set?: number | null;
  yearSetKey?: string;
  yearSetIdentity?: string;
  yearSetLabel?: string;
  detailShardKey?: string;
  exam_uid?: string;
  id_str?: string | null;
  volume?: number | null;
  type?: QuestionType;
  link?: string;
  preview?: string;
  searchText?: string;
  taxonomy?: QuestionTaxonomy;
  tags?: string[];
  [key: string]: unknown;
}

export type QuestionDetailRow = QuestionRow;

export interface AptitudeSearchIndexRow {
  u: QuestionUid;
  t: QuestionType;
  s: string;
  ss: string;
  st: string;
  sts: string;
  y?: number | null;
  x?: string;
  sh: string;
  [key: string]: unknown;
}

export interface AptitudeQuestionRow extends QuestionRow {
  subjectLabel?: string;
  subjectSlug?: string;
  subtopicLabel?: string;
  subtopicSlug?: string;
}

export interface SubjectOption {
  slug: string;
  label: string;
  count?: number;
  [key: string]: unknown;
}

export interface SubtopicOption {
  slug: string;
  label: string;
  count?: number;
  [key: string]: unknown;
}

export interface YearSetOption {
  key: string;
  year: number;
  set?: number | null;
  label: string;
  count?: number;
  track?: 'cse' | 'da' | 'it' | 'isro' | 'ec' | 'ee' | 'me' | 'ce' | string;
  legacyKey?: string;
  yearSetIdentity?: string;
  isAdditional?: boolean;
  hasItPaper?: boolean;
  paperScope?: string;
  [key: string]: unknown;
}

export type StructuredSubtopics = Record<string, SubtopicOption[]>;
export type StructuredTopics = Record<string, string[]>;

export type ProgressFilter = "all" | "solved" | "unsolved" | "bookmarked" | (string & {});
export type DifficultyFilter = "all" | "easy" | "medium" | "hard" | (string & {});

export interface FilterSelectionState {
  selectedSubjects: string[];
  selectedTopics: string[];
  selectedYears: string[];
  selectedYearSets: string[];
  selectedTypes: QuestionType[];
  selectedSubtopics: string[];
  selectedGaBranches?: string[];
  searchQuery: string;
  progressFilter: ProgressFilter;
  difficultyFilter: DifficultyFilter;
  yearRange: [number, number];
  hideSolved: boolean;
  showOnlySolved: boolean;
  showOnlyBookmarked: boolean;
  unlockDetailedSolutions?: boolean;
}

export type FilterUpdate = Partial<FilterSelectionState>;

export interface StructuredTags {
  yearSets?: YearSetOption[];
  years?: string[];
  subjects?: SubjectOption[];
  topics?: string[];
  structuredSubtopics?: StructuredSubtopics;
  structuredTopics?: StructuredTopics;
  questionTypes?: QuestionType[];
  minYear?: number;
  maxYear?: number;
  hideYearFilters?: boolean;
  [key: string]: unknown;
}

export interface FilterStateShape {
  structuredTags?: StructuredTags;
  practiceStructuredTags?: StructuredTags;
  filters?: Partial<FilterSelectionState>;
  includeCse?: boolean;
  includeDa?: boolean;
  daLoading?: boolean;
  daError?: string;
  includeIsro?: boolean;
  isroLoading?: boolean;
  isroError?: string;
  aptitudeLoading?: boolean;
  aptitudeError?: string;
  aptitudeEnabled?: boolean;
  allGateGaEnabled?: boolean;
  gaOverlayEnabled?: boolean;
  gaOverlayLoading?: boolean;
  gaOverlayError?: string;
  filteredQuestions?: QuestionRow[];
  practiceFilteredQuestions?: QuestionRow[];
  totalQuestions?: number;
  practiceTotalQuestions?: number;
  solvedCount?: number;
  progressPercentage?: number;
  allQuestions?: QuestionRow[];
  practiceQuestions?: QuestionRow[];
  [key: string]: unknown;
}

export interface FilterActionsShape {
  updateFilters: (nextFilters: FilterUpdate) => void;
  clearFilters?: () => void;
  retryGaOverlay?: () => void;
  setAllGateGaEnabled?: (value: boolean | ((prev: boolean) => boolean)) => void;
  setHideSolved?: (value: boolean) => void;
  setShowOnlySolved?: (value: boolean) => void;
  setShowOnlyBookmarked?: (value: boolean) => void;
  setUnlockDetailedSolutions?: (value: boolean) => void;
  setIncludeCse?: (value: boolean | ((prev: boolean) => boolean)) => void;
  setIncludeDa?: (value: boolean | ((prev: boolean) => boolean)) => void;
  setIncludeIsro?: (value: boolean | ((prev: boolean) => boolean)) => void;
  [key: string]: unknown;
}

export interface PracticeAttemptHistoryEntry {
  submittedAt: string;
  correct: boolean;
  durationMs?: number;
  type?: QuestionType;
  [key: string]: unknown;
}

export interface PracticeProgressRecord {
  attempts: number;
  correctAttempts: number;
  incorrectAttempts: number;
  correct: boolean;
  lastSubmittedAt: string;
  firstSubmittedAt: string;
  type?: QuestionType;
  lastInput?: unknown;
  lastDurationMs?: number;
  totalDurationMs?: number;
  timedAttemptCount?: number;
  averageDurationMs?: number;
  history?: PracticeAttemptHistoryEntry[];
  reviewLevel?: number;
  reviewIntervalDays?: number;
  reviewDueAt?: string;
  difficultyScore?: number;
  difficultyLabel?: string;
  incorrectRate?: number;
  globalDifficultyScore?: number | null;
  [key: string]: unknown;
}

export type PracticeProgressRecords = Record<QuestionUid, PracticeProgressRecord>;

export interface UserQuestionStateSnapshot {
  solvedQuestions: QuestionUid[];
  bookmarkedQuestions: QuestionUid[];
}

export interface QuestionBankManifest {
  bankVersion: string;
  generatedAt: string;
  questionCount: number;
  latestYear: number;
  yearSets: YearSetOption[];
  subjects?: SubjectOption[];
  [key: string]: unknown;
}

export interface QuestionDetailShard {
  generatedAt?: string;
  shardKey?: string;
  yearSetKey?: string;
  year?: number | null;
  questions: QuestionDetailRow[];
  [key: string]: unknown;
}

export interface AptitudeSearchIndex {
  version: number | string;
  questionCount: number;
  shardCount: number;
  subjects: SubjectOption[];
  questions: AptitudeSearchIndexRow[];
  [key: string]: unknown;
}

export interface AnswerRegistryPayload {
  version?: string;
  generated_at?: string;
  stats?: Record<string, number | string | null>;
  records_by_question_uid?: AnswerRecordMap;
  records_by_uid?: Record<string, AnswerRecord>;
  records_by_exam_uid?: Record<string, AnswerRecord>;
  question_uids?: QuestionUid[];
  [key: string]: unknown;
}
