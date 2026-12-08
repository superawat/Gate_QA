import { extractEmbeddedOptions } from "../utils/stripEmbeddedOptions";
import { buildTrackYearSetKey, formatTrackYearSetLabel, parseTrackYearSetKey } from "../utils/examTrack";
import { readBranchPreferences } from "../utils/branchPreference";
import type {
  AnswerRecord,
  QuestionRow,
  StructuredTags,
  SubjectOption,
  SubtopicOption,
  YearSetOption,
} from "../types";

export const UGCNET_SUBJECTS: SubjectOption[] = [
  { slug: "algorithms", label: "Algorithms" },
  { slug: "prog-ds", label: "Programming & Data Structures" },
  { slug: "prog-c", label: "C Programming" },
  { slug: "oop-programming", label: "OOP & Java" },
  { slug: "toc", label: "Theory of Computation" },
  { slug: "compiler", label: "Compiler Design" },
  { slug: "coa", label: "CO & Architecture" },
  { slug: "digital-logic", label: "Digital Logic" },
  { slug: "discrete-math", label: "Discrete Structures & Optimization" },
  { slug: "engg-math", label: "Engineering & Numerical Math" },
  { slug: "dbms", label: "Databases & Data Mining" },
  { slug: "os", label: "Operating Systems & Distributed" },
  { slug: "cn", label: "Computer Networks" },
  { slug: "software-engineering", label: "Software Engineering" },
  { slug: "artificial-intelligence", label: "Artificial Intelligence" },
  { slug: "computer-graphics", label: "Computer Graphics & Multimedia" },
  { slug: "web-technologies", label: "Web Technologies & Cloud" },
  { slug: "other", label: "Specialized CS & Others" },
  { slug: "paper-1", label: "Paper 1: Teaching & Research Aptitude" },
];

const SUBJECT_ALIASES: Record<string, string> = {
  "algorithms": "algorithms",
  "prog-ds": "prog-ds",
  "programming-and-data-structures": "prog-ds",
  "prog-c": "prog-c",
  "c-programming": "prog-c",
  "oop-programming": "oop-programming",
  "oop-and-java": "oop-programming",
  "java": "oop-programming",
  "toc": "toc",
  "theory-of-computation": "toc",
  "compiler": "compiler",
  "compiler-design": "compiler",
  "coa": "coa",
  "co-and-architecture": "coa",
  "computer-peripherals": "coa",
  "digital-logic": "digital-logic",
  "discrete-math": "discrete-math",
  "discrete-structures-and-optimization": "discrete-math",
  "optimization": "discrete-math",
  "geometry": "discrete-math",
  "engg-math": "engg-math",
  "engineering-and-numerical-math": "engg-math",
  "numerical-methods": "engg-math",
  "dbms": "dbms",
  "databases-and-data-mining": "dbms",
  "data-mining": "dbms",
  "big-data": "dbms",
  "os": "os",
  "operating-systems-and-distributed": "os",
  "distributed-computing": "os",
  "cn": "cn",
  "computer-networks": "cn",
  "software-engineering": "software-engineering",
  "artificial-intelligence": "artificial-intelligence",
  "computer-graphics": "computer-graphics",
  "computer-graphics-and-multimedia": "computer-graphics",
  "digital-image-processing": "computer-graphics",
  "digital-signal-processing": "computer-graphics",
  "web-technologies": "web-technologies",
  "web-technologies-and-cloud": "web-technologies",
  "cloud-computing": "web-technologies",
  "other": "other",
  "specialized-cs-and-others": "other",
  "paper-1": "paper-1",
  "paper1": "paper-1",
};

const SUBJECT_LABELS = new Map(UGCNET_SUBJECTS.map((subject) => [subject.slug, subject.label]));
export const UGCNET_FILTER_SUBJECT_PREFIX = "ugcnet:";
const TYPE_TOKENS = new Set(["MCQ", "MSQ", "NAT", "MTA"]);

const MONTH_RANK: Record<string, number> = {
  dec: 12,
  nov: 11,
  oct: 10,
  sep: 9,
  aug: 8,
  july: 7,
  jul: 7,
  june: 6,
  jun: 6,
  may: 5,
  apr: 4,
  mar: 3,
  feb: 2,
  jan: 1,
  unknown: 0,
};

const baseUrl = () => (
  import.meta.env.BASE_URL.endsWith("/")
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`
);

const clean = (value: unknown) => String(value ?? "").trim();

const normalizeSubjectSlug = (value = "") => {
  const raw = clean(value)
    .replace(/^ugcnet:/i, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return SUBJECT_ALIASES[raw] || null;
};

const normalizeType = (value = "") => {
  const token = clean(value).toUpperCase();
  return TYPE_TOKENS.has(token) ? token : "MCQ";
};

const formatSubtopicLabel = (subtopic = "") => {
  const text = clean(subtopic).replace(/^ugcnet:/i, "").replace(/[-_]+/g, " ");
  return text.replace(/\b\w/g, (char) => char.toUpperCase());
};

const normalizeOptions = (row: any = {}) => {
  if (Array.isArray(row.options) && row.options.length > 0) {
    return row.options.map((option: any) => ({
      label: clean(option?.label).toUpperCase(),
      text: clean(option?.text || option?.html),
      html: clean(option?.html || option?.text),
    }));
  }
  return extractEmbeddedOptions(clean(row.question || row.questionHtml)).map((option: any) => ({
    label: clean(option?.label).toUpperCase(),
    text: clean(option?.text || option?.html),
    html: clean(option?.html || option?.text),
  }));
};

const normalizeAnswer = (record: any, question: QuestionRow): AnswerRecord | null => {
  if (!record || typeof record !== "object" || record.answer == null) {
    return null;
  }
  const type = normalizeType(record.type || question.type || "MCQ");
  return {
    answer_uid: clean(record.answer_uid || question.question_uid),
    question_uid: question.question_uid,
    type,
    answer: record.answer,
    tolerance: record.tolerance || null,
    source: record.source ? { kind: String(record.source) } : { kind: "official_ugcnet_key" },
  };
};

const normalizeRow = (
  row: any,
  answerRecords: Record<string, any>,
  isDetailHydrated = false
): QuestionRow => {
  const questionUid = clean(row.question_uid);
  const year = Number(row.origin_year || row.year || 0);
  const month = clean(row.origin_month || "unknown").toLowerCase() || "unknown";
  const partNum = Number(row.paper_part ?? 0);
  const paperTrack = clean(row.paper_track || "cs").toLowerCase();
  const subjectSlug =
    paperTrack === "general"
      ? "paper-1"
      : (normalizeSubjectSlug(row.subjectSlug || row.subject) || "other");
  const subjectLabel = SUBJECT_LABELS.get(subjectSlug) || "Specialized CS & Others";

  const answerRec = answerRecords[questionUid] || null;
  const scorable = Boolean(answerRec && answerRec.answer != null && row.answer_status !== "needs_stem_repair");
  const type = scorable ? normalizeType(answerRec?.type || row.type || "MCQ") : (row.type ? normalizeType(row.type) : "MCQ");

  const rawQuestionHtml = clean(row.question || row.questionHtml);
  const normalizedOpts = isDetailHydrated ? normalizeOptions(row) : [];

  let questionHtml = rawQuestionHtml;
  if (isDetailHydrated) {
    const hasEmbeddedOptions = /<ol\b[^>]*(?:class=["'][^"']*(?:qa-options|question-options)|style=["'][^"']*(?:upper-alpha|lower-alpha)|type=["'][Aa]["']|data-option-label)/i.test(rawQuestionHtml)
      || extractEmbeddedOptions(rawQuestionHtml).length >= 2;
    if (!hasEmbeddedOptions && normalizedOpts.length > 0) {
      const validOpts = normalizedOpts.filter((opt: any) => clean(opt?.html || opt?.text));
      if (validOpts.length > 0) {
        const optionsHtml = `<ol class="question-options" style="list-style-type: upper-alpha; margin-top: 1rem; padding-left: 1.75rem;">${validOpts
          .map((opt: any) => `<li style="margin: 0.4rem 0; padding-left: 0.35rem;">${clean(opt?.html || opt?.text || "")}</li>`)
          .join("")}</ol>`;
        questionHtml = questionHtml ? `${questionHtml}<br><br>${optionsHtml}` : optionsHtml;
      }
    }
  }

  const marks = Number(row.marks ?? 2);
  const negativeMarks = Number(row.negativeMarks ?? 0);
  const normalizedAnswer = scorable
    ? normalizeAnswer(answerRec, { question_uid: questionUid, type } as QuestionRow)
    : null;

  const yearSetIdentity = buildTrackYearSetKey("ugcnet", year, partNum, false, month as any, partNum as any) || `ugcnet:${year}-unknown:p0`;
  const yearSetLabel = formatTrackYearSetLabel(yearSetIdentity);

  const rawSubtopic = clean(row.subtopic);
  const subtopicSlug = rawSubtopic
    ? `ugcnet:${rawSubtopic.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
    : null;
  const subtopics: SubtopicOption[] = subtopicSlug
    ? [{ slug: subtopicSlug, label: formatSubtopicLabel(rawSubtopic) }]
    : [];

  return {
    ...row,
    question_uid: questionUid,
    track: "ugcnet",
    uid: questionUid,
    id: questionUid,
    title: clean(row.title) || `${yearSetLabel} | Question ${row.question_number ?? ""}`.trim(),
    question: questionHtml,
    preview: clean(row.preview || rawQuestionHtml.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")).slice(0, 220),
    subject: subjectLabel,
    subjectSlug,
    subjectLabel,
    type,
    marks,
    negativeMarks,
    scorable,
    paper_track: paperTrack,
    paper_part: partNum,
    origin_month: month,
    normalizedOptions: normalizedOpts,
    options: isDetailHydrated ? (row.options || normalizedOpts) : [],
    answerMeta: normalizedAnswer,
    answer_meta: normalizedAnswer,
    exam: {
      paper: "UGC NET CSE",
      track: "ugcnet",
      year,
      month,
      part: partNum,
      set: partNum,
      yearSetKey: yearSetIdentity,
      yearSetIdentity,
      yearSetLabel,
      label: yearSetLabel,
      exam_uid: clean(row.exam_uid) || questionUid,
    },
    year,
    yearSetKey: yearSetIdentity,
    yearSetIdentity,
    yearSetLabel,
    subtopics,
    tags: Array.from(new Set([
      ...(Array.isArray(row.tags) ? row.tags : []),
      "ugcnet",
      "ugcnet-cse",
      `ugcnet-${year}`,
      subjectSlug,
    ])),
    searchText: clean(row.searchText || `${row.title} ${subjectLabel} ${rawSubtopic} ${row.preview || questionHtml}`).toLowerCase(),
    detailShardKey: clean(row.detailShardKey) || `${year}-${month}-p${partNum}`,
  };
};

export class UgcnetQuestionService {
  static questions: QuestionRow[] = [];
  static manifest: any = null;
  static loaded = false;
  static loading: Promise<void> | null = null;
  static loadError = "";
  static answersByQuestionUid: Record<string, any> = {};
  static questionsByUid = new Map<string, QuestionRow>();
  static questionsByYearSet = new Map<string, QuestionRow[]>();
  static detailCache = new Map<string, QuestionRow>();
  static detailShardPromises = new Map<string, Promise<void>>();
  static structuredTagsCache = new Map<string, StructuredTags>();

  static slugifyToken(value = "") {
    return clean(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  static normalizeSubjectSlug(value = "") {
    return normalizeSubjectSlug(value);
  }

  static getSubjectLabelBySlug(slug = "") {
    return SUBJECT_LABELS.get(normalizeSubjectSlug(slug) || slug) || "Specialized CS & Others";
  }

  static getSubjectSlugByLabel(label = "") {
    return normalizeSubjectSlug(label) || "other";
  }

  static normalizeTypeToken(value = "") {
    return normalizeType(value).toLowerCase();
  }

  static getNormalizedOptions(question: any = {}) {
    return Array.isArray(question.normalizedOptions) && question.normalizedOptions.length
      ? question.normalizedOptions
      : normalizeOptions(question);
  }

  static getAnswerForQuestion(question: any = {}): AnswerRecord | null {
    const uid = clean(question.question_uid || question.uid || question.id);
    if (!uid) return null;
    const record = this.answersByQuestionUid[uid] || null;
    if (!record || record.answer == null) {
      return null;
    }
    return normalizeAnswer(record, question as QuestionRow);
  }

  static getStorageKeyForQuestion(question: any = {}) {
    return clean(question.question_uid || question.uid || question.id) || null;
  }

  static getQuestionByUid(uid = ""): QuestionRow | null {
    const cleanUid = clean(uid);
    if (!cleanUid) return null;
    return this.detailCache.get(cleanUid) || this.questionsByUid.get(cleanUid) || null;
  }

  static getQuestionsByYearSet(yearSetKey = "") {
    const cleanKey = clean(yearSetKey).toLowerCase();
    if (!cleanKey) return [];
    return this.questionsByYearSet.get(cleanKey) || [];
  }

  static async init() {
    if (this.loaded) return;
    if (this.loading) return this.loading;

    this.loading = (async () => {
      const root = baseUrl();
      const [manifestRes, indexRes, answersRes] = await Promise.all([
        fetch(`${root}data/ugcnet/manifest.json`, { cache: "no-cache" }),
        fetch(`${root}data/ugcnet/search-index.json`, { cache: "no-cache" }),
        fetch(`${root}data/ugcnet/answers-ugcnet.json`, { cache: "no-cache" }),
      ]);
      if (!manifestRes.ok || !indexRes.ok || !answersRes.ok) {
        throw new Error("Failed to load UGC NET CS question index.");
      }

      const [manifestPayload, indexPayload, answerPayload] = await Promise.all([
        manifestRes.json(),
        indexRes.json(),
        answersRes.json(),
      ]);

      // Discard if CSE was deselected mid-flight (unless cold-loading a standalone /question/ugcnet: route)
      if (typeof window !== "undefined") {
        const isStandaloneRoute =
          window.location.pathname.includes("/question/ugcnet:") ||
          window.location.hash.includes("/question/ugcnet:");
        if (!isStandaloneRoute) {
          const prefs = readBranchPreferences();
          if (prefs.selectedBranches.length > 0 && !prefs.selectedBranches.includes("cse")) {
            return;
          }
        }
      }

      const rows = Array.isArray(indexPayload?.questions)
        ? indexPayload.questions
        : (Array.isArray(indexPayload) ? indexPayload : []);
      if (rows.length === 0) {
        throw new Error("UGC NET question index is empty or invalid.");
      }

      this.manifest = manifestPayload;
      this.answersByQuestionUid = answerPayload?.records_by_question_uid || {};
      this.questions = rows.map((row: any) => normalizeRow(row, this.answersByQuestionUid, false));
      this.questionsByUid = new Map(this.questions.map((question) => [question.question_uid, question]));

      const byYearSet = new Map<string, QuestionRow[]>();
      this.questions.forEach((q: any) => {
        const key = String(q.yearSetKey || "").toLowerCase();
        if (!key) return;
        if (!byYearSet.has(key)) byYearSet.set(key, []);
        byYearSet.get(key)!.push(q);
      });
      this.questionsByYearSet = byYearSet;

      this.structuredTagsCache.clear();
      this.loaded = true;
      this.loadError = "";
    })()
      .catch((error) => {
        this.loaded = false;
        this.loadError = error.message || "Unable to load UGC NET questions.";
        throw error;
      })
      .finally(() => {
        this.loading = null;
      });

    return this.loading;
  }

  static async ensureQuestionDetail(questionOrUid: any = null): Promise<QuestionRow | null> {
    const uid = typeof questionOrUid === "string"
      ? clean(questionOrUid)
      : clean(questionOrUid?.question_uid || questionOrUid?.uid || questionOrUid?.id);
    if (!uid) return null;

    if (this.detailCache.has(uid)) {
      return this.detailCache.get(uid) || null;
    }

    if (!this.loaded) {
      await this.init();
    }

    const indexed = this.questionsByUid.get(uid) || (typeof questionOrUid === "object" ? questionOrUid : null);
    const shardKey = clean(indexed?.detailShardKey);
    if (!shardKey) {
      return indexed || null;
    }

    if (!this.detailShardPromises.has(shardKey)) {
      const root = baseUrl();
      const loadPromise = fetch(`${root}data/ugcnet/papers/${shardKey}.json`, { cache: "no-cache" })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`Failed to load UGC NET paper shard ${shardKey}`);
          }
          const payload = await res.json();
          const shardQuestions = Array.isArray(payload?.questions) ? payload.questions : [];
          for (const rawQ of shardQuestions) {
            const hydrated = normalizeRow(rawQ, this.answersByQuestionUid, true);
            this.detailCache.set(hydrated.question_uid, hydrated);
          }
        })
        .catch((err) => {
          this.detailShardPromises.delete(shardKey);
          throw err;
        });
      this.detailShardPromises.set(shardKey, loadPromise);
    }

    await this.detailShardPromises.get(shardKey);
    return this.detailCache.get(uid) || indexed || null;
  }

  static getStructuredTags(options: { includePaper1?: boolean } = {}): StructuredTags {
    const includePaper1 = Boolean(options?.includePaper1);
    const cacheKey = includePaper1 ? "with-paper1" : "cs-only";
    if (this.structuredTagsCache.has(cacheKey)) {
      return this.structuredTagsCache.get(cacheKey)!;
    }

    const pool = includePaper1
      ? this.questions
      : this.questions.filter((q) => q.paper_track !== "general" && q.subjectSlug !== "paper-1");

    const subjects = UGCNET_SUBJECTS
      .filter((subject) => includePaper1 || subject.slug !== "paper-1")
      .map((subject) => ({
        ...subject,
        slug: `${UGCNET_FILTER_SUBJECT_PREFIX}${subject.slug}`,
        count: pool.filter((question) => question.subjectSlug === subject.slug).length,
      }))
      .filter((subject) => subject.count > 0);

    const yearSetCounts = new Map<string, number>();
    pool.forEach((q: any) => {
      const key = String(q.yearSetKey || "").toLowerCase();
      if (!key) return;
      yearSetCounts.set(key, (yearSetCounts.get(key) || 0) + 1);
    });

    const yearSets: YearSetOption[] = Array.from(yearSetCounts.entries())
      .map(([key, count]) => {
        const parsed = parseTrackYearSetKey(key);
        const year = parsed?.year || 0;
        const month = parsed?.month || "unknown";
        const part = parsed?.part || 0;
        return {
          key,
          legacyKey: key,
          yearSetIdentity: key,
          year,
          month,
          part,
          set: part,
          label: formatTrackYearSetLabel(key),
          count,
          track: "ugcnet",
        } as YearSetOption;
      })
      .sort((a: any, b: any) => {
        if ((b.year || 0) !== (a.year || 0)) return (b.year || 0) - (a.year || 0);
        const mrDiff = (MONTH_RANK[b.month || "unknown"] || 0) - (MONTH_RANK[a.month || "unknown"] || 0);
        if (mrDiff !== 0) return mrDiff;
        return (b.part || 0) - (a.part || 0);
      });

    const structuredSubtopics: Record<string, SubtopicOption[]> = {};
    subjects.forEach((subject) => {
      const rawSubjectSlug = subject.slug.replace(/^ugcnet:/, "");
      const subjectQuestions = pool.filter((q) => q.subjectSlug === rawSubjectSlug);
      const subtopicMap = new Map<string, SubtopicOption>();

      subjectQuestions.forEach((q) => {
        (q.subtopics || []).forEach((st: any) => {
          if (st?.slug && !subtopicMap.has(st.slug)) {
            subtopicMap.set(st.slug, {
              slug: st.slug,
              label: st.label || formatSubtopicLabel(st.slug),
            });
          }
        });
      });

      structuredSubtopics[subject.slug] = Array.from(subtopicMap.values()).sort((a, b) =>
        a.label.localeCompare(b.label)
      );
    });

    const years = yearSets.map((entry) => Number(entry.year)).filter((y) => y > 0);
    const result: StructuredTags = {
      yearSets,
      years: yearSets.map((entry) => entry.key),
      subjects,
      topics: subjects.map((subject) => subject.slug),
      structuredSubtopics,
      structuredTopics: Object.fromEntries(subjects.map((subject) => [subject.label, []])),
      questionTypes: ["MCQ", "MTA"],
      minYear: years.length > 0 ? Math.min(...years) : 2004,
      maxYear: years.length > 0 ? Math.max(...years) : 2026,
      hideYearFilters: false,
    };

    this.structuredTagsCache.set(cacheKey, result);
    return result;
  }

  static clearBranch() {
    this.reset();
  }

  static reset() {
    this.questions = [];
    this.manifest = null;
    this.loaded = false;
    this.loading = null;
    this.loadError = "";
    this.answersByQuestionUid = {};
    this.questionsByUid = new Map();
    this.questionsByYearSet = new Map();
    this.detailCache = new Map();
    this.detailShardPromises = new Map();
    this.structuredTagsCache = new Map();
  }
}

export default UgcnetQuestionService;

