import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  buildVerifiedEquivalenceManifest,
  extractNormalizedOptions,
  extractStemHtml,
  normalizeForCandidateFingerprint,
  runGaDuplicateAudit,
} from "./audit-ga-duplicates.mjs";

const ROOT = process.cwd();

describe("audit-ga-duplicates (Phase 0 GATE GA audit)", () => {
  test("strips embedded options from CSE HTML and matches branch plain stems", () => {
    const cseHtml = `
      <p>The current population of a city is $11,02,500$. If it has been increasing at the rate of $5\\%$ per annum, what was its population $2$ years ago?</p>
      <ol style="list-style-type:upper-alpha">
        <li>$10,00,000$</li>
        <li>$9,95,000$</li>
        <li>$9,92,250$</li>
        <li>$12,15,506$</li>
      </ol>
    `;
    const branchStem =
      "The current population of a city is 11,02,500 . If it has been increasing at the rate of 5% per annum, what was its population 2 years ago?";

    const cseStem = extractStemHtml({ question: cseHtml });
    expect(cseStem).not.toContain("10,00,000");
    expect(normalizeForCandidateFingerprint(cseStem)).toBe(
      normalizeForCandidateFingerprint(branchStem),
    );

    const extractedOpts = extractNormalizedOptions({}, { question: cseHtml });
    const branchOpts = extractNormalizedOptions(
      {},
      { question: branchStem, options: ["10,00,000", "9,95,000", "9,92,250", "12,15,506"] },
    );
    expect(extractedOpts.map((o) => o.fingerprint)).toEqual(branchOpts.map((o) => o.fingerprint));
  });

  test("excludes Special Aptitude rows and preserves clean answer-parity across verified groups", () => {
    const { auditReport, conflictsReport } = runGaDuplicateAudit({ rootDir: ROOT });

    expect(auditReport.summary.totalGaRows).toBe(1274);
    expect(auditReport.summary.excludedAptitudeRows).toBe(0);
    expect(auditReport.summary.answersPresentCount).toBe(1274);
    // All 1,274 GA rows across CSE/DA/EC/EE/ME/CE now have detailed solutions (1,168 + 106 additional_ga)
    expect(auditReport.summary.detailedSolutionPresentCount).toBe(1274);
    expect(auditReport.summary.uidCollisionCount).toBe(8);
    expect(conflictsReport.summary.shortStemConflictCount).toBe(0);

    // Only the known unmerged/variant conflict items remain in raw stem-only buckets
    const conflictKeys = new Set(
      conflictsReport.answerConflictGroups.map((g) => g.members.map((m) => m.uid).sort().join("|")),
    );
    expect(conflictKeys).not.toContain("ce:2011:ga:q6|go:2172|me:2011:ga:q8");
    expect(conflictKeys).not.toContain("ce:2020:ga:q5|go:359861");
    expect(conflictKeys).not.toContain("ce:2023:ga:q8-s2|go:411912");
  });

  test("frozen data/ga/verified-equivalence.json satisfies deduplication, quarantine, and collision invariants", () => {
    const manifestPath = path.join(ROOT, "data", "ga", "verified-equivalence.json");
    expect(fs.existsSync(manifestPath)).toBe(true);

    const saved = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const regenerated = buildVerifiedEquivalenceManifest({ rootDir: ROOT });
    expect(saved).toEqual(regenerated);

    expect(saved.sourceTotals.totalGaRows).toBe(1274);
    expect(saved.sourceTotals.verifiedGroupCount).toBe(263);
    expect(saved.sourceTotals.redundantRowCount).toBe(281);
    expect(saved.sourceTotals.distinctGaCount).toBe(993);

    // No cross-year merges and unique group keys
    const seenKeys = new Set();
    const groupsByMemberUid = new Map();
    for (const g of saved.verifiedGroups) {
      expect(seenKeys.has(g.group_key)).toBe(false);
      seenKeys.add(g.group_key);
      for (const m of g.members) {
        if (!groupsByMemberUid.has(m.uid)) groupsByMemberUid.set(m.uid, []);
        groupsByMemberUid.get(m.uid).push(g);
      }
    }

    // Core reference equivalences
    const group2165 = groupsByMemberUid.get("go:2165")?.[0];
    expect(group2165?.source_tracks).toEqual(["ce", "cse", "me"]);

    const group2170 = groupsByMemberUid.get("go:2170")?.[0];
    expect(group2170?.members.map((m) => m.uid).sort()).toEqual([
      "ce:2011:ga:q3",
      "go:2170",
      "me:2011:ga:q1",
    ]);

    const group359806 = groupsByMemberUid.get("go:359806")?.[0];
    expect(group359806?.canonical_uid).toBe("ec:2021:ga:q1");
    expect(group359806?.source_tracks).toEqual(["cse", "ec"]);

    // 8 CSE/DA collisions route canonical_track = "da"
    for (let id = 422964; id <= 422971; id += 1) {
      const grp = groupsByMemberUid.get(`go:${id}`)?.[0];
      expect(grp?.canonical_track).toBe("da");
      expect(grp?.source_tracks).toEqual(["cse", "da"]);
    }

    // 2023 EC (even) vs EE (odd) graph split into 2 separate pairs
    expect(groupsByMemberUid.get("go:411851")?.[0]?.canonical_uid).toBe("ec:2023:ga:q7");
    expect(groupsByMemberUid.get("go:411832")?.[0]?.canonical_uid).toBe("ee:2023:ga:q7");
    expect(groupsByMemberUid.get("go:411851")?.[0]?.group_key).not.toBe(
      groupsByMemberUid.get("go:411832")?.[0]?.group_key,
    );

    // Quarantined pairs must NOT share any equivalence group
    expect(groupsByMemberUid.get("go:8029")).toBeUndefined();
    expect(groupsByMemberUid.get("me:2015:ga:q3-s3")).toBeUndefined();
    expect(groupsByMemberUid.get("ce:2015:ga:q2-s2")).toBeUndefined();
    expect(groupsByMemberUid.get("go:8389")).toBeUndefined();
    expect(groupsByMemberUid.get("ce:2015:ga:q8")).toBeUndefined();
    expect(groupsByMemberUid.get("go:357548")).toBeUndefined();
    expect(groupsByMemberUid.get("ee:2021:ga:q2")).toBeUndefined();

    // Short stems remain unmerged in v1 (CC-04)
    expect(saved.shortStemReviewed).toHaveLength(17);
    expect(saved.shortStemReviewed.every((s) => s.decision === "unmerged_short_stem_v1")).toBe(true);
    expect(saved.shortStemReviewed.every((s) => s.answerMatch === true)).toBe(true);
  });

  test("verified upstream answer patches and option repairs are present across registries and shards", () => {
    const pubAns = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/data/answers/answers_by_question_uid_v1.json"), "utf8"),
    ).records_by_question_uid;

    const expectedAnswers = {
      "ce:2011:ga:q6": "D",
      "me:2011:ga:q1": "D",
      "ce:2011:ga:q3": "D",
      "ce:2012:ga:q7": "D",
      "me:2012:ga:q7": "D",
      "me:2013:ga:q1": "A",
      "me:2013:ga:q2": "A",
      "me:2013:ga:q3": "B",
      "me:2013:ga:q4": "C",
      "me:2013:ga:q10": "D",
      "ce:2020:ga:q5": "B",
      "ce:2023:ga:q8-s2": "D",
      "ec:2023:ga:q7": "A",
      "ee:2023:ga:q7": "B",
    };

    for (const [uid, ans] of Object.entries(expectedAnswers)) {
      expect(pubAns[uid]?.answer).toBe(ans);
    }

    const me13 = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/question-detail-shards/me-2013-s1.json"), "utf8"),
    ).recordsByQuestionUid;
    expect(me13["me:2013:ga:q4"]?.options?.[2]).toBe("She is an European.");

    const ec23 = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/question-detail-shards/ec-2023-s1.json"), "utf8"),
    ).recordsByQuestionUid;
    expect(ec23["ec:2023:ga:q7"]?.detailed_solution?.markdown).toContain("even");
    expect(ec23["ec:2023:ga:q7"]?.detailed_solution?.markdown).toContain("Option A");

    const ee22 = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/question-detail-shards/ee-2022-s1.json"), "utf8"),
    ).recordsByQuestionUid;
    expect(ee22["ee:2022:ga:q5"]?.options).toEqual(["0", "$\\frac{1}{3}$", "$\\frac{2}{3}$", "1"]);
    expect(ee22["ee:2022:ga:q7"]?.options).toEqual([
      "$\\frac{1}{4}$",
      "$\\frac{3}{4}$",
      "$\\frac{1}{6}$",
      "$\\frac{5}{36}$",
    ]);
  });
});
