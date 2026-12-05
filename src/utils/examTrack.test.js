import { describe, expect, test } from "vitest";
import {
  EXAM_TRACKS,
  buildTrackYearSetKey,
  formatTrackYearSetLabel,
  getQuestionTrack,
  getQuestionYearSetIdentity,
  isAptitudeQuestion,
  isAptitudeSubjectSlug,
  isBranchGaQuestion,
  isDaQuestion,
  isIsroQuestion,
  isItQuestion,
  normalizeExamTrack,
  parseTrackYearSetKey,
  resolveCanonicalYearSetKey,
  toLegacyYearSetKey,
} from "./examTrack";

describe("exam track identity", () => {
  test("never classifies an explicitly CSE question as DA because of a contaminated tag", () => {
    const question = {
      question_uid: "go:523089",
      title: "GATE CSE 2026 | Set 1 | GA | Question: 1",
      tags: ["gatecse-2026-set1", "gateda-2026"],
      yearSetKey: "2026-s1",
    };

    expect(getQuestionTrack(question)).toBe("cse");
    expect(isDaQuestion(question)).toBe(false);
    expect(getQuestionYearSetIdentity(question)).toBe("cse:2026:set-1");
  });

  test("identifies DA from its own metadata", () => {
    const question = {
      question_uid: "da:2026:set1:main:q1",
      title: "GATE DA 2026 | Question: 1",
      yearSetKey: "2026-s1",
    };

    expect(getQuestionTrack(question)).toBe("da");
    expect(isDaQuestion(question)).toBe(true);
    expect(getQuestionYearSetIdentity(question)).toBe("da:2026:set-1");
  });

  test("keeps canonical CSE and DA year-set identities independent while preserving CSE URLs", () => {
    const cseKey = buildTrackYearSetKey("cse", 2026, 1);
    const daKey = buildTrackYearSetKey("da", 2026, 1);

    expect(cseKey).not.toBe(daKey);
    expect(parseTrackYearSetKey("2026-s1")).toMatchObject({ track: "cse", key: cseKey });
    expect(parseTrackYearSetKey(daKey)).toMatchObject({ track: "da", key: daKey });
    expect(toLegacyYearSetKey(cseKey)).toBe("2026-s1");
    expect(toLegacyYearSetKey(daKey)).toBe(daKey);
  });

  test("parses and formats additional questions year-set identities cleanly", () => {
    const canonicalKey = buildTrackYearSetKey("cse", 2023, null, true);
    expect(canonicalKey).toBe("cse:2023:additional");

    const parsedCanonical = parseTrackYearSetKey(canonicalKey);
    expect(parsedCanonical).toMatchObject({
      track: "cse",
      year: 2023,
      set: null,
      isAdditional: true,
      key: "cse:2023:additional",
      legacyKey: "2023-additional",
    });

    const parsedLegacy = parseTrackYearSetKey("2023-additional");
    expect(parsedLegacy).toMatchObject({
      track: "cse",
      year: 2023,
      set: null,
      isAdditional: true,
      key: "cse:2023:additional",
      legacyKey: "2023-additional",
    });

    expect(toLegacyYearSetKey(canonicalKey)).toBe("2023-additional");

    const question = {
      question_uid: "go:411907",
      title: "GATE Civil 2023 Set 1 | General Aptitude Question: 1",
      paper_scope: "additional_ga",
      year: 2023,
    };
    expect(getQuestionYearSetIdentity(question)).toBe("cse:2023:additional");
  });

  test("accurately identifies authentic historical GATE IT questions and rejects non-IT questions", () => {
    expect(isItQuestion({ branch: "IT" })).toBe(true);
    expect(isItQuestion({ paper_scope: "official_it" })).toBe(true);
    expect(isItQuestion({ title: "GATE IT 2004 | Question: 50" })).toBe(true);
    expect(isItQuestion({ year: "gateit-2004" })).toBe(true);

    expect(isItQuestion({ title: "GATE CSE 2004 | Question: 50", year: 2004 })).toBe(false);
    expect(isItQuestion({ title: "GATE DA 2024 | Question: 1" })).toBe(false);
    expect(isItQuestion({ title: "GATE Civil 2023 Set 1 | General Aptitude Question: 1" })).toBe(false);
  });

  test("maintains isolated year-set identities and legacy keys for IT papers", () => {
    const itKey = buildTrackYearSetKey("it", 2005, null);
    const cseKey = buildTrackYearSetKey("cse", 2005, null);

    expect(itKey).toBe("it:2005:set-0");
    expect(cseKey).toBe("cse:2005:set-0");
    expect(itKey).not.toBe(cseKey);

    expect(parseTrackYearSetKey(itKey)).toMatchObject({
      track: "it",
      year: 2005,
      set: null,
      key: "it:2005:set-0",
      legacyKey: "it-2005-s0",
    });

    expect(parseTrackYearSetKey("it-2005-s0")).toMatchObject({
      track: "it",
      year: 2005,
      set: null,
      key: "it:2005:set-0",
      legacyKey: "it-2005-s0",
    });

    expect(toLegacyYearSetKey(itKey)).toBe("it-2005-s0");

    const itQuestion = {
      question_uid: "go:790",
      title: "GATE IT 2004 | Question: 50",
      branch: "IT",
      paper: "IT",
      year: 2004,
    };
    const cseQuestion = {
      question_uid: "go:998",
      title: "GATE CSE 2004 | Question: 1",
      branch: "CSE",
      year: 2004,
    };

    expect(getQuestionYearSetIdentity(itQuestion)).toBe("it:2004:set-0");
    expect(getQuestionYearSetIdentity(cseQuestion)).toBe("cse:2004:set-0");
  });

  test("accurately identifies authentic ISRO CS questions and formats their labels", () => {
    const isroQuestion = {
      question_uid: "isro:cs:2025:q1",
      title: "ISRO CS 2025 | Question 1",
      year: 2025,
      yearSetIdentity: "isro:2025:set-1",
    };

    expect(getQuestionTrack(isroQuestion)).toBe("isro");
    expect(isIsroQuestion(isroQuestion)).toBe(true);
    expect(isDaQuestion(isroQuestion)).toBe(false);
    expect(isItQuestion(isroQuestion)).toBe(false);
    expect(getQuestionYearSetIdentity(isroQuestion)).toBe("isro:2025:set-1");

    const isroKey = buildTrackYearSetKey("isro", 2025, 1);
    expect(isroKey).toBe("isro:2025:set-1");
    expect(formatTrackYearSetLabel(isroKey)).toBe("ISRO 2025");

    const parsed = parseTrackYearSetKey(isroKey);
    expect(parsed).toMatchObject({
      track: "isro",
      year: 2025,
      set: 1,
      key: "isro:2025:set-1",
    });
  });

  test("accurately identifies Special Aptitude questions and isolates them from CSE and DA", () => {
    expect(EXAM_TRACKS.APTITUDE).toBe("aptitude");
    expect(normalizeExamTrack("aptitude")).toBe("aptitude");
    expect(normalizeExamTrack("special aptitude")).toBe("aptitude");
    expect(normalizeExamTrack("apt")).toBe("aptitude");

    const aptQuestion1 = {
      question_uid: "APT-ENG-0001",
      title: "English Practice",
      subject: "English",
      subjectSlug: "english",
    };
    const aptQuestion2 = {
      question_uid: "APT-QUA-0042",
      answerMeta: { source: "aptitude_embedded" },
      exam: { paper: "Aptitude" },
    };
    const aptQuestion3 = {
      uid: "APT-REA-0105",
      _detailShard: "data/shards/aptitude/reasoning.json",
    };
    const cseQuestion = {
      question_uid: "go:523089",
      title: "GATE CSE 2026 | Set 1 | GA | Question: 1",
    };
    const daQuestion = {
      question_uid: "da:2026:set1:main:q1",
      title: "GATE DA 2026 | Question: 1",
    };

    expect(isAptitudeQuestion(aptQuestion1)).toBe(true);
    expect(isAptitudeQuestion(aptQuestion2)).toBe(true);
    expect(isAptitudeQuestion(aptQuestion3)).toBe(true);
    expect(isAptitudeQuestion(cseQuestion)).toBe(false);
    expect(isAptitudeQuestion(daQuestion)).toBe(false);

    expect(getQuestionTrack(aptQuestion1)).toBe("aptitude");
    expect(getQuestionTrack(aptQuestion2)).toBe("aptitude");
    expect(getQuestionTrack(aptQuestion3)).toBe("aptitude");
    expect(getQuestionTrack(cseQuestion)).toBe("cse");
    expect(getQuestionTrack(daQuestion)).toBe("da");

    // Subject slugs isolation
    expect(isAptitudeSubjectSlug("english")).toBe(true);
    expect(isAptitudeSubjectSlug("quant")).toBe(true);
    expect(isAptitudeSubjectSlug("reasoning")).toBe(true);
    expect(isAptitudeSubjectSlug("mathematics")).toBe(true);
    expect(isAptitudeSubjectSlug("quantitative-aptitude")).toBe(true);
    expect(isAptitudeSubjectSlug("apt-vocab")).toBe(true);

    // CSE / DA / GATE GA subjects must NOT be aptitude subjects
    expect(isAptitudeSubjectSlug("algorithms")).toBe(false);
    expect(isAptitudeSubjectSlug("dbms")).toBe(false);
    expect(isAptitudeSubjectSlug("da:python")).toBe(false);
    expect(isAptitudeSubjectSlug("ga")).toBe(false);
  });

  test("accurately identifies branch General Aptitude (GA) questions", () => {
    const ecGaQuestion = {
      question_uid: "ec:2021:ga:q1",
      section: "ga",
      subjectSlug: "ga",
      subject: "General Aptitude",
      subjectLabel: "General Aptitude",
      track: "ec",
    };
    const meGaQuestion = {
      question_uid: "me:2020:ga:q1",
      section: "ga",
      subjectSlug: "general-aptitude",
      track: "me",
    };
    const eeTechQuestion = {
      question_uid: "ee:2021:q1",
      section: "ee",
      subjectSlug: "ee-power-systems",
      subject: "Power Systems",
      track: "ee",
    };
    const cseTechQuestion = {
      question_uid: "go:12345",
      subjectSlug: "algorithms",
      subject: "Algorithms",
      track: "cse",
    };

    const cseGaQuestion1 = {
      question_uid: "go:357476",
      exam_uid: "cse:2021:set1:ga:q1",
      title: "GATE CSE 2021 Set 1 | GA Question: 1",
      track: "cse",
    };
    const cseGaQuestion2 = {
      question_uid: "go:111",
      title: "GATE CSE 2014 Set 1 | Question: GA-1",
      track: "cse",
    };
    const daGaQuestion = {
      question_uid: "go:422971",
      subjectSlug: "general-aptitude",
      subject: "General Aptitude",
      track: "da",
    };

    expect(isBranchGaQuestion(ecGaQuestion)).toBe(true);
    expect(isBranchGaQuestion(meGaQuestion)).toBe(true);
    expect(isBranchGaQuestion(cseGaQuestion1)).toBe(true);
    expect(isBranchGaQuestion(cseGaQuestion2)).toBe(true);
    expect(isBranchGaQuestion(daGaQuestion)).toBe(true);
    expect(isBranchGaQuestion(eeTechQuestion)).toBe(false);
    expect(isBranchGaQuestion(cseTechQuestion)).toBe(false);
    expect(isBranchGaQuestion(null)).toBe(false);
    expect(isBranchGaQuestion({})).toBe(false);
  });

  test("resolves canonical year-set keys from strings and YearSetOption objects without cross-track drift", () => {
    expect(resolveCanonicalYearSetKey("2026-s2")).toBe("cse:2026:set-2");
    expect(resolveCanonicalYearSetKey("2024-additional")).toBe("cse:2024:additional");
    expect(resolveCanonicalYearSetKey("it-2008-s0")).toBe("it:2008:set-0");
    expect(resolveCanonicalYearSetKey("ec-2024-s1")).toBe("ec:2024:set-1");
    expect(resolveCanonicalYearSetKey({ key: "2026-s2", legacyKey: "2026-s2", track: "cse" })).toBe("cse:2026:set-2");
    expect(resolveCanonicalYearSetKey({ key: "2024-s1", track: "da" })).toBe("da:2024:set-1");
    expect(resolveCanonicalYearSetKey({ key: "2024-s1", yearSetIdentity: "da:2024:set-1", track: "cse" })).toBe("da:2024:set-1");
  });
});
