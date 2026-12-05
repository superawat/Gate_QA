import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useFilterState } from './FilterContext';
import { AnswerService } from '../services/AnswerService';
import { QuestionService } from '../services/QuestionService';
import { DaQuestionService } from '../services/DaQuestionService';
import { AptitudeQuestionService } from '../services/AptitudeQuestionService';
import { BranchQuestionService } from '../services/BranchQuestionService';
import type { FilterStateShape, QuestionRow } from '../types';
import { isDaQuestion as isDaQuestionByMetadata, getQuestionTrack } from '../utils/examTrack';

type SessionMode = 'random' | 'ordered' | 'review' | null;

interface TopicMemory {
    recentTopicKeys: string[];
    lastSubjectKey: string;
}

interface SessionStratum {
    subjectKey: string;
    topicKey: string;
    queue: string[];
    drawn: number;
    randomRank: number;
    originalSize: number;
}

interface NavigationState {
    mode: SessionMode;
    index: number;
    total: number;
    currentIndex?: number;
    totalInQueue?: number;
    previousUid: string | null;
    nextUid: string | null;
    canGoPrevious: boolean;
    canGoNext: boolean;
}

export interface SessionContextValue {
    sessionMode: SessionMode;
    sessionQueue: string[];
    sourceQuestionUids: string[];
    currentIndex: number;
    showExhaustionBanner: boolean;
    getCurrentQuestion: () => QuestionRow | null;
    getNavigationState: (uid?: string) => NavigationState;
    startRandomSession: (questionPool?: QuestionRow[], initialUid?: string) => QuestionRow | null;
    startOrderedSession: (questionPool?: QuestionRow[], initialUid?: string) => QuestionRow | null;
    startReviewSession: (questionPool?: QuestionRow[], initialUid?: string) => QuestionRow | null;
    setCurrentQuestionUid: (uid?: string) => void;
    goToPreviousQuestion: (uid?: string) => QuestionRow | null;
    goToNextQuestion: (uid?: string) => QuestionRow | null;
    advanceQueue: () => QuestionRow | null;
    goBack: () => QuestionRow | null;
    removeQuestionFromSession: (uid?: string) => QuestionRow | null;
    canGoBack: boolean;
    markSeen: (uid?: string) => void;
    markDeepLinkedQuestion: (uid?: string) => void;
    dismissExhaustionBanner: () => void;
}

interface SessionFilterStateShape extends FilterStateShape {
    allQuestions?: QuestionRow[];
    solvedQuestionIds?: string[];
    activeSolvedQuestionIds?: string[];
    filters?: { hideSolved?: boolean };
    questionByUidMap?: Map<string, QuestionRow>;
}

const SessionContext = createContext<SessionContextValue | null>(null);
const RANDOM_TOPIC_MEMORY_KEY = 'gateqa_random_recent_topics_v1';
const RANDOM_TOPIC_MEMORY_LIMIT = 6;
const PREFETCH_LOOKAHEAD_COUNT = 3;
const APTITUDE_UID_PREFIX = 'APT-';
const ACTIVE_SESSION_STORAGE_KEY = 'gateqa_active_session_v1';

interface StoredActiveSession {
    mode: SessionMode;
    queue: string[];
    sourceUids: string[];
    currentIndex: number;
}

function readActiveSessionStorage(): StoredActiveSession | null {
    if (typeof window === 'undefined' || !window.sessionStorage) {
        return null;
    }
    try {
        const raw = window.sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (
            parsed &&
            Array.isArray(parsed.queue) &&
            parsed.queue.length > 0 &&
            (parsed.mode === 'random' || parsed.mode === 'ordered' || parsed.mode === 'review')
        ) {
            return {
                mode: parsed.mode,
                queue: parsed.queue,
                sourceUids: Array.isArray(parsed.sourceUids) ? parsed.sourceUids : parsed.queue,
                currentIndex: typeof parsed.currentIndex === 'number' ? parsed.currentIndex : 0,
            };
        }
    } catch {
        // Ignore read/parse errors
    }
    return null;
}

function writeActiveSessionStorage(session: StoredActiveSession | null) {
    if (typeof window === 'undefined' || !window.sessionStorage) {
        return;
    }
    try {
        if (!session || !session.mode || !Array.isArray(session.queue) || session.queue.length === 0) {
            window.sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
        } else {
            window.sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(session));
        }
    } catch {
        // Ignore storage write errors
    }
}

function isQuestionRow(question: QuestionRow | null | undefined): question is QuestionRow {
    return Boolean(question?.question_uid);
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function getQuestionSubjectKey(question: Partial<QuestionRow> | null | undefined = {}): string {
    return String(
        question?.subjectSlug
        || question?.canonical?.subjectSlug
        || question?.subjectLabel
        || question?.subject
        || 'unknown'
    ).trim().toLowerCase() || 'unknown';
}

function getQuestionSubtopicKey(question: Partial<QuestionRow> | null | undefined = {}): string {
    const firstSubtopic = Array.isArray(question?.subtopics) ? question.subtopics[0] : null;
    return String(
        firstSubtopic?.slug
        || firstSubtopic?.label
        || question?.subtopicSlug
        || question?.subtopic
        || 'general'
    ).trim().toLowerCase() || 'general';
}

function getQuestionTopicKey(question: Partial<QuestionRow> | null | undefined = {}): string {
    return `${getQuestionSubjectKey(question)}::${getQuestionSubtopicKey(question)}`;
}

function getActiveTopicCount(strata: SessionStratum[] = []): number {
    return strata.reduce((count, stratum) => count + (stratum.queue.length > 0 ? 1 : 0), 0);
}

function buildStrata(uids: string[], questionMap: Map<string, QuestionRow>): SessionStratum[] {
    const groups = new Map<string, Omit<SessionStratum, 'originalSize'>>();

    uids.forEach((uid) => {
        const question = questionMap.get(uid);
        const subjectKey = getQuestionSubjectKey(question);
        const topicKey = getQuestionTopicKey(question);

        if (!groups.has(topicKey)) {
            groups.set(topicKey, {
                subjectKey,
                topicKey,
                queue: [],
                drawn: 0,
                randomRank: Math.random(),
            });
        }

        groups.get(topicKey)!.queue.push(uid);
    });

    return Array.from(groups.values()).map((stratum) => {
        const queue = fisherYatesShuffle([...stratum.queue]);
        return {
            ...stratum,
            queue,
            originalSize: queue.length,
        };
    });
}

function compareStrataByFairness(left: SessionStratum, right: SessionStratum): number {
    const leftServedRatio = left.drawn / Math.max(1, left.originalSize);
    const rightServedRatio = right.drawn / Math.max(1, right.originalSize);

    if (leftServedRatio !== rightServedRatio) {
        return leftServedRatio - rightServedRatio;
    }

    if (left.queue.length !== right.queue.length) {
        return right.queue.length - left.queue.length;
    }

    return left.randomRank - right.randomRank;
}

function selectNextStratum(strata: SessionStratum[], recentTopicKeys: string[], lastSubjectKey: string): SessionStratum | null {
    const activeStrata = strata.filter((stratum) => stratum.queue.length > 0);
    if (activeStrata.length === 0) {
        return null;
    }

    const activeSubjectCount = new Set(activeStrata.map((stratum) => stratum.subjectKey)).size;
    const activeTopicCount = getActiveTopicCount(activeStrata);
    const topicCooldownSize = Math.min(2, Math.max(0, activeTopicCount - 1));
    const topicCooldownSet = new Set(recentTopicKeys.slice(0, topicCooldownSize));

    const withSubjectDiversity = activeSubjectCount > 1
        ? activeStrata.filter((stratum) => stratum.subjectKey !== lastSubjectKey)
        : activeStrata;

    const withTopicCooldown = withSubjectDiversity.filter((stratum) => !topicCooldownSet.has(stratum.topicKey));
    const withImmediateTopicBreak = withSubjectDiversity.filter((stratum) => stratum.topicKey !== recentTopicKeys[0]);
    const candidates = withTopicCooldown.length > 0
        ? withTopicCooldown
        : withImmediateTopicBreak.length > 0
            ? withImmediateTopicBreak
            : withSubjectDiversity;

    return [...candidates].sort(compareStrataByFairness)[0];
}

function buildStratifiedShuffleBag(
    uids: string[],
    questionMap: Map<string, QuestionRow>,
    seedState: Partial<TopicMemory> = {}
): { queue: string[]; recentTopicKeys: string[]; lastSubjectKey: string } {
    if (uids.length <= 1) {
        const firstQuestion = questionMap.get(uids[0]);
        return {
            queue: uids,
            recentTopicKeys: uids[0] ? [getQuestionTopicKey(firstQuestion)] : seedState.recentTopicKeys || [],
            lastSubjectKey: uids[0] ? getQuestionSubjectKey(firstQuestion) : seedState.lastSubjectKey || '',
        };
    }

    const strata = buildStrata(uids, questionMap);
    const result: string[] = [];
    const recentTopicKeys = Array.isArray(seedState.recentTopicKeys)
        ? [...seedState.recentTopicKeys]
        : [];
    let lastSubjectKey = seedState.lastSubjectKey || '';

    while (result.length < uids.length) {
        const stratum = selectNextStratum(strata, recentTopicKeys, lastSubjectKey);
        if (!stratum) {
            break;
        }

        const nextUid = stratum.queue.shift();
        if (!nextUid) {
            break;
        }
        stratum.drawn += 1;

        result.push(nextUid);
        lastSubjectKey = stratum.subjectKey;
        recentTopicKeys.unshift(stratum.topicKey);
        recentTopicKeys.splice(3);
    }

    return {
        queue: result,
        recentTopicKeys,
        lastSubjectKey,
    };
}

function diversifyBucket(
    uids: string[],
    questionMap: Map<string, QuestionRow>,
    seedState: Partial<TopicMemory> = {}
) {
    return buildStratifiedShuffleBag(uids, questionMap, seedState);
}

function normalizeTopicMemory(memory: Partial<TopicMemory> = {}): TopicMemory {
    const recentTopicKeys = Array.isArray(memory?.recentTopicKeys)
        ? memory.recentTopicKeys
            .map((key) => String(key || '').trim())
            .filter(Boolean)
            .slice(0, RANDOM_TOPIC_MEMORY_LIMIT)
        : [];

    return {
        recentTopicKeys,
        lastSubjectKey: String(memory?.lastSubjectKey || '').trim(),
    };
}

function readRandomTopicMemory(): TopicMemory {
    if (typeof window === 'undefined') {
        return normalizeTopicMemory();
    }

    try {
        return normalizeTopicMemory(JSON.parse(window.localStorage.getItem(RANDOM_TOPIC_MEMORY_KEY) || '{}'));
    } catch {
        return normalizeTopicMemory();
    }
}

function writeRandomTopicMemory(memory: Partial<TopicMemory> = {}): void {
    if (typeof window === 'undefined') {
        return;
    }

    try {
        window.localStorage.setItem(RANDOM_TOPIC_MEMORY_KEY, JSON.stringify(normalizeTopicMemory(memory)));
    } catch {
        // Best-effort only. Random queue quality should never depend on storage.
    }
}

function rememberQuestionTopic(memory: Partial<TopicMemory> = {}, question: Partial<QuestionRow> | null | undefined = {}): TopicMemory {
    if (!question?.question_uid) {
        return normalizeTopicMemory(memory);
    }

    const topicKey = getQuestionTopicKey(question);
    const recentTopicKeys = [
        topicKey,
        ...normalizeTopicMemory(memory).recentTopicKeys.filter((key) => key !== topicKey),
    ].slice(0, RANDOM_TOPIC_MEMORY_LIMIT);

    return {
        recentTopicKeys,
        lastSubjectKey: getQuestionSubjectKey(question),
    };
}

function prioritizeInitialUid(queue: string[], initialUid: string, questionMap: Map<string, QuestionRow>): string[] {
    const requestedUid = String(initialUid || '').trim();
    if (!requestedUid) {
        return queue;
    }

    const requestedIndex = queue.indexOf(requestedUid);
    if (requestedIndex === -1) {
        return queue;
    }

    const remainingQueue = queue.filter((uid) => uid !== requestedUid);
    const prioritizedQueue = [requestedUid, ...remainingQueue];
    const requestedTopicKey = getQuestionTopicKey(questionMap.get(requestedUid));

    const swapIndex = prioritizedQueue.findIndex((uid, index) => {
        if (index === 0) {
            return false;
        }

        return getQuestionTopicKey(questionMap.get(uid)) !== requestedTopicKey;
    });

    if (swapIndex > 1) {
        [prioritizedQueue[1], prioritizedQueue[swapIndex]] = [prioritizedQueue[swapIndex], prioritizedQueue[1]];
    }

    return prioritizedQueue;
}

function getTrackingId(question: Partial<QuestionRow> | null): string | null {
    if (!question || typeof question !== 'object') return null;
    const candidate = AnswerService.getStorageKeyForQuestion(question);
    if (!candidate) return null;
    const normalized = String(candidate).trim();
    return normalized || null;
}

function buildSessionQueue(
    questionPool: QuestionRow[],
    seenThisSession: Set<string>,
    solvedSet: Set<string>,
    persistedTopicMemory: Partial<TopicMemory> = {}
): string[] {
    const bucket1: string[] = [];
    const bucket2: string[] = [];
    const bucket3: string[] = [];

    const questionMap = new Map<string, QuestionRow>();
    for (const question of questionPool) {
        const uid = String(question?.question_uid || '').trim();
        if (!uid) continue;
        questionMap.set(uid, question);

        const trackingId = getTrackingId(question);
        const isSeen = seenThisSession.has(uid);
        const isSolved = trackingId ? solvedSet.has(trackingId) : false;

        if (isSeen) {
            bucket3.push(uid);
        } else if (isSolved) {
            bucket2.push(uid);
        } else {
            bucket1.push(uid);
        }
    }

    const queue: string[] = [];
    let seedState = normalizeTopicMemory(persistedTopicMemory);

    [bucket1, bucket2, bucket3].forEach((bucket) => {
        const diversifiedBucket = diversifyBucket(bucket, questionMap, seedState);
        queue.push(...diversifiedBucket.queue);
        seedState = {
            recentTopicKeys: diversifiedBucket.recentTopicKeys,
            lastSubjectKey: diversifiedBucket.lastSubjectKey,
        };
    });

    return queue;
}

function getDetailServiceForQuestion(question: Partial<QuestionRow> = {}) {
    const uid = String(question?.question_uid || '').trim();
    const isDaQuestion = isDaQuestionByMetadata(question);
    if (isDaQuestion) {
        return DaQuestionService;
    }
    const track = getQuestionTrack(question);
    if (['ec', 'ee', 'me', 'ce'].includes(track)) {
        return BranchQuestionService;
    }
    return uid.startsWith(APTITUDE_UID_PREFIX) ? AptitudeQuestionService : QuestionService;
}

function prefetchQuestionDetails(questions: QuestionRow[] = []): void {
    questions.forEach((question) => {
        if (!question?.question_uid) {
            return;
        }

        if ((question as any)._isGaOverlay) {
            import('../services/GaOverlayService')
                .then(({ GaOverlayService }) => GaOverlayService.ensureQuestionDetail(question))
                .catch(() => {
                    // Prefetch is opportunistic; the Solve page still owns user-visible retry state.
                });
            return;
        }

        const detailService = getDetailServiceForQuestion(question);
        if (typeof detailService?.ensureQuestionDetail !== 'function') {
            return;
        }

        Promise.resolve((detailService as any).ensureQuestionDetail(question)).catch(() => {
            // Prefetch is opportunistic; the Solve page still owns user-visible retry state.
        });
    });
}

function uniqueQuestionList(questionPool: QuestionRow[] = []): QuestionRow[] {
    const seen = new Set<string>();
    const ordered: QuestionRow[] = [];

    (Array.isArray(questionPool) ? questionPool : []).forEach((question) => {
        const uid = String(question?.question_uid || '').trim();
        if (!uid || seen.has(uid)) {
            return;
        }
        seen.add(uid);
        ordered.push(question);
    });

    return ordered;
}

function findIndexForUid(queue: string[] = [], uid = ''): number {
    if (!uid) {
        return -1;
    }
    return queue.indexOf(String(uid).trim());
}

export const useSession = () => {
    const ctx = useContext(SessionContext);
    if (!ctx) throw new Error('useSession must be used within a SessionProvider');
    return ctx;
};

export const SessionProvider = ({ children }: { children: React.ReactNode }) => {
    const { allQuestions = [], practiceQuestions, solvedQuestionIds = [], activeSolvedQuestionIds = [], filters, questionByUidMap: filterQuestionMap } = useFilterState() as SessionFilterStateShape & { practiceQuestions?: QuestionRow[] };
    const solvedIds = activeSolvedQuestionIds || solvedQuestionIds;
    const solvedSet = useMemo(() => new Set<string>(solvedIds), [solvedIds]);
    const solvedSetRef = useRef(solvedSet);
    solvedSetRef.current = solvedSet;
    // Keep a ref to hideSolved so goToNextQuestion can read the current value without stale closure.
    const hideSolvedRef = useRef(false);
    hideSolvedRef.current = Boolean(filters?.hideSolved);
    const activeQuestionMapRef = useRef<Map<string, QuestionRow>>(new Map());

    const questionMap = useMemo(() => {
        if (filterQuestionMap && filterQuestionMap instanceof Map && filterQuestionMap.size > 0) {
            return filterQuestionMap;
        }
        const map = new Map<string, QuestionRow>();
        const pool = practiceQuestions && practiceQuestions.length > 0 ? practiceQuestions : allQuestions;
        pool.forEach((question: QuestionRow) => {
            const uid = String(question?.question_uid || '').trim();
            if (uid) {
                map.set(uid, question);
            }
        });
        return map;
    }, [allQuestions, practiceQuestions, filterQuestionMap]);

    const initialStoredSession = readActiveSessionStorage();
    const [sessionMode, setSessionMode] = useState<SessionMode>(() => initialStoredSession?.mode ?? null);
    const [sessionQueue, setSessionQueue] = useState<string[]>(() => initialStoredSession?.queue ?? []);
    const [sourceQuestionUids, setSourceQuestionUids] = useState<string[]>(() => initialStoredSession?.sourceUids ?? []);
    const [currentIndex, setCurrentIndex] = useState<number>(() => initialStoredSession?.currentIndex ?? 0);
    const [showExhaustionBanner, setShowExhaustionBanner] = useState(false);
    const exhaustionBannerShownAtRef = useRef<number>(0);
    const exhaustionBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (sessionMode && sessionQueue.length > 0) {
            writeActiveSessionStorage({
                mode: sessionMode,
                queue: sessionQueue,
                sourceUids: sourceQuestionUids,
                currentIndex,
            });
        } else {
            writeActiveSessionStorage(null);
        }
    }, [sessionMode, sessionQueue, sourceQuestionUids, currentIndex]);

    const clearExhaustionBannerTimer = useCallback(() => {
        if (exhaustionBannerTimerRef.current) {
            clearTimeout(exhaustionBannerTimerRef.current);
            exhaustionBannerTimerRef.current = null;
        }
    }, []);

    const dismissExhaustionBanner = useCallback(() => {
        clearExhaustionBannerTimer();
        exhaustionBannerShownAtRef.current = 0;
        setShowExhaustionBanner(false);
    }, [clearExhaustionBannerTimer]);

    const dismissExhaustionBannerIfEligible = useCallback(() => {
        if (!exhaustionBannerShownAtRef.current) {
            setShowExhaustionBanner(false);
            return;
        }
        if (Date.now() - exhaustionBannerShownAtRef.current >= 5000) {
            clearExhaustionBannerTimer();
            exhaustionBannerShownAtRef.current = 0;
            setShowExhaustionBanner(false);
        }
    }, [clearExhaustionBannerTimer]);

    const triggerExhaustionBanner = useCallback(() => {
        clearExhaustionBannerTimer();
        exhaustionBannerShownAtRef.current = Date.now();
        setShowExhaustionBanner(true);
        exhaustionBannerTimerRef.current = setTimeout(() => {
            setShowExhaustionBanner(false);
            exhaustionBannerTimerRef.current = null;
            exhaustionBannerShownAtRef.current = 0;
        }, 5000);
    }, [clearExhaustionBannerTimer]);

    useEffect(() => {
        return () => {
            clearExhaustionBannerTimer();
        };
    }, [clearExhaustionBannerTimer]);

    const seenThisSession = useRef<Set<string>>(new Set());
    const randomTopicMemoryRef = useRef(readRandomTopicMemory());

    const resolveQuestionPool = useCallback((questionPool: QuestionRow[] = []): QuestionRow[] => {
        const normalizedQuestions = uniqueQuestionList(questionPool);
        return normalizedQuestions
            .map((question) => questionMap.get(question.question_uid) || question)
            .filter(Boolean) as QuestionRow[];
    }, [questionMap]);

    const getQuestionByUid = useCallback((uid = ''): QuestionRow | null => {
        const normalizedUid = String(uid || '').trim();
        if (!normalizedUid) {
            return null;
        }
        return questionMap.get(normalizedUid) || activeQuestionMapRef.current.get(normalizedUid) || null;
    }, [questionMap]);

    const rememberRandomQuestion = useCallback((question: Partial<QuestionRow> | null | undefined) => {
        randomTopicMemoryRef.current = rememberQuestionTopic(randomTopicMemoryRef.current, question);
        writeRandomTopicMemory(randomTopicMemoryRef.current);
    }, []);

    const startRandomSession = useCallback((questionPool: QuestionRow[] = [], initialUid = ''): QuestionRow | null => {
        const normalizedQuestions = resolveQuestionPool(questionPool);
        if (normalizedQuestions.length === 0) {
            setSessionMode('random');
            setSessionQueue([]);
            setSourceQuestionUids([]);
            setCurrentIndex(0);
            dismissExhaustionBanner();
            seenThisSession.current.clear();
            return null;
        }

        activeQuestionMapRef.current = new Map(
            normalizedQuestions.map((question) => [question.question_uid, question])
        );
        seenThisSession.current.clear();
        const activeQuestionMap = activeQuestionMapRef.current;
        randomTopicMemoryRef.current = readRandomTopicMemory();
        const nextQueue = prioritizeInitialUid(
            buildSessionQueue(
                normalizedQuestions,
                seenThisSession.current,
                solvedSetRef.current,
                randomTopicMemoryRef.current
            ),
            initialUid,
            activeQuestionMap
        );
        const firstUid = nextQueue[0] || '';
        if (firstUid) {
            seenThisSession.current.add(firstUid);
            rememberRandomQuestion(activeQuestionMap.get(firstUid));
        }

        setSessionMode('random');
        setSessionQueue(nextQueue);
        setSourceQuestionUids(normalizedQuestions.map((question) => question.question_uid));
        setCurrentIndex(0);
        dismissExhaustionBanner();

        return firstUid ? getQuestionByUid(firstUid) : null;
    }, [getQuestionByUid, rememberRandomQuestion, resolveQuestionPool]);

    const startOrderedSession = useCallback((questionPool: QuestionRow[] = [], initialUid = ''): QuestionRow | null => {
        const normalizedQuestions = resolveQuestionPool(questionPool);
        const orderedUids = normalizedQuestions.map((question) => question.question_uid);
        activeQuestionMapRef.current = new Map(
            normalizedQuestions.map((question) => [question.question_uid, question])
        );
        const requestedUid = String(initialUid || '').trim();
        const resolvedIndex = requestedUid ? findIndexForUid(orderedUids, requestedUid) : 0;
        const nextIndex = Math.max(0, resolvedIndex);
        const firstUid = orderedUids[nextIndex] || '';

        setSessionMode('ordered');
        setSessionQueue(orderedUids);
        setSourceQuestionUids(orderedUids);
        setCurrentIndex(nextIndex);
        dismissExhaustionBanner();

        return firstUid ? getQuestionByUid(firstUid) : null;
    }, [getQuestionByUid, resolveQuestionPool]);

    const startReviewSession = useCallback((questionPool: QuestionRow[] = [], initialUid = ''): QuestionRow | null => {
        const normalizedQuestions = resolveQuestionPool(questionPool);
        const orderedUids = normalizedQuestions.map((question) => question.question_uid);
        activeQuestionMapRef.current = new Map(
            normalizedQuestions.map((question) => [question.question_uid, question])
        );
        const requestedUid = String(initialUid || '').trim();
        const resolvedIndex = requestedUid ? findIndexForUid(orderedUids, requestedUid) : 0;
        const nextIndex = Math.max(0, resolvedIndex);
        const firstUid = orderedUids[nextIndex] || '';

        setSessionMode('review');
        setSessionQueue(orderedUids);
        setSourceQuestionUids(orderedUids);
        setCurrentIndex(nextIndex);
        dismissExhaustionBanner();

        return firstUid ? getQuestionByUid(firstUid) : null;
    }, [getQuestionByUid, resolveQuestionPool]);

    const setCurrentQuestionUid = useCallback((uid = '') => {
        const normalizedUid = String(uid || '').trim();
        if (!normalizedUid || sessionQueue.length === 0) {
            return;
        }

        const nextIndex = findIndexForUid(sessionQueue, normalizedUid);
        if (nextIndex === -1) {
            return;
        }

        setCurrentIndex(nextIndex);
        dismissExhaustionBannerIfEligible();
        if (sessionMode === 'random') {
            seenThisSession.current.add(normalizedUid);
            rememberRandomQuestion(getQuestionByUid(normalizedUid));
        }
    }, [getQuestionByUid, rememberRandomQuestion, sessionMode, sessionQueue]);

    const getCurrentQuestion = useCallback(() => {
        const currentUid = sessionQueue[currentIndex] || '';
        return currentUid ? getQuestionByUid(currentUid) : null;
    }, [currentIndex, getQuestionByUid, sessionQueue]);

    const getNavigationState = useCallback((uid = '') => {
        const normalizedUid = String(uid || '').trim();
        const resolvedIndex = findIndexForUid(sessionQueue, normalizedUid);
        const index = resolvedIndex >= 0 ? resolvedIndex : currentIndex;
        let previousUid = index > 0 ? sessionQueue[index - 1] : null;
        let nextUid = index < sessionQueue.length - 1 ? sessionQueue[index + 1] : null;

        if (hideSolvedRef.current && sessionMode === 'ordered') {
            // Find previous unsolved question in queue
            let pIdx = index - 1;
            previousUid = null;
            while (pIdx >= 0) {
                const candidateUid = sessionQueue[pIdx];
                const candidateQuestion = getQuestionByUid(candidateUid) || { question_uid: candidateUid } as QuestionRow;
                const candidateTrackingId = getTrackingId(candidateQuestion);
                if (!candidateTrackingId || !solvedSetRef.current.has(candidateTrackingId)) {
                    previousUid = candidateUid;
                    break;
                }
                pIdx--;
            }

            // Find next unsolved question in queue
            let nIdx = index + 1;
            nextUid = null;
            while (nIdx < sessionQueue.length) {
                const candidateUid = sessionQueue[nIdx];
                const candidateQuestion = getQuestionByUid(candidateUid) || { question_uid: candidateUid } as QuestionRow;
                const candidateTrackingId = getTrackingId(candidateQuestion);
                if (!candidateTrackingId || !solvedSetRef.current.has(candidateTrackingId)) {
                    nextUid = candidateUid;
                    break;
                }
                nIdx++;
            }
        }

        return {
            mode: sessionMode,
            index,
            total: sessionQueue.length,
            currentIndex: index,
            totalInQueue: sessionQueue.length,
            previousUid,
            nextUid,
            canGoPrevious: !!previousUid,
            canGoNext: !!nextUid || (sessionMode === 'random' && sourceQuestionUids.length > 0),
        };
    }, [currentIndex, getQuestionByUid, sessionMode, sessionQueue, sourceQuestionUids.length]);

    const rebuildRandomQueue = useCallback(() => {
        const sourcePool = sourceQuestionUids
            .map((uid) => getQuestionByUid(uid))
            .filter(isQuestionRow);

        if (sourcePool.length === 0) {
            setSessionQueue([]);
            setCurrentIndex(0);
            return null;
        }

        const nextQueue = buildSessionQueue(
            sourcePool,
            seenThisSession.current,
            solvedSetRef.current,
            randomTopicMemoryRef.current
        );
        const firstUid = nextQueue[0] || '';
        if (firstUid) {
            seenThisSession.current.add(firstUid);
            rememberRandomQuestion(getQuestionByUid(firstUid));
        }

        setSessionQueue(nextQueue);
        setCurrentIndex(0);
        triggerExhaustionBanner();
        return firstUid ? getQuestionByUid(firstUid) : null;
    }, [getQuestionByUid, rememberRandomQuestion, sourceQuestionUids]);

    const goToPreviousQuestion = useCallback((uid = '') => {
        const navigation = getNavigationState(uid);
        const { previousUid } = navigation;
        if (!previousUid) {
            return null;
        }

        let prevIndex = navigation.index - 1;
        let prevUid = previousUid;

        if (hideSolvedRef.current && sessionMode === 'ordered') {
            while (prevIndex >= 0) {
                const candidateUid = sessionQueue[prevIndex];
                const candidateQuestion = getQuestionByUid(candidateUid) || { question_uid: candidateUid } as QuestionRow;
                const candidateTrackingId = getTrackingId(candidateQuestion);
                if (!candidateTrackingId || !solvedSetRef.current.has(candidateTrackingId)) {
                    prevUid = candidateUid;
                    break;
                }
                prevIndex--;
            }
            if (prevIndex < 0) {
                return null;
            }
        }

        dismissExhaustionBannerIfEligible();
        setCurrentIndex(Math.max(0, prevIndex));
        return getQuestionByUid(prevUid);
    }, [getNavigationState, getQuestionByUid, sessionMode, sessionQueue]);

    const goToNextQuestion = useCallback((uid = '') => {
        const navigation = getNavigationState(uid);
        if (navigation.nextUid) {
            let nextIndex = navigation.index + 1;
            let nextUid = navigation.nextUid;

            // When "Hide Solved" is active in an ordered session, skip over any
            // questions that became solved after the session queue was built.
            // This prevents already-solved questions from reappearing mid-session.
            if (hideSolvedRef.current && sessionMode === 'ordered') {
                while (nextIndex < sessionQueue.length) {
                    const candidateUid = sessionQueue[nextIndex];
                    const candidateQuestion = getQuestionByUid(candidateUid) || { question_uid: candidateUid } as QuestionRow;
                    const candidateTrackingId = getTrackingId(candidateQuestion);
                    if (!candidateTrackingId || !solvedSetRef.current.has(candidateTrackingId)) {
                        nextUid = candidateUid;
                        break;
                    }
                    nextIndex++;
                }
                // All remaining questions in the queue are solved — end of session.
                if (nextIndex >= sessionQueue.length) {
                    return null;
                }
            }

            dismissExhaustionBannerIfEligible();
            setCurrentIndex(nextIndex);
            if (sessionMode === 'random') {
                seenThisSession.current.add(nextUid);
                rememberRandomQuestion(getQuestionByUid(nextUid));
            }
            return getQuestionByUid(nextUid);
        }

        if (sessionMode === 'random') {
            return rebuildRandomQueue();
        }

        return null;
    }, [getNavigationState, getQuestionByUid, rebuildRandomQueue, rememberRandomQuestion, sessionMode, sessionQueue]);

    const advanceQueue = useCallback(() => {
        const currentUid = sessionQueue[currentIndex] || '';
        return goToNextQuestion(currentUid);
    }, [currentIndex, goToNextQuestion, sessionQueue]);

    const goBack = useCallback(() => {
        const currentUid = sessionQueue[currentIndex] || '';
        return goToPreviousQuestion(currentUid);
    }, [currentIndex, goToPreviousQuestion, sessionQueue]);

    const removeQuestionFromSession = useCallback((uid = ''): QuestionRow | null => {
        const normalizedUid = String(uid || '').trim();
        if (!normalizedUid || sessionQueue.length === 0) {
            return null;
        }

        const removedIndex = findIndexForUid(sessionQueue, normalizedUid);
        if (removedIndex === -1) {
            return null;
        }

        const nextQueue = sessionQueue.filter((entryUid) => entryUid !== normalizedUid);
        const nextSourceQuestionUids = sourceQuestionUids.filter((entryUid) => entryUid !== normalizedUid);
        activeQuestionMapRef.current.delete(normalizedUid);
        seenThisSession.current.delete(normalizedUid);

        const fallbackIndex = Math.min(removedIndex, Math.max(0, nextQueue.length - 1));
        const fallbackUid = nextQueue[fallbackIndex] || '';

        setSessionQueue(nextQueue);
        setSourceQuestionUids(nextSourceQuestionUids);
        setCurrentIndex(fallbackIndex);

        return fallbackUid ? getQuestionByUid(fallbackUid) : null;
    }, [getQuestionByUid, sessionQueue, sourceQuestionUids]);

    const markSeen = useCallback((uid?: string) => {
        const normalizedUid = String(uid || '').trim();
        if (normalizedUid) {
            seenThisSession.current.add(normalizedUid);
            if (sessionMode === 'random') {
                rememberRandomQuestion(getQuestionByUid(normalizedUid));
            }
        }
    }, [getQuestionByUid, rememberRandomQuestion, sessionMode]);

    const markDeepLinkedQuestion = useCallback((uid?: string) => {
        const normalizedUid = String(uid || '').trim();
        if (normalizedUid) {
            seenThisSession.current.add(normalizedUid);
            if (sessionMode === 'random') {
                rememberRandomQuestion(getQuestionByUid(normalizedUid));
            }
        }
    }, [getQuestionByUid, rememberRandomQuestion, sessionMode]);

    useEffect(() => {
        if (sessionQueue.length === 0) {
            return;
        }

        const lookaheadQuestions = sessionQueue
            .slice(currentIndex + 1, currentIndex + 1 + PREFETCH_LOOKAHEAD_COUNT)
            .map((uid) => getQuestionByUid(uid))
            .filter(isQuestionRow);

        if (lookaheadQuestions.length > 0) {
            prefetchQuestionDetails(lookaheadQuestions);
        }
    }, [currentIndex, getQuestionByUid, sessionQueue]);

    const value = useMemo(() => ({
        sessionMode,
        sessionQueue,
        sourceQuestionUids,
        currentIndex,
        showExhaustionBanner,
        getCurrentQuestion,
        getNavigationState,
        startRandomSession,
        startOrderedSession,
        startReviewSession,
        setCurrentQuestionUid,
        goToPreviousQuestion,
        goToNextQuestion,
        advanceQueue,
        goBack,
        removeQuestionFromSession,
        canGoBack: currentIndex > 0,
        markSeen,
        markDeepLinkedQuestion,
        dismissExhaustionBanner,
    }), [
        advanceQueue,
        currentIndex,
        dismissExhaustionBanner,
        getCurrentQuestion,
        getNavigationState,
        goBack,
        goToNextQuestion,
        goToPreviousQuestion,
        markDeepLinkedQuestion,
        markSeen,
        removeQuestionFromSession,
        sessionMode,
        sessionQueue,
        showExhaustionBanner,
        sourceQuestionUids,
        startOrderedSession,
        startRandomSession,
        startReviewSession,
        setCurrentQuestionUid,
    ]);

    return (
        <SessionContext.Provider value={value}>
            {children}
        </SessionContext.Provider>
    );
};
