import { getQuestionTrack, getQuestionYearSetIdentity } from "../utils/examTrack";
import { readBranchPreferences } from "../utils/branchPreference";
import { getNegativeMarksForQuestion, isMockAutoAwardType } from "../utils/mockTest";

export const getMockPaperYearSetIdentity = (paper = {}) => (
  String(paper?.yearSetIdentity || getQuestionYearSetIdentity(paper, paper?.track) || paper?.yearSetKey || "").trim()
);

export class MockCatalogService {
  static catalog = null;
  static loaded = false;
  static loadError = "";
  static pending = null;

  static normalizeCatalog(payload = null) {
    if (!payload || typeof payload !== "object") {
      return null;
    }

    const papers = Array.isArray(payload.papers)
      ? payload.papers.map((paper) => {
        const track = getQuestionTrack(paper);
        return {
          ...paper,
          track,
          yearSetIdentity: getQuestionYearSetIdentity(paper, track),
          orderedUids: Array.isArray(paper?.orderedUids) ? paper.orderedUids : [],
          blockedQuestions: Array.isArray(paper?.blockedQuestions) ? paper.blockedQuestions : [],
          mockBonusCount: Number.isFinite(Number(paper?.mockBonusCount)) ? Number(paper.mockBonusCount) : 0,
          bonusCount: Number.isFinite(Number(paper?.bonusCount)) ? Number(paper.bonusCount) : 0,
          statusReason: String(paper?.statusReason || ""),
        };
      })
      : [];
    const byQuestionUid = payload.byQuestionUid && typeof payload.byQuestionUid === "object"
      ? Object.fromEntries(Object.entries(payload.byQuestionUid).map(([uid, meta]) => {
        const track = getQuestionTrack({ ...meta, question_uid: uid });
        return [uid, {
          ...meta,
          track,
          yearSetIdentity: getQuestionYearSetIdentity({ ...meta, question_uid: uid }, track),
        }];
      }))
      : {};
    const scorableQuestionUids = Array.isArray(payload.scorableQuestionUids)
      ? payload.scorableQuestionUids.map((value) => String(value || "").trim()).filter(Boolean)
      : [];

    return {
      ...payload,
      papers,
      byQuestionUid,
      scorableQuestionUids,
      scorableQuestionUidSet: new Set(scorableQuestionUids),
    };
  }

  static lastBranchKey = "";

  static async init(options = {}) {
    const branchPrefs = readBranchPreferences();
    const selected = (branchPrefs?.selectedBranches && branchPrefs.selectedBranches.length > 0)
      ? branchPrefs.selectedBranches
      : ["cse"];
    const currentBranchKey = [...selected].sort().join(",");

    if (this.loaded && this.catalog && !options?.force && this.lastBranchKey === currentBranchKey) {
      return this.catalog;
    }

    if (this.pending) {
      return this.pending;
    }

    const baseUrl = import.meta.env.BASE_URL.endsWith("/")
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const catalogUrl = `${baseUrl}mock_catalog_v1.json`;
    const daCatalogUrl = `${baseUrl}mock_catalog_da_v1.json`;

    this.pending = (async () => {
      let payload = { papers: [], byQuestionUid: {}, scorableQuestionUids: [] };
      if (selected.includes("cse")) {
        const response = await fetch(catalogUrl, { cache: "no-cache" });
        if (response.ok) {
          payload = await response.json();
        }
      }

      let daPayload = null;
      if (selected.includes("da")) {
        try {
          const daResponse = await fetch(daCatalogUrl, { cache: "no-cache" });
          if (daResponse.ok) daPayload = await daResponse.json();
        } catch (error) {
          // DA catalog is additive; an older deployment may not have it yet.
        }
      }

      const branchTracks = ["ec", "ee", "me", "ce"].filter((track) => selected.includes(track));
      const branchPapers = [];
      const branchByQuestionUid = {};
      const branchScorableQuestionUids = [];

      await Promise.all(
        branchTracks.map(async (track) => {
          try {
            const branchResponse = await fetch(`${baseUrl}data/${track}/search-index.json`, { cache: "no-cache" });
            if (branchResponse.ok) {
              const data = await branchResponse.json();
              if (data && Array.isArray(data.yearSets)) {
                const questions = Array.isArray(data.questions) ? data.questions : [];
                const questionsByYearSet = new Map();
                for (const q of questions) {
                  const ysKey = q.yearSetIdentity || q.yearSetKey || `${track}:${q.year}:set-${q.set || 1}`;
                  if (!questionsByYearSet.has(ysKey)) {
                    questionsByYearSet.set(ysKey, []);
                  }
                  questionsByYearSet.get(ysKey).push(q);
                  const uid = String(q.question_uid || "").trim();
                  if (uid) {
                    const isGa = q.subjectSlug === "ga" || q.subject === "General Aptitude";
                    const qNumMatch = uid.match(/[:\-q](\d+)$/i) || String(q.title || "").match(/question:\s*(\d+)/i);
                    const qNum = qNumMatch ? parseInt(qNumMatch[1], 10) : (questionsByYearSet.get(ysKey)?.length || 1);
                    const qType = q.type || "MCQ";
                    const qMarks = Number.isFinite(Number(q.marks)) && Number(q.marks) > 0 ? Number(q.marks) : 1;
                    const qAutoAwarded = Boolean(q.autoAwarded || isMockAutoAwardType(qType));
                    const qValidationIssues = Array.isArray(q.validationIssues) ? q.validationIssues : [];
                    const qScorable = q.scorable !== undefined
                      ? Boolean(q.scorable)
                      : (qValidationIssues.length === 0 && (qAutoAwarded || Boolean(qType)));
                    const qBonusReason = q.bonusReason || (qAutoAwarded ? "official_mta" : (!qScorable ? "mock_data_issue" : undefined));
                    branchByQuestionUid[uid] = {
                      questionUid: uid,
                      track,
                      yearSetKey: q.yearSetKey || ysKey,
                      yearSetIdentity: q.yearSetIdentity || ysKey,
                      detailShardKey: q.detailShardKey || q.yearSetKey || ysKey,
                      orderIndex: Number.isFinite(Number(q.orderIndex)) ? Number(q.orderIndex) : (Number.isFinite(Number(q.question_number)) ? Number(q.question_number) : qNum),
                      section: isGa ? "GA" : "CS",
                      title: q.title || "",
                      type: qType,
                      marks: qMarks,
                      negativeMarks: getNegativeMarksForQuestion(qType, qMarks),
                      scorable: qScorable,
                      autoAwarded: qAutoAwarded,
                      ...(!qScorable ? { paperBonus: true } : {}),
                      ...(qBonusReason ? { bonusReason: qBonusReason } : {}),
                      ...(qValidationIssues.length > 0 ? { validationIssues: qValidationIssues } : {}),
                      paperReady: true,
                    };
                    if (qScorable) {
                      branchScorableQuestionUids.push(uid);
                    }
                  }
                }

                for (const ys of data.yearSets) {
                  const ysQuestions = questionsByYearSet.get(ys.identity) || questionsByYearSet.get(ys.key) || [];
                  const ysMetas = ysQuestions
                    .map((q) => branchByQuestionUid[String(q.question_uid || "").trim()])
                    .filter(Boolean)
                    .sort((left, right) => {
                      if (left.section !== right.section) {
                        return left.section === "GA" ? -1 : 1;
                      }
                      if ((left.orderIndex || 0) !== (right.orderIndex || 0)) {
                        return (left.orderIndex || 0) - (right.orderIndex || 0);
                      }
                      return String(left.questionUid).localeCompare(String(right.questionUid));
                    });
                  const gaMetas = ysMetas.filter((m) => m.section === "GA");
                  const csMetas = ysMetas.filter((m) => m.section === "CS");
                  const gaCount = gaMetas.length;
                  const csCount = csMetas.length;
                  const scorableGaCount = gaMetas.filter((m) => m.scorable).length;
                  const scorableCsCount = csMetas.filter((m) => m.scorable).length;
                  const scorableCount = scorableGaCount + scorableCsCount;
                  const blockedQuestions = ysMetas
                    .filter((m) => !m.scorable)
                    .map((m) => ({
                      questionUid: m.questionUid,
                      title: m.title,
                      section: m.section,
                      orderIndex: m.orderIndex,
                      marks: m.marks,
                      bonusReason: m.bonusReason || "mock_data_issue",
                      validationIssues: m.validationIssues || [],
                    }));
                  const officialBonusCount = ysMetas.filter((m) => m.scorable && m.autoAwarded).length;
                  const mockBonusCount = blockedQuestions.length;
                  const paperReady = ysQuestions.length > 0 && scorableCsCount > 0;
                  let statusReason = "Release-ready.";
                  if (ysQuestions.length === 0 || scorableCsCount === 0) {
                    statusReason = "Paper has no scorable technical-section questions.";
                  } else if (mockBonusCount > 0) {
                    statusReason = `Paper ready with ${mockBonusCount} bonus-awarded question${mockBonusCount === 1 ? "" : "s"} (unresolved question/answer metadata).`;
                  }
                  ysMetas.forEach((m) => {
                    m.paperReady = paperReady;
                  });
                  branchPapers.push({
                    yearSetKey: ys.key,
                    yearSetIdentity: ys.identity,
                    track: ys.track || track,
                    year: ys.year,
                    set: ys.set || 1,
                    label: `GATE ${(ys.track || track).toUpperCase()} ${ys.year}${ys.set && ys.set > 1 ? ` Set ${ys.set}` : ""}`,
                    paperReady,
                    gaCount,
                    csCount,
                    requiredQuestionCount: ysQuestions.length,
                    requiredGaCount: gaCount,
                    requiredCsCount: csCount,
                    durationMinutes: 180,
                    scorableCount,
                    scorableGaCount,
                    scorableCsCount,
                    missingScorableCount: Math.max(ysQuestions.length - scorableCount, 0),
                    bonusCount: officialBonusCount + mockBonusCount,
                    mockBonusCount,
                    orderedUids: ysMetas.map((m) => m.questionUid),
                    statusReason,
                    blockedQuestions,
                    source: `gate${track}`,
                  });
                }
              }
            }
          } catch (error) {
            // Branch catalog is additive
          }
        })
      );

      const mergedPayload = {
        ...payload,
        papers: [
          ...(Array.isArray(payload.papers) ? payload.papers : []),
          ...(daPayload && Array.isArray(daPayload.papers) ? daPayload.papers : []),
          ...branchPapers,
        ],
        byQuestionUid: {
          ...(payload.byQuestionUid || {}),
          ...(daPayload ? daPayload.byQuestionUid || {} : {}),
          ...branchByQuestionUid,
        },
        scorableQuestionUids: [
          ...(payload.scorableQuestionUids || []),
          ...(daPayload ? daPayload.scorableQuestionUids || [] : []),
          ...branchScorableQuestionUids,
        ],
      };
      const catalog = this.normalizeCatalog(mergedPayload);
      if (!catalog) {
        throw new Error("Mock catalog payload is invalid.");
      }

      this.catalog = catalog;
      this.loaded = true;
      this.lastBranchKey = currentBranchKey;
      this.loadError = "";
      return catalog;
    })()
      .catch((error) => {
        this.catalog = null;
        this.loaded = false;
        this.lastBranchKey = "";
        this.loadError = error.message || "Failed to load mock catalog.";
        throw error;
      })
      .finally(() => {
        this.pending = null;
      });

    return this.pending;
  }

  static reset() {
    this.catalog = null;
    this.loaded = false;
    this.lastBranchKey = "";
    this.loadError = "";
    this.pending = null;
  }

  static getQuestionMeta(questionOrUid = null) {
    const questionUid = typeof questionOrUid === "string"
      ? String(questionOrUid || "").trim()
      : String(questionOrUid?.question_uid || "").trim();
    if (!questionUid || !this.catalog?.byQuestionUid) {
      return null;
    }

    return this.catalog.byQuestionUid[questionUid] || null;
  }

  static getReadyPapers() {
    return Array.isArray(this.catalog?.papers)
      ? this.catalog.papers.filter((paper) => paper?.paperReady)
      : [];
  }

  static getPapers() {
    return Array.isArray(this.catalog?.papers) ? this.catalog.papers : [];
  }
}
