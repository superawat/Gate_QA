import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMockTest, hasActiveAttemptInStorage } from "../../contexts/MockTestContext";
import { useFilterState } from "../../contexts/FilterContext";
import { AnswerService } from "../../services/AnswerService";
import { QuestionService } from "../../services/QuestionService";
import { AptitudeQuestionService } from "../../services/AptitudeQuestionService";
import { DaQuestionService } from "../../services/DaQuestionService";
import { TOGGLE_CALCULATOR_EVENT } from "../../utils/globalEvents";
import { isDaQuestion, getQuestionTrack } from "../../utils/examTrack";
import {
    MOCK_SECTION_COUNTS,
    filterMockQuestionsByScope,
    getMockQuestionSubjectKey,
    getMockQuestionYearSetIdentity,
    isTechnicalMockQuestion,
    normalizeMockSubjectKey,
    validateMockQuestionForPool,
    resolveCoreSectionTrack,
} from "../../utils/mockTest";
import { getMockPaperYearSetIdentity } from "../../services/MockCatalogService";
import { BranchQuestionService } from "../../services/BranchQuestionService";
import {
    readBranchPreferences,
    BRANCH_PREFERENCE_EVENT,
    filterPapersBySelectedBranches,
    getTrackForSubjectSlug,
    isQuestionEligibleForBranches,
    isBranchEligible,
} from "../../utils/branchPreference";
import { getSubjectAllSubtopicSlugs } from "../../utils/mockTaxonomyHierarchy";
import {
    readPracticeProgress,
    PRACTICE_PROGRESS_STORAGE_KEY,
    DA_PROGRESS_STORAGE_KEY,
    ISRO_PROGRESS_STORAGE_KEY,
    UGCNET_PROGRESS_STORAGE_KEY,
    APTITUDE_PROGRESS_STORAGE_KEY,
} from "../../utils/practiceProgress";
import { sampleSubjectStratifiedQuestions } from "../../utils/mockSampling";
import MockCatalogLoaderCard from "../Loaders/MockCatalogLoaderCard";
import LoadingState from "../Loaders/LoadingState";
import CalculatorWidget from "../Calculator/CalculatorWidget";
import MockTestHeader from "./MockTestHeader";
import MockTestQuestion from "./MockTestQuestion";
import QuestionPalette from "./QuestionPalette";
import MockTestActionBar from "./MockTestActionBar";
import MockTestResults from "./MockTestResults";
import MockTestPortal from "./MockTestPortal";
import MockTestSetup from "./MockTestSetup";
import ErrorBoundary from "../ErrorBoundary/ErrorBoundary";
import { applyDocumentTheme, resolveInitialTheme } from "../../utils/theme";
import { buildSolvePath, INSIGHTS_ROUTE } from "../../utils/routes";
import { writeMockMissedReviewQueue } from "../../utils/mockMissedReview";
import { readMockTestHistory } from "../../utils/mockTestHistory";
import "./MockTest.css";

const PALETTE_COLLAPSE_STORAGE_KEY = "gateqa_mock_palette_collapsed";
const TYPE_OPTIONS = ["MCQ", "MSQ", "NAT"];
const DEFAULT_MOCK_KIND_ID = "paper_mode";
const APTITUDE_UID_PREFIX = "APT-";

const MOCK_KIND_OPTIONS = [
    {
        id: "paper_mode",
        title: "Past Papers",
        badge: "Official Papers",
        subtitle: "Attempt release-ready GATE examination papers for your selected branches in official order.",
        helper: "Practice exact official examination papers with authentic question order, section structure, and timing.",
        facts: { count: "65 Questions", duration: "180 min" },
        fixedCount: 65,
        durationMinutes: 180,
        durationLabel: "180 min",
    },
    {
        id: "custom",
        title: "Custom Builder",
        badge: "Flexible",
        subtitle: "Create a focused practice set, subject test, or multi-subject builder from your selected branches.",
        helper: "Build custom practice attempts with balanced subject representation and uniform random question selection.",
        facts: { count: "1 to 65 Questions", duration: "Adaptive" },
        fixedCount: null,
        durationMinutes: null,
        durationLabel: "Adaptive",
    },
];

const shuffle = (rows = []) => {
    const next = [...rows];
    for (let index = next.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [next[index], next[swapIndex]] = [next[swapIndex], next[index]];
    }
    return next;
};

const slugifyToken = (value = "") => (
    String(value || "")
        .trim()
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
);

const CANONICAL_CSE_SUBJECT_LABELS = {
    algorithms: "Algorithms",
    coa: "CO & Architecture",
    compiler: "Compiler Design",
    cn: "Computer Networks",
    dbms: "Databases",
    "digital-logic": "Digital Logic",
    "discrete-math": "Discrete Mathematics",
    "engg-math": "Engineering Mathematics",
    ga: "General Aptitude",
    os: "Operating System",
    "prog-ds": "Programming and DS",
    "prog-c": "Programming in C",
    toc: "Theory of Computation",
    "legacy-other": "Other / Optional",
    english: "English",
    quant: "Quant",
    reasoning: "Reasoning",
};

const isTrueGaQuestion = (question, questionMeta = null) => {
    const uid = String(question?.question_uid || questionMeta?.questionUid || "").trim();
    if (uid.startsWith(APTITUDE_UID_PREFIX) || uid.startsWith("ga:")) {
        return true;
    }

    // Known technical subjects must NEVER be classified as General Aptitude
    if (isTechnicalMockQuestion(question, questionMeta)) {
        return false;
    }

    const subject = String(question?.subject || questionMeta?.subject || "").trim().toLowerCase();
    const subjectSlug = String(question?.subjectSlug || questionMeta?.subjectSlug || "").trim().toLowerCase();
    const tags = (Array.isArray(question?.tags) ? question.tags : []).map((t) => String(t || "").toLowerCase());
    const title = String(question?.title || questionMeta?.title || "");

    if (
        subject === "general aptitude"
        || subjectSlug === "general-aptitude"
        || subjectSlug === "ga"
        || subjectSlug === "da:general-aptitude"
        || APTITUDE_SUBJECT_SLUGS.has(subjectSlug)
        || tags.includes("general-aptitude")
        || tags.includes("ga")
        || /\bGA(?:\s*QUESTION|\s*[-:]\s*\d+|\s*\d+)\b/i.test(title)
        || /\|\s*GA\b/i.test(title)
        || /general aptitude/i.test(title)
    ) {
        return true;
    }

    const section = questionMeta?.section || question?.section;
    return section === "GA";
};

const getQuestionSubjectKey = (question = {}) => {
    const key = getMockQuestionSubjectKey(question);
    if (isTrueGaQuestion(question) && !APTITUDE_SUBJECT_SLUGS.has(key)) {
        return "ga";
    }
    return key;
};

const getQuestionSubjectLabel = (question = {}) => {
    const key = getQuestionSubjectKey(question);
    if (CANONICAL_CSE_SUBJECT_LABELS[key]) {
        return CANONICAL_CSE_SUBJECT_LABELS[key];
    }
    return String(question?.subjectLabel || question?.subject || key).trim() || key;
};

const getQuestionSubtopicKey = (question = {}) => {
    const firstSubtopic = Array.isArray(question?.subtopics) ? question.subtopics[0] : null;
    return slugifyToken(
        firstSubtopic?.slug
        || firstSubtopic?.label
        || question?.subtopic
        || question?.topic
        || "general"
    ) || "general";
};

const takeFromBalancedSubject = (subjectBucket) => {
    while (subjectBucket.subtopics.length > 0) {
        const subtopicBucket = subjectBucket.subtopics.shift();
        const question = subtopicBucket.queue.shift();
        if (subtopicBucket.queue.length > 0) {
            subjectBucket.subtopics.push(subtopicBucket);
        }
        if (question) {
            return question;
        }
    }
    return null;
};

const balancedSample = (rows = [], count = 0) => {
    const targetCount = Math.max(0, Math.min(rows.length, Number.parseInt(String(count || 0), 10) || 0));
    if (targetCount === 0) {
        return [];
    }

    const groupedBySubject = new Map();
    shuffle(rows).forEach((question) => {
        const subjectKey = getQuestionSubjectKey(question);
        const subtopicKey = getQuestionSubtopicKey(question);
        if (!groupedBySubject.has(subjectKey)) {
            groupedBySubject.set(subjectKey, new Map());
        }
        const subtopicMap = groupedBySubject.get(subjectKey);
        if (!subtopicMap.has(subtopicKey)) {
            subtopicMap.set(subtopicKey, []);
        }
        subtopicMap.get(subtopicKey).push(question);
    });

    const subjectBuckets = shuffle(Array.from(groupedBySubject.entries()).map(([subjectKey, subtopicMap]) => ({
        subjectKey,
        subtopics: shuffle(Array.from(subtopicMap.entries()).map(([subtopicKey, queue]) => ({
            subtopicKey,
            queue,
        }))),
    })));

    const sampled = [];
    while (sampled.length < targetCount && subjectBuckets.length > 0) {
        const subjectBucket = subjectBuckets.shift();
        const question = takeFromBalancedSubject(subjectBucket);
        if (question) {
            sampled.push(question);
        }
        if (subjectBucket.subtopics.length > 0) {
            subjectBuckets.push(subjectBucket);
        }
    }

    return sampled;
};

const clampYear = (value, fallback) => {
    const parsed = Number.parseInt(String(value ?? ""), 10);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const clampQuestionCount = (value) => (
    Math.max(1, Math.min(65, Number.parseInt(String(value || "1"), 10) || 1))
);

const normalizeSetupTypes = (rawTypes = []) => {
    const values = Array.isArray(rawTypes) ? rawTypes : [];
    const normalized = values
        .map((type) => String(type || "").trim().toUpperCase())
        .filter((type) => TYPE_OPTIONS.includes(type));
    return TYPE_OPTIONS.filter((type) => normalized.includes(type));
};

const computeDurationForCustomCount = (rawCount) => {
    const count = clampQuestionCount(rawCount);
    if (count === 65) return 180;
    if (count === 25) return 70;
    if (count === 15) return 40;

    if (count < 15) {
        return Math.max(10, Math.round((40 / 15) * count));
    }

    if (count < 25) {
        const ratio = (count - 15) / (25 - 15);
        return Math.round(40 + ratio * (70 - 40));
    }

    const ratio = (count - 25) / (65 - 25);
    return Math.round(70 + ratio * (180 - 70));
};

const formatSectionAvailability = (gaCount, csCount) => `${gaCount} GA / ${csCount} CS`;
const formatSectionRequirement = (gaCount, csCount, questionCount = null) => {
    const total = Number.isFinite(Number(questionCount))
        ? Number(questionCount)
        : Number(gaCount || 0) + Number(csCount || 0);
    if (!Number.isFinite(total) || total <= 0) {
        return `${gaCount} GA / ${csCount} CS`;
    }
    return `${gaCount} GA / ${csCount} CS (${total} Questions)`;
};

const APTITUDE_SUBJECT_SLUGS = new Set(["english", "quant", "mathematics", "reasoning", "general-aptitude", "ga"]);
const SPECIAL_APTITUDE_SLUGS = new Set(["english", "quant", "reasoning"]);
const LEGACY_SUBJECT_SLUG = "legacy-other";
const VALID_MOCK_SOLVED_FILTERS = new Set([
    "unsolved",
    "all",
    "solved_only",
    "incorrect_only",
    "bookmarked_only",
]);

const parseCustomMockPresetFromSearch = (search = "", selectedBranches = ["cse"]) => {
    const params = new URLSearchParams(String(search || ""));
    const rawStage = String(params.get("stage") || "").trim().toLowerCase();
    const rawMode = String(params.get("mode") || "").trim().toLowerCase();
    const rawSubjects = String(params.get("subjects") || "").trim();
    const rawSubtopics = String(params.get("subtopics") || "").trim();
    const rawSolvedFilter = String(params.get("solvedFilter") || "").trim().toLowerCase();
    const rawCount = String(params.get("count") || "").trim();
    const rawGa = String(params.get("ga") || "").trim();
    const rawHistoryId = String(params.get("historyId") || "").trim();

    if (rawStage === "exam" || rawStage === "review" || rawHistoryId) {
        return null;
    }

    const hasPreset = rawMode === "custom"
        || Boolean(rawSubjects)
        || Boolean(rawSubtopics)
        || Boolean(rawSolvedFilter)
        || Boolean(rawCount);

    if (!hasPreset) {
        return null;
    }

    const parsedSubjects = rawSubjects
        ? Array.from(new Set(
            rawSubjects
                .split(",")
                .map((s) => normalizeMockSubjectKey(s))
                .filter(Boolean)
        ))
        : [];

    const hasGaSlug = parsedSubjects.some(
        (s) => s === "ga" || s === "general-aptitude" || s === "da:general-aptitude"
    );
    const hasSpecialAptitudeSlug = parsedSubjects.some((s) => SPECIAL_APTITUDE_SLUGS.has(s));

    let includeGeneralAptitude = parsedSubjects.length === 0 ? true : (hasGaSlug || hasSpecialAptitudeSlug);
    if (rawGa === "1") includeGeneralAptitude = true;
    else if (rawGa === "0") includeGeneralAptitude = false;

    const includeSpecialAptitude = hasSpecialAptitudeSlug;

    const safeSelectedBranches = Array.isArray(selectedBranches) && selectedBranches.length > 0
        ? selectedBranches
        : ["cse"];
    const requestedTracks = new Set();
    parsedSubjects.forEach((slug) => {
        if (APTITUDE_SUBJECT_SLUGS.has(slug) || slug === "ga" || slug === "general-aptitude") {
            return;
        }
        const slugTrack = getTrackForSubjectSlug(slug);
        const normalizedTrack = slugTrack === "cs" ? "cse" : slugTrack;
        if (normalizedTrack && safeSelectedBranches.includes(normalizedTrack)) {
            requestedTracks.add(normalizedTrack);
        }
    });
    const hasOnlyAptitudeSubjects = parsedSubjects.length > 0 && parsedSubjects.every(
        (slug) => APTITUDE_SUBJECT_SLUGS.has(slug) || slug === "ga" || slug === "general-aptitude" || slug === "da:general-aptitude"
    );
    const enabledTracks = hasOnlyAptitudeSubjects
        ? []
        : (requestedTracks.size > 0
            ? Array.from(requestedTracks)
            : [...safeSelectedBranches]);

    const selectedSubjects = parsedSubjects.length > 0
        ? (includeGeneralAptitude && rawGa === "1" && !hasGaSlug && !hasSpecialAptitudeSlug
            ? [...parsedSubjects, "ga"]
            : parsedSubjects)
        : ["ga"];

    const parsedSubtopics = rawSubtopics
        ? Array.from(new Set(rawSubtopics.split(",").map((s) => s.trim()).filter(Boolean)))
        : [];
    const scopedSubtopics = parsedSubtopics.map((st) => {
        if (st.includes("::")) return st;
        if (parsedSubjects.length === 1 && !APTITUDE_SUBJECT_SLUGS.has(parsedSubjects[0])) {
            return `${parsedSubjects[0]}::${st}`;
        }
        return st;
    });

    const solvedFilter = VALID_MOCK_SOLVED_FILTERS.has(rawSolvedFilter) ? rawSolvedFilter : "unsolved";
    const parsedCount = Number.parseInt(rawCount, 10);
    const customCount = Number.isFinite(parsedCount) && parsedCount >= 1 && parsedCount <= 65
        ? parsedCount
        : 25;

    const firstExpandableSubject = selectedSubjects.find((s) => s !== "ga" && s !== "general-aptitude") || null;

    return {
        searchKey: String(search || ""),
        kindId: "custom",
        enabledTracks,
        includeGeneralAptitude,
        includeSpecialAptitude,
        selectedSubjects,
        selectedSubtopics: scopedSubtopics,
        expandedSubjectSlug: firstExpandableSubject,
        solvedFilter,
        customCount,
        requiresAptitudeLoad: includeSpecialAptitude,
    };
};

const resolveMockQuestionYear = (question = {}, questionMeta = null) => {
    const candidates = [question?.exam?.year, question?.year, questionMeta?.year];
    for (const candidate of candidates) {
        const parsed = Number.parseInt(String(candidate ?? ""), 10);
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return 0;
};

const readIncorrectQuestionKeySet = () => {
    const keys = new Set();
    if (typeof window === "undefined") {
        return keys;
    }

    [
        PRACTICE_PROGRESS_STORAGE_KEY,
        DA_PROGRESS_STORAGE_KEY,
        ISRO_PROGRESS_STORAGE_KEY,
        UGCNET_PROGRESS_STORAGE_KEY,
        APTITUDE_PROGRESS_STORAGE_KEY,
    ].forEach((storageKey) => {
        const progress = readPracticeProgress(window.localStorage, storageKey);
        Object.entries(progress || {}).forEach(([key, entry]) => {
            if (!entry || typeof entry !== "object") return;
            const cleanKey = String(key || "").trim();
            if (!cleanKey) return;
            if (Number(entry.attempts || 0) > 0 && (entry.correct === false || Number(entry.incorrectAttempts || 0) > 0)) {
                keys.add(cleanKey);
            }
        });
    });

    try {
        const history = readMockTestHistory(window.localStorage);
        (Array.isArray(history) ? history : []).forEach((attempt) => {
            (Array.isArray(attempt?.incorrectQuestions) ? attempt.incorrectQuestions : []).forEach((rec) => {
                const uid = String(rec?.questionUid || "").trim();
                if (uid) keys.add(uid);
            });
        });
    } catch {
        // Non-fatal
    }

    return keys;
};

const pruneOrphanedSubtopics = (selectedSubjects = [], selectedSubtopics = [], structuredSubtopics = {}) => {
    if (!Array.isArray(selectedSubtopics) || selectedSubtopics.length === 0) {
        return [];
    }
    const activeSubjectSet = new Set((Array.isArray(selectedSubjects) ? selectedSubjects : []).map(normalizeMockSubjectKey));
    const validBareSubtopics = new Set();

    activeSubjectSet.forEach((subjectSlug) => {
        const directSubtopics = structuredSubtopics?.[subjectSlug] || [];
        directSubtopics.forEach((st) => {
            if (st?.slug) validBareSubtopics.add(st.slug);
        });
        const taxSubtopics = getSubjectAllSubtopicSlugs({ slug: subjectSlug }, structuredSubtopics);
        taxSubtopics.forEach((slug) => validBareSubtopics.add(slug));
    });

    return selectedSubtopics.filter((entry) => {
        const token = String(entry || "").trim();
        if (!token) return false;
        const sepIdx = token.indexOf("::");
        if (sepIdx !== -1) {
            const parentSlug = normalizeMockSubjectKey(token.slice(0, sepIdx));
            const subSlug = token.slice(sepIdx + 2);
            if (!activeSubjectSet.has(parentSlug) || !subSlug) return false;
            const parentDirect = new Set((structuredSubtopics?.[parentSlug] || []).map((st) => st?.slug).filter(Boolean));
            const parentTax = getSubjectAllSubtopicSlugs({ slug: parentSlug }, structuredSubtopics);
            return parentDirect.size === 0 && parentTax.size === 0 ? true : (parentDirect.has(subSlug) || parentTax.has(subSlug));
        }
        return validBareSubtopics.has(token);
    });
};

const isIncorrectQuestion = (question = {}, incorrectKeySet = new Set(), solvedQuestionSet = new Set()) => {
    if (isSolvedQuestion(question, solvedQuestionSet)) {
        return false;
    }
    const storageKey = AnswerService.getStorageKeyForQuestion(question);
    if (storageKey && incorrectKeySet.has(String(storageKey).trim())) {
        return true;
    }
    const uid = String(question?.question_uid || "").trim();
    return uid ? incorrectKeySet.has(uid) : false;
};

const hasHydratedQuestionPayload = (question = {}) => {
    const stem = String(question?.question || question?.preview || "").trim();
    const hasOptions = Array.isArray(question?.options) && question.options.length > 0;
    const hasNormalizedOptions = Array.isArray(question?.normalizedOptions) && question.normalizedOptions.length > 0;
    return stem.length > 0 || hasOptions || hasNormalizedOptions;
};

const buildDefaultSetupState = (minYear, maxYear, kindId = "", selectedPaperYearSetKey = "", defaultTracks = ["cse"]) => ({
    minYear,
    maxYear,
    yearFilterMode: "all",
    yearRangeStart: minYear,
    yearRangeEnd: maxYear,
    enabledTracks: Array.isArray(defaultTracks) && defaultTracks.length > 0 ? [...defaultTracks] : ["cse"],
    includeGeneralAptitude: true,
    includeSpecialAptitude: false,
    selectedSubjects: ["ga"],
    selectedSubtopics: [],
    expandedSubjectSlug: null,
    selectedTypes: [...TYPE_OPTIONS],
    selectedPaperYearSetKey,
    customCount: 25,
    solvedFilter: "unsolved",
    customDurationMode: "adaptive",
    customDurationMinutes: 180,
    customTitle: "",
});

const splitByCatalogSection = (rows = [], questionMetaByUid = {}) => {
    const gaQuestions = [];
    const csQuestions = [];

    rows.forEach((question) => {
        const questionUid = String(question?.question_uid || "").trim();
        const questionMeta = questionMetaByUid[questionUid];
        if (isTrueGaQuestion(question, questionMeta)) {
            gaQuestions.push(question);
        } else {
            csQuestions.push(question);
        }
    });

    return { gaQuestions, csQuestions };
};

const resolveCountBasedSectionTargets = (count = 0, gaAvailable = 0, csAvailable = 0) => {
    const requestedCount = Math.max(0, Number.parseInt(String(count || 0), 10) || 0);
    const targetCount = Math.min(requestedCount, gaAvailable + csAvailable);
    if (targetCount <= 0) {
        return { gaTarget: 0, csTarget: 0 };
    }
    if (gaAvailable <= 0) {
        return { gaTarget: 0, csTarget: Math.min(targetCount, csAvailable) };
    }
    if (csAvailable <= 0) {
        return { gaTarget: Math.min(targetCount, gaAvailable), csTarget: 0 };
    }
    if (targetCount === 1) {
        return csAvailable >= gaAvailable ? { gaTarget: 0, csTarget: 1 } : { gaTarget: 1, csTarget: 0 };
    }

    const totalPatternCount = MOCK_SECTION_COUNTS.GA + MOCK_SECTION_COUNTS.CS;
    let gaTarget = Math.round((targetCount * MOCK_SECTION_COUNTS.GA) / totalPatternCount);
    gaTarget = Math.max(1, Math.min(gaTarget, gaAvailable, targetCount - 1));
    let csTarget = Math.min(csAvailable, targetCount - gaTarget);
    let remaining = targetCount - gaTarget - csTarget;

    if (remaining > 0) {
        const extraGa = Math.min(remaining, gaAvailable - gaTarget);
        gaTarget += extraGa;
        remaining -= extraGa;
    }
    if (remaining > 0) {
        const extraCs = Math.min(remaining, csAvailable - csTarget);
        csTarget += extraCs;
    }

    return { gaTarget, csTarget };
};

const APTITUDE_BASE_SUBJECTS = [
    { slug: "ga", label: "General Aptitude" },
    { slug: "english", label: "English" },
    { slug: "quant", label: "Quant" },
    { slug: "reasoning", label: "Reasoning" },
];

const buildSubjectOptions = (rows = [], structuredTags = {}) => {
    const bySlug = new Map();
    const baseSubjects = [
        ...(Array.isArray(structuredTags?.subjects) ? structuredTags.subjects : []),
        ...APTITUDE_BASE_SUBJECTS,
    ];
    baseSubjects.forEach((sub) => {
        if (!sub?.slug) return;
        const normSlug = normalizeMockSubjectKey(sub.slug);
        bySlug.set(normSlug, {
            slug: normSlug,
            label: CANONICAL_CSE_SUBJECT_LABELS[normSlug] || sub.label || normSlug,
            count: 0,
        });
    });

    rows.forEach((question) => {
        const slug = getQuestionSubjectKey(question);
        if (!slug) {
            return;
        }
        const label = getQuestionSubjectLabel(question);
        const current = bySlug.get(slug);
        bySlug.set(slug, {
            slug,
            label: current?.label || label,
            count: (current?.count || 0) + 1,
        });
    });
    return Array.from(bySlug.values()).sort((left, right) => left.label.localeCompare(right.label));
};

const sortByCatalogOrder = (rows = [], questionMetaByUid = {}) => (
    [...rows].sort((left, right) => {
        const leftMeta = questionMetaByUid[left?.question_uid] || {};
        const rightMeta = questionMetaByUid[right?.question_uid] || {};
        if ((leftMeta.orderIndex || 0) !== (rightMeta.orderIndex || 0)) {
            return (leftMeta.orderIndex || 0) - (rightMeta.orderIndex || 0);
        }
        return String(left?.question_uid || "").localeCompare(String(right?.question_uid || ""));
    })
);

export const buildCustomMockSelection = (rows = [], count = 0, questionMetaByUid = {}) => {
    // 1. Deduplicate input rows by question_uid
    const seenUids = new Set();
    const uniqueRows = [];
    for (const row of rows) {
        const uid = String(row?.question_uid || "").trim();
        if (uid && !seenUids.has(uid)) {
            seenUids.add(uid);
            uniqueRows.push(row);
        } else if (!uid) {
            uniqueRows.push(row);
        }
    }

    // 2. Split into GA and CS sections
    const sections = splitByCatalogSection(uniqueRows, questionMetaByUid);
    const targets = resolveCountBasedSectionTargets(
        count,
        sections.gaQuestions.length,
        sections.csQuestions.length
    );

    // 3. Subject-Stratified Uniform Sampling within each section
    const getSubjectKey = (question) => getQuestionSubjectKey(question);

    return {
        gaQuestions: sampleSubjectStratifiedQuestions(sections.gaQuestions, targets.gaTarget, { getSubjectKey }),
        csQuestions: sampleSubjectStratifiedQuestions(sections.csQuestions, targets.csTarget, { getSubjectKey }),
    };
};

const buildCountBasedSelection = (rows = [], count = 0, questionMetaByUid = {}) => {
    const sections = splitByCatalogSection(rows, questionMetaByUid);
    const targets = resolveCountBasedSectionTargets(
        count,
        sections.gaQuestions.length,
        sections.csQuestions.length
    );
    return {
        gaQuestions: balancedSample(sections.gaQuestions, targets.gaTarget),
        csQuestions: balancedSample(sections.csQuestions, targets.csTarget),
    };
};

const buildStrictGeneratedSelection = (rows = [], questionMetaByUid = {}) => {
    const sections = splitByCatalogSection(rows, questionMetaByUid);
    if (
        sections.gaQuestions.length < MOCK_SECTION_COUNTS.GA
        || sections.csQuestions.length < MOCK_SECTION_COUNTS.CS
    ) {
        return null;
    }

    return {
        gaQuestions: balancedSample(sections.gaQuestions, MOCK_SECTION_COUNTS.GA),
        csQuestions: balancedSample(sections.csQuestions, MOCK_SECTION_COUNTS.CS),
    };
};

export const isSolvedQuestion = (question = {}, solvedQuestionSet = new Set()) => {
    const storageKey = AnswerService.getStorageKeyForQuestion(question);
    if (storageKey && solvedQuestionSet.has(String(storageKey).trim())) {
        return true;
    }

    const uid = String(question?.question_uid || "").trim();
    return uid ? solvedQuestionSet.has(uid) : false;
};

export const isBookmarkedQuestion = (question = {}, bookmarkedQuestionSet = new Set()) => {
    const storageKey = AnswerService.getStorageKeyForQuestion(question);
    if (storageKey && bookmarkedQuestionSet.has(String(storageKey).trim())) {
        return true;
    }

    const uid = String(question?.question_uid || "").trim();
    return uid ? bookmarkedQuestionSet.has(uid) : false;
};

const MockTestShell = ({ onExit, initialStage = "setup", historyId = "", onStageChange }) => {
    const {
        attemptError,
        attemptMeta,
        aptitudeMockLoading = false,
        catalogError,
        catalogLoading,
        clearAttemptError,
        endMockTest,
        openHistoryReview,
        loadAptitudeQuestions,
        goToNext,
        goToPrevious,
        mockQuestionPool = null,
        paperCatalog,
        questionMetaByUid,
        questions,
        readyPapers,
        resultSummary,
        startTest,
        testActive,
        testSubmitted,
    } = useMockTest();
    const {
        allQuestions,
        mockEligibleQuestions,
        structuredTags,
        isInitialized,
        activeSolvedQuestionIds = [],
        activeBookmarkedQuestionIds = [],
    } = useFilterState();
    const baseMockQuestions = mockEligibleQuestions ?? allQuestions;
    const location = useLocation();
    const resolvedHistoryId = String(
        historyId || new URLSearchParams(location?.search || "").get("historyId") || ""
    ).trim();

    const [isDesktop, setIsDesktop] = useState(() => {
        if (typeof window === "undefined") return true;
        return window.innerWidth >= 1024;
    });
    const initialPreset = useMemo(() => {
        if (resolvedHistoryId && initialStage === "review") return null;
        if (testSubmitted || hasActiveAttemptInStorage() || (initialStage === "exam" && testActive)) return null;
        return parseCustomMockPresetFromSearch(location?.search || "", readBranchPreferences().selectedBranches);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const appliedPresetSearchRef = useRef(initialPreset ? initialPreset.searchKey : "");

    const [step, setStep] = useState(() => {
        if (resolvedHistoryId && initialStage === "review") return "review";
        if (testSubmitted) return "result";
        if (hasActiveAttemptInStorage() || (initialStage === "exam" && testActive)) return "exam";
        return initialPreset ? "setup" : "portal";
    });
    const [historyReviewLoading, setHistoryReviewLoading] = useState(() => Boolean(resolvedHistoryId && initialStage === "review"));
    const [historyReviewError, setHistoryReviewError] = useState("");
    const [startError, setStartError] = useState("");
    const [progressRevision, setProgressRevision] = useState(0);
    const [historyCount, setHistoryCount] = useState(() => readMockTestHistory().length);
    const loadedHistoryReviewIdRef = useRef("");
    const [selectedKindId, setSelectedKindId] = useState(() => (initialPreset ? "custom" : DEFAULT_MOCK_KIND_ID));
    const [branchPreferences, setBranchPreferences] = useState(() => readBranchPreferences());

    useEffect(() => {
        if (typeof window === "undefined") return;
        const handleBranchChange = () => {
            setBranchPreferences(readBranchPreferences());
        };
        window.addEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
        return () => window.removeEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
    }, []);

    const selectedBranches = useMemo(() => {
        const branches = branchPreferences?.selectedBranches;
        return Array.isArray(branches) && branches.length > 0 ? branches : ["cse"];
    }, [branchPreferences]);

    const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
    const [isReattemptMode, setIsReattemptMode] = useState(false);
    const [reattemptResponses, setReattemptResponses] = useState({});
    const [isPaletteCollapsed, setIsPaletteCollapsed] = useState(() => {
        if (typeof window === "undefined") return false;
        return window.localStorage.getItem(PALETTE_COLLAPSE_STORAGE_KEY) === "1";
    });

    useEffect(() => {
        if (step !== "review") {
            setIsReattemptMode(false);
            setReattemptResponses({});
        }
    }, [step]);

    useEffect(() => {
        setIsReattemptMode(false);
        setReattemptResponses({});
    }, [resolvedHistoryId]);

    const handleReattemptResponseChange = useCallback((questionUid, nextValue) => {
        const cleanUid = String(questionUid || "").trim();
        if (!cleanUid) return;
        setReattemptResponses((prev) => ({
            ...prev,
            [cleanUid]: nextValue,
        }));
    }, []);
    const navigate = useNavigate();
    const calculatorButtonRef = useRef(null);
    const exitInProgressRef = useRef(false);
    const [isStartingExam, setIsStartingExam] = useState(false);
    const [setupState, setSetupState] = useState(() => {
        const defaults = buildDefaultSetupState(2000, 2025, "", "", readBranchPreferences().selectedBranches);
        if (!initialPreset) return defaults;
        return {
            ...defaults,
            enabledTracks: initialPreset.enabledTracks,
            includeGeneralAptitude: initialPreset.includeGeneralAptitude,
            includeSpecialAptitude: initialPreset.includeSpecialAptitude,
            selectedSubjects: initialPreset.selectedSubjects,
            selectedSubtopics: initialPreset.selectedSubtopics,
            expandedSubjectSlug: initialPreset.expandedSubjectSlug,
            solvedFilter: initialPreset.solvedFilter,
            customCount: initialPreset.customCount,
        };
    });
    const setupStateRef = useRef(setupState);
    setupStateRef.current = setupState;

    // Load special aptitude pool if initial URL preset requested English / Quant / Reasoning
    useEffect(() => {
        if (initialPreset?.requiresAptitudeLoad && typeof loadAptitudeQuestions === "function") {
            void loadAptitudeQuestions();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Apply custom preset when navigating to a new /mock?stage=setup&mode=custom&... URL while mounted
    useEffect(() => {
        if (resolvedHistoryId || testActive || testSubmitted || hasActiveAttemptInStorage()) {
            return;
        }
        const currentSearch = String(location?.search || "");
        if (!currentSearch || currentSearch === appliedPresetSearchRef.current) {
            return;
        }
        const nextPreset = parseCustomMockPresetFromSearch(currentSearch, selectedBranches);
        if (!nextPreset) {
            return;
        }
        appliedPresetSearchRef.current = currentSearch;
        setSelectedKindId("custom");
        setStep("setup");
        setSetupState((prev) => ({
            ...prev,
            enabledTracks: nextPreset.enabledTracks,
            includeGeneralAptitude: nextPreset.includeGeneralAptitude,
            includeSpecialAptitude: nextPreset.includeSpecialAptitude,
            selectedSubjects: nextPreset.selectedSubjects,
            selectedSubtopics: nextPreset.selectedSubtopics,
            expandedSubjectSlug: nextPreset.expandedSubjectSlug,
            solvedFilter: nextPreset.solvedFilter,
            customCount: nextPreset.customCount,
        }));
        if (nextPreset.requiresAptitudeLoad && typeof loadAptitudeQuestions === "function") {
            void loadAptitudeQuestions();
        }
    }, [loadAptitudeQuestions, location?.search, resolvedHistoryId, selectedBranches, testActive, testSubmitted]);

    useEffect(() => {
        setSetupState((prev) => {
            const currentEnabled = Array.isArray(prev.enabledTracks) ? prev.enabledTracks : ["cse"];
            const nextEnabled = currentEnabled.filter((t) => selectedBranches.includes(t));
            const safeEnabled = currentEnabled.length === 0
                ? []
                : (nextEnabled.length > 0 ? nextEnabled : [...selectedBranches]);

            const currentSubjects = Array.isArray(prev.selectedSubjects) ? prev.selectedSubjects : [];
            const safeSubjects = currentSubjects.filter((s) => {
                if (APTITUDE_SUBJECT_SLUGS.has(s) || s === "ga" || s === "general-aptitude") return true;
                if (s.startsWith("da:")) return selectedBranches.includes("da");
                if (s.startsWith("ec-") || s.startsWith("ec:")) return selectedBranches.includes("ec");
                if (s.startsWith("ee-") || s.startsWith("ee:")) return selectedBranches.includes("ee");
                if (s.startsWith("me-") || s.startsWith("me:")) return selectedBranches.includes("me");
                if (s.startsWith("ce-") || s.startsWith("ce:")) return selectedBranches.includes("ce");
                return selectedBranches.includes("cse");
            });

            if (safeEnabled.length === currentEnabled.length && safeSubjects.length === currentSubjects.length) {
                return prev;
            }

            return {
                ...prev,
                enabledTracks: safeEnabled,
                selectedSubjects: safeSubjects,
            };
        });
    }, [selectedBranches]);

    useEffect(() => {
        // Enforce strict exam daytime light-mode lock during mock test session
        const previousTheme = typeof document !== "undefined"
            ? document.documentElement.getAttribute("data-theme")
            : null;
        applyDocumentTheme("light");

        return () => {
            // Restore user's preferred theme when navigating away
            if (previousTheme) {
                applyDocumentTheme(previousTheme);
            } else {
                const { theme } = resolveInitialTheme();
                applyDocumentTheme(theme);
            }
        };
    }, []);

    useEffect(() => {
        const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        window.localStorage.setItem(PALETTE_COLLAPSE_STORAGE_KEY, isPaletteCollapsed ? "1" : "0");
    }, [isPaletteCollapsed]);

    useEffect(() => {
        const handleToggleCalculator = () => {
            setIsCalculatorOpen((prev) => !prev);
        };

        const handleKeyDown = (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                handleToggleCalculator();
            }
            if (event.key === "Escape") {
                setIsCalculatorOpen(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener(TOGGLE_CALCULATOR_EVENT, handleToggleCalculator);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener(TOGGLE_CALCULATOR_EVENT, handleToggleCalculator);
        };
    }, []);

    // Guard against accidental tab close / reload during an active exam
    useEffect(() => {
        if (!testActive) {
            return;
        }
        const handleBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, [testActive]);

    useEffect(() => {
        if (!testActive) {
            return;
        }

        clearAttemptError();
        setSelectedKindId(String(attemptMeta?.kindId || ""));
        setStep("exam");
    }, [attemptMeta?.kindId, clearAttemptError, testActive]);

    useEffect(() => {
        if (typeof window === "undefined") return undefined;
        const refreshHistoryCount = () => {
            setHistoryCount(readMockTestHistory().length);
            setProgressRevision((v) => v + 1);
        };
        const refreshProgress = () => {
            setProgressRevision((v) => v + 1);
        };
        window.addEventListener("gateqa:mock-history-updated", refreshHistoryCount);
        window.addEventListener("gateqa:progress-updated", refreshProgress);
        window.addEventListener("gateqa:sync-complete", refreshProgress);
        window.addEventListener("storage", refreshHistoryCount);
        return () => {
            window.removeEventListener("gateqa:mock-history-updated", refreshHistoryCount);
            window.removeEventListener("gateqa:progress-updated", refreshProgress);
            window.removeEventListener("gateqa:sync-complete", refreshProgress);
            window.removeEventListener("storage", refreshHistoryCount);
        };
    }, []);

    const openHistoryReviewRef = useRef(openHistoryReview);
    openHistoryReviewRef.current = openHistoryReview;

    useEffect(() => {
        if (!resolvedHistoryId) {
            loadedHistoryReviewIdRef.current = "";
            setHistoryReviewLoading(false);
            setHistoryReviewError("");
            return undefined;
        }
        if (loadedHistoryReviewIdRef.current === resolvedHistoryId) {
            return undefined;
        }

        let cancelled = false;
        let completed = false;
        loadedHistoryReviewIdRef.current = resolvedHistoryId;
        setHistoryReviewError("");
        setHistoryReviewLoading(true);

        (async () => {
            try {
                const targetEntry = readMockTestHistory().find((entry) => entry.id === resolvedHistoryId);
                if (!targetEntry) {
                    if (!cancelled) {
                        setHistoryReviewError("Saved mock attempt was not found in Mock History.");
                        setStep("portal");
                    }
                    return;
                }
                const loadFn = openHistoryReviewRef.current;
                const ok = typeof loadFn === "function"
                    ? await loadFn(targetEntry)
                    : false;
                if (!cancelled) {
                    if (ok) {
                        setStep("review");
                    } else {
                        setHistoryReviewError("Unable to load saved mock questions for exam review.");
                        setStep("portal");
                    }
                }
            } catch (err) {
                if (!cancelled) {
                    setHistoryReviewError(err?.message || "Unable to load saved mock review.");
                    setStep("portal");
                }
            } finally {
                completed = true;
                if (!cancelled) {
                    setHistoryReviewLoading(false);
                }
            }
        })();

        return () => {
            cancelled = true;
            if (!completed && loadedHistoryReviewIdRef.current === resolvedHistoryId) {
                loadedHistoryReviewIdRef.current = "";
            }
        };
    }, [resolvedHistoryId]);

    useEffect(() => {
        if (exitInProgressRef.current || historyReviewLoading) {
            return;
        }
        if (testSubmitted && step !== "review" && step !== "result") {
            setStep("result");
        }
    }, [historyReviewLoading, step, testSubmitted]);

    useEffect(() => {
        if (exitInProgressRef.current || historyReviewLoading || resolvedHistoryId) {
            return;
        }
        if (
            !testActive
            && !testSubmitted
            && questions.length === 0
            && (step === "exam" || step === "review" || step === "result")
        ) {
            if (!hasActiveAttemptInStorage()) {
                setStep("portal");
            }
        }
    }, [historyReviewLoading, questions.length, resolvedHistoryId, step, testActive, testSubmitted]);

    useEffect(() => {
        if (!onStageChange) {
            return;
        }
        if (exitInProgressRef.current) {
            return;
        }
        if (resolvedHistoryId && (historyReviewLoading || step === "review" || step === "result")) {
            onStageChange("review", resolvedHistoryId);
            return;
        }
        if (step === "portal" && hasActiveAttemptInStorage()) {
            return;
        }
        onStageChange(step === "exam" || step === "review" ? "exam" : "setup");
    }, [historyReviewLoading, onStageChange, resolvedHistoryId, step]);

    useEffect(() => {
        if (exitInProgressRef.current || historyReviewLoading || resolvedHistoryId) {
            return;
        }
        if (initialStage === "setup" && !testActive && !testSubmitted && !hasActiveAttemptInStorage()) {
            setStep((prev) => (prev === "exam" || prev === "review" ? "portal" : prev));
        }
    }, [historyReviewLoading, initialStage, resolvedHistoryId, testActive, testSubmitted]);

    const selectedKind = useMemo(
        () => MOCK_KIND_OPTIONS.find((kind) => kind.id === selectedKindId) || null,
        [selectedKindId]
    );
    const solvedQuestionSet = useMemo(
        () => new Set((Array.isArray(activeSolvedQuestionIds) ? activeSolvedQuestionIds : []).map((uid) => String(uid || "").trim()).filter(Boolean)),
        [activeSolvedQuestionIds]
    );
    const bookmarkedQuestionSet = useMemo(
        () => new Set((Array.isArray(activeBookmarkedQuestionIds) ? activeBookmarkedQuestionIds : []).map((uid) => String(uid || "").trim()).filter(Boolean)),
        [activeBookmarkedQuestionIds]
    );
    const incorrectQuestionKeySet = useMemo(
        () => readIncorrectQuestionKeySet(),
        [progressRevision]
    );
    const solvedFilter = setupState.solvedFilter || "unsolved";

    const scorableQuestions = useMemo(
        () => {
            const pool = Array.isArray(mockQuestionPool) && mockQuestionPool.length > 0
                ? mockQuestionPool
                : baseMockQuestions;
            return pool.filter((question) => {
                const questionUid = String(question?.question_uid || "").trim();
                const questionMeta = questionMetaByUid[questionUid];
                return validateMockQuestionForPool({
                    question,
                    questionMeta,
                    answerRecord: AnswerService.getAnswerForQuestion(question),
                }).valid;
            });
        },
        [baseMockQuestions, mockQuestionPool, questionMetaByUid]
    );
    const generatedScorableQuestions = useMemo(
        () => {
            if (solvedFilter === "all") {
                return scorableQuestions;
            }
            if (solvedFilter === "solved_only") {
                return scorableQuestions.filter((question) => isSolvedQuestion(question, solvedQuestionSet));
            }
            if (solvedFilter === "incorrect_only") {
                return scorableQuestions.filter((question) => (
                    isIncorrectQuestion(question, incorrectQuestionKeySet, solvedQuestionSet)
                ));
            }
            if (solvedFilter === "bookmarked_only") {
                return scorableQuestions.filter((question) => isBookmarkedQuestion(question, bookmarkedQuestionSet));
            }
            // default: "unsolved"
            return scorableQuestions.filter((question) => !isSolvedQuestion(question, solvedQuestionSet));
        },
        [solvedFilter, scorableQuestions, solvedQuestionSet, incorrectQuestionKeySet, bookmarkedQuestionSet]
    );

    const combinedStructuredTags = useMemo(() => {
        const aptTags = AptitudeQuestionService.loaded && typeof AptitudeQuestionService.getStructuredTags === "function"
            ? AptitudeQuestionService.getStructuredTags()
            : {};
        const daTags = (selectedBranches.includes("da") && DaQuestionService.loaded && typeof DaQuestionService.getStructuredTags === "function")
            ? DaQuestionService.getStructuredTags()
            : {};

        const branchTagsList = ["ec", "ee", "me", "ce"]
            .filter((branch) => selectedBranches.includes(branch))
            .map((branch) => {
                return BranchQuestionService.isLoaded(branch)
                    ? BranchQuestionService.getStructuredTags(branch)
                    : {};
            });

        const cseStructuredTags = selectedBranches.includes("cse")
            ? (structuredTags || {})
            : { subjects: [], structuredSubtopics: {}, structuredTopics: {} };

        const candidateMinYears = [];
        const candidateMaxYears = [];
        const collectYearBounds = (tagsObj) => {
            if (Number.isFinite(Number(tagsObj?.minYear)) && Number(tagsObj?.minYear) > 1900) {
                candidateMinYears.push(Number(tagsObj.minYear));
            }
            if (Number.isFinite(Number(tagsObj?.maxYear)) && Number(tagsObj?.maxYear) > 1900) {
                candidateMaxYears.push(Number(tagsObj.maxYear));
            }
        };
        if (selectedBranches.includes("cse")) collectYearBounds(structuredTags);
        if (selectedBranches.includes("da")) collectYearBounds(daTags);
        branchTagsList.forEach(collectYearBounds);

        const derivedMinYear = candidateMinYears.length > 0 ? Math.min(...candidateMinYears) : (structuredTags?.minYear || 2000);
        const derivedMaxYear = candidateMaxYears.length > 0 ? Math.max(...candidateMaxYears) : (structuredTags?.maxYear || 2025);

        return {
            ...structuredTags,
            minYear: derivedMinYear,
            maxYear: derivedMaxYear,
            subjects: [
                ...(cseStructuredTags?.subjects || []),
                ...(aptTags?.subjects || []),
                ...(daTags?.subjects || []),
                ...branchTagsList.flatMap((bt) => bt?.subjects || []),
            ],
            structuredSubtopics: {
                ...(cseStructuredTags?.structuredSubtopics || {}),
                ...(aptTags?.structuredSubtopics || {}),
                ...(daTags?.structuredSubtopics || {}),
                ...branchTagsList.reduce((acc, bt) => ({ ...acc, ...(bt?.structuredSubtopics || {}) }), {}),
            },
            structuredTopics: {
                ...(cseStructuredTags?.structuredTopics || {}),
                ...(aptTags?.structuredTopics || {}),
                ...(daTags?.structuredTopics || {}),
                ...branchTagsList.reduce((acc, bt) => ({ ...acc, ...(bt?.structuredTopics || {}) }), {}),
            },
        };
    }, [structuredTags, mockQuestionPool, selectedBranches]);

    useEffect(() => {
        if (!isInitialized) {
            return;
        }
        const nextMinYear = Number(combinedStructuredTags?.minYear || 2000);
        const nextMaxYear = Math.max(nextMinYear, Number(combinedStructuredTags?.maxYear || 2025));
        setSetupState((prev) => {
            const wasAtDefaultStart = prev.yearRangeStart === "" || Number(prev.yearRangeStart) === Number(prev.minYear);
            const wasAtDefaultEnd = prev.yearRangeEnd === "" || Number(prev.yearRangeEnd) === Number(prev.maxYear);
            const currentStart = clampYear(prev.yearRangeStart, nextMinYear);
            const currentEnd = clampYear(prev.yearRangeEnd, nextMaxYear);
            const nextStart = wasAtDefaultStart
                ? nextMinYear
                : Math.max(nextMinYear, Math.min(nextMaxYear, currentStart));
            const nextEnd = wasAtDefaultEnd
                ? nextMaxYear
                : Math.max(nextStart, Math.min(nextMaxYear, currentEnd));

            if (
                prev.minYear === nextMinYear
                && prev.maxYear === nextMaxYear
                && prev.yearRangeStart === nextStart
                && prev.yearRangeEnd === nextEnd
            ) {
                return prev;
            }
            return {
                ...prev,
                minYear: nextMinYear,
                maxYear: nextMaxYear,
                yearRangeStart: nextStart,
                yearRangeEnd: nextEnd,
            };
        });
    }, [combinedStructuredTags?.maxYear, combinedStructuredTags?.minYear, isInitialized]);

    const mockSubjects = useMemo(
        () => buildSubjectOptions(scorableQuestions, combinedStructuredTags),
        [scorableQuestions, combinedStructuredTags]
    );

    const eligiblePapers = useMemo(() => {
        return filterPapersBySelectedBranches(paperCatalog, selectedBranches);
    }, [paperCatalog, selectedBranches]);

    const eligibleReadyPapers = useMemo(() => {
        return eligiblePapers.filter((paper) => paper?.paperReady);
    }, [eligiblePapers]);

    const selectedPaperYearSetKey = useMemo(() => {
        if (selectedKind?.id !== "paper_mode") {
            return null;
        }

        const requestedKey = String(setupState.selectedPaperYearSetKey || "").trim();
        if (requestedKey && eligiblePapers.some((paper) => getMockPaperYearSetIdentity(paper) === requestedKey)) {
            return requestedKey;
        }

        return getMockPaperYearSetIdentity(eligibleReadyPapers[0] || eligiblePapers[0]) || null;
    }, [eligiblePapers, eligibleReadyPapers, selectedKind?.id, setupState.selectedPaperYearSetKey]);

    const selectedPaper = useMemo(
        () => eligiblePapers.find((paper) => getMockPaperYearSetIdentity(paper) === selectedPaperYearSetKey) || null,
        [eligiblePapers, selectedPaperYearSetKey]
    );

    const selectedSetupTypes = useMemo(
        () => normalizeSetupTypes(setupState.selectedTypes),
        [setupState.selectedTypes]
    );

    const recentYearStart = useMemo(
        () => Math.max(Number(setupState.minYear || 2000), Number(setupState.maxYear || 2025) - 9),
        [setupState.maxYear, setupState.minYear]
    );

    const filteredPool = useMemo(() => {
        const minYear = Number(setupState.minYear || 2000);
        const maxYear = Number(setupState.maxYear || 2025);
        const yearFilterMode = String(setupState.yearFilterMode || "all").trim().toLowerCase();
        const customRangeStart = Math.max(minYear, Math.min(maxYear, clampYear(setupState.yearRangeStart, minYear)));
        const customRangeEnd = Math.max(customRangeStart, Math.min(maxYear, clampYear(setupState.yearRangeEnd, maxYear)));
        const selectedTypeSet = new Set(selectedSetupTypes);

        const isCustom = selectedKind?.id === "custom";

        const scopedQuestions = !isCustom
            ? filterMockQuestionsByScope(generatedScorableQuestions, {
                selectedSubjects: setupState.selectedSubjects,
                selectedSubtopics: setupState.selectedSubtopics,
            })
            : generatedScorableQuestions;

        return scopedQuestions.filter((question) => {
            const questionUid = String(question?.question_uid || "").trim();
            const questionMeta = questionMetaByUid[questionUid];
            if (!questionMeta?.scorable) {
                return false;
            }

            if (selectedSetupTypes.length === 0) {
                return false;
            }

            if (
                selectedSetupTypes.length < TYPE_OPTIONS.length
                && !selectedTypeSet.has(String(questionMeta.type || "").toUpperCase())
            ) {
                return false;
            }

            const isAptitudeUid = questionUid.startsWith(APTITUDE_UID_PREFIX);
            const examYear = resolveMockQuestionYear(question, questionMeta);
            const exemptFromYearFilter = isAptitudeUid && examYear <= 0;
            if (!exemptFromYearFilter) {
                if (yearFilterMode === "recent") {
                    if (!(examYear > 0 && examYear >= recentYearStart && examYear <= maxYear)) {
                        return false;
                    }
                } else if (yearFilterMode === "custom") {
                    if (!(examYear > 0 && examYear >= customRangeStart && examYear <= customRangeEnd)) {
                        return false;
                    }
                }
            }

            if (isCustom) {
                // Strict selected-branch invariant: question must be eligible under user's selected branches
                if (!isQuestionEligibleForBranches(question, selectedBranches)) {
                    return false;
                }

                const isGa = isTrueGaQuestion(question, questionMeta);
                const isAptitudeTrackEnabled = setupState.includeGeneralAptitude !== false;

                const enabledTracks = Array.isArray(setupState.enabledTracks)
                    ? setupState.enabledTracks
                    : selectedBranches;

                // 1. Discipline Track Gating: If track is OFF, question is strictly excluded
                if (isGa) {
                    if (!isAptitudeTrackEnabled) {
                        return false;
                    }
                } else {
                    const qTrack = getQuestionTrack(question);
                    const isTrackEnabled = enabledTracks.includes(qTrack) || (qTrack === "cse" && enabledTracks.includes("cs"));
                    if (!isTrackEnabled) {
                        return false;
                    }
                }

                // 2. Subject-level narrowing within enabled tracks
                const rawSelectedSubjects = Array.isArray(setupState.selectedSubjects) ? setupState.selectedSubjects : [];
                const normalizedSelectedSubjects = rawSelectedSubjects.map(normalizeMockSubjectKey);
                const questionSubjectKey = getQuestionSubjectKey(question);

                // Exclude legacy out-of-syllabus topics unless explicitly checked by the user
                if (questionSubjectKey === LEGACY_SUBJECT_SLUG && !normalizedSelectedSubjects.includes(LEGACY_SUBJECT_SLUG)) {
                    return false;
                }

                if (isGa) {
                    const gaSelected = rawSelectedSubjects.filter(
                        (s) => s === "general-aptitude" || s === "ga" || s === "da:general-aptitude" || APTITUDE_SUBJECT_SLUGS.has(s)
                    ).map(normalizeMockSubjectKey);

                    const isSpecialAptitude = SPECIAL_APTITUDE_SLUGS.has(questionSubjectKey) || isAptitudeUid;
                    if (isSpecialAptitude && !setupState.includeSpecialAptitude && !gaSelected.some((s) => SPECIAL_APTITUDE_SLUGS.has(s))) {
                        return false;
                    }

                    // English, Quant, Reasoning are auxiliary special aptitude categories and
                    // must NEVER be included in the test pool unless explicitly selected by the user.
                    // General Aptitude ("ga") is default selected, but if unselected, it is excluded.
                    if (gaSelected.length > 0) {
                        if (!gaSelected.includes(questionSubjectKey)) {
                            return false;
                        }
                    } else {
                        // When no aptitude categories are selected, exclude all GA questions
                        return false;
                    }
                } else if (rawSelectedSubjects.length > 0) {
                    const qTrack = getQuestionTrack(question);
                    const trackSelected = rawSelectedSubjects.filter((s) => {
                        const slugTrack = getTrackForSubjectSlug(s);
                        if (qTrack === "cse") {
                            return (slugTrack === "cse" || slugTrack === "cs") && s !== LEGACY_SUBJECT_SLUG;
                        }
                        return slugTrack === qTrack;
                    }).map(normalizeMockSubjectKey);

                    if (trackSelected.length > 0 && !trackSelected.includes(questionSubjectKey)) {
                        return false;
                    }
                }

                // 3. Subtopic-level narrowing (scoped key `subject::subtopic` with legacy bare fallback)
                const selectedSubtopics = Array.isArray(setupState.selectedSubtopics) ? setupState.selectedSubtopics : [];
                if (selectedSubtopics.length > 0) {
                    const subjectSubtopics = (combinedStructuredTags?.structuredSubtopics?.[questionSubjectKey] || []).map((st) => st?.slug).filter(Boolean);
                    const taxSubtopics = Array.from(getSubjectAllSubtopicSlugs({ slug: questionSubjectKey }, combinedStructuredTags?.structuredSubtopics));
                    const allSubjectSubtopicSlugs = new Set([...subjectSubtopics, ...taxSubtopics]);
                    const scopedPrefix = `${questionSubjectKey}::`;
                    const matchingSubtopics = [];

                    selectedSubtopics.forEach((entry) => {
                        const token = String(entry || "").trim();
                        if (!token) return;
                        if (token.startsWith(scopedPrefix)) {
                            matchingSubtopics.push(token.slice(scopedPrefix.length));
                        } else if (!token.includes("::") && allSubjectSubtopicSlugs.has(token)) {
                            matchingSubtopics.push(token);
                        }
                    });

                    if (matchingSubtopics.length > 0) {
                        const questionSubtopics = Array.isArray(question?.subtopics) ? question.subtopics.map((st) => st?.slug).filter(Boolean) : [];
                        if (question?.subtopic) questionSubtopics.push(question.subtopic);
                        const tagSlugs = Array.isArray(question?.tags) ? question.tags.map((t) => slugifyToken(t)) : [];
                        const allCandidateSubtopicSlugs = new Set([...questionSubtopics, ...tagSlugs]);
                        const matchesAny = matchingSubtopics.some((qs) => allCandidateSubtopicSlugs.has(qs));
                        if (!matchesAny) {
                            return false;
                        }
                    }
                }
            }

            return true;
        });
    }, [
        generatedScorableQuestions,
        questionMetaByUid,
        recentYearStart,
        selectedKind?.id,
        selectedSetupTypes,
        setupState.enabledTracks,
        setupState.includeGeneralAptitude,
        setupState.includeSpecialAptitude,
        setupState.maxYear,
        setupState.minYear,
        setupState.selectedSubjects,
        setupState.selectedSubtopics,
        setupState.yearFilterMode,
        setupState.yearRangeEnd,
        setupState.yearRangeStart,
        combinedStructuredTags?.structuredSubtopics,
        selectedBranches,
    ]);

    const filteredPoolSections = useMemo(
        () => splitByCatalogSection(filteredPool, questionMetaByUid),
        [filteredPool, questionMetaByUid]
    );
    const filteredGaCount = filteredPoolSections.gaQuestions.length;
    const filteredCsCount = filteredPoolSections.csQuestions.length;
    const filteredSectionSummary = useMemo(
        () => formatSectionAvailability(filteredGaCount, filteredCsCount),
        [filteredCsCount, filteredGaCount]
    );

    const scorablePoolSections = useMemo(
        () => splitByCatalogSection(generatedScorableQuestions, questionMetaByUid),
        [generatedScorableQuestions, questionMetaByUid]
    );
    const scorableGaCount = scorablePoolSections.gaQuestions.length;
    const scorableCsCount = scorablePoolSections.csQuestions.length;
    const scorableSectionSummary = useMemo(
        () => formatSectionAvailability(scorableGaCount, scorableCsCount),
        [scorableCsCount, scorableGaCount]
    );

    const poolQuestionByUid = useMemo(() => {
        const pool = Array.isArray(mockQuestionPool) && mockQuestionPool.length > 0
            ? mockQuestionPool
            : baseMockQuestions;
        const map = new Map();
        (Array.isArray(pool) ? pool : []).forEach((question) => {
            const uid = String(question?.question_uid || "").trim();
            if (uid && !map.has(uid)) {
                map.set(uid, question);
            }
        });
        return map;
    }, [baseMockQuestions, mockQuestionPool]);

    const paperQuestions = useMemo(() => {
        if (!selectedPaperYearSetKey) {
            return [];
        }

        const catalogOrderedUids = Array.isArray(selectedPaper?.orderedUids)
            ? selectedPaper.orderedUids.map((uid) => String(uid || "").trim()).filter(Boolean)
            : [];

        if (catalogOrderedUids.length > 0) {
            return catalogOrderedUids.map((uid) => {
                const meta = questionMetaByUid[uid] || {};
                const poolRow = poolQuestionByUid.get(uid);
                const isPaperBonus = Boolean(meta?.autoAwarded || meta?.paperBonus);
                if (poolRow) {
                    return {
                        ...poolRow,
                        track: poolRow.track || meta.track || selectedPaper?.track,
                        yearSetKey: poolRow.yearSetKey || meta.yearSetKey || selectedPaper?.yearSetKey,
                        yearSetIdentity: poolRow.yearSetIdentity || meta.yearSetIdentity || selectedPaper?.yearSetIdentity,
                        detailShardKey: poolRow.detailShardKey || meta.detailShardKey || meta.yearSetKey || selectedPaper?.yearSetKey,
                        ...(isPaperBonus ? {
                            autoAwarded: true,
                            bonusReason: meta.bonusReason || "mock_data_issue",
                        } : {}),
                    };
                }
                return {
                    question_uid: uid,
                    uid,
                    title: meta.title || uid,
                    track: meta.track || selectedPaper?.track,
                    yearSetKey: meta.yearSetKey || selectedPaper?.yearSetKey,
                    yearSetIdentity: meta.yearSetIdentity || selectedPaper?.yearSetIdentity,
                    detailShardKey: meta.detailShardKey || meta.yearSetKey || selectedPaper?.yearSetKey,
                    section: meta.section || "CS",
                    orderIndex: meta.orderIndex || null,
                    type: meta.type || "",
                    marks: meta.marks ?? 1,
                    negativeMarks: meta.negativeMarks ?? 0,
                    ...(isPaperBonus ? {
                        autoAwarded: true,
                        bonusReason: meta.bonusReason || "mock_data_issue",
                    } : {}),
                };
            });
        }

        const rows = scorableQuestions.filter((question) => {
            const questionMeta = questionMetaByUid[question.question_uid];
            return questionMeta?.scorable
                && (questionMeta.yearSetIdentity || getMockQuestionYearSetIdentity(questionMeta)) === selectedPaperYearSetKey;
        });

        return sortByCatalogOrder(rows, questionMetaByUid);
    }, [poolQuestionByUid, questionMetaByUid, scorableQuestions, selectedPaper?.orderedUids, selectedPaper?.track, selectedPaper?.yearSetIdentity, selectedPaper?.yearSetKey, selectedPaperYearSetKey]);

    const paperSections = useMemo(
        () => splitByCatalogSection(paperQuestions, questionMetaByUid),
        [paperQuestions, questionMetaByUid]
    );
    const paperGaQuestions = useMemo(
        () => sortByCatalogOrder(paperSections.gaQuestions, questionMetaByUid),
        [paperSections.gaQuestions, questionMetaByUid]
    );
    const paperCsQuestions = useMemo(
        () => sortByCatalogOrder(paperSections.csQuestions, questionMetaByUid),
        [paperSections.csQuestions, questionMetaByUid]
    );
    const paperSectionSummary = useMemo(
        () => formatSectionAvailability(paperGaQuestions.length, paperCsQuestions.length),
        [paperCsQuestions.length, paperGaQuestions.length]
    );

    const customCount = clampQuestionCount(setupState.customCount);
    // Clamp the actual exam count to the available filtered pool so duration is realistic
    const effectiveCustomCount = Math.min(customCount, filteredPool.length || customCount);
    const manualMinutesVal = Number(setupState.customDurationMinutes);
    const customDurationMinutes = setupState.customDurationMode === "manual"
        ? (Number.isFinite(manualMinutesVal) && manualMinutesVal >= 1 ? manualMinutesVal : 180)
        : computeDurationForCustomCount(effectiveCustomCount);

    const availability = useMemo(() => {
        if (!selectedKind) {
            return {
                canStart: false,
                requiredSummary: "N/A",
                availableSummary: "0",
                message: "Select a mock type to continue.",
            };
        }

        if (selectedKind.id === "paper_mode") {
            if (!selectedPaperYearSetKey) {
                return {
                    canStart: false,
                    requiredSummary: "Paper dependent",
                    availableSummary: "0",
                    message: "Select a validated year/set paper to continue.",
                };
            }

            const isReadyPaper = Boolean(selectedPaper?.paperReady);
            const hasOrderedCatalog = Array.isArray(selectedPaper?.orderedUids) && selectedPaper.orderedUids.length > 0;
            const requiredGaCount = Number.parseInt(
                String(selectedPaper?.requiredGaCount ?? MOCK_SECTION_COUNTS.GA),
                10
            );
            const requiredCsCount = Number.parseInt(
                String(selectedPaper?.requiredCsCount ?? MOCK_SECTION_COUNTS.CS),
                10
            );
            const requiredQuestionCount = Number.parseInt(
                String(selectedPaper?.requiredQuestionCount ?? (MOCK_SECTION_COUNTS.GA + MOCK_SECTION_COUNTS.CS)),
                10
            );
            const safeRequiredGaCount = Number.isFinite(requiredGaCount) ? requiredGaCount : MOCK_SECTION_COUNTS.GA;
            const safeRequiredCsCount = Number.isFinite(requiredCsCount) ? requiredCsCount : MOCK_SECTION_COUNTS.CS;
            const hasRequiredValidatedRows = hasOrderedCatalog
                ? paperCsQuestions.length > 0
                : (paperGaQuestions.length === safeRequiredGaCount
                    && paperCsQuestions.length === safeRequiredCsCount);
            const canStartPaper = isReadyPaper && hasRequiredValidatedRows;
            const paperBonusCount = Number(selectedPaper?.mockBonusCount || 0)
                || (Array.isArray(selectedPaper?.blockedQuestions) ? selectedPaper.blockedQuestions.length : 0);
            const paperWarningMessage = canStartPaper && paperBonusCount > 0
                ? (selectedPaper?.statusReason && selectedPaper.statusReason !== "Release-ready."
                    ? selectedPaper.statusReason
                    : `${paperBonusCount} question${paperBonusCount === 1 ? "" : "s"} in this paper will be auto-awarded as Bonus so you can attempt the rest.`)
                : "";

            return {
                canStart: canStartPaper,
                requiredSummary: formatSectionRequirement(
                    safeRequiredGaCount,
                    safeRequiredCsCount,
                    Number.isFinite(requiredQuestionCount)
                        ? requiredQuestionCount
                        : (MOCK_SECTION_COUNTS.GA + MOCK_SECTION_COUNTS.CS)
                ),
                availableSummary: paperSectionSummary,
                warningMessage: paperWarningMessage,
                bonusCount: paperBonusCount,
                message: canStartPaper
                    ? ""
                    : (
                        isReadyPaper
                            ? "This paper has invalid or missing questions in the current validated pool."
                            : (selectedPaper?.statusReason || "This paper is not release-ready yet.")
                    ),
            };
        }

        if (selectedSetupTypes.length === 0) {
            return {
                canStart: false,
                requiredSummary: "N/A",
                availableSummary: "0",
                message: "Select at least one question type.",
            };
        }

        const requiredCount = selectedKind.id === "custom"
            ? customCount
            : (selectedKind.fixedCount || 0);

        if (selectedKind.id === "custom" && setupState.customDurationMode === "manual") {
            const rawDuration = setupState.customDurationMinutes;
            const manualDuration = Number(rawDuration);
            if (rawDuration === "" || rawDuration === null || rawDuration === undefined || !Number.isFinite(manualDuration) || manualDuration < 1 || manualDuration > 180) {
                return {
                    canStart: false,
                    requiredSummary: String(requiredCount),
                    availableSummary: String(filteredPool.length),
                    message: "Please set custom duration between 1 and 180 minutes.",
                };
            }
        }

        if (filteredPool.length < requiredCount) {
            return {
                canStart: false,
                requiredSummary: String(requiredCount),
                availableSummary: String(filteredPool.length),
                message: filteredPool.length === 0
                    ? "No scorable questions match the current filters. Adjust your subjects, years, or question types."
                    : `Only ${filteredPool.length} validated questions match the current filters.`,
            };
        }

        return {
            canStart: true,
            requiredSummary: String(requiredCount),
            availableSummary: String(filteredPool.length),
            message: "",
        };
    }, [
        customCount,
        filteredPool.length,
        paperCsQuestions.length,
        paperGaQuestions.length,
        paperSectionSummary,
        scorableCsCount,
        scorableGaCount,
        scorableSectionSummary,
        selectedKind,
        selectedPaper,
        selectedPaperYearSetKey,
        selectedSetupTypes.length,
        setupState.customDurationMode,
        setupState.customDurationMinutes,
    ]);

    const livePreview = useMemo(() => {
        const pool = selectedKind?.id === "paper_mode"
            ? paperQuestions
            : filteredPool;
        const sections = splitByCatalogSection(pool, questionMetaByUid);
        const typeCounts = { MCQ: 0, MSQ: 0, NAT: 0 };

        pool.forEach((question) => {
            const type = String(questionMetaByUid[question.question_uid]?.type || "").toUpperCase();
            if (typeCounts[type] != null) {
                typeCounts[type] += 1;
            }
        });

        return {
            total: pool.length,
            gaCount: sections.gaQuestions.length,
            csCount: sections.csQuestions.length,
            mcqCount: typeCounts.MCQ,
            msqCount: typeCounts.MSQ,
            natCount: typeCounts.NAT,
        };
    }, [filteredPool, generatedScorableQuestions, paperQuestions, questionMetaByUid, selectedKind?.id]);

    const patchSetupState = useCallback((patch) => {
        const { __commit, ...cleanPatch } = patch || {};
        setSetupState((prev) => {
            const next = { ...prev, ...cleanPatch };
            const minYear = Number(next.minYear || prev.minYear || 2000);
            const maxYear = Number(next.maxYear || prev.maxYear || 2025);

            const isCommit = Boolean(__commit);
            if (Object.prototype.hasOwnProperty.call(cleanPatch, "yearRangeStart") || isCommit) {
                if (!isCommit && (cleanPatch.yearRangeStart === "" || typeof cleanPatch.yearRangeStart === "string")) {
                    next.yearRangeStart = cleanPatch.yearRangeStart;
                } else {
                    const parsedStart = clampYear(next.yearRangeStart, minYear);
                    next.yearRangeStart = Math.max(minYear, Math.min(maxYear, parsedStart));
                }
            }
            if (Object.prototype.hasOwnProperty.call(cleanPatch, "yearRangeEnd") || isCommit) {
                if (!isCommit && (cleanPatch.yearRangeEnd === "" || typeof cleanPatch.yearRangeEnd === "string")) {
                    next.yearRangeEnd = cleanPatch.yearRangeEnd;
                } else {
                    const startBound = Number.isFinite(Number(next.yearRangeStart)) && next.yearRangeStart !== ""
                        ? Math.max(minYear, Math.min(maxYear, Number(next.yearRangeStart)))
                        : minYear;
                    const parsedEnd = clampYear(next.yearRangeEnd, maxYear);
                    next.yearRangeEnd = Math.max(startBound, Math.min(maxYear, parsedEnd));
                }
            }
            if (isCommit && Number(next.yearRangeStart) > Number(next.yearRangeEnd)) {
                next.yearRangeEnd = next.yearRangeStart;
            }

            next.yearFilterMode = ["all", "recent", "custom"].includes(String(next.yearFilterMode || "").trim().toLowerCase())
                ? String(next.yearFilterMode).trim().toLowerCase()
                : "all";

            if (Object.prototype.hasOwnProperty.call(cleanPatch, "customCount")) {
                if (!isCommit && (cleanPatch.customCount === "" || typeof cleanPatch.customCount === "string")) {
                    next.customCount = cleanPatch.customCount;
                } else {
                    next.customCount = clampQuestionCount(next.customCount);
                }
            } else if (isCommit) {
                next.customCount = clampQuestionCount(next.customCount);
            }

            next.selectedTypes = normalizeSetupTypes(next.selectedTypes);
            next.solvedFilter = ["unsolved", "all", "solved_only", "incorrect_only", "bookmarked_only"].includes(next.solvedFilter)
                ? next.solvedFilter
                : "unsolved";
            next.customDurationMode = ["adaptive", "manual"].includes(next.customDurationMode)
                ? next.customDurationMode
                : "adaptive";
            if (Object.prototype.hasOwnProperty.call(cleanPatch, "customDurationMinutes") || isCommit) {
                if (!isCommit && cleanPatch.customDurationMinutes === "") {
                    next.customDurationMinutes = "";
                } else if (next.customDurationMinutes !== "" && next.customDurationMinutes !== null && next.customDurationMinutes !== undefined) {
                    const parsedDuration = Number(next.customDurationMinutes);
                    if (Number.isFinite(parsedDuration)) {
                        next.customDurationMinutes = isCommit
                            ? Math.min(180, Math.max(1, Math.round(parsedDuration)))
                            : parsedDuration;
                    }
                } else if (isCommit) {
                    next.customDurationMinutes = 180;
                }
            }

            if (Object.prototype.hasOwnProperty.call(cleanPatch, "customTitle")) {
                const rawTitle = typeof cleanPatch.customTitle === "string" ? cleanPatch.customTitle : "";
                next.customTitle = (isCommit ? rawTitle.trim() : rawTitle).slice(0, 60);
            } else if (isCommit && typeof next.customTitle === "string") {
                next.customTitle = next.customTitle.trim().slice(0, 60);
            }

            // When selectedSubjects changes, purge orphaned subtopics whose parent was deselected
            if (Object.prototype.hasOwnProperty.call(cleanPatch, "selectedSubjects")) {
                next.selectedSubtopics = pruneOrphanedSubtopics(
                    next.selectedSubjects,
                    next.selectedSubtopics,
                    combinedStructuredTags?.structuredSubtopics || {}
                );
                const activeSubjectSet = new Set((next.selectedSubjects || []).map(normalizeMockSubjectKey));
                if (next.expandedSubjectSlug && !activeSubjectSet.has(normalizeMockSubjectKey(next.expandedSubjectSlug))) {
                    next.expandedSubjectSlug = next.selectedSubjects[0] || null;
                }
            }

            return next;
        });
    }, [combinedStructuredTags?.structuredSubtopics]);

    const toggleSelection = useCallback((field, value) => {
        const currentSnapshot = setupStateRef.current;
        const shouldLoadSpecialApt = field === "selectedSubjects"
            && SPECIAL_APTITUDE_SLUGS.has(normalizeMockSubjectKey(value))
            && !(Array.isArray(currentSnapshot?.selectedSubjects)
                && currentSnapshot.selectedSubjects.some(
                    (entry) => normalizeMockSubjectKey(entry) === normalizeMockSubjectKey(value)
                ));
        setSetupState((prev) => {
            const current = Array.isArray(prev[field]) ? prev[field] : [];
            let nextValues;
            let nextIncludeSpecial = prev.includeSpecialAptitude;
            let nextSubtopics = prev.selectedSubtopics;
            let nextExpanded = prev.expandedSubjectSlug;

            if (field === "selectedSubjects") {
                const normValue = normalizeMockSubjectKey(value);
                const exists = current.some((entry) => normalizeMockSubjectKey(entry) === normValue);
                nextValues = exists
                    ? current.filter((entry) => normalizeMockSubjectKey(entry) !== normValue)
                    : [...current, normValue];

                if (!exists && SPECIAL_APTITUDE_SLUGS.has(normValue)) {
                    nextIncludeSpecial = true;
                }

                nextSubtopics = pruneOrphanedSubtopics(
                    nextValues,
                    prev.selectedSubtopics,
                    combinedStructuredTags?.structuredSubtopics || {}
                );
                const activeSet = new Set(nextValues.map(normalizeMockSubjectKey));
                if (nextExpanded && !activeSet.has(normalizeMockSubjectKey(nextExpanded))) {
                    nextExpanded = null;
                }
            } else {
                const exists = current.includes(value);
                nextValues = exists
                    ? current.filter((entry) => entry !== value)
                    : [...current, value];
            }

            const next = {
                ...prev,
                [field]: nextValues,
                includeSpecialAptitude: nextIncludeSpecial,
                selectedSubtopics: nextSubtopics,
                expandedSubjectSlug: nextExpanded,
            };

            if (field === "selectedTypes") {
                next.selectedTypes = normalizeSetupTypes(next.selectedTypes);
            }

            return next;
        });

        if (shouldLoadSpecialApt && typeof loadAptitudeQuestions === "function" && !AptitudeQuestionService.loaded) {
            void loadAptitudeQuestions();
        }
    }, [combinedStructuredTags?.structuredSubtopics, loadAptitudeQuestions]);

    // Toggle a single subtopic; stores scoped key `subject::subtopic` & auto-adds normalized parent subject
    const toggleSubtopic = useCallback((subtopicSlug, parentSubjectSlug) => {
        setSetupState((prev) => {
            const currentSubtopics = Array.isArray(prev.selectedSubtopics) ? prev.selectedSubtopics : [];
            const normParent = parentSubjectSlug ? normalizeMockSubjectKey(parentSubjectSlug) : "";
            const scopedKey = normParent ? `${normParent}::${subtopicSlug}` : subtopicSlug;
            const exists = currentSubtopics.includes(scopedKey) || currentSubtopics.includes(subtopicSlug);
            const nextSubtopics = exists
                ? currentSubtopics.filter((s) => s !== scopedKey && s !== subtopicSlug)
                : [...currentSubtopics, scopedKey];

            const currentSubjects = Array.isArray(prev.selectedSubjects) ? prev.selectedSubjects : [];
            const nextSubjects = (!exists && normParent && !currentSubjects.some((s) => normalizeMockSubjectKey(s) === normParent))
                ? [...currentSubjects, normParent]
                : currentSubjects;

            return { ...prev, selectedSubtopics: nextSubtopics, selectedSubjects: nextSubjects };
        });
    }, []);

    // Set which subject's subtopic panel is expanded
    const setExpandedSubjectSlug = useCallback((slug) => {
        setSetupState((prev) => ({ ...prev, expandedSubjectSlug: slug }));
    }, []);

    // Select All / Clear All subtopics for a given subject
    const bulkToggleSubtopics = useCallback((subjectSlug, subtopicSlugs) => {
        setSetupState((prev) => {
            const normParent = subjectSlug ? normalizeMockSubjectKey(subjectSlug) : "";
            const scopedKeys = subtopicSlugs.map((s) => (normParent ? `${normParent}::${s}` : s));
            const currentSubtopics = Array.isArray(prev.selectedSubtopics) ? prev.selectedSubtopics : [];
            const currentSet = new Set(currentSubtopics);
            const allSelected = subtopicSlugs.length > 0 && subtopicSlugs.every((s, idx) => (
                currentSet.has(scopedKeys[idx]) || currentSet.has(s)
            ));
            if (allSelected) {
                const removeSet = new Set([...subtopicSlugs, ...scopedKeys]);
                return { ...prev, selectedSubtopics: currentSubtopics.filter((s) => !removeSet.has(s)) };
            }
            const next = new Set(currentSubtopics);
            scopedKeys.forEach((k) => next.add(k));
            const currentSubjects = Array.isArray(prev.selectedSubjects) ? prev.selectedSubjects : [];
            const nextSubjects = (normParent && !currentSubjects.some((s) => normalizeMockSubjectKey(s) === normParent))
                ? [...currentSubjects, normParent]
                : currentSubjects;
            return { ...prev, selectedSubtopics: Array.from(next), selectedSubjects: nextSubjects };
        });
    }, []);

    const toggleTrack = useCallback((track, forceVal) => {
        setSetupState((prev) => {
            const current = Array.isArray(prev.enabledTracks) ? prev.enabledTracks : ["cse"];
            const exists = current.includes(track);
            const shouldEnable = typeof forceVal === "boolean" ? forceVal : !exists;
            let nextTracks;
            if (!shouldEnable) {
                nextTracks = current.filter((t) => t !== track);
            } else {
                nextTracks = exists ? current : [...current, track];
            }
            // If turning off a track, purge ONLY subjects belonging strictly to that track
            let nextSubjects = Array.isArray(prev.selectedSubjects) ? prev.selectedSubjects : [];
            let nextSubtopics = Array.isArray(prev.selectedSubtopics) ? prev.selectedSubtopics : [];
            let nextExpanded = prev.expandedSubjectSlug;
            if (!shouldEnable) {
                const normalizedTargetTrack = track === "cs" ? "cse" : String(track || "").toLowerCase();
                nextSubjects = nextSubjects.filter((s) => {
                    const normSlug = normalizeMockSubjectKey(s);
                    if (APTITUDE_SUBJECT_SLUGS.has(normSlug) || normSlug === LEGACY_SUBJECT_SLUG) {
                        return true;
                    }
                    const subjTrack = getTrackForSubjectSlug(s);
                    const normalizedSubjTrack = subjTrack === "cs" ? "cse" : subjTrack;
                    return normalizedSubjTrack !== normalizedTargetTrack;
                });
                nextSubtopics = pruneOrphanedSubtopics(
                    nextSubjects,
                    nextSubtopics,
                    combinedStructuredTags?.structuredSubtopics || {}
                );
                const activeSet = new Set(nextSubjects.map(normalizeMockSubjectKey));
                if (nextExpanded && !activeSet.has(normalizeMockSubjectKey(nextExpanded))) {
                    nextExpanded = null;
                }
            }
            return {
                ...prev,
                enabledTracks: nextTracks,
                selectedSubjects: nextSubjects,
                selectedSubtopics: nextSubtopics,
                expandedSubjectSlug: nextExpanded,
            };
        });
    }, [combinedStructuredTags?.structuredSubtopics]);

    const toggleGeneralAptitude = useCallback((forceVal) => {
        setSetupState((prev) => {
            const nextInclude = typeof forceVal === "boolean" ? forceVal : prev.includeGeneralAptitude === false;
            let nextSubjects = Array.isArray(prev.selectedSubjects) ? [...prev.selectedSubjects] : [];
            if (nextInclude) {
                const hasAptSubject = nextSubjects.some(
                    (s) => s === "general-aptitude" || s === "ga" || s === "da:general-aptitude" || APTITUDE_SUBJECT_SLUGS.has(s)
                );
                if (!hasAptSubject) {
                    nextSubjects.push("ga");
                }
            }
            return {
                ...prev,
                includeGeneralAptitude: nextInclude,
                selectedSubjects: nextSubjects,
            };
        });
    }, []);

    const toggleSpecialAptitude = useCallback((forceVal) => {
        const nextIncludeSpecial = typeof forceVal === "boolean"
            ? forceVal
            : !setupStateRef.current?.includeSpecialAptitude;
        setSetupState((prev) => {
            const resolvedInclude = typeof forceVal === "boolean"
                ? forceVal
                : !prev.includeSpecialAptitude;
            let nextSubjects = Array.isArray(prev.selectedSubjects) ? [...prev.selectedSubjects] : [];
            if (resolvedInclude) {
                const hasAnySpecialSelected = nextSubjects.some((s) =>
                    SPECIAL_APTITUDE_SLUGS.has(normalizeMockSubjectKey(s))
                );
                if (!hasAnySpecialSelected) {
                    ["english", "quant", "reasoning"].forEach((slug) => {
                        if (!nextSubjects.includes(slug)) {
                            nextSubjects.push(slug);
                        }
                    });
                }
                return {
                    ...prev,
                    includeGeneralAptitude: true,
                    includeSpecialAptitude: true,
                    selectedSubjects: nextSubjects,
                };
            }
            nextSubjects = nextSubjects.filter((s) => !SPECIAL_APTITUDE_SLUGS.has(normalizeMockSubjectKey(s)));
            return {
                ...prev,
                includeSpecialAptitude: false,
                selectedSubjects: nextSubjects,
            };
        });
        if (nextIncludeSpecial && typeof loadAptitudeQuestions === "function" && !AptitudeQuestionService.loaded) {
            void loadAptitudeQuestions();
        }
    }, [loadAptitudeQuestions]);

    const bulkToggleTrackSubjects = useCallback((track, subjectSlugs, selectAll) => {
        setSetupState((prev) => {
            const current = new Set(Array.isArray(prev.selectedSubjects) ? prev.selectedSubjects.map(normalizeMockSubjectKey) : []);
            if (selectAll) {
                subjectSlugs.forEach((s) => current.add(normalizeMockSubjectKey(s)));
            } else {
                subjectSlugs.forEach((s) => current.delete(normalizeMockSubjectKey(s)));
            }
            const nextSubjects = Array.from(current);
            const nextSubtopics = pruneOrphanedSubtopics(
                nextSubjects,
                prev.selectedSubtopics,
                combinedStructuredTags?.structuredSubtopics || {}
            );
            return {
                ...prev,
                selectedSubjects: nextSubjects,
                selectedSubtopics: nextSubtopics,
            };
        });
    }, [combinedStructuredTags?.structuredSubtopics]);

    const resetSetupState = useCallback((kindId = selectedKindId) => {
        const minYear = combinedStructuredTags?.minYear || 2000;
        const maxYear = combinedStructuredTags?.maxYear || 2025;
        const defaultPaperKey = kindId === "paper_mode"
            ? (getMockPaperYearSetIdentity(eligibleReadyPapers[0] || eligiblePapers[0]) || "")
            : "";
        setStartError("");
        setSetupState(buildDefaultSetupState(minYear, maxYear, kindId, defaultPaperKey, selectedBranches));
    }, [combinedStructuredTags?.maxYear, combinedStructuredTags?.minYear, eligiblePapers, eligibleReadyPapers, selectedBranches, selectedKindId]);

    const handleContinueFromPortal = useCallback(() => {
        if (!selectedKindId) {
            return;
        }

        clearAttemptError();
        setStartError("");
        resetSetupState(selectedKindId);
        setStep("setup");
    }, [clearAttemptError, resetSetupState, selectedKindId]);

    const hydrateQuestions = useCallback(async (questionList = []) => {
        const rows = Array.isArray(questionList) ? questionList : [];
        if (rows.length === 0) {
            return [];
        }

        return Promise.all(rows.map(async (question) => {
            const uid = String(question?.question_uid || "").trim();
            const hasQuestionStem = String(question?.question || "").trim().length > 0;
            const hasOptions = Array.isArray(question?.options) && question.options.length > 0;
            const hasAnswer = String(question?.answerMeta?.answer ?? question?.answer ?? "").trim().length > 0;
            if (hasQuestionStem && hasOptions && hasAnswer) {
                return question;
            }

            if (uid.startsWith(APTITUDE_UID_PREFIX)) {
                try {
                    return (await AptitudeQuestionService.ensureQuestionDetail?.(question)) || question;
                } catch {
                    return question;
                }
            }

            if (isDaQuestion(question) || uid.startsWith("da:") || question?.track === "da") {
                try {
                    return (await DaQuestionService.ensureQuestionDetail?.(question)) || question;
                } catch {
                    return question;
                }
            }

            const track = String(question?.track || "").toLowerCase();
            if (["ec", "ee", "me", "ce"].includes(track) || uid.startsWith("pp:")) {
                try {
                    return (await BranchQuestionService.ensureQuestionDetail?.(question)) || question;
                } catch {
                    return question;
                }
            }

            if (typeof QuestionService.ensureQuestionDetail === "function") {
                try {
                    return (await QuestionService.ensureQuestionDetail(question)) || question;
                } catch {
                    return question;
                }
            }

            return question;
        }));
    }, []);

    const handleStartExam = useCallback(async () => {
        if (!selectedKind || !availability.canStart || isStartingExam || (selectedKind.id === "custom" && filteredPool.length === 0)) {
            return;
        }

        setStartError("");
        setIsStartingExam(true);
        try {
            let gaQuestions = [];
            let csQuestions = [];
            let durationMinutes = selectedKind.durationMinutes || 180;
            let strictSectionCounts = null;
            let selectedPaperLabel = "";

            if (selectedKind.id === "paper_mode") {
                gaQuestions = paperGaQuestions;
                csQuestions = paperCsQuestions;
                const requiredGaCount = Number.parseInt(
                    String(selectedPaper?.requiredGaCount ?? MOCK_SECTION_COUNTS.GA),
                    10
                );
                const requiredCsCount = Number.parseInt(
                    String(selectedPaper?.requiredCsCount ?? MOCK_SECTION_COUNTS.CS),
                    10
                );
                strictSectionCounts = {
                    GA: Number.isFinite(requiredGaCount) ? Math.max(0, requiredGaCount) : MOCK_SECTION_COUNTS.GA,
                    CS: Number.isFinite(requiredCsCount) ? Math.max(0, requiredCsCount) : MOCK_SECTION_COUNTS.CS,
                };
                const selectedPaperDurationMinutes = Number.parseInt(
                    String(selectedPaper?.durationMinutes ?? ""),
                    10
                );
                if (Number.isFinite(selectedPaperDurationMinutes) && selectedPaperDurationMinutes > 0) {
                    durationMinutes = selectedPaperDurationMinutes;
                }
                selectedPaperLabel = selectedPaper?.label || QuestionService.formatYearSetLabel(selectedPaperYearSetKey || "");
            } else if (selectedKind.id === "custom") {
                const selection = buildCustomMockSelection(filteredPool, customCount, questionMetaByUid);
                gaQuestions = selection.gaQuestions;
                csQuestions = selection.csQuestions;
                const manualMins = Number(setupState.customDurationMinutes);
                durationMinutes = setupState.customDurationMode === "manual"
                    ? (Number.isFinite(manualMins) && manualMins >= 1 ? Math.min(180, manualMins) : 180)
                    : customDurationMinutes;
            } else {
                const selection = buildCountBasedSelection(
                    filteredPool,
                    selectedKind.fixedCount || 0,
                    questionMetaByUid
                );
                gaQuestions = selection.gaQuestions;
                csQuestions = selection.csQuestions;
            }

            const rawHydratedGa = await hydrateQuestions(gaQuestions);
            const rawHydratedCs = await hydrateQuestions(csQuestions);

            const runtimeBonusByUid = {};
            const normalizePaperHydratedSlot = (q) => {
                const uid = String(q?.question_uid || "").trim();
                const meta = questionMetaByUid[uid] || {};
                const isCatalogBonus = Boolean(q?.autoAwarded || meta?.autoAwarded || meta?.paperBonus);
                if (hasHydratedQuestionPayload(q)) {
                    if (isCatalogBonus) {
                        const bonusReason = q?.bonusReason || meta?.bonusReason || (meta?.autoAwarded ? "official_mta" : "mock_data_issue");
                        runtimeBonusByUid[uid] = {
                            autoAwarded: true,
                            bonusReason,
                            marks: Number(meta?.marks ?? q?.marks ?? 1),
                        };
                        return {
                            ...q,
                            autoAwarded: true,
                            bonusReason,
                        };
                    }
                    return q;
                }
                const slotMarks = Number(meta?.marks ?? q?.marks ?? 1);
                runtimeBonusByUid[uid] = {
                    autoAwarded: true,
                    bonusReason: "unavailable",
                    marks: Number.isFinite(slotMarks) ? slotMarks : 1,
                };
                return {
                    ...q,
                    question: q?.question || "",
                    unavailable: true,
                    autoAwarded: true,
                    bonusReason: "unavailable",
                };
            };

            let hydratedGaQuestions;
            let hydratedCsQuestions;
            if (selectedKind.id === "paper_mode") {
                hydratedGaQuestions = rawHydratedGa.map(normalizePaperHydratedSlot);
                hydratedCsQuestions = rawHydratedCs.map(normalizePaperHydratedSlot);
                if (strictSectionCounts) {
                    strictSectionCounts = {
                        GA: hydratedGaQuestions.length,
                        CS: hydratedCsQuestions.length,
                    };
                }
                const renderableCsCount = hydratedCsQuestions.filter((q) => !q.unavailable).length;
                if (renderableCsCount === 0 && hydratedCsQuestions.length > 0) {
                    setStartError("Unable to load full question details for this paper. Please retry.");
                    return;
                }
            } else {
                hydratedGaQuestions = rawHydratedGa.filter((q) => hasHydratedQuestionPayload(q));
                hydratedCsQuestions = rawHydratedCs.filter((q) => hasHydratedQuestionPayload(q));
            }

            const totalQuestions = hydratedGaQuestions.length + hydratedCsQuestions.length;
            if (totalQuestions === 0) {
                setStartError("Selected questions could not be loaded. Please check your connection or adjust filters.");
                return;
            }

            const startSection = hydratedGaQuestions.length > 0 ? "GA" : "CS";
            const detectedTrack = resolveCoreSectionTrack({
                questions: hydratedCsQuestions,
                attemptMeta: {
                    track: selectedPaper?.track,
                    selectedPaperYearSetKey,
                    isDa: selectedPaper?.track === "da" || String(selectedPaperYearSetKey || "").toLowerCase().startsWith("da:"),
                },
            });
            const isDa = detectedTrack === "da";
            const resolvedTrack = isDa ? "da" : detectedTrack;

            const trimmedCustomTitle = selectedKind.id === "custom"
                ? String(setupState.customTitle || "").trim().slice(0, 60)
                : "";

            const started = startTest({
                gaQuestions: hydratedGaQuestions,
                csQuestions: hydratedCsQuestions,
                timeSeconds: durationMinutes * 60,
                startSection,
                meta: {
                    kindId: selectedKind.id,
                    kindTitle: selectedKind.title,
                    track: resolvedTrack,
                    isDa,
                    strictSectionCounts,
                    durationMinutes,
                    questionCount: totalQuestions,
                    selectedPaperYearSetKey,
                    selectedPaperLabel,
                    ...(trimmedCustomTitle ? {
                        customTitle: trimmedCustomTitle,
                        customTitleUpdatedAt: new Date().toISOString(),
                    } : {}),
                    ...(Object.keys(runtimeBonusByUid).length > 0 ? { runtimeBonusByUid } : {}),
                    setup: {
                        ...setupState,
                        customCount,
                        selectedPaperYearSetKey,
                        requiredSummary: availability.requiredSummary,
                    },
                },
            });

            if (started) {
                clearAttemptError();
                setStartError("");
                setStep("exam");
            } else {
                setStartError("Unable to initialize the mock test session. Please adjust filters and retry.");
            }
        } catch (err) {
            setStartError(err?.message || "Failed to load selected questions for mock exam.");
        } finally {
            setIsStartingExam(false);
        }
    }, [
        availability.canStart,
        availability.requiredSummary,
        clearAttemptError,
        customCount,
        customDurationMinutes,
        filteredPool,
        generatedScorableQuestions,
        hydrateQuestions,
        isStartingExam,
        paperCsQuestions,
        paperGaQuestions,
        questionMetaByUid,
        selectedKind,
        selectedPaper,
        selectedPaperYearSetKey,
        setupState,
        startTest,
    ]);

    const handlePracticeMistakes = useCallback((missedUids = []) => {
        const firstUid = writeMockMissedReviewQueue(missedUids);
        if (!firstUid) return;
        navigate(buildSolvePath(firstUid));
    }, [navigate]);

    const handleFastExitToLanding = useCallback(() => {
        exitInProgressRef.current = true;
        clearAttemptError();
        setIsCalculatorOpen(false);
        setIsReattemptMode(false);
        setReattemptResponses({});
        if (testActive || testSubmitted) {
            endMockTest();
            setSelectedKindId(DEFAULT_MOCK_KIND_ID);
            setStep("portal");
        }
        onExit?.();
    }, [clearAttemptError, endMockTest, onExit, testActive, testSubmitted]);

    const handleExitToLanding = useCallback(() => {
        exitInProgressRef.current = true;
        clearAttemptError();
        setIsCalculatorOpen(false);
        setIsReattemptMode(false);
        setReattemptResponses({});
        if (testActive || testSubmitted || questions.length > 0) {
            endMockTest();
            setSelectedKindId(DEFAULT_MOCK_KIND_ID);
            setStep("portal");
        } else {
            setSelectedKindId(DEFAULT_MOCK_KIND_ID);
            setStep("portal");
        }
        onExit?.();
    }, [clearAttemptError, endMockTest, onExit, questions.length, testActive, testSubmitted]);

    const handleOpenHistory = useCallback((attemptId = "") => {
        exitInProgressRef.current = true;
        clearAttemptError();
        setIsCalculatorOpen(false);
        if (testSubmitted) {
            endMockTest();
        }
        const cleanId = typeof attemptId === "string" ? attemptId.trim() : "";
        navigate(
            cleanId
                ? `${INSIGHTS_ROUTE}?tab=mock-history&attemptId=${encodeURIComponent(cleanId)}`
                : `${INSIGHTS_ROUTE}?tab=mock-history`
        );
    }, [clearAttemptError, endMockTest, navigate, testSubmitted]);

    const bannerError = attemptError || historyReviewError || startError;
    const setupBanner = bannerError ? (
        <div className="mx-auto mt-4 w-full max-w-6xl rounded border border-[#e3b7b7] bg-[#fff2f2] px-4 py-3 text-sm text-[#9b2a2a]">
            {bannerError}
        </div>
    ) : null;

    const renderPreExamShell = (content) => (
        <div className="mocktest-root flex h-[100dvh] w-full flex-col overflow-hidden bg-[color:var(--color-bg,#f8fafc)] text-sm selection:bg-sky-100">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {setupBanner}
                {content}
            </div>
        </div>
    );

    const renderExamLayout = (isReviewPhase = false) => (
        <div className="mocktest-root flex min-h-screen h-[100dvh] w-full flex-col overflow-y-auto bg-[#dcebf9] text-sm selection:bg-blue-200">
            <ErrorBoundary>
                <MockTestHeader
                    onToggleCalculator={() => setIsCalculatorOpen((prev) => !prev)}
                    isCalculatorOpen={isCalculatorOpen}
                    calculatorButtonRef={calculatorButtonRef}
                />
            </ErrorBoundary>
            <CalculatorWidget
                isOpen={isCalculatorOpen}
                onClose={() => setIsCalculatorOpen(false)}
                anchorRef={calculatorButtonRef}
            />

            <div className="flex min-h-0 flex-1 overflow-hidden">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-r border-[#b8c9d9] bg-white">
                    <ErrorBoundary
                        fallback={({ reset, error }) => (
                            <div className="flex flex-col items-center justify-center p-8 text-center bg-white h-full">
                                <div className="rounded-full bg-rose-50 p-3 mb-3">
                                    <svg className="w-6 h-6 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                    </svg>
                                </div>
                                <h3 className="text-base font-bold text-rose-800">
                                    Question Render Issue{error?.code || error?.status ? ` (Error code: ${error.code || error.status})` : ""}
                                </h3>
                                <p className="mt-1 text-sm text-slate-600 max-w-md">
                                    This question could not be displayed due to a formatting error. Your active exam timer, responses, and test state are completely safe.
                                </p>
                                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                                    <button
                                        type="button"
                                        onClick={reset}
                                        className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
                                        data-testid="mock-error-retry"
                                    >
                                        Retry Question
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            reset();
                                            if (typeof goToPrevious === "function") goToPrevious();
                                        }}
                                        className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
                                        data-testid="mock-error-prev"
                                    >
                                        Previous Question
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            reset();
                                            if (typeof goToNext === "function") goToNext();
                                        }}
                                        className="rounded-md bg-[#0e76a8] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0b5e86] transition-colors"
                                        data-testid="mock-error-skip"
                                    >
                                        Skip to Next Question &rarr;
                                    </button>
                                </div>
                                <p className="mt-4 text-xs text-slate-400">
                                    You can also use the question palette on the right to navigate directly to any question.
                                </p>
                            </div>
                        )}
                    >
                        <MockTestQuestion
                            isReviewPhase={isReviewPhase}
                            isReattemptMode={isReviewPhase && isReattemptMode}
                            reattemptResponses={reattemptResponses}
                            onReattemptResponseChange={handleReattemptResponseChange}
                        />
                    </ErrorBoundary>
                </div>

                <aside
                    className={`mocktest-sidebar relative shrink-0 overflow-visible transition-[width] duration-200 ease-in-out ${isPaletteCollapsed
                        ? "w-0 border-l-0 bg-transparent"
                        : "w-[var(--mock-sidebar-expanded-w)] border-l border-[#b8c9d9] bg-[#d7e8f7]"
                        }`}
                >
                    <ErrorBoundary>
                        <QuestionPalette
                            isCollapsed={isPaletteCollapsed}
                            isReviewPhase={isReviewPhase}
                            isReattemptMode={isReviewPhase && isReattemptMode}
                            reattemptResponses={reattemptResponses}
                            onToggleCollapsed={() => setIsPaletteCollapsed((prev) => !prev)}
                        />
                    </ErrorBoundary>
                </aside>
            </div>

            <ErrorBoundary>
                <MockTestActionBar
                    isReviewPhase={isReviewPhase}
                    isReattemptMode={isReviewPhase && isReattemptMode}
                    onToggleReattemptMode={isReviewPhase ? () => setIsReattemptMode((prev) => !prev) : undefined}
                    onBackToResults={isReviewPhase ? () => setStep("result") : undefined}
                    isPaletteCollapsed={isPaletteCollapsed}
                    onExitAttempt={!isReviewPhase ? handleExitToLanding : undefined}
                />
            </ErrorBoundary>
        </div>
    );

    if (!isDesktop && (step === "exam" || step === "review")) {
        return (
            <div className="mocktest-root flex h-[100dvh] w-full items-center justify-center bg-[color:var(--color-surface-muted)] p-6 text-center">
                <div className="w-full max-w-md rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-6 shadow-xl">
                    <h2 className="text-xl font-bold text-[color:var(--color-text)]">Try on desktop</h2>
                    <p className="mt-2 text-sm text-[color:var(--color-text-muted)]">
                        Mock Test timed exam interface currently requires a minimum width of 1024px to accurately simulate the official GATE TCS iON layout.
                    </p>
                    <button
                        type="button"
                        onClick={handleExitToLanding}
                        className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-2 text-sm font-semibold text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)] shadow-sm transition"
                    >
                        Back to Modes
                    </button>
                </div>
            </div>
        );
    }

    if (catalogLoading && step !== "exam" && step !== "review" && step !== "result") {
        return renderPreExamShell(
            <MockCatalogLoaderCard />
        );
    }

    if (catalogError && step !== "exam" && step !== "review" && step !== "result") {
        return renderPreExamShell(
            <div className="mocktest-error-panel rounded-[var(--radius-card)] border border-rose-200 bg-white p-6 shadow-sm">
                <p className="text-sm font-semibold text-rose-700">{catalogError}</p>
                <div className="mt-4 flex gap-3">
                    <button
                        type="button"
                        onClick={handleExitToLanding}
                        className="mocktest-secondary-btn border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                    >
                        Back to Modes
                    </button>
                </div>
            </div>
        );
    }

    if (historyReviewLoading) {
        return renderPreExamShell(
            <div className="flex min-h-[60vh] w-full flex-1 items-center justify-center p-6">
                <LoadingState
                    label="Loading saved mock review..."
                    sublabel="Restoring your responses and questions."
                    ariaLabel="Loading saved mock review"
                    size="lg"
                    theme="light"
                    textClassName="text-sm font-semibold text-[#4f6276] dark:text-slate-400"
                />
            </div>
        );
    }

    if (step === "portal" || step === "setup") {
        return renderPreExamShell(
            step === "portal" || !selectedKind ? (
                    <MockTestPortal
                        options={MOCK_KIND_OPTIONS}
                        selectedKindId={selectedKindId}
                        onSelectKind={setSelectedKindId}
                        onContinue={handleContinueFromPortal}
                        onBack={handleFastExitToLanding}
                        onOpenHistory={() => handleOpenHistory()}
                        historyCount={historyCount}
                        backLabel="Back Home"
                        showBackButton={true}
                    />
                ) : (
                    <MockTestSetup
                        kind={selectedKind}
                        setupState={setupState}
                        subjects={mockSubjects}
                        structuredSubtopics={combinedStructuredTags.structuredSubtopics || {}}
                        availability={availability}
                        livePreview={livePreview}
                        paperOptions={eligiblePapers}
                        selectedBranches={selectedBranches}
                        selectedPaperYearSetKey={selectedPaperYearSetKey || ""}
                        customDurationMinutes={customDurationMinutes}
                        recentYearRangeLabel={`${recentYearStart} - ${setupState.maxYear}`}
                        bookmarkedCount={bookmarkedQuestionSet.size}
                        incorrectCount={incorrectQuestionKeySet.size}
                        aptitudeMockLoading={aptitudeMockLoading}
                        onSelectPaper={(yearSetKey) => patchSetupState({ selectedPaperYearSetKey: yearSetKey })}
                        onPatchState={patchSetupState}
                        onToggleSelection={toggleSelection}
                        onToggleTrack={toggleTrack}
                        onToggleGeneralAptitude={toggleGeneralAptitude}
                        onToggleSpecialAptitude={toggleSpecialAptitude}
                        onBulkToggleTrackSubjects={bulkToggleTrackSubjects}
                        onToggleSubtopic={toggleSubtopic}
                        onSetExpandedSubject={setExpandedSubjectSlug}
                        onBulkToggleSubtopics={bulkToggleSubtopics}
                        onBack={() => setStep("portal")}
                        backLabel="Back to Modes"
                        onReset={() => resetSetupState(selectedKind.id)}
                        onStart={handleStartExam}
                        showBackButton={true}
                        isStarting={isStartingExam}
                    />
                )
        );
    }

    if (step === "result" || (testSubmitted && step !== "review")) {
        return (
            <MockTestResults
                onExit={handleExitToLanding}
                onReview={() => setStep("review")}
                onPracticeMistakes={handlePracticeMistakes}
                onOpenHistory={() => handleOpenHistory(attemptMeta?.historyId || readMockTestHistory()[0]?.id || "")}
            />
        );
    }

    if (step === "review" && questions.length > 0 && resultSummary) {
        return renderExamLayout(true);
    }

    if (testActive && questions.length > 0) {
        return renderExamLayout(false);
    }

    return (
        renderPreExamShell(
            <MockTestPortal
                options={MOCK_KIND_OPTIONS}
                selectedKindId={selectedKindId}
                onSelectKind={setSelectedKindId}
                onContinue={handleContinueFromPortal}
                onBack={handleFastExitToLanding}
                onOpenHistory={() => handleOpenHistory()}
                historyCount={historyCount}
                backLabel="Back Home"
                showBackButton={true}
            />
        )
    );
};

export default MockTestShell;
