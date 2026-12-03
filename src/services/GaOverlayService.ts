import { hydrateGaOverlayRecord } from "../utils/gaOverlayHydrator";
import { isAptitudeQuestion } from "../utils/examTrack";
import { normalizeBranchQuestionUid } from "../utils/branchQuestionIdentity";
import { AnswerService } from "./AnswerService";
import { BranchQuestionService } from "./BranchQuestionService";
import { DaQuestionService } from "./DaQuestionService";
import { QuestionService } from "./QuestionService";
import type {
  AnswerRecord,
  AnswerRecordMap,
  QuestionRow,
  StructuredTags,
  SubtopicOption,
  YearSetOption,
} from "../types";

export type GaProgressStream = "standard" | "da" | "both";

export interface GaAliasTarget {
  uid: string;
  stream: GaProgressStream;
}

const baseUrl = () => (
  import.meta.env.BASE_URL.endsWith("/")
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`
);

const clean = (value: unknown) => String(value ?? "").trim();

const normalizeLookupUid = (uid: string) => {
  const key = clean(uid);
  return key.toLowerCase().startsWith("pp:") ? normalizeBranchQuestionUid(key) : key;
};

const TRACK_ORDER: Record<string, number> = {
  cse: 0,
  da: 1,
  ec: 2,
  ee: 3,
  me: 4,
  ce: 5,
};

const toAnswerRecord = (raw: any, uid: string, fallbackType = "MCQ"): AnswerRecord | undefined => {
  if (!raw || typeof raw !== "object") return undefined;
  return {
    answer_uid: raw.answer_uid || `ga:${uid}`,
    type: String(raw.type || fallbackType).trim().toUpperCase(),
    answer: raw.answer ?? null,
    tolerance: raw.tolerance ?? null,
    source: raw.source ?? { kind: "ga_overlay" },
    ...(raw.is_defective ? { is_defective: true } : {}),
    ...(raw.defective_reason ? { defective_reason: raw.defective_reason } : {}),
    ...(raw.status ? { status: raw.status } : {}),
  };
};

export class GaOverlayService {
  static loaded = false;
  static loading: Promise<QuestionRow[]> | null = null;
  static loadError = "";

  static answersLoaded = false;
  static answersLoading: Promise<AnswerRecordMap> | null = null;
  static answersLoadError = "";

  static questions: QuestionRow[] = [];
  static questionsByUid: Map<string, QuestionRow> = new Map();
  static groupByUid: Map<string, QuestionRow> = new Map();
  static answersByQuestionUid: AnswerRecordMap = {};
  static detailCache: Map<string, QuestionRow> = new Map();
  static subtopicCatalog: Array<[string, string]> = [];
  static structuredTagsCache: StructuredTags | null = null;

  static isLoaded(): boolean {
    return this.loaded;
  }

  static areAnswersLoaded(): boolean {
    return this.answersLoaded;
  }

  static getQuestions(): QuestionRow[] {
    return this.questions;
  }

  static getQuestionByUid(uid: string): QuestionRow | null {
    const key = clean(uid);
    if (!key) return null;
    const norm = normalizeLookupUid(key);
    return this.questionsByUid.get(key)
      || this.groupByUid.get(key)
      || this.questionsByUid.get(norm)
      || this.groupByUid.get(norm)
      || null;
  }

  static getGroupForUid(uid: string): QuestionRow | null {
    const key = clean(uid);
    if (!key) return null;
    return this.groupByUid.get(key) || this.groupByUid.get(normalizeLookupUid(key)) || null;
  }

  static getAliasUids(uid: string): string[] {
    const key = clean(uid);
    if (!key) return [];
    const group = this.getGroupForUid(key);
    return group?.alias_uids?.length ? [...group.alias_uids] : [key];
  }

  static getAliasTargets(uid: string): GaAliasTarget[] {
    const key = clean(uid);
    if (!key) return [];
    const group = this.getGroupForUid(key);
    if (!group) {
      return [{ uid: key, stream: key.startsWith("da:") ? "da" : "standard" }];
    }
    const aliases = group.alias_uids?.length ? group.alias_uids : [group.question_uid];
    const streamMap = group.alias_streams || {};
    return aliases.map((aliasUid) => ({
      uid: aliasUid,
      stream: streamMap[aliasUid] || (aliasUid.startsWith("da:") ? "da" : "standard"),
    }));
  }

  private static seedDaAnswers(): void {
    const daScoped: Record<string, any> = {};
    for (const [uid, record] of Object.entries(this.answersByQuestionUid)) {
      if (!record) continue;
      const group = this.groupByUid.get(uid);
      const stream = group?.alias_streams?.[uid];
      if (uid.startsWith("da:") || stream === "da" || stream === "both" || group?.source_track === "da") {
        daScoped[uid] = record;
      }
    }
    if (Object.keys(daScoped).length > 0) {
      DaQuestionService.seedAnswers(daScoped);
    }
  }

  static async init(): Promise<QuestionRow[]> {
    if (this.loaded) return this.questions;
    if (this.loading) return this.loading;

    this.loading = fetch(`${baseUrl()}data/ga/all-branches-search-index.json`, { cache: "no-cache" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load Unified GA index (${res.status}).`);
        const payload = await res.json();
        const rawQuestions = Array.isArray(payload?.questions) ? payload.questions : null;
        if (!rawQuestions) throw new Error("Unified GA search index payload is invalid.");

        const catalog: Array<[string, string]> = Array.isArray(payload.subtopicCatalog)
          ? payload.subtopicCatalog
          : [];
        const hydrated: QuestionRow[] = [];
        const byUid = new Map<string, QuestionRow>();
        const byAlias = new Map<string, QuestionRow>();

        for (const rawEntry of rawQuestions) {
          const row = hydrateGaOverlayRecord(rawEntry, catalog) as QuestionRow;
          if (!row.question_uid || isAptitudeQuestion(row) || row.question_uid.startsWith("APT-")) {
            continue;
          }
          hydrated.push(row);
          byUid.set(row.question_uid, row);
          byAlias.set(row.question_uid, row);
          if (row.legacy_uid) byAlias.set(row.legacy_uid, row);
          for (const aliasUid of row.alias_uids || []) {
            if (aliasUid) byAlias.set(aliasUid, row);
          }
          for (const paper of row.source_papers || []) {
            if (paper?.uid) byAlias.set(paper.uid, row);
          }
        }

        this.subtopicCatalog = catalog;
        this.questions = hydrated;
        this.questionsByUid = byUid;
        this.groupByUid = byAlias;
        this.structuredTagsCache = null;
        this.loaded = true;
        this.loadError = "";
        if (this.answersLoaded) this.seedDaAnswers();
        return this.questions;
      })
      .catch((error: any) => {
        this.loaded = false;
        this.loadError = error?.message || "Unable to load Unified GATE GA questions.";
        throw error;
      })
      .finally(() => {
        this.loading = null;
      });

    return this.loading;
  }

  static async ensureAnswersLoaded(): Promise<AnswerRecordMap> {
    if (this.answersLoaded) return this.answersByQuestionUid;
    if (this.answersLoading) return this.answersLoading;

    this.answersLoading = fetch(`${baseUrl()}data/ga/ga-answers-v1.json`, { cache: "no-cache" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load GA answer sidecar (${res.status}).`);
        const payload = await res.json();
        const records = payload?.records_by_question_uid;
        if (!records || typeof records !== "object") throw new Error("GA answer sidecar payload is invalid.");

        this.answersByQuestionUid = records as AnswerRecordMap;
        this.answersLoaded = true;
        this.answersLoadError = "";
        AnswerService.registerOverlayAnswers(this.answersByQuestionUid);
        this.seedDaAnswers();
        return this.answersByQuestionUid;
      })
      .catch((error: any) => {
        this.answersLoaded = false;
        this.answersLoadError = error?.message || "Unable to load GA answers.";
        throw error;
      })
      .finally(() => {
        this.answersLoading = null;
      });

    return this.answersLoading;
  }

  static getStructuredTags(): StructuredTags {
    if (this.structuredTagsCache) return this.structuredTagsCache;

    const subtopicMap = new Map<string, SubtopicOption>();
    const yearSetMap = new Map<string, YearSetOption & { _seen: Set<string> }>();
    const yearsSet = new Set<number>();
    const typeSet = new Set<string>(["MCQ", "MSQ", "NAT"]);

    for (const q of this.questions) {
      const typeUpper = clean(q.type).toUpperCase();
      if (typeUpper === "MCQ" || typeUpper === "MSQ" || typeUpper === "NAT") typeSet.add(typeUpper);

      for (const st of q.subtopics || []) {
        if (st?.slug && st?.label && !subtopicMap.has(st.slug)) {
          subtopicMap.set(st.slug, { slug: st.slug, label: st.label });
        }
      }

      const papers = q.source_papers?.length
        ? q.source_papers
        : [{ track: q.source_track || "cse", year: Number(q.year || 0), set: (q.set ?? null) as number | null, yearSetIdentity: q.yearSetIdentity || "", uid: q.question_uid, number: 1, label: q.yearSetLabel || "" }];

      for (const sp of papers) {
        const ysi = clean(sp.yearSetIdentity);
        const yNum = Number(sp.year || q.year || 0);
        if (Number.isFinite(yNum) && yNum > 0) yearsSet.add(yNum);
        if (!ysi) continue;
        let existing = yearSetMap.get(ysi);
        if (!existing) {
          const isAdd = ysi.endsWith(":additional");
          existing = {
            key: ysi,
            identity: ysi,
            yearSetIdentity: ysi,
            legacyKey: sp.track === "cse" ? (isAdd ? `${yNum}-additional` : `${yNum}-s${sp.set ?? 0}`) : sp.track === "da" ? `${yNum}-s1` : `${sp.track}-${yNum}-s${sp.set ?? 1}`,
            track: sp.track,
            year: yNum,
            set: sp.set ?? null,
            isAdditional: isAdd,
            label: isAdd ? `${yNum} Additional Questions` : sp.track === "da" ? `GATE DA ${yNum}` : sp.set ? `${yNum} Set ${sp.set}` : `${yNum}`,
            count: 0,
            _seen: new Set<string>(),
          };
          yearSetMap.set(ysi, existing);
        }
        const groupId = q.group_key || q.question_uid;
        if (!existing._seen.has(groupId)) {
          existing._seen.add(groupId);
          existing.count = (existing.count || 0) + 1;
        }
      }
    }

    const yearSets: YearSetOption[] = Array.from(yearSetMap.values())
      .map(({ _seen: _, ...opt }) => opt)
      .sort((a, b) => (b.year || 0) - (a.year || 0) || (TRACK_ORDER[a.track || ""] ?? 99) - (TRACK_ORDER[b.track || ""] ?? 99) || (Number(b.set || 0) - Number(a.set || 0)));

    const sortedSubtopics = Array.from(subtopicMap.values()).sort((a, b) => a.label.localeCompare(b.label));
    const numericYears = Array.from(yearsSet);
    const subjects = this.questions.length > 0 ? [{ slug: "ga", label: "General Aptitude", count: this.questions.length }] : [];

    this.structuredTagsCache = {
      minYear: numericYears.length ? Math.min(...numericYears) : 2010,
      maxYear: numericYears.length ? Math.max(...numericYears) : new Date().getFullYear(),
      years: yearSets.map((ys) => ys.key),
      yearSets,
      subjects,
      topics: subjects.map((s) => s.slug),
      structuredSubtopics: subjects.length > 0 ? { ga: sortedSubtopics } : {},
      structuredTopics: subjects.length > 0 ? { "General Aptitude": sortedSubtopics.map((s) => s.label) } : {},
      questionTypes: Array.from(typeSet),
    };
    return this.structuredTagsCache;
  }

  static async ensureQuestionDetail(questionOrUid: any): Promise<QuestionRow | null> {
    const rawUid = typeof questionOrUid === "string" ? clean(questionOrUid) : clean(questionOrUid?.question_uid);
    if (!rawUid) return null;

    const lookupUid = normalizeLookupUid(rawUid);
    if (this.detailCache.has(lookupUid)) return this.detailCache.get(lookupUid) || null;

    let baseOverlay: QuestionRow | null =
      (typeof questionOrUid === "object" && questionOrUid?._isGaOverlay && questionOrUid?.detailSource ? (questionOrUid as QuestionRow) : null)
      || this.getGroupForUid(lookupUid)
      || this.getGroupForUid(rawUid);

    if (!baseOverlay && !this.loaded) {
      await this.init().catch(() => null);
      baseOverlay = this.getGroupForUid(lookupUid) || this.getGroupForUid(rawUid);
    }
    if (!baseOverlay && typeof questionOrUid === "object" && questionOrUid?.detailSource) {
      baseOverlay = questionOrUid as QuestionRow;
    }
    if (!baseOverlay) return null;

    const canonicalUid = clean(baseOverlay.question_uid) || lookupUid;
    if (this.detailCache.has(canonicalUid)) {
      const cached = this.detailCache.get(canonicalUid) || null;
      if (cached && lookupUid !== canonicalUid) this.detailCache.set(lookupUid, cached);
      return cached;
    }

    const detailSource = baseOverlay.detailSource
      || (baseOverlay.source_track === "da" ? "da-shard" : baseOverlay.source_track === "cse" ? "cse-shard" : "branch-shard");

    if (!this.answersLoaded && (!AnswerService.loaded || detailSource === "da-shard")) {
      await this.ensureAnswersLoaded().catch(() => null);
    }

    const overlayAnswerMeta = toAnswerRecord(
      this.answersByQuestionUid[canonicalUid] || (lookupUid !== canonicalUid ? this.answersByQuestionUid[lookupUid] : undefined),
      canonicalUid,
      String(baseOverlay.type || "MCQ"),
    );

    const findShardRecord = (records: Record<string, any>) =>
      records[canonicalUid]
      || (baseOverlay!.legacy_uid ? records[baseOverlay!.legacy_uid] : undefined)
      || (rawUid !== canonicalUid ? records[rawUid] : undefined)
      || (baseOverlay!.alias_uids || []).map((u) => records[u]).find(Boolean);

    let detailed: QuestionRow;

    if (detailSource === "branch-shard") {
      const track = String(baseOverlay.source_track || baseOverlay.track || "ec");
      const shardKey = clean(baseOverlay.detailShardKey) || `${track}-${baseOverlay.year}-s${baseOverlay.set || 1}`;
      const shardRec = findShardRecord(await BranchQuestionService.loadDetailShard(shardKey));
      if (!shardRec) throw new Error(`Branch question detail missing for ${canonicalUid} in shard ${shardKey}.`);
      const ansMeta = shardRec.answer_meta || shardRec.answerMeta || overlayAnswerMeta;
      detailed = {
        ...baseOverlay,
        question: shardRec.question || baseOverlay.question,
        options: shardRec.options || baseOverlay.options,
        ...(ansMeta ? { answer_meta: ansMeta, answerMeta: ansMeta } : {}),
        detailed_solution: shardRec.detailed_solution ?? null,
        _isGaOverlay: true,
      };
    } else if (detailSource === "da-shard") {
      const daDetailed = await DaQuestionService.ensureQuestionDetail(baseOverlay);
      if (!daDetailed) throw new Error(`DA question detail missing for ${canonicalUid}.`);
      const ansMeta = (daDetailed.answerMeta || daDetailed.answer_meta || overlayAnswerMeta) as AnswerRecord | undefined;
      detailed = {
        ...daDetailed,
        ...baseOverlay,
        question: daDetailed.question,
        questionHtml: daDetailed.questionHtml,
        options: daDetailed.options,
        normalizedOptions: daDetailed.normalizedOptions,
        ...(ansMeta ? { answer_meta: ansMeta, answerMeta: ansMeta } : {}),
        detailed_solution: daDetailed.detailed_solution ?? null,
        ...(daDetailed.link ? { link: String(daDetailed.link) } : {}),
        _isGaOverlay: true,
      };
    } else {
      const shardKey = clean(baseOverlay.detailShardKey) || QuestionService.getDetailShardKey(baseOverlay);
      const rawRecord = findShardRecord(await QuestionService.loadDetailShard(shardKey));
      if (!rawRecord) throw new Error(`CSE question detail missing for ${canonicalUid} in shard ${shardKey}.`);
      const built = QuestionService.buildDetailedQuestion(rawRecord, baseOverlay);
      const ansMeta = (built.answerMeta || built.answer_meta || overlayAnswerMeta) as AnswerRecord | undefined;
      detailed = {
        ...built,
        ...baseOverlay,
        question: built.question,
        questionHtml: built.questionHtml,
        options: built.options,
        normalizedOptions: built.normalizedOptions,
        ...(ansMeta ? { answer_meta: ansMeta, answerMeta: ansMeta } : {}),
        detailed_solution: built.detailed_solution ?? null,
        ...(built.link ? { link: String(built.link) } : {}),
        ...(built.canonical ? { canonical: built.canonical } : {}),
        tags: built.tags,
        tagsRaw: built.tagsRaw as string[] | undefined,
        _isGaOverlay: true,
      };
    }

    this.detailCache.set(canonicalUid, detailed);
    if (lookupUid !== canonicalUid) this.detailCache.set(lookupUid, detailed);
    if (rawUid !== canonicalUid && rawUid !== lookupUid) this.detailCache.set(rawUid, detailed);
    return detailed;
  }

  static reset(): void {
    this.loaded = false;
    this.loading = null;
    this.loadError = "";
    this.answersLoaded = false;
    this.answersLoading = null;
    this.answersLoadError = "";
    this.questions = [];
    this.questionsByUid = new Map();
    this.groupByUid = new Map();
    this.answersByQuestionUid = {};
    this.detailCache = new Map();
    this.subtopicCatalog = [];
    this.structuredTagsCache = null;
    AnswerService.clearOverlayAnswers();
  }
}

export default GaOverlayService;
