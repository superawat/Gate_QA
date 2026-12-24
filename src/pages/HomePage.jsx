import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import SEOHead, { buildFAQPageSchema } from "../components/SEO/SEOHead";

const HOMEPAGE_FAQS = [
  {
    question: "What is the GATE CS exam?",
    answer: "GATE (Graduate Aptitude Test in Engineering) CS is a national-level exam testing Computer Science fundamentals for M.Tech admissions and PSU jobs."
  },
  {
    question: "How many GATE CS previous year questions are available on GateQA?",
    answer: "GateQA provides 3,500+ GATE CS previous-year questions from 1987 to 2026, spanning all 14 subjects in the official GATE CSE syllabus."
  },
  {
    question: "Is GateQA free?",
    answer: "Yes, GateQA is 100% free. No login, no payment, no subscription. All features including offline mode work without an account."
  },
  {
    question: "Which subjects does GATE CS cover?",
    answer: "GATE CS covers: Algorithms, Data Structures, Operating Systems, DBMS, Computer Networks, Theory of Computation, Compiler Design, Digital Logic, Computer Organization, Engineering Mathematics, Discrete Mathematics, and Software Engineering."
  },
  {
    question: "Who will conduct GATE 2027?",
    answer: "IIT Madras is the official organizing institute for GATE 2027, conducting the examination across three weekends on February 6–7, 13–14, and 20–21, 2027 (gate2027.iitm.ac.in)."
  },
  {
    question: "How to prepare for GATE CSE?",
    answer: "The most effective preparation strategy is to thoroughly solve previous year questions (PYQs). Focus heavily on high-weightage subjects like Data Structures, Algorithms, Operating Systems, and Engineering Mathematics."
  },
  {
    question: "What is a good score in GATE CSE?",
    answer: "A GATE score above 750 (out of 1000) is generally considered excellent for securing M.Tech admissions in top-tier institutes like IIT Bombay, IIT Madras, IIT Delhi, and IISc Bangalore."
  }
];

import PageShell from "../components/Layout/PageShell";
import HomeMarquee from "../components/Home/HomeMarquee";
import StreakBanner from "../components/Home/StreakBanner";
import ActivityHeatmap from "../components/Home/ActivityHeatmap";
import { HomeSearchBar } from "../components/HomeSearch";
import { loadStudyActivityFast } from "../utils/weakTopicAnalyzer";
import {
  computeMockMetricsFromAttempt,
  formatMockMarks,
  formatMockNegativeMarks,
  formatMockPercent,
} from "../utils/mockTest";
import { readMockTestHistory } from "../utils/mockTestHistory";
import { writeMockMissedReviewQueue } from "../utils/mockMissedReview";
import { buildSolvePath } from "../utils/routes";
import { getQuoteForToday, parseQuote } from "../utils/motivationalQuotes";
import { FaArrowRight, FaHistory, FaQuoteLeft, FaSpinner } from "react-icons/fa";
import {
  preloadExploreRoute,
  preloadInsightsRoute,
  preloadMockExperience,
  preloadPracticeStartExperience,
  preloadTrackerRoute,
} from "../utils/routePreload";

const HOMEPAGE_ICON_BASE = "/homepage_icon/optimized";
const SEARCH_BANNER_SRC = `${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/images/searchbar.webp`;

const formatMockAttemptDate = (value) => {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
};

const RouterPracticeMissedButton = ({ firstUid, onBeforeNavigate, count }) => {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      data-testid="home-latest-mock-practice-missed"
      onClick={() => {
        onBeforeNavigate();
        navigate(buildSolvePath(firstUid));
      }}
      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/50 tabular-nums"
    >
      <span>Practice Missed ({count})</span>
    </button>
  );
};

const LatestMockAnalysisBanner = ({ attempt, onOpenMockHistory }) => {
  const inRouter = useInRouterContext();
  if (!attempt) return null;

  const missedUids = [];
  const seenMissed = new Set();
  [
    ...(Array.isArray(attempt.incorrectQuestions) ? attempt.incorrectQuestions : []),
    ...(Array.isArray(attempt.unansweredQuestions) ? attempt.unansweredQuestions : []),
  ].forEach((rec) => {
    const uid = String(rec?.questionUid || "").trim();
    if (!uid || seenMissed.has(uid)) return;
    seenMissed.add(uid);
    missedUids.push(uid);
  });

  const title = attempt.selectedPaperLabel
    ? `${attempt.kindTitle || "Mock Test"} — ${attempt.selectedPaperLabel}`
    : (attempt.kindTitle || "Recent Mock Test");
  const dateLabel = formatMockAttemptDate(attempt.submittedAt);
  const hasCounts = Number.isFinite(Number(attempt.correct))
    || Number.isFinite(Number(attempt.incorrect))
    || Number.isFinite(Number(attempt.unanswered));
  const metrics = computeMockMetricsFromAttempt(attempt);

  const seedMissedQueue = () => {
    writeMockMissedReviewQueue(missedUids);
  };

  return (
    <section
      aria-label="Latest mock test analysis"
      data-testid="home-latest-mock-card"
      className="home-latest-mock-card"
    >
      <div className="home-latest-mock-card__layout flex flex-wrap items-center justify-between gap-3">
        <div className="home-latest-mock-card__content min-w-0 flex-1">
          <div className="home-latest-mock-card__meta flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-300">
              <FaHistory className="text-[10px]" aria-hidden="true" />
              Latest Test Analysis
            </span>
            {dateLabel ? (
              <span className="text-xs font-medium text-[color:var(--color-text-muted)]">
                {dateLabel}
              </span>
            ) : null}
          </div>

          <div className="home-latest-mock-card__summary mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="home-latest-mock-card__title min-w-0 break-words text-sm sm:text-base font-bold text-[color:var(--color-text)] text-balance">
              {title}
            </h2>
            <div className="home-latest-mock-card__stats flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold tabular-nums text-[color:var(--color-text-muted)]">
              <span className="text-[color:var(--color-text)]">
                Score {formatMockMarks(attempt.score ?? 0)} / {formatMockMarks(attempt.maxScore ?? 0)}
              </span>
              {metrics.attempted > 0 ? (
                <span className="text-sky-700 dark:text-sky-400">
                  {formatMockPercent(metrics.accuracy)} Accuracy
                </span>
              ) : null}
              {metrics.negativeMarks > 0 ? (
                <span className="text-rose-700 dark:text-rose-400">
                  {formatMockNegativeMarks(metrics.negativeMarks)} Neg
                </span>
              ) : null}
              {hasCounts ? (
                <>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {Number(attempt.correct || 0)} Correct
                  </span>
                  <span className="text-rose-700 dark:text-rose-400">
                    {Number(attempt.incorrect || 0)} Incorrect
                  </span>
                  <span className="text-amber-700 dark:text-amber-400">
                    {Number(attempt.unanswered || 0)} Unanswered
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="home-latest-mock-card__actions flex flex-wrap items-center gap-2">
          {missedUids.length > 0 && (
            inRouter ? (
              <RouterPracticeMissedButton
                firstUid={missedUids[0]}
                onBeforeNavigate={seedMissedQueue}
                count={missedUids.length}
              />
            ) : (
              <a
                href={buildSolvePath(missedUids[0])}
                data-testid="home-latest-mock-practice-missed"
                onClick={seedMissedQueue}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100 tabular-nums"
              >
                <span>Practice Missed ({missedUids.length})</span>
              </a>
            )
          )}
          <button
            type="button"
            data-testid="home-latest-mock-analysis"
            onClick={() => onOpenMockHistory(attempt.id)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#125B9A] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0e497d]"
          >
            <span>View Analysis</span>
            <FaArrowRight className="text-[10px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
};

const HomePage = ({
  hasResumeRoute,
  mockModeEnabled,
  practiceLoading = false,
  onPreloadQuestions,
  onStartRandomPractice,
  onExplorePractice,
  onOpenInsights = () => {},
  onOpenTracker = () => {},
  onOpenMockHistory = () => {},
  onStartMockTest,
  onResumePractice,
}) => {
  const [activeActionIndex, setActiveActionIndex] = useState(0);
  const activeActionIndexRef = useRef(0);
  const actionsRailRef = useRef(null);
  const cardRectCache = useRef(null);
  const [activity, setActivity] = useState(() => loadStudyActivityFast());
  const [latestMockAttempt, setLatestMockAttempt] = useState(() => {
    const history = readMockTestHistory();
    return Array.isArray(history) && history.length > 0 ? history[0] : null;
  });

  const [parsedQuote, setParsedQuote] = useState(() => {
    return parseQuote(getQuoteForToday());
  });


  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const refreshActivity = () => {
      setActivity(loadStudyActivityFast());
      const history = readMockTestHistory();
      setLatestMockAttempt(Array.isArray(history) && history.length > 0 ? history[0] : null);
    };

    const refreshMockHistory = () => {
      const history = readMockTestHistory();
      setLatestMockAttempt(Array.isArray(history) && history.length > 0 ? history[0] : null);
    };

    // Auth sync, local question attempts, and backup imports write progress after
    // the home page is mounted. Refresh the derived streak/heatmap state immediately.
    window.addEventListener("gateqa:mock-history-updated", refreshMockHistory);
    window.addEventListener("gateqa:progress-updated", refreshActivity);
    window.addEventListener("gateqa:sync-complete", refreshActivity);
    window.addEventListener("gateqa:workspace-imported", refreshActivity);
    window.addEventListener("storage", refreshActivity);
    window.addEventListener("focus", refreshActivity);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshActivity();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Schedule midnight timer so date rollovers reset today's attempts seamlessly
    let midnightTimer = null;
    const scheduleMidnightRefresh = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      const msUntilMidnight = Math.max(1000, nextMidnight.getTime() - now.getTime());
      midnightTimer = setTimeout(() => {
        refreshActivity();
        scheduleMidnightRefresh();
      }, msUntilMidnight);
    };
    scheduleMidnightRefresh();

    return () => {
      window.removeEventListener("gateqa:mock-history-updated", refreshMockHistory);
      window.removeEventListener("gateqa:progress-updated", refreshActivity);
      window.removeEventListener("gateqa:sync-complete", refreshActivity);
      window.removeEventListener("gateqa:workspace-imported", refreshActivity);
      window.removeEventListener("storage", refreshActivity);
      window.removeEventListener("focus", refreshActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (midnightTimer) {
        clearTimeout(midnightTimer);
      }
    };
  }, []);


  useEffect(() => {
    const rail = actionsRailRef.current;
    if (!rail || typeof window === "undefined") {
      return undefined;
    }

    let frameId = null;
    const requestFrame =
      typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame.bind(window)
        : (callback) => window.setTimeout(callback, 16);
    const cancelFrame =
      typeof window.cancelAnimationFrame === "function"
        ? window.cancelAnimationFrame.bind(window)
        : window.clearTimeout.bind(window);

    const updateActiveCard = () => {
      frameId = null;
      const cards = Array.from(rail.querySelectorAll("[data-home-action-index]"));
      if (cards.length === 0) {
        return;
      }

      const railRect = rail.getBoundingClientRect();
      const railLeft = railRect.left;
      let nearestIndex = 0;
      let nearestDistance = Number.POSITIVE_INFINITY;

      cards.forEach((card, index) => {
        const cardRect = card.getBoundingClientRect();
        const distance = Math.abs(cardRect.left - railLeft);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });

      if (nearestIndex !== activeActionIndexRef.current) {
        activeActionIndexRef.current = nearestIndex;
        setActiveActionIndex(nearestIndex);
      }
    };

    const scheduleUpdate = () => {
      if (frameId !== null) {
        return;
      }
      frameId = requestFrame(updateActiveCard);
    };

    scheduleUpdate();
    rail.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);

    return () => {
      rail.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      if (frameId !== null) {
        cancelFrame(frameId);
      }
    };
  }, []);

  const handleMouseMove = (e) => {
    const card = e.currentTarget;
    if (!cardRectCache.current) {
      cardRectCache.current = card.getBoundingClientRect();
    }
    const box = cardRectCache.current;
    const x = e.clientX - box.left - box.width / 2;
    const y = e.clientY - box.top - box.height / 2;
    const rx = -(y / (box.height / 2)) * 6;
    const ry = (x / (box.width / 2)) * 6;
    card.style.setProperty("--rx", `${rx}deg`);
    card.style.setProperty("--ry", `${ry}deg`);
  };

  const handleMouseLeave = (e) => {
    const card = e.currentTarget;
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
    cardRectCache.current = null;
  };

  const handleActionPreload = (preload) => {
    if (typeof preload === "function") {
      void preload();
    }
  };

  const actionCards = [
    {
      key: "practice",
      label: practiceLoading ? "Loading..." : "Practice",
      subtext: practiceLoading ? "Preparing questions..." : "Start with a fresh question",
      badge: practiceLoading ? "Loading..." : "Instant PYQ",
      icon: `${HOMEPAGE_ICON_BASE}/practice_no_bg.webp`,
      variant: "primary",
      disabled: practiceLoading,
      onClick: onStartRandomPractice,
      preload: () => {
        preloadPracticeStartExperience();
        if (typeof onPreloadQuestions === "function") {
          void onPreloadQuestions();
        }
      },
      quote: parsedQuote,
    },
    {
      key: "filter",
      label: "Filter Questions",
      subtext: "By subject and year",
      badge: "3,500+ PYQs",
      icon: `${HOMEPAGE_ICON_BASE}/filter_no_bg.webp`,
      variant: "secondary",
      onClick: onExplorePractice,
      preload: preloadExploreRoute,
    },
    {
      key: "mock",
      label: "Mock Test",
      subtext: "Full-length practice",
      badge: "1:1 CBT Simulator",
      icon: `${HOMEPAGE_ICON_BASE}/mocktest1_no_bg.webp`,
      variant: "secondary",
      disabled: !mockModeEnabled,
      onClick: onStartMockTest,
      preload: preloadMockExperience,
    },
    {
      key: "insights",
      label: "Performance Insights",
      subtext: "Track your progress",
      badge: "Analytics & Streak",
      icon: `${HOMEPAGE_ICON_BASE}/insights_no_bg.webp`,
      variant: "secondary",
      onClick: onOpenInsights,
      preload: preloadInsightsRoute,
    },
    {
      key: "tracker",
      label: "Tracker",
      subtext: "Syllabus & progress",
      badge: "Study Planner",
      icon: `${HOMEPAGE_ICON_BASE}/tracker.webp`,
      variant: "secondary",
      onClick: onOpenTracker,
      preload: preloadTrackerRoute,
    },
  ];

  return (
    <>
      <SEOHead
        title="GateQA — GATE CS PYQs, Mock Tests, Aptitude Practice & Calculator"
        description="Practice 3500+ GATE CS PYQs from 1987–2026, 36000+ Aptitude questions, subject-wise mock tests, GATE calculator, insights, notes and bookmarks. Free and offline-first."
        path="/"
        schemaOrg={buildFAQPageSchema(HOMEPAGE_FAQS)}
      />
      <PageShell
        contentClassName="home-dashboard-shell"
        onResume={hasResumeRoute ? onResumePractice : null}
        resumeLabel="Continue"
        subHeader={<HomeMarquee />}
      >
        <div
          className="home-dashboard-content home-dashboard-content--ready"
          aria-busy={false}
        >
          <h1 className="sr-only">GateQA practice dashboard</h1>

          <div className="home-search-hero">
            <div className="home-search-hero-bg" aria-hidden="true">
              <img
                src={SEARCH_BANNER_SRC}
                alt=""
                className="home-search-hero-img"
                loading="eager"
                decoding="async"
              />
              <div className="home-search-hero-overlay" />
            </div>
            <div className="home-search-hero-content">
              <HomeSearchBar />
            </div>
          </div>

          <div className="home-actions-wrap">
            <section
              ref={actionsRailRef}
              className="home-quick-actions"
              aria-label="Dashboard actions"
            >
              {actionCards.map((card, index) => {
                const isDisabled = Boolean(card.disabled);
                const isActive = index === activeActionIndex;

                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={isDisabled ? undefined : card.onClick}
                    disabled={isDisabled}
                    onPointerEnter={isDisabled ? undefined : () => handleActionPreload(card.preload)}
                    onFocus={isDisabled ? undefined : () => handleActionPreload(card.preload)}
                    onTouchStart={isDisabled ? undefined : () => handleActionPreload(card.preload)}
                    onMouseMove={isDisabled ? undefined : handleMouseMove}
                    onMouseLeave={isDisabled ? undefined : handleMouseLeave}
                    data-home-action-index={index}
                    aria-current={isActive ? "true" : undefined}
                    className={`home-action-card home-action-card--${card.variant} ${isActive ? "home-action-card--active" : "home-action-card--side"} group text-center sm:text-left ${isDisabled ? "home-action-card--disabled" : ""}`}
                  >
                    <span className="home-action-icon">
                      <img
                        src={card.icon}
                        alt=""
                        width="128"
                        height="128"
                        loading="eager"
                        decoding="async"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="home-action-copy">
                      <span className="home-action-label">{card.label}</span>
                      <span className="home-action-subtext">{card.subtext}</span>
                    </span>

                    {card.quote ? (
                      <span className="home-action-quote-container">
                        <span className="home-action-quote">"{card.quote.text}"</span>
                        {card.quote.author ? (
                          <span className="home-action-quote-author">- {card.quote.author}</span>
                        ) : null}
                      </span>
                    ) : null}

                    {card.badge ? (
                      <span className="home-action-footer-badge">
                        {card.key === "practice" && practiceLoading ? (
                          <FaSpinner className="inline-block animate-spin mr-1 text-xs" aria-hidden="true" />
                        ) : null}
                        <span className="home-action-badge-text">{card.badge}</span>
                        {!(card.key === "practice" && practiceLoading) && (
                          <span className="home-action-badge-arrow" aria-hidden="true">→</span>
                        )}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </section>
            <div className="home-action-carousel-dots" aria-hidden="true">
              {actionCards.map((card, index) => (
                <span
                  key={card.key}
                  className={index === activeActionIndex ? "home-action-carousel-dot--active" : ""}
                />
              ))}
            </div>
          </div>

          {parsedQuote?.text ? (
            <aside
              className="home-quote-banner md:hidden"
              aria-label="Daily inspiration"
            >
              <FaQuoteLeft className="home-quote-icon" aria-hidden="true" />
              <p className="home-quote-body">
                <span className="home-quote-text">"{parsedQuote.text}"</span>
                {parsedQuote.author ? (
                  <span className="home-quote-author"> — {parsedQuote.author}</span>
                ) : null}
              </p>
            </aside>
          ) : null}

          <section className="home-gamification-dashboard" aria-label="Gamification stats">
            <StreakBanner activity={activity} />
            <ActivityHeatmap
              attemptTimeline={activity?.attemptTimeline || []}
              streakDateKeys={activity?.streakDateKeys || []}
              streakFreezeDates={activity?.streakFreeze?.consumedDates || []}
            />
          </section>

          {mockModeEnabled !== false && latestMockAttempt ? (
            <LatestMockAnalysisBanner
              attempt={latestMockAttempt}
              onOpenMockHistory={onOpenMockHistory}
            />
          ) : null}
        </div>
      </PageShell>
    </>
  );
};

export default HomePage;
