import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FaFilter, FaPlay, FaRandom, FaSortAmountDown } from "react-icons/fa";
import { FiHome, FiMoon, FiSun } from "react-icons/fi";
import { useLocation, useNavigate } from "react-router-dom";

import PageShell from "../components/Layout/PageShell";
import SEOHead from "../components/SEO/SEOHead";
import FilterModal from "../components/Filters/FilterModal";
import FilterSidebar from "../components/Filters/FilterSidebar";
import ActiveFilterChips from "../components/Filters/ActiveFilterChips";
import QuestionSearchInput from "../components/Filters/QuestionSearchInput";
import LoadingState from "../components/Loaders/LoadingState";
import QuestionPickerList from "../components/Practice/QuestionPickerList";
import PaginationControls from "../components/Practice/PaginationControls";
import { useFilterActions, useFilterState } from "../contexts/FilterContext";
import { useSession } from "../contexts/SessionContext";
import { trackEvent } from "../utils/analytics";
import { getShortcutKey, shouldIgnorePlainShortcut } from "../utils/keyboardShortcuts";
import { writeLastSession } from "../utils/lastSession";
import { buildSolvePath, parsePageParam, HOME_ROUTE, PRACTICE_ROUTE, writePageParam } from "../utils/routes";
import {
  usePracticeShuffleEnabled,
  usePracticeApplyFiltersEnabled,
} from "../utils/practicePreference";
import { useTheme } from "../utils/theme";

const PAGE_SIZE = 25;

const ExplorePage = ({
  loading,
  error,
  loadQuestions,
  hasResumeRoute,
  onResumePractice,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const filterChangeRef = useRef(null);
  const pullStartRef = useRef(null);
  const pullActiveRef = useRef(false);
  const { isDarkMode, toggleTheme } = useTheme();

  const handleBackHome = useCallback(() => {
    navigate(HOME_ROUTE);
  }, [navigate]);

  const {
    filteredQuestions,
    practiceFilteredQuestions,
    filters,
    isInitialized,
    structuredTags,
    practiceStructuredTags,
    totalQuestions,
    practiceTotalQuestions,
    allQuestions,
    practiceQuestions,
    gaOverlayEnabled,
    gaOverlayError,
  } = useFilterState();
  const { isQuestionSolved, isQuestionBookmarked, clearFilters, retryGaOverlay } = useFilterActions();
  const activeFilteredQuestions = practiceFilteredQuestions ?? filteredQuestions;
  const activeAllQuestions = practiceQuestions ?? allQuestions;
  const activeStructuredTags = practiceStructuredTags ?? structuredTags;
  const activeTotalQuestions = practiceTotalQuestions ?? totalQuestions;
  const { startRandomSession, startOrderedSession } = useSession();

  const [shufflePractice, setShufflePractice] = usePracticeShuffleEnabled();
  const [applyFiltersToPractice, setApplyFiltersToPractice] = usePracticeApplyFiltersEnabled();

  const totalPages = Math.max(1, Math.ceil(activeFilteredQuestions.length / PAGE_SIZE));
  const requestedPage = parsePageParam(location.search, 1);
  const currentPage = Math.min(requestedPage, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pagedQuestions = useMemo(
    () => activeFilteredQuestions.slice(startIndex, startIndex + PAGE_SIZE),
    [activeFilteredQuestions, startIndex]
  );

  useEffect(() => {
    if (requestedPage !== currentPage) {
      navigate(
        {
          pathname: PRACTICE_ROUTE,
          search: writePageParam(location.search, currentPage),
        },
        { replace: true }
      );
    }
  }, [currentPage, location.search, navigate, requestedPage]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [currentPage]);

  useEffect(() => {
    if (!isInitialized) {
      return;
    }

    const nextSnapshot = JSON.stringify(filters);
    if (filterChangeRef.current === null) {
      filterChangeRef.current = nextSnapshot;
      return;
    }

    if (filterChangeRef.current === nextSnapshot) {
      return;
    }

    filterChangeRef.current = nextSnapshot;
    trackEvent("filter_apply", { source: "explore" });

    const nextSearch = writePageParam(location.search, 1);
    if (nextSearch !== location.search) {
      navigate(
        {
          pathname: PRACTICE_ROUTE,
          search: nextSearch,
        },
        { replace: true }
      );
    }
  }, [filters, isInitialized, location.search, navigate]);

  useEffect(() => {
    writeLastSession({
      route: `${PRACTICE_ROUTE}${location.search}`,
      exploreSearch: location.search || "",
      resultPage: currentPage,
      mode: "ordered",
    });
  }, [currentPage, location.search]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const isInteractiveTarget = (target) => (
      target instanceof Element && Boolean(target.closest("button, a, input, textarea, select, label"))
    );

    const handleTouchStart = (event) => {
      if (window.innerWidth >= 768 || isMobileFilterOpen || isPullRefreshing || window.scrollY > 0) {
        pullActiveRef.current = false;
        pullStartRef.current = null;
        return;
      }

      if (isInteractiveTarget(event.target)) {
        pullActiveRef.current = false;
        pullStartRef.current = null;
        return;
      }

      const touch = event.touches?.[0];
      if (!touch) {
        return;
      }

      pullStartRef.current = touch.clientY;
      pullActiveRef.current = true;
    };

    const handleTouchMove = (event) => {
      if (!pullActiveRef.current || pullStartRef.current == null || window.scrollY > 0) {
        return;
      }

      const touch = event.touches?.[0];
      if (!touch) {
        return;
      }

      const nextDistance = Math.max(0, touch.clientY - pullStartRef.current);
      setPullDistance(Math.min(nextDistance, 96));
    };

    const handleTouchEnd = () => {
      const shouldRefresh = pullActiveRef.current && pullDistance >= 72 && !isPullRefreshing;
      pullActiveRef.current = false;
      pullStartRef.current = null;
      setPullDistance(0);

      if (!shouldRefresh) {
        return;
      }

      setIsPullRefreshing(true);
      trackEvent("pull_to_refresh", { source: "explore" });
      if (typeof loadQuestions === "function") {
        Promise.resolve(loadQuestions())
          .catch(() => {})
          .finally(() => {
            setIsPullRefreshing(false);
          });
      } else {
        setIsPullRefreshing(false);
      }
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
    };
  }, [isMobileFilterOpen, isPullRefreshing, loadQuestions, pullDistance]);

  const handleOpenFilters = useCallback(() => {
    trackEvent("filter_open", { source: "explore" });
    setIsMobileFilterOpen(true);
  }, []);

  useEffect(() => {
    if (!location.state?.openFilters) {
      return;
    }

    trackEvent("filter_open", { source: "drawer" });
    setIsMobileFilterOpen(true);
    navigate(
      {
        pathname: PRACTICE_ROUTE,
        search: location.search,
      },
      { replace: true, state: null }
    );
  }, [location.search, location.state, navigate]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const handleKeyDown = (event) => {
      if (shouldIgnorePlainShortcut(event)) {
        return;
      }

      const shortcutKey = getShortcutKey(event);
      if (shortcutKey === "/") {
        event.preventDefault();
        document.getElementById("explore-search")?.focus();
        return;
      }

      if (shortcutKey === "f") {
        event.preventDefault();
        handleOpenFilters();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleOpenFilters]);

  const handleOpenQuestion = useCallback((question) => {
    const pool = applyFiltersToPractice ? activeFilteredQuestions : (activeAllQuestions.length > 0 ? activeAllQuestions : activeFilteredQuestions);
    const sessionMode = shufflePractice ? "random" : "ordered";
    if (sessionMode === "random") {
      startRandomSession(pool, question.question_uid);
    } else {
      startOrderedSession(pool, question.question_uid);
    }
    trackEvent("result_open", { question_uid: question.question_uid, source: "explore", mode: sessionMode });
    writeLastSession({
      route: `${buildSolvePath(question.question_uid)}${location.search || ""}`,
      exploreSearch: location.search || "",
      resultPage: currentPage,
      questionUid: question.question_uid,
      mode: sessionMode,
    });
    navigate({
      pathname: buildSolvePath(question.question_uid),
      search: location.search,
    });
  }, [
    applyFiltersToPractice,
    activeAllQuestions,
    currentPage,
    activeFilteredQuestions,
    location.search,
    navigate,
    shufflePractice,
    startOrderedSession,
    startRandomSession,
  ]);

  const resultSummary = useMemo(() => {
    if (!isInitialized) {
      return "Preparing question bank...";
    }
    if (activeFilteredQuestions.length === 0) {
      return "No questions match the current filters.";
    }
    const rangeStart = startIndex + 1;
    const rangeEnd = Math.min(startIndex + PAGE_SIZE, activeFilteredQuestions.length);
    return `Showing ${rangeStart}-${rangeEnd} of ${activeFilteredQuestions.length} · ${activeTotalQuestions} total questions`;
  }, [activeFilteredQuestions.length, activeTotalQuestions, isInitialized, startIndex]);

  const mobileResultSummary = useMemo(() => {
    if (!isInitialized) {
      return "Loading...";
    }
    if (activeFilteredQuestions.length === 0) {
      return "0 matches";
    }
    const rangeStart = (startIndex + 1).toLocaleString();
    const rangeEnd = Math.min(startIndex + PAGE_SIZE, activeFilteredQuestions.length).toLocaleString();
    const filteredCount = activeFilteredQuestions.length.toLocaleString();
    if (activeFilteredQuestions.length === activeTotalQuestions) {
      return `${rangeStart}–${rangeEnd} of ${filteredCount}`;
    }
    return `${rangeStart}–${rangeEnd} of ${filteredCount} (${activeTotalQuestions.toLocaleString()} total)`;
  }, [activeFilteredQuestions.length, activeTotalQuestions, isInitialized, startIndex]);

  const activeFilterCount = useMemo(() => {
    const selectedTypes = Array.isArray(filters.selectedTypes) ? filters.selectedTypes : [];
    const availableTypes = Array.isArray(activeStructuredTags?.questionTypes) && activeStructuredTags.questionTypes.length > 0
      ? activeStructuredTags.questionTypes
      : ["MCQ", "MSQ", "NAT"];
    const hideYearFilters = Boolean(activeStructuredTags?.hideYearFilters);
    const hasSearchQuery = String(filters.searchQuery || "").trim() !== "";
    const hasYearRange = Array.isArray(filters.yearRange)
      && filters.yearRange.length === 2
      && (
        Number(filters.yearRange[0]) !== Number(activeStructuredTags?.minYear)
        || Number(filters.yearRange[1]) !== Number(activeStructuredTags?.maxYear)
      );
    const hasProgressFilter = Boolean(
      filters.hideSolved
      || filters.showOnlySolved
      || filters.showOnlyBookmarked
    );

    return [
      filters.selectedYearSets.length > 0,
      filters.selectedSubjects.length > 0,
      filters.selectedSubtopics.length > 0,
      (filters.selectedGaBranches?.length || 0) > 0,
      selectedTypes.length > 0 && selectedTypes.length < availableTypes.length,
      !hideYearFilters && hasYearRange,
      hasProgressFilter,
      hasSearchQuery,
    ].filter(Boolean).length;
  }, [
    filters.hideSolved,
    filters.searchQuery,
    filters.selectedGaBranches?.length,
    filters.selectedSubtopics.length,
    filters.selectedSubjects.length,
    filters.selectedTypes,
    filters.selectedYearSets.length,
    filters.showOnlyBookmarked,
    filters.showOnlySolved,
    filters.yearRange,
    activeStructuredTags?.hideYearFilters,
    activeStructuredTags?.maxYear,
    activeStructuredTags?.minYear,
    activeStructuredTags?.questionTypes,
  ]);

  // Synchronize: if filters become active while applyFiltersToPractice is OFF,
  // re-enable it automatically so the user doesn't get a confusing empty session.
  useEffect(() => {
    if (activeFilterCount > 0 && !applyFiltersToPractice) {
      setApplyFiltersToPractice(true);
    }
  }, [activeFilterCount, applyFiltersToPractice, setApplyFiltersToPractice]);

  const handleToggleApplyFilters = useCallback(() => {
    setApplyFiltersToPractice((prev) => {
      const nextVal = !prev;
      if (!nextVal) {
        // Turning filters OFF ? clear all active filters so list + pool stay in sync
        clearFilters();
      }
      return nextVal;
    });
  }, [clearFilters, setApplyFiltersToPractice]);

  const quickStartLabel = useMemo(() => {
    if (filters.selectedSubjects.includes("reasoning")) {
      return "Start Reasoning Practice";
    }
    if (activeFilterCount > 0) {
      return shufflePractice ? "Continue Filtered Practice" : "Continue in Order";
    }
    return shufflePractice ? "Start Practice" : "Start in Order";
  }, [activeFilterCount, filters.selectedSubjects, shufflePractice]);

  const mobileQuickStartLabel = useMemo(() => {
    if (filters.selectedSubjects.includes("reasoning")) {
      return "Reasoning";
    }
    if (activeFilterCount > 0) {
      return shufflePractice ? "Practice" : "In Order";
    }
    return shufflePractice ? "Start Practice" : "Start in Order";
  }, [activeFilterCount, filters.selectedSubjects, shufflePractice]);

  const handleStartFilteredPractice = useCallback(() => {
    const pool = applyFiltersToPractice
      ? activeFilteredQuestions
      : (activeAllQuestions.length > 0 ? activeAllQuestions : activeFilteredQuestions);

    if (!pool.length) {
      return;
    }

    const sessionMode = shufflePractice ? "random" : "ordered";
    const firstQuestion = sessionMode === "random"
      ? (startRandomSession(pool) || pool[0])
      : (startOrderedSession(pool) || pool[0]);

    if (!firstQuestion?.question_uid) {
      return;
    }

    trackEvent("filtered_practice_start", {
      source: "explore",
      activeFilterCount,
      question_uid: firstQuestion.question_uid,
      mode: sessionMode,
    });
    writeLastSession({
      route: `${buildSolvePath(firstQuestion.question_uid)}${location.search || ""}`,
      exploreSearch: location.search || "",
      resultPage: currentPage,
      questionUid: firstQuestion.question_uid,
      mode: sessionMode,
    });
    navigate({
      pathname: buildSolvePath(firstQuestion.question_uid),
      search: location.search,
    });
  }, [
    activeFilterCount,
    activeAllQuestions,
    applyFiltersToPractice,
    currentPage,
    activeFilteredQuestions,
    location.search,
    navigate,
    shufflePractice,
    startOrderedSession,
    startRandomSession,
  ]);

  return (
    <PageShell
      showHeader={false}
      showFooter={false}
      fluid={true}
      contentClassName="practice-explore-shell"
      onResume={hasResumeRoute ? onResumePractice : null}
      resumeLabel="Continue"
    >
      <SEOHead
        title="Practice GATE CS Questions — Filter by Subject & Year | GateQA"
        description="Browse and filter 3500+ GATE CS previous year questions by subject, year, subtopic, and question type. Start solving instantly."
        path="/practice"
      />
      <FilterModal
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
      />

      <div className="practice-explore-layout grid min-w-0 gap-6 xl:grid-cols-[360px_minmax(0,1fr)] 2xl:grid-cols-[380px_minmax(0,1fr)]">
        <aside className="hidden xl:block" aria-label="Question filters">
          <div className="sticky top-3 sm:top-5 overflow-hidden rounded-[var(--radius-card)] border border-[color:var(--color-border)] shadow-[var(--shadow-card)]">
            <FilterSidebar className="h-[calc(100dvh-2.5rem)] sm:h-[calc(100dvh-3rem)] border-r-0 bg-[color:var(--color-surface)]" />
          </div>
        </aside>

        <section className="practice-explore-content min-w-0 space-y-2.5 xl:flex xl:h-[calc(100dvh-2.5rem)] sm:xl:h-[calc(100dvh-3rem)] xl:flex-col xl:overflow-hidden">
          {(pullDistance > 0 || isPullRefreshing) ? (
            <div className="sticky top-4 z-20 -mb-2 flex justify-center md:hidden">
              <div className="rounded-full border border-sky-200 bg-sky-50 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-sky-700 shadow-[var(--shadow-soft)]">
                {isPullRefreshing ? "Refreshing..." : pullDistance >= 72 ? "Release to refresh" : "Pull to refresh"}
              </div>
            </div>
          ) : null}

          <header className="practice-explore-panel rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-2 sm:px-4 sm:py-3 sm:shadow-[var(--shadow-soft)]">
            <div className="practice-explore-heading flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div className="order-1 flex flex-1 items-center gap-2 sm:gap-2.5 min-w-0">
                <nav aria-label="Breadcrumb" className="inline-flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleBackHome}
                    className="inline-flex h-9 w-9 sm:w-auto sm:min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] sm:px-3 text-xs sm:text-sm font-semibold text-[color:var(--color-text-muted)] transition-colors duration-150 hover:text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)] focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
                    aria-label="Back to Home"
                    title="Home"
                  >
                    <FiHome className="text-base shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Home</span>
                  </button>
                  <span className="hidden sm:inline text-[color:var(--color-text-muted)]/60 text-xs sm:text-sm select-none" aria-hidden="true">/</span>
                  <span className="hidden sm:inline text-xs sm:text-sm font-semibold text-[color:var(--color-text)] select-none">
                    Filter
                  </span>
                </nav>
                <div className="min-w-0 sm:pl-2.5 sm:border-l sm:border-[color:var(--color-border)]/60">
                  <h1 className="practice-explore-title font-display text-[1.2rem] sm:text-2xl font-normal tracking-tight text-[color:var(--color-text)] leading-none truncate">Explore questions</h1>
                  <p className="practice-result-summary mt-0.5 text-xs sm:text-sm font-medium tabular-nums text-[color:var(--color-text-muted)] leading-tight truncate">
                    <span className="sm:hidden">{mobileResultSummary}</span>
                    <span className="hidden sm:inline">{resultSummary}</span>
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
                className="order-2 sm:order-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] transition-colors duration-150 hover:bg-[color:var(--color-surface-muted)] focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
              >
                {isDarkMode ? (
                  <FiSun className="h-4 w-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <FiMoon className="h-4 w-4 text-[color:var(--color-text-muted)]" aria-hidden="true" />
                )}
              </button>

              <div className="practice-filter-actions order-3 flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
                <button
                  type="button"
                  onClick={handleStartFilteredPractice}
                  disabled={!activeFilteredQuestions.length}
                  aria-label={quickStartLabel}
                  className="inline-flex min-h-[38px] sm:min-h-[36px] flex-1 sm:flex-initial items-center justify-center gap-1.5 sm:gap-2 rounded-lg bg-[color:var(--color-primary)] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white transition-colors duration-150 hover:bg-[color:var(--color-primary-hover)] focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-50 min-w-0"
                >
                  <FaPlay className="text-[10px] sm:text-xs shrink-0" aria-hidden="true" />
                  <span className="truncate hidden sm:inline">{quickStartLabel}</span>
                  <span className="truncate sm:hidden">{mobileQuickStartLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenFilters}
                  aria-keyshortcuts="F"
                  className="practice-filter-trigger inline-flex min-h-[38px] sm:min-h-[36px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-soft)] px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold text-[color:var(--color-primary-text)] transition-colors duration-150 hover:bg-[color:var(--color-primary-soft-hover)] focus:outline-none focus:ring-2 focus:ring-sky-500 xl:hidden min-w-0"
                >
                  <FaFilter className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">Filters</span>
                  <kbd className="hidden sm:inline rounded border border-[color:var(--color-primary-border)] bg-[color:var(--color-surface)] px-1 py-0.5 text-[10px] font-mono leading-none text-[color:var(--color-text-muted)]">F</kbd>
                  <span className="shrink-0 rounded-md bg-[color:var(--color-surface)]/80 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-[color:var(--color-text-muted)]">
                    {activeFilterCount > 0 ? (
                      `${activeFilterCount} active`
                    ) : (
                      <>
                        <span className="sm:hidden">All</span>
                        <span className="hidden sm:inline">All questions</span>
                      </>
                    )}
                  </span>
                </button>
              </div>
            </div>

            {/* ── Search & Practice mode toggle (single row on mobile) ────────────────────── */}
            <div className="practice-mode-and-search mt-2 flex items-center gap-1.5 sm:gap-2.5 sm:border-t sm:border-[color:var(--color-border)]/60 sm:pt-2">
              <div className="practice-mode-toggles hidden sm:flex shrink-0 items-center gap-2">
                <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--color-text-muted)]">
                  Practice mode
                </span>
              </div>

              {/* Search bar filling remaining width */}
              <div className="practice-search-row min-w-0 flex-1 sm:order-3">
                <QuestionSearchInput
                  id="explore-search"
                  label="Search questions"
                  placeholder="Search questions, topics..."
                  ariaKeyShortcuts="/"
                  compact
                  hideLabel
                />
              </div>

              {/* Shuffle toggle inline next to search on mobile */}
              <button
                type="button"
                id="practice-shuffle-toggle"
                aria-pressed={shufflePractice}
                onClick={() => setShufflePractice((v) => !v)}
                className={`inline-flex min-h-[38px] sm:min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-sky-400 sm:order-1 ${
                  shufflePractice
                    ? "border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-soft)] text-[color:var(--color-primary-text)]"
                    : "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)]"
                }`}
                title={shufflePractice ? "Questions are shuffled — click to practice in order" : "Questions are in order — click to shuffle"}
              >
                {shufflePractice ? <FaRandom className="text-[11px] shrink-0" aria-hidden="true" /> : <FaSortAmountDown className="text-[11px] shrink-0" aria-hidden="true" />}
                <span>{shufflePractice ? "Shuffled" : "In Order"}</span>
              </button>

              {/* Vertical divider on desktop */}
              <div className="hidden sm:block sm:order-2 h-4 w-px bg-[color:var(--color-border)]/80 shrink-0" aria-hidden="true" />
            </div>

            {activeFilterCount > 0 && (
              <div className="mt-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  id="practice-apply-filters-toggle"
                  aria-pressed={applyFiltersToPractice}
                  onClick={handleToggleApplyFilters}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-sky-400 ${
                    applyFiltersToPractice
                      ? "border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] text-[color:var(--color-warning-text)]"
                      : "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)]"
                  }`}
                  title={applyFiltersToPractice ? `Practicing ${activeFilteredQuestions.length} filtered questions — click to practice all` : `Practicing all ${activeAllQuestions.length} questions — click to restrict to filters`}
                >
                  <FaFilter className="text-[9px]" aria-hidden="true" />
                  {applyFiltersToPractice ? `Filters applied (${activeFilteredQuestions.length})` : `All questions (${activeAllQuestions.length})`}
                </button>
              </div>
            )}

            <div className="practice-active-chips">
              <ActiveFilterChips />
            </div>
          </header>

          {gaOverlayEnabled && gaOverlayError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 shadow-[var(--shadow-soft)]">
              <span className="font-medium">Could not load Unified GATE General Aptitude ({gaOverlayError}). Showing enrolled branch questions.</span>
              <button
                type="button"
                onClick={retryGaOverlay}
                className="inline-flex min-h-[32px] items-center rounded-lg border border-amber-300 bg-white px-3 py-1 font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                Retry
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
          ) : loading && !isInitialized ? (
            <div className="flex min-h-[320px] items-center justify-center py-10">
              <LoadingState
                label="Loading filter page..."
                size="lg"
                textClassName="text-sm font-medium text-[color:var(--color-text-muted)]"
              />
            </div>
          ) : activeFilteredQuestions.length === 0 ? (
            <div className="rounded-[var(--radius-card)] border border-dashed border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-6 sm:p-10 text-center shadow-[var(--shadow-soft)] space-y-4">
              <div>
                <h2 className="text-xl font-semibold text-[color:var(--color-text)]">No questions match these filters.</h2>
                <p className="mt-2 text-sm text-[color:var(--color-text-muted)]">
                  Try removing one or two filters, broadening the year range, or clearing the search text.
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[color:var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-soft)] transition hover:bg-[color:var(--color-primary-hover)] focus:outline-none focus:ring-2 focus:ring-sky-500 active:scale-95"
                >
                  Reset All Filters
                </button>
              </div>
            </div>
          ) : (
            <>
              <QuestionPickerList
                className="xl:flex-1"
                questions={pagedQuestions}
                pageStartIndex={startIndex}
                isQuestionSolved={isQuestionSolved}
                isQuestionBookmarked={isQuestionBookmarked}
                onOpenQuestion={handleOpenQuestion}
              />

              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={(nextPage) => {
                  navigate({
                    pathname: PRACTICE_ROUTE,
                    search: writePageParam(location.search, nextPage),
                  });
                }}
              />
            </>
          )}
        </section>
      </div>
    </PageShell>
  );
};

export default ExplorePage;
