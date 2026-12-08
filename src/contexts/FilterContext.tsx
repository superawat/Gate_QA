// @ts-nocheck
import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { QuestionService } from '../services/QuestionService';
import { DaQuestionService } from '../services/DaQuestionService';
import { IsroQuestionService } from '../services/IsroQuestionService';
import { UgcnetQuestionService } from '../services/UgcnetQuestionService';
import { AptitudeQuestionService } from '../services/AptitudeQuestionService';
import { BranchQuestionService } from '../services/BranchQuestionService';
import { AnswerService } from '../services/AnswerService';
import { FILTER_QUERY_KEYS, PRACTICE_ROUTE, TRACKER_ROUTE, INSIGHTS_ROUTE } from '../utils/routes';
import { useAptitudeEnabled } from '../utils/aptitudePreference';
import { ALL_GATE_GA_BRANCHES, useAllGateGaEnabled } from '../utils/allGateGaPreference';
import { useDaEnabled, writeDaEnabled } from '../utils/daPreference';
import { useIsroEnabled, writeIsroEnabled } from '../utils/isroPreference';
import {
    readUgcnetPaper1Enabled,
    writeUgcnetEnabled,
    writeUgcnetPaper1Enabled,
} from '../utils/ugcnetPreference';
import { APTITUDE_USER_STATE_STORAGE_KEYS } from '../utils/localStorageState';
import { enqueueChange } from '../utils/syncQueue';
import { extractQuestionIdArray } from '../utils/cloudSyncManager';
import {
    buildTrackYearSetKey,
    getQuestionTrack,
    getQuestionYearSetIdentity,
    isAptitudeQuestion,
    isBranchGaQuestion,
    isDaQuestion as isDaQuestionByMetadata,
    isIsroQuestion as isIsroQuestionByMetadata,
    isUgcnetQuestion as isUgcnetQuestionByMetadata,
    parseTrackYearSetKey,
    resolveCanonicalYearSetKey,
    toLegacyYearSetKey,
    EXAM_TRACKS,
} from '../utils/examTrack';
import {
    readBranchPreferences,
    BRANCH_PREFERENCE_EVENT,
} from '../utils/branchPreference';
import { normalizeBranchQuestionUid } from '../utils/branchQuestionIdentity';
import { collectQuestionAliasUids, resolveQuestionAliasGroup } from '../utils/gaProgressAlias';

export const FilterStateContext = createContext();
export const FilterActionsContext = createContext();

const DEFAULT_SELECTED_TYPES = ['MCQ', 'MSQ', 'NAT'];
const STORAGE_KEYS = {
    solved: 'gate_qa_solved_questions',
    solvedRemovals: 'gate_qa_solved_removals',
    solvedTimestamps: 'gate_qa_solved_timestamps',
    bookmarked: 'gate_qa_bookmarked_questions',
    bookmarkRemovals: 'gate_qa_bookmark_removals',
    metadata: 'gate_qa_progress_metadata',
    progress: 'gateqa_progress_v1'
};
const DA_STORAGE_KEYS = {
    solved: 'gate_qa_da_solved_questions',
    solvedRemovals: 'gate_qa_da_solved_removals',
    solvedTimestamps: 'gate_qa_da_solved_timestamps',
    bookmarked: 'gate_qa_da_bookmarked_questions',
    bookmarkRemovals: 'gate_qa_da_bookmark_removals',
    progress: 'gateqa_da_progress_v1',
};
const ISRO_STORAGE_KEYS = {
    solved: 'gate_qa_isro_solved_questions',
    solvedRemovals: 'gate_qa_isro_solved_removals',
    solvedTimestamps: 'gate_qa_isro_solved_timestamps',
    bookmarked: 'gate_qa_isro_bookmarked_questions',
    bookmarkRemovals: 'gate_qa_isro_bookmark_removals',
    progress: 'gateqa_isro_progress_v1',
};
const UGCNET_STORAGE_KEYS = {
    solved: 'gate_qa_ugcnet_solved_questions',
    solvedRemovals: 'gate_qa_ugcnet_solved_removals',
    solvedTimestamps: 'gate_qa_ugcnet_solved_timestamps',
    bookmarked: 'gate_qa_ugcnet_bookmarked_questions',
    bookmarkRemovals: 'gate_qa_ugcnet_bookmark_removals',
    progress: 'gateqa_ugcnet_progress_v1',
};
const APTITUDE_BOOKMARK_REMOVALS_KEY = 'gateqa-apt-bookmark-removals';
const APTITUDE_SOLVED_REMOVALS_KEY = 'gateqa-apt-solved-removals';
const APTITUDE_SOLVED_TIMESTAMPS_KEY = 'gateqa-apt-solved-timestamps';
const DEFAULT_MIN_YEAR = 2000;
const DEFAULT_MAX_YEAR = new Date().getFullYear();
const LEGACY_STORAGE_KEYS = {
    bookmarked: 'gateqa_bookmarks_v1'
};
const STORAGE_HEALTH_KEY = '__gate_qa_storage_health_check__';
const APTITUDE_UID_PREFIX = 'APT-';
const APTITUDE_SUBJECT_SLUGS = new Set(['english', 'quant', 'mathematics', 'reasoning']);
const EMPTY_QUESTION_LIST = Object.freeze([]);

const isAptitudeQuestionId = (value = '') => String(value || '').startsWith(APTITUDE_UID_PREFIX);
const isDaQuestion = (question = {}) => isDaQuestionByMetadata(question);
const isIsroQuestion = (question = {}) => isIsroQuestionByMetadata(question);
const isUgcnetQuestion = (question = {}) => isUgcnetQuestionByMetadata(question);

const getDaFilterSubjectKey = (question = {}) => {
    const rawSlug = question?.subjectSlug || question?.subject || question?.tags?.[1] || '';
    const normalizedSlug = DaQuestionService.normalizeSubjectSlug(rawSlug);
    return normalizedSlug ? `da:${normalizedSlug}` : 'da:unknown';
};

const getIsroFilterSubjectKey = (question = {}) => {
    const rawSlug = question?.subjectSlug || question?.subject || '';
    const normalizedSlug = IsroQuestionService.normalizeSubjectSlug(rawSlug);
    return normalizedSlug ? `isro:${normalizedSlug}` : 'isro:other';
};

const getUgcnetFilterSubjectKey = (question = {}) => {
    const rawSlug = question?.subjectSlug || question?.subject || '';
    const normalizedSlug = UgcnetQuestionService.normalizeSubjectSlug(rawSlug);
    return normalizedSlug ? `ugcnet:${normalizedSlug}` : 'ugcnet:other';
};

const UGCNET_MONTH_RANK: Record<string, number> = {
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

const normalizeQuestionPool = (questions = []) => {
    const seen = new Set();
    const ordered = [];
    (Array.isArray(questions) ? questions : []).forEach((question) => {
        const uid = String(question?.question_uid || '').trim();
        if (!uid || seen.has(uid)) {
            return;
        }
        seen.add(uid);
        ordered.push(question);
    });
    return ordered;
};

const buildStructuredTagsFromManifest = (manifest = null, questionService = QuestionService) => {
    const yearSets = Array.isArray(manifest?.yearSets)
        ? manifest.yearSets
            .map((entry) => {
                const legacyKey = String(entry?.key || '').trim();
                const isAdditional = Boolean(entry?.isAdditional || entry?.paperScope === 'additional_ga' || legacyKey.includes('additional'));
                const isIt = Boolean(entry?.paperScope === 'official_it' || legacyKey.startsWith('it-') || entry?.track === 'it');
                const track = isIt ? 'it' : 'cse';
                const identity = buildTrackYearSetKey(track, entry?.year, entry?.set, isAdditional);
                return {
                    key: identity || legacyKey,
                    legacyKey,
                    yearSetIdentity: identity || legacyKey,
                    year: Number(entry?.year),
                    set: Number.isFinite(Number(entry?.set)) && Number(entry?.set) > 0
                        ? Number(entry?.set)
                        : null,
                    isAdditional,
                    paperScope: isIt ? 'official_it' : (isAdditional ? 'additional_ga' : 'official_cse'),
                    hasItPaper: Boolean(entry?.hasItPaper),
                    label: String(entry?.label || '').trim(),
                    count: Number(entry?.count || 0),
                    track,
                };
            })
            .filter((entry) => entry.key && Number.isFinite(entry.year) && entry.label)
        : [];

    const subjects = Array.isArray(manifest?.subjects)
        ? manifest.subjects
            .map((subject) => ({
                slug: questionService.normalizeSubjectSlug(subject?.slug || subject?.label || '') || 'unknown',
                label: String(subject?.label || questionService.getSubjectLabelBySlug(subject?.slug || '') || 'Unknown').trim(),
                count: Number(subject?.count || 0),
            }))
            .filter((subject) => subject.slug && subject.label && subject.slug !== 'unknown')
        : [];

    const structuredSubtopics = {};
    const structuredTopics = {};
    subjects.forEach((subject) => {
        structuredSubtopics[subject.slug] = [];
        structuredTopics[subject.label] = [];
    });

    const numericYears = yearSets
        .map((entry) => entry.year)
        .filter((year) => Number.isFinite(year));
    const minYear = numericYears.length ? Math.min(...numericYears) : DEFAULT_MIN_YEAR;
    const maxYear = numericYears.length ? Math.max(...numericYears) : DEFAULT_MAX_YEAR;

    return {
        yearSets,
        years: yearSets.map((entry) => entry.key),
        subjects,
        topics: subjects.map((subject) => subject.slug),
        structuredSubtopics,
        structuredTopics,
        minYear,
        maxYear
    };
};

const mergeStructuredTags = (gateTags = {}, aptitudeTags = {}) => {
    const subjectsBySlug = new Map();
    const addSubject = (subject = {}) => {
        const slug = String(subject?.slug || '').trim();
        const label = String(subject?.label || '').trim();
        if (!slug || !label) {
            return;
        }
        const current = subjectsBySlug.get(slug);
        subjectsBySlug.set(slug, {
            slug,
            label: current?.label || label,
            count: Number(current?.count || 0) + Number(subject?.count || 0),
        });
    };

    (gateTags.subjects || []).forEach(addSubject);
    (aptitudeTags.subjects || []).forEach(addSubject);

    const subjects = Array.from(subjectsBySlug.values());
    const questionTypes = Array.from(new Set([
        ...(Array.isArray(gateTags.questionTypes) && gateTags.questionTypes.length > 0
            ? gateTags.questionTypes
            : DEFAULT_SELECTED_TYPES),
        ...(Array.isArray(aptitudeTags.questionTypes) ? aptitudeTags.questionTypes : []),
    ].map((type) => String(type || '').trim().toUpperCase()).filter(Boolean)));

    const yearSetsByKey = new Map<string, any>();
    [
        ...(Array.isArray(gateTags.yearSets) ? gateTags.yearSets : []),
        ...(Array.isArray(aptitudeTags.yearSets) ? aptitudeTags.yearSets : []),
    ].forEach((entry) => {
        const rawKey = String(entry?.key || '').trim();
        const parsedKey = parseTrackYearSetKey(rawKey) || parseTrackYearSetKey(entry?.yearSetIdentity) || parseTrackYearSetKey(entry?.legacyKey);
        const entryTrack = String(entry?.track || parsedKey?.track || '').toLowerCase();
        const isIt = entryTrack === 'it'
            || entry?.paperScope === 'official_it'
            || rawKey.startsWith('it-')
            || rawKey.startsWith('it:')
            || rawKey.includes(':it:')
            || parsedKey?.track === 'it'
            || /\bIT\b/i.test(String(entry?.label || ''));
        const isDa = entryTrack === 'da' || parsedKey?.track === 'da';
        const isIsro = entryTrack === 'isro' || parsedKey?.track === 'isro';
        const isUgcnet = entryTrack === 'ugcnet' || parsedKey?.track === 'ugcnet';
        const isEc = entryTrack === 'ec' || parsedKey?.track === 'ec' || rawKey.startsWith('ec-') || rawKey.startsWith('ec:');
        const isEe = entryTrack === 'ee' || parsedKey?.track === 'ee' || rawKey.startsWith('ee-') || rawKey.startsWith('ee:');
        const isMe = entryTrack === 'me' || parsedKey?.track === 'me' || rawKey.startsWith('me-') || rawKey.startsWith('me:');
        const isCe = entryTrack === 'ce' || parsedKey?.track === 'ce' || rawKey.startsWith('ce-') || rawKey.startsWith('ce:');
        const track = isEc ? 'ec' : (isEe ? 'ee' : (isMe ? 'me' : (isCe ? 'ce' : (isIsro ? 'isro' : (isUgcnet ? 'ugcnet' : (isDa ? 'da' : (isIt ? 'it' : 'cse')))))));
        const isAdditional = Boolean(entry?.isAdditional || entry?.paperScope === 'additional_ga' || parsedKey?.isAdditional || rawKey.includes('additional'));
        const identity = buildTrackYearSetKey(
            track,
            entry?.year ?? parsedKey?.year,
            entry?.set ?? parsedKey?.set,
            isAdditional,
            entry?.month ?? parsedKey?.month,
            entry?.part ?? parsedKey?.part
        ) || parsedKey?.key || rawKey;
        if (!identity) return;

        const normalizedEntry = {
            ...entry,
            key: identity,
            yearSetIdentity: identity,
            isAdditional,
            track,
        };
        const existing = yearSetsByKey.get(identity);
        if (existing) {
            // Same paper produced by multiple services: merge counts instead of rendering duplicate rows.
            existing.count = Number(existing.count || 0) + Number(entry?.count || 0);
            if (!existing.legacyKey && entry?.legacyKey) existing.legacyKey = entry.legacyKey;
            return;
        }
        yearSetsByKey.set(identity, normalizedEntry);
    });

    const yearSets = Array.from(yearSetsByKey.values()).sort((left, right) => {
        const parsedLeft = parseTrackYearSetKey(left.key);
        const parsedRight = parseTrackYearSetKey(right.key);
        const yearDifference = Number(parsedRight?.year || 0) - Number(parsedLeft?.year || 0);
        if (yearDifference !== 0) return yearDifference;

        if (Boolean(parsedLeft?.isAdditional) !== Boolean(parsedRight?.isAdditional)) {
            return parsedLeft?.isAdditional ? 1 : -1;
        }

        if (parsedLeft?.track === 'ugcnet' && parsedRight?.track === 'ugcnet') {
            const monthDiff = (UGCNET_MONTH_RANK[parsedRight?.month || 'unknown'] || 0) - (UGCNET_MONTH_RANK[parsedLeft?.month || 'unknown'] || 0);
            if (monthDiff !== 0) return monthDiff;
            const partDiff = Number(parsedRight?.part || 0) - Number(parsedLeft?.part || 0);
            if (partDiff !== 0) return partDiff;
        }

        const setDifference = Number(parsedRight?.set || 0) - Number(parsedLeft?.set || 0);
        if (setDifference !== 0) return setDifference;

        const trackOrder: Record<string, number> = { cse: 0, it: 1, da: 2, isro: 3, ugcnet: 4, ec: 5, ee: 6, me: 7, ce: 8 };
        const trackLeft = trackOrder[parsedLeft?.track || ''] ?? 9;
        const trackRight = trackOrder[parsedRight?.track || ''] ?? 9;
        if (trackLeft !== trackRight) return trackLeft - trackRight;

        return 0;
    });

    const candidateMinYears = [gateTags.minYear, aptitudeTags.minYear].filter((y) => Number.isFinite(y) && Number(y) > 0);
    const candidateMaxYears = [gateTags.maxYear, aptitudeTags.maxYear].filter((y) => Number.isFinite(y) && Number(y) > 0);
    const minYear = candidateMinYears.length > 0 ? Math.min(...candidateMinYears) : 0;
    const maxYear = candidateMaxYears.length > 0 ? Math.max(...candidateMaxYears) : 0;
    const hideYearFilters = yearSets.length === 0 || (
        gateTags.hideYearFilters !== undefined && aptitudeTags.hideYearFilters !== undefined
            ? Boolean(gateTags.hideYearFilters && aptitudeTags.hideYearFilters)
            : Boolean(gateTags.hideYearFilters || aptitudeTags.hideYearFilters)
    );

    return {
        ...gateTags,
        ...aptitudeTags,
        minYear,
        maxYear,
        yearSets,
        years: Array.from(new Set(yearSets.map((entry) => entry.key).filter(Boolean))),
        subjects,
        topics: subjects.map((subject) => subject.slug),
        structuredSubtopics: {
            ...(gateTags.structuredSubtopics || {}),
            ...(aptitudeTags.structuredSubtopics || {}),
        },
        structuredTopics: {
            ...(gateTags.structuredTopics || {}),
            ...(aptitudeTags.structuredTopics || {}),
        },
        questionTypes,
        hideYearFilters,
    };
};

const hasCustomYearRange = (yearRange, minYear, maxYear) => (
    Array.isArray(yearRange)
    && yearRange.length === 2
    && (
        Number(yearRange[0]) !== Number(minYear)
        || Number(yearRange[1]) !== Number(maxYear)
    )
);

const normalizeSelectedTypes = (rawTypes, {
    fallbackToDefault = false,
    allowedTypes = DEFAULT_SELECTED_TYPES
} = {}) => {
    const typeList = Array.isArray(allowedTypes) && allowedTypes.length > 0
        ? allowedTypes.map(type => String(type || '').trim().toUpperCase()).filter(Boolean)
        : [...DEFAULT_SELECTED_TYPES];

    if (!Array.isArray(rawTypes)) {
        return fallbackToDefault ? [...typeList] : [];
    }

    const normalized = rawTypes
        .map(type => String(type || '').trim().toUpperCase())
        .filter(type => typeList.includes(type));

    const orderedUnique = typeList.filter(type => normalized.includes(type));

    if (fallbackToDefault && orderedUnique.length === 0) {
        return [...typeList];
    }

    return orderedUnique;
};

const yearSetComparator = (a, b, questionService = QuestionService) => {
    const parsedA = parseTrackYearSetKey(a);
    const parsedB = parseTrackYearSetKey(b);
    if (!parsedA || !parsedB) return String(a).localeCompare(String(b));
    if (parsedA.year !== parsedB.year) {
        return parsedB.year - parsedA.year;
    }
    if (parsedA.track === 'ugcnet' && parsedB.track === 'ugcnet') {
        const monthDiff = (UGCNET_MONTH_RANK[parsedB.month || 'unknown'] || 0) - (UGCNET_MONTH_RANK[parsedA.month || 'unknown'] || 0);
        if (monthDiff !== 0) return monthDiff;
        const partDiff = Number(parsedB.part || 0) - Number(parsedA.part || 0);
        if (partDiff !== 0) return partDiff;
    }
    const setDifference = (parsedB.set || 0) - (parsedA.set || 0);
    if (setDifference !== 0) return setDifference;
    const trackOrder: Record<string, number> = { cse: 0, it: 1, da: 2, isro: 3, ugcnet: 4, ec: 5, ee: 6, me: 7, ce: 8 };
    const trackA = trackOrder[parsedA.track || ''] ?? 9;
    const trackB = trackOrder[parsedB.track || ''] ?? 9;
    if (trackA !== trackB) return trackA - trackB;
    return 0;
};

const normalizeYearSetTokens = (rawTokens, questionService = QuestionService) => {
    const values = Array.isArray(rawTokens) ? rawTokens : [];
    const unique = new Set();

    values.forEach((rawToken) => {
        const token = String(rawToken || '').trim();
        if (!token) return;

        const parsedKey = parseTrackYearSetKey(token);
        if (parsedKey) {
            unique.add(parsedKey.key);
            return;
        }

        const fromTag = questionService.extractYearSetFromTag(token);
        if (fromTag) {
            const track = /^gateda-/i.test(token) ? 'da' : 'cse';
            const key = buildTrackYearSetKey(track, fromTag.year, fromTag.set);
            if (key) unique.add(key);
        }
    });

    return Array.from(unique).sort((a, b) => yearSetComparator(a, b, questionService));
};

const GATE_GA_SUBJECT_TOKENS = new Set([
    'ga',
    'general-aptitude',
    'quantitative-aptitude',
    'verbal-aptitude',
    'analytical-aptitude',
    'spatial-aptitude',
]);

const normalizeSubjectSlugs = (rawSubjects, questionService = QuestionService) => {
    const values = Array.isArray(rawSubjects) ? rawSubjects : [];
    const unique = new Set();

    values.forEach((rawSubject) => {
        const token = String(rawSubject || '').trim();
        if (GATE_GA_SUBJECT_TOKENS.has(token.toLowerCase())) {
            unique.add('ga');
            return;
        }
        if (token.toLowerCase().startsWith('da:')) {
            const daSlug = DaQuestionService.normalizeSubjectSlug(token.slice(3));
            if (daSlug) {
                unique.add(`da:${daSlug}`);
            }
            return;
        }

        if (token.toLowerCase().startsWith('isro:')) {
            const isroSlug = IsroQuestionService.normalizeSubjectSlug(token.slice(5));
            if (isroSlug) {
                unique.add(`isro:${isroSlug}`);
            }
            return;
        }

        if (token.toLowerCase().startsWith('ugcnet:')) {
            const ugcnetSlug = UgcnetQuestionService.normalizeSubjectSlug(token.slice(7));
            if (ugcnetSlug) {
                unique.add(`ugcnet:${ugcnetSlug}`);
            }
            return;
        }

        const branchMatch = /^(ec|ee|me|ce)[-:]/i.exec(token);
        if (branchMatch) {
            unique.add(token.toLowerCase());
            return;
        }

        const subjectSlug = questionService.normalizeSubjectSlug(token);
        if (subjectSlug && subjectSlug !== 'unknown') {
            unique.add(subjectSlug);
            return;
        }
        // Fallback: try AptitudeQuestionService for aptitude-specific subjects
        const aptitudeSlug = AptitudeQuestionService.normalizeSubjectSlug(rawSubject);
        if (aptitudeSlug) {
            unique.add(aptitudeSlug);
            return;
        }
        const daSlug = DaQuestionService.normalizeSubjectSlug(rawSubject);
        if (daSlug) {
            unique.add(`da:${daSlug}`);
            return;
        }
        const isroSlug = IsroQuestionService.normalizeSubjectSlug(rawSubject);
        if (isroSlug) {
            unique.add(`isro:${isroSlug}`);
            return;
        }
    });

    return Array.from(unique).sort((a, b) => a.localeCompare(b));
};

const normalizeSubtopicSlugs = (rawSubtopics, questionService = QuestionService) => {
    const values = Array.isArray(rawSubtopics) ? rawSubtopics : [];
    const unique = new Set();

    values.forEach((rawSubtopic) => {
        const slug = questionService.slugifyToken(rawSubtopic);
        if (slug) {
            unique.add(slug);
        }
    });

    return Array.from(unique).sort((a, b) => a.localeCompare(b));
};


const buildSubtopicToSubjectSlugMap = (structuredSubtopics = {}, questionService = QuestionService) => {
    const map = new Map();
    const multiMap = new Map();

    Object.entries(structuredSubtopics || {}).forEach(([subjectSlug, entries]) => {
        (entries || []).forEach((entry) => {
            const slug = questionService.slugifyToken(entry?.slug || entry?.label || entry);
            if (slug) {
                if (!map.has(slug)) {
                    map.set(slug, subjectSlug);
                }
                if (!multiMap.has(slug)) {
                    multiMap.set(slug, new Set());
                }
                multiMap.get(slug).add(subjectSlug);
            }
        });
    });

    (map as any).allParents = multiMap;
    return map;
};

const reconcileSubjectAndSubtopicFilters = (
    baseFilters,
    incomingFilters,
    subtopicToSubjectSlug,
    questionService = QuestionService
) => {
    const merged = { ...baseFilters };
    const hasSelectedSubjects = Object.prototype.hasOwnProperty.call(incomingFilters, 'selectedSubjects');
    const hasSelectedSubtopics = Object.prototype.hasOwnProperty.call(incomingFilters, 'selectedSubtopics');
    const multiMap: Map<string, Set<string>> | undefined = (subtopicToSubjectSlug as any)?.allParents;

    if (hasSelectedSubjects) {
        merged.selectedSubjects = normalizeSubjectSlugs(incomingFilters.selectedSubjects, questionService);

        if (merged.selectedSubtopics.length > 0) {
            const activeSubjectSet = new Set(merged.selectedSubjects);
            if (activeSubjectSet.size === 0) {
                merged.selectedSubtopics = [];
            } else {
                merged.selectedSubtopics = normalizeSubtopicSlugs(merged.selectedSubtopics, questionService).filter((subtopicSlug) => {
                    const parentSlugs = multiMap?.get(subtopicSlug);
                    if (parentSlugs && parentSlugs.size > 0) {
                        for (const parentSlug of parentSlugs) {
                            if (activeSubjectSet.has(parentSlug)) return true;
                        }
                        return false;
                    }
                    const parentSlug = subtopicToSubjectSlug.get(subtopicSlug);
                    return Boolean(parentSlug && activeSubjectSet.has(parentSlug));
                });
            }
        }
    }

    if (hasSelectedSubtopics) {
        merged.selectedSubtopics = normalizeSubtopicSlugs(incomingFilters.selectedSubtopics, questionService);

        const selectedSubjects = new Set(merged.selectedSubjects);
        merged.selectedSubtopics.forEach((subtopicSlug) => {
            const parentSlugs = multiMap?.get(subtopicSlug);
            if (parentSlugs && parentSlugs.size > 0) {
                let hasAnySelected = false;
                for (const parentSlug of parentSlugs) {
                    if (selectedSubjects.has(parentSlug)) {
                        hasAnySelected = true;
                        break;
                    }
                }
                if (!hasAnySelected) {
                    const primaryParent = subtopicToSubjectSlug.get(subtopicSlug);
                    if (primaryParent) {
                        selectedSubjects.add(primaryParent);
                    }
                }
            } else {
                const parentSlug = subtopicToSubjectSlug.get(subtopicSlug);
                if (parentSlug) {
                    selectedSubjects.add(parentSlug);
                }
            }
        });
        merged.selectedSubjects = normalizeSubjectSlugs(Array.from(selectedSubjects), questionService);
    }

    return merged;
};

export const normalizeStoredIds = (rawIds) => extractQuestionIdArray(rawIds);

const normalizeProgressTargets = (rawTargets, answerService = AnswerService) => {
    const values = Array.isArray(rawTargets) ? rawTargets : [rawTargets];
    return normalizeStoredIds(
        values
            .map((target) => (typeof target === 'string'
                ? String(target || '').trim()
                : getQuestionTrackingId(target, answerService)))
            .filter(Boolean)
    );
};

const parseBooleanParam = (value) => {
    if (typeof value !== 'string') {
        return false;
    }
    const normalized = value.trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 'yes';
};

const normalizeSearchQuery = (value) => (
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
);

const tokenizeSearchQuery = (value) => {
    const normalized = normalizeSearchQuery(value);
    return normalized ? normalized.split(' ') : [];
};

const canUseBrowserStorage = () => {
    if (typeof window === 'undefined') {
        return false;
    }
    try {
        window.localStorage.setItem(STORAGE_HEALTH_KEY, 'ok');
        window.localStorage.removeItem(STORAGE_HEALTH_KEY);
        return true;
    } catch (error) {
        return false;
    }
};

const readJsonFromStorage = (key, fallback) => {
    if (typeof window === 'undefined') {
        return fallback;
    }
    try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch (error) {
        return fallback;
    }
};

const getQuestionTrackingId = (question = {}, answerService = AnswerService) => {
    if (!question || typeof question !== 'object') {
        return null;
    }

    const candidate = answerService.getStorageKeyForQuestion(question);
    if (!candidate) {
        return null;
    }

    const normalized = String(candidate).trim();
    return normalized || null;
};


/** Use only filter state (data) — re-renders when data changes. */
export const useFilterState = () => {
    const ctx = useContext(FilterStateContext);
    if (!ctx) throw new Error('useFilterState must be used within a FilterProvider');
    return ctx;
};

/** Use only filter actions (callbacks) — stable, never causes re-renders. */
export const useFilterActions = () => {
    const ctx = useContext(FilterActionsContext);
    if (!ctx) throw new Error('useFilterActions must be used within a FilterProvider');
    return ctx;
};

/**
 * Detect whether the current URL contains year-set keys belonging to a specific exam track.
 * Used to auto-enable ISRO/DA question loading on cold page loads (e.g. browser refresh).
 */
const urlHasTrackYearSets = (track: string): boolean => {
    if (typeof window === 'undefined') return false;
    try {
        const params = new URLSearchParams(window.location.search);
        const rawYears = params.get('years');
        if (!rawYears) return false;
        return rawYears.split(',').some((token) => {
            const parsed = parseTrackYearSetKey(token.trim());
            return parsed && parsed.track === track;
        });
    } catch {
        return false;
    }
};

const normalizeTrackTokenForGa = (track) => {
    const token = String(track || '').trim().toLowerCase();
    return token === 'cs' ? 'cse' : token;
};

const buildQuestionFilterMeta = (question, answerService, questionService) => {
    const answer = answerService.getAnswerForQuestion(question);
    const resolvedType = answer
        ? questionService.normalizeTypeToken(answer.type)
        : questionService.normalizeTypeToken(question.type);
    const subtopicSlugs = Array.isArray(question.subtopics)
        ? question.subtopics
            .map((subtopic) => questionService.slugifyToken(subtopic?.slug || subtopic?.label || subtopic))
            .filter(Boolean)
        : [];
    const taxonomy = question.taxonomy || (typeof questionService.resolveQuestionTaxonomy === 'function' ? questionService.resolveQuestionTaxonomy(question) : null);
    const track = getQuestionTrack(question);
    const sourceTracks = new Set();
    if (Array.isArray(question.source_tracks) && question.source_tracks.length > 0) {
        question.source_tracks.forEach((t) => {
            const norm = normalizeTrackTokenForGa(t);
            if (norm) sourceTracks.add(norm);
        });
    }
    if (Array.isArray(question.source_papers)) {
        question.source_papers.forEach((sp) => {
            const norm = normalizeTrackTokenForGa(sp?.track);
            if (norm) sourceTracks.add(norm);
        });
    }
    const normPrimaryTrack = normalizeTrackTokenForGa(track);
    if (normPrimaryTrack) sourceTracks.add(normPrimaryTrack);

    const isGaOverlayRow = Boolean(question?._isGaOverlay);
    const rawSubjectSlug = isGaOverlayRow
        ? 'ga'
        : isUgcnetQuestionByMetadata(question)
            ? getUgcnetFilterSubjectKey(question)
            : isIsroQuestionByMetadata(question)
                ? getIsroFilterSubjectKey(question)
            : isDaQuestionByMetadata(question)
                ? getDaFilterSubjectKey(question)
                : (question.subjectSlug && question.subjectSlug !== 'unknown'
                    ? question.subjectSlug
                    : (taxonomy?.primary?.subjectSlug && taxonomy.primary.subjectSlug !== 'unknown'
                        ? taxonomy.primary.subjectSlug
                        : (question.subjectSlug || 'unknown')));
    const primarySubjectKey = rawSubjectSlug || 'unknown';
    const primarySubtopicSlug = taxonomy?.primary?.subtopicSlug || subtopicSlugs[0] || null;
    const primaryTopicSlug = taxonomy?.primary?.topicSlug || null;

    const paths = [
        {
            subjectSlug: primarySubjectKey,
            subtopicSlug: primarySubtopicSlug,
            topicSlug: primaryTopicSlug,
        }
    ];

    if (isGaOverlayRow && (sourceTracks.has('da') || isDaQuestionByMetadata(question))) {
        paths.push({
            subjectSlug: 'da:general-aptitude',
            subtopicSlug: primarySubtopicSlug,
            topicSlug: primaryTopicSlug,
        });
    }

    if (!isGaOverlayRow && !isUgcnetQuestionByMetadata(question) && !isIsroQuestionByMetadata(question) && !isDaQuestionByMetadata(question) && Array.isArray(taxonomy?.secondary)) {
        for (const sec of taxonomy.secondary) {
            if (sec && sec.subjectSlug) {
                paths.push({
                    subjectSlug: sec.subjectSlug,
                    subtopicSlug: sec.subtopicSlug || null,
                    topicSlug: sec.topicSlug || null,
                });
            }
        }
    }

    const pathSubjectSlugs = new Set(paths.map((p) => p.subjectSlug));
    const pathSubtopicSlugs = new Set(paths.map((p) => p.subtopicSlug).filter(Boolean));

    const primaryYearSetIdentity = getQuestionYearSetIdentity(question) || question.yearSetIdentity || null;
    let sourceYearSetIdentities = null;
    if (Array.isArray(question.source_papers) && question.source_papers.length > 0) {
        sourceYearSetIdentities = new Set();
        if (primaryYearSetIdentity) sourceYearSetIdentities.add(primaryYearSetIdentity);
        question.source_papers.forEach((sp) => {
            const spYsi = sp?.yearSetIdentity || (sp?.track && (sp?.year || question?.year)
                ? buildTrackYearSetKey(sp.track, sp.year || question.year, sp.set, Boolean(sp.isAdditional))
                : null);
            if (spYsi) sourceYearSetIdentities.add(spYsi);
        });
    }

    const rawYear = Number.isFinite(question.exam?.year)
        ? question.exam.year
        : (Number.isFinite(question.year) ? question.year : 0);
    const trackingIds = collectQuestionAliasUids(question, null, (q) => getQuestionTrackingId(q, answerService));

    return {
        questionId: getQuestionTrackingId(question, answerService),
        trackingIds,
        track,
        sourceTracks,
        resolvedType,
        resolvedTypeUpper: String(resolvedType || '').toUpperCase(),
        subjectSlug: primarySubjectKey,
        subtopicSlugs,
        subtopicSlugSet: new Set(subtopicSlugs),
        paths,
        pathSubjectSlugs,
        pathSubtopicSlugs,
        yearSetKey: question.exam?.yearSetKey || question.yearSetKey || null,
        yearSetIdentity: primaryYearSetIdentity,
        sourceYearSetIdentities,
        year: rawYear,
        searchText: String(question.searchText || '').toLowerCase(),
    };
};

const mergeGaOverlayStructuredTags = (baseTags, gaOverlayTags, gaCount) => {
    if (!gaOverlayTags) return baseTags;
    const base = baseTags || {};
    const baseSubjects = Array.isArray(base.subjects) ? base.subjects : [];
    const gaSubjects = Array.isArray(gaOverlayTags.subjects) ? gaOverlayTags.subjects : [];
    const nextSubjects = baseSubjects.filter((s) => s?.slug !== 'ga');
    if (gaSubjects.length > 0 && gaCount > 0) {
        nextSubjects.push({ slug: 'ga', label: 'General Aptitude', count: gaCount });
    }

    const nextStructuredSubtopics = { ...(base.structuredSubtopics || {}) };
    if (Array.isArray(gaOverlayTags.structuredSubtopics?.ga) && gaOverlayTags.structuredSubtopics.ga.length > 0) {
        nextStructuredSubtopics.ga = gaOverlayTags.structuredSubtopics.ga;
    }

    const nextStructuredTopics = { ...(base.structuredTopics || {}) };
    if (Array.isArray(gaOverlayTags.structuredTopics?.['General Aptitude'])) {
        nextStructuredTopics['General Aptitude'] = gaOverlayTags.structuredTopics['General Aptitude'];
    }

    const seenYearSets = new Set();
    const nextYearSets = [];
    const addYearSet = (ys) => {
        const rawKey = String(ys?.key || ys?.yearSetIdentity || ys?.identity || '').trim();
        // Compare on the canonical identity so a legacy `2026-s2` and a canonical
        // `cse:2026:set-2` for the same paper collapse into a single row.
        const canonicalKey = resolveCanonicalYearSetKey(ys);
        if (!canonicalKey || seenYearSets.has(canonicalKey)) return;
        seenYearSets.add(canonicalKey);
        const legacyKey = ys?.legacyKey || (rawKey && rawKey !== canonicalKey ? rawKey : undefined);
        nextYearSets.push({
            ...ys,
            key: canonicalKey,
            yearSetIdentity: canonicalKey,
            ...(legacyKey ? { legacyKey } : {}),
        });
    };
    for (const ys of (base.yearSets || [])) addYearSet(ys);
    for (const ys of (gaOverlayTags.yearSets || [])) addYearSet(ys);

    const hasBaseSpan = baseSubjects.length > 0 && Number.isFinite(Number(base.minYear)) && Number.isFinite(Number(base.maxYear));
    const minYear = hasBaseSpan
        ? Math.min(Number(base.minYear), Number(gaOverlayTags.minYear || base.minYear))
        : Number(gaOverlayTags.minYear || DEFAULT_MIN_YEAR);
    const maxYear = hasBaseSpan
        ? Math.max(Number(base.maxYear), Number(gaOverlayTags.maxYear || base.maxYear))
        : Number(gaOverlayTags.maxYear || DEFAULT_MAX_YEAR);

    const questionTypes = Array.from(new Set([
        ...(base.questionTypes || ['MCQ', 'MSQ', 'NAT']),
        ...(gaOverlayTags.questionTypes || []),
    ]));

    return {
        ...base,
        minYear,
        maxYear,
        yearSets: nextYearSets,
        years: nextYearSets.map((ys) => ys.key),
        subjects: nextSubjects,
        topics: nextSubjects.map((s) => s.slug),
        structuredSubtopics: nextStructuredSubtopics,
        structuredTopics: nextStructuredTopics,
        questionTypes,
        hideYearFilters: nextYearSets.length === 0,
    };
};

const filterQuestionPool = ({
    questions,
    metaMap,
    filters,
    minYear,
    maxYear,
    defaultSelectedTypes,
    subtopicToSubjectSlug,
    solvedQuestionSet,
    bookmarkedQuestionSet,
    answerService,
    questionService,
    searchTokens,
}) => {
    if (!questions.length) return [];

    const {
        selectedYearSets,
        selectedSubjects,
        selectedSubtopics,
        selectedGaBranches = [],
        yearRange,
        hideSolved,
        showOnlySolved,
        showOnlyBookmarked,
    } = filters;

    const selectedTypes = normalizeSelectedTypes(filters.selectedTypes, { allowedTypes: defaultSelectedTypes });
    const selectedTypeSet = new Set(selectedTypes.map((type) => type.toUpperCase()));
    const selectedYearSet = new Set(selectedYearSets);
    const selectedSubjectSet = new Set(selectedSubjects);
    const selectedSubtopicSet = new Set(selectedSubtopics);
    const selectedGaSubjectSlugs = new Set(
        selectedGaBranches.map((branch) => (branch === 'da' ? 'da:general-aptitude' : 'ga')).concat(
            selectedGaBranches.includes('da') ? ['ga'] : []
        )
    );
    const isTypeConstrained = selectedTypes.length < defaultSelectedTypes.length;
    const isRangeConstrained = yearRange
        && yearRange.length === 2
        && (yearRange[0] > minYear || yearRange[1] < maxYear);

    const subtopicsByParentSubject = new Map();
    const multiMap = subtopicToSubjectSlug?.allParents;

    selectedSubtopics.forEach((subtopicSlug) => {
        const parentSlugs = multiMap?.get(subtopicSlug);
        if (parentSlugs && parentSlugs.size > 0) {
            parentSlugs.forEach((parentSlug) => {
                if (!subtopicsByParentSubject.has(parentSlug)) {
                    subtopicsByParentSubject.set(parentSlug, new Set());
                }
                subtopicsByParentSubject.get(parentSlug).add(subtopicSlug);
            });
        } else {
            const parentSlug = subtopicToSubjectSlug.get(subtopicSlug);
            if (!parentSlug) return;
            if (!subtopicsByParentSubject.has(parentSlug)) {
                subtopicsByParentSubject.set(parentSlug, new Set());
            }
            subtopicsByParentSubject.get(parentSlug).add(subtopicSlug);
        }
    });

    return questions.filter((q) => {
        const meta = metaMap.get(q.question_uid);
        const questionId = meta?.questionId || getQuestionTrackingId(q, answerService);
        const trackingIds = meta?.trackingIds;
        const isSolved = trackingIds && trackingIds.length > 0
            ? trackingIds.some((id) => solvedQuestionSet.has(id))
            : (questionId ? solvedQuestionSet.has(questionId) : false);
        const isBookmarked = trackingIds && trackingIds.length > 0
            ? trackingIds.some((id) => bookmarkedQuestionSet.has(id))
            : (questionId ? bookmarkedQuestionSet.has(questionId) : false);
        const resolvedTypeUpper = meta?.resolvedTypeUpper || questionService.normalizeTypeToken(q.type).toUpperCase();

        if (hideSolved && isSolved) return false;
        if (showOnlySolved && !isSolved) return false;
        if (showOnlyBookmarked && !isBookmarked) return false;

        if (selectedYearSets.length > 0) {
            const matchesYearSet = meta?.sourceYearSetIdentities
                ? selectedYearSets.some((ys) => meta.sourceYearSetIdentities.has(ys))
                : Boolean(meta?.yearSetIdentity && selectedYearSet.has(meta.yearSetIdentity));
            if (!matchesYearSet) return false;
        }

        if (isRangeConstrained) {
            const qYearNum = meta?.year || 0;
            if (qYearNum <= 0 || qYearNum < yearRange[0] || qYearNum > yearRange[1]) {
                return false;
            }
        }

        // Subject and Branch-GA filtering with OR composition; exclude Special Aptitude from GA branch pills.
        const qTrack = normalizeTrackTokenForGa(meta?.track || getQuestionTrack(q));
        const isGaMatch = selectedGaBranches.length > 0
            && !isAptitudeQuestion(q)
            && isBranchGaQuestion(q)
            && (meta?.sourceTracks
                ? selectedGaBranches.some((branch) => meta.sourceTracks.has(branch))
                : selectedGaBranches.includes(qTrack));

        if (isGaMatch) {
            const gaPath = meta?.paths?.find((path) => selectedGaSubjectSlugs.has(path.subjectSlug));
            const gaSubtopicFilters = gaPath
                ? subtopicsByParentSubject.get(gaPath.subjectSlug)
                : undefined;
            if (gaSubtopicFilters?.size) {
                const subtopicSlugs = meta?.subtopicSlugs || [];
                const matchesSelectedGaSubtopic = Boolean(
                    (gaPath?.subtopicSlug && gaSubtopicFilters.has(gaPath.subtopicSlug))
                    || subtopicSlugs.some((slug) => gaSubtopicFilters.has(slug))
                );
                if (!matchesSelectedGaSubtopic) {
                    return false;
                }
            }
        }

        const hasSubjectOrSubtopicFilters = selectedSubjects.length > 0 || selectedSubtopics.length > 0;
        const hasGaBranchFilters = selectedGaBranches.length > 0;

        if (hasSubjectOrSubtopicFilters || hasGaBranchFilters) {
            if (!isGaMatch) {
                if (!hasSubjectOrSubtopicFilters) {
                    return false;
                }

                const paths = meta?.paths;
                if (paths && paths.length > 0) {
                    const subtopicSlugs = meta?.subtopicSlugs || [];
                    const hasMatchingPath = paths.some((path, pathIdx) => {
                        if (selectedSubjects.length > 0 && !selectedSubjectSet.has(path.subjectSlug)) {
                            return false;
                        }
                        if (selectedSubtopics.length > 0) {
                            const isPrimary = pathIdx === 0;
                            const matchesSubtopic = (path.subtopicSlug && selectedSubtopicSet.has(path.subtopicSlug))
                                || (isPrimary && subtopicSlugs.some((slug) => selectedSubtopicSet.has(slug)));
                            if (!matchesSubtopic) {
                                return false;
                            }
                        }
                        return true;
                    });
                    if (!hasMatchingPath) {
                        return false;
                    }
                } else {
                    const qSubjectSlug = meta?.subjectSlug || q.subjectSlug || 'unknown';
                    if (selectedSubjects.length > 0 && !selectedSubjectSet.has(qSubjectSlug)) {
                        return false;
                    }
                    if (selectedSubtopics.length > 0) {
                        const qSubtopicSlugs = meta?.subtopicSlugs || [];
                        const hasMatchingSubtopic = qSubtopicSlugs.some((slug) => selectedSubtopicSet.has(slug));
                        if (!hasMatchingSubtopic) {
                            return false;
                        }
                    }
                }
            }
        }

        if (isTypeConstrained) {
            const matches = selectedTypeSet.has(resolvedTypeUpper)
                || ((resolvedTypeUpper === 'MULTI_NAT' || resolvedTypeUpper === 'MULTI_BLANK_NAT') && selectedTypeSet.has('NAT'));
            if (!matches) {
                return false;
            }
        }

        if (searchTokens.length > 0) {
            const searchText = meta?.searchText || '';
            if (!searchText) {
                return false;
            }
            for (let i = 0; i < searchTokens.length; i++) {
                if (!searchText.includes(searchTokens[i])) {
                    return false;
                }
            }
        }

        return true;
    });
};

export const FilterProvider = ({
    children,
    initialManifest = null,
    questionDataRevision = 0,
    questionService = QuestionService,
    answerService = AnswerService,
    storageKeys = STORAGE_KEYS,
    legacyStorageKeys = LEGACY_STORAGE_KEYS,
    defaultSelectedTypes = DEFAULT_SELECTED_TYPES,
    progressScope = 'gate',
    progressExportPrefix = 'gateqa-progress',
    includeExtendedProgress = true,
    initialIncludeCse = null as boolean | null,
    initialIncludeDa = null as boolean | null,
    initialIncludeIsro = null as boolean | null,
    disableGaOverlay = false,
}) => {
    const location = useLocation();
    const navigate = useNavigate();
    const [aptitudeEnabled, setAptitudeEnabled] = useAptitudeEnabled();
    const [allGateGaEnabled, setAllGateGaEnabled] = useAllGateGaEnabled();
    const gaBranchesSourceRef = useRef((() => {
        if (typeof window === 'undefined') return 'none';
        try {
            return new URLSearchParams(window.location.search || '').get('gaBranches') ? 'url' : 'none';
        } catch {
            return 'none';
        }
    })());
    const canMergeAptitude = progressScope === 'gate' && questionService === QuestionService;
    const shouldMergeAptitude = canMergeAptitude && aptitudeEnabled;
    const isAptitudeTrackUrl = useMemo(() => {
        try {
            return new URLSearchParams(location.search || '').get('track') === 'aptitude';
        } catch {
            return false;
        }
    }, [location.search]);
    const shouldMergeGaOverlay = canMergeAptitude && !disableGaOverlay && allGateGaEnabled && !isAptitudeTrackUrl;
    const shouldMergeGaOverlayRef = useRef(shouldMergeGaOverlay);
    shouldMergeGaOverlayRef.current = shouldMergeGaOverlay;

    useEffect(() => {
        if (location.pathname.includes('/question/APT-') || location.search.includes('track=aptitude')) {
            if (!aptitudeEnabled) {
                setAptitudeEnabled(true);
            } else {
                try {
                    if (window.localStorage.getItem('gateqa-aptitude-enabled') !== 'true') {
                        window.localStorage.setItem('gateqa-aptitude-enabled', 'true');
                    }
                } catch (e) {}
            }
        }
    }, [location.pathname, location.search, aptitudeEnabled, setAptitudeEnabled]);

    const [structuredTags, setStructuredTags] = useState(() => {
        const prefs = readBranchPreferences();
        const hasSelection = prefs?.hasCompletedOnboarding && Array.isArray(prefs?.selectedBranches) && prefs.selectedBranches.length > 0;
        if (hasSelection && !prefs.selectedBranches.includes(EXAM_TRACKS.CSE)) {
            for (const b of prefs.selectedBranches) {
                if (b === EXAM_TRACKS.DA && DaQuestionService.loaded) {
                    return DaQuestionService.getStructuredTags();
                }
                if (BranchQuestionService.isLoaded(b)) {
                    return BranchQuestionService.getStructuredTags(b);
                }
            }
        }
        return buildStructuredTagsFromManifest(initialManifest, questionService);
    });
    const previousStructuredTagsRef = useRef(structuredTags);
    const lastHydratedSearchRef = useRef(null);
    // Tracks a URL → state hydration that has been queued but not yet applied.
    // React Router v7 wraps navigations in `React.startTransition`, so the
    // location can lag one commit behind the filter state; without this guard
    // the hydrate and serialize effects rewrite each other's URLs forever.
    const pendingUrlHydrationRef = useRef(null);
    // Searches this provider has written to the URL itself. React Router v7
    // applies navigations inside `React.startTransition`, so an older write can
    // land after a newer one; without this, hydrating that stale location would
    // resurrect filters the user just pruned.
    const writtenSearchesRef = useRef([]);
    const navigationType = useNavigationType();
    const hasAppliedInitialManifestRef = useRef(false);

    const [filters, setFilters] = useState(() => {
        const manifestStructuredTags = buildStructuredTagsFromManifest(initialManifest, questionService);
        return {
        selectedYearSets: [],
        yearRange: [manifestStructuredTags.minYear, manifestStructuredTags.maxYear],
        selectedSubjects: [],
        selectedSubtopics: [],
        selectedGaBranches: [],
        selectedTypes: [...defaultSelectedTypes],
        hideSolved: false,
        showOnlySolved: false,
        showOnlyBookmarked: false,
        unlockDetailedSolutions: false,
        searchQuery: ''
        };
    });


    const [totalQuestions, setTotalQuestions] = useState(() => Number(initialManifest?.questionCount || 0));
    const [isInitialized, setIsInitialized] = useState(false);

    const [solvedQuestionIds, setSolvedQuestionIds] = useState([]);
    const [solvedRemovalMap, setSolvedRemovalMap] = useState({});
    const [solvedTimestampMap, setSolvedTimestampMap] = useState({});
    const [bookmarkedQuestionIds, setBookmarkedQuestionIds] = useState([]);
    const [bookmarkRemovalIds, setBookmarkRemovalIds] = useState([]);
    const [aptitudeSolvedQuestionIds, setAptitudeSolvedQuestionIds] = useState([]);
    const [aptitudeSolvedRemovalMap, setAptitudeSolvedRemovalMap] = useState({});
    const [aptitudeSolvedTimestampMap, setAptitudeSolvedTimestampMap] = useState({});
    const [aptitudeBookmarkedQuestionIds, setAptitudeBookmarkedQuestionIds] = useState([]);
    const [aptitudeBookmarkRemovalIds, setAptitudeBookmarkRemovalIds] = useState([]);
    const [daSolvedQuestionIds, setDaSolvedQuestionIds] = useState([]);
    const [daSolvedRemovalMap, setDaSolvedRemovalMap] = useState({});
    const [daSolvedTimestampMap, setDaSolvedTimestampMap] = useState({});
    const [daBookmarkedQuestionIds, setDaBookmarkedQuestionIds] = useState([]);
    const [daBookmarkRemovalIds, setDaBookmarkRemovalIds] = useState([]);
    const [isroSolvedQuestionIds, setIsroSolvedQuestionIds] = useState([]);
    const [isroSolvedRemovalMap, setIsroSolvedRemovalMap] = useState({});
    const [isroSolvedTimestampMap, setIsroSolvedTimestampMap] = useState({});
    const [isroBookmarkedQuestionIds, setIsroBookmarkedQuestionIds] = useState([]);
    const [isroBookmarkRemovalIds, setIsroBookmarkRemovalIds] = useState([]);
    const [ugcnetSolvedQuestionIds, setUgcnetSolvedQuestionIds] = useState([]);
    const [ugcnetSolvedRemovalMap, setUgcnetSolvedRemovalMap] = useState({});
    const [ugcnetSolvedTimestampMap, setUgcnetSolvedTimestampMap] = useState({});
    const [ugcnetBookmarkedQuestionIds, setUgcnetBookmarkedQuestionIds] = useState([]);
    const [ugcnetBookmarkRemovalIds, setUgcnetBookmarkRemovalIds] = useState([]);
    const getInitialTrackParam = () => {
        if (typeof window === 'undefined') return null;
        try {
            return new URLSearchParams(window.location.search).get('track');
        } catch {
            return null;
        }
    };
    const initialTrack = getInitialTrackParam();

    const [includeCse, setIncludeCseState] = useState(() => {
        if (initialTrack === 'aptitude' || initialTrack === 'da') return false;
        if (initialTrack === 'cs') return true;
        const initialPrefs = readBranchPreferences();
        const hasSelection = initialPrefs.hasCompletedOnboarding && initialPrefs.selectedBranches.length > 0;
        if (hasSelection) {
            if (!initialPrefs.selectedBranches.includes(EXAM_TRACKS.CSE)) return false;
            if (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_cse') !== null) {
                return window.localStorage.getItem('gateqa_include_cse') === 'true';
            }
            return true;
        }
        return (
            initialIncludeCse !== null
                ? Boolean(initialIncludeCse)
                : (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_cse') !== null
                    ? window.localStorage.getItem('gateqa_include_cse') === 'true'
                    : true)
        );
    });
    const [includeDa, setIncludeDaState] = useState(() => {
        if (initialTrack === 'aptitude' || initialTrack === 'cs') return false;
        if (initialTrack === 'da') return true;
        const initialPrefs = readBranchPreferences();
        const hasSelection = initialPrefs.hasCompletedOnboarding && initialPrefs.selectedBranches.length > 0;
        if (hasSelection) {
            if (!initialPrefs.selectedBranches.includes(EXAM_TRACKS.DA)) return false;
            if (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_da') !== null) {
                return window.localStorage.getItem('gateqa_include_da') === 'true';
            }
            return true;
        }
        return (
            initialIncludeDa !== null
                ? Boolean(initialIncludeDa)
                : (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_da') !== null
                    ? window.localStorage.getItem('gateqa_include_da') === 'true'
                    : urlHasTrackYearSets('da'))
        );
    });
    const [includeIsro, setIncludeIsroState] = useState(() => {
        if (initialTrack === 'aptitude' || initialTrack === 'cs' || initialTrack === 'da') return false;
        return (
            initialIncludeIsro !== null
                ? Boolean(initialIncludeIsro)
                : (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_isro') !== null
                    ? window.localStorage.getItem('gateqa_include_isro') === 'true'
                    : urlHasTrackYearSets('isro'))
        );
    });
    const [includeUgcnet, setIncludeUgcnetState] = useState(() => {
        if (initialTrack && initialTrack !== 'ugcnet') return false;
        return (
            typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ugcnet') !== null
                ? window.localStorage.getItem('gateqa_include_ugcnet') === 'true'
                : urlHasTrackYearSets('ugcnet')
        );
    });
    const [includeUgcnetPaper1, setIncludeUgcnetPaper1State] = useState(() => readUgcnetPaper1Enabled());
    const [includeEc, setIncludeEcState] = useState(() => {
        if (initialTrack && initialTrack !== 'ec') return false;
        if (initialTrack === 'ec') return true;
        const initialPrefs = readBranchPreferences();
        const hasSelection = initialPrefs.hasCompletedOnboarding && initialPrefs.selectedBranches.length > 0;
        if (hasSelection) {
            if (!initialPrefs.selectedBranches.includes(EXAM_TRACKS.EC)) return false;
            if (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ec') !== null) {
                return window.localStorage.getItem('gateqa_include_ec') === 'true';
            }
            return true;
        }
        return (
            typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ec') !== null
                ? window.localStorage.getItem('gateqa_include_ec') === 'true'
                : false
        );
    });
    const [includeEe, setIncludeEeState] = useState(() => {
        if (initialTrack && initialTrack !== 'ee') return false;
        if (initialTrack === 'ee') return true;
        const initialPrefs = readBranchPreferences();
        const hasSelection = initialPrefs.hasCompletedOnboarding && initialPrefs.selectedBranches.length > 0;
        if (hasSelection) {
            if (!initialPrefs.selectedBranches.includes(EXAM_TRACKS.EE)) return false;
            if (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ee') !== null) {
                return window.localStorage.getItem('gateqa_include_ee') === 'true';
            }
            return true;
        }
        return (
            typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ee') !== null
                ? window.localStorage.getItem('gateqa_include_ee') === 'true'
                : false
        );
    });
    const [includeMe, setIncludeMeState] = useState(() => {
        if (initialTrack && initialTrack !== 'me') return false;
        if (initialTrack === 'me') return true;
        const initialPrefs = readBranchPreferences();
        const hasSelection = initialPrefs.hasCompletedOnboarding && initialPrefs.selectedBranches.length > 0;
        if (hasSelection) {
            if (!initialPrefs.selectedBranches.includes(EXAM_TRACKS.ME)) return false;
            if (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_me') !== null) {
                return window.localStorage.getItem('gateqa_include_me') === 'true';
            }
            return true;
        }
        return (
            typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_me') !== null
                ? window.localStorage.getItem('gateqa_include_me') === 'true'
                : false
        );
    });
    const [includeCe, setIncludeCeState] = useState(() => {
        if (initialTrack && initialTrack !== 'ce') return false;
        if (initialTrack === 'ce') return true;
        const initialPrefs = readBranchPreferences();
        const hasSelection = initialPrefs.hasCompletedOnboarding && initialPrefs.selectedBranches.length > 0;
        if (hasSelection) {
            if (!initialPrefs.selectedBranches.includes(EXAM_TRACKS.CE)) return false;
            if (typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ce') !== null) {
                return window.localStorage.getItem('gateqa_include_ce') === 'true';
            }
            return true;
        }
        return (
            typeof window !== 'undefined' && window.localStorage.getItem('gateqa_include_ce') !== null
                ? window.localStorage.getItem('gateqa_include_ce') === 'true'
                : false
        );
    });

    const setIncludeEc = useCallback((valOrFn) => {
        setIncludeEcState((prev) => {
            const next = typeof valOrFn === 'function' ? valOrFn(prev) : Boolean(valOrFn);
            if (typeof window !== 'undefined') {
                try { window.localStorage.setItem('gateqa_include_ec', next ? 'true' : 'false'); } catch (e) {}
            }
            return next;
        });
    }, []);
    const setIncludeEe = useCallback((valOrFn) => {
        setIncludeEeState((prev) => {
            const next = typeof valOrFn === 'function' ? valOrFn(prev) : Boolean(valOrFn);
            if (typeof window !== 'undefined') {
                try { window.localStorage.setItem('gateqa_include_ee', next ? 'true' : 'false'); } catch (e) {}
            }
            return next;
        });
    }, []);
    const setIncludeMe = useCallback((valOrFn) => {
        setIncludeMeState((prev) => {
            const next = typeof valOrFn === 'function' ? valOrFn(prev) : Boolean(valOrFn);
            if (typeof window !== 'undefined') {
                try { window.localStorage.setItem('gateqa_include_me', next ? 'true' : 'false'); } catch (e) {}
            }
            return next;
        });
    }, []);
    const setIncludeCe = useCallback((valOrFn) => {
        setIncludeCeState((prev) => {
            const next = typeof valOrFn === 'function' ? valOrFn(prev) : Boolean(valOrFn);
            if (typeof window !== 'undefined') {
                try { window.localStorage.setItem('gateqa_include_ce', next ? 'true' : 'false'); } catch (e) {}
            }
            return next;
        });
    }, []);

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const trackParam = params.get('track');
        if (trackParam === 'aptitude') {
            setIncludeCseState(false);
            setIncludeDaState(false);
            setIncludeIsroState(false);
            setIncludeUgcnetState(false);
            setIncludeEcState(false);
            setIncludeEeState(false);
            setIncludeMeState(false);
            setIncludeCeState(false);
            setFilters(prev => (prev.selectedYearSets.length > 0 || (prev.selectedGaBranches && prev.selectedGaBranches.length > 0) ? { ...prev, selectedYearSets: [], selectedGaBranches: [] } : prev));
            if (!aptitudeEnabled) {
                setAptitudeEnabled(true);
            }
        } else if (trackParam === 'cs') {
            setIncludeCseState(true);
            setIncludeDaState(false);
            setIncludeIsroState(false);
            setIncludeUgcnetState(false);
            setIncludeEcState(false);
            setIncludeEeState(false);
            setIncludeMeState(false);
            setIncludeCeState(false);
            if (!shouldMergeGaOverlayRef.current) {
                setFilters(prev => (prev.selectedGaBranches && prev.selectedGaBranches.length > 0 ? { ...prev, selectedGaBranches: [] } : prev));
            }
            if (aptitudeEnabled) {
                setAptitudeEnabled(false);
            }
        } else if (trackParam === 'da') {
            setIncludeCseState(false);
            setIncludeDaState(true);
            setIncludeIsroState(false);
            setIncludeUgcnetState(false);
            setIncludeEcState(false);
            setIncludeEeState(false);
            setIncludeMeState(false);
            setIncludeCeState(false);
            if (!shouldMergeGaOverlayRef.current) {
                setFilters(prev => (prev.selectedGaBranches && prev.selectedGaBranches.length > 0 ? { ...prev, selectedGaBranches: [] } : prev));
            }
            if (aptitudeEnabled) {
                setAptitudeEnabled(false);
            }
        } else if (['ec', 'ee', 'me', 'ce'].includes(trackParam)) {
            setIncludeCseState(false);
            setIncludeDaState(false);
            setIncludeIsroState(false);
            setIncludeUgcnetState(false);
            setIncludeEcState(trackParam === 'ec');
            setIncludeEeState(trackParam === 'ee');
            setIncludeMeState(trackParam === 'me');
            setIncludeCeState(trackParam === 'ce');
            if (!shouldMergeGaOverlayRef.current) {
                setFilters(prev => (prev.selectedGaBranches && prev.selectedGaBranches.some(b => b !== trackParam) ? { ...prev, selectedGaBranches: prev.selectedGaBranches.filter(b => b === trackParam) } : prev));
            }
            if (aptitudeEnabled) {
                setAptitudeEnabled(false);
            }
        }
    }, [location.search, aptitudeEnabled, setAptitudeEnabled]);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const handleDaChange = (event) => {
            if (event?.detail && typeof event.detail.enabled === 'boolean') {
                setIncludeDaState(event.detail.enabled);
            }
        };
        const handleIsroChange = (event) => {
            if (event?.detail && typeof event.detail.enabled === 'boolean') {
                setIncludeIsroState(event.detail.enabled);
            }
        };
        const handleUgcnetChange = (event) => {
            if (event?.detail && typeof event.detail.enabled === 'boolean') {
                setIncludeUgcnetState(event.detail.enabled);
            }
        };
        const handleUgcnetPaper1Change = (event) => {
            if (event?.detail && typeof event.detail.enabled === 'boolean') {
                setIncludeUgcnetPaper1State(event.detail.enabled);
            }
        };
        window.addEventListener('gateqa:da-enabled-change', handleDaChange);
        window.addEventListener('gateqa:isro-enabled-change', handleIsroChange);
        window.addEventListener('gateqa:ugcnet-enabled-change', handleUgcnetChange);
        window.addEventListener('gateqa:ugcnet-paper1-change', handleUgcnetPaper1Change);
        return () => {
            window.removeEventListener('gateqa:da-enabled-change', handleDaChange);
            window.removeEventListener('gateqa:isro-enabled-change', handleIsroChange);
            window.removeEventListener('gateqa:ugcnet-enabled-change', handleUgcnetChange);
            window.removeEventListener('gateqa:ugcnet-paper1-change', handleUgcnetPaper1Change);
        };
    }, []);

    const [branchPreferences, setBranchPreferences] = useState(() => readBranchPreferences());
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const handleBranchChange = () => {
            const nextPrefs = readBranchPreferences();
            setBranchPreferences(nextPrefs);
            const selected = nextPrefs?.selectedBranches || [];
            if (selected.length > 0) {
                setIncludeCseState(selected.includes(EXAM_TRACKS.CSE));
                setIncludeDaState(selected.includes(EXAM_TRACKS.DA));
                setIncludeEcState(selected.includes(EXAM_TRACKS.EC));
                setIncludeEeState(selected.includes(EXAM_TRACKS.EE));
                setIncludeMeState(selected.includes(EXAM_TRACKS.ME));
                setIncludeCeState(selected.includes(EXAM_TRACKS.CE));
                if (!selected.includes(EXAM_TRACKS.CSE)) {
                    setIncludeIsroState(false);
                    setIncludeUgcnetState(false);
                }
            } else {
                setIncludeCseState(true);
                setIncludeDaState(false);
                setIncludeEcState(false);
                setIncludeEeState(false);
                setIncludeMeState(false);
                setIncludeCeState(false);
                setIncludeIsroState(false);
                setIncludeUgcnetState(false);
            }

            if (selected.length > 0 && !selected.includes(EXAM_TRACKS.CSE)) {
                const active = nextPrefs.activeBranch || selected[0];
                if (BranchQuestionService.isLoaded(active)) {
                    setStructuredTags(BranchQuestionService.getStructuredTags(active));
                }
            } else if (selected.includes(EXAM_TRACKS.CSE)) {
                setStructuredTags(buildStructuredTagsFromManifest(initialManifest, questionService));
            }
        };
        window.addEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
        return () => {
            window.removeEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
        };
    }, []);

    const selectedBranches = branchPreferences?.selectedBranches || [];
    const hasBranchSelection = selectedBranches.length > 0;
    const isCseEnrolled = !hasBranchSelection || selectedBranches.includes(EXAM_TRACKS.CSE);
    const isDaEnrolled = hasBranchSelection ? selectedBranches.includes(EXAM_TRACKS.DA) : Boolean(initialIncludeDa);
    const isEcEnrolled = hasBranchSelection && selectedBranches.includes(EXAM_TRACKS.EC);
    const isEeEnrolled = hasBranchSelection && selectedBranches.includes(EXAM_TRACKS.EE);
    const isMeEnrolled = hasBranchSelection && selectedBranches.includes(EXAM_TRACKS.ME);
    const isCeEnrolled = hasBranchSelection && selectedBranches.includes(EXAM_TRACKS.CE);
    const shouldIncludeIsro = isCseEnrolled && Boolean(includeIsro);
    const shouldIncludeUgcnet = isCseEnrolled && Boolean(includeUgcnet);

    const prevShouldMergeGaOverlayRef = useRef(shouldMergeGaOverlay);
    useEffect(() => {
        const wasEnabled = prevShouldMergeGaOverlayRef.current;
        prevShouldMergeGaOverlayRef.current = shouldMergeGaOverlay;
        if (wasEnabled === shouldMergeGaOverlay) {
            return;
        }

        if (shouldMergeGaOverlay) {
            if (gaBranchesSourceRef.current === 'url') {
                return;
            }
            setFilters((prev) => {
                const hasUiGaBranches = Array.isArray(prev.selectedGaBranches) && prev.selectedGaBranches.length > 0;
                const hasDaGaSubject = prev.selectedSubjects.includes('da:general-aptitude');
                const hasGaSubject = prev.selectedSubjects.includes('ga');
                if (!hasUiGaBranches && !hasDaGaSubject && !hasGaSubject) {
                    return prev;
                }
                gaBranchesSourceRef.current = 'ui';
                return {
                    ...prev,
                    selectedGaBranches: [...ALL_GATE_GA_BRANCHES],
                    selectedSubjects: prev.selectedSubjects.filter(
                        (slug) => slug !== 'da:general-aptitude' && slug !== 'ga'
                    ),
                };
            });
            return;
        }

        if (gaBranchesSourceRef.current === 'url') {
            return;
        }
        const enrolledActiveGaBranches = new Set();
        if (isCseEnrolled && includeCse) enrolledActiveGaBranches.add('cse');
        if (isEcEnrolled && includeEc) enrolledActiveGaBranches.add('ec');
        if (isEeEnrolled && includeEe) enrolledActiveGaBranches.add('ee');
        if (isMeEnrolled && includeMe) enrolledActiveGaBranches.add('me');
        if (isCeEnrolled && includeCe) enrolledActiveGaBranches.add('ce');
        setFilters((prev) => {
            const currentGa = Array.isArray(prev.selectedGaBranches) ? prev.selectedGaBranches : [];
            if (currentGa.length === 0) return prev;
            const nextGa = currentGa.filter((branch) => enrolledActiveGaBranches.has(branch));
            if (nextGa.length === currentGa.length) return prev;
            gaBranchesSourceRef.current = nextGa.length > 0 ? 'ui' : 'none';
            return {
                ...prev,
                selectedGaBranches: nextGa,
            };
        });
    }, [
        shouldMergeGaOverlay,
        isCseEnrolled, includeCse,
        isEcEnrolled, includeEc,
        isEeEnrolled, includeEe,
        isMeEnrolled, includeMe,
        isCeEnrolled, includeCe,
    ]);
    const [daQuestions, setDaQuestions] = useState(() => (
        DaQuestionService.loaded ? normalizeQuestionPool(DaQuestionService.questions) : []
    ));
    const [daLoading, setDaLoading] = useState(false);
    const [daError, setDaError] = useState('');
    const [isroQuestions, setIsroQuestions] = useState(() => (
        IsroQuestionService.loaded ? normalizeQuestionPool(IsroQuestionService.questions) : []
    ));
    const [isroLoading, setIsroLoading] = useState(false);
    const [isroError, setIsroError] = useState('');
    const [ugcnetQuestions, setUgcnetQuestions] = useState(() => (
        UgcnetQuestionService.loaded ? normalizeQuestionPool(UgcnetQuestionService.questions) : []
    ));
    const [ugcnetLoading, setUgcnetLoading] = useState(false);
    const [ugcnetError, setUgcnetError] = useState('');
    const [ecQuestions, setEcQuestions] = useState(() => (
        BranchQuestionService.isLoaded('ec') ? normalizeQuestionPool(BranchQuestionService.getQuestions('ec')) : []
    ));
    const [ecLoading, setEcLoading] = useState(false);
    const [ecError, setEcError] = useState('');
    const [eeQuestions, setEeQuestions] = useState(() => (
        BranchQuestionService.isLoaded('ee') ? normalizeQuestionPool(BranchQuestionService.getQuestions('ee')) : []
    ));
    const [eeLoading, setEeLoading] = useState(false);
    const [eeError, setEeError] = useState('');
    const [meQuestions, setMeQuestions] = useState(() => (
        BranchQuestionService.isLoaded('me') ? normalizeQuestionPool(BranchQuestionService.getQuestions('me')) : []
    ));
    const [meLoading, setMeLoading] = useState(false);
    const [meError, setMeError] = useState('');
    const [ceQuestions, setCeQuestions] = useState(() => (
        BranchQuestionService.isLoaded('ce') ? normalizeQuestionPool(BranchQuestionService.getQuestions('ce')) : []
    ));
    const [ceLoading, setCeLoading] = useState(false);
    const [ceError, setCeError] = useState('');
    const [aptitudeQuestions, setAptitudeQuestions] = useState(() => (
        AptitudeQuestionService.loaded ? normalizeQuestionPool(AptitudeQuestionService.questions) : []
    ));
    const [aptitudeLoading, setAptitudeLoading] = useState(false);
    const [aptitudeError, setAptitudeError] = useState('');
    const [isProgressStorageAvailable, setIsProgressStorageAvailable] = useState(true);
    const [hasLoadedProgressState, setHasLoadedProgressState] = useState(false);
    const [gaOverlayQuestions, setGaOverlayQuestions] = useState([]);
    const [gaOverlayTags, setGaOverlayTags] = useState(null);
    const [gaOverlayLoading, setGaOverlayLoading] = useState(false);
    const [gaOverlayError, setGaOverlayError] = useState('');
    const [gaOverlayRetryNonce, setGaOverlayRetryNonce] = useState(0);

    const urlHydrationSubtopicToSubjectSlug = useMemo(
        () => buildSubtopicToSubjectSlugMap(
            shouldMergeGaOverlay && gaOverlayTags?.structuredSubtopics?.ga
                ? { ...(structuredTags.structuredSubtopics || {}), ga: gaOverlayTags.structuredSubtopics.ga }
                : structuredTags.structuredSubtopics,
            questionService
        ),
        [structuredTags.structuredSubtopics, shouldMergeGaOverlay, gaOverlayTags, questionService]
    );
    const isPracticePath = location.pathname === PRACTICE_ROUTE
        || location.pathname.startsWith(`${PRACTICE_ROUTE}/question/`);
    const isTrackerPath = location.pathname === TRACKER_ROUTE
        || location.pathname.startsWith(`${TRACKER_ROUTE}/`);
    const isInsightsPath = location.pathname === INSIGHTS_ROUTE
        || location.pathname.startsWith(`${INSIGHTS_ROUTE}/`);
    const urlHasGaBranches = useMemo(() => {
        try {
            return Boolean(new URLSearchParams(location.search || '').get('gaBranches'));
        } catch {
            return false;
        }
    }, [location.search]);
    const shouldFetchGaOverlay = shouldMergeGaOverlay
        && (isPracticePath || isTrackerPath || isInsightsPath || urlHasGaBranches);

    const retryGaOverlay = useCallback(() => {
        setGaOverlayError('');
        setGaOverlayRetryNonce((n) => n + 1);
    }, []);

    useEffect(() => {
        if (!shouldMergeGaOverlay) {
            setGaOverlayQuestions([]);
            setGaOverlayTags(null);
            setGaOverlayLoading(false);
            setGaOverlayError('');
            return undefined;
        }
        if (!shouldFetchGaOverlay) {
            return undefined;
        }

        let cancelled = false;
        const loadGaOverlay = async () => {
            setGaOverlayLoading(true);
            setGaOverlayError('');
            try {
                const { GaOverlayService } = await import('../services/GaOverlayService');
                const rows = await GaOverlayService.init();
                if (cancelled) return;
                setGaOverlayQuestions(normalizeQuestionPool(rows));
                setGaOverlayTags(GaOverlayService.getStructuredTags());
                setGaOverlayError('');
            } catch (error) {
                if (cancelled) return;
                setGaOverlayQuestions([]);
                setGaOverlayTags(null);
                setGaOverlayError(error?.message || 'Unable to load Unified GATE GA questions.');
            } finally {
                if (!cancelled) setGaOverlayLoading(false);
            }
        };

        void loadGaOverlay();
        return () => {
            cancelled = true;
        };
    }, [shouldMergeGaOverlay, shouldFetchGaOverlay, gaOverlayRetryNonce]);

    useEffect(() => {
        if (!shouldMergeAptitude) {
            return undefined;
        }

        let cancelled = false;

        const loadAptitudeQuestions = async () => {
            if (AptitudeQuestionService.loaded) {
                setAptitudeQuestions(normalizeQuestionPool(AptitudeQuestionService.questions));
                setAptitudeError('');
                setAptitudeLoading(false);
                return;
            }

            setAptitudeLoading(true);
            setAptitudeError('');
            try {
                await AptitudeQuestionService.init();
                if (cancelled) {
                    return;
                }
                setAptitudeQuestions(normalizeQuestionPool(AptitudeQuestionService.questions));
                setAptitudeError('');
            } catch (error) {
                if (cancelled) {
                    return;
                }
                setAptitudeQuestions([]);
                setAptitudeError(error.message || 'Unable to load aptitude questions.');
            } finally {
                if (!cancelled) {
                    setAptitudeLoading(false);
                }
            }
        };

        void loadAptitudeQuestions();

        return () => {
            cancelled = true;
        };
    }, [shouldMergeAptitude]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            try { window.localStorage.setItem('gateqa_include_cse', includeCse ? 'true' : 'false'); } catch (e) {}
        }
    }, [includeCse]);

    useEffect(() => {
        if (!isDaEnrolled || !includeDa) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('da:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('da:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('da:'));
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                };
            });
            setDaQuestions([]);
            setDaLoading(false);
            setDaError('');
            return undefined;
        }

        let cancelled = false;
        const loadDaQuestions = async () => {
            if (DaQuestionService.loaded) {
                setDaQuestions(normalizeQuestionPool(DaQuestionService.questions));
                return;
            }
            setDaLoading(true);
            setDaError('');
            try {
                await DaQuestionService.init();
                if (!cancelled) setDaQuestions(normalizeQuestionPool(DaQuestionService.questions));
            } catch (error) {
                if (!cancelled) {
                    setDaQuestions([]);
                    setDaError(error.message || 'Unable to load GATE DA questions.');
                }
            } finally {
                if (!cancelled) setDaLoading(false);
            }
        };
        void loadDaQuestions();
        return () => { cancelled = true; };
    }, [isDaEnrolled, includeDa]);

    useEffect(() => {
        if (!shouldIncludeIsro) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('isro:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('isro:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('isro:'));
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                };
            });
            return undefined;
        }

        let cancelled = false;
        const loadIsroQuestions = async () => {
            if (IsroQuestionService.loaded) {
                setIsroQuestions(normalizeQuestionPool(IsroQuestionService.questions));
                return;
            }
            setIsroLoading(true);
            setIsroError('');
            try {
                await IsroQuestionService.init();
                if (!cancelled) setIsroQuestions(normalizeQuestionPool(IsroQuestionService.questions));
            } catch (error) {
                if (!cancelled) {
                    setIsroQuestions([]);
                    setIsroError(error.message || 'Unable to load ISRO questions.');
                }
            } finally {
                if (!cancelled) setIsroLoading(false);
            }
        };
        void loadIsroQuestions();
        return () => { cancelled = true; };
    }, [shouldIncludeIsro]);

    useEffect(() => {
        if (!shouldIncludeUgcnet) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('ugcnet:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('ugcnet:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('ugcnet:'));
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                };
            });
            return undefined;
        }

        let cancelled = false;
        const loadUgcnetQuestions = async () => {
            if (UgcnetQuestionService.loaded) {
                setUgcnetQuestions(normalizeQuestionPool(UgcnetQuestionService.questions));
                return;
            }
            setUgcnetLoading(true);
            setUgcnetError('');
            try {
                await UgcnetQuestionService.init();
                if (!cancelled) setUgcnetQuestions(normalizeQuestionPool(UgcnetQuestionService.questions));
            } catch (error) {
                if (!cancelled) {
                    setUgcnetQuestions([]);
                    setUgcnetError(error?.message || 'Unable to load UGC NET questions.');
                }
            } finally {
                if (!cancelled) setUgcnetLoading(false);
            }
        };
        void loadUgcnetQuestions();
        return () => { cancelled = true; };
    }, [shouldIncludeUgcnet]);

    useEffect(() => {
        if (!isEcEnrolled || !includeEc) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('ec-') && !String(s || '').startsWith('ec:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('ec-') && !String(st || '').startsWith('ec:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('ec:'));
                const nextGaBranches = shouldMergeGaOverlayRef.current
                    ? (prev.selectedGaBranches || [])
                    : (prev.selectedGaBranches || []).filter((b) => b !== 'ec');
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                    && nextGaBranches.length === (prev.selectedGaBranches || []).length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                    selectedGaBranches: nextGaBranches,
                };
            });
            setEcQuestions([]);
            setEcLoading(false);
            setEcError('');
            return undefined;
        }

        let cancelled = false;
        const loadEcQuestions = async () => {
            if (BranchQuestionService.isLoaded('ec')) {
                setEcQuestions(normalizeQuestionPool(BranchQuestionService.getQuestions('ec')));
                return;
            }
            setEcLoading(true);
            setEcError('');
            try {
                const qs = await BranchQuestionService.init('ec');
                if (!cancelled) setEcQuestions(normalizeQuestionPool(qs));
            } catch (error) {
                if (!cancelled) {
                    setEcQuestions([]);
                    setEcError(error?.message || 'Unable to load GATE EC questions.');
                }
            } finally {
                if (!cancelled) setEcLoading(false);
            }
        };
        void loadEcQuestions();
        return () => { cancelled = true; };
    }, [isEcEnrolled, includeEc]);

    useEffect(() => {
        if (!isEeEnrolled || !includeEe) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('ee-') && !String(s || '').startsWith('ee:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('ee-') && !String(st || '').startsWith('ee:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('ee:'));
                const nextGaBranches = shouldMergeGaOverlayRef.current
                    ? (prev.selectedGaBranches || [])
                    : (prev.selectedGaBranches || []).filter((b) => b !== 'ee');
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                    && nextGaBranches.length === (prev.selectedGaBranches || []).length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                    selectedGaBranches: nextGaBranches,
                };
            });
            setEeQuestions([]);
            setEeLoading(false);
            setEeError('');
            return undefined;
        }

        let cancelled = false;
        const loadEeQuestions = async () => {
            if (BranchQuestionService.isLoaded('ee')) {
                setEeQuestions(normalizeQuestionPool(BranchQuestionService.getQuestions('ee')));
                return;
            }
            setEeLoading(true);
            setEeError('');
            try {
                const qs = await BranchQuestionService.init('ee');
                if (!cancelled) setEeQuestions(normalizeQuestionPool(qs));
            } catch (error) {
                if (!cancelled) {
                    setEeQuestions([]);
                    setEeError(error?.message || 'Unable to load GATE EE questions.');
                }
            } finally {
                if (!cancelled) setEeLoading(false);
            }
        };
        void loadEeQuestions();
        return () => { cancelled = true; };
    }, [isEeEnrolled, includeEe]);

    useEffect(() => {
        if (!isMeEnrolled || !includeMe) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('me-') && !String(s || '').startsWith('me:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('me-') && !String(st || '').startsWith('me:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('me:'));
                const nextGaBranches = shouldMergeGaOverlayRef.current
                    ? (prev.selectedGaBranches || [])
                    : (prev.selectedGaBranches || []).filter((b) => b !== 'me');
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                    && nextGaBranches.length === (prev.selectedGaBranches || []).length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                    selectedGaBranches: nextGaBranches,
                };
            });
            setMeQuestions([]);
            setMeLoading(false);
            setMeError('');
            return undefined;
        }

        let cancelled = false;
        const loadMeQuestions = async () => {
            if (BranchQuestionService.isLoaded('me')) {
                setMeQuestions(normalizeQuestionPool(BranchQuestionService.getQuestions('me')));
                return;
            }
            setMeLoading(true);
            setMeError('');
            try {
                const qs = await BranchQuestionService.init('me');
                if (!cancelled) setMeQuestions(normalizeQuestionPool(qs));
            } catch (error) {
                if (!cancelled) {
                    setMeQuestions([]);
                    setMeError(error?.message || 'Unable to load GATE ME questions.');
                }
            } finally {
                if (!cancelled) setMeLoading(false);
            }
        };
        void loadMeQuestions();
        return () => { cancelled = true; };
    }, [isMeEnrolled, includeMe]);

    useEffect(() => {
        if (!isCeEnrolled || !includeCe) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('ce-') && !String(s || '').startsWith('ce:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('ce-') && !String(st || '').startsWith('ce:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('ce:'));
                const nextGaBranches = shouldMergeGaOverlayRef.current
                    ? (prev.selectedGaBranches || [])
                    : (prev.selectedGaBranches || []).filter((b) => b !== 'ce');
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                    && nextGaBranches.length === (prev.selectedGaBranches || []).length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                    selectedGaBranches: nextGaBranches,
                };
            });
            setCeQuestions([]);
            setCeLoading(false);
            setCeError('');
            return undefined;
        }

        let cancelled = false;
        const loadCeQuestions = async () => {
            if (BranchQuestionService.isLoaded('ce')) {
                setCeQuestions(normalizeQuestionPool(BranchQuestionService.getQuestions('ce')));
                return;
            }
            setCeLoading(true);
            setCeError('');
            try {
                const qs = await BranchQuestionService.init('ce');
                if (!cancelled) setCeQuestions(normalizeQuestionPool(qs));
            } catch (error) {
                if (!cancelled) {
                    setCeQuestions([]);
                    setCeError(error?.message || 'Unable to load GATE CE questions.');
                }
            } finally {
                if (!cancelled) setCeLoading(false);
            }
        };
        void loadCeQuestions();
        return () => { cancelled = true; };
    }, [isCeEnrolled, includeCe]);

    const baseQuestions = questionService.questions;
    const activeCseQuestions = (isCseEnrolled && includeCse) ? baseQuestions : EMPTY_QUESTION_LIST;
    const activeAptitudeQuestions = shouldMergeAptitude ? aptitudeQuestions : EMPTY_QUESTION_LIST;
    const activeDaQuestions = (isDaEnrolled && includeDa) ? daQuestions : EMPTY_QUESTION_LIST;
    const activeIsroQuestions = (isCseEnrolled && shouldIncludeIsro) ? isroQuestions : EMPTY_QUESTION_LIST;
    const activeUgcnetQuestions = useMemo(() => {
        if (!isCseEnrolled || !shouldIncludeUgcnet) return EMPTY_QUESTION_LIST;
        if (includeUgcnetPaper1) return ugcnetQuestions;
        return ugcnetQuestions.filter((q) => q?.paper_track !== 'general' && q?.subjectSlug !== 'paper-1');
    }, [includeUgcnetPaper1, isCseEnrolled, shouldIncludeUgcnet, ugcnetQuestions]);
    const activeEcQuestions = (isEcEnrolled && includeEc) ? ecQuestions : EMPTY_QUESTION_LIST;
    const activeEeQuestions = (isEeEnrolled && includeEe) ? eeQuestions : EMPTY_QUESTION_LIST;
    const activeMeQuestions = (isMeEnrolled && includeMe) ? meQuestions : EMPTY_QUESTION_LIST;
    const activeCeQuestions = (isCeEnrolled && includeCe) ? ceQuestions : EMPTY_QUESTION_LIST;
    const allQuestions = useMemo(() => {
        if (
            !activeCseQuestions.length &&
            !activeDaQuestions.length &&
            !activeIsroQuestions.length &&
            !activeUgcnetQuestions.length &&
            !activeAptitudeQuestions.length &&
            !activeEcQuestions.length &&
            !activeEeQuestions.length &&
            !activeMeQuestions.length &&
            !activeCeQuestions.length
        ) {
            return [];
        }
        return normalizeQuestionPool([
            ...activeCseQuestions,
            ...activeDaQuestions,
            ...activeIsroQuestions,
            ...activeUgcnetQuestions,
            ...activeAptitudeQuestions,
            ...activeEcQuestions,
            ...activeEeQuestions,
            ...activeMeQuestions,
            ...activeCeQuestions,
        ]);
    }, [
        activeAptitudeQuestions,
        activeCseQuestions,
        activeDaQuestions,
        activeIsroQuestions,
        activeUgcnetQuestions,
        activeEcQuestions,
        activeEeQuestions,
        activeMeQuestions,
        activeCeQuestions,
        questionDataRevision
    ]);

    const questionByUidMap = useMemo(() => {
        const map = new Map();
        allQuestions.forEach((question) => {
            const uid = String(question?.question_uid || '').trim();
            if (uid) {
                map.set(uid, question);
            }
        });
        return map;
    }, [allQuestions]);

    const questionFilterMetaByUid = useMemo(() => {
        const map = new Map();
        allQuestions.forEach((question) => {
            const uid = String(question?.question_uid || '').trim();
            if (!uid) return;
            map.set(uid, buildQuestionFilterMeta(question, answerService, questionService));
        });
        return map;
    }, [allQuestions, answerService, questionService]);

    const hasActiveGaOverlay = shouldMergeGaOverlay && gaOverlayQuestions.length > 0;

    const gaOverlayMetaByUid = useMemo(() => {
        const map = new Map();
        if (!hasActiveGaOverlay) return map;
        gaOverlayQuestions.forEach((question) => {
            const uid = String(question?.question_uid || '').trim();
            if (!uid) return;
            map.set(uid, buildQuestionFilterMeta(question, answerService, questionService));
        });
        return map;
    }, [hasActiveGaOverlay, gaOverlayQuestions, answerService, questionService]);

    const practiceQuestions = useMemo(() => {
        if (!hasActiveGaOverlay) return allQuestions;
        const nonGaQuestions = allQuestions.filter((q) => !isBranchGaQuestion(q) || isAptitudeQuestion(q));
        return [...nonGaQuestions, ...gaOverlayQuestions];
    }, [allQuestions, hasActiveGaOverlay, gaOverlayQuestions]);

    const practiceQuestionMap = useMemo(() => {
        if (!hasActiveGaOverlay) return questionByUidMap;
        const map = new Map(questionByUidMap);
        gaOverlayQuestions.forEach((question) => {
            const uid = String(question?.question_uid || '').trim();
            if (uid) map.set(uid, question);
            if (question?.legacy_uid) {
                map.set(String(question.legacy_uid).trim(), question);
            }
            if (Array.isArray(question?.alias_uids)) {
                question.alias_uids.forEach((aliasUid) => {
                    const cleanAlias = String(aliasUid || '').trim();
                    if (cleanAlias) map.set(cleanAlias, question);
                });
            }
            if (Array.isArray(question?.source_papers)) {
                question.source_papers.forEach((sp) => {
                    const paperUid = String(sp?.uid || '').trim();
                    if (paperUid) map.set(paperUid, question);
                });
            }
        });
        return map;
    }, [questionByUidMap, hasActiveGaOverlay, gaOverlayQuestions]);

    const practiceQuestionFilterMetaByUid = useMemo(() => {
        if (!hasActiveGaOverlay) return questionFilterMetaByUid;
        const map = new Map(questionFilterMetaByUid);
        gaOverlayMetaByUid.forEach((meta, uid) => {
            map.set(uid, meta);
        });
        return map;
    }, [questionFilterMetaByUid, gaOverlayMetaByUid, hasActiveGaOverlay]);

    const practiceStructuredTags = useMemo(() => {
        if (!shouldMergeGaOverlay || !gaOverlayTags) return structuredTags;
        return mergeGaOverlayStructuredTags(structuredTags, gaOverlayTags, gaOverlayQuestions.length);
    }, [shouldMergeGaOverlay, gaOverlayTags, gaOverlayQuestions.length, structuredTags]);

    const previousPracticeTagsRef = useRef(practiceStructuredTags);

    useEffect(() => {
        const prevTags = previousPracticeTagsRef.current;
        previousPracticeTagsRef.current = practiceStructuredTags;
        const nextMin = Number(practiceStructuredTags?.minYear || 0);
        const nextMax = Number(practiceStructuredTags?.maxYear || 0);
        if (nextMin <= 0 || nextMax <= 0) return;

        setFilters((prev) => {
            const prevMin = Number(prevTags?.minYear || 0);
            const prevMax = Number(prevTags?.maxYear || 0);
            const wasAtFullSpan = (
                Array.isArray(prev.yearRange)
                && prev.yearRange.length === 2
                && prevMin > 0
                && prevMax > 0
                && Number(prev.yearRange[0]) === prevMin
                && Number(prev.yearRange[1]) === prevMax
            );
            const isOutOfRange = (
                !Array.isArray(prev.yearRange)
                || prev.yearRange.length !== 2
                || prev.yearRange[0] < nextMin
                || prev.yearRange[1] > nextMax
                || prev.yearRange[0] > prev.yearRange[1]
            );
            if (!wasAtFullSpan && !isOutOfRange) {
                return prev;
            }
            if (prev.yearRange[0] === nextMin && prev.yearRange[1] === nextMax) {
                return prev;
            }
            return {
                ...prev,
                yearRange: [nextMin, nextMax],
            };
        });
    }, [practiceStructuredTags]);

    const mockEligibleQuestions = allQuestions;

    useEffect(() => {
        if (
            hasAppliedInitialManifestRef.current ||
            !initialManifest ||
            questionService.questions.length > 0 ||
            isInitialized ||
            (hasBranchSelection && !isCseEnrolled)
        ) {
            return;
        }

        hasAppliedInitialManifestRef.current = true;
        const manifestStructuredTags = buildStructuredTagsFromManifest(initialManifest, questionService);
        setStructuredTags(manifestStructuredTags);
        setTotalQuestions(Number(initialManifest.questionCount || 0));

        const { minYear, maxYear } = manifestStructuredTags;
        setFilters(prev => ({
            ...prev,
            yearRange: hasCustomYearRange(prev.yearRange, minYear, maxYear)
                ? prev.yearRange
                : [minYear, maxYear]
        }));
    }, [initialManifest, questionService, isInitialized, hasBranchSelection, isCseEnrolled]);

    useEffect(() => {
        const hasActiveQuestions = (
            activeCseQuestions.length > 0 ||
            activeDaQuestions.length > 0 ||
            activeIsroQuestions.length > 0 ||
            activeUgcnetQuestions.length > 0 ||
            activeAptitudeQuestions.length > 0 ||
            activeEcQuestions.length > 0 ||
            activeEeQuestions.length > 0 ||
            activeMeQuestions.length > 0 ||
            activeCeQuestions.length > 0
        );

        const hasIncludedBranch = (
            (isCseEnrolled && includeCse) ||
            (isDaEnrolled && includeDa) ||
            (isEcEnrolled && includeEc) ||
            (isEeEnrolled && includeEe) ||
            (isMeEnrolled && includeMe) ||
            (isCeEnrolled && includeCe) ||
            shouldMergeAptitude ||
            shouldIncludeIsro ||
            shouldIncludeUgcnet
        );

        if (hasActiveQuestions || hasIncludedBranch) {
            let tags = null;
            if (activeCseQuestions.length > 0 || (isCseEnrolled && includeCse && questionService.questions.length > 0)) {
                tags = questionService.getStructuredTags();
            }
            if (activeDaQuestions.length > 0 || (isDaEnrolled && includeDa && DaQuestionService.loaded)) {
                tags = tags ? mergeStructuredTags(tags, DaQuestionService.getStructuredTags()) : DaQuestionService.getStructuredTags();
            }
            if (activeIsroQuestions.length > 0 || (shouldIncludeIsro && IsroQuestionService.loaded)) {
                tags = tags ? mergeStructuredTags(tags, IsroQuestionService.getStructuredTags()) : IsroQuestionService.getStructuredTags();
            }
            if (activeUgcnetQuestions.length > 0 || (shouldIncludeUgcnet && UgcnetQuestionService.loaded)) {
                const ugcnetTags = UgcnetQuestionService.getStructuredTags({ includePaper1: includeUgcnetPaper1 });
                tags = tags ? mergeStructuredTags(tags, ugcnetTags) : ugcnetTags;
            }
            if (activeAptitudeQuestions.length > 0 || (shouldMergeAptitude && AptitudeQuestionService.loaded)) {
                tags = tags ? mergeStructuredTags(tags, AptitudeQuestionService.getStructuredTags()) : AptitudeQuestionService.getStructuredTags();
            }
            if (activeEcQuestions.length > 0 || (isEcEnrolled && includeEc && BranchQuestionService.isLoaded('ec'))) {
                tags = tags ? mergeStructuredTags(tags, BranchQuestionService.getStructuredTags('ec')) : BranchQuestionService.getStructuredTags('ec');
            }
            if (activeEeQuestions.length > 0 || (isEeEnrolled && includeEe && BranchQuestionService.isLoaded('ee'))) {
                tags = tags ? mergeStructuredTags(tags, BranchQuestionService.getStructuredTags('ee')) : BranchQuestionService.getStructuredTags('ee');
            }
            if (activeMeQuestions.length > 0 || (isMeEnrolled && includeMe && BranchQuestionService.isLoaded('me'))) {
                tags = tags ? mergeStructuredTags(tags, BranchQuestionService.getStructuredTags('me')) : BranchQuestionService.getStructuredTags('me');
            }
            if (activeCeQuestions.length > 0 || (isCeEnrolled && includeCe && BranchQuestionService.isLoaded('ce'))) {
                tags = tags ? mergeStructuredTags(tags, BranchQuestionService.getStructuredTags('ce')) : BranchQuestionService.getStructuredTags('ce');
            }
            if (!tags && !hasActiveQuestions) {
                // Included branch is still loading questions/tags; do not reset tags to empty
                return;
            }
            if (!tags) tags = {};
            setStructuredTags(tags);
            setTotalQuestions(allQuestions.length);

            const { minYear, maxYear } = tags;
            const prevTags = previousStructuredTagsRef.current;
            setFilters(prev => {
                const prevMin = Number(prevTags?.minYear || 0);
                const prevMax = Number(prevTags?.maxYear || 0);
                const wasAtFullSpan = (
                    Array.isArray(prev.yearRange)
                    && prev.yearRange.length === 2
                    && prevMin > 0
                    && prevMax > 0
                    && Number(prev.yearRange[0]) === prevMin
                    && Number(prev.yearRange[1]) === prevMax
                );

                const isOutOfRange = (
                    !Array.isArray(prev.yearRange)
                    || prev.yearRange.length !== 2
                    || (minYear > 0 && prev.yearRange[0] < minYear)
                    || (maxYear > 0 && prev.yearRange[1] > maxYear)
                    || prev.yearRange[0] > prev.yearRange[1]
                );

                return {
                    ...prev,
                    yearRange: (wasAtFullSpan || isOutOfRange || !hasCustomYearRange(prev.yearRange, DEFAULT_MIN_YEAR, DEFAULT_MAX_YEAR))
                        ? [minYear, maxYear]
                        : prev.yearRange
                };
            });

            previousStructuredTagsRef.current = tags;
            setIsInitialized(true);
        } else if (hasActiveGaOverlay) {
            setStructuredTags({
                minYear: DEFAULT_MIN_YEAR,
                maxYear: DEFAULT_MAX_YEAR,
                yearSets: [],
                years: [],
                subjects: [],
                topics: [],
                structuredSubtopics: {},
                structuredTopics: {},
                questionTypes: ['MCQ', 'MSQ', 'NAT'],
                hideYearFilters: true
            });
            setTotalQuestions(0);
            if (!isInitialized) {
                setIsInitialized(true);
            }
        } else if (isInitialized) {
            setStructuredTags({
                minYear: DEFAULT_MIN_YEAR,
                maxYear: DEFAULT_MAX_YEAR,
                yearSets: [],
                years: [],
                subjects: [],
                topics: [],
                structuredSubtopics: {},
                structuredTopics: {},
                questionTypes: ['MCQ', 'MSQ', 'NAT'],
                hideYearFilters: true
            });
            setTotalQuestions(0);
        }
    }, [
        includeCse,
        includeDa,
        includeIsro,
        includeUgcnet,
        includeUgcnetPaper1,
        includeEc,
        includeEe,
        includeMe,
        includeCe,
        isCseEnrolled,
        isDaEnrolled,
        isEcEnrolled,
        isEeEnrolled,
        isMeEnrolled,
        isCeEnrolled,
        shouldIncludeIsro,
        shouldIncludeUgcnet,
        shouldMergeAptitude,
        hasActiveGaOverlay,
        activeAptitudeQuestions.length,
        activeCseQuestions.length,
        activeDaQuestions.length,
        activeIsroQuestions.length,
        activeUgcnetQuestions.length,
        activeEcQuestions.length,
        activeEeQuestions.length,
        activeMeQuestions.length,
        activeCeQuestions.length,
        allQuestions.length,
        isInitialized,
        questionDataRevision,
        questionService,
    ]);

    useEffect(() => {
        if (!isInitialized) {
            return;
        }

        if (!isPracticePath) {
            return;
        }

        const currentSearch = location.search || '';
        if (lastHydratedSearchRef.current === currentSearch) {
            return;
        }

        // Our own URL writes use `replace`; when one of those lands late (after
        // a newer write), it must not be re-hydrated into filter state.
        if (navigationType === 'REPLACE' && writtenSearchesRef.current.includes(currentSearch)) {
            lastHydratedSearchRef.current = currentSearch;
            return;
        }

        lastHydratedSearchRef.current = currentSearch;
        pendingUrlHydrationRef.current = { search: currentSearch, baseFilters: filters };

        const params = new URLSearchParams(currentSearch);
        const urlTypes = params.get('types');
        const rawYearTokens = params.get('years')?.split(',').filter(Boolean) || [];
        const rawSubjectTokens = params.get('subjects')?.split(',').filter(Boolean)
            || params.get('topics')?.split(',').filter(Boolean)
            || [];
        const rawSubtopicTokens = params.get('subtopics')?.split(',').filter(Boolean) || [];
        const rawGaBranchTokens = params.get('gaBranches')?.split(',').map(b => b.trim().toLowerCase()).filter(Boolean) || [];
        const validGaBranches = rawGaBranchTokens.filter(b => ['cse', 'da', 'ec', 'ee', 'me', 'ce'].includes(b));
        gaBranchesSourceRef.current = validGaBranches.length > 0 ? 'url' : 'none';

        const urlFilters = {
            selectedYearSets: normalizeYearSetTokens(rawYearTokens, questionService),
            yearRange: params.get('range')?.split('-').map(Number) || null,
            selectedSubjects: normalizeSubjectSlugs(rawSubjectTokens, questionService),
            selectedSubtopics: normalizeSubtopicSlugs(rawSubtopicTokens, questionService),
            selectedGaBranches: validGaBranches,
            selectedTypes: urlTypes === null
                ? [...defaultSelectedTypes]
                : normalizeSelectedTypes(urlTypes.split(',').filter(Boolean), { allowedTypes: defaultSelectedTypes }),
            hideSolved: parseBooleanParam(params.get('hideSolved')),
            showOnlySolved: parseBooleanParam(params.get('showOnlySolved')),
            showOnlyBookmarked: parseBooleanParam(params.get('showOnlyBookmarked')),
            searchQuery: normalizeSearchQuery(params.get('search'))
        };

        // Apply state safely using standard initial values + url overrides to ensure stability
        setFilters(prev => {
            let merged = { ...prev };
            // Copy explicitly so we don't drop types accidentally
            merged.selectedTypes = urlFilters.selectedTypes;
            merged.selectedYearSets = urlFilters.selectedYearSets;
            merged.selectedGaBranches = urlFilters.selectedGaBranches;
            merged.hideSolved = urlFilters.hideSolved;
            merged.showOnlySolved = urlFilters.showOnlySolved;
            merged.showOnlyBookmarked = urlFilters.showOnlyBookmarked;
            merged.searchQuery = urlFilters.searchQuery;
            merged = reconcileSubjectAndSubtopicFilters(
                merged,
                {
                    selectedSubjects: urlFilters.selectedSubjects,
                    selectedSubtopics: urlFilters.selectedSubtopics
                },
                urlHydrationSubtopicToSubjectSlug,
                questionService
            );

            if (urlFilters.yearRange && urlFilters.yearRange.length === 2 && !isNaN(urlFilters.yearRange[0])) {
                merged.yearRange = urlFilters.yearRange;
            }
            return merged;
        });
    }, [defaultSelectedTypes, isInitialized, isPracticePath, location.search, navigationType, questionService, urlHydrationSubtopicToSubjectSlug]);

    // Clears the pending hydration marker as soon as the queued `setFilters`
    // from the effect above has produced new filter state. Runs before the
    // URL-serialization effect so the reconciled state can be written out.
    useEffect(() => {
        const pending = pendingUrlHydrationRef.current;
        if (pending && filters !== pending.baseFilters) {
            pendingUrlHydrationRef.current = null;
        }
    }, [filters]);

    useEffect(() => {
        if (!isInitialized || !isPracticePath) return;

        const params = new URLSearchParams(location.search);
        FILTER_QUERY_KEYS.forEach((key) => {
            params.delete(key);
        });
        const selectedYearSets = normalizeYearSetTokens(filters.selectedYearSets, questionService);
        const selectedSubjects = normalizeSubjectSlugs(filters.selectedSubjects, questionService);
        const selectedSubtopics = normalizeSubtopicSlugs(filters.selectedSubtopics, questionService);
        const normalizedYearRange = Array.isArray(filters.yearRange)
            ? filters.yearRange.map(Number)
            : [];
        const hasValidYearRange = normalizedYearRange.length === 2
            && Number.isFinite(normalizedYearRange[0])
            && Number.isFinite(normalizedYearRange[1]);
        const isDefaultYearRange = hasValidYearRange
            && normalizedYearRange[0] === Number(practiceStructuredTags.minYear)
            && normalizedYearRange[1] === Number(practiceStructuredTags.maxYear);

        if (selectedYearSets.length) {
            params.set(
                'years',
                selectedYearSets
                    .map((yearSetKey) => toLegacyYearSetKey(yearSetKey) || yearSetKey)
                    .join(',')
            );
        }
        if (selectedSubjects.length) params.set('subjects', selectedSubjects.join(','));
        if (selectedSubtopics.length) params.set('subtopics', selectedSubtopics.join(','));
        if (Array.isArray(filters.selectedGaBranches) && filters.selectedGaBranches.length > 0) {
            params.set('gaBranches', filters.selectedGaBranches.join(','));
        }
        if (hasValidYearRange && !isDefaultYearRange) {
            params.set('range', normalizedYearRange.join('-'));
        }

        const selectedTypes = normalizeSelectedTypes(filters.selectedTypes, { allowedTypes: defaultSelectedTypes });
        if (selectedTypes.length > 0 && selectedTypes.length < defaultSelectedTypes.length) {
            params.set('types', selectedTypes.map(type => type.toLowerCase()).join(','));
        }

        if (filters.hideSolved) {
            params.set('hideSolved', '1');
        }
        if (filters.showOnlySolved) {
            params.set('showOnlySolved', '1');
        }
        if (filters.showOnlyBookmarked) {
            params.set('showOnlyBookmarked', '1');
        }

        const normalizedSearchQuery = normalizeSearchQuery(filters.searchQuery);
        if (normalizedSearchQuery) {
            params.set('search', normalizedSearchQuery);
        }

        const nextSearch = params.toString() ? `?${params.toString()}` : '';
        if (nextSearch === location.search) {
            // The URL already reflects the filter state, so any queued
            // hydration has settled.
            pendingUrlHydrationRef.current = null;
            return;
        }

        if (pendingUrlHydrationRef.current?.search === (location.search || '')) {
            // State has not absorbed the current URL yet. Writing the stale
            // filter state here would bounce the location back and forth.
            return;
        }
        pendingUrlHydrationRef.current = null;

        // Remember our own writes so a late-arriving `replace` navigation is
        // not mistaken for an external URL change.
        writtenSearchesRef.current = [
            ...writtenSearchesRef.current.filter((search) => search !== nextSearch),
            nextSearch,
        ].slice(-20);

        lastHydratedSearchRef.current = nextSearch;
        navigate(
            {
                pathname: location.pathname,
                search: nextSearch,
            },
            { replace: true }
        );
    }, [
        filters,
        isInitialized,
        isPracticePath,
        location.pathname,
        location.search,
        navigate,
        defaultSelectedTypes,
        questionService,
        practiceStructuredTags.minYear,
        practiceStructuredTags.maxYear
    ]);

    useEffect(() => {
        if (typeof window === 'undefined') {
            setIsProgressStorageAvailable(false);
            setHasLoadedProgressState(true);
            return;
        }

        const storageAvailable = canUseBrowserStorage();
        setIsProgressStorageAvailable(storageAvailable);

        if (!storageAvailable) {
            setHasLoadedProgressState(true);
            return;
        }

        const storedSolved = normalizeStoredIds(readJsonFromStorage(storageKeys.solved, []));
        const storedSolvedRemovals = readJsonFromStorage(storageKeys.solvedRemovals, {});
        const storedSolvedTimestamps = readJsonFromStorage(storageKeys.solvedTimestamps, {});
        const storedBookmarkedRaw = readJsonFromStorage(storageKeys.bookmarked, null);
        const storedBookmarked = storedBookmarkedRaw === null
            ? normalizeStoredIds(legacyStorageKeys.bookmarked ? readJsonFromStorage(legacyStorageKeys.bookmarked, []) : [])
            : normalizeStoredIds(storedBookmarkedRaw);
        const storedBookmarkRemovals = normalizeStoredIds(readJsonFromStorage(storageKeys.bookmarkRemovals, []));
        const storedAptitudeSolved = canMergeAptitude
            ? normalizeStoredIds(readJsonFromStorage(APTITUDE_USER_STATE_STORAGE_KEYS.solved, []))
            : [];
        const storedAptitudeSolvedRemovals = canMergeAptitude
            ? readJsonFromStorage(APTITUDE_SOLVED_REMOVALS_KEY, {})
            : {};
        const storedAptitudeSolvedTimestamps = canMergeAptitude
            ? readJsonFromStorage(APTITUDE_SOLVED_TIMESTAMPS_KEY, {})
            : {};
        const storedAptitudeBookmarked = canMergeAptitude
            ? normalizeStoredIds(readJsonFromStorage(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, []))
            : [];
        const storedAptitudeBookmarkRemovals = canMergeAptitude
            ? normalizeStoredIds(readJsonFromStorage(APTITUDE_BOOKMARK_REMOVALS_KEY, []))
            : [];
        const storedDaSolved = normalizeStoredIds(readJsonFromStorage(DA_STORAGE_KEYS.solved, []));
        const storedDaSolvedRemovals = readJsonFromStorage(DA_STORAGE_KEYS.solvedRemovals, {});
        const storedDaSolvedTimestamps = readJsonFromStorage(DA_STORAGE_KEYS.solvedTimestamps, {});
        const storedDaBookmarked = normalizeStoredIds(readJsonFromStorage(DA_STORAGE_KEYS.bookmarked, []));
        const storedDaBookmarkRemovals = normalizeStoredIds(readJsonFromStorage(DA_STORAGE_KEYS.bookmarkRemovals, []));
        const storedIsroSolved = normalizeStoredIds(readJsonFromStorage(ISRO_STORAGE_KEYS.solved, []));
        const storedIsroSolvedRemovals = readJsonFromStorage(ISRO_STORAGE_KEYS.solvedRemovals, {});
        const storedIsroSolvedTimestamps = readJsonFromStorage(ISRO_STORAGE_KEYS.solvedTimestamps, {});
        const storedIsroBookmarked = normalizeStoredIds(readJsonFromStorage(ISRO_STORAGE_KEYS.bookmarked, []));
        const storedIsroBookmarkRemovals = normalizeStoredIds(readJsonFromStorage(ISRO_STORAGE_KEYS.bookmarkRemovals, []));
        const storedUgcnetSolved = normalizeStoredIds(readJsonFromStorage(UGCNET_STORAGE_KEYS.solved, []));
        const storedUgcnetSolvedRemovals = readJsonFromStorage(UGCNET_STORAGE_KEYS.solvedRemovals, {});
        const storedUgcnetSolvedTimestamps = readJsonFromStorage(UGCNET_STORAGE_KEYS.solvedTimestamps, {});
        const storedUgcnetBookmarked = normalizeStoredIds(readJsonFromStorage(UGCNET_STORAGE_KEYS.bookmarked, []));
        const storedUgcnetBookmarkRemovals = normalizeStoredIds(readJsonFromStorage(UGCNET_STORAGE_KEYS.bookmarkRemovals, []));

        setSolvedQuestionIds(storedSolved);
        setSolvedRemovalMap(storedSolvedRemovals);
        setSolvedTimestampMap(storedSolvedTimestamps);
        setBookmarkedQuestionIds(storedBookmarked);
        setBookmarkRemovalIds(storedBookmarkRemovals);
        setAptitudeSolvedQuestionIds(storedAptitudeSolved);
        setAptitudeSolvedRemovalMap(storedAptitudeSolvedRemovals);
        setAptitudeSolvedTimestampMap(storedAptitudeSolvedTimestamps);
        setAptitudeBookmarkedQuestionIds(storedAptitudeBookmarked);
        setAptitudeBookmarkRemovalIds(storedAptitudeBookmarkRemovals);
        setDaSolvedQuestionIds(storedDaSolved);
        setDaSolvedRemovalMap(storedDaSolvedRemovals);
        setDaSolvedTimestampMap(storedDaSolvedTimestamps);
        setDaBookmarkedQuestionIds(storedDaBookmarked);
        setDaBookmarkRemovalIds(storedDaBookmarkRemovals);
        setIsroSolvedQuestionIds(storedIsroSolved);
        setIsroSolvedRemovalMap(storedIsroSolvedRemovals);
        setIsroSolvedTimestampMap(storedIsroSolvedTimestamps);
        setIsroBookmarkedQuestionIds(storedIsroBookmarked);
        setIsroBookmarkRemovalIds(storedIsroBookmarkRemovals);
        setUgcnetSolvedQuestionIds(storedUgcnetSolved);
        setUgcnetSolvedRemovalMap(storedUgcnetSolvedRemovals);
        setUgcnetSolvedTimestampMap(storedUgcnetSolvedTimestamps);
        setUgcnetBookmarkedQuestionIds(storedUgcnetBookmarked);
        setUgcnetBookmarkRemovalIds(storedUgcnetBookmarkRemovals);

        if (storedBookmarkedRaw === null) {
            try {
                window.localStorage.setItem(storageKeys.bookmarked, JSON.stringify(storedBookmarked));
            } catch (error) {
                setIsProgressStorageAvailable(false);
            }
        }

        setHasLoadedProgressState(true);
    }, [canMergeAptitude, legacyStorageKeys.bookmarked, storageKeys.bookmarkRemovals, storageKeys.bookmarked, storageKeys.solved, storageKeys.solvedRemovals, storageKeys.solvedTimestamps]);

    useEffect(() => {
        if (!hasLoadedProgressState || !isProgressStorageAvailable || typeof window === 'undefined') {
            return;
        }

        try {
            window.localStorage.setItem(storageKeys.solved, JSON.stringify(solvedQuestionIds));
            window.localStorage.setItem(storageKeys.solvedRemovals, JSON.stringify(solvedRemovalMap));
            window.localStorage.setItem(storageKeys.solvedTimestamps, JSON.stringify(solvedTimestampMap));
            window.localStorage.setItem(storageKeys.bookmarked, JSON.stringify(bookmarkedQuestionIds));
            window.localStorage.setItem(storageKeys.bookmarkRemovals, JSON.stringify(bookmarkRemovalIds));
            window.localStorage.setItem(storageKeys.metadata, JSON.stringify({
                lastUpdated: new Date().toISOString(),
                solvedCount: solvedQuestionIds.length,
                bookmarkedCount: bookmarkedQuestionIds.length
            }));
            if (canMergeAptitude) {
                window.localStorage.setItem(APTITUDE_USER_STATE_STORAGE_KEYS.solved, JSON.stringify(aptitudeSolvedQuestionIds));
                window.localStorage.setItem(APTITUDE_SOLVED_REMOVALS_KEY, JSON.stringify(aptitudeSolvedRemovalMap));
                window.localStorage.setItem(APTITUDE_SOLVED_TIMESTAMPS_KEY, JSON.stringify(aptitudeSolvedTimestampMap));
                window.localStorage.setItem(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, JSON.stringify(aptitudeBookmarkedQuestionIds));
                window.localStorage.setItem(APTITUDE_BOOKMARK_REMOVALS_KEY, JSON.stringify(aptitudeBookmarkRemovalIds));
                window.localStorage.setItem(APTITUDE_USER_STATE_STORAGE_KEYS.metadata, JSON.stringify({
                    lastUpdated: new Date().toISOString(),
                    solvedCount: aptitudeSolvedQuestionIds.length,
                    bookmarkedCount: aptitudeBookmarkedQuestionIds.length
                }));
            }
            window.localStorage.setItem(DA_STORAGE_KEYS.solved, JSON.stringify(daSolvedQuestionIds));
            window.localStorage.setItem(DA_STORAGE_KEYS.solvedRemovals, JSON.stringify(daSolvedRemovalMap));
            window.localStorage.setItem(DA_STORAGE_KEYS.solvedTimestamps, JSON.stringify(daSolvedTimestampMap));
            window.localStorage.setItem(DA_STORAGE_KEYS.bookmarked, JSON.stringify(daBookmarkedQuestionIds));
            window.localStorage.setItem(DA_STORAGE_KEYS.bookmarkRemovals, JSON.stringify(daBookmarkRemovalIds));
            window.localStorage.setItem(ISRO_STORAGE_KEYS.solved, JSON.stringify(isroSolvedQuestionIds));
            window.localStorage.setItem(ISRO_STORAGE_KEYS.solvedRemovals, JSON.stringify(isroSolvedRemovalMap));
            window.localStorage.setItem(ISRO_STORAGE_KEYS.solvedTimestamps, JSON.stringify(isroSolvedTimestampMap));
            window.localStorage.setItem(ISRO_STORAGE_KEYS.bookmarked, JSON.stringify(isroBookmarkedQuestionIds));
            window.localStorage.setItem(ISRO_STORAGE_KEYS.bookmarkRemovals, JSON.stringify(isroBookmarkRemovalIds));
            window.localStorage.setItem(UGCNET_STORAGE_KEYS.solved, JSON.stringify(ugcnetSolvedQuestionIds));
            window.localStorage.setItem(UGCNET_STORAGE_KEYS.solvedRemovals, JSON.stringify(ugcnetSolvedRemovalMap));
            window.localStorage.setItem(UGCNET_STORAGE_KEYS.solvedTimestamps, JSON.stringify(ugcnetSolvedTimestampMap));
            window.localStorage.setItem(UGCNET_STORAGE_KEYS.bookmarked, JSON.stringify(ugcnetBookmarkedQuestionIds));
            window.localStorage.setItem(UGCNET_STORAGE_KEYS.bookmarkRemovals, JSON.stringify(ugcnetBookmarkRemovalIds));
        } catch (error) {
            setIsProgressStorageAvailable(false);
        }
    }, [
        aptitudeBookmarkedQuestionIds,
        aptitudeBookmarkRemovalIds,
        aptitudeSolvedQuestionIds,
        aptitudeSolvedRemovalMap,
        aptitudeSolvedTimestampMap,
        bookmarkedQuestionIds,
        bookmarkRemovalIds,
        canMergeAptitude,
        daBookmarkedQuestionIds,
        daBookmarkRemovalIds,
        daSolvedQuestionIds,
        daSolvedRemovalMap,
        daSolvedTimestampMap,
        isroBookmarkedQuestionIds,
        isroBookmarkRemovalIds,
        isroSolvedQuestionIds,
        isroSolvedRemovalMap,
        isroSolvedTimestampMap,
        ugcnetBookmarkedQuestionIds,
        ugcnetBookmarkRemovalIds,
        ugcnetSolvedQuestionIds,
        ugcnetSolvedRemovalMap,
        ugcnetSolvedTimestampMap,
        hasLoadedProgressState,
        isProgressStorageAvailable,
        solvedQuestionIds,
        solvedRemovalMap,
        solvedTimestampMap,
        storageKeys.bookmarkRemovals,
        storageKeys.bookmarked,
        storageKeys.metadata,
        storageKeys.solved,
        storageKeys.solvedRemovals,
        storageKeys.solvedTimestamps
    ]);

    const gateValidQuestionIdSet = useMemo(() => {
        if (!isInitialized || (!questionService.questions.length && !daQuestions.length && !isroQuestions.length && !ugcnetQuestions.length && !ecQuestions.length && !eeQuestions.length && !meQuestions.length && !ceQuestions.length)) {
            return new Set();
        }

        return new Set(
            [...questionService.questions, ...daQuestions, ...isroQuestions, ...ugcnetQuestions, ...ecQuestions, ...eeQuestions, ...meQuestions, ...ceQuestions]
                .map(question => getQuestionTrackingId(question, answerService))
                .filter(Boolean)
        );
    }, [answerService, daQuestions, isroQuestions, ugcnetQuestions, ecQuestions, eeQuestions, meQuestions, ceQuestions, isInitialized, questionDataRevision, questionService, totalQuestions]);

    const aptitudeValidQuestionIdSet = useMemo(() => {
        if (!canMergeAptitude || aptitudeQuestions.length === 0) {
            return new Set();
        }

        return new Set(
            aptitudeQuestions
                .map(question => getQuestionTrackingId(question, answerService))
                .filter(Boolean)
        );
    }, [answerService, aptitudeQuestions, canMergeAptitude]);

    const validQuestionIdSet = useMemo(() => {
        if (!isInitialized || !allQuestions.length) {
            return new Set();
        }

        return new Set(
            allQuestions
                .map(question => getQuestionTrackingId(question, answerService))
                .filter(Boolean)
        );
    }, [allQuestions, answerService, isInitialized]);

    const practiceValidQuestionIdSet = useMemo(() => {
        if (!hasActiveGaOverlay) {
            return validQuestionIdSet;
        }
        if (!isInitialized || !practiceQuestions.length) {
            return new Set();
        }
        return new Set(
            practiceQuestions
                .map((question) => getQuestionTrackingId(question, answerService))
                .filter(Boolean)
        );
    }, [hasActiveGaOverlay, validQuestionIdSet, isInitialized, practiceQuestions, answerService]);

    const practiceTotalQuestions = hasActiveGaOverlay
        ? practiceQuestions.length
        : totalQuestions;

    // Solved & bookmarked question ID sets (preserved permanently across branch loads)

    const solvedQuestionSet = useMemo(
        () => new Set([...solvedQuestionIds, ...daSolvedQuestionIds, ...isroSolvedQuestionIds, ...ugcnetSolvedQuestionIds, ...aptitudeSolvedQuestionIds]),
        [aptitudeSolvedQuestionIds, daSolvedQuestionIds, isroSolvedQuestionIds, solvedQuestionIds, ugcnetSolvedQuestionIds]
    );
    const bookmarkedQuestionSet = useMemo(
        () => new Set([...bookmarkedQuestionIds, ...daBookmarkedQuestionIds, ...isroBookmarkedQuestionIds, ...ugcnetBookmarkedQuestionIds, ...aptitudeBookmarkedQuestionIds]),
        [aptitudeBookmarkedQuestionIds, bookmarkedQuestionIds, daBookmarkedQuestionIds, isroBookmarkedQuestionIds, ugcnetBookmarkedQuestionIds]
    );

    // ── Reverse map: subtopicSlug → parent subjectSlug (for scoped filtering) ──
    const subtopicToSubjectSlug = useMemo(
        () => buildSubtopicToSubjectSlugMap(practiceStructuredTags.structuredSubtopics, questionService),
        [questionService, practiceStructuredTags.structuredSubtopics]
    );
    useEffect(() => {
        if (!isInitialized) {
            return;
        }
        if (shouldFetchGaOverlay && gaOverlayTags === null && !gaOverlayError) {
            return;
        }

        const availableSubjects = new Set((practiceStructuredTags.subjects || []).map((subject) => subject.slug));
        const availableSubtopics = new Set();
        Object.values(practiceStructuredTags.structuredSubtopics || {}).forEach((entries) => {
            (entries || []).forEach((entry) => {
                const slug = questionService.slugifyToken(entry?.slug || entry?.label || entry);
                if (slug) {
                    availableSubtopics.add(slug);
                }
            });
        });

        setFilters((prev) => {
            const selectedSubjects = prev.selectedSubjects.filter((slug) => availableSubjects.has(slug));
            const selectedSubtopics = prev.selectedSubtopics.filter((slug) => availableSubtopics.has(slug));
            if (
                selectedSubjects.length === prev.selectedSubjects.length
                && selectedSubtopics.length === prev.selectedSubtopics.length
            ) {
                return prev;
            }
            return {
                ...prev,
                selectedSubjects,
                selectedSubtopics,
            };
        });
    }, [
        isInitialized,
        questionService,
        practiceStructuredTags.structuredSubtopics,
        practiceStructuredTags.subjects,
        shouldFetchGaOverlay,
        gaOverlayTags,
        gaOverlayError,
    ]);
    const deferredSearchQuery = useDeferredValue(filters.searchQuery);
    const normalizedDeferredSearchQuery = useMemo(
        () => normalizeSearchQuery(deferredSearchQuery),
        [deferredSearchQuery]
    );
    const searchTokens = useMemo(
        () => tokenizeSearchQuery(normalizedDeferredSearchQuery),
        [normalizedDeferredSearchQuery]
    );

    // ── Layer 3: useMemo-based filtered questions ────────────────────────
    const filteredQuestions = useMemo(() => filterQuestionPool({
        questions: allQuestions,
        metaMap: questionFilterMetaByUid,
        filters,
        minYear: structuredTags.minYear,
        maxYear: structuredTags.maxYear,
        defaultSelectedTypes,
        subtopicToSubjectSlug,
        solvedQuestionSet,
        bookmarkedQuestionSet,
        answerService,
        questionService,
        searchTokens,
    }), [
        filters,
        isInitialized,
        solvedQuestionSet,
        bookmarkedQuestionSet,
        structuredTags.minYear,
        structuredTags.maxYear,
        subtopicToSubjectSlug,
        questionFilterMetaByUid,
        answerService,
        allQuestions,
        defaultSelectedTypes,
        questionService,
        searchTokens
    ]);

    const practiceFilteredQuestions = useMemo(() => {
        if (!hasActiveGaOverlay) {
            return filteredQuestions;
        }
        return filterQuestionPool({
            questions: practiceQuestions,
            metaMap: practiceQuestionFilterMetaByUid,
            filters,
            minYear: practiceStructuredTags.minYear,
            maxYear: practiceStructuredTags.maxYear,
            defaultSelectedTypes,
            subtopicToSubjectSlug,
            solvedQuestionSet,
            bookmarkedQuestionSet,
            answerService,
            questionService,
            searchTokens,
        });
    }, [
        hasActiveGaOverlay,
        filteredQuestions,
        practiceQuestions,
        practiceQuestionFilterMetaByUid,
        filters,
        practiceStructuredTags.minYear,
        practiceStructuredTags.maxYear,
        defaultSelectedTypes,
        subtopicToSubjectSlug,
        solvedQuestionSet,
        bookmarkedQuestionSet,
        answerService,
        questionService,
        searchTokens,
    ]);

    const updateFilters = useCallback((newFilters) => {
        setFilters(prev => {
            let merged = { ...prev, ...newFilters };
            if (Object.prototype.hasOwnProperty.call(newFilters, 'selectedTypes')) {
                merged.selectedTypes = normalizeSelectedTypes(
                    newFilters.selectedTypes,
                    { allowedTypes: defaultSelectedTypes }
                );
            }
            if (Object.prototype.hasOwnProperty.call(newFilters, 'selectedYearSets')) {
                merged.selectedYearSets = normalizeYearSetTokens(newFilters.selectedYearSets, questionService);
            }
            if (Object.prototype.hasOwnProperty.call(newFilters, 'searchQuery')) {
                merged.searchQuery = normalizeSearchQuery(newFilters.searchQuery);
            }
            if (Object.prototype.hasOwnProperty.call(newFilters, 'selectedGaBranches')) {
                merged.selectedGaBranches = Array.isArray(newFilters.selectedGaBranches)
                    ? Array.from(new Set(newFilters.selectedGaBranches.map(b => String(b).toLowerCase().trim()).filter(Boolean)))
                    : [];
                gaBranchesSourceRef.current = merged.selectedGaBranches.length > 0 ? 'ui' : 'none';
            }
            return reconcileSubjectAndSubtopicFilters(merged, newFilters, subtopicToSubjectSlug, questionService);
        });
    }, [defaultSelectedTypes, questionService, subtopicToSubjectSlug]);
    const isDaTarget = useCallback((target) => {
        if (!target) return false;
        if (typeof target === 'object') return isDaQuestion(target);
        const stringId = String(target).trim();
        if (stringId.startsWith('da:') || stringId.startsWith('go_da:') || stringId.toLowerCase().startsWith('gateda-')) return true;
        const candidate = practiceQuestionMap.get(stringId);
        if (candidate) return isDaQuestion(candidate);
        return false;
    }, [practiceQuestionMap]);

    const isIsroTarget = useCallback((target) => {
        if (!target) return false;
        if (typeof target === 'object') return isIsroQuestion(target);
        const stringId = String(target).trim();
        if (stringId.startsWith('isro:')) return true;
        const candidate = practiceQuestionMap.get(stringId);
        if (candidate) return isIsroQuestion(candidate);
        return false;
    }, [practiceQuestionMap]);

    const isUgcnetTarget = useCallback((target) => {
        if (!target) return false;
        if (typeof target === 'object') return isUgcnetQuestion(target);
        const stringId = String(target).trim();
        if (stringId.startsWith('ugcnet:')) return true;
        const candidate = practiceQuestionMap.get(stringId);
        if (candidate) return isUgcnetQuestion(candidate);
        return false;
    }, [practiceQuestionMap]);

    const solvedQuestionSetRef = useRef(solvedQuestionSet);
    solvedQuestionSetRef.current = solvedQuestionSet;
    const bookmarkedQuestionSetRef = useRef(bookmarkedQuestionSet);
    bookmarkedQuestionSetRef.current = bookmarkedQuestionSet;

    const streamProgressActions = useMemo(() => ({
        standard: {
            setSolved: setSolvedQuestionIds,
            setSolvedTimestamp: setSolvedTimestampMap,
            setSolvedRemoval: setSolvedRemovalMap,
            setBookmarked: setBookmarkedQuestionIds,
            setBookmarkRemoval: setBookmarkRemovalIds,
        },
        da: {
            setSolved: setDaSolvedQuestionIds,
            setSolvedTimestamp: setDaSolvedTimestampMap,
            setSolvedRemoval: setDaSolvedRemovalMap,
            setBookmarked: setDaBookmarkedQuestionIds,
            setBookmarkRemoval: setDaBookmarkRemovalIds,
        },
        isro: {
            setSolved: setIsroSolvedQuestionIds,
            setSolvedTimestamp: setIsroSolvedTimestampMap,
            setSolvedRemoval: setIsroSolvedRemovalMap,
            setBookmarked: setIsroBookmarkedQuestionIds,
            setBookmarkRemoval: setIsroBookmarkRemovalIds,
        },
        ugcnet: {
            setSolved: setUgcnetSolvedQuestionIds,
            setSolvedTimestamp: setUgcnetSolvedTimestampMap,
            setSolvedRemoval: setUgcnetSolvedRemovalMap,
            setBookmarked: setUgcnetBookmarkedQuestionIds,
            setBookmarkRemoval: setUgcnetBookmarkRemovalIds,
        },
        aptitude: {
            setSolved: setAptitudeSolvedQuestionIds,
            setSolvedTimestamp: setAptitudeSolvedTimestampMap,
            setSolvedRemoval: setAptitudeSolvedRemovalMap,
            setBookmarked: setAptitudeBookmarkedQuestionIds,
            setBookmarkRemoval: setAptitudeBookmarkRemovalIds,
        },
    }), []);

    const lookupPracticeQuestion = useCallback((uid) => practiceQuestionMap.get(uid) || null, [practiceQuestionMap]);
    const resolveTrackingId = useCallback((question) => getQuestionTrackingId(question, answerService), [answerService]);

    const toggleSolved = useCallback((questionOrId) => {
        const group = resolveQuestionAliasGroup(questionOrId, {
            lookupQuestion: lookupPracticeQuestion,
            getTrackingId: resolveTrackingId,
            isIsro: isIsroTarget,
            isUgcnet: isUgcnetTarget,
            isDa: isDaTarget,
            isAptitudeId: isAptitudeQuestionId,
            canMergeAptitude,
        });

        if (!group || !group.canonicalUid) {
            return;
        }

        const { canonicalUid, canonicalStream, aliasUids, targets } = group;
        const nextSolvedSet = new Set(solvedQuestionSetRef.current);
        const isCurrentlySolved = aliasUids.some((id) => nextSolvedSet.has(id));
        const now = Date.now();

        if (isCurrentlySolved) {
            // UNSOLVING: remove every alias in its owning stream(s) and stamp LWW removal epoch on all aliases
            aliasUids.forEach((id) => nextSolvedSet.delete(id));
            solvedQuestionSetRef.current = nextSolvedSet;

            const byStream = { standard: [], da: [], isro: [], ugcnet: [], aptitude: [] };
            targets.forEach(({ uid, stream }) => {
                if (stream === 'both') {
                    byStream.standard.push(uid);
                    byStream.da.push(uid);
                } else if (byStream[stream]) {
                    byStream[stream].push(uid);
                }
            });

            Object.entries(byStream).forEach(([stream, uids]) => {
                if (uids.length === 0) return;
                const actions = streamProgressActions[stream];
                const removeSet = new Set(uids);
                actions.setSolved((prev) => {
                    const next = prev.filter((id) => !removeSet.has(id));
                    return next.length === prev.length ? prev : next;
                });
                actions.setSolvedRemoval((prevRemovals) => {
                    const next = { ...prevRemovals };
                    uids.forEach((uid) => {
                        next[uid] = now;
                    });
                    return next;
                });
                actions.setSolvedTimestamp((prevTimestamps) => {
                    let changed = false;
                    const next = { ...prevTimestamps };
                    uids.forEach((uid) => {
                        if (Object.prototype.hasOwnProperty.call(next, uid)) {
                            delete next[uid];
                            changed = true;
                        }
                    });
                    return changed ? next : prevTimestamps;
                });
            });

            enqueueChange('SOLVE', { questionUid: canonicalUid, questionUids: aliasUids });
        } else {
            // SOLVING / RE-SOLVING: write canonical UID in its owning stream
            nextSolvedSet.add(canonicalUid);
            solvedQuestionSetRef.current = nextSolvedSet;

            const actions = streamProgressActions[canonicalStream] || streamProgressActions.standard;
            actions.setSolved((prev) => (prev.includes(canonicalUid) ? prev : [...prev, canonicalUid]));
            actions.setSolvedTimestamp((prevTimestamps) => ({
                ...prevTimestamps,
                [canonicalUid]: now,
            }));
            actions.setSolvedRemoval((prevRemovals) => {
                if (!prevRemovals[canonicalUid]) return prevRemovals;
                const next = { ...prevRemovals };
                delete next[canonicalUid];
                return next;
            });

            enqueueChange('SOLVE', { questionUid: canonicalUid });
        }
    }, [canMergeAptitude, isDaTarget, isIsroTarget, isUgcnetTarget, lookupPracticeQuestion, resolveTrackingId, streamProgressActions]);

    const toggleBookmark = useCallback((questionOrId) => {
        const group = resolveQuestionAliasGroup(questionOrId, {
            lookupQuestion: lookupPracticeQuestion,
            getTrackingId: resolveTrackingId,
            isIsro: isIsroTarget,
            isUgcnet: isUgcnetTarget,
            isDa: isDaTarget,
            isAptitudeId: isAptitudeQuestionId,
            canMergeAptitude,
        });

        if (!group || !group.canonicalUid) {
            return;
        }

        const { canonicalUid, canonicalStream, aliasUids, targets } = group;
        const nextBookmarkedSet = new Set(bookmarkedQuestionSetRef.current);
        const isCurrentlyBookmarked = aliasUids.some((id) => nextBookmarkedSet.has(id));

        if (isCurrentlyBookmarked) {
            // UNBOOKMARKING: remove all aliases and tombstone every alias in its owning stream(s)
            aliasUids.forEach((id) => nextBookmarkedSet.delete(id));
            bookmarkedQuestionSetRef.current = nextBookmarkedSet;

            const byStream = { standard: [], da: [], isro: [], ugcnet: [], aptitude: [] };
            targets.forEach(({ uid, stream }) => {
                if (stream === 'both') {
                    byStream.standard.push(uid);
                    byStream.da.push(uid);
                } else if (byStream[stream]) {
                    byStream[stream].push(uid);
                }
            });

            Object.entries(byStream).forEach(([stream, uids]) => {
                if (uids.length === 0) return;
                const actions = streamProgressActions[stream];
                const removeSet = new Set(uids);
                actions.setBookmarked((prev) => {
                    const next = prev.filter((id) => !removeSet.has(id));
                    return next.length === prev.length ? prev : next;
                });
                actions.setBookmarkRemoval((prevRemovals) => {
                    const nextSet = new Set(prevRemovals);
                    let changed = false;
                    uids.forEach((uid) => {
                        if (!nextSet.has(uid)) {
                            nextSet.add(uid);
                            changed = true;
                        }
                    });
                    return changed ? Array.from(nextSet) : prevRemovals;
                });
            });

            enqueueChange('BOOKMARK', { questionUid: canonicalUid, questionUids: aliasUids });
        } else {
            // BOOKMARKING / RE-BOOKMARKING: write canonical UID to owning stream and clear tombstone
            nextBookmarkedSet.add(canonicalUid);
            bookmarkedQuestionSetRef.current = nextBookmarkedSet;

            const actions = streamProgressActions[canonicalStream] || streamProgressActions.standard;
            actions.setBookmarked((prev) => (prev.includes(canonicalUid) ? prev : [...prev, canonicalUid]));
            actions.setBookmarkRemoval((prevRemovals) => {
                if (!prevRemovals.includes(canonicalUid)) return prevRemovals;
                return prevRemovals.filter((id) => id !== canonicalUid);
            });

            enqueueChange('BOOKMARK', { questionUid: canonicalUid });
        }
    }, [canMergeAptitude, isDaTarget, isIsroTarget, isUgcnetTarget, lookupPracticeQuestion, resolveTrackingId, streamProgressActions]);

    const markQuestionsSolved = useCallback((questionOrIds) => {
        const questionIds = normalizeProgressTargets(questionOrIds, answerService);
        if (questionIds.length === 0) {
            return;
        }

        const isroIdSet = new Set();
        const ugcnetIdSet = new Set();
        const daIdSet = new Set();
        const rawList = Array.isArray(questionOrIds) ? questionOrIds : [questionOrIds];
        rawList.forEach((item) => {
            if (isIsroTarget(item)) {
                const id = typeof item === 'string' ? item.trim() : getQuestionTrackingId(item, answerService);
                if (id) isroIdSet.add(id);
            } else if (isUgcnetTarget(item)) {
                const id = typeof item === 'string' ? item.trim() : getQuestionTrackingId(item, answerService);
                if (id) ugcnetIdSet.add(id);
            } else if (isDaTarget(item)) {
                const id = typeof item === 'string' ? item.trim() : getQuestionTrackingId(item, answerService);
                if (id) daIdSet.add(id);
            }
        });

        const gateQuestionIds = [];
        const daQuestionIds = [];
        const isroQuestionIds = [];
        const ugcnetQuestionIds = [];
        const aptitudeQuestionIds = [];
        questionIds.forEach((questionId) => {
            if (isroIdSet.has(questionId) || isIsroTarget(questionId)) {
                isroQuestionIds.push(questionId);
                return;
            }
            if (ugcnetIdSet.has(questionId) || isUgcnetTarget(questionId)) {
                ugcnetQuestionIds.push(questionId);
                return;
            }
            if (daIdSet.has(questionId) || isDaTarget(questionId)) {
                daQuestionIds.push(questionId);
                return;
            }
            if (canMergeAptitude && isAptitudeQuestionId(questionId)) {
                aptitudeQuestionIds.push(questionId);
                return;
            }
            gateQuestionIds.push(questionId);
        });

        const now = Date.now();
        if (gateQuestionIds.length > 0) {
            setSolvedQuestionIds((prev) => {
                const nextSet = new Set(prev);
                gateQuestionIds.forEach((questionId) => {
                    nextSet.add(questionId);
                });
                const next = Array.from(nextSet);
                return next.length === prev.length ? prev : next;
            });
            setSolvedTimestampMap((prev) => {
                const next = { ...prev };
                gateQuestionIds.forEach((id) => { next[id] = now; });
                return next;
            });
            setSolvedRemovalMap((prev) => {
                let changed = false;
                const next = { ...prev };
                gateQuestionIds.forEach((id) => {
                    if (next[id]) {
                        delete next[id];
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }

        if (daQuestionIds.length > 0) {
            setDaSolvedQuestionIds((prev) => {
                const nextSet = new Set(prev);
                daQuestionIds.forEach((questionId) => {
                    nextSet.add(questionId);
                });
                const next = Array.from(nextSet);
                return next.length === prev.length ? prev : next;
            });
            setDaSolvedTimestampMap((prev) => {
                const next = { ...prev };
                daQuestionIds.forEach((id) => { next[id] = now; });
                return next;
            });
            setDaSolvedRemovalMap((prev) => {
                let changed = false;
                const next = { ...prev };
                daQuestionIds.forEach((id) => {
                    if (next[id]) {
                        delete next[id];
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }

        if (isroQuestionIds.length > 0) {
            setIsroSolvedQuestionIds((prev) => {
                const nextSet = new Set(prev);
                isroQuestionIds.forEach((questionId) => {
                    nextSet.add(questionId);
                });
                const next = Array.from(nextSet);
                return next.length === prev.length ? prev : next;
            });
            setIsroSolvedTimestampMap((prev) => {
                const next = { ...prev };
                isroQuestionIds.forEach((id) => { next[id] = now; });
                return next;
            });
            setIsroSolvedRemovalMap((prev) => {
                let changed = false;
                const next = { ...prev };
                isroQuestionIds.forEach((id) => {
                    if (next[id]) {
                        delete next[id];
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }

        if (ugcnetQuestionIds.length > 0) {
            setUgcnetSolvedQuestionIds((prev) => {
                const nextSet = new Set(prev);
                ugcnetQuestionIds.forEach((questionId) => {
                    nextSet.add(questionId);
                });
                const next = Array.from(nextSet);
                return next.length === prev.length ? prev : next;
            });
            setUgcnetSolvedTimestampMap((prev) => {
                const next = { ...prev };
                ugcnetQuestionIds.forEach((id) => { next[id] = now; });
                return next;
            });
            setUgcnetSolvedRemovalMap((prev) => {
                let changed = false;
                const next = { ...prev };
                ugcnetQuestionIds.forEach((id) => {
                    if (next[id]) {
                        delete next[id];
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }

        enqueueChange('SOLVE', { questionUids: questionIds });

        if (aptitudeQuestionIds.length > 0) {
            setAptitudeSolvedQuestionIds((prev) => {
                const nextSet = new Set(prev);
                aptitudeQuestionIds.forEach((questionId) => {
                    nextSet.add(questionId);
                });
                const next = Array.from(nextSet);
                return next.length === prev.length ? prev : next;
            });
            setAptitudeSolvedTimestampMap((prev) => {
                const next = { ...prev };
                aptitudeQuestionIds.forEach((id) => { next[id] = now; });
                return next;
            });
            setAptitudeSolvedRemovalMap((prev) => {
                let changed = false;
                const next = { ...prev };
                aptitudeQuestionIds.forEach((id) => {
                    if (next[id]) {
                        delete next[id];
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }
    }, [answerService, canMergeAptitude, isDaTarget, isIsroTarget, isUgcnetTarget]);

    const refreshProgressState = useCallback(() => {
        if (typeof window === 'undefined' || !canUseBrowserStorage()) {
            return;
        }
        const storedSolved = normalizeStoredIds(readJsonFromStorage(storageKeys.solved, []));
        const storedSolvedRemovals = readJsonFromStorage(storageKeys.solvedRemovals, {});
        const storedSolvedTimestamps = readJsonFromStorage(storageKeys.solvedTimestamps, {});
        const storedBookmarked = normalizeStoredIds(readJsonFromStorage(storageKeys.bookmarked, []));
        const storedBookmarkRemovals = normalizeStoredIds(readJsonFromStorage(storageKeys.bookmarkRemovals, []));
        setSolvedQuestionIds(storedSolved);
        setSolvedRemovalMap(storedSolvedRemovals);
        setSolvedTimestampMap(storedSolvedTimestamps);
        setBookmarkedQuestionIds(storedBookmarked);
        setBookmarkRemovalIds(storedBookmarkRemovals);
        if (canMergeAptitude) {
            setAptitudeSolvedQuestionIds(normalizeStoredIds(readJsonFromStorage(APTITUDE_USER_STATE_STORAGE_KEYS.solved, [])));
            setAptitudeSolvedRemovalMap(readJsonFromStorage(APTITUDE_SOLVED_REMOVALS_KEY, {}));
            setAptitudeSolvedTimestampMap(readJsonFromStorage(APTITUDE_SOLVED_TIMESTAMPS_KEY, {}));
            setAptitudeBookmarkedQuestionIds(normalizeStoredIds(readJsonFromStorage(APTITUDE_USER_STATE_STORAGE_KEYS.bookmarked, [])));
            setAptitudeBookmarkRemovalIds(normalizeStoredIds(readJsonFromStorage(APTITUDE_BOOKMARK_REMOVALS_KEY, [])));
        }
        setDaSolvedQuestionIds(normalizeStoredIds(readJsonFromStorage(DA_STORAGE_KEYS.solved, [])));
        setDaSolvedRemovalMap(readJsonFromStorage(DA_STORAGE_KEYS.solvedRemovals, {}));
        setDaSolvedTimestampMap(readJsonFromStorage(DA_STORAGE_KEYS.solvedTimestamps, {}));
        setDaBookmarkedQuestionIds(normalizeStoredIds(readJsonFromStorage(DA_STORAGE_KEYS.bookmarked, [])));
        setDaBookmarkRemovalIds(normalizeStoredIds(readJsonFromStorage(DA_STORAGE_KEYS.bookmarkRemovals, [])));
        setIsroSolvedQuestionIds(normalizeStoredIds(readJsonFromStorage(ISRO_STORAGE_KEYS.solved, [])));
        setIsroSolvedRemovalMap(readJsonFromStorage(ISRO_STORAGE_KEYS.solvedRemovals, {}));
        setIsroSolvedTimestampMap(readJsonFromStorage(ISRO_STORAGE_KEYS.solvedTimestamps, {}));
        setIsroBookmarkedQuestionIds(normalizeStoredIds(readJsonFromStorage(ISRO_STORAGE_KEYS.bookmarked, [])));
        setIsroBookmarkRemovalIds(normalizeStoredIds(readJsonFromStorage(ISRO_STORAGE_KEYS.bookmarkRemovals, [])));
        setUgcnetSolvedQuestionIds(normalizeStoredIds(readJsonFromStorage(UGCNET_STORAGE_KEYS.solved, [])));
        setUgcnetSolvedRemovalMap(readJsonFromStorage(UGCNET_STORAGE_KEYS.solvedRemovals, {}));
        setUgcnetSolvedTimestampMap(readJsonFromStorage(UGCNET_STORAGE_KEYS.solvedTimestamps, {}));
        setUgcnetBookmarkedQuestionIds(normalizeStoredIds(readJsonFromStorage(UGCNET_STORAGE_KEYS.bookmarked, [])));
        setUgcnetBookmarkRemovalIds(normalizeStoredIds(readJsonFromStorage(UGCNET_STORAGE_KEYS.bookmarkRemovals, [])));
    }, [canMergeAptitude, storageKeys.bookmarkRemovals, storageKeys.bookmarked, storageKeys.solved, storageKeys.solvedRemovals, storageKeys.solvedTimestamps]);

    useEffect(() => {
        const handleSyncComplete = () => refreshProgressState();
        const handleAuthSignedIn = () => refreshProgressState();

        window.addEventListener('gateqa:sync-complete', handleSyncComplete);
        window.addEventListener('gateqa:auth-signed-in', handleAuthSignedIn);

        return () => {
            window.removeEventListener('gateqa:sync-complete', handleSyncComplete);
            window.removeEventListener('gateqa:auth-signed-in', handleAuthSignedIn);
        };
    }, [refreshProgressState]);

    const getQuestionProgressId = useCallback((question = {}) => {
        return getQuestionTrackingId(question, answerService);
    }, [answerService]);

    const isQuestionSolved = useCallback((questionOrId) => {
        const aliasIds = collectQuestionAliasUids(questionOrId, lookupPracticeQuestion, resolveTrackingId);
        return aliasIds.some((id) => solvedQuestionSet.has(id));
    }, [lookupPracticeQuestion, resolveTrackingId, solvedQuestionSet]);

    const isQuestionBookmarked = useCallback((questionOrId) => {
        const aliasIds = collectQuestionAliasUids(questionOrId, lookupPracticeQuestion, resolveTrackingId);
        return aliasIds.some((id) => bookmarkedQuestionSet.has(id));
    }, [bookmarkedQuestionSet, lookupPracticeQuestion, resolveTrackingId]);

    const setHideSolved = useCallback((value) => {
        const isHiding = !!value;
        const newFilters = { hideSolved: isHiding };
        if (isHiding) {
            newFilters.showOnlySolved = false;
        }
        updateFilters(newFilters);
    }, [updateFilters]);

    const setShowOnlySolved = useCallback((value) => {
        const isShowing = !!value;
        const newFilters = { showOnlySolved: isShowing };
        if (isShowing) {
            newFilters.hideSolved = false;
        }
        updateFilters(newFilters);
    }, [updateFilters]);

    const setShowOnlyBookmarked = useCallback((value) => {
        updateFilters({ showOnlyBookmarked: !!value });
    }, [updateFilters]);

    const setUnlockDetailedSolutions = useCallback((value) => {
        updateFilters({ unlockDetailedSolutions: !!value });
    }, [updateFilters]);

    const setIncludeCse = useCallback((value) => {
        const isEnabled = typeof value === 'function' ? value(includeCse) : Boolean(value);
        setIncludeCseState(isEnabled);
        if (!isEnabled) {
            setFilters((prev) => {
                const preserveOverlayGa = shouldMergeGaOverlayRef.current;
                const nextSubjects = prev.selectedSubjects.filter((s) => {
                    const slug = String(s || '');
                    return slug.startsWith('da:')
                        || slug.startsWith('isro:')
                        || slug.startsWith('ugcnet:')
                        || APTITUDE_SUBJECT_SLUGS.has(slug)
                        || (preserveOverlayGa && (slug === 'ga' || slug === 'da:general-aptitude'));
                });
                const nextSubtopics = prev.selectedSubtopics.filter((st) => {
                    const parentSlug = urlHydrationSubtopicToSubjectSlug.get(st) || subtopicToSubjectSlug.get(st);
                    return parentSlug && (
                        parentSlug.startsWith('da:')
                        || parentSlug.startsWith('isro:')
                        || parentSlug.startsWith('ugcnet:')
                        || APTITUDE_SUBJECT_SLUGS.has(parentSlug)
                        || (preserveOverlayGa && (parentSlug === 'ga' || parentSlug === 'da:general-aptitude'))
                    );
                });
                const nextYearSets = prev.selectedYearSets.filter((ys) => {
                    const parsed = parseTrackYearSetKey(ys);
                    return parsed?.track === 'da' || parsed?.track === 'isro' || parsed?.track === 'ugcnet';
                });
                const nextGaBranches = preserveOverlayGa
                    ? (prev.selectedGaBranches || [])
                    : (prev.selectedGaBranches || []).filter((b) => b !== 'cse');
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                    && nextGaBranches.length === (prev.selectedGaBranches || []).length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                    selectedGaBranches: nextGaBranches,
                };
            });
        }
    }, [includeCse, subtopicToSubjectSlug, urlHydrationSubtopicToSubjectSlug]);

    const setIncludeDa = useCallback((value) => {
        const isEnabled = typeof value === 'function' ? value(includeDa) : Boolean(value);
        setIncludeDaState(isEnabled);
        writeDaEnabled(isEnabled);
        if (!isEnabled) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('da:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('da:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('da:'));
                const nextGaBranches = shouldMergeGaOverlayRef.current
                    ? (prev.selectedGaBranches || [])
                    : (prev.selectedGaBranches || []).filter((b) => b !== 'da');
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                    && nextGaBranches.length === (prev.selectedGaBranches || []).length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                    selectedGaBranches: nextGaBranches,
                };
            });
        }
    }, [includeDa]);

    const setIncludeIsro = useCallback((value) => {
        const isEnabled = typeof value === 'function' ? value(includeIsro) : Boolean(value);
        setIncludeIsroState(isEnabled);
        writeIsroEnabled(isEnabled);
        if (!isEnabled) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('isro:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('isro:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('isro:'));
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                };
            });
        }
    }, [includeIsro]);

    const setIncludeUgcnet = useCallback((value) => {
        const isEnabled = typeof value === 'function' ? value(includeUgcnet) : Boolean(value);
        setIncludeUgcnetState(isEnabled);
        writeUgcnetEnabled(isEnabled);
        if (!isEnabled) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => !String(s || '').startsWith('ugcnet:'));
                const nextSubtopics = prev.selectedSubtopics.filter((st) => !String(st || '').startsWith('ugcnet:'));
                const nextYearSets = prev.selectedYearSets.filter((ys) => !String(ys || '').toLowerCase().startsWith('ugcnet:'));
                if (
                    nextSubjects.length === prev.selectedSubjects.length
                    && nextSubtopics.length === prev.selectedSubtopics.length
                    && nextYearSets.length === prev.selectedYearSets.length
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedSubtopics: nextSubtopics,
                    selectedYearSets: nextYearSets,
                };
            });
        }
    }, [includeUgcnet]);

    const setIncludeUgcnetPaper1 = useCallback((value) => {
        const isEnabled = typeof value === 'function' ? value(includeUgcnetPaper1) : Boolean(value);
        setIncludeUgcnetPaper1State(isEnabled);
        writeUgcnetPaper1Enabled(isEnabled);
        if (!isEnabled) {
            setFilters((prev) => {
                const nextSubjects = prev.selectedSubjects.filter((s) => String(s || '') !== 'ugcnet:paper-1');
                const nextYearSets = prev.selectedYearSets.filter((ys) => {
                    const parsed = parseTrackYearSetKey(ys);
                    return !(parsed?.track === 'ugcnet' && Number(parsed?.part) === 1);
                });
                if (nextSubjects.length === prev.selectedSubjects.length && nextYearSets.length === prev.selectedYearSets.length) {
                    return prev;
                }
                return {
                    ...prev,
                    selectedSubjects: nextSubjects,
                    selectedYearSets: nextYearSets,
                };
            });
        }
    }, [includeUgcnetPaper1]);

    const solvedCount = useMemo(() => {
        const activeSolvedIds = [...solvedQuestionIds, ...daSolvedQuestionIds, ...isroSolvedQuestionIds, ...ugcnetSolvedQuestionIds, ...aptitudeSolvedQuestionIds];
        if (validQuestionIdSet.size === 0) {
            return activeSolvedIds.length;
        }
        return activeSolvedIds.filter(id => validQuestionIdSet.has(id)).length;
    }, [aptitudeSolvedQuestionIds, daSolvedQuestionIds, isroSolvedQuestionIds, solvedQuestionIds, ugcnetSolvedQuestionIds, validQuestionIdSet]);

    const bookmarkedCount = useMemo(() => {
        const activeBookmarkedIds = [...bookmarkedQuestionIds, ...daBookmarkedQuestionIds, ...isroBookmarkedQuestionIds, ...ugcnetBookmarkedQuestionIds, ...aptitudeBookmarkedQuestionIds];
        return activeBookmarkedIds.filter(id => validQuestionIdSet.has(id)).length;
    }, [aptitudeBookmarkedQuestionIds, bookmarkedQuestionIds, daBookmarkedQuestionIds, isroBookmarkedQuestionIds, ugcnetBookmarkedQuestionIds, validQuestionIdSet]);

    const allBranchGaStats = useMemo(() => {
        const seenGroups = new Set();
        let totalDistinct = 0;
        let solvedDistinct = 0;
        let bookmarkedDistinct = 0;
        practiceQuestions.forEach((q) => {
            if (!isBranchGaQuestion(q) || isAptitudeQuestion(q)) return;
            const groupId = String(q?.group_key || q?.question_uid || resolveTrackingId(q) || '').trim();
            if (!groupId || seenGroups.has(groupId)) return;
            seenGroups.add(groupId);
            totalDistinct += 1;
            const aliasIds = collectQuestionAliasUids(q, lookupPracticeQuestion, resolveTrackingId);
            if (aliasIds.some((id) => solvedQuestionSet.has(id))) {
                solvedDistinct += 1;
            }
            if (aliasIds.some((id) => bookmarkedQuestionSet.has(id))) {
                bookmarkedDistinct += 1;
            }
        });
        return {
            enabled: Boolean(hasActiveGaOverlay),
            totalDistinct,
            solvedDistinct,
            bookmarkedDistinct,
            coveragePercent: totalDistinct > 0 ? Math.round((solvedDistinct / totalDistinct) * 100) : 0,
        };
    }, [bookmarkedQuestionSet, hasActiveGaOverlay, lookupPracticeQuestion, practiceQuestions, resolveTrackingId, solvedQuestionSet]);

    const progressPercentage = totalQuestions > 0
        ? Math.round((solvedCount / totalQuestions) * 100)
        : 0;

    const clearFilters = useCallback(() => {
        gaBranchesSourceRef.current = 'none';
        const { minYear, maxYear } = practiceStructuredTags;
        setFilters({
            selectedYearSets: [],
            yearRange: [minYear, maxYear],
            selectedSubjects: [],
            selectedSubtopics: [],
            selectedGaBranches: [],
            selectedTypes: [...defaultSelectedTypes],
            hideSolved: false,
            showOnlySolved: false,
            showOnlyBookmarked: false,
            unlockDetailedSolutions: false,
            searchQuery: ''
        });
    }, [defaultSelectedTypes, practiceStructuredTags]);

    const getQuestionById = useCallback((id) => {
        if (!id || typeof id !== 'string') return null;
        const trimmed = id.trim();
        if (!trimmed) return null;
        const direct = practiceQuestionMap.get(trimmed);
        if (direct) return direct;
        if (trimmed.toLowerCase().startsWith('pp:')) {
            const norm = normalizeBranchQuestionUid(trimmed);
            if (norm) return practiceQuestionMap.get(norm) || null;
        }
        return null;
    }, [practiceQuestionMap]);

    // ── Layer 3: split state and actions into separate contexts ──────────
    const stateValue = useMemo(() => ({
        filters,
        filteredQuestions,
        allQuestions,
        mockEligibleQuestions,
        practiceQuestions,
        practiceFilteredQuestions,
        practiceStructuredTags,
        practiceTotalQuestions,
        practiceValidQuestionIdSet,
        questionByUidMap: practiceQuestionMap,
        gaOverlayEnabled: shouldMergeGaOverlay,
        gaOverlayLoading,
        gaOverlayError,
        allBranchGaStats,
        structuredTags,
        totalQuestions,
        isInitialized,
        solvedQuestionIds,
        bookmarkedQuestionIds,
        activeBookmarkedQuestionIds: [...bookmarkedQuestionIds, ...daBookmarkedQuestionIds, ...isroBookmarkedQuestionIds, ...ugcnetBookmarkedQuestionIds, ...aptitudeBookmarkedQuestionIds],
        activeSolvedQuestionIds: [...solvedQuestionIds, ...daSolvedQuestionIds, ...isroSolvedQuestionIds, ...ugcnetSolvedQuestionIds, ...aptitudeSolvedQuestionIds],
        solvedCount,
        bookmarkedCount,
        progressPercentage,
        isProgressStorageAvailable,
        progressStorageKeys: storageKeys,
        aptitudeProgressStorageKeys: APTITUDE_USER_STATE_STORAGE_KEYS,
        aptitudeEnabled: shouldMergeAptitude,
        allGateGaEnabled,
        includeCse,
        includeDa,
        daLoading,
        daError,
        daProgressStorageKeys: DA_STORAGE_KEYS,
        includeIsro,
        isroLoading,
        isroError,
        isroProgressStorageKeys: ISRO_STORAGE_KEYS,
        includeUgcnet,
        includeUgcnetPaper1,
        ugcnetLoading,
        ugcnetError,
        ugcnetProgressStorageKeys: UGCNET_STORAGE_KEYS,
        aptitudeLoading,
        aptitudeError,
        progressScope,
        progressExportPrefix,
        includeExtendedProgress,
        selectedBranches: branchPreferences?.selectedBranches || [EXAM_TRACKS.CSE],
        activeBranch: branchPreferences?.activeBranch || EXAM_TRACKS.CSE,
        isCseEnrolled,
        isDaEnrolled,
        isEcEnrolled,
        isEeEnrolled,
        isMeEnrolled,
        isCeEnrolled,
        includeEc,
        includeEe,
        includeMe,
        includeCe,
        ecLoading,
        ecError,
        eeLoading,
        eeError,
        meLoading,
        meError,
        ceLoading,
        ceError,
        questionService
    }), [
        filters, filteredQuestions, allQuestions, mockEligibleQuestions,
        practiceQuestions, practiceFilteredQuestions, practiceStructuredTags,
        practiceTotalQuestions, practiceValidQuestionIdSet, practiceQuestionMap,
        shouldMergeGaOverlay, gaOverlayLoading, gaOverlayError,
        structuredTags, totalQuestions, isInitialized, solvedQuestionIds,
        aptitudeSolvedQuestionIds, bookmarkedQuestionIds,
        aptitudeBookmarkedQuestionIds, daBookmarkedQuestionIds, daSolvedQuestionIds,
        isroBookmarkedQuestionIds, isroSolvedQuestionIds,
        ugcnetBookmarkedQuestionIds, ugcnetSolvedQuestionIds,
        solvedCount, bookmarkedCount,
        progressPercentage, isProgressStorageAvailable,
        storageKeys, shouldMergeAptitude, allGateGaEnabled, aptitudeLoading, aptitudeError,
        progressScope, progressExportPrefix,
        includeExtendedProgress, questionService, includeCse, includeDa, daLoading, daError,
        includeIsro, isroLoading, isroError, includeUgcnet, includeUgcnetPaper1, ugcnetLoading, ugcnetError, branchPreferences, isCseEnrolled, isDaEnrolled,
        isEcEnrolled, isEeEnrolled, isMeEnrolled, isCeEnrolled,
        includeEc, includeEe, includeMe, includeCe,
        ecLoading, ecError, eeLoading, eeError, meLoading, meError, ceLoading, ceError
    ]);

    const actionsValue = useMemo(() => ({
        updateFilters,
        clearFilters,
        getQuestionById,
        toggleSolved,
        markQuestionsSolved,
        toggleBookmark,
        isQuestionSolved,
        isQuestionBookmarked,
        getQuestionProgressId,
        refreshProgressState,
        retryGaOverlay,
        setAllGateGaEnabled,
        setHideSolved,
        setShowOnlySolved,
        setShowOnlyBookmarked,
        setUnlockDetailedSolutions,
        setIncludeCse,
        setIncludeDa,
        setIncludeIsro,
        setIncludeUgcnet,
        setIncludeUgcnetPaper1,
        setIncludeEc,
        setIncludeEe,
        setIncludeMe,
        setIncludeCe
    }), [
        updateFilters, clearFilters, getQuestionById,
        toggleSolved, markQuestionsSolved, toggleBookmark, isQuestionSolved,
        isQuestionBookmarked, getQuestionProgressId,
        refreshProgressState, retryGaOverlay, setAllGateGaEnabled,
        setHideSolved, setShowOnlySolved, setShowOnlyBookmarked, setUnlockDetailedSolutions, setIncludeCse, setIncludeDa, setIncludeIsro, setIncludeUgcnet, setIncludeUgcnetPaper1,
        setIncludeEc, setIncludeEe, setIncludeMe, setIncludeCe
    ]);

    return (
        <FilterStateContext.Provider value={stateValue}>
            <FilterActionsContext.Provider value={actionsValue}>
                {children}
            </FilterActionsContext.Provider>
        </FilterStateContext.Provider>
    );
};
