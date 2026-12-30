import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { AuthProvider } from "./contexts/AuthContext";
import AuthAnnouncementManager from "./components/Auth/AuthAnnouncementManager";
import { HelmetProvider } from "react-helmet-async";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { EDITORIAL_PAGE_ROUTES, LEGACY_BLOG_REDIRECTS } from "./data/editorialRoutes";
import ErrorBoundary from "./components/ErrorBoundary/ErrorBoundary";
import { FilterProvider, useFilterState, useFilterActions } from "./contexts/FilterContext";
import { SessionProvider, useSession } from "./contexts/SessionContext";
import { QuestionService } from "./services/QuestionService";
import { AnswerService } from "./services/AnswerService";
import { QuestionBankManifestService } from "./services/QuestionBankManifestService";
import LoadingState from "./components/Loaders/LoadingState";
import MockCatalogLoaderCard from "./components/Loaders/MockCatalogLoaderCard";
import { pageview, trackEvent } from "./utils/analytics";
import { readLastSession } from "./utils/lastSession";
import {
  buildSolvePath,
  getLegacyRedirectTarget,
  splitInternalRoute,
  GATE_YEAR_ROUTE,
  HOME_ROUTE,
  TRACKER_ROUTE,
  INSIGHTS_ROUTE,
  HIGH_PRIORITY_TOPICS_ROUTE,
  MOCK_HISTORY_ROUTE,
  MOCK_ROUTE,
  PRACTICE_ROUTE,
  SUBJECTS_ROUTE,
  SUPPORT_ROUTE,
  USER_MANUAL_ROUTE,
  BLOG_ROUTE,
  BLOG_ARTICLE_ROUTE,
  PROFILE_ROUTE,
} from "./utils/routes";
import { readBranchPreferences, BRANCH_PREFERENCE_EVENT } from "./utils/branchPreference";
const BranchSelectionWall = lazy(() => import("./components/Branch/BranchSelectionWall"));
import {
  loadExploreRoute,
  loadTrackerRoute,
  loadHighPriorityTopicsRoute,
  loadInsightsRoute,
  loadMockRoute,
  loadSolveRoute,
  loadSubjectLandingRoute,
  loadUserManualRoute,
  loadYearLandingRoute,
} from "./utils/routePreload";
import { MOCK_TEST_MODE_ENABLED } from "./constants/featureFlags";

const ExplorePage = lazy(loadExploreRoute);
const TrackerPage = lazy(loadTrackerRoute);
const InsightsPage = lazy(loadInsightsRoute);
const SolvePage = lazy(loadSolveRoute);
const MockShell = lazy(loadMockRoute);
const UserManualPage = lazy(loadUserManualRoute);
const HighPriorityTopicsPage = lazy(loadHighPriorityTopicsRoute);
const SubjectLandingPage = lazy(loadSubjectLandingRoute);
const YearLandingPage = lazy(loadYearLandingRoute);
const EditorialPage = lazy(() => import("./pages/EditorialPage"));
const BlogListPage = lazy(() => import("./pages/BlogListPage"));
const BlogArticlePage = lazy(() => import("./pages/BlogArticlePage"));
const AboutPage = lazy(() => import("./pages/StaticPages").then(m => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import("./pages/StaticPages").then(m => ({ default: m.ContactPage })));
const PrivacyPage = lazy(() => import("./pages/StaticPages").then(m => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("./pages/StaticPages").then(m => ({ default: m.TermsPage })));
const SupportPage = lazy(() => import("./pages/SupportPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
// HomePage is lazy-loaded to keep the landing entry chunk under the 300 KB budget.
// The HTML splash screen (#app-splash) covers the brief chunk-download gap, so
// the Suspense fallback is intentionally null — no second loader is shown.
const HomePage = lazy(() => import("./pages/HomePage"));

const RouteLoader = ({ label = "Loading..." }) => (
  <div className="flex min-h-[100dvh] w-full items-center justify-center bg-[color:var(--color-bg)] px-4 pb-[env(safe-area-inset-bottom,0)]">
    <LoadingState
      label={label}
      size="lg"
      textClassName="text-xs sm:text-sm font-medium text-[color:var(--color-text-muted)]"
    />
  </div>
);

const ScrollToTop = () => {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname, location.search]);

  return null;
};

// ── Isolated Mock Test Branch ──────────────────────────────────────────────
// Renders outside the practice provider tree so mock test navigation,
// filters, and session state never interfere with practice-mode effects.
const MockBranch = React.memo(({ loadQuestions, questionBankManifest, questionDataRevision }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = new URLSearchParams(location.search);
  const rawStage = String(searchParams.get("stage") || "").trim().toLowerCase();
  const historyId = String(searchParams.get("historyId") || "").trim();
  const stage = rawStage === "exam" ? "exam" : (rawStage === "review" ? "review" : "setup");

  // Load questions (full bank) when entering the mock route
  useEffect(() => {
    void loadQuestions({ fullBank: true });
  }, [loadQuestions]);

  useEffect(() => {
    pageview("Mock");
  }, []);

  const handleExit = useCallback(() => {
    navigate(HOME_ROUTE);
  }, [navigate]);

  const handleStageChange = useCallback((nextStage, nextHistoryId = "") => {
    const cleanHistoryId = String(nextHistoryId || "").trim();
    if (nextStage === "review" && cleanHistoryId) {
      navigate(
        {
          pathname: MOCK_ROUTE,
          search: `?stage=review&historyId=${encodeURIComponent(cleanHistoryId)}`,
        },
        { replace: true }
      );
      return;
    }
    if (nextStage === "setup") {
      const currentParams = new URLSearchParams(location.search);
      const hasCustomPreset = currentParams.get("mode") === "custom"
        || Boolean(currentParams.get("subjects"))
        || Boolean(currentParams.get("subtopics"))
        || Boolean(currentParams.get("solvedFilter"))
        || Boolean(currentParams.get("count"));
      if (hasCustomPreset && currentParams.get("stage") === "setup") {
        return;
      }
    }
    navigate(
      {
        pathname: MOCK_ROUTE,
        search: nextStage === "exam" ? "?stage=exam" : "?stage=setup",
      },
      { replace: true }
    );
  }, [location.search, navigate]);

  if (!MOCK_TEST_MODE_ENABLED) {
    return <Navigate to={HOME_ROUTE} replace />;
  }

  return (
      <FilterProvider
        initialManifest={questionBankManifest}
        questionDataRevision={questionDataRevision}
        initialIncludeDa
        disableGaOverlay
      >
        <ErrorBoundary>
          <Suspense fallback={<MockCatalogLoaderCard />}>
            <MockShell
              onExit={handleExit}
              stage={stage}
              historyId={historyId}
              onStageChange={handleStageChange}
            />
          </Suspense>
        </ErrorBoundary>
      </FilterProvider>
  );
});

// ── Legacy Navigation Handler ──────────────────────────────────────────────
const LegacyNavigationHandler = ({ loadQuestions, resumeRoute = "" }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { allQuestions, practiceQuestions } = useFilterState();
  const { clearFilters } = useFilterActions();
  const { startRandomSession } = useSession();
  const lastHandledKeyRef = useRef("");

  useEffect(() => {
    const redirectTarget = getLegacyRedirectTarget({
      pathname: location.pathname,
      search: location.search,
      mockModeEnabled: MOCK_TEST_MODE_ENABLED,
      resumeRoute,
    });

    if (!redirectTarget) {
      lastHandledKeyRef.current = "";
      return;
    }

    const redirectKey = `${location.pathname}${location.search}`;
    if (lastHandledKeyRef.current === redirectKey) {
      return;
    }
    lastHandledKeyRef.current = redirectKey;

    if (redirectTarget.kind === "random") {
      let active = true;

      (async () => {
        await loadQuestions();
        if (!active) {
          return;
        }

        clearFilters();
        const activePool = practiceQuestions && practiceQuestions.length > 0
          ? practiceQuestions
          : (allQuestions.length > 0 ? allQuestions : QuestionService.questions);
        const firstQuestion = startRandomSession(activePool);
        if (firstQuestion?.question_uid) {
          navigate(
            {
              pathname: buildSolvePath(firstQuestion.question_uid),
              search: "",
            },
            { replace: true }
          );
          return;
        }

        navigate(
          {
            pathname: PRACTICE_ROUTE,
            search: "",
          },
          { replace: true }
        );
      })();

      return () => {
        active = false;
      };
    }

    navigate(
      {
        pathname: redirectTarget.pathname,
        search: redirectTarget.search,
      },
      { replace: true }
    );

    return undefined;
  }, [allQuestions, clearFilters, loadQuestions, location.pathname, location.search, navigate, practiceQuestions, resumeRoute, startRandomSession]);

  return null;
};

// ── Practice Routes (home, explore, solve, mock-history) ───────────────────
const PracticeRoutes = ({
  loading,
  error,
  loadQuestions,
  questionBankManifest,
  manifestLoading,
  manifestError,
  hasPriorProgress,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { allQuestions, practiceQuestions, gaOverlayEnabled } = useFilterState();
  const { clearFilters } = useFilterActions();
  const { startRandomSession } = useSession();
  const lastSession = readLastSession();
  const resumeRoute = typeof lastSession?.route === "string" ? lastSession.route : "";
  const hasResumeRoute = !!resumeRoute || hasPriorProgress;

  const [practiceLoading, setPracticeLoading] = useState(false);
  const isNavigatingRef = useRef(false);

  const handleResumePractice = useCallback(() => {
    const session = readLastSession();
    trackEvent("resume", {
      source: location.pathname === HOME_ROUTE ? "home" : "header",
    });

    if (session?.route) {
      // `readLastSession` already validates, but re-validate at the navigation
      // boundary so no unvalidated value can ever reach `navigate()`.
      const { pathname, search } = splitInternalRoute(session.route, PRACTICE_ROUTE);
      navigate({
        pathname: pathname || PRACTICE_ROUTE,
        search,
      });
      return;
    }

    navigate(PRACTICE_ROUTE);
  }, [location.pathname, navigate]);

  const handleStartRandomPractice = useCallback(async () => {
    if (isNavigatingRef.current) {
      return;
    }
    isNavigatingRef.current = true;
    setPracticeLoading(true);
    trackEvent("home_cta", { target: "random", source: "home" });

    try {
      const loadedQuestions = await loadQuestions();
      let overlayQuestions = [];
      if (gaOverlayEnabled) {
        try {
          const { GaOverlayService } = await import("./services/GaOverlayService");
          overlayQuestions = await GaOverlayService.init();
        } catch {
          overlayQuestions = [];
        }
      }
      clearFilters();
      const basePool = (Array.isArray(loadedQuestions) && loadedQuestions.length > 0)
        ? loadedQuestions
        : (allQuestions.length > 0 ? allQuestions : QuestionService.questions);
      const questionPool = overlayQuestions.length > 0 && practiceQuestions && practiceQuestions.length > 0
        ? practiceQuestions
        : overlayQuestions.length > 0
          ? [...basePool.filter((q) => q?.subjectSlug !== "ga"), ...overlayQuestions]
          : (practiceQuestions && practiceQuestions.length > 0 ? practiceQuestions : basePool);
      const firstQuestion = startRandomSession(questionPool);

      if (firstQuestion?.question_uid) {
        navigate({
          pathname: buildSolvePath(firstQuestion.question_uid),
          search: "",
        });
        return;
      }

      navigate(PRACTICE_ROUTE);
    } catch {
      // Error handled by loadQuestions state
    } finally {
      setPracticeLoading(false);
      isNavigatingRef.current = false;
    }
  }, [allQuestions, clearFilters, gaOverlayEnabled, loadQuestions, navigate, practiceQuestions, startRandomSession]);

  const handleExplorePractice = useCallback(() => {
    trackEvent("home_cta", { target: "explore", source: "home" });
    const session = readLastSession();
    navigate({
      pathname: PRACTICE_ROUTE,
      search: session?.exploreSearch || "",
    });
  }, [navigate]);

  const handleStartMockTest = useCallback(() => {
    trackEvent("home_cta", { target: "mock", source: "home" });
    navigate({
      pathname: MOCK_ROUTE,
      search: "?stage=setup",
    });
  }, [navigate]);

  const handleOpenMockHistory = useCallback((attemptId = "") => {
    trackEvent("home_cta", { target: "mock_history", source: "home" });
    const cleanAttemptId = typeof attemptId === "string" ? attemptId.trim() : "";
    const targetUrl = cleanAttemptId
      ? `${INSIGHTS_ROUTE}?tab=mock-history&attemptId=${encodeURIComponent(cleanAttemptId)}`
      : `${INSIGHTS_ROUTE}?tab=mock-history`;
    navigate(targetUrl);
  }, [navigate]);

  const handleOpenInsights = useCallback(() => {
    trackEvent("home_cta", { target: "insights", source: "home" });
    navigate(INSIGHTS_ROUTE);
  }, [navigate]);

  const handleOpenTracker = useCallback(() => {
    trackEvent("home_cta", { target: "tracker", source: "home" });
    navigate(TRACKER_ROUTE);
  }, [navigate]);

  return (
    <>
      <ScrollToTop />
      <LegacyNavigationHandler loadQuestions={loadQuestions} resumeRoute={resumeRoute} />
      <Suspense fallback={null}>
        <BranchSelectionWall />
      </Suspense>

      <Routes>
        <Route
          path={HOME_ROUTE}
          element={(
            <ErrorBoundary>
              {/* null fallback: HTML splash (#app-splash) already visible during chunk load */}
              <Suspense fallback={null}>
                <HomePage
                  questionBankManifest={questionBankManifest}
                  manifestLoading={manifestLoading}
                  manifestError={manifestError}
                  hasResumeRoute={hasResumeRoute}
                  lastSession={lastSession}
                  mockModeEnabled={MOCK_TEST_MODE_ENABLED}
                  practiceLoading={practiceLoading}
                  onPreloadQuestions={loadQuestions}
                  onStartRandomPractice={handleStartRandomPractice}
                  onExplorePractice={handleExplorePractice}
                  onOpenInsights={handleOpenInsights}
                  onOpenTracker={handleOpenTracker}
                  onOpenMockHistory={handleOpenMockHistory}
                  onStartMockTest={handleStartMockTest}
                  onResumePractice={handleResumePractice}
                />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={PRACTICE_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Explore..." />}>
                <ExplorePage
                  loading={loading}
                  error={error}
                  loadQuestions={loadQuestions}
                  hasResumeRoute={hasResumeRoute}
                  onResumePractice={handleResumePractice}
                />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={`${PRACTICE_ROUTE}/question/:questionUid`}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Solve..." />}>
                <SolvePage
                  loading={loading}
                  error={error}
                  loadQuestions={loadQuestions}
                  hasResumeRoute={hasResumeRoute}
                  onResumePractice={handleResumePractice}
                />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={TRACKER_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Tracker..." />}>
                <TrackerPage />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={INSIGHTS_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Insights..." />}>
                <InsightsPage
                  questionBankManifest={questionBankManifest}
                  hasResumeRoute={hasResumeRoute}
                  onStartMockTest={handleStartMockTest}
                  onResumePractice={handleResumePractice}
                />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={USER_MANUAL_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Manual..." />}>
                <UserManualPage />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={HIGH_PRIORITY_TOPICS_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Topics..." />}>
                <HighPriorityTopicsPage />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        {/* Legacy redirect: preserve old /insights/topics URLs */}
        <Route path="/insights/topics" element={<Navigate to={HIGH_PRIORITY_TOPICS_ROUTE} replace />} />


        <Route
          path={MOCK_HISTORY_ROUTE}
          element={<Navigate to={`${INSIGHTS_ROUTE}?tab=mock-history`} replace />}
        />
        <Route
          path={`${SUBJECTS_ROUTE}/:slug`}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Subject..." />}>
                <SubjectLandingPage questionBankManifest={questionBankManifest} />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={GATE_YEAR_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Year Paper..." />}>
                <YearLandingPage questionBankManifest={questionBankManifest} />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        {EDITORIAL_PAGE_ROUTES.filter((route) => !route.showInBlog).map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={(
              <ErrorBoundary>
                <Suspense fallback={<RouteLoader label={`Loading ${route.keyword}...`} />}>
                  <EditorialPage />
                </Suspense>
              </ErrorBoundary>
            )}
          />
        ))}
        {LEGACY_BLOG_REDIRECTS.map(({ from, to }) => (
          <Route key={from} path={from} element={<Navigate to={to} replace />} />
        ))}
        <Route
          path={BLOG_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Blog..." />}>
                <BlogListPage />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route
          path={BLOG_ARTICLE_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Article..." />}>
                <BlogArticlePage />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route path="/about"   element={<Suspense fallback={<RouteLoader label="Loading..." />}><AboutPage /></Suspense>} />
        <Route path="/contact" element={<Suspense fallback={<RouteLoader label="Loading..." />}><ContactPage /></Suspense>} />
        <Route path="/privacy" element={<Suspense fallback={<RouteLoader label="Loading..." />}><PrivacyPage /></Suspense>} />
        <Route path="/terms"   element={<Suspense fallback={<RouteLoader label="Loading..." />}><TermsPage /></Suspense>} />
        <Route path={SUPPORT_ROUTE} element={<Suspense fallback={<RouteLoader label="Loading Support..." />}><SupportPage /></Suspense>} />
        <Route
          path={PROFILE_ROUTE}
          element={(
            <ErrorBoundary>
              <Suspense fallback={<RouteLoader label="Loading Profile..." />}>
                <ProfilePage />
              </Suspense>
            </ErrorBoundary>
          )}
        />
        <Route path="*" element={<Navigate to={HOME_ROUTE} replace />} />
      </Routes>
    </>
  );
};

// ── App Runtime (top-level state + branch split) ───────────────────────────
const AppRuntime = () => {
  const location = useLocation();
  const [loading, setLoading] = useState(() => (
    location.pathname.startsWith(PRACTICE_ROUTE) || location.pathname.startsWith(MOCK_ROUTE)
  ));
  const [error, setError] = useState("");
  const [questionDataRevision, setQuestionDataRevision] = useState(0);
  const [questionBankManifest, setQuestionBankManifest] = useState(() => QuestionBankManifestService.manifest);
  const [manifestLoading, setManifestLoading] = useState(() => !QuestionBankManifestService.loaded);
  const [manifestError, setManifestError] = useState(() => QuestionBankManifestService.loadError || "");
  const questionLoadPromiseRef = useRef(null);

  const [hasPriorProgress] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      const solved = JSON.parse(localStorage.getItem("gate_qa_solved_questions") || "[]");
      const bookmarked = JSON.parse(localStorage.getItem("gate_qa_bookmarked_questions") || "[]");
      return (Array.isArray(solved) ? solved.length : 0) > 0
        || (Array.isArray(bookmarked) ? bookmarked.length : 0) > 0;
    } catch {
      return false;
    }
  });

  const loadQuestionBankManifest = useCallback(async () => {
    if (QuestionBankManifestService.loaded && QuestionBankManifestService.manifest) {
      setQuestionBankManifest(QuestionBankManifestService.manifest);
      setManifestError("");
      setManifestLoading(false);
      return QuestionBankManifestService.manifest;
    }

    setManifestLoading(true);
    try {
      const manifest = await QuestionBankManifestService.init();
      setQuestionBankManifest(manifest);
      setManifestError("");
      return manifest;
    } catch (manifestLoadError) {
      setManifestError(manifestLoadError.message || "Unable to load question bank summary.");
      return null;
    } finally {
      setManifestLoading(false);
    }
  }, []);

  const loadQuestions = useCallback(async ({ fullBank = false } = {}) => {
    const prefs = readBranchPreferences();
    const hasBranchSelection = Array.isArray(prefs.selectedBranches) && prefs.selectedBranches.length > 0;
    const isCseEnrolled = hasBranchSelection ? prefs.selectedBranches.includes("cse") : !prefs.hasCompletedOnboarding;

    // If CSE is not enrolled (e.g. user selected EC + EE, or changed branches), do not load CSE
    if (prefs.hasCompletedOnboarding && !isCseEnrolled) {
      setError("");
      setLoading(false);
      return;
    }

    const hasRequiredQuestions = QuestionService.loaded
      && (!fullBank || QuestionService.loadMode === "full");
    if (hasRequiredQuestions && AnswerService.loaded) {
      setError("");
      setLoading(false);
      return;
    }

    if (
      questionLoadPromiseRef.current
      && (!fullBank || questionLoadPromiseRef.current.fullBank)
    ) {
      return questionLoadPromiseRef.current.promise;
    }

    setLoading(true);
    setError("");
    const loadPromise = (async () => {
      try {
        await Promise.all([
          QuestionService.init({ fullBank }),
          AnswerService.init(),
        ]);
        setQuestionDataRevision((value) => value + 1);
      } catch (questionLoadError) {
        setError(questionLoadError.message || "Unable to load questions.");
      } finally {
        setLoading(false);
        if (questionLoadPromiseRef.current?.promise === loadPromise) {
          questionLoadPromiseRef.current = null;
        }
      }
    })();

    questionLoadPromiseRef.current = {
      promise: loadPromise,
      fullBank,
    };

    return loadPromise;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleBranchChange = (event) => {
      const selected = event?.detail?.selectedBranches || [];
      if (selected.includes("cse")) {
        const needsQuestionData = location.pathname.startsWith(PRACTICE_ROUTE)
          || location.pathname.startsWith(TRACKER_ROUTE)
          || location.pathname.startsWith(INSIGHTS_ROUTE);
        if (needsQuestionData) {
          void loadQuestions();
        }
      } else {
        setQuestionDataRevision((value) => value + 1);
      }
    };
    window.addEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
    return () => {
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, handleBranchChange);
    };
  }, [loadQuestions, location.pathname]);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.dismissStaticSplash === "function") {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          window.dismissStaticSplash();
        });
      });
    }
  }, []);

  useEffect(() => {
    void loadQuestionBankManifest();
  }, [loadQuestionBankManifest]);

  // ── Top-level branch: /mock gets its own isolated tree ─────────────────
  const isMockRoute = location.pathname === MOCK_ROUTE
    || location.pathname.startsWith(`${MOCK_ROUTE}/`);
  // Exclude /history/mock-tests — that goes through the practice tree
  const isIsolatedMockRoute = isMockRoute
    && !location.pathname.startsWith(MOCK_HISTORY_ROUTE);

  // Load questions automatically only for practice routes (mock branch handles its own)
  useEffect(() => {
    if (isIsolatedMockRoute) {
      return;
    }

    const needsQuestionData = location.pathname.startsWith(PRACTICE_ROUTE)
      || location.pathname.startsWith(TRACKER_ROUTE)
      || location.pathname.startsWith(INSIGHTS_ROUTE);
    if (!needsQuestionData) {
      setLoading(false);
      return;
    }

    void loadQuestions();
  }, [isIsolatedMockRoute, loadQuestions, location.pathname]);

  // Pageview tracking for non-mock routes (mock branch tracks its own)
  useEffect(() => {
    if (isIsolatedMockRoute) {
      return;
    }

    if (location.pathname === HOME_ROUTE) {
      pageview("Home");
      return;
    }
    if (location.pathname === PRACTICE_ROUTE) {
      pageview("Explore");
      return;
    }
    if (location.pathname.startsWith(`${PRACTICE_ROUTE}/question/`)) {
      pageview("Solve");
      return;
    }
    if (location.pathname === TRACKER_ROUTE) {
      pageview("Tracker");
      return;
    }
    if (location.pathname === INSIGHTS_ROUTE) {
      pageview("Insights");
      return;
    }
    if (location.pathname === USER_MANUAL_ROUTE) {
      pageview("UserManual");
      return;
    }
    if (location.pathname === PROFILE_ROUTE) {
      pageview("Profile");
      return;
    }
    if (location.pathname.startsWith(MOCK_HISTORY_ROUTE)) {
      pageview("MockHistory");
    }
  }, [isIsolatedMockRoute, location.pathname]);

  if (isIsolatedMockRoute) {
    return (
      <div className="min-h-[100dvh] bg-[color:var(--color-bg)]">
        <MockBranch
          loadQuestions={loadQuestions}
          questionBankManifest={questionBankManifest}
          questionDataRevision={questionDataRevision}
        />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[color:var(--color-bg)]">
      <FilterProvider
        initialManifest={questionBankManifest}
        questionDataRevision={questionDataRevision}
      >
        <SessionProvider>
          <PracticeRoutes
            loading={loading}
            error={error}
            loadQuestions={loadQuestions}
            questionBankManifest={questionBankManifest}
            manifestLoading={manifestLoading}
            manifestError={manifestError}
            hasPriorProgress={hasPriorProgress}
          />
        </SessionProvider>
      </FilterProvider>
    </div>
  );
};

function App() {
  return (
    <HelmetProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <AuthProvider>
          <AuthAnnouncementManager />
          <AppRuntime />
        </AuthProvider>
      </BrowserRouter>
    </HelmetProvider>
  );
}

export default App;
