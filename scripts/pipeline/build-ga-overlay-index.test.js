import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, test } from "vitest";
import {
  ANSWERS_MAX_GZIP_BYTES,
  ANSWERS_MAX_RAW_BYTES,
  OVERLAY_MAX_GZIP_BYTES,
  OVERLAY_MAX_RAW_BYTES,
  buildGaOverlayArtifacts,
  hydrateGaOverlayRecord,
} from "./build-ga-overlay-index.mjs";
import { isAptitudeQuestion } from "../../src/utils/examTrack.js";

const ROOT = process.cwd();

describe("build-ga-overlay-index (Phase 1 GA overlay & answer sidecar)", () => {
  test("committed artifacts match deterministic build output and obey size budgets", () => {
    const overlayPath = path.join(ROOT, "public/data/ga/all-branches-search-index.json");
    const answersPath = path.join(ROOT, "public/data/ga/ga-answers-v1.json");
    const reportPath = path.join(ROOT, "audit/ga-overlay-report.json");

    expect(fs.existsSync(overlayPath)).toBe(true);
    expect(fs.existsSync(answersPath)).toBe(true);
    expect(fs.existsSync(reportPath)).toBe(true);

    const diskOverlayRaw = fs.readFileSync(overlayPath, "utf8");
    const diskAnswersRaw = fs.readFileSync(answersPath, "utf8");

    const diskOverlay = JSON.parse(diskOverlayRaw);
    const diskAnswers = JSON.parse(diskAnswersRaw);
    const regenerated = buildGaOverlayArtifacts({ rootDir: ROOT, write: false });

    expect(diskOverlay).toEqual(regenerated.overlayPayload);
    expect(diskAnswers).toEqual(regenerated.answersPayload);

    // Byte budgets: < 450 KB raw / < 120 KB gzip for overlay; < 60 KB raw / < 18 KB gzip for answers
    const overlayBytes = Buffer.byteLength(diskOverlayRaw, "utf8");
    const overlayGzip = zlib.gzipSync(diskOverlayRaw).length;
    const answersBytes = Buffer.byteLength(diskAnswersRaw, "utf8");
    const answersGzip = zlib.gzipSync(diskAnswersRaw).length;

    expect(overlayBytes).toBeLessThanOrEqual(OVERLAY_MAX_RAW_BYTES);
    expect(overlayGzip).toBeLessThanOrEqual(OVERLAY_MAX_GZIP_BYTES);
    expect(answersBytes).toBeLessThanOrEqual(ANSWERS_MAX_RAW_BYTES);
    expect(answersGzip).toBeLessThanOrEqual(ANSWERS_MAX_GZIP_BYTES);

    expect(regenerated.report.counts).toMatchObject({
      totalInputGaRows: 1274,
      excludedAptitudeRows: 0,
      distinctQuestions: 993,
      verifiedGroups: 263,
      redundantRowsRemoved: 281,
      shortStemUnmergedGroups: 17,
      quarantinedGroups: 7,
      gaAnswerRecordsCount: 1266,
      answerConflictCount: 0,
      missingDetailCount: 0,
      missingAnswerCount: 0,
    });
  });

  test("excludes Special Aptitude and full HTML payloads while preserving equivalence, DA collisions, and provenance", () => {
    const overlay = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/data/ga/all-branches-search-index.json"), "utf8"),
    );
    const answers = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/data/ga/ga-answers-v1.json"), "utf8"),
    ).records_by_question_uid;

    const bannedSpecialSlugs = new Set(["english", "quant", "mathematics", "math", "maths", "reasoning"]);
    const canonicalGaSlugs = new Set([
      "analytical-aptitude",
      "quantitative-aptitude",
      "spatial-aptitude",
      "verbal-aptitude",
    ]);
    expect(overlay.subtopicCatalog.length).toBe(4);
    for (const [slug] of overlay.subtopicCatalog) {
      expect(bannedSpecialSlugs.has(slug)).toBe(false);
      expect(canonicalGaSlugs.has(slug)).toBe(true);
    }

    const hydrated = overlay.questions.map((entry) =>
      hydrateGaOverlayRecord(entry, overlay.subtopicCatalog),
    );
    expect(hydrated).toHaveLength(993);

    const byUid = new Map();
    for (const q of hydrated) {
      expect(byUid.has(q.question_uid)).toBe(false);
      byUid.set(q.question_uid, q);

      expect(isAptitudeQuestion(q)).toBe(false);
      expect(String(q.question_uid).startsWith("APT-")).toBe(false);
      expect(q.subjectSlug).toBe("ga");
      expect(q._isGaOverlay).toBe(true);
      expect(q.question).toBeUndefined();
      expect(q.questionHtml).toBeUndefined();
      expect(q.options).toBeUndefined();
      expect(q.detailed_solution).toBeUndefined();
      expect(q.preview.length).toBeLessThanOrEqual(200);
      expect(q.searchText.length).toBeGreaterThan(0);

      expect(q.subtopics).toHaveLength(1);
      expect(canonicalGaSlugs.has(q.subtopics[0].slug)).toBe(true);
      for (const aliasUid of q.alias_uids) {
        expect(answers[aliasUid]).toBeDefined();
        expect(answers[aliasUid].type).toBeTruthy();
        expect(answers[aliasUid].answer).not.toBeUndefined();
      }
    }

    // Verified cross-branch EC + CSE group
    const ec21 = byUid.get("ec:2021:ga:q1");
    expect(ec21?.source_track).toBe("ec");
    expect(ec21?.source_tracks).toEqual(["cse", "ec"]);
    expect(ec21?.alias_uids).toEqual(["ec:2021:ga:q1", "go:359806"]);
    expect(ec21?.legacy_uid).toBe("pp:ec:2021:q56");
    expect(ec21?.detailSource).toBe("branch-shard");
    expect(ec21?.detailShardKey).toBe("ec-2021-s1");
    expect(ec21?.source_papers.map((sp) => sp.yearSetIdentity)).toEqual([
      "ec:2021:set-1",
      "cse:2021:additional",
    ]);

    // Verified 3-way CE + CSE + ME group
    const ce11 = byUid.get("ce:2011:ga:q2");
    expect(ce11?.source_tracks).toEqual(["ce", "cse", "me"]);
    expect(ce11?.alias_uids).toEqual(["ce:2011:ga:q2", "go:2165", "me:2011:ga:q2"]);

    // 8 CSE+DA UID collisions remain pinned to DA with cross-stream mapping & set = 1
    for (let id = 422964; id <= 422971; id += 1) {
      const uid = `go:${id}`;
      const q = byUid.get(uid);
      expect(q?.source_track).toBe("da");
      expect(q?.set).toBe(1);
      expect(q?.detailSource).toBe("da-shard");
      expect(q?.detailShardKey).toBe("2024");
      expect(q?.alias_streams?.[uid]).toBe("both");
      expect(q?.source_papers.map((sp) => `${sp.track}:${sp.set}`)).toEqual([
        "da:1",
        "cse:null",
      ]);
    }

    // DA 2026 direct UID format
    const da26 = byUid.get("da:2026:set1:main:q1");
    expect(da26?.source_track).toBe("da");
    expect(da26?.set).toBe(1);
    expect(da26?.detailSource).toBe("da-shard");
    expect(da26?.detailShardKey).toBe("2026");

    // Quarantined & visually split items remain distinct
    expect(byUid.get("go:8389")?.type).toBe("NAT");
    expect(byUid.get("ce:2015:ga:q8")?.type).toBe("MCQ");
    expect(byUid.get("ec:2023:ga:q7")?.alias_uids).toEqual(["ec:2023:ga:q7", "go:411851"]);
    expect(byUid.get("ee:2023:ga:q7")?.alias_uids).toEqual(["ee:2023:ga:q7", "go:411832"]);

    // Resolved single canonical GA pillar (no redundant leaf + binary fallback pairs)
    const ce24q10 = byUid.get("ce:2024:ga:q10-s2");
    expect(ce24q10?.subtopics.map((s) => s.slug)).toEqual(["spatial-aptitude"]);
    expect(byUid.get("me:2024:ga:q1")?.subtopics.map((s) => s.slug)).toEqual(["verbal-aptitude"]);
    expect(byUid.get("go:426528")?.subtopics.map((s) => s.slug)).toEqual(["analytical-aptitude"]);
    expect(byUid.get("ec:2022:ga:q9")?.subtopics.map((s) => s.slug)).toEqual(["analytical-aptitude"]);
    expect(answers["ce:2024:ga:q10-s2"]?.answer).toBe("C");
  });

  test("fails closed on stale manifest members (CC-16 staleness guard)", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gateqa-ga-stale-"));
    try {
      const subDir = path.join(tmpDir, "src/generated");
      const gaDir = path.join(tmpDir, "data/ga");
      const pubDir = path.join(tmpDir, "public/data");
      const ansDir = path.join(pubDir, "answers");
      const daDir = path.join(pubDir, "da");
      fs.mkdirSync(subDir, { recursive: true });
      fs.mkdirSync(gaDir, { recursive: true });
      fs.mkdirSync(ansDir, { recursive: true });
      fs.mkdirSync(daDir, { recursive: true });
      for (const b of ["ec", "ee", "me", "ce"]) {
        fs.mkdirSync(path.join(pubDir, b), { recursive: true });
        fs.writeFileSync(path.join(pubDir, b, "search-index.json"), JSON.stringify({ questions: [] }));
      }
      fs.writeFileSync(path.join(tmpDir, "public/question-search-index.json"), "[]");
      fs.writeFileSync(path.join(daDir, "search-index.json"), JSON.stringify({ questions: [] }));
      fs.writeFileSync(path.join(ansDir, "answers_by_question_uid_v1.json"), JSON.stringify({ records_by_question_uid: {} }));
      fs.writeFileSync(path.join(daDir, "answers-by-question-uid-v1.json"), JSON.stringify({ records_by_question_uid: {} }));
      fs.writeFileSync(path.join(subDir, "subtopicLookup.json"), JSON.stringify({ subtopicsBySubject: {} }));

      fs.writeFileSync(
        path.join(gaDir, "verified-equivalence.json"),
        JSON.stringify({
          version: "1.0.0",
          auditedAt: "2026-12-02",
          verifiedGroups: [
            {
              group_key: "ga:eq:2021:missing",
              year: 2021,
              canonical_uid: "ec:2021:ga:q1",
              canonical_track: "ec",
              members: [
                { uid: "ec:2021:ga:q1", track: "ec" },
                { uid: "go:359806", track: "cse" },
              ],
            },
          ],
        }),
      );

      expect(() => buildGaOverlayArtifacts({ rootDir: tmpDir, write: false })).toThrow(/Stale manifest member/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

