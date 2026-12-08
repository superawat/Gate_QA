import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FaCheckCircle, FaStar } from "react-icons/fa";
import { FiHome, FiMoon, FiSun } from "react-icons/fi";
import { SITE_URL } from "../constants/siteConfig";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import PageShell from "../components/Layout/PageShell";
import SEOHead, { buildBreadcrumbSchema, buildQAPageSchema } from "../components/SEO/SEOHead";
import Question from "../components/Question/Question";
import LoadingState from "../components/Loaders/LoadingState";
import CalculatorWidget from "../components/Calculator/CalculatorWidget";
import CalculatorButton from "../components/Calculator/CalculatorButton";
import MobileSolveActionBar from "../components/Practice/MobileSolveActionBar";
import { MathRuntimeProvider } from "../components/Math/MathRuntime";
import { useFilterActions, useFilterState } from "../contexts/FilterContext";
import { useSession } from "../contexts/SessionContext";
import { QuestionService } from "../services/QuestionService";
import { DaQuestionService } from "../services/DaQuestionService";
import { IsroQuestionService } from "../services/IsroQuestionService";
import { UgcnetQuestionService } from "../services/UgcnetQuestionService";
import { AptitudeQuestionService } from "../services/AptitudeQuestionService";
import { BranchQuestionService } from "../services/BranchQuestionService";
import { getShortcutKey, shouldIgnorePlainShortcut } from "../utils/keyboardShortcuts";
import { resolveHorizontalSwipeNavigation } from "../utils/mobileGestures";
import {
  buildSolvePath,
  parsePageParam,
  splitInternalRoute,
  HOME_ROUTE,
  PRACTICE_ROUTE,
} from "../utils/routes";
import { writeLastSession } from "../utils/lastSession";
import { consumeMockMissedReviewQueue, hasPendingMockMissedReview } from "../utils/mockMissedReview";
import { readPracticeShuffleEnabled } from "../utils/practicePreference";
import { getDisplayQuestionTypeLabel, MTA_EXPLANATION_TEXT } from "../utils/questionType";
import { isDaQuestion as isDaQuestionByMetadata, isIsroQuestion as isIsroQuestionByMetadata, isUgcnetQuestion as isUgcnetQuestionByMetadata, isItQuestion, getQuestionTrack } from "../utils/examTrack";
import { normalizeBranchQuestionUid } from "../utils/branchQuestionIdentity";
import { getDistinctOtherSourcePapers } from "../utils/gaOverlayHydrator";
import { useTheme } from "../utils/theme";

const isUnavailableQuestionDetailError = (error) => (
  /question detail missing|not available in the current index/i.test(String(error?.message || error || ""))
);
const isDaQuestion = (question = {}) => isDaQuestionByMetadata(question);
const isIsroQuestion = (question = {}) => isIsroQuestionByMetadata(question);
const isUgcnetQuestion = (question = {}) => isUgcnetQuestionByMetadata(question);

const SolvePage = ({
  loading,
  error,
  loadQuestions,
  hasResumeRoute,
  onResumePractice,
}) => {
  const { questionUid: rawQuestionUid = "" } = useParams();
  const questionUid = decodeURIComponent(rawQuestionUid);
  const location = useLocation();
  const navigate = useNavigate();
  const calculatorButtonRef = useRef(null);
  const touchStartRef = useRef(null);

  const [resolvedQuestion, setResolvedQuestion] = useState(null);
  const [questionDetailError, setQuestionDetailError] = useState("");
  const [isQuestionDetailLoading, setIsQuestionDetailLoading] = useState(false);
  const [questionDetailRequestNonce, setQuestionDetailRequestNonce] = useState(0);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const { isDarkMode, toggleTheme } = useTheme();

  const {
    filteredQuestions,
    practiceFilteredQuestions,
    isInitialized,
    questionService = QuestionService,
    aptitudeEnabled = false,
    aptitudeLoading = false,
  } = useFilterState();
  const activeFilteredQuestions = practiceFilteredQuestions ?? filteredQuestions;
  const { getQuestionById, isQuestionSolved, isQuestionBookmarked, toggleBookmark, getQuestionProgressId } = useFilterActions();
  const {
    sessionMode,
    sessionQueue,
    sourceQuestionUids = [],
    showExhaustionBanner,
    dismissExhaustionBanner,
    startRandomSession,
    startOrderedSession,
    startReviewSession,
    setCurrentQuestionUid,
    getNavigationState,
    goToNextQuestion,
    goToPreviousQuestion,
    removeQuestionFromSession,
  } = useSession();

  const indexedQuestion = useMemo(() => getQuestionById(questionUid), [getQuestionById, questionUid]);
  const isAptitudeQuestion = questionUid.startsWith("APT-");
  const activeSearch = location.search;
  const hasExploreContext = Boolean(activeSearch);
  const questionExistsInFilteredPool = activeFilteredQuestions.some((question) => (
    question.question_uid === questionUid
    || (Array.isArray(question.alias_uids) && question.alias_uids.includes(questionUid))
    || (indexedQuestion?.question_uid && question.question_uid === indexedQuestion.question_uid)
  ));
  const activeSessionCandidate = indexedQuestion || resolvedQuestion;
  const sessionQuestionUid = useMemo(() => {
    if (!questionUid) {
      return "";
    }
    if (sessionQueue.includes(questionUid)) {
      return questionUid;
    }
    if (activeSessionCandidate?.question_uid && sessionQueue.includes(activeSessionCandidate.question_uid)) {
      return activeSessionCandidate.question_uid;
    }
    if (Array.isArray(activeSessionCandidate?.alias_uids)) {
      const matchedAlias = activeSessionCandidate.alias_uids.find((alias) => sessionQueue.includes(alias));
      if (matchedAlias) {
        return matchedAlias;
      }
    }
    return activeSessionCandidate?.question_uid || questionUid;
  }, [activeSessionCandidate, questionUid, sessionQueue]);
  const navigationState = useMemo(() => getNavigationState(sessionQuestionUid), [getNavigationState, sessionQuestionUid]);
  const sessionContainsQuestion = sessionQueue.includes(sessionQuestionUid);
  const missedReviewUidsRef = useRef(null);
  const lastSessionAttemptRef = useRef("");

  useEffect(() => {
    const isMockMissedReview = (sessionMode === "review" && sessionQueue.includes(questionUid))
      || hasPendingMockMissedReview(questionUid)
      || (Array.isArray(missedReviewUidsRef.current) && missedReviewUidsRef.current.includes(questionUid));
    if (isAptitudeQuestion && isInitialized && !aptitudeEnabled && !isMockMissedReview) {
      navigate(PRACTICE_ROUTE, { replace: true });
    }
  }, [aptitudeEnabled, isAptitudeQuestion, isInitialized, navigate, questionUid, sessionMode, sessionQueue]);

  useEffect(() => {
    if (questionUid && questionUid.toLowerCase().startsWith("pp:")) {
      const canonicalUid = normalizeBranchQuestionUid(questionUid);
      if (canonicalUid && canonicalUid !== questionUid) {
        navigate(`${buildSolvePath(canonicalUid)}${location.search}`, { replace: true });
      }
    }
  }, [location.search, navigate, questionUid]);

  useEffect(() => {
    const pendingMissedUids = questionUid ? consumeMockMissedReviewQueue(questionUid) : null;
    if (Array.isArray(pendingMissedUids) && pendingMissedUids.length > 0 && typeof startReviewSession === "function") {
      missedReviewUidsRef.current = pendingMissedUids;
      const seedQuestions = pendingMissedUids.map((uid) => (
        (typeof getQuestionById === "function" ? getQuestionById(uid) : null) || { question_uid: uid }
      ));
      startReviewSession(seedQuestions, questionUid);
      return;
    }

    if (Array.isArray(missedReviewUidsRef.current) && missedReviewUidsRef.current.includes(questionUid)) {
      if (sessionContainsQuestion) {
        setCurrentQuestionUid(questionUid);
      }
      return;
    }
    missedReviewUidsRef.current = null;

    if (!isInitialized || !indexedQuestion) {
      return;
    }

    // 1. If we already have an active session in memory containing this question
    if (sessionContainsQuestion) {
      lastSessionAttemptRef.current = "";
      // If we have an explore context and this question exists in the filtered pool,
      // verify the session pool size matches the filtered pool before keeping it.
      if (hasExploreContext && questionExistsInFilteredPool) {
        const poolMatchesSession = sourceQuestionUids.length === activeFilteredQuestions.length;
        if (poolMatchesSession) {
          setCurrentQuestionUid(sessionQuestionUid);
          return;
        }
      } else {
        setCurrentQuestionUid(sessionQuestionUid);
        return;
      }
    }

    const isShuffle = readPracticeShuffleEnabled();
    const targetUidForSession = indexedQuestion.question_uid || sessionQuestionUid;

    // 2. Filtered context from Explore page (e.g. ?subjects=algorithms)
    if (hasExploreContext && questionExistsInFilteredPool) {
      const attemptKey = `explore|${targetUidForSession}|${activeFilteredQuestions.length}|${isShuffle ? "random" : "ordered"}`;
      if (lastSessionAttemptRef.current === attemptKey) {
        return;
      }
      lastSessionAttemptRef.current = attemptKey;
      if (isShuffle) {
        startRandomSession(activeFilteredQuestions, targetUidForSession);
      } else {
        startOrderedSession(activeFilteredQuestions, targetUidForSession);
      }
      return;
    }

    // 3. Standalone direct question URL (no explore search parameters)
    const track = getQuestionTrack(indexedQuestion);
    const isBranchQuestion = ["ec", "ee", "me", "ce"].includes(track);
    const activeService = indexedQuestion._isGaOverlay
      ? null
      : isUgcnetQuestion(indexedQuestion)
        ? UgcnetQuestionService
        : isIsroQuestion(indexedQuestion)
          ? IsroQuestionService
        : isDaQuestion(indexedQuestion)
          ? DaQuestionService
          : isAptitudeQuestion
            ? AptitudeQuestionService
            : isBranchQuestion
              ? BranchQuestionService
              : questionService;

    const paperQuestions = typeof activeService?.getQuestionsByYearSet === "function"
      && (indexedQuestion.yearSetKey || indexedQuestion.exam?.year)
      ? activeService.getQuestionsByYearSet(indexedQuestion.yearSetKey || indexedQuestion.exam?.year)
      : [];

    const containsTargetQuestion = (pool) => Array.isArray(pool) && pool.some((q) => (
      q?.question_uid === targetUidForSession
      || q?.question_uid === questionUid
      || (Array.isArray(q?.alias_uids) && q.alias_uids.includes(questionUid))
    ));

    const seedQuestions = paperQuestions.length > 1 && containsTargetQuestion(paperQuestions)
      ? paperQuestions
      : !hasExploreContext && activeFilteredQuestions.length > 1 && containsTargetQuestion(activeFilteredQuestions)
        ? activeFilteredQuestions
        : [indexedQuestion];

    const attemptKey = `standalone|${targetUidForSession}|${seedQuestions.length}|${isShuffle ? "random" : "ordered"}`;
    if (lastSessionAttemptRef.current === attemptKey) {
      return;
    }
    lastSessionAttemptRef.current = attemptKey;

    if (isShuffle && typeof startRandomSession === "function") {
      startRandomSession(seedQuestions, targetUidForSession);
    } else {
      startOrderedSession(seedQuestions, targetUidForSession);
    }
  }, [
    activeFilteredQuestions,
    getQuestionById,
    hasExploreContext,
    indexedQuestion,
    isAptitudeQuestion,
    isInitialized,
    questionExistsInFilteredPool,
    questionService,
    questionUid,
    sessionContainsQuestion,
    sessionMode,
    sessionQuestionUid,
    sessionQueue,
    setCurrentQuestionUid,
    sourceQuestionUids.length,
    startOrderedSession,
    startRandomSession,
    startReviewSession,
  ]);

  useEffect(() => {
    const isPendingMissed = Array.isArray(missedReviewUidsRef.current) && missedReviewUidsRef.current.includes(questionUid);
    if (!indexedQuestion && resolvedQuestion && !sessionContainsQuestion && !isPendingMissed && typeof startOrderedSession === "function") {
      const resolvedUid = resolvedQuestion.question_uid || sessionQuestionUid || questionUid;
      const attemptKey = `resolved|${resolvedUid}`;
      if (lastSessionAttemptRef.current === attemptKey) {
        return;
      }
      lastSessionAttemptRef.current = attemptKey;
      startOrderedSession([resolvedQuestion], resolvedUid);
    }
  }, [indexedQuestion, resolvedQuestion, sessionContainsQuestion, startOrderedSession, questionUid, sessionQuestionUid]);

  useEffect(() => {
    if (!questionUid) {
      setResolvedQuestion(null);
      setQuestionDetailError("");
      setIsQuestionDetailLoading(false);
      return;
    }

    if (!indexedQuestion) {
      let active = true;
      setResolvedQuestion(null);
      setQuestionDetailError("");
      setIsQuestionDetailLoading(true);

      const loadStandaloneQuestion = async () => {
        try {
          const isGaCapableUid = /^(?:pp:)?(?:ec|ee|me|ce):\d+:ga:/i.test(questionUid)
            || /^pp:(?:ec|ee|me|ce):\d+:q(?:5[6-9]|6[0-5])\b/i.test(questionUid)
            || /^da:\d+:main:q(?:[1-9]|10)$/i.test(questionUid)
            || /^go:/i.test(questionUid);

          if (isGaCapableUid) {
            try {
              const { GaOverlayService } = await import("../services/GaOverlayService");
              await GaOverlayService.init();
              const gaEntry = GaOverlayService.getQuestionByUid(questionUid);
              if (gaEntry) {
                const gaDetail = await GaOverlayService.ensureQuestionDetail(questionUid);
                if (gaDetail && active) {
                  setResolvedQuestion(gaDetail);
                  setQuestionDetailError("");
                  setIsQuestionDetailLoading(false);
                  return;
                }
              }
            } catch {
              // Fall through to enrolled branch / service shard resolution
            }
          }

          const branchMatch = questionUid.match(/^(?:pp:)?([a-z]+):(\d+):(?:(ga):)?q(\d+)(?:-s(\d+))?/i);
          if (branchMatch) {
            const [, branch, year, isGa, qNum, set = "1"] = branchMatch;
            const track = branch.toLowerCase();
            if (["ec", "ee", "me", "ce"].includes(track)) {
              const shardKey = `${track}-${year}-s${set}`;
              const records = await BranchQuestionService.loadDetailShard(shardKey);
              const canonicalUid = normalizeBranchQuestionUid(questionUid);
              const raw = records?.[canonicalUid] || records?.[questionUid] || Object.values(records || {}).find(
                (r) => r.question_uid === canonicalUid || r.question_uid === questionUid || r.legacy_uid === questionUid
              );
              if (raw && active) {
                const questionItem = {
                  ...raw,
                  uid: raw.question_uid || canonicalUid,
                  id: raw.question_uid || canonicalUid,
                  question_uid: raw.question_uid || canonicalUid,
                  track,
                  subject: raw.taxonomy?.primary?.subjectLabel || raw.subject || "Core Engineering",
                  subjectSlug: raw.taxonomy?.primary?.subjectSlug || raw.subjectSlug,
                  subjectLabel: raw.taxonomy?.primary?.subjectLabel || raw.subjectLabel,
                  yearSetKey: shardKey,
                  yearSetIdentity: `${track}:${year}:set-${set}`,
                  yearSetLabel: `GATE ${track.toUpperCase()} ${year} Set ${set}`,
                  exam: {
                    paper: track.toUpperCase(),
                    track,
                    year: Number(year),
                    set: Number(set),
                    label: `GATE ${track.toUpperCase()} ${year}`,
                    exam_uid: raw.exam_uid || raw.question_uid || canonicalUid,
                  },
                };
                setResolvedQuestion(questionItem);
                setQuestionDetailError("");
                setIsQuestionDetailLoading(false);
                return;
              }
            }
          }

          if (isDaQuestion({ question_uid: questionUid }) || questionUid.startsWith("da:") || questionUid.startsWith("go:")) {
            const daDetail = await DaQuestionService.ensureQuestionDetail({ question_uid: questionUid });
            if (daDetail && active) {
              setResolvedQuestion(daDetail);
              setQuestionDetailError("");
              setIsQuestionDetailLoading(false);
              return;
            }
          }

          if (isUgcnetQuestion({ question_uid: questionUid }) || questionUid.startsWith("ugcnet:")) {
            const ugcnetDetail = await UgcnetQuestionService.ensureQuestionDetail({ question_uid: questionUid });
            if (ugcnetDetail && active) {
              setResolvedQuestion(ugcnetDetail);
              setQuestionDetailError("");
              setIsQuestionDetailLoading(false);
              return;
            }
          }

          if (isIsroQuestion({ question_uid: questionUid })) {
            const isroDetail = await IsroQuestionService.ensureQuestionDetail({ question_uid: questionUid });
            if (isroDetail && active) {
              setResolvedQuestion(isroDetail);
              setQuestionDetailError("");
              setIsQuestionDetailLoading(false);
              return;
            }
          }

          if (isAptitudeQuestion || questionUid.startsWith("APT-")) {
            if (!AptitudeQuestionService.loaded && typeof AptitudeQuestionService.init === "function") {
              await AptitudeQuestionService.init();
            }
            const aptDetail = await AptitudeQuestionService.ensureQuestionDetail({ question_uid: questionUid });
            if (aptDetail && active) {
              setResolvedQuestion(aptDetail);
              setQuestionDetailError("");
              setIsQuestionDetailLoading(false);
              return;
            }
          }

          if (active) {
            setResolvedQuestion(null);
            setIsQuestionDetailLoading(false);
          }
        } catch (err) {
          if (active) {
            setResolvedQuestion(null);
            setQuestionDetailError(err?.message || "Failed to load question detail");
            setIsQuestionDetailLoading(false);
          }
        }
      };

      void loadStandaloneQuestion();
      return () => {
        active = false;
      };
    }

    if (indexedQuestion.question && String(indexedQuestion.question).trim()) {
      setResolvedQuestion(indexedQuestion);
      setQuestionDetailError("");
      setIsQuestionDetailLoading(false);
      return;
    }

    let active = true;
    setResolvedQuestion(null);
    setQuestionDetailError("");
    setIsQuestionDetailLoading(true);

    const questionTrack = getQuestionTrack(indexedQuestion);
    const isBranchQuestion = ["ec", "ee", "me", "ce"].includes(questionTrack);
    const detailPromise = indexedQuestion._isGaOverlay
      ? import("../services/GaOverlayService").then(({ GaOverlayService }) => GaOverlayService.ensureQuestionDetail(indexedQuestion))
      : (isUgcnetQuestion(indexedQuestion)
        ? UgcnetQuestionService
        : isIsroQuestion(indexedQuestion)
          ? IsroQuestionService
        : isDaQuestion(indexedQuestion)
          ? DaQuestionService
          : isAptitudeQuestion
            ? AptitudeQuestionService
            : isBranchQuestion
              ? BranchQuestionService
              : questionService).ensureQuestionDetail(indexedQuestion);

    detailPromise
      .then((questionDetail) => {
        if (!active) {
          return;
        }
        setResolvedQuestion(questionDetail || indexedQuestion);
        setQuestionDetailError("");
      })
      .catch((err) => {
        if (!active) {
          return;
        }
        if (isUnavailableQuestionDetailError(err)) {
          setResolvedQuestion(indexedQuestion);
          setQuestionDetailError("");
        } else {
          setResolvedQuestion(null);
          setQuestionDetailError(err?.message || "Failed to load question detail");
        }
      })
      .finally(() => {
        if (active) {
          setIsQuestionDetailLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [indexedQuestion, isAptitudeQuestion, questionDetailRequestNonce, questionService, questionUid]);

  const navigateToQuestion = useCallback((targetQuestionUid) => {
    if (!targetQuestionUid) {
      return;
    }

    const nextPath = buildSolvePath(targetQuestionUid);
    navigate(
      {
        pathname: nextPath,
        search: activeSearch,
      },
      {
        state: location.state,
      }
    );
  }, [activeSearch, location.state, navigate]);

  const handleGoPrevious = useCallback(() => {
    const previous = goToPreviousQuestion(sessionQuestionUid);
    const targetUid = typeof previous === "string" ? previous : previous?.question_uid;
    if (targetUid) {
      navigateToQuestion(targetUid);
    }
  }, [goToPreviousQuestion, navigateToQuestion, sessionQuestionUid]);

  const handleGoNext = useCallback(() => {
    const next = goToNextQuestion(sessionQuestionUid);
    const targetUid = typeof next === "string" ? next : next?.question_uid;
    if (targetUid) {
      navigateToQuestion(targetUid);
    }
  }, [goToNextQuestion, navigateToQuestion, sessionQuestionUid]);

  const handleBackToResults = useCallback(() => {
    // `returnTo` arrives through router state, which is attacker-influenceable
    // if any future caller derives it from a query param or deep link. Only
    // same-origin internal paths are allowed through to `navigate()`.
    const returnTarget = splitInternalRoute(location.state?.returnTo);
    if (returnTarget.pathname) {
      navigate(returnTarget);
      return;
    }
    const parsedPage = parsePageParam(activeSearch);
    navigate(
      {
        pathname: PRACTICE_ROUTE,
        search: activeSearch,
      },
      {
        state: {
          fromQuestionUid: questionUid,
          fromPage: parsedPage,
          preservePage: true,
        },
      }
    );
  }, [activeSearch, location.state?.returnTo, navigate, questionUid]);

  const handleBackHome = useCallback(() => {
    navigate(HOME_ROUTE);
  }, [navigate]);

  const retryCurrentQuestionDetail = useCallback(() => {
    setQuestionDetailRequestNonce((previous) => previous + 1);
  }, []);

  const activeQuestion = resolvedQuestion || indexedQuestion;
  const activeProgressId = activeQuestion ? (typeof getQuestionProgressId === "function" ? getQuestionProgressId(activeQuestion) : activeQuestion.question_uid) : null;
  const isTargetBookmarked = activeProgressId ? isQuestionBookmarked(activeProgressId) : false;

  const handleMobileToggleBookmark = useCallback(() => {
    if (activeQuestion && toggleBookmark) {
      toggleBookmark(activeQuestion);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try { navigator.vibrate(15); } catch (_) {}
      }
    }
  }, [activeQuestion, toggleBookmark]);

  const handleMobileShare = useCallback(async () => {
    const targetUid = activeQuestion?.question_uid || questionUid;
    if (!targetUid) return;

    const solvePath = buildSolvePath(targetUid);
    const url = `${window.location.origin}${solvePath}`;
    const shareTitle = activeQuestion?.title || `GATE Question ${targetUid}`;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: shareTitle,
          text: "Practice this GATE question on GateQA:",
          url,
        });
        return;
      } catch (err) {
        if (err.name === "AbortError") return;
      }
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      void navigator.clipboard.writeText(url);
    }
  }, [activeQuestion?.question_uid, activeQuestion?.title, questionUid]);

  useEffect(() => {
    if (typeof window === "undefined" || !questionUid) {
      return;
    }

    writeLastSession({
      route: `${buildSolvePath(questionUid)}${activeSearch}`,
      label: `Question ${questionUid}`,
      timestamp: Date.now(),
    });
  }, [activeSearch, questionUid]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (shouldIgnorePlainShortcut(event)) {
        return;
      }

      const shortcutKey = getShortcutKey(event);

      if (shortcutKey === "j" || shortcutKey === "ArrowDown") {
        event.preventDefault();
        window.scrollBy({ top: 120, behavior: "smooth" });
        return;
      }

      if (shortcutKey === "k" || shortcutKey === "ArrowUp") {
        event.preventDefault();
        window.scrollBy({ top: -120, behavior: "smooth" });
        return;
      }

      if (shortcutKey === "c") {
        event.preventDefault();
        setIsCalculatorOpen((previous) => !previous);
        return;
      }

      if (shortcutKey === "n" || shortcutKey === "ArrowRight") {
        event.preventDefault();
        if (navigationState.canGoNext) {
          handleGoNext();
        }
        return;
      }

      if (shortcutKey === "p" || shortcutKey === "ArrowLeft") {
        event.preventDefault();
        if (navigationState.canGoPrevious) {
          handleGoPrevious();
        }
        return;
      }

      if (shortcutKey === "Escape" && isCalculatorOpen) {
        event.preventDefault();
        setIsCalculatorOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleGoNext,
    handleGoPrevious,
    isCalculatorOpen,
    navigationState.canGoNext,
    navigationState.canGoPrevious,
  ]);

  const handleQuestionTouchStart = (e) => {
    if (e.touches && e.touches.length === 1) {
      const scrollableParent = e.target.closest(
        'mjx-container, pre, code, table, .overflow-x-auto, [data-scrollable="true"]'
      );
      if (scrollableParent && scrollableParent.scrollWidth > scrollableParent.clientWidth) {
        touchStartRef.current = null;
        return;
      }
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    }
  };

  const handleQuestionTouchEnd = (e) => {
    if (!touchStartRef.current || !e.changedTouches || e.changedTouches.length === 0) {
      return;
    }

    const touchEnd = {
      x: e.changedTouches[0].clientX,
      y: e.changedTouches[0].clientY,
    };

    const action = resolveHorizontalSwipeNavigation({
      startX: touchStartRef.current.x,
      startY: touchStartRef.current.y,
      endX: touchEnd.x,
      endY: touchEnd.y,
      canGoNext: navigationState.canGoNext,
      canGoPrevious: navigationState.canGoPrevious,
    });

    touchStartRef.current = null;

    if (action === "NEXT") {
      handleGoNext();
    } else if (action === "PREVIOUS") {
      handleGoPrevious();
    }
  };

  const navigationSummary = useMemo(() => {
    if (navigationState.mode !== "ordered" && navigationState.mode !== "review") {
      return "Question details";
    }

    const total = Number(navigationState.total ?? navigationState.totalInQueue);
    const index = Number(navigationState.index ?? navigationState.currentIndex);
    if (!Number.isFinite(total) || !Number.isFinite(index) || total <= 0 || index < 0) {
      return "Question details";
    }

    return `Question ${index + 1} of ${total}`;
  }, [navigationState]);

  const navigationContextLabel = useMemo(() => {
    if (navigationState.mode === "review") {
      return "Spaced Revision";
    }
    if (navigationState.mode === "ordered") {
      return "Current filtered queue";
    }

    return "Random session";
  }, [navigationState.mode]);

  const heroMetaChips = useMemo(() => {
    const targetQuestion = resolvedQuestion || indexedQuestion;
    if (!targetQuestion) {
      return null;
    }

    const chips = [];
    const questionProgressId = typeof getQuestionProgressId === "function" ? getQuestionProgressId(targetQuestion) : targetQuestion.question_uid;
    const isSolved = isQuestionSolved(questionProgressId);
    const isBookmarked = isQuestionBookmarked(questionProgressId);

    const yearSetText = targetQuestion.yearSetLabel
      || (isUgcnetQuestion(targetQuestion)
        ? `UGC NET ${targetQuestion.exam?.year || targetQuestion.year || ""}`.trim()
        : isIsroQuestion(targetQuestion)
          ? `ISRO ${targetQuestion.exam?.year || targetQuestion.year || ""}`.trim()
          : targetQuestion.exam?.year
            ? `GATE ${targetQuestion.exam.year}${targetQuestion.exam.set ? ` Set ${targetQuestion.exam.set}` : ""}`
            : targetQuestion.year
              ? `GATE ${targetQuestion.year}`
              : "");

    if (isUgcnetQuestion(targetQuestion)) {
      chips.push(
        <span
          key="ugcnet-cs"
          data-testid="ugcnet-badge"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-teal-400/40 bg-teal-100 dark:bg-teal-950/40 px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-teal-800 dark:text-teal-300"
        >
          UGC NET
        </span>
      );
    }

    if (isIsroQuestion(targetQuestion)) {
      chips.push(
        <span
          key="isro-cs"
          data-testid="isro-badge"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-amber-400/40 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-amber-800 dark:text-amber-300"
        >
          ISRO CS
        </span>
      );
    }

    if (isItQuestion(targetQuestion)) {
      chips.push(
        <span
          key="gate-it"
          data-testid="gate-it-badge"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-cyan-800 dark:text-cyan-300"
        >
          GATE IT
        </span>
      );
    }

    if (yearSetText) {
      chips.push(
        <span
          key="year-set"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-[color:var(--color-text)]"
        >
          {yearSetText}
        </span>
      );
    }

    const otherSourcePapers = getDistinctOtherSourcePapers(targetQuestion);
    if (otherSourcePapers.length > 0) {
      const otherLabels = otherSourcePapers
        .map((sp) => sp?.label || "")
        .filter(Boolean);
      const previewText = otherLabels.length > 0
        ? `Also asked in: ${otherLabels.slice(0, 2).join(", ")}${otherLabels.length > 2 ? ` +${otherLabels.length - 2}` : ""}`
        : `${otherSourcePapers.length} papers`;
      chips.push(
        <span
          key="ga-provenance"
          data-testid="ga-provenance-chip"
          title={otherLabels.join(" • ")}
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-indigo-300/60 dark:border-indigo-700/60 bg-indigo-50/70 dark:bg-indigo-950/40 px-2 py-0.5 text-[11px] sm:text-xs font-medium text-indigo-700 dark:text-indigo-300"
        >
          {previewText}
        </span>
      );
    }

    const typeLabel = getDisplayQuestionTypeLabel(targetQuestion);
    if (typeLabel) {
      const isMta = typeLabel === "MTA";
      chips.push(
        <span
          key="type"
          title={isMta ? MTA_EXPLANATION_TEXT : undefined}
          className={`inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border px-2 py-0.5 text-[11px] sm:text-xs font-semibold ${
            isMta
              ? "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300"
              : "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text)]"
          }`}
        >
          {isMta ? "MTA (Marks To All)" : typeLabel}
        </span>
      );
    }

    const marksValue = targetQuestion.marks
      || targetQuestion.mark
      || targetQuestion.answer_meta?.marks
      || targetQuestion.answer_meta?.mark;

    if (marksValue) {
      chips.push(
        <span
          key="marks"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-[color:var(--color-text)]"
        >
          {marksValue} {Number(marksValue) === 1 ? "Mark" : "Marks"}
        </span>
      );
    }

    const taxonomy = targetQuestion.taxonomy || (typeof QuestionService.resolveQuestionTaxonomy === "function" ? QuestionService.resolveQuestionTaxonomy(targetQuestion) : null);
    const subjectLabel = targetQuestion.subjectLabel || targetQuestion.subject || taxonomy?.primary?.subjectLabel;
    const subjectSlug = targetQuestion.subjectSlug || taxonomy?.primary?.subjectSlug;
    const primarySubtopicLabel = taxonomy?.primary?.subtopicLabel || targetQuestion.subtopics?.[0]?.label;
    const primarySubtopicSlug = taxonomy?.primary?.subtopicSlug || targetQuestion.subtopics?.[0]?.slug;

    if (subjectLabel) {
      const subjectTo = subjectSlug ? `/practice?subjects=${encodeURIComponent(subjectSlug)}` : `/practice`;
      chips.push(
        <Link
          key="subject"
          to={subjectTo}
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-[color:var(--color-text)] hover:border-sky-500/50 hover:bg-sky-500/10 transition-colors"
          title={`Filter by subject: ${subjectLabel}`}
        >
          {subjectLabel}
        </Link>
      );
    }

    if (primarySubtopicLabel && primarySubtopicSlug && subjectSlug) {
      chips.push(
        <span key="subtopic-separator" className="text-[color:var(--color-text-muted)] text-[11px] select-none" aria-hidden="true">
          ›
        </span>
      );
      chips.push(
        <Link
          key="primary-subtopic"
          to={`/practice?subjects=${encodeURIComponent(subjectSlug)}&subtopics=${encodeURIComponent(primarySubtopicSlug)}`}
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-[color:var(--color-text)] hover:border-sky-500/50 hover:bg-sky-500/10 transition-colors"
          title={`Filter by subtopic: ${primarySubtopicLabel}`}
        >
          {primarySubtopicLabel}
        </Link>
      );
    }

    if (Array.isArray(taxonomy?.secondary)) {
      taxonomy.secondary.forEach((sec, idx) => {
        if (!sec || !sec.subjectSlug) return;
        const secLabel = sec.subtopicLabel
          ? `${sec.subjectLabel || sec.subjectSlug}: ${sec.subtopicLabel}`
          : (sec.subjectLabel || sec.subjectSlug);
        const params = new URLSearchParams();
        params.set("subjects", sec.subjectSlug);
        if (sec.subtopicSlug) {
          params.set("subtopics", sec.subtopicSlug);
        }
        chips.push(
          <Link
            key={`secondary-path-${idx}`}
            to={`/practice?${params.toString()}`}
            className="inline-flex min-h-[24px] sm:min-h-[26px] items-center gap-1 rounded-md border border-dashed border-indigo-400/60 dark:border-indigo-500/50 bg-indigo-50/70 dark:bg-indigo-950/30 px-2 py-0.5 text-[11px] sm:text-xs font-medium text-indigo-900 dark:text-indigo-300 hover:border-indigo-500 hover:bg-indigo-100/80 transition-colors"
            title={`Additional learning path: ${sec.subjectLabel || sec.subjectSlug}${sec.subtopicLabel ? ` › ${sec.subtopicLabel}` : ""}`}
            aria-label={`Additional learning path: ${secLabel}`}
          >
            <span className="text-[9px] uppercase font-bold tracking-wider text-indigo-600 dark:text-indigo-400">Also:</span>
            <span>{secLabel}</span>
          </Link>
        );
      });
    }

    if (isSolved) {
      chips.push(
        <span
          key="solved"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center gap-1 rounded-md border border-[color:var(--color-success-border)] bg-[color:var(--color-success-soft)] px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-[color:var(--color-success-text)]"
        >
          <FaCheckCircle className="text-[color:var(--color-success-text)] text-[10px]" />
          Solved
        </span>
      );
    }

    if (isBookmarked) {
      chips.push(
        <span
          key="bookmarked"
          className="inline-flex min-h-[24px] sm:min-h-[26px] items-center gap-1 rounded-md border border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-[color:var(--color-warning-text)]"
        >
          <FaStar className="text-[color:var(--color-warning-text)] text-[10px]" />
          Bookmarked
        </span>
      );
    }

    return chips;
  }, [getQuestionProgressId, indexedQuestion, isQuestionBookmarked, isQuestionSolved, resolvedQuestion]);

  const isIsroTargetQuestion = isIsroQuestion(resolvedQuestion || indexedQuestion);
  const isUgcnetTargetQuestion = isUgcnetQuestion(resolvedQuestion || indexedQuestion);
  const questionSubjectLabel = resolvedQuestion?.subjectLabel || resolvedQuestion?.subject || indexedQuestion?.subjectLabel || indexedQuestion?.subject || "Computer Science";
  const questionYearLabel = resolvedQuestion?.yearSetLabel
    || (isUgcnetTargetQuestion ? `UGC NET ${resolvedQuestion?.year || indexedQuestion?.year || ""}`.trim() : isIsroTargetQuestion ? `ISRO ${resolvedQuestion?.year || indexedQuestion?.year || ""}`.trim() : resolvedQuestion?.year ? `GATE ${resolvedQuestion.year}` : "")
    || indexedQuestion?.yearSetLabel
    || (isUgcnetTargetQuestion ? `UGC NET ${indexedQuestion?.year || ""}`.trim() : isIsroTargetQuestion ? `ISRO ${indexedQuestion?.year || ""}`.trim() : indexedQuestion?.year ? `GATE ${indexedQuestion.year}` : "")
    || (isUgcnetTargetQuestion ? "UGC NET CSE" : isIsroTargetQuestion ? "ISRO CS" : "GATE CSE");
  const examStreamLabel = isUgcnetTargetQuestion ? "UGC NET Practice" : isIsroTargetQuestion ? "ISRO Practice" : "GATE Practice";

  return (
    <MathRuntimeProvider>
      <SEOHead
        title={resolvedQuestion?.title
          ? `${resolvedQuestion.title} — ${questionSubjectLabel} — ${examStreamLabel} | GateQA`
          : indexedQuestion?.title
          ? `${indexedQuestion.title} — ${examStreamLabel} | GateQA`
          : `Question ${questionUid} — ${examStreamLabel} | GateQA`}
        description={resolvedQuestion?.question
          ? String(resolvedQuestion.question).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)
          : isUgcnetTargetQuestion
          ? "Practice UGC NET CSE previous year questions with detailed solutions on GateQA."
          : isIsroTargetQuestion
          ? "Practice ISRO CS previous year questions with detailed solutions on GateQA."
          : "Practice GATE CS previous year questions with detailed solutions on GateQA."}
        path={buildSolvePath(questionUid)}
        schemaOrg={resolvedQuestion ? [
          buildBreadcrumbSchema([
            { name: "Home", url: "https://gateqa.in/" },
            { name: questionSubjectLabel, url: `https://gateqa.in/practice?subjects=${encodeURIComponent(resolvedQuestion.subjectSlug)}` },
            { name: resolvedQuestion.title || questionUid, url: `https://gateqa.in${buildSolvePath(questionUid)}` },
          ]),
          buildQAPageSchema({
            questionName: `${questionYearLabel} ${questionSubjectLabel} — ${resolvedQuestion.title || questionUid}`,
            questionText: String(resolvedQuestion.question || "GATE CS Question").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500),
            answerText: resolvedQuestion.answer_meta?.answer
              ? `Correct answer: Option ${resolvedQuestion.answer_meta.answer}`
              : "",
            url: `https://gateqa.in${buildSolvePath(questionUid)}`,
          })
        ] : []}
      />
      <PageShell
        showHeader={false}
        showFooter={false}
        showMobileBottomNav={false}
        fluid={true}
        contentClassName="pb-24 sm:pb-28 md:pb-6"
        onResume={hasResumeRoute ? onResumePractice : null}
        resumeLabel="Continue"
      >
        <section className="space-y-3 sm:space-y-4">
          <header className="rounded-xl sm:rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-2 sm:px-4 sm:py-2.5 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 sm:gap-y-2">
              {/* Navigation breadcrumb */}
              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleBackHome}
                  className="inline-flex h-8 sm:h-9 items-center gap-1.5 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 sm:px-2.5 py-1 text-xs sm:text-sm font-semibold text-[color:var(--color-text-muted)] transition hover:text-[color:var(--color-text)] hover:bg-[color:var(--color-surface)] focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
                  aria-label="Back to Home"
                  title="Home"
                >
                  <FiHome className="text-xs sm:text-sm shrink-0" />
                  <span>Home</span>
                </button>
                <span className="text-[color:var(--color-text-muted)]/60 text-xs sm:text-sm select-none" aria-hidden="true">/</span>
                <button
                  type="button"
                  onClick={handleBackToResults}
                  aria-label="Back to Results"
                  title="Back to Results"
                  className="inline-flex h-8 sm:h-9 items-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 sm:px-2.5 py-1 text-xs sm:text-sm font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface)] focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
                >
                  <span>Filter</span>
                </button>
                <span className="hidden sm:inline text-[color:var(--color-text-muted)]/60 text-xs sm:text-sm select-none" aria-hidden="true">/</span>
              </nav>

              {/* Utility controls on the right (floats right on Row 1) */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 order-2 sm:order-3 ml-auto">
                <div className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 sm:px-2.5 sm:py-1 text-right">
                  <div className="flex items-center gap-1.5">
                    <p className="hidden md:block text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--color-text-muted)]">{navigationContextLabel}</p>
                    <p className="text-[11px] sm:text-xs font-semibold text-[color:var(--color-text)]">
                      {navigationSummary}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  onClick={toggleTheme}
                  aria-label={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
                  aria-checked={isDarkMode}
                  title={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
                  className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text)] shadow-xs transition hover:bg-[color:var(--color-surface)] focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
                >
                  {isDarkMode ? (
                    <FiSun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  ) : (
                    <FiMoon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                  )}
                </button>
                <div className="hidden md:inline-flex">
                  <CalculatorButton
                    ref={calculatorButtonRef}
                    onClick={() => setIsCalculatorOpen((previous) => !previous)}
                    isOpen={isCalculatorOpen}
                  />
                </div>
              </div>

              {/* Title: On desktop, sits in the center (order-2); on mobile, wraps full-width (order-3) */}
              <div className="w-full sm:w-auto sm:flex-1 sm:order-2 min-w-0 order-3 sm:pl-1 sm:pr-2">
                <h1 className="text-sm sm:text-base lg:text-lg font-bold text-[color:var(--color-text)] truncate leading-tight">
                  {resolvedQuestion?.title || indexedQuestion?.title || "Loading question"}
                </h1>
              </div>
            </div>

            {/* Meta Badges & Chips: Compact row with subtle top divider */}
            <div className="mt-1.5 sm:mt-2 pt-1.5 sm:pt-2 border-t border-[color:var(--color-border)]/60 flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400 bg-sky-500/10">
                Solve
              </span>
              {heroMetaChips}
            </div>
          </header>

          <CalculatorWidget
            isOpen={isCalculatorOpen}
            onClose={() => setIsCalculatorOpen(false)}
            anchorRef={calculatorButtonRef}
          />

          {showExhaustionBanner ? (
            <div
              className="animate-exhaustion-banner flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-sky-200 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/70 px-4 py-3 text-sm text-sky-900 dark:text-sky-200 shadow-[var(--shadow-soft)]"
              role="status"
              aria-live="polite"
            >
              <span>
                You&apos;ve reached the end of this random session. A fresh shuffle is ready.
              </span>
              <button
                type="button"
                onClick={dismissExhaustionBanner}
                className="rounded-lg px-2 py-1 font-semibold text-sky-700 dark:text-sky-300 transition hover:bg-sky-100 dark:hover:bg-sky-900"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-[var(--radius-card)] border border-rose-200 bg-rose-50 p-6 text-center shadow-[var(--shadow-soft)]">
              <p className="text-sm font-medium text-rose-800">{error}</p>
              <button
                type="button"
                onClick={() => loadQuestions()}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-800"
              >
                Retry
              </button>
            </div>
          ) : (loading && !isInitialized) || (isAptitudeQuestion && aptitudeEnabled && aptitudeLoading && !indexedQuestion) ? (
            <div className="flex min-h-[240px] sm:min-h-[320px] items-center justify-center py-6 sm:py-10">
              <LoadingState
                label="Loading Solve page..."
                size="lg"
                textClassName="text-xs sm:text-sm font-medium text-[color:var(--color-text-muted)]"
              />
            </div>
          ) : !indexedQuestion && !resolvedQuestion && !isQuestionDetailLoading ? (
            <div className="rounded-[var(--radius-card)] border border-dashed border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-6 sm:p-10 text-center shadow-[var(--shadow-soft)]">
              <h2 className="text-xl font-semibold text-[color:var(--color-text)]">Question not found.</h2>
              <p className="mt-2 text-sm text-[color:var(--color-text-muted)]">
                This question UID is not available in the current index. Try going back to Explore and opening another result.
              </p>
            </div>
          ) : questionDetailError ? (
            <div className="rounded-[var(--radius-card)] border border-rose-200 bg-rose-50 p-6 text-center shadow-[var(--shadow-soft)]">
              <p className="text-sm font-medium text-rose-800">{questionDetailError}</p>
              <button
                type="button"
                onClick={retryCurrentQuestionDetail}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-800"
              >
                Retry question
              </button>
            </div>
          ) : isQuestionDetailLoading || !resolvedQuestion ? (
            <div className="flex min-h-[240px] sm:min-h-[320px] items-center justify-center py-6 sm:py-10">
              <LoadingState
                label="Loading question detail..."
                size="lg"
                textClassName="text-xs sm:text-sm font-medium text-[color:var(--color-text-muted)]"
              />
            </div>
          ) : (
            <div
              onTouchStart={handleQuestionTouchStart}
              onTouchEnd={handleQuestionTouchEnd}
              key={resolvedQuestion.question_uid}
              className="animate-question-transition"
            >
              <Question
                question={resolvedQuestion}
                onNextQuestion={handleGoNext}
                onPreviousQuestion={handleGoPrevious}
                canGoPrevious={navigationState.canGoPrevious}
                canGoNext={navigationState.canGoNext}
              />
            </div>
          )}
        </section>

        {resolvedQuestion ? (
          <MobileSolveActionBar
            canGoPrevious={navigationState.canGoPrevious}
            canGoNext={navigationState.canGoNext}
            onPrevious={handleGoPrevious}
            onNext={handleGoNext}
            isBookmarked={isTargetBookmarked}
            onToggleBookmark={handleMobileToggleBookmark}
            onToggleCalculator={() => setIsCalculatorOpen((prev) => !prev)}
            isCalculatorOpen={isCalculatorOpen}
            onShare={handleMobileShare}
            navigationSummary={navigationSummary}
          />
        ) : null}
      </PageShell>
    </MathRuntimeProvider>
  );
};

export default SolvePage;
