import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
  FaChartLine,
  FaCompass,
  FaLightbulb,
  FaChevronUp,
  FaChevronDown,
  FaCheckCircle,
  FaTimesCircle,
  FaBullseye,
  FaEye,
  FaArrowRight,
  FaFilter,
  FaFireAlt,
  FaHistory,
  FaCalendarCheck,
  FaCalendarDay,
  FaChevronLeft,
  FaChevronRight,
  FaClock,
  FaExclamationTriangle,
  FaGraduationCap,
  FaRobot,
  FaLayerGroup,
  FaBrain,
  FaBolt,
  FaCogs,
  FaBuilding,
  FaChartPie,
  FaSearch,
  FaTimes,
  FaPlay,
  FaRedo,
} from "react-icons/fa";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  LineChart,
  Line,
  ComposedChart,
  Bar,
} from "recharts";

import ProgressBar from "../components/Filters/ProgressBar";
import { useFilterState, useFilterActions } from "../contexts/FilterContext";
import { useSession } from "../contexts/SessionContext";
import PageShell from "../components/Layout/PageShell";
import SEOHead from "../components/SEO/SEOHead";
import LoadingState from "../components/Loaders/LoadingState";
import { FiHome, FiMoon, FiSun } from "react-icons/fi";
import { HOME_ROUTE, PRACTICE_ROUTE } from "../utils/routes";
import { buildSolvePath } from "../utils/routes";
import { loadWeakTopicInsights, clearInsightsCache } from "../utils/weakTopicAnalyzer";
import MockHistoryPanel from "../components/Insights/MockHistoryPanel";
import useChartTheme from "../hooks/useChartTheme";
import CollapsibleSection from "../components/Layout/CollapsibleSection";
import SubjectProgressSortControl from "../components/Insights/SubjectProgressSortControl";
import {
  useSubjectProgressSort,
  sortSubjectProgress,
} from "../utils/subjectProgressSortPreference";
import { useTheme } from "../utils/theme";
import {
  isAptitudeQuestion,
  isAptitudeSubjectSlug,
  isDaQuestion,
  isIsroQuestion,
} from "../utils/examTrack";
import {
  readBranchPreferences,
  BRANCH_PREFERENCE_EVENT,
  getInsightTracksForSelectedBranches,
  isItemEligibleForTrack,
} from "../utils/branchPreference";
import { resolveQuestionIdentity } from "../utils/branchQuestionIdentity";
import { ALL_GATE_GA_ENABLED_CHANGE_EVENT } from "../utils/allGateGaPreference";
import { toDateKey, addDaysToDateKey } from "../utils/practiceProgress";
import {
  formatDateKeyLabel,
  getWeekRangeForDateKey,
  getLatestActiveDateKey,
  filterPracticeEvents,
  aggregatePracticePeriod,
  buildDailySeries,
  buildWeeklySeries,
  resolveQuestionBranch,
} from "../utils/practiceLog";

/* ── Formatting helpers ─────────────────────────────────────────────────── */

export function resolveQuestionDisplayTitle(item = {}, getQuestionById = null) {
  const storageKey = String(item?.storageKey || item?.question_uid || item?.uid || "").trim();

  // 1. If explicit human-readable title is already provided (and not just matching the raw storage key)
  const itemTitle = String(item?.title || "").trim();
  if (itemTitle && itemTitle !== storageKey) {
    return itemTitle;
  }

  // 2. Lookup in Question bank via getQuestionById
  if (typeof getQuestionById === "function" && storageKey) {
    const qObj = getQuestionById(storageKey);
    const qTitle = String(qObj?.title || "").trim();
    if (qTitle && qTitle !== storageKey) {
      return qTitle;
    }
  }

  // 3. Branch questions with pp: format (e.g. pp:me:2018:q57 or pp:ce:2020:q12-s2)
  const ppMatch = storageKey.match(/^pp:([a-z]+):(\d+):q(\d+)(?:-s(\d+))?/i);
  if (ppMatch) {
    const [, branch, yearStr, qNumStr, setStr] = ppMatch;
    const branchUpper = branch.toUpperCase();
    const year = Number(yearStr);
    const qNum = Number(qNumStr);
    const set = setStr ? Number(setStr) : null;
    const resolved = resolveQuestionIdentity(branch.toLowerCase(), year, set, qNum, 65);
    if (resolved?.title) {
      return resolved.title;
    }
    return `GATE ${branchUpper} ${year} | Question: ${qNum}`;
  }

  // 4. Aptitude questions (e.g. APT-RSN-9655, APT-ENG-6771, APT-QNT-3498, APT-SPT-1024)
  if (storageKey.startsWith("APT-") || storageKey.startsWith("apt-")) {
    const categoryPart = storageKey.slice(4, 7).toUpperCase();
    const categoryMap = {
      RSN: "Reasoning",
      ENG: "English",
      QNT: "Quantitative Aptitude",
      SPT: "Spatial Aptitude",
      VER: "Verbal Ability",
    };
    const catName = categoryMap[categoryPart] || item?.subjectLabel || "Aptitude";
    return `${catName} Practice`;
  }

  // 5. ISRO questions (e.g. isro:cs:2020:q12)
  const isroMatch = storageKey.match(/^isro:([a-z]+):(\d+):q(\d+)/i);
  if (isroMatch) {
    const [, branch, year, qNum] = isroMatch;
    return `ISRO ${branch.toUpperCase()} ${year} | Question: ${qNum}`;
  }

  // 5b. UGC NET questions (e.g. ugcnet:544429)
  const ugcnetMatch = storageKey.match(/^ugcnet:(\d+)/i);
  if (ugcnetMatch) {
    return `UGC NET CSE | Question #${ugcnetMatch[1]}`;
  }

  // 6. DA questions (e.g. da:2024:q15 or da:2024:set1:q15)
  const daMatch = storageKey.match(/^da:(\d+)(?::set(\d+))?:q(\d+)/i);
  if (daMatch) {
    const [, year, set, qNum] = daMatch;
    const setStr = set ? `Set ${set} | ` : "";
    return `GATE DA ${year} | ${setStr}Question: ${qNum}`;
  }

  // 7. Questions with meaningful subject / subtopic labels
  if (item?.subjectLabel && item.subjectLabel !== "Unknown" && item.subjectLabel !== "General") {
    const firstSubtopic = Array.isArray(item.subtopics) && item.subtopics.length > 0
      ? item.subtopics[0]?.label || item.subtopics[0]?.slug
      : null;
    if (firstSubtopic) {
      return `${item.subjectLabel} · ${firstSubtopic} Question`;
    }
    return `${item.subjectLabel} Question`;
  }

  // 8. If all else fails, return storageKey
  return storageKey;
}

const formatNumber = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0";
  return new Intl.NumberFormat("en-IN").format(numeric);
};

const formatPercent = (value, digits = 0) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0%";
  return `${numeric.toFixed(digits)}%`;
};

const formatDuration = (durationMs) => {
  const numeric = Number(durationMs);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return "0m";
  }
  const minutes = Math.max(1, Math.round(numeric / 60000));
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
};

const getAccuracyTone = (accuracyRate, palette = {}) => {
  if (accuracyRate < 0.5) {
    return {
      label: "Needs focus",
      color: palette.accuracyLow || "var(--color-danger-text)",
      soft: "var(--color-danger-soft)",
      text: "var(--color-danger-text)",
      border: "var(--color-danger-border)",
    };
  }
  if (accuracyRate < 0.7) {
    return {
      label: "Can improve",
      color: palette.accuracyMedium || "var(--color-warning-text)",
      soft: "var(--color-warning-soft)",
      text: "var(--color-warning-text)",
      border: "var(--color-warning-border)",
    };
  }
  return {
    label: "Strong",
    color: palette.accuracyHigh || "var(--color-success-text)",
    soft: "var(--color-success-soft)",
    text: "var(--color-success-text)",
    border: "var(--color-success-border)",
  };
};


const relativeTimeLabel = (isoString) => {
  if (!isoString) return "—";
  try {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  } catch {
    return "—";
  }
};

/* ── Tab definitions ────────────────────────────────────────────────────── */

const formatDurationExact = (durationMs) => {
  const numeric = Number(durationMs);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return "";
  }
  const totalSeconds = Math.max(1, Math.round(numeric / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
};

const formatAttemptTimeLabel = (isoString) => {
  if (!isoString) return "";
  try {
    const date = new Date(isoString);
    if (!Number.isFinite(date.getTime())) return "";
    return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  } catch {
    return "";
  }
};

const TABS = [
  { id: "overview", label: "Overview", icon: FaChartLine },
  { id: "practice-log", label: "Practice Log", icon: FaCalendarDay },
  { id: "review", label: "Review Queue", icon: FaCalendarCheck },
  { id: "infographics", label: "Infographics", icon: FaChartPie },
  { id: "wrong", label: "Wrong Answers", icon: FaTimesCircle },
  { id: "mock-history", label: "Mock History", icon: FaHistory },
];

/* ── Chart tooltip ──────────────────────────────────────────────────────── */

const ChartTooltip = ({ active, payload }) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="rounded-xl p-4 shadow-xl backdrop-blur" style={{ backgroundColor: "var(--chart-tooltip-bg)", border: "1px solid var(--chart-tooltip-border)" }}>
        <p className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>{data.label || data.name}</p>
        {data.subjectLabel ? (
          <p className="text-[11px] font-semibold uppercase tracking-wider mb-2" style={{ color: "var(--chart-tooltip-muted)" }}>
            {data.subjectLabel}
          </p>
        ) : null}
        <div className="grid gap-1.5 mt-2">
          {data.accuracyRate != null && (
            <p className="text-sm flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
              <span>Accuracy:</span>
              <span className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>
                {formatPercent(data.accuracyRate * 100)}
              </span>
            </p>
          )}
          {data.attemptedCount != null && (
            <p className="text-sm flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
              <span>Attempts:</span>
              <span className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>
                {formatNumber(data.attemptedCount)}
              </span>
            </p>
          )}
          {data.coverageRate != null && (
            <p className="text-sm flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
              <span>Coverage:</span>
              <span className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>
                {formatPercent(data.coverageRate * 100)}
              </span>
            </p>
          )}
          {data.value != null && data.accuracyRate == null && (
            <p className="text-sm flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
              <span>Count:</span>
              <span className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>{data.value}</span>
            </p>
          )}
        </div>
      </div>
    );
  }
  return null;
};

/* ── Circular progress ring ─────────────────────────────────────────────── */

const ProgressRing = ({ value, size = 80, strokeWidth = 7, color = "#059669", label, sublabel }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const safeValue = Math.min(100, Math.max(0, Number(value) || 0));
  const dashOffset = circumference - (safeValue / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          className="transform -rotate-90"
          width={size}
          height={size}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--chart-ring-track)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            className="transition-all duration-700 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-sm sm:text-base font-bold leading-none" style={{ color: "var(--chart-tooltip-text)" }}>
            {formatPercent(safeValue)}
          </span>
          {sublabel && (
            <span className="mt-0.5 text-[7.5px] font-semibold uppercase tracking-tight text-[color:var(--color-text-muted)] opacity-75">
              {sublabel}
            </span>
          )}
        </div>
      </div>
      {label && <p className="text-xs font-semibold text-center leading-tight" style={{ color: "var(--chart-tooltip-text)" }}>{label}</p>}
    </div>
  );
};

/* ── Stat card ──────────────────────────────────────────────────────────── */

const StatCard = ({ label, value, icon: Icon, accent = "sky", sublabel, isWideOnMobile = false }) => {
  const accentMap = {
    sky: {
      border: "border-[color:var(--color-border)]",
      background: "bg-[color:var(--color-surface)]",
      iconBg: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20",
    },
    rose: {
      border: "border-[color:var(--color-border)]",
      background: "bg-[color:var(--color-surface)]",
      iconBg: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20",
    },
    amber: {
      border: "border-[color:var(--color-border)]",
      background: "bg-[color:var(--color-surface)]",
      iconBg: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20",
    },
    emerald: {
      border: "border-[color:var(--color-border)]",
      background: "bg-[color:var(--color-surface)]",
      iconBg: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
    },
    violet: {
      border: "border-[color:var(--color-border)]",
      background: "bg-[color:var(--color-surface)]",
      iconBg: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20",
    },
  };
  const token = accentMap[accent] || accentMap.sky;

  if (isWideOnMobile) {
    return (
      <div
        className={`rounded-2xl border ${token.border} ${token.background} p-3.5 sm:p-4 shadow-[var(--shadow-soft)] transition-all hover:border-[color:var(--color-primary-border)] flex flex-row sm:flex-col items-center sm:items-stretch justify-between gap-3 min-w-0`}
      >
        <div className="flex items-center sm:justify-between gap-2 min-w-0">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.05em] sm:tracking-[0.08em] text-[color:var(--color-text-muted)] truncate order-2 sm:order-1">{label}</p>
          {Icon && (
            <div className={`flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-xl sm:rounded-lg shrink-0 ${token.iconBg} order-1 sm:order-2`}>
              <Icon className="text-xs sm:text-[11px]" />
            </div>
          )}
        </div>
        <div className="flex sm:block flex-col items-end sm:items-start shrink-0 min-w-0">
          <p className="text-xl sm:text-2xl font-bold tabular-nums text-[color:var(--color-text)] tracking-tight leading-none sm:leading-tight truncate">{value}</p>
          {sublabel && <p className="mt-0.5 sm:mt-1 text-[11px] text-[color:var(--color-text-muted)] opacity-75 truncate">{sublabel}</p>}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border ${token.border} ${token.background} p-3.5 sm:p-4 shadow-[var(--shadow-soft)] transition-all hover:border-[color:var(--color-primary-border)] flex flex-col justify-between min-w-0`}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.05em] sm:tracking-[0.08em] text-[color:var(--color-text-muted)] truncate">{label}</p>
        {Icon && (
          <div className={`flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-lg shrink-0 ${token.iconBg}`}>
            <Icon className="text-[10px] sm:text-xs" />
          </div>
        )}
      </div>
      <div className="mt-2 min-w-0">
        <p className="text-xl sm:text-2xl font-bold tabular-nums text-[color:var(--color-text)] tracking-tight truncate">{value}</p>
        {sublabel && <p className="mt-1 text-[11px] text-[color:var(--color-text-muted)] opacity-75 leading-tight truncate">{sublabel}</p>}
      </div>
    </div>
  );
};

/* ── Accuracy bar ───────────────────────────────────────────────────────── */

const AccuracyBar = ({ accuracyRate, className = "" }) => {
  const percent = Math.round((accuracyRate || 0) * 100);
  const tone = getAccuracyTone(accuracyRate);
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="flex-1 h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--chart-ring-track)" }}>
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{ width: `${percent}%`, backgroundColor: tone.color }}
        />
      </div>
      <span className="text-sm font-semibold w-12 text-right" style={{ color: "var(--color-text)" }}>{formatPercent(percent)}</span>
    </div>
  );
};

/* ── Radar chart for subject overview ───────────────────────────────────── */

const formatRadarSubject = (label = "") => {
  const map = {
    // CSE Subjects
    "Computer Organization and Architecture": "COA",
    "Computer Organization & Architecture": "COA",
    "CO & Architecture": "COA",
    "Programming and DS": "Prog & DS",
    "Programming and Data Structures": "Prog & DS",
    "Programming & Data Structures": "Prog & DS",
    "Programming in C": "C Prog",
    "Algorithms": "Algorithms",
    "Theory of Computation": "TOC",
    "Compiler Design": "Compilers",
    "Operating System": "Operating Sys",
    "Operating Systems": "Operating Sys",
    "Database Management Systems": "DBMS",
    "Databases": "DBMS",
    "Computer Networks": "Networks",
    "Digital Logic": "Digital Logic",
    "Discrete Mathematics": "Discrete Math",
    "Engineering Mathematics": "Engg Math",
    "General Aptitude": "Aptitude",

    // Aptitude Modules
    "Verbal Aptitude": "Verbal",
    "English": "English",
    "Quantitative Aptitude": "Quant",
    "Analytical Aptitude": "Reasoning",
    "Spatial Aptitude": "Spatial",

    // DA Subjects
    "Linear Algebra": "Linear Algebra",
    "Probability and Statistics": "Probability",
    "Probability & Statistics": "Probability",
    "Calculus and Optimization": "Calculus",
    "Calculus & Optimization": "Calculus",
    "Programming & DSA": "Prog & DSA",
    "Programming in Python": "Python",
    "Machine Learning": "Machine Learning",
    "Artificial Intelligence": "AI",
    "Database Management and Warehousing": "DBMS & Warehousing",
    "Data Warehousing and Mining": "Data Mining",
  };
  return map[label] || (label.length > 13 ? `${label.slice(0, 11)}…` : label);
};

const SubjectRadarChart = ({ data = [] }) => {
  const chartTheme = useChartTheme();
  const attemptedSubjects = useMemo(
    () => data.filter((item) => Number(item.attemptedCount || 0) > 0),
    [data]
  );

  const canToggle = attemptedSubjects.length >= 3 && attemptedSubjects.length < data.length;
  const [showAll, setShowAll] = useState(false);

  const activeSubjects = useMemo(() => {
    if (showAll || attemptedSubjects.length < 3) {
      return data;
    }
    return attemptedSubjects;
  }, [data, attemptedSubjects, showAll]);

  const radarData = useMemo(() => {
    const seen = new Map();
    return activeSubjects.map((item) => {
      let subject = formatRadarSubject(item.label);
      if (seen.has(subject)) {
        const count = seen.get(subject) + 1;
        seen.set(subject, count);
        subject = `${subject} (${count})`;
      } else {
        seen.set(subject, 1);
      }
      return {
        subject,
        accuracy: Math.round(Number(item.accuracyRate || 0) * 100),
        coverage: Math.round(Number(item.coverageRate || 0) * 100),
        fullName: item.label,
        attemptedCount: Number(item.attemptedCount || 0),
        correctAttempts: Number(item.correctAttempts || 0),
        attemptedQuestions: Number(item.attemptedQuestions || 0),
        availableQuestions: Number(item.availableQuestions || 0),
      };
    });
  }, [activeSubjects]);

  if (radarData.length < 3) return null;

  return (
    <div className="space-y-3">
      {canToggle && (
        <div className="flex items-center justify-between text-xs px-1">
          <span className="text-[color:var(--color-text-muted)] font-medium">
            Showing {activeSubjects.length} of {data.length} subjects
          </span>
          <div className="inline-flex rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setShowAll(false)}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                !showAll
                  ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-sm font-semibold"
                  : "text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
              }`}
            >
              Attempted ({attemptedSubjects.length})
            </button>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                showAll
                  ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-sm font-semibold"
                  : "text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
              }`}
            >
              All ({data.length})
            </button>
          </div>
        </div>
      )}

      <div className="h-[280px] sm:h-[340px] w-full min-w-0 overflow-hidden">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="62%">
            <PolarGrid stroke={chartTheme.grid} strokeWidth={1} strokeDasharray="3 3" />
            <PolarAngleAxis
              dataKey="subject"
              tick={{ fontSize: 10, fill: chartTheme.tick, fontWeight: 500 }}
            />
            <PolarRadiusAxis
              domain={[0, 100]}
              axisLine={false}
              tick={{ fontSize: 10, fill: chartTheme.tickSecondary }}
            />
            <RechartsTooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const item = payload[0].payload;
                return (
                  <div
                    className="rounded-xl p-3.5 text-xs shadow-xl backdrop-blur"
                    style={{
                      backgroundColor: "var(--chart-tooltip-bg)",
                      border: "1px solid var(--chart-tooltip-border)",
                    }}
                  >
                    <p
                      className="font-semibold text-sm mb-2"
                      style={{ color: "var(--chart-tooltip-text)" }}
                    >
                      {item.fullName}
                    </p>
                    <div className="space-y-1.5">
                      <div
                        className="flex items-center justify-between gap-4"
                        style={{ color: "var(--chart-tooltip-muted)" }}
                      >
                        <span className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: chartTheme.seriesAccuracy }}
                          />
                          Accuracy:
                        </span>
                        <span
                          className="font-semibold"
                          style={{ color: "var(--chart-tooltip-text)" }}
                        >
                          {item.accuracy}% ({item.correctAttempts}/{item.attemptedCount} attempts)
                        </span>
                      </div>
                      <div
                        className="flex items-center justify-between gap-4"
                        style={{ color: "var(--chart-tooltip-muted)" }}
                      >
                        <span className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: chartTheme.seriesCoverage }}
                          />
                          Coverage:
                        </span>
                        <span
                          className="font-semibold"
                          style={{ color: "var(--chart-tooltip-text)" }}
                        >
                          {item.coverage}% ({item.attemptedQuestions}/{item.availableQuestions} questions)
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />
            <Radar
              name="Accuracy"
              dataKey="accuracy"
              stroke={chartTheme.seriesAccuracy}
              fill={chartTheme.seriesAccuracy}
              fillOpacity={0.25}
              strokeWidth={2.5}
              dot={{
                r: 3.5,
                fill: chartTheme.seriesAccuracy,
                stroke: chartTheme.tooltipBg,
                strokeWidth: 1.5,
              }}
              isAnimationActive={false}
            />
            <Radar
              name="Coverage"
              dataKey="coverage"
              stroke={chartTheme.seriesCoverage}
              fill={chartTheme.seriesCoverage}
              fillOpacity={0.12}
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={{
                r: 2.5,
                fill: chartTheme.seriesCoverage,
              }}
              isAnimationActive={false}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-6 pt-1 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: chartTheme.seriesAccuracy }}>
          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: chartTheme.seriesAccuracy }} />
          Accuracy (Solid)
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: chartTheme.seriesCoverage }}>
          <span className="w-3.5 h-0.5 border-t-2 border-dashed" style={{ borderColor: chartTheme.seriesCoverage }} />
          Coverage (Dashed)
        </span>
      </div>
    </div>
  );
};

/* ── Correct/Incorrect Pie ──────────────────────────────────────────────── */

const CorrectIncorrectPie = ({ correct, incorrect }) => {
  const chartTheme = useChartTheme();
  const total = correct + incorrect;
  const pieData = [
    { name: "Correct", value: correct, fill: chartTheme.seriesCorrect },
    { name: "Incorrect", value: incorrect, fill: chartTheme.seriesIncorrect },
  ];
  if (total === 0) return null;

  return (
    <div className="h-[200px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={pieData}
            dataKey="value"
            cx="50%"
            cy="50%"
            innerRadius={50}
            outerRadius={75}
            paddingAngle={3}
            strokeWidth={0}
          >
            {pieData.map((entry, index) => (
              <Cell key={index} fill={entry.fill} />
            ))}
          </Pie>
          <RechartsTooltip content={<ChartTooltip />} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
};

/* ── Subject detail card (collapsible) ──────────────────────────────────── */

const TimeTrendChart = ({ data = [], practiceEvents = null, onSelectBucket = null }) => {
  const chartTheme = useChartTheme();
  const hasEvents = Array.isArray(practiceEvents);
  const [rangeMode, setRangeMode] = useState("14d"); // "14d" | "30d" | "12w"

  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const chartEndDateKey = useMemo(() => {
    if (!hasEvents) return todayKey;
    const latest = getLatestActiveDateKey(practiceEvents);
    if (!latest) return todayKey;
    if (rangeMode === "12w") {
      const oldestVisible = addDaysToDateKey(getWeekRangeForDateKey(todayKey).startDateKey, -11 * 7);
      return latest < oldestVisible ? latest : todayKey;
    }
    const days = rangeMode === "30d" ? 30 : 14;
    const oldestVisible = addDaysToDateKey(todayKey, -(days - 1));
    return latest < oldestVisible ? latest : todayKey;
  }, [hasEvents, practiceEvents, rangeMode, todayKey]);

  const chartData = useMemo(() => {
    if (hasEvents) {
      if (rangeMode === "12w") {
        return buildWeeklySeries(practiceEvents, { endDateKey: chartEndDateKey, weeks: 12 });
      }
      const days = rangeMode === "30d" ? 30 : 14;
      return buildDailySeries(practiceEvents, { endDateKey: chartEndDateKey, days });
    }
    return [...data]
      .slice(-14)
      .map((entry) => {
        const attempts = Number(entry.attempts || 0);
        const correct = Number(entry.correct || 0);
        const wrong = Math.max(0, attempts - correct);
        return {
          key: entry.date,
          dateKey: entry.date,
          label: entry.date ? entry.date.slice(5) : "",
          right: correct,
          wrong,
          total: attempts,
          accuracyPercent: Math.round(Number(entry.accuracyRate || 0) * 100),
          averageDurationMs: Number(entry.averageDurationMs || 0),
        };
      });
  }, [data, hasEvents, practiceEvents, rangeMode, chartEndDateKey]);

  const hasAnyActivity = useMemo(
    () => chartData.some((item) => Number(item.total || 0) > 0),
    [chartData]
  );

  const handleBarClick = useCallback((entry) => {
    if (typeof onSelectBucket !== "function") return;
    const payload = entry?.payload || entry;
    const dateKey = String(payload?.dateKey || "").trim();
    if (!dateKey || Number(payload?.total || 0) <= 0) return;
    onSelectBucket({
      period: rangeMode === "12w" ? "week" : "day",
      dateKey,
    });
  }, [onSelectBucket, rangeMode]);

  if (!hasAnyActivity) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-2xl border border-dashed border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-4 text-center text-xs sm:text-sm text-[color:var(--color-text-muted)]">
        Timed attempt trends will appear after your next practice or mock submission.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {hasEvents && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs text-[color:var(--color-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" aria-hidden="true" />
              Right
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
              Wrong
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: chartTheme.seriesAccuracy }} aria-hidden="true" />
              Accuracy %
            </span>
          </div>
          <div
            className="inline-flex items-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-0.5 text-xs font-semibold"
            role="group"
            aria-label="Practice trend range"
          >
            {[
              { id: "14d", label: "14D" },
              { id: "30d", label: "30D" },
              { id: "12w", label: "Weekly" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeMode(opt.id)}
                className={`rounded-md px-2.5 py-1 transition-colors tabular-nums ${
                  rangeMode === opt.id
                    ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-xs"
                    : "text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="h-[260px] sm:h-[300px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart
            data={chartData}
            margin={{ top: 12, right: 8, left: -20, bottom: 5 }}
            onClick={onSelectBucket ? (state) => {
              const idx = state?.activeTooltipIndex;
              if (typeof idx === "number" && chartData[idx]) {
                handleBarClick(chartData[idx]);
              }
            } : undefined}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: chartTheme.tick }}
              interval={rangeMode === "30d" ? 4 : "preserveStartEnd"}
            />
            <YAxis
              yAxisId="count"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: chartTheme.tick }}
              allowDecimals={false}
            />
            <YAxis
              yAxisId="accuracy"
              orientation="right"
              domain={[0, 100]}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: chartTheme.tick }}
              tickFormatter={(val) => `${val}%`}
              width={38}
            />
            <RechartsTooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) {
                  return null;
                }
                const item = payload[0].payload;
                return (
                  <div className="rounded-xl p-3 text-xs shadow-xl backdrop-blur tabular-nums" style={{ backgroundColor: "var(--chart-tooltip-bg)", border: "1px solid var(--chart-tooltip-border)" }}>
                    <p className="font-semibold text-sm mb-1.5" style={{ color: "var(--chart-tooltip-text)" }}>
                      {item.rangeLabel || item.dateKey}
                    </p>
                    <p className="flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
                      Right: <span className="font-semibold text-emerald-500">{item.right}</span>
                    </p>
                    <p className="flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
                      Wrong: <span className="font-semibold text-rose-500">{item.wrong}</span>
                    </p>
                    <p className="flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
                      Accuracy: <span className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>{formatPercent(item.accuracyPercent)}</span>
                    </p>
                    {item.averageDurationMs > 0 && (
                      <p className="flex justify-between gap-4" style={{ color: "var(--chart-tooltip-muted)" }}>
                        Avg time: <span className="font-semibold" style={{ color: "var(--chart-tooltip-text)" }}>{formatDuration(item.averageDurationMs)}</span>
                      </p>
                    )}
                    {onSelectBucket && item.total > 0 && (
                      <p className="mt-1.5 pt-1 border-t border-[color:var(--color-border)] text-[11px] font-medium" style={{ color: "var(--color-primary)" }}>
                        Click to open in Practice Log →
                      </p>
                    )}
                  </div>
                );
              }}
            />
            <Bar
              yAxisId="count"
              dataKey="right"
              name="Right"
              stackId="attempts"
              fill="#10b981"
              radius={[0, 0, 0, 0]}
              cursor={onSelectBucket ? "pointer" : "default"}
              onClick={handleBarClick}
            />
            <Bar
              yAxisId="count"
              dataKey="wrong"
              name="Wrong"
              stackId="attempts"
              fill="#f43f5e"
              radius={[4, 4, 0, 0]}
              cursor={onSelectBucket ? "pointer" : "default"}
              onClick={handleBarClick}
            />
            <Line
              yAxisId="accuracy"
              type="monotone"
              dataKey="accuracyPercent"
              name="Accuracy"
              stroke={chartTheme.seriesAccuracy}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

const DifficultyBadge = ({ label = "Unrated", score = 0 }) => {
  const normalized = String(label || "Unrated");
  const tone = normalized === "Hard"
    ? { borderColor: "var(--color-danger-border)", backgroundColor: "var(--color-danger-soft)", color: "var(--color-danger-text)" }
    : normalized === "Medium"
      ? { borderColor: "var(--color-warning-border)", backgroundColor: "var(--color-warning-soft)", color: "var(--color-warning-text)" }
      : normalized === "Light"
        ? { borderColor: "var(--color-success-border)", backgroundColor: "var(--color-success-soft)", color: "var(--color-success-text)" }
        : { borderColor: "var(--color-neutral-border)", backgroundColor: "var(--color-neutral-soft)", color: "var(--color-neutral-text)" };

  return (
    <span className="inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em]" style={tone}>
      {normalized}{Number(score) > 0 ? ` ${Math.round(score)}` : ""}
    </span>
  );
};

const SubjectDetailCard = ({ item, defaultOpen = false }) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const tone = getAccuracyTone(item.accuracyRate);

  return (
    <div className={`rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] overflow-hidden transition-all ${isOpen ? "shadow-md" : "shadow-[var(--shadow-soft)]"}`}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[color:var(--color-surface-muted)] transition-colors"
        style={{ background: `linear-gradient(90deg, ${tone.soft}, transparent)` }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: tone.color }}
          />
          <div className="min-w-0">
            <p className="text-base font-semibold text-[color:var(--color-text)] truncate">{item.label}</p>
            <p className="text-xs text-[color:var(--color-text-muted)] mt-0.5">
              {formatNumber(item.attemptedCount)} attempts · {formatPercent(item.coverageRate * 100)} covered
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span
            className="rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{ backgroundColor: tone.soft, color: tone.text }}
          >
            {tone.label}
          </span>
          <span className="text-lg font-bold" style={{ color: tone.color }}>
            {formatPercent(item.accuracyRate * 100)}
          </span>
          {isOpen ? <FaChevronUp className="text-xs text-[color:var(--color-text-muted)]" /> : <FaChevronDown className="text-xs text-[color:var(--color-text-muted)]" />}
        </div>
      </button>

      {isOpen && (
        <div className="px-4 py-4 bg-[color:var(--color-surface)] border-t border-[color:var(--color-border)]">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[color:var(--color-surface-muted)] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--color-text-muted)]">Accuracy</p>
              <p className="text-lg font-bold text-[color:var(--color-text)]">{formatPercent(item.accuracyRate * 100)}</p>
            </div>
            <div className="rounded-xl bg-[color:var(--color-surface-muted)] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--color-text-muted)]">Coverage</p>
              <p className="text-lg font-bold text-[color:var(--color-text)]">{formatPercent(item.coverageRate * 100)}</p>
            </div>
            <div className="rounded-xl bg-[color:var(--color-success-soft)] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--color-success-text)]">Correct</p>
              <p className="text-lg font-bold text-[color:var(--color-success-text)]">{formatNumber(item.correctAttempts)}</p>
            </div>
            <div className="rounded-xl bg-[color:var(--color-danger-soft)] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--color-danger-text)]">Incorrect</p>
              <p className="text-lg font-bold text-[color:var(--color-danger-text)]">{formatNumber(item.incorrectAttempts)}</p>
            </div>
          </div>
          <AccuracyBar accuracyRate={item.accuracyRate} className="mt-3" />
          {item.recentMistakeStreak > 0 && (
            <p className="mt-2 text-xs text-[color:var(--color-danger-text)] flex items-center gap-1">
              <FaFireAlt /> {item.recentMistakeStreak} consecutive mistake{item.recentMistakeStreak > 1 ? "s" : ""} recently
            </p>
          )}
        </div>
      )}
    </div>
  );
};


/* ── Subject progress rings ────────────────────────────────────────────── */

const SubjectProgressRings = ({ subjects = [] }) => {
  if (subjects.length === 0) return null;

  return (
    <div className="grid gap-3 sm:gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {subjects.map((item, index) => {
        const coveragePercent = Math.round((item.coverageRate || 0) * 100);
        const accuracyPercent = Math.round((item.accuracyRate || 0) * 100);
        const tone = getAccuracyTone(item.accuracyRate);
        const staggerClass = `stagger-card-${Math.min(5, (index % 5) + 1)}`;
        return (
          <div
            key={item.key}
            className={`${staggerClass} flex flex-col items-center justify-between gap-2.5 rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3 sm:p-3.5 transition-all hover:scale-[1.02] shadow-[var(--shadow-soft)]`}
          >
            <ProgressRing
              value={coveragePercent}
              size={64}
              strokeWidth={6}
              color={tone.color}
              sublabel="Coverage"
            />
            <div className="w-full text-center">
              <p
                className="text-xs font-semibold text-[color:var(--color-text)] leading-snug line-clamp-2 min-h-[2rem] flex items-center justify-center"
                title={item.label}
              >
                {item.label}
              </p>
              <div className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-full bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[10px] text-[color:var(--color-text-muted)] w-full">
                <span className="font-bold tabular-nums" style={{ color: tone.color }}>
                  {accuracyPercent}%
                </span>
                <span className="opacity-75">acc</span>
                <span className="opacity-40">·</span>
                <span className="tabular-nums opacity-90">
                  {formatNumber(item.attemptedQuestions)}/{formatNumber(item.availableQuestions)}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

/* ── Focus areas (weak topic recommendations) ──────────────────────────── */

const FocusAreas = ({ subtopics = [] }) => {
  const [showAll, setShowAll] = useState(false);

  const allWeakSubtopics = useMemo(() =>
    subtopics
      .filter((st) => Number(st.attemptedCount || 0) > 0 && Number(st.accuracyRate || 0) < 0.6)
      .sort((a, b) => {
        if (a.accuracyRate !== b.accuracyRate) return a.accuracyRate - b.accuracyRate;
        return Number(b.attemptedCount || 0) - Number(a.attemptedCount || 0);
      }),
    [subtopics]
  );

  const displayedSubtopics = useMemo(() =>
    showAll ? allWeakSubtopics : allWeakSubtopics.slice(0, 4),
    [allWeakSubtopics, showAll]
  );

  if (allWeakSubtopics.length === 0) {
    return (
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] dark:bg-emerald-950/20 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
            <FaCheckCircle className="text-lg" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[color:var(--color-text)]">
              All Practiced Subtopics Above 60% Accuracy
            </p>
            <p className="text-xs text-[color:var(--color-text-muted)] mt-0.5">
              No weak areas detected. Continue practicing new topics to maintain broad syllabus coverage.
            </p>
          </div>
        </div>
        <Link
          to={PRACTICE_ROUTE}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[color:var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)] shadow-sm shrink-0 self-stretch sm:self-auto justify-center"
        >
          Explore Topics <FaArrowRight className="text-[10px]" />
        </Link>
      </div>
    );
  }

  // Multi-subtopic practice URL for top weak areas
  const topWeak = allWeakSubtopics.slice(0, 3);
  const weakSubjects = Array.from(new Set(topWeak.map((st) => st.subjectSlug))).join(",");
  const weakSubtopicSlugs = topWeak
    .map((st) => st.subtopicSlug || (st.subjectSlug ? st.key.slice(st.subjectSlug.length + 1) : st.key.split(":")[1] || ""))
    .filter(Boolean)
    .join(",");
  const practiceAllWeakUrl = `${PRACTICE_ROUTE}?subjects=${encodeURIComponent(weakSubjects)}&subtopics=${encodeURIComponent(weakSubtopicSlugs)}&hideSolved=1`;

  return (
    <div className="space-y-3">
      {allWeakSubtopics.length > 1 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)]">
          <div className="text-xs text-[color:var(--color-text-muted)]">
            <span className="font-bold text-[color:var(--color-text)]">{allWeakSubtopics.length} subtopics</span> below 60% proficiency threshold.
          </div>
          <Link
            to={practiceAllWeakUrl}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[color:var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)] shadow-xs shrink-0"
          >
            Practice Top Weak Areas <FaArrowRight className="text-[10px]" />
          </Link>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {displayedSubtopics.map((st) => {
          const accuracyPercent = Math.round(Number(st.accuracyRate || 0) * 100);
          const tone = getAccuracyTone(st.accuracyRate);
          const subtopicSlug = st.subtopicSlug || (st.subjectSlug ? st.key.slice(st.subjectSlug.length + 1) : st.key.split(":")[1] || "");
          const practiceUrl = `${PRACTICE_ROUTE}?subjects=${encodeURIComponent(st.subjectSlug)}&subtopics=${encodeURIComponent(subtopicSlug)}&hideSolved=1`;
          const mistakeCount = Math.max(0, Number(st.attemptedCount || 0) - Number(st.correctAttempts || 0));
          const unattemptedQuestions = Math.max(0, Number(st.availableQuestions || 0) - Number(st.attemptedQuestions || 0));

          return (
            <div
              key={st.key}
              className="flex flex-col justify-between rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 transition-all hover:border-[color:var(--color-primary-border)] hover:shadow-md group shadow-[var(--shadow-soft)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] border border-[color:var(--color-border)] truncate max-w-[65%]">
                    {st.subjectLabel}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold"
                    style={{ backgroundColor: `${tone.color}18`, color: tone.color }}
                  >
                    {accuracyPercent}%
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-[color:var(--color-text)] group-hover:text-[color:var(--color-primary)] transition-colors truncate" title={st.label}>
                  {st.label}
                </h3>

                {/* Accuracy mini bar */}
                <div className="mt-2.5 mb-2">
                  <div className="h-1.5 w-full rounded-full bg-[color:var(--color-surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(4, accuracyPercent)}%`, backgroundColor: tone.color }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[color:var(--color-text-muted)]">
                  <span>
                    {Number(st.correctAttempts || 0)}/{Number(st.attemptedCount || 0)} correct
                    {mistakeCount > 0 && <span className="text-rose-500 dark:text-rose-400 font-medium ml-1">({mistakeCount} {mistakeCount === 1 ? "miss" : "misses"})</span>}
                  </span>
                  {unattemptedQuestions > 0 && (
                    <span>{unattemptedQuestions} new left</span>
                  )}
                </div>
              </div>

              <div className="mt-3.5 pt-2.5 border-t border-[color:var(--color-border)] flex items-center justify-end">
                <Link
                  to={practiceUrl}
                  className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-lg text-xs font-semibold text-[color:var(--color-primary)] hover:bg-[color:var(--color-primary-soft)] transition-colors"
                >
                  Practice <FaArrowRight className="text-[9px] group-hover:translate-x-0.5 transition-transform" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {allWeakSubtopics.length > 4 && (
        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-xs font-semibold text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)] transition-colors shadow-xs"
          >
            {showAll ? "Show Top 4 Priority" : `View all ${allWeakSubtopics.length} weak topics`}
          </button>
        </div>
      )}
    </div>
  );
};

/* ── Smart Practice Banner ──────────────────────────────────────────────── */

const SmartPracticeBanner = ({ subtopics = [], reviewQueue = [] }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { startReviewSession } = useSession();
  const { getQuestionById } = useFilterActions();

  const weakSubtopics = useMemo(() =>
    subtopics.filter((st) => st.attemptedCount > 0 && st.accuracyRate < 0.6),
    [subtopics]
  );
  
  const hasReviewDue = reviewQueue.length > 0;
  const hasWeakAreas = weakSubtopics.length > 0;
  
  const handleStartReview = useCallback((e) => {
    if (e && typeof e.preventDefault === "function") {
      e.preventDefault();
    }
    if (!hasReviewDue || reviewQueue.length === 0) return;
    const initialKey = reviewQueue[0].storageKey;
    const questionPool = reviewQueue
      .map((item) => (getQuestionById ? getQuestionById(item.storageKey) : null) || { question_uid: item.storageKey })
      .filter(Boolean);
    if (typeof startReviewSession === "function") {
      startReviewSession(questionPool, initialKey);
    }
    navigate(buildSolvePath(initialKey), {
      state: { returnTo: `${location.pathname}${location.search}` },
    });
  }, [hasReviewDue, reviewQueue, getQuestionById, startReviewSession, navigate, location.pathname, location.search]);

  if (!hasReviewDue && !hasWeakAreas) return null;

  // Build the multi-subtopic URL for the weakest areas (max 3 to avoid giant URLs)
  const topWeak = weakSubtopics.slice(0, 3);
  const weakSubjects = Array.from(new Set(topWeak.map((st) => st.subjectSlug))).join(",");
  const weakSubtopicSlugs = topWeak
    .map((st) => st.subtopicSlug || (st.subjectSlug ? st.key.slice(st.subjectSlug.length + 1) : st.key.split(":")[1] || ""))
    .filter(Boolean)
    .join(",");
  const practiceWeakUrl = `${PRACTICE_ROUTE}?subjects=${encodeURIComponent(weakSubjects)}&subtopics=${encodeURIComponent(weakSubtopicSlugs)}&hideSolved=1`;
  
  const reviewUrl = hasReviewDue ? buildSolvePath(reviewQueue[0].storageKey) : "#";

  return (
    <div className={`grid gap-4 ${hasReviewDue && hasWeakAreas ? "sm:grid-cols-2" : "sm:grid-cols-1"}`}>
      {hasReviewDue && (
        <section className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <FaCalendarCheck className="text-[color:var(--color-text-muted)] text-lg" />
              <h2 className="text-lg font-semibold text-[color:var(--color-text)]">Spaced Repetition</h2>
            </div>
            <p className="text-sm text-[color:var(--color-text-muted)] mb-4">
              <strong className="text-[color:var(--color-text)] font-bold">{reviewQueue.length}</strong> questions are due for review today to maintain your memory retention.
            </p>
          </div>
          <Link
            to={reviewUrl}
            onClick={handleStartReview}
            className="inline-flex w-full justify-center items-center gap-2 rounded-lg bg-[color:var(--color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[color:var(--color-primary-hover)] cursor-pointer"
          >
            Start Review <FaArrowRight />
          </Link>
        </section>
      )}
      
      {hasWeakAreas && (
        <section className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <FaBullseye className="text-[color:var(--color-text-muted)] text-lg" />
              <h2 className="text-lg font-semibold text-[color:var(--color-text)]">Practice Weak Areas</h2>
            </div>
            <p className="text-sm text-[color:var(--color-text-muted)] mb-4">
              You have <strong className="text-[color:var(--color-text)] font-bold">{weakSubtopics.length}</strong> subtopics with accuracy below 60%. Focus on unsolved questions to improve.
            </p>
          </div>
          <Link
            to={practiceWeakUrl}
            className="inline-flex w-full justify-center items-center gap-2 rounded-lg bg-[color:var(--color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[color:var(--color-primary-hover)]"
          >
            Auto-filter Practice <FaArrowRight />
          </Link>
        </section>
      )}
    </div>
  );
};

/* ── Year Coverage Grid ─────────────────────────────────────────────────── */

const YearCoverageGrid = ({ years = [] }) => {
  if (years.length === 0) return null;
  
  // Create decade groups
  const decades = {};
  years.forEach(year => {
    const decade = Math.floor(Number(year.key) / 10) * 10;
    if (!decades[decade]) decades[decade] = [];
    decades[decade].push(year);
  });

  return (
    <section className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-4 sm:p-5 shadow-[var(--shadow-card)]">
      <h2 className="text-base sm:text-lg font-semibold text-[color:var(--color-text)]">Decade &amp; Year Breakdown</h2>
      <p className="mt-0.5 text-xs sm:text-sm text-[color:var(--color-text-muted)] mb-4">
        Ensure you have solved questions from all recent exam years.
      </p>
      
      <div className="space-y-5">
        {Object.entries(decades).sort(([a], [b]) => Number(b) - Number(a)).map(([decade, decadeYears]) => (
          <div key={decade}>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[color:var(--color-text-muted)] mb-2.5 tabular-nums">{decade}s</h3>
            <div className="grid gap-2 sm:gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {decadeYears.sort((a, b) => Number(b.key) - Number(a.key)).map(year => {
                const coveragePercent = Math.round((year.coverageRate || 0) * 100);
                const isZero = coveragePercent === 0;
                const accuracyPercent = Math.round((year.accuracyRate || 0) * 100);
                const practiceUrl = `${PRACTICE_ROUTE}?years=${year.key}&hideSolved=1`;
                
                return (
                  <Link
                    key={year.key}
                    to={practiceUrl}
                    className={`group block rounded-xl border p-2.5 sm:p-3 transition-all ${
                      isZero 
                        ? "border-dashed border-[color:var(--color-border)] bg-transparent hover:border-[color:var(--color-primary-border)] hover:bg-[color:var(--color-surface-muted)]" 
                        : "border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] hover:border-[color:var(--color-primary)] hover:shadow-xs"
                    }`}
                  >
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="font-bold tabular-nums text-xs sm:text-sm text-[color:var(--color-text)]">{year.key}</span>
                      <span className="text-[10px] font-semibold tabular-nums text-[color:var(--color-text-muted)]">{coveragePercent}% cov</span>
                    </div>
                    <div className="w-full h-1.5 bg-[color:var(--color-border)] rounded-full mb-1.5 overflow-hidden">
                      <div 
                        className="h-full bg-[color:var(--color-primary)] rounded-full transition-all duration-300" 
                        style={{ width: `${coveragePercent}%` }}
                      />
                    </div>
                    {!isZero && (
                      <div className="flex justify-between items-center text-[10px] tabular-nums">
                        <span className="text-[color:var(--color-text-muted)]">{year.attemptedQuestions}/{year.availableQuestions} Qs</span>
                        <span className="font-bold" style={{ color: getAccuracyTone(year.accuracyRate).color }}>{accuracyPercent}% acc</span>
                      </div>
                    )}
                    {isZero && (
                      <div className="text-[10px] text-[color:var(--color-text-muted)] text-center tabular-nums">
                        {year.availableQuestions} Qs available
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

/* ── Year-wise Accuracy Trend ───────────────────────────────────────────── */

const YearAccuracyTrend = ({ years = [] }) => {
  const chartData = useMemo(() => {
    return years
      .filter(y => y.attemptedCount > 0)
      .map(y => ({
        year: y.key,
        accuracy: Math.round((y.accuracyRate || 0) * 100)
      }))
      .sort((a, b) => Number(a.year) - Number(b.year));
  }, [years]);
  
  const theme = useChartTheme();

  if (chartData.length < 3) return null;

  return (
    <section className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-4 sm:p-5 shadow-[var(--shadow-card)]">
      <h2 className="text-base sm:text-lg font-semibold text-[color:var(--color-text)]">Year-wise Accuracy Trend</h2>
      <p className="mt-0.5 text-xs sm:text-sm text-[color:var(--color-text-muted)] mb-4">
        Exam question solving performance across recent GATE examination cycles.
      </p>
      
      <div className="h-60 sm:h-72 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={chartData} margin={{ top: 5, right: 15, left: -15, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme.grid} />
            <XAxis 
              dataKey="year" 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 11, fill: theme.text }} 
              dy={10} 
            />
            <YAxis 
              domain={[0, 100]} 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 11, fill: theme.text }} 
              dx={-5} 
              tickFormatter={(val) => `${val}%`} 
            />
            <RechartsTooltip content={<ChartTooltip />} />
            <Line 
              type="monotone" 
              dataKey="accuracy" 
              name="Accuracy" 
              stroke="var(--chart-series-primary, #6366f1)" 
              strokeWidth={3}
              dot={{ r: 4, fill: "var(--chart-series-primary, #6366f1)", strokeWidth: 2, stroke: "var(--color-surface)" }}
              activeDot={{ r: 6 }} 
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
};

/* ── Overview tab ───────────────────────────────────────────────────────── */

const OverviewTab = ({ insights = {}, summary = {}, onOpenPracticeLog = null }) => {
  const subjectsList = Array.isArray(insights?.subjects) ? insights.subjects : [];
  const subtopicsList = Array.isArray(insights?.subtopics) ? insights.subtopics : [];
  const reviewQueueList = Array.isArray(insights?.reviewQueue) ? insights.reviewQueue : [];
  const [subjectSortOption, setSubjectSortOption] = useSubjectProgressSort();

  const todayStats = useMemo(() => {
    const todayKey = toDateKey(new Date());
    if (Array.isArray(insights?.practiceEvents)) {
      const todayEvents = filterPracticeEvents(insights.practiceEvents, {
        period: "day",
        dateKey: todayKey,
        todayKey,
      });
      if (todayEvents.length === 0) return { count: 0, accuracyPercent: 0, todayKey };
      const agg = aggregatePracticePeriod(todayEvents);
      return {
        count: agg.totals.uniqueQuestionCount,
        accuracyPercent: Math.round(agg.totals.accuracyRate * 100),
        todayKey,
      };
    }
    const timeline = Array.isArray(insights?.attemptTimeline) ? insights.attemptTimeline : [];
    const todayEntry = timeline.find((entry) => entry?.date === todayKey);
    if (!todayEntry || Number(todayEntry.attempts || 0) <= 0) {
      return { count: 0, accuracyPercent: 0, todayKey };
    }
    return {
      count: Number(todayEntry.attempts || 0),
      accuracyPercent: Math.round(Number(todayEntry.accuracyRate || 0) * 100),
      todayKey,
    };
  }, [insights?.practiceEvents, insights?.attemptTimeline]);

  const sortedSubjectsList = useMemo(() => {
    return sortSubjectProgress(subjectsList, subjectSortOption);
  }, [subjectsList, subjectSortOption]);

  const totalCorrect = useMemo(() =>
    subjectsList.reduce((sum, s) => sum + (Number(s?.correctAttempts) || 0), 0)
  , [subjectsList]);
  const totalIncorrect = useMemo(() =>
    subjectsList.reduce((sum, s) => sum + (Number(s?.incorrectAttempts) || 0), 0)
  , [subjectsList]);

  const allBranchGaSummary = insights?.allBranchGaSummary || null;
  const shouldShowAllBranchGaCard = Boolean(
    allBranchGaSummary &&
      (allBranchGaSummary.attemptedQuestions > 0 ||
        allBranchGaSummary.solvedQuestions > 0 ||
        (allBranchGaSummary.enabled && allBranchGaSummary.totalDistinct > 0))
  );

  return (
    <div className="space-y-6">
      {/* Stat cards row */}
      <div className={`grid gap-2.5 sm:gap-3 grid-cols-2 md:grid-cols-3 ${summary.mockAttemptedQuestionCount > 0 ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
        <div className="stagger-card-1">
          <StatCard
            label="Attempted"
            value={formatNumber(summary.attemptedQuestionCount)}
            icon={FaEye}
            accent="sky"
            sublabel="questions tried"
          />
        </div>
        <div className="stagger-card-2">
          <StatCard
            label="Avg Accuracy"
            value={formatPercent(summary.overallAccuracyRate * 100)}
            icon={FaBullseye}
            accent={summary.overallAccuracyRate >= 0.7 ? "emerald" : summary.overallAccuracyRate >= 0.5 ? "amber" : "rose"}
            sublabel="across submissions"
          />
        </div>
        <div className="stagger-card-3">
          <StatCard
            label="Correct"
            value={formatNumber(totalCorrect)}
            icon={FaCheckCircle}
            accent="emerald"
            sublabel={`of ${formatNumber(totalCorrect + totalIncorrect)} submissions`}
          />
        </div>
        <div className="stagger-card-4">
          <StatCard
            label="Due Review"
            value={formatNumber(summary.dueReviewCount)}
            icon={FaCalendarCheck}
            accent={summary.dueReviewCount > 0 ? "amber" : "emerald"}
            sublabel="questions ready"
          />
        </div>
        <div className={`stagger-card-5 ${summary.mockAttemptedQuestionCount > 0 ? "" : "col-span-2 sm:col-span-1"}`}>
          <StatCard
            label="Avg Time"
            value={formatDurationExact(summary.averageDurationMs) || "0m"}
            icon={FaClock}
            accent="violet"
            sublabel="per timed attempt"
            isWideOnMobile={summary.mockAttemptedQuestionCount <= 0}
          />
        </div>
        {summary.mockAttemptedQuestionCount > 0 ? (
          <div>
            <StatCard
              label="Mock Attempts"
              value={formatNumber(summary.mockAttemptedQuestionCount)}
              icon={FaHistory}
              accent="sky"
              sublabel={`${formatPercent(summary.mockAccuracyRate * 100)} accuracy`}
            />
          </div>
        ) : null}
      </div>

      {/* Quiet single-line jump to today's Practice Log */}
      {todayStats.count > 0 && typeof onOpenPracticeLog === "function" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-2.5 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[color:var(--color-text-muted)] tabular-nums">
            <span className="font-semibold text-[color:var(--color-text)]">Today:</span>
            <span>{todayStats.count} {todayStats.count === 1 ? "Q" : "Qs"}</span>
            <span aria-hidden="true">·</span>
            <span>{todayStats.accuracyPercent}% accuracy</span>
          </div>
          <button
            type="button"
            onClick={() => onOpenPracticeLog({ period: "day", dateKey: todayStats.todayKey })}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[color:var(--color-primary)] hover:underline whitespace-nowrap"
          >
            <span>Review today&rsquo;s practice</span>
            <FaArrowRight className="text-[10px]" />
          </button>
        </div>
      )}

      {/* Dedicated All-Branch GATE GA Summary Card (strictly separated from Special Aptitude) */}
      {shouldShowAllBranchGaCard && (
        <CollapsibleSection
          title={
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="flex items-center justify-center w-9 h-9 rounded-xl shrink-0 bg-indigo-500/10 text-indigo-500 border border-indigo-500/20">
                <FaLayerGroup className="text-base" />
              </div>
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-semibold text-[color:var(--color-text)]">
                  All-Branch GATE GA
                </h2>
                <span className="inline-flex items-center rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--color-text-muted)]">
                  GATE PYQs · Excludes Special Aptitude
                </span>
              </div>
            </div>
          }
          headerAction={
            <div className="inline-flex items-center gap-1 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold tabular-nums text-[color:var(--color-text)] whitespace-nowrap">
              {allBranchGaSummary.totalDistinct > 0 ? (
                <span>
                  {formatNumber(allBranchGaSummary.solvedQuestions)} / {formatNumber(allBranchGaSummary.totalDistinct)}
                  <span className="hidden sm:inline"> distinct solved</span>
                </span>
              ) : (
                <span>
                  {formatNumber(allBranchGaSummary.solvedQuestions)}
                  <span className="hidden sm:inline"> distinct solved</span>
                </span>
              )}
            </div>
          }
          defaultOpen={false}
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-3">
              <div className="text-[11px] font-medium text-[color:var(--color-text-muted)]">Distinct Solved</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[color:var(--color-text)]">
                {formatNumber(allBranchGaSummary.solvedQuestions)}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[color:var(--color-text-muted)]">
                {allBranchGaSummary.totalDistinct > 0
                  ? `${formatPercent((allBranchGaSummary.coverageRate || 0) * 100)} of ${formatNumber(allBranchGaSummary.totalDistinct)} groups`
                  : "Verified GA groups"}
              </div>
            </div>

            <div className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-3">
              <div className="text-[11px] font-medium text-[color:var(--color-text-muted)]">Distinct Attempted</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[color:var(--color-text)]">
                {formatNumber(allBranchGaSummary.attemptedQuestions)}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[color:var(--color-text-muted)]">
                {formatNumber(allBranchGaSummary.attemptedCount)} total submissions
              </div>
            </div>

            <div className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-3">
              <div className="text-[11px] font-medium text-[color:var(--color-text-muted)]">GA Accuracy</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[color:var(--color-text)]">
                {formatPercent((allBranchGaSummary.accuracyRate || 0) * 100)}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[color:var(--color-text-muted)]">
                {formatNumber(allBranchGaSummary.correctAttempts)} correct of{" "}
                {formatNumber((allBranchGaSummary.correctAttempts || 0) + (allBranchGaSummary.incorrectAttempts || 0))}
              </div>
            </div>

            <div className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-3">
              <div className="text-[11px] font-medium text-[color:var(--color-text-muted)]">Branches Covered</div>
              <div className="mt-1 text-sm sm:text-base font-bold uppercase text-[color:var(--color-text)] truncate">
                {Array.isArray(allBranchGaSummary.branchesCovered) && allBranchGaSummary.branchesCovered.length > 0
                  ? allBranchGaSummary.branchesCovered.join(", ").toUpperCase()
                  : "All 6 Branches"}
              </div>
              <div className="mt-0.5 text-[11px] text-[color:var(--color-text-muted)]">
                CSE · DA · EC · EE · ME · CE
              </div>
            </div>
          </div>
        </CollapsibleSection>
      )}

      {/* Subject Progress — collapsible, closed by default */}
      {subjectsList.length > 0 && (
        <CollapsibleSection
          title={
            <div className="flex items-center gap-3.5">
              <div className="flex items-center justify-center w-9 h-9 rounded-xl shrink-0 bg-sky-500/10 text-sky-500 border border-sky-500/20">
                <FaChartLine className="text-base" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-[color:var(--color-text)]">Subject Progress</h2>
              </div>
            </div>
          }
          headerAction={
            <SubjectProgressSortControl
              value={subjectSortOption}
              onChange={setSubjectSortOption}
            />
          }
          defaultOpen={false}
        >
          <SubjectProgressRings subjects={sortedSubjectsList} />
        </CollapsibleSection>
      )}

      {/* Focus Areas — collapsible, closed by default */}
      {(() => {
        const weakCount = subtopicsList.filter(
          (st) => Number(st.attemptedCount || 0) > 0 && Number(st.accuracyRate || 0) < 0.6
        ).length;
        const hasAttempts = subtopicsList.some(
          (st) => Number(st.attemptedCount || 0) > 0
        );

        if (!hasAttempts) return null;

        return (
          <CollapsibleSection
            title={
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex items-center justify-center w-9 h-9 rounded-xl shrink-0 mt-0.5 ${
                    weakCount > 0
                      ? "bg-amber-500/10 text-amber-500 border border-amber-500/20"
                      : "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                  }`}
                >
                  {weakCount > 0 ? (
                    <FaBullseye className="text-base" />
                  ) : (
                    <FaCheckCircle className="text-base" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg font-semibold text-[color:var(--color-text)]">Focus Areas</h2>
                    {weakCount > 0 ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                        {weakCount} {weakCount === 1 ? "topic needs" : "topics need"} work
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                        All strong (≥ 60%)
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-[color:var(--color-text-muted)] leading-relaxed">
                    {weakCount > 0
                      ? "Subtopics with accuracy below 60%. Targeted practice here yields maximum score gains."
                      : "Great job! All your practiced subtopics currently have 60%+ accuracy."}
                  </p>
                </div>
              </div>
            }
            defaultOpen={false}
          >
            <FocusAreas subtopics={subtopicsList} />
          </CollapsibleSection>
        );
      })()}

      {/* Smart Practice Banner — always visible */}
      <SmartPracticeBanner subtopics={subtopicsList} reviewQueue={reviewQueueList} />

      {/* All Subjects — collapsible, closed by default */}
      <CollapsibleSection
        title={
          <div className="flex items-start gap-3.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl shrink-0 mt-0.5 bg-slate-500/10 text-slate-500 border border-slate-500/20">
              <FaFilter className="text-base" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-[color:var(--color-text)]">All Subjects Breakdown</h2>
              <p className="mt-1 text-sm text-[color:var(--color-text-muted)] leading-relaxed">
                Tap any subject to inspect granular topic accuracy and error distributions.
              </p>
            </div>
          </div>
        }
        defaultOpen={false}
      >
        <div className="space-y-2">
          {subjectsList.map((item) => (
            <SubjectDetailCard key={item.key} item={item} />
          ))}
        </div>
      </CollapsibleSection>
    </div>
  );
};

/* ── Infographics tab ──────────────────────────────────────────────────── */

const InfographicsTab = ({ insights = {}, summary = {}, onOpenPracticeLog = null }) => {
  const subjectsList = Array.isArray(insights?.subjects) ? insights.subjects : [];
  const attemptTimeline = Array.isArray(insights?.attemptTimeline) ? insights.attemptTimeline : [];
  const practiceEvents = Array.isArray(insights?.practiceEvents) ? insights.practiceEvents : null;
  const years = Array.isArray(insights?.years) ? insights.years : [];

  const totalCorrect = useMemo(() =>
    subjectsList.reduce((sum, s) => sum + (Number(s?.correctAttempts) || 0), 0)
  , [subjectsList]);
  const totalIncorrect = useMemo(() =>
    subjectsList.reduce((sum, s) => sum + (Number(s?.incorrectAttempts) || 0), 0)
  , [subjectsList]);

  return (
    <div className="space-y-6">
      {/* Skill Radar — collapsible, closed by default */}
      <CollapsibleSection
        title={
          <div className="flex items-start gap-3.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl shrink-0 mt-0.5 bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/20">
              <FaCompass className="text-base" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-semibold text-[color:var(--color-text)]">Skill Radar</h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[color:var(--color-text-muted)] leading-relaxed">
                360° overview of accuracy (solid blue) and syllabus coverage (dashed purple) across subjects.
              </p>
            </div>
          </div>
        }
        defaultOpen={false}
      >
        {subjectsList.length >= 3 ? (
          <SubjectRadarChart data={subjectsList} />
        ) : (
          <div className="flex flex-col items-center gap-3 py-6">
            <CorrectIncorrectPie correct={totalCorrect} incorrect={totalIncorrect} />
            <div className="flex items-center gap-4 text-xs sm:text-sm text-[color:var(--color-text-muted)] font-medium">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: "var(--chart-series-correct, #059669)" }} />
                <span>Correct: <strong className="tabular-nums text-[color:var(--color-text)]">{formatNumber(totalCorrect)}</strong></span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: "var(--chart-series-incorrect, #e11d48)" }} />
                <span>Incorrect: <strong className="tabular-nums text-[color:var(--color-text)]">{formatNumber(totalIncorrect)}</strong></span>
              </span>
            </div>
          </div>
        )}
      </CollapsibleSection>

      {/* Practice Trend — collapsible, closed by default */}
      <CollapsibleSection
        title={
          <div className="flex items-start gap-3.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl shrink-0 mt-0.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <FaClock className="text-base" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-semibold text-[color:var(--color-text)]">Practice Trend</h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[color:var(--color-text-muted)] leading-relaxed">
                Daily attempt volume and accuracy over time from practice and mock submissions.
              </p>
            </div>
          </div>
        }
        defaultOpen={false}
      >
        <TimeTrendChart
          data={attemptTimeline}
          practiceEvents={practiceEvents}
          onSelectBucket={onOpenPracticeLog}
        />
      </CollapsibleSection>

      {/* Exam Year Coverage — collapsible, closed by default */}
      {years.length > 0 && (
        <CollapsibleSection
          title={
            <div className="flex items-start gap-3.5">
              <div className="flex items-center justify-center w-9 h-9 rounded-xl shrink-0 mt-0.5 bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                <FaHistory className="text-base" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base sm:text-lg font-semibold text-[color:var(--color-text)]">Exam Year Coverage</h2>
                <p className="mt-0.5 text-xs sm:text-sm text-[color:var(--color-text-muted)] leading-relaxed">
                  Breakdown of attempted vs total available questions across GATE exam years.
                </p>
              </div>
            </div>
          }
          defaultOpen={false}
        >
          <div className="space-y-6">
            <YearCoverageGrid years={years} />
            <YearAccuracyTrend years={years} />
          </div>
        </CollapsibleSection>
      )}
    </div>
  );
};

/* ── Practice Log tab (calm 3-band layout) ─────────────────────────────── */

const PRACTICE_LOG_PERIODS = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "30d", label: "30D" },
  { id: "all", label: "All" },
];

const PracticeLogTab = ({
  practiceEvents = [],
  overviewAttemptedCount = 0,
  initialPeriod = "day",
  initialDateKey = "",
  initialSource = "all",
  initialSubject = "all",
  onSyncUrlParams = null,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { startReviewSession } = useSession();
  const { getQuestionById } = useFilterActions();
  const dateInputRef = useRef(null);

  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const [period, setPeriod] = useState(() => (
    PRACTICE_LOG_PERIODS.some((p) => p.id === initialPeriod) ? initialPeriod : "day"
  ));
  const [selectedDateKey, setSelectedDateKey] = useState(() => (
    /^\d{4}-\d{2}-\d{2}$/.test(String(initialDateKey || "").trim())
      ? String(initialDateKey).trim()
      : todayKey
  ));
  const [sourceFilter, setSourceFilter] = useState(() => (
    ["all", "practice", "mock"].includes(initialSource) ? initialSource : "all"
  ));
  const [subjectFilter, setSubjectFilter] = useState(() => (
    initialSubject && initialSubject !== "" ? initialSubject : "all"
  ));
  const [branchFilter, setBranchFilter] = useState("all");
  const [topicFilter, setTopicFilter] = useState("all");
  const [showFilters, setShowFilters] = useState(false);
  const [subjectsOpen, setSubjectsOpen] = useState(false);
  const [outcomeFilter, setOutcomeFilter] = useState("all"); // "all" | "wrong" | "right"
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // Sync external URL jumps (e.g., from Overview or Infographics or ActivityHeatmap)
  useEffect(() => {
    const validPeriod = PRACTICE_LOG_PERIODS.some((p) => p.id === initialPeriod) ? initialPeriod : "day";
    setPeriod(validPeriod);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(initialDateKey || "").trim())) {
      setSelectedDateKey(String(initialDateKey).trim());
    }
    if (["all", "practice", "mock"].includes(initialSource)) {
      setSourceFilter(initialSource);
    }
    setSubjectFilter(initialSubject && initialSubject !== "" ? initialSubject : "all");
  }, [initialPeriod, initialDateKey, initialSource, initialSubject]);

  const syncParams = useCallback((next = {}) => {
    if (typeof onSyncUrlParams !== "function") return;
    onSyncUrlParams({
      period: next.period ?? period,
      date: next.date ?? selectedDateKey,
      source: next.source ?? sourceFilter,
      subject: next.subject ?? subjectFilter,
    });
  }, [onSyncUrlParams, period, selectedDateKey, sourceFilter, subjectFilter]);

  const weekRange = useMemo(
    () => getWeekRangeForDateKey(selectedDateKey),
    [selectedDateKey]
  );

  // Events filtered by period + source (used for summary & subject breakdown)
  const periodEvents = useMemo(() => (
    filterPracticeEvents(practiceEvents, {
      period,
      dateKey: selectedDateKey,
      weekStartKey: weekRange.startDateKey,
      source: sourceFilter,
      todayKey,
    })
  ), [practiceEvents, period, selectedDateKey, weekRange.startDateKey, sourceFilter, todayKey]);

  const periodAggregation = useMemo(
    () => aggregatePracticePeriod(periodEvents),
    [periodEvents]
  );

  // Reset invalid subject selection when changing period/source
  useEffect(() => {
    if (subjectFilter === "all") return;
    const stillExists = periodAggregation.subjects.some((s) => s.subjectSlug === subjectFilter);
    if (!stillExists) {
      setSubjectFilter("all");
    }
  }, [periodAggregation.subjects, subjectFilter]);

  // Latest active date for empty-day jump button (respects source filter)
  const latestActiveDateKey = useMemo(() => {
    const sourceScoped = filterPracticeEvents(practiceEvents, {
      period: "all",
      source: sourceFilter,
      todayKey,
    });
    return getLatestActiveDateKey(sourceScoped);
  }, [practiceEvents, sourceFilter, todayKey]);

  // Per-storageKey cache for title/branch/topic resolution (invalidated when getQuestionById changes)
  const questionMetaCacheRef = useRef({ getQuestionById: null, map: new Map() });
  if (questionMetaCacheRef.current.getQuestionById !== getQuestionById) {
    questionMetaCacheRef.current = { getQuestionById, map: new Map() };
  }

  const getQuestionMeta = useCallback((item) => {
    const cache = questionMetaCacheRef.current.map;
    const key = String(item?.storageKey || "").trim();
    if (key && cache.has(key)) {
      return cache.get(key);
    }
    const displayTitle = resolveQuestionDisplayTitle(item, getQuestionById);
    const branch = resolveQuestionBranch(item, displayTitle);
    const topics = (Array.isArray(item?.subtopics) ? item.subtopics : [])
      .map((st) => {
        const slug = String(st?.slug || st?.label || "").trim();
        const label = String(st?.label || st?.slug || "").trim();
        return slug && label ? { slug, label } : null;
      })
      .filter(Boolean);
    const meta = { displayTitle, branch, topics };
    if (key) {
      cache.set(key, meta);
    }
    return meta;
  }, [getQuestionById]);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const needsFullEnrichment = showFilters
    || branchFilter !== "all"
    || topicFilter !== "all"
    || normalizedSearch !== "";

  // Enrich all rows lazily only when Filters drawer, branch/topic filter, or search is active
  const branchOptions = useMemo(() => {
    if (!showFilters && branchFilter === "all") return [];
    const map = new Map();
    periodAggregation.questions.forEach((item) => {
      const { branch } = getQuestionMeta(item);
      const existing = map.get(branch.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(branch.key, { key: branch.key, label: branch.label, count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [periodAggregation.questions, showFilters, branchFilter, getQuestionMeta]);

  const subjectOptions = useMemo(() => {
    if (!showFilters) return [];
    const map = new Map();
    periodAggregation.questions.forEach((item) => {
      if (branchFilter !== "all" && getQuestionMeta(item).branch.key !== branchFilter) return;
      const slug = item.subjectSlug;
      const existing = map.get(slug);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(slug, { slug, label: item.subjectLabel, count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [periodAggregation.questions, showFilters, branchFilter, getQuestionMeta]);

  const topicOptions = useMemo(() => {
    if (!showFilters && topicFilter === "all") return [];
    const map = new Map();
    periodAggregation.questions.forEach((item) => {
      const meta = getQuestionMeta(item);
      if (branchFilter !== "all" && meta.branch.key !== branchFilter) return;
      if (subjectFilter !== "all" && item.subjectSlug !== subjectFilter) return;
      meta.topics.forEach((t) => {
        const existing = map.get(t.slug);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(t.slug, { slug: t.slug, label: t.label, count: 1 });
        }
      });
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [periodAggregation.questions, showFilters, branchFilter, subjectFilter, topicFilter, getQuestionMeta]);

  useEffect(() => {
    if (branchFilter !== "all" && branchOptions.length > 0 && !branchOptions.some((b) => b.key === branchFilter)) {
      setBranchFilter("all");
    }
  }, [branchOptions, branchFilter]);

  useEffect(() => {
    if (topicFilter !== "all" && topicOptions.length > 0 && !topicOptions.some((t) => t.slug === topicFilter)) {
      setTopicFilter("all");
    }
  }, [topicOptions, topicFilter]);

  const activeFilterCount = (branchFilter !== "all" ? 1 : 0)
    + (subjectFilter !== "all" ? 1 : 0)
    + (topicFilter !== "all" ? 1 : 0);

  // Question list filtered cheaply first; only resolves cached metadata when needed
  const visibleQuestions = useMemo(() => {
    let list = periodAggregation.questions;
    if (subjectFilter !== "all") {
      list = list.filter((q) => q.subjectSlug === subjectFilter);
    }
    if (outcomeFilter === "wrong") {
      list = list.filter((q) => q.outcome === "wrong");
    } else if (outcomeFilter === "right") {
      list = list.filter((q) => q.outcome === "right" || q.outcome === "recovered");
    }
    if (needsFullEnrichment) {
      if (branchFilter !== "all") {
        list = list.filter((q) => getQuestionMeta(q).branch.key === branchFilter);
      }
      if (topicFilter !== "all") {
        list = list.filter((q) => getQuestionMeta(q).topics.some((t) => t.slug === topicFilter));
      }
      if (normalizedSearch) {
        list = list.filter((item) => {
          const meta = getQuestionMeta(item);
          const key = String(item.storageKey || "").toLowerCase();
          const title = meta.displayTitle.toLowerCase();
          const subj = String(item.subjectLabel || "").toLowerCase();
          const branchLabel = meta.branch.label.toLowerCase();
          const topicLabels = meta.topics.map((t) => t.label.toLowerCase()).join(" ");
          return key.includes(normalizedSearch)
            || title.includes(normalizedSearch)
            || subj.includes(normalizedSearch)
            || branchLabel.includes(normalizedSearch)
            || topicLabels.includes(normalizedSearch);
        });
      }
    }
    return list;
  }, [periodAggregation.questions, subjectFilter, outcomeFilter, needsFullEnrichment, branchFilter, topicFilter, normalizedSearch, getQuestionMeta]);

  // Wrong questions in current view for Retry Wrong CTA
  const wrongPool = useMemo(() => {
    const list = subjectFilter !== "all"
      ? periodAggregation.questions.filter((q) => q.subjectSlug === subjectFilter)
      : periodAggregation.questions;
    return list.filter((q) => q.outcome === "wrong");
  }, [periodAggregation.questions, subjectFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [period, selectedDateKey, sourceFilter, branchFilter, subjectFilter, topicFilter, outcomeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(visibleQuestions.length / ITEMS_PER_PAGE));
  const page = Math.min(currentPage, totalPages);
  const paginatedQuestions = visibleQuestions.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handlePeriodSelect = (nextPeriod) => {
    setPeriod(nextPeriod);
    syncParams({ period: nextPeriod });
  };

  const handleStepDate = (direction) => {
    const delta = period === "week" ? direction * 7 : direction;
    const nextDate = addDaysToDateKey(selectedDateKey, delta);
    if (!nextDate || nextDate > todayKey) return;
    setSelectedDateKey(nextDate);
    syncParams({ date: nextDate });
  };

  const handleSourceChange = (nextSource) => {
    setSourceFilter(nextSource);
    syncParams({ source: nextSource });
  };

  const handleToggleSubject = (slug) => {
    const next = subjectFilter === slug ? "all" : slug;
    setSubjectFilter(next);
    setTopicFilter("all");
    syncParams({ subject: next });
  };

  const handleClearListFilters = () => {
    setBranchFilter("all");
    setSubjectFilter("all");
    setTopicFilter("all");
    syncParams({ subject: "all" });
  };

  const handleJumpToLatest = () => {
    if (!latestActiveDateKey) return;
    setPeriod("day");
    setSelectedDateKey(latestActiveDateKey);
    syncParams({ period: "day", date: latestActiveDateKey });
  };

  const handleOpenQuestion = useCallback((storageKey) => {
    navigate(buildSolvePath(storageKey), {
      state: { returnTo: `${location.pathname}${location.search}` },
    });
  }, [navigate, location.pathname, location.search]);

  const handleRetryWrong = useCallback(() => {
    if (wrongPool.length === 0) return;
    const firstKey = wrongPool[0].storageKey;
    const pool = wrongPool
      .map((item) => (getQuestionById ? getQuestionById(item.storageKey) : null) || { question_uid: item.storageKey })
      .filter(Boolean);
    if (typeof startReviewSession === "function") {
      startReviewSession(pool, firstKey);
    }
    handleOpenQuestion(firstKey);
  }, [wrongPool, getQuestionById, startReviewSession, handleOpenQuestion]);

  const canStepForward = period === "week"
    ? weekRange.endDateKey < todayKey
    : selectedDateKey < todayKey;

  const totals = periodAggregation.totals;
  const accuracyPercent = Math.round(totals.accuracyRate * 100);
  const firstTryPercent = Math.round(totals.firstTryAccuracyRate * 100);
  const showManualToggleNote = period === "all"
    && sourceFilter === "all"
    && overviewAttemptedCount > totals.uniqueQuestionCount;

  return (
    <div className="space-y-4">
      {/* Band 1: Compact controls + inline summary line */}
      <section className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 space-y-3">
        {/* Row A: Period + Date Nav + Source Select */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div
              className="inline-flex w-full sm:w-auto items-center rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-0.5 text-xs font-semibold"
              role="group"
              aria-label="Practice log period"
            >
              {PRACTICE_LOG_PERIODS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handlePeriodSelect(opt.id)}
                  className={`flex-1 sm:flex-initial rounded-lg px-2.5 py-2 sm:py-1.5 transition-colors whitespace-nowrap ${
                    period === opt.id
                      ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-xs"
                      : "text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {(period === "day" || period === "week") && (
              <div className="inline-flex w-full sm:w-auto items-center justify-between sm:justify-start rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-xs font-medium text-[color:var(--color-text)]">
                <button
                  type="button"
                  onClick={() => handleStepDate(-1)}
                  aria-label={period === "week" ? "Previous week" : "Previous day"}
                  className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-l-xl text-[color:var(--color-text-muted)] transition-colors hover:bg-[color:var(--color-surface-muted)] hover:text-[color:var(--color-text)]"
                >
                  <FaChevronLeft className="text-[10px]" />
                </button>

                {period === "day" ? (
                  <label className="relative flex flex-1 sm:flex-initial cursor-pointer items-center justify-center px-2.5 py-1.5 tabular-nums whitespace-nowrap hover:bg-[color:var(--color-surface-muted)]">
                    <span>{formatDateKeyLabel(selectedDateKey, todayKey)}</span>
                    <input
                      ref={dateInputRef}
                      type="date"
                      max={todayKey}
                      value={selectedDateKey}
                      aria-label="Select practice date"
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        if (nextDate && nextDate <= todayKey) {
                          setSelectedDateKey(nextDate);
                          syncParams({ date: nextDate });
                        }
                      }}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                ) : (
                  <span className="flex-1 sm:flex-initial text-center px-2.5 py-1.5 tabular-nums whitespace-nowrap">{weekRange.label}</span>
                )}

                <button
                  type="button"
                  onClick={() => handleStepDate(1)}
                  disabled={!canStepForward}
                  aria-label={period === "week" ? "Next week" : "Next day"}
                  className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-r-xl text-[color:var(--color-text-muted)] transition-colors hover:bg-[color:var(--color-surface-muted)] hover:text-[color:var(--color-text)] disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <FaChevronRight className="text-[10px]" />
                </button>
              </div>
            )}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => handleSourceChange(e.target.value)}
            aria-label="Filter by source"
            className="h-9 sm:h-8 w-full sm:w-auto rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 text-base sm:text-xs font-medium text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
          >
            <option value="all">All Activity</option>
            <option value="practice">Solo Practice</option>
            <option value="mock">Mock Tests</option>
          </select>
        </div>

        {/* Row B: Inline summary strip + quiet actions */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[color:var(--color-border)] pt-2.5 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[color:var(--color-text-muted)] tabular-nums">
            <span className="font-semibold text-[color:var(--color-text)]">
              {formatNumber(totals.uniqueQuestionCount)} practiced
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
              {formatNumber(totals.solvedCount)} right
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-rose-600 dark:text-rose-400 font-medium">
              {formatNumber(totals.wrongCount)} wrong
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[color:var(--color-text)]">{accuracyPercent}%</span>
            {totals.hasRetries && (
              <span className="text-xs text-[color:var(--color-text-muted)]">
                ({firstTryPercent}% 1st try)
              </span>
            )}
            {totals.totalDurationMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatDuration(totals.totalDurationMs)}</span>
              </>
            )}
          </div>

          {wrongPool.length > 0 && (
            <button
              type="button"
              onClick={handleRetryWrong}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap tabular-nums"
            >
              <FaRedo className="text-[10px]" />
              <span>Retry Wrong ({wrongPool.length})</span>
            </button>
          )}
        </div>

        {showManualToggleNote && (
          <p className="text-[11px] text-[color:var(--color-text-muted)]">
            Note: Questions marked solved manually without a submission timestamp are counted in Overview totals only.
          </p>
        )}
      </section>

      {/* Empty state */}
      {totals.uniqueQuestionCount === 0 ? (
        <div className="rounded-2xl border border-dashed border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-6 py-10 text-center space-y-3">
          <p className="text-sm font-semibold text-[color:var(--color-text)]">
            {period === "day"
              ? `No recorded attempts on ${formatDateKeyLabel(selectedDateKey, todayKey)}`
              : period === "week"
                ? `No recorded attempts during ${weekRange.label}`
                : "No recorded attempts match this filter"}
          </p>
          <p className="text-xs text-[color:var(--color-text-muted)] max-w-md mx-auto text-pretty">
            {latestActiveDateKey
              ? "Jump to your most recent active day to review what you solved and missed."
              : "Submit answers in Practice or a Mock Test to build your daily practice log."}
          </p>
          {latestActiveDateKey ? (
            <button
              type="button"
              onClick={handleJumpToLatest}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[color:var(--color-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)]"
            >
              <span>Jump to {formatDateKeyLabel(latestActiveDateKey, todayKey)}</span>
              <FaArrowRight className="text-[10px]" />
            </button>
          ) : (
            <Link
              to={PRACTICE_ROUTE}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[color:var(--color-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)]"
            >
              <span>Open Practice</span>
              <FaArrowRight className="text-[10px]" />
            </Link>
          )}
        </div>
      ) : (
        <>
          {/* Band 2: Clean hairline Subject Breakdown (collapsed by default) */}
          {periodAggregation.subjects.length > 0 && (
            <section className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] overflow-hidden">
              <div className={`flex items-center justify-between gap-2 px-4 py-2.5 ${subjectsOpen ? "border-b border-[color:var(--color-border)]" : ""}`}>
                <button
                  type="button"
                  onClick={() => setSubjectsOpen((prev) => !prev)}
                  aria-expanded={subjectsOpen}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-xs font-semibold uppercase tracking-[0.06em] text-[color:var(--color-text-muted)] transition-colors hover:text-[color:var(--color-text)]"
                >
                  <span className="truncate tabular-nums">
                    Subjects ({periodAggregation.subjects.length})
                  </span>
                  {subjectsOpen ? (
                    <FaChevronUp className="shrink-0 text-[10px]" aria-hidden="true" />
                  ) : (
                    <FaChevronDown className="shrink-0 text-[10px]" aria-hidden="true" />
                  )}
                </button>
                {subjectFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => handleToggleSubject(subjectFilter)}
                    className="shrink-0 text-xs font-semibold text-[color:var(--color-primary)] hover:underline whitespace-nowrap"
                  >
                    Clear filter
                  </button>
                )}
              </div>
              {subjectsOpen && (
                <ul className="divide-y divide-[color:var(--color-border)]">
                  {periodAggregation.subjects.map((subj) => {
                    const isSelected = subjectFilter === subj.subjectSlug;
                    const pct = Math.round(subj.accuracyRate * 100);
                    return (
                      <li
                        key={subj.subjectSlug}
                        className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${
                          isSelected
                            ? "bg-[color:var(--color-primary-soft)]"
                            : "hover:bg-[color:var(--color-surface-muted)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleSubject(subj.subjectSlug)}
                          aria-pressed={isSelected}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span className="min-w-0 flex-1 truncate text-xs sm:text-sm font-medium text-[color:var(--color-text)]">
                            {subj.subjectLabel}
                          </span>
                          <div className="hidden sm:flex h-1.5 w-24 md:w-32 shrink-0 overflow-hidden rounded-full bg-rose-500/25" aria-hidden="true">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-[color:var(--color-text-muted)]">
                            <span className="font-semibold text-[color:var(--color-text)]">{subj.solvedCount}</span>/{subj.uniqueQuestions}
                          </span>
                          <span className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums text-[color:var(--color-text)]">
                            {pct}%
                          </span>
                          {subj.averageDurationMs > 0 ? (
                            <span className="hidden md:inline-block w-14 shrink-0 text-right text-xs tabular-nums text-[color:var(--color-text-muted)]">
                              {formatDurationExact(subj.averageDurationMs)}
                            </span>
                          ) : (
                            <span className="hidden md:inline-block w-14 shrink-0" aria-hidden="true" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* Band 3: Quiet hairline Question List */}
          <section className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[color:var(--color-border)] px-3.5 sm:px-4 py-2.5">
              <div className="flex w-full sm:w-auto flex-wrap items-center justify-between sm:justify-start gap-2.5 sm:gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[color:var(--color-text-muted)] tabular-nums">
                  Questions ({visibleQuestions.length})
                </h2>
                <div
                  className="inline-flex items-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-0.5 text-[11px] font-semibold"
                  role="group"
                  aria-label="Filter questions by result"
                >
                  {[
                    { id: "all", label: "All" },
                    { id: "wrong", label: "Wrong" },
                    { id: "right", label: "Right" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOutcomeFilter(opt.id)}
                      className={`rounded-md px-2 py-0.5 transition-colors ${
                        outcomeFilter === opt.id
                          ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-xs"
                          : "text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex w-full sm:w-auto items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowFilters((prev) => !prev)}
                  aria-expanded={showFilters}
                  aria-label="Toggle branch, subject, and topic filters"
                  className={`inline-flex h-9 sm:h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    showFilters || activeFilterCount > 0
                      ? "border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-soft)] text-[color:var(--color-primary-text)]"
                      : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]"
                  }`}
                >
                  <FaFilter className="text-[10px]" aria-hidden="true" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[color:var(--color-primary)] px-1 text-[10px] font-bold text-white tabular-nums leading-none">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                <div className="relative flex-1 sm:w-52 sm:flex-initial">
                  <FaSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[color:var(--color-text-muted)]" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search questions..."
                    aria-label="Search practice log questions"
                    className="w-full rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] py-1.5 pl-7 pr-7 text-base sm:text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                    >
                      <FaTimes className="text-[11px]" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {showFilters && (
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2 border-b border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-3.5 sm:px-4 py-2.5">
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  aria-label="Filter by branch"
                  className="h-9 sm:h-8 w-full sm:w-auto rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 text-base sm:text-xs font-medium text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
                >
                  <option value="all">All branches</option>
                  {branchOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({opt.count})
                    </option>
                  ))}
                </select>

                <select
                  value={subjectFilter}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSubjectFilter(next);
                    setTopicFilter("all");
                    syncParams({ subject: next });
                  }}
                  aria-label="Filter by subject"
                  className="h-9 sm:h-8 w-full sm:w-auto rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 text-base sm:text-xs font-medium text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
                >
                  <option value="all">All subjects</option>
                  {subjectOptions.map((opt) => (
                    <option key={opt.slug} value={opt.slug}>
                      {opt.label} ({opt.count})
                    </option>
                  ))}
                </select>

                <select
                  value={topicFilter}
                  onChange={(e) => setTopicFilter(e.target.value)}
                  aria-label="Filter by topic"
                  disabled={topicOptions.length === 0}
                  className="h-9 sm:h-8 w-full sm:w-auto sm:max-w-[220px] rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 text-base sm:text-xs font-medium text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)] disabled:opacity-50"
                >
                  <option value="all">{topicOptions.length === 0 ? "No topics" : "All topics"}</option>
                  {topicOptions.map((opt) => (
                    <option key={opt.slug} value={opt.slug}>
                      {opt.label} ({opt.count})
                    </option>
                  ))}
                </select>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearListFilters}
                    className="justify-self-end sm:ml-auto text-xs font-semibold text-[color:var(--color-primary)] hover:underline whitespace-nowrap py-1 sm:py-0"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}

            {visibleQuestions.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs sm:text-sm text-[color:var(--color-text-muted)]">
                No questions match the current filter.
              </div>
            ) : (
              <ul className="divide-y divide-[color:var(--color-border)]">
                {paginatedQuestions.map((item) => {
                  const displayTitle = getQuestionMeta(item).displayTitle;
                  const timeLabel = formatAttemptTimeLabel(item.lastSubmittedAt);
                  const durationLabel = formatDurationExact(item.totalDurationMs);
                  const metaParts = [
                    item.subjectLabel,
                    item.type ? String(item.type).toUpperCase() : "",
                    period === "day" ? timeLabel : item.dateKey,
                    durationLabel,
                  ].filter(Boolean);

                  return (
                    <li key={item.storageKey}>
                      <button
                        type="button"
                        onClick={() => handleOpenQuestion(item.storageKey)}
                        className="group flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[color:var(--color-surface-muted)] focus:outline-none focus:bg-[color:var(--color-surface-muted)]"
                      >
                        <span className="shrink-0 w-5 flex items-center justify-center" aria-label={item.outcome === "wrong" ? "Wrong" : item.outcome === "recovered" ? "Recovered" : "Right"}>
                          {item.outcome === "wrong" ? (
                            <FaTimesCircle className="text-sm text-rose-500" />
                          ) : (
                            <FaCheckCircle className="text-sm text-emerald-500" />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="truncate text-xs sm:text-sm font-medium text-[color:var(--color-text)] group-hover:text-[color:var(--color-primary)] transition-colors"
                              title={`Question ID: ${item.storageKey}`}
                            >
                              {displayTitle}
                            </span>
                            {item.outcome === "recovered" && (
                              <span className="shrink-0 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                Recovered
                              </span>
                            )}
                            {item.lastSource === "mock" && (
                              <span className="shrink-0 rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--color-text-muted)] whitespace-nowrap">
                                Mock
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] sm:text-xs text-[color:var(--color-text-muted)] tabular-nums">
                            {metaParts.join(" · ")}
                            {item.attemptCount > 1 ? ` · ${item.attemptCount} tries` : ""}
                          </p>
                        </div>

                        <FaArrowRight className="shrink-0 text-[10px] text-[color:var(--color-text-muted)] opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:text-[color:var(--color-primary)] group-hover:opacity-100" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 border-t border-[color:var(--color-border)] px-4 py-2.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setCurrentPage((p) => p - 1)}
                  aria-label="Previous page"
                  className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  ← Prev
                </button>
                <span className="px-2 text-xs text-[color:var(--color-text-muted)] tabular-nums">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setCurrentPage((p) => p + 1)}
                  aria-label="Next page"
                  className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Next →
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

/* ── Review Queue tab ───────────────────────────────────────────────────── */

const ITEMS_PER_PAGE = 15;

const ReviewQueueTab = ({ reviewQueue = [], onSwitchTab }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { startReviewSession } = useSession();
  const { getQuestionById } = useFilterActions();

  const [searchQuery, setSearchQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [sortBy, setSortBy] = useState("urgency");
  const [currentPage, setCurrentPage] = useState(1);

  const subjects = useMemo(() => {
    const set = new Set();
    reviewQueue.forEach((item) => {
      if (item.subjectLabel) set.add(item.subjectLabel);
    });
    return Array.from(set).sort();
  }, [reviewQueue]);

  const hardDueCount = useMemo(
    () => reviewQueue.filter((item) => item.difficultyLabel === "Hard").length,
    [reviewQueue]
  );

  const maxOverdueDays = useMemo(
    () => reviewQueue.reduce((max, item) => Math.max(max, Number(item.daysOverdue || 0)), 0),
    [reviewQueue]
  );

  const filtered = useMemo(() => {
    let result = [...reviewQueue];

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((item) => {
        const key = String(item.storageKey || "").toLowerCase();
        const title = resolveQuestionDisplayTitle(item, getQuestionById).toLowerCase();
        const subject = String(item.subjectLabel || "").toLowerCase();
        const subtopics = (Array.isArray(item.subtopics) ? item.subtopics : [])
          .map((s) => String(s?.label || s?.slug || "").toLowerCase())
          .join(" ");
        return key.includes(q) || title.includes(q) || subject.includes(q) || subtopics.includes(q);
      });
    }

    if (subjectFilter !== "all") {
      result = result.filter((item) => item.subjectLabel === subjectFilter);
    }

    if (difficultyFilter !== "all") {
      result = result.filter(
        (item) => String(item.difficultyLabel || "").toLowerCase() === difficultyFilter.toLowerCase()
      );
    }

    result.sort((a, b) => {
      if (sortBy === "urgency") {
        const overdueA = Number(a.daysOverdue || 0);
        const overdueB = Number(b.daysOverdue || 0);
        if (overdueB !== overdueA) return overdueB - overdueA;
        return Number(b.difficultyScore || 0) - Number(a.difficultyScore || 0);
      }
      if (sortBy === "difficulty") {
        return Number(b.difficultyScore || 0) - Number(a.difficultyScore || 0);
      }
      if (sortBy === "level-asc") {
        return Number(a.reviewLevel || 0) - Number(b.reviewLevel || 0);
      }
      if (sortBy === "level-desc") {
        return Number(b.reviewLevel || 0) - Number(a.reviewLevel || 0);
      }
      return String(a.storageKey || "").localeCompare(String(b.storageKey || ""));
    });

    return result;
  }, [reviewQueue, searchQuery, subjectFilter, difficultyFilter, sortBy, getQuestionById]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, subjectFilter, difficultyFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const page = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handleNavigateToQuestion = useCallback((storageKey) => {
    const questionPool = reviewQueue
      .map((item) => (getQuestionById ? getQuestionById(item.storageKey) : null) || { question_uid: item.storageKey })
      .filter(Boolean);
    if (typeof startReviewSession === "function") {
      startReviewSession(questionPool, storageKey);
    }
    navigate(buildSolvePath(storageKey), {
      state: { returnTo: `${location.pathname}${location.search}` },
    });
  }, [navigate, location.pathname, location.search, reviewQueue, getQuestionById, startReviewSession]);

  const handleStartReviewAll = useCallback(() => {
    const targetPool = filtered.length > 0 ? filtered : reviewQueue;
    if (!targetPool.length) return;
    handleNavigateToQuestion(targetPool[0].storageKey);
  }, [filtered, reviewQueue, handleNavigateToQuestion]);

  const hasActiveFilters = searchQuery.trim() !== "" || subjectFilter !== "all" || difficultyFilter !== "all" || sortBy !== "urgency";
  const handleResetFilters = () => {
    setSearchQuery("");
    setSubjectFilter("all");
    setDifficultyFilter("all");
    setSortBy("urgency");
  };

  if (reviewQueue.length === 0) {
    return (
      <div className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-8 text-center shadow-[var(--shadow-soft)] max-w-xl mx-auto">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
          <FaCheckCircle className="text-2xl" />
        </div>
        <h2 className="text-xl font-bold text-[color:var(--color-text)]">Review Queue Clear</h2>
        <p className="mt-2 text-sm text-[color:var(--color-text-muted)] text-pretty">
          All scheduled spaced-repetition reviews are complete. Questions you practice will automatically enter review cycles based on your performance.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/practice"
            className="inline-flex items-center gap-2 rounded-xl bg-[color:var(--color-primary)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary-border)]"
          >
            Practice Questions <FaArrowRight className="text-[10px]" />
          </Link>
          {typeof onSwitchTab === "function" && (
            <button
              type="button"
              onClick={() => onSwitchTab("wrong")}
              className="inline-flex items-center gap-2 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-4 py-2.5 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface)]"
            >
              Check Wrong Answers <FaArrowRight className="text-[10px]" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          label="Due Reviews"
          value={formatNumber(reviewQueue.length)}
          icon={FaCalendarCheck}
          accent="amber"
          sublabel="Scheduled for repetition"
        />
        <StatCard
          label="Hard Due"
          value={formatNumber(hardDueCount)}
          icon={FaExclamationTriangle}
          accent="rose"
          sublabel="High priority target"
        />
        <StatCard
          label="Max Overdue"
          value={maxOverdueDays > 0 ? `${formatNumber(maxOverdueDays)}d` : "0d"}
          icon={FaHistory}
          accent="sky"
          sublabel={maxOverdueDays > 0 ? "Longest pending card" : "All up to date"}
          isWideOnMobile={true}
        />
      </div>

      {/* Filter and control toolbar */}
      <div className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[color:var(--color-text-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by UID, title, or topic..."
              className="w-full rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] pl-8 pr-8 py-2 text-xs sm:text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)] p-1"
              >
                <FaTimes />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label="Filter by subject"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-2 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="all">All Subjects ({reviewQueue.length})</option>
              {subjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              aria-label="Filter by difficulty"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-2 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="all">All Difficulties</option>
              <option value="hard">Hard</option>
              <option value="medium">Medium</option>
              <option value="light">Light</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort queue by"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-2 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="urgency">Sort: Most Overdue</option>
              <option value="difficulty">Sort: Hardest First</option>
              <option value="level-asc">Sort: Lowest Level</option>
              <option value="level-desc">Sort: Highest Level</option>
            </select>

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={handleStartReviewAll}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[color:var(--color-primary)] hover:opacity-95 text-white px-3.5 py-2 text-xs font-semibold shadow-sm transition shrink-0 ml-auto sm:ml-0"
              >
                <FaPlay className="text-[9px]" />
                <span>Start Review ({filtered.length})</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-[color:var(--color-text-muted)] pt-1 border-t border-[color:var(--color-border)]">
          <span className="tabular-nums">
            Showing <strong className="text-[color:var(--color-text)]">{paginated.length}</strong> of <strong className="text-[color:var(--color-text)]">{filtered.length}</strong> due question{filtered.length !== 1 ? "s" : ""}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--color-primary)] hover:underline"
            >
              <FaRedo className="text-[9px]" /> Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Review cards list */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-8 text-center shadow-[var(--shadow-soft)]">
          <p className="text-sm font-semibold text-[color:var(--color-text)]">No review questions match your filters</p>
          <p className="mt-1 text-xs text-[color:var(--color-text-muted)]">Try adjusting your search query, subject, or difficulty criteria.</p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-3 py-1.5 text-xs font-semibold text-[color:var(--color-text)] hover:bg-[color:var(--color-surface)] transition"
          >
            <FaRedo className="text-[9px]" /> Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {paginated.map((item, index) => {
            const subtopicLabels = (Array.isArray(item.subtopics) ? item.subtopics : [])
              .map((subtopic) => subtopic?.label || subtopic?.slug || "")
              .filter(Boolean)
              .slice(0, 2);
            const isOverdue = Number(item.daysOverdue || 0) > 0;
            const dueLabel = isOverdue ? `${item.daysOverdue}d overdue` : "Due today";

            return (
              <button
                key={`${item.storageKey}-${index}`}
                type="button"
                onClick={() => handleNavigateToQuestion(item.storageKey)}
                className="group block w-full rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 text-left transition-all duration-150 hover:border-[color:var(--color-primary-border)] hover:bg-[color:var(--color-surface-hover)] hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary-border)]"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const displayTitle = resolveQuestionDisplayTitle(item, getQuestionById);
                        const isDifferent = displayTitle !== item.storageKey;
                        return (
                          <span
                            className="text-xs sm:text-sm font-semibold text-[color:var(--color-text)] truncate max-w-[280px] sm:max-w-md"
                            title={`Question ID: ${item.storageKey}`}
                          >
                            {isDifferent ? (
                              <>
                                <span>{displayTitle}</span>
                                <span className="sr-only">{item.storageKey}</span>
                              </>
                            ) : (
                              item.storageKey
                            )}
                          </span>
                        );
                      })()}
                      {item.type && (
                        <span className="rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">
                          {item.type}
                        </span>
                      )}
                      <DifficultyBadge label={item.difficultyLabel} score={item.difficultyScore} />
                      {isOverdue ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                          <FaClock className="text-[9px]" />
                          {dueLabel}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          {dueLabel}
                        </span>
                      )}
                      <span className="rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--color-text-muted)] tabular-nums">
                        Level {item.reviewLevel || 0}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[color:var(--color-text-muted)]">
                      <span className="font-semibold text-[color:var(--color-text)]">{item.subjectLabel}</span>
                      {subtopicLabels.map((label) => (
                        <span
                          key={label}
                          className="rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] text-[color:var(--color-text-muted)] max-w-[160px] truncate"
                        >
                          {label}
                        </span>
                      ))}
                      {item.attempts > 0 && (
                        <span className="text-[11px] text-[color:var(--color-text-muted)] tabular-nums sm:ml-2">
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{item.correctAttempts}✓</span>{" "}
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">{item.incorrectAttempts}✗</span> of {item.attempts}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center justify-end sm:flex-col sm:items-end gap-1 border-t sm:border-t-0 pt-2 sm:pt-0 border-[color:var(--color-border)]">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--color-primary)] group-hover:translate-x-0.5 transition-transform">
                      <span>Review</span>
                      <FaArrowRight className="text-[10px]" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setCurrentPage((p) => p - 1)}
            aria-label="Previous page"
            className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1.5 text-xs sm:text-sm font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← Prev
          </button>
          <span className="text-xs sm:text-sm text-[color:var(--color-text-muted)] tabular-nums px-3">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setCurrentPage((p) => p + 1)}
            aria-label="Next page"
            className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1.5 text-xs sm:text-sm font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
};

/* ── Wrong Answers tab ──────────────────────────────────────────────────── */

const WrongAnswersTab = ({ wrongQuestions = [], onSwitchTab }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { startReviewSession } = useSession();
  const { getQuestionById } = useFilterActions();

  const [searchQuery, setSearchQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(() => (
    wrongQuestions.some((q) => !q.lastCorrect) ? "still-wrong" : "all"
  )); // "still-wrong" | "recovered" | "all"
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recent");
  const [currentPage, setCurrentPage] = useState(1);

  const subjects = useMemo(() => {
    const uniqueSubjects = new Set(wrongQuestions.map((q) => q.subjectLabel).filter(Boolean));
    return Array.from(uniqueSubjects).sort();
  }, [wrongQuestions]);

  const stillWrongCount = useMemo(
    () => wrongQuestions.filter((q) => !q.lastCorrect).length,
    [wrongQuestions]
  );
  const recoveredCount = useMemo(
    () => wrongQuestions.filter((q) => q.lastCorrect).length,
    [wrongQuestions]
  );

  const filtered = useMemo(() => {
    let result = [...wrongQuestions];

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((item) => {
        const key = String(item.storageKey || "").toLowerCase();
        const title = resolveQuestionDisplayTitle(item, getQuestionById).toLowerCase();
        const subject = String(item.subjectLabel || "").toLowerCase();
        const subtopics = (Array.isArray(item.subtopics) ? item.subtopics : [])
          .map((s) => String(s?.label || s?.slug || "").toLowerCase())
          .join(" ");
        return key.includes(q) || title.includes(q) || subject.includes(q) || subtopics.includes(q);
      });
    }

    if (subjectFilter !== "all") {
      result = result.filter((q) => q.subjectLabel === subjectFilter);
    }

    if (statusFilter === "still-wrong") {
      result = result.filter((q) => !q.lastCorrect);
    } else if (statusFilter === "recovered") {
      result = result.filter((q) => q.lastCorrect);
    }

    if (difficultyFilter !== "all") {
      result = result.filter(
        (q) => String(q.difficultyLabel || "").toLowerCase() === difficultyFilter.toLowerCase()
      );
    }

    if (typeFilter !== "all") {
      result = result.filter(
        (q) => String(q.type || "").toLowerCase() === typeFilter.toLowerCase()
      );
    }

    result.sort((a, b) => {
      if (sortBy === "recent") {
        if (a.lastCorrect !== b.lastCorrect) {
          return a.lastCorrect ? 1 : -1;
        }
        return String(b.lastSubmittedAt || "").localeCompare(String(a.lastSubmittedAt || ""));
      }
      if (sortBy === "mistakes") {
        return Number(b.incorrectAttempts || 0) - Number(a.incorrectAttempts || 0);
      }
      if (sortBy === "difficulty") {
        return Number(b.difficultyScore || 0) - Number(a.difficultyScore || 0);
      }
      return String(a.storageKey || "").localeCompare(String(b.storageKey || ""));
    });

    return result;
  }, [wrongQuestions, searchQuery, subjectFilter, statusFilter, difficultyFilter, typeFilter, sortBy, getQuestionById]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, subjectFilter, statusFilter, difficultyFilter, typeFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const page = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handleNavigateToQuestion = useCallback((storageKey) => {
    navigate(buildSolvePath(storageKey), {
      state: { returnTo: `${location.pathname}${location.search}` },
    });
  }, [navigate, location.pathname, location.search]);

  const handleDrillStillWrong = useCallback(() => {
    const stillWrongPool = wrongQuestions.filter((q) => !q.lastCorrect);
    if (!stillWrongPool.length) return;
    const firstKey = stillWrongPool[0].storageKey;
    const questionPool = stillWrongPool
      .map((item) => (getQuestionById ? getQuestionById(item.storageKey) : null) || { question_uid: item.storageKey })
      .filter(Boolean);
    if (typeof startReviewSession === "function") {
      startReviewSession(questionPool, firstKey);
    }
    handleNavigateToQuestion(firstKey);
  }, [wrongQuestions, getQuestionById, startReviewSession, handleNavigateToQuestion]);

  const defaultStatusFilter = stillWrongCount > 0 ? "still-wrong" : "all";
  const hasActiveFilters = searchQuery.trim() !== "" || subjectFilter !== "all" || statusFilter !== defaultStatusFilter || difficultyFilter !== "all" || typeFilter !== "all" || sortBy !== "recent";
  const handleResetFilters = () => {
    setSearchQuery("");
    setSubjectFilter("all");
    setStatusFilter(defaultStatusFilter);
    setDifficultyFilter("all");
    setTypeFilter("all");
    setSortBy("recent");
  };

  if (wrongQuestions.length === 0) {
    return (
      <div className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-8 text-center shadow-[var(--shadow-soft)] max-w-xl mx-auto">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
          <FaCheckCircle className="text-2xl" />
        </div>
        <h2 className="text-xl font-bold text-[color:var(--color-text)]">Zero Incorrect Questions</h2>
        <p className="mt-2 text-sm text-[color:var(--color-text-muted)] text-pretty">
          You haven't logged any incorrect attempts yet. Continue solving practice questions to identify and master challenging concepts.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/practice"
            className="inline-flex items-center gap-2 rounded-xl bg-[color:var(--color-primary)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary-border)]"
          >
            Start Practicing <FaArrowRight className="text-[10px]" />
          </Link>
          {typeof onSwitchTab === "function" && (
            <button
              type="button"
              onClick={() => onSwitchTab("review")}
              className="inline-flex items-center gap-2 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-4 py-2.5 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface)]"
            >
              Check Review Queue <FaArrowRight className="text-[10px]" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact summary strip */}
      <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1.5 rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm tabular-nums">
        <span className="inline-flex items-center gap-2">
          <FaTimesCircle className="text-xs text-rose-500 shrink-0" aria-hidden="true" />
          <span className="text-[color:var(--color-text-muted)]">Total Wrong</span>
          <strong className="font-bold text-[color:var(--color-text)]">{formatNumber(wrongQuestions.length)}</strong>
        </span>
        <span className="hidden sm:inline text-[color:var(--color-border)]" aria-hidden="true">|</span>
        <span className="inline-flex items-center gap-2">
          <FaExclamationTriangle className="text-xs text-amber-500 shrink-0" aria-hidden="true" />
          <span className="text-[color:var(--color-text-muted)]">Still Wrong</span>
          <strong className="font-bold text-[color:var(--color-text)]">{formatNumber(stillWrongCount)}</strong>
        </span>
        <span className="hidden sm:inline text-[color:var(--color-border)]" aria-hidden="true">|</span>
        <span className="inline-flex items-center gap-2">
          <FaCheckCircle className="text-xs text-emerald-500 shrink-0" aria-hidden="true" />
          <span className="text-[color:var(--color-text-muted)]">Recovered</span>
          <strong className="font-bold text-[color:var(--color-text)]">{formatNumber(recoveredCount)}</strong>
        </span>
      </div>

      {/* Filter and control toolbar */}
      <div className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Status segmented control */}
          <div className="inline-flex w-full sm:w-auto rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-1 text-xs font-medium self-start sm:self-auto overflow-x-auto scrollbar-none max-w-full">
            <button
              type="button"
              onClick={() => setStatusFilter("still-wrong")}
              className={`flex-1 sm:flex-initial text-center px-2.5 sm:px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === "still-wrong"
                  ? "bg-[color:var(--color-surface)] text-rose-600 dark:text-rose-400 shadow-sm font-semibold"
                  : "text-[color:var(--color-text-muted)] hover:text-rose-600"
              }`}
            >
              Still Wrong <span className="tabular-nums ml-1 opacity-75">({stillWrongCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("recovered")}
              className={`flex-1 sm:flex-initial text-center px-2.5 sm:px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === "recovered"
                  ? "bg-[color:var(--color-surface)] text-emerald-600 dark:text-emerald-400 shadow-sm font-semibold"
                  : "text-[color:var(--color-text-muted)] hover:text-emerald-600"
              }`}
            >
              Recovered <span className="tabular-nums ml-1 opacity-75">({recoveredCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`flex-1 sm:flex-initial text-center px-2.5 sm:px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === "all"
                  ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-sm font-semibold"
                  : "text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
              }`}
            >
              All <span className="tabular-nums ml-1 opacity-75">({wrongQuestions.length})</span>
            </button>
          </div>

          {stillWrongCount > 0 && (
            <button
              type="button"
              onClick={handleDrillStillWrong}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 text-xs font-semibold shadow-sm transition"
            >
              <FaPlay className="text-[9px]" />
              <span>Drill Still-Wrong ({stillWrongCount})</span>
            </button>
          )}
        </div>

        {/* Search and secondary filter controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1 border-t border-[color:var(--color-border)]">
          <div className="relative flex-1 min-w-[200px]">
            <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[color:var(--color-text-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by UID, title, or topic..."
              className="w-full rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] pl-8 pr-8 py-1.5 text-xs sm:text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)] p-1"
              >
                <FaTimes />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label="Filter by subject"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1.5 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              aria-label="Filter by difficulty"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1.5 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="all">All Difficulties</option>
              <option value="hard">Hard</option>
              <option value="medium">Medium</option>
              <option value="light">Light</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by type"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1.5 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="all">All Types</option>
              <option value="mcq">MCQ</option>
              <option value="msq">MSQ</option>
              <option value="nat">NAT</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort by"
              className="rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1.5 text-xs text-[color:var(--color-text)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--color-primary)]"
            >
              <option value="recent">Sort: Recent Attempts</option>
              <option value="mistakes">Sort: Most Missed</option>
              <option value="difficulty">Sort: Hardest First</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-[color:var(--color-text-muted)] pt-1 border-t border-[color:var(--color-border)]">
          <span className="tabular-nums">
            Showing <strong className="text-[color:var(--color-text)]">{paginated.length}</strong> of <strong className="text-[color:var(--color-text)]">{filtered.length}</strong> question{filtered.length !== 1 ? "s" : ""}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--color-primary)] hover:underline"
            >
              <FaRedo className="text-[9px]" /> Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Question list */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-8 text-center shadow-[var(--shadow-soft)]">
          <p className="text-sm font-semibold text-[color:var(--color-text)]">No questions match the selected filters</p>
          <p className="mt-1 text-xs text-[color:var(--color-text-muted)]">Try clearing search or adjusting your status, subject, or difficulty settings.</p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-3 py-1.5 text-xs font-semibold text-[color:var(--color-text)] hover:bg-[color:var(--color-surface)] transition"
          >
            <FaRedo className="text-[9px]" /> Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {paginated.map((q, index) => {
            const subtopicLabels = (Array.isArray(q.subtopics) ? q.subtopics : [])
              .map((st) => st?.label || st?.slug || "")
              .filter(Boolean)
              .slice(0, 3);

            return (
              <div
                key={`${q.storageKey}-${index}`}
                role="button"
                tabIndex={0}
                onClick={() => handleNavigateToQuestion(q.storageKey)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && handleNavigateToQuestion(q.storageKey)}
                className="group block w-full rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-4 text-left transition-all duration-150 hover:border-[color:var(--color-primary-border)] hover:bg-[color:var(--color-surface-hover)] hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary-border)] cursor-pointer"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {q.lastCorrect ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          <FaCheckCircle className="text-[9px]" />
                          Recovered
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-rose-600 dark:text-rose-400">
                          <FaTimesCircle className="text-[9px]" />
                          Still Wrong
                        </span>
                      )}
                      {(() => {
                        const displayTitle = resolveQuestionDisplayTitle(q, getQuestionById);
                        const isDifferent = displayTitle !== q.storageKey;
                        return (
                          <span
                            className="text-xs sm:text-sm font-semibold text-[color:var(--color-text)] truncate max-w-[280px] sm:max-w-md"
                            title={`Question ID: ${q.storageKey}`}
                          >
                            {isDifferent ? (
                              <>
                                <span>{displayTitle}</span>
                                <span className="sr-only">{q.storageKey}</span>
                              </>
                            ) : (
                              q.storageKey
                            )}
                          </span>
                        );
                      })()}
                      {q.type && (
                        <span className="rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">
                          {q.type}
                        </span>
                      )}
                      <DifficultyBadge label={q.difficultyLabel} score={q.difficultyScore} />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[color:var(--color-text-muted)]">
                      <span className="font-semibold text-[color:var(--color-text)]">{q.subjectLabel}</span>
                      {subtopicLabels.map((st) => (
                        <span
                          key={st}
                          className="rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] text-[color:var(--color-text-muted)] max-w-[160px] truncate"
                        >
                          {st}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center justify-between sm:flex-col sm:items-end gap-1.5 border-t sm:border-t-0 pt-2 sm:pt-0 border-[color:var(--color-border)]">
                    <div className="text-left sm:text-right text-xs">
                      <p className="tabular-nums font-medium text-[color:var(--color-text)]">
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">{q.correctAttempts}✓</span>{" "}
                        <span className="text-rose-600 dark:text-rose-400 font-bold">{q.incorrectAttempts}✗</span>{" "}
                        <span className="text-[color:var(--color-text-muted)]">of {q.attempts}</span>
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[color:var(--color-text-muted)] tabular-nums">
                        <span>{relativeTimeLabel(q.lastSubmittedAt)}</span>
                        {q.averageDurationMs > 0 && (
                          <span>• Avg {formatDuration(q.averageDurationMs)}</span>
                        )}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--color-primary)] group-hover:translate-x-0.5 transition-transform">
                      <span>Solve</span>
                      <FaArrowRight className="text-[10px]" />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setCurrentPage((p) => p - 1)}
            aria-label="Previous page"
            className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1.5 text-xs sm:text-sm font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← Prev
          </button>
          <span className="text-xs sm:text-sm text-[color:var(--color-text-muted)] tabular-nums px-3">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setCurrentPage((p) => p + 1)}
            aria-label="Next page"
            className="rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1.5 text-xs sm:text-sm font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
};

/* ── Track icons & scoping helper ────────────────────────────────────────── */

const TRACK_ICONS = {
  cs: FaGraduationCap,
  cse: FaGraduationCap,
  da: FaRobot,
  ec: FaBolt,
  ee: FaBolt,
  me: FaCogs,
  ce: FaBuilding,
  aptitude: FaBrain,
  all: FaLayerGroup,
};

const buildTrackScopedTimeline = (events = []) => {
  const perQuestionDay = new Map();
  events.forEach((event) => {
    const storageKey = String(event?.storageKey || "").trim();
    const dateKey = String(event?.dateKey || "").trim();
    if (!storageKey || !dateKey) {
      return;
    }
    const compoundKey = `${storageKey}::${dateKey}`;
    const existing = perQuestionDay.get(compoundKey);
    const durationMs = Math.max(0, Math.round(Number(event?.durationMs) || 0));
    if (!existing) {
      perQuestionDay.set(compoundKey, {
        dateKey,
        correct: event?.correct === true,
        durationMs,
      });
    } else {
      existing.correct = existing.correct || event?.correct === true;
      existing.durationMs += durationMs;
    }
  });

  const dayMap = new Map();
  perQuestionDay.forEach((entry) => {
    let dayBucket = dayMap.get(entry.dateKey);
    if (!dayBucket) {
      dayBucket = {
        date: entry.dateKey,
        attempts: 0,
        correct: 0,
        incorrect: 0,
        totalDurationMs: 0,
        timedAttempts: 0,
      };
      dayMap.set(entry.dateKey, dayBucket);
    }
    dayBucket.attempts += 1;
    if (entry.correct) {
      dayBucket.correct += 1;
    } else {
      dayBucket.incorrect += 1;
    }
    if (entry.durationMs > 0) {
      dayBucket.totalDurationMs += entry.durationMs;
      dayBucket.timedAttempts += 1;
    }
  });

  return Array.from(dayMap.values())
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((bucket) => ({
      ...bucket,
      accuracyRate: bucket.attempts > 0
        ? Number((bucket.correct / bucket.attempts).toFixed(4))
        : 0,
      averageDurationMs: bucket.timedAttempts > 0
        ? Math.round(bucket.totalDurationMs / bucket.timedAttempts)
        : 0,
    }));
};

const isSubjectInTrack = (subjectSlugOrKeyOrQuestion = "", track = "all", selectedBranches = ["cse"]) => {
  return isItemEligibleForTrack(subjectSlugOrKeyOrQuestion, track, selectedBranches);
};

/* ── Main InsightsPage ──────────────────────────────────────────────────── */

const InsightsPage = ({
  questionBankManifest,
  hasResumeRoute,
  onResumePractice,
  onStartMockTest,
}) => {
  const { allQuestions, solvedCount, totalQuestions, progressPercentage } = useFilterState();
  const { isDarkMode, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const queryParams = new URLSearchParams(location.search);
  const initialTab = queryParams.get("tab") || "overview";
  const requestedAttemptId = String(queryParams.get("attemptId") || "").trim();
  const [activeTab, setActiveTab] = useState(initialTab);

  const [selectedBranches, setSelectedBranches] = useState(() => {
    const prefs = readBranchPreferences();
    return Array.isArray(prefs?.selectedBranches) && prefs.selectedBranches.length > 0
      ? prefs.selectedBranches
      : ["cse", "da"];
  });

  useEffect(() => {
    const handlePrefChange = (event) => {
      const detailBranches = event?.detail?.selectedBranches;
      if (Array.isArray(detailBranches) && detailBranches.length > 0) {
        setSelectedBranches(detailBranches);
      } else {
        const prefs = readBranchPreferences();
        if (Array.isArray(prefs?.selectedBranches) && prefs.selectedBranches.length > 0) {
          setSelectedBranches(prefs.selectedBranches);
        } else {
          setSelectedBranches(["cse", "da"]);
        }
      }
    };
    window.addEventListener(BRANCH_PREFERENCE_EVENT, handlePrefChange);
    return () => {
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, handlePrefChange);
    };
  }, []);

  const trackOptions = useMemo(() => {
    return getInsightTracksForSelectedBranches(selectedBranches);
  }, [selectedBranches]);

  const [selectedTrack, setSelectedTrack] = useState(() => {
    const params = new URLSearchParams(location.search);
    const trackParam = params.get("track");
    const validTrackIds = getInsightTracksForSelectedBranches(
      readBranchPreferences()?.selectedBranches?.length ? readBranchPreferences().selectedBranches : ["cse", "da"]
    ).map((t) => t.id);
    if (trackParam && validTrackIds.includes(trackParam)) {
      return trackParam;
    }
    return "all";
  });

  const handleTabChange = useCallback((tabId) => {
    setActiveTab(tabId);
    const params = new URLSearchParams(location.search);
    params.set("tab", tabId);
    if (tabId !== "practice-log") {
      params.delete("period");
      params.delete("date");
      params.delete("source");
      params.delete("subject");
    }
    navigate({ search: `?${params.toString()}` }, { replace: true });
  }, [location.search, navigate]);

  const handleOpenPracticeLog = useCallback(({ period = "day", dateKey = "", source = "all", subject = "all" } = {}) => {
    setActiveTab("practice-log");
    const params = new URLSearchParams(location.search);
    params.set("tab", "practice-log");
    params.set("period", period);
    if (dateKey && (period === "day" || period === "week")) {
      params.set("date", dateKey);
    } else {
      params.delete("date");
    }
    if (source && source !== "all") {
      params.set("source", source);
    } else {
      params.delete("source");
    }
    if (subject && subject !== "all") {
      params.set("subject", subject);
    } else {
      params.delete("subject");
    }
    navigate({ search: `?${params.toString()}` }, { replace: true });
  }, [location.search, navigate]);

  const handleSyncPracticeLogParams = useCallback(({ period = "day", date = "", source = "all", subject = "all" } = {}) => {
    const params = new URLSearchParams(location.search);
    params.set("tab", "practice-log");
    params.set("period", period);
    if (date && (period === "day" || period === "week")) {
      params.set("date", date);
    } else {
      params.delete("date");
    }
    if (source && source !== "all") {
      params.set("source", source);
    } else {
      params.delete("source");
    }
    if (subject && subject !== "all") {
      params.set("subject", subject);
    } else {
      params.delete("subject");
    }
    navigate({ search: `?${params.toString()}` }, { replace: true });
  }, [location.search, navigate]);

  const tabButtonRefs = useRef({});
  useEffect(() => {
    const el = tabButtonRefs.current[activeTab];
    if (el && typeof el.scrollIntoView === "function") {
      try {
        el.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
          inline: "center",
        });
      } catch {
        // Fallback for older browsers
      }
    }
  }, [activeTab]);

  const handleTrackChange = useCallback((trackId) => {
    setSelectedTrack(trackId);
    const params = new URLSearchParams(location.search);
    params.set("track", trackId);
    navigate({ search: `?${params.toString()}` }, { replace: true });
  }, [location.search, navigate]);

  useEffect(() => {
    const validTrackIds = trackOptions.map((t) => t.id);
    if (!validTrackIds.includes(selectedTrack)) {
      setSelectedTrack("all");
      const params = new URLSearchParams(location.search);
      if (params.get("track") && params.get("track") !== "all") {
        params.set("track", "all");
        navigate({ search: `?${params.toString()}` }, { replace: true });
      }
    }
  }, [trackOptions, selectedTrack, location.search, navigate]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get("tab");
    if (tabParam && TABS.some((t) => t.id === tabParam) && tabParam !== activeTab) {
      setActiveTab(tabParam);
    }
    const trackParam = params.get("track");
    const validTrackIds = trackOptions.map((t) => t.id);
    if (trackParam && validTrackIds.includes(trackParam) && trackParam !== selectedTrack) {
      setSelectedTrack(trackParam);
    }
  }, [location.search, activeTab, selectedTrack, trackOptions]);

  const [insights, setInsights] = useState({
    subjects: [],
    subtopics: [],
    wrongQuestions: [],
    reviewQueue: [],
    attemptTimeline: [],
    studyActivity: {},
    timeSummary: {},
    difficultySummary: { counts: {} },
    mockSummary: {},
    attemptedQuestionCount: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const [retryKey, setRetryKey] = useState(0);

  const handleRetry = useCallback(() => {
    clearInsightsCache();
    setError("");
    setRetryKey((k) => k + 1);
  }, []);

  const allQuestionsRef = useRef(allQuestions);
  allQuestionsRef.current = allQuestions;

  const allQuestionsCount = Array.isArray(allQuestions) ? allQuestions.length : 0;

  useEffect(() => {
    let active = true;

    const loadInsights = async () => {
      setIsLoading(true);
      setError("");
      try {
        const questionsList = Array.isArray(allQuestions) && allQuestions.length > 0
          ? allQuestions
          : allQuestionsRef.current;
        const result = await loadWeakTopicInsights({
          questions: Array.isArray(questionsList) && questionsList.length > 0 ? questionsList : null,
          includeAptitude: true,
          includeIsro: true,
          includeUgcnet: true,
        });
        if (active) {
          setInsights(result || {
            subjects: [],
            subtopics: [],
            wrongQuestions: [],
            reviewQueue: [],
            attemptTimeline: [],
            studyActivity: {},
            timeSummary: {},
            difficultySummary: { counts: {} },
            mockSummary: {},
            attemptedQuestionCount: 0,
          });
        }
      } catch (loadError) {
        if (active) {
          setError(loadError.message || "Unable to load practice insights.");
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void loadInsights();

    return () => {
      active = false;
    };
  }, [allQuestionsCount, retryKey]);

  useEffect(() => {
    const handleDataUpdate = () => {
      clearInsightsCache();
      setRetryKey((k) => k + 1);
    };

    window.addEventListener("gateqa:progress-updated", handleDataUpdate);
    window.addEventListener("gateqa:sync-complete", handleDataUpdate);
    window.addEventListener("gateqa:workspace-imported", handleDataUpdate);
    window.addEventListener(ALL_GATE_GA_ENABLED_CHANGE_EVENT, handleDataUpdate);

    return () => {
      window.removeEventListener("gateqa:progress-updated", handleDataUpdate);
      window.removeEventListener("gateqa:sync-complete", handleDataUpdate);
      window.removeEventListener("gateqa:workspace-imported", handleDataUpdate);
      window.removeEventListener(ALL_GATE_GA_ENABLED_CHANGE_EVENT, handleDataUpdate);
    };
  }, []);

  const scopedInsights = useMemo(() => {
    const safeInsights = insights || {};
    const subjects = Array.isArray(safeInsights.subjects) ? safeInsights.subjects : [];
    const subtopics = Array.isArray(safeInsights.subtopics) ? safeInsights.subtopics : [];
    const wrongQuestions = Array.isArray(safeInsights.wrongQuestions) ? safeInsights.wrongQuestions : [];
    const reviewQueue = Array.isArray(safeInsights.reviewQueue) ? safeInsights.reviewQueue : [];

    const filteredSubjects = subjects.filter((s) => isSubjectInTrack(s?.key || s?.subjectSlug || s, selectedTrack, selectedBranches));
    const filteredSubtopics = subtopics.filter((st) => isSubjectInTrack(st?.subjectSlug || st?.key || st, selectedTrack, selectedBranches));
    const filteredWrong = wrongQuestions.filter((q) => isSubjectInTrack(q, selectedTrack, selectedBranches));
    const filteredReview = reviewQueue.filter((q) => isSubjectInTrack(q, selectedTrack, selectedBranches));
    const hasPracticeEvents = Array.isArray(safeInsights.practiceEvents);
    const filteredPracticeEvents = hasPracticeEvents
      ? safeInsights.practiceEvents.filter((event) => isSubjectInTrack(event, selectedTrack, selectedBranches))
      : undefined;
    const scopedAttemptTimeline = hasPracticeEvents
      ? buildTrackScopedTimeline(filteredPracticeEvents)
      : (Array.isArray(safeInsights.attemptTimeline) ? safeInsights.attemptTimeline : []);
    const scopedAttemptedCount = filteredSubjects.reduce((sum, s) => sum + Number(s.attemptedCount || 0), 0);
    const rawAttemptedCount = Number(safeInsights.attemptedQuestionCount || 0);

    let attemptedQuestionCount = scopedAttemptedCount;
    if (selectedTrack === "all") {
      if (filteredSubjects.length === subjects.length || scopedAttemptedCount === 0) {
        attemptedQuestionCount = rawAttemptedCount > 0 ? rawAttemptedCount : scopedAttemptedCount;
      }
    } else {
      if (scopedAttemptedCount === 0 && (filteredReview.length > 0 || filteredWrong.length > 0)) {
        attemptedQuestionCount = rawAttemptedCount > 0 ? rawAttemptedCount : (filteredReview.length + filteredWrong.length);
      }
    }

    return {
      ...safeInsights,
      subjects: filteredSubjects,
      subtopics: filteredSubtopics,
      wrongQuestions: filteredWrong,
      reviewQueue: filteredReview,
      attemptTimeline: scopedAttemptTimeline,
      ...(hasPracticeEvents ? { practiceEvents: filteredPracticeEvents } : {}),
      allBranchGaSummary: selectedTrack === "aptitude" ? null : (safeInsights.allBranchGaSummary || null),
      attemptedQuestionCount,
    };
  }, [insights, selectedTrack, selectedBranches]);

  const summary = useMemo(() => {
    const subjects = Array.isArray(scopedInsights.subjects) ? scopedInsights.subjects : [];
    const subtopics = Array.isArray(scopedInsights.subtopics) ? scopedInsights.subtopics : [];
    const wrongQuestions = Array.isArray(scopedInsights.wrongQuestions) ? scopedInsights.wrongQuestions : [];
    const reviewQueue = Array.isArray(scopedInsights.reviewQueue) ? scopedInsights.reviewQueue : [];
    const timeSummary = scopedInsights.timeSummary && typeof scopedInsights.timeSummary === "object"
      ? scopedInsights.timeSummary
      : {};
    const difficultySummary = scopedInsights.difficultySummary && typeof scopedInsights.difficultySummary === "object"
      ? scopedInsights.difficultySummary
      : {};
    const mockSummary = scopedInsights.mockSummary && typeof scopedInsights.mockSummary === "object"
      ? scopedInsights.mockSummary
      : {};
    const mockCorrectAttempts = Number(mockSummary.correctAttempts || 0);
    const mockIncorrectAttempts = Number(mockSummary.incorrectAttempts || 0);
    const mockScoredAttempts = mockCorrectAttempts + mockIncorrectAttempts;
    const totalCorrectAttempts = subjects.reduce((sum, s) => sum + Number(s.correctAttempts || 0), 0);
    const totalIncorrectAttempts = subjects.reduce((sum, s) => sum + Number(s.incorrectAttempts || 0), 0);
    const totalAttemptedCount = totalCorrectAttempts + totalIncorrectAttempts;
    const overallAccuracyRate = totalAttemptedCount > 0
      ? totalCorrectAttempts / totalAttemptedCount
      : 0;
    const averageSubjectAccuracy = subjects.length
      ? subjects.reduce((total, item) => total + Number(item.accuracyRate || 0), 0) / subjects.length
      : 0;
    return {
      attemptedQuestionCount: Number(scopedInsights.attemptedQuestionCount || 0),
      weakSubjectCount: subjects.filter((item) => Number(item.accuracyRate || 0) < 0.7).length,
      weakSubtopicCount: subtopics.filter((item) => Number(item.accuracyRate || 0) < 0.7).length,
      averageSubjectAccuracy,
      overallAccuracyRate,
      totalCorrectAttempts,
      totalIncorrectAttempts,
      totalAttemptedCount,
      wrongQuestionCount: wrongQuestions.length,
      dueReviewCount: reviewQueue.length,
      averageDurationMs: Number(timeSummary.averageDurationMs || 0),
      hardQuestionCount: Number(difficultySummary.counts?.Hard || 0),
      mockAttemptedQuestionCount: Number(mockSummary.attemptedQuestionCount || 0),
      mockAccuracyRate: mockScoredAttempts > 0 ? mockCorrectAttempts / mockScoredAttempts : 0,
    };
  }, [scopedInsights]);

  const hasMockAttempts = summary.mockAttemptedQuestionCount > 0
    || Number(scopedInsights.mockSummary?.attemptCount || 0) > 0;

  return (
    <>
    <SEOHead
      title="Your GATE Practice Analytics & History | GateQA"
      description="Track your GATE CS practice progress with subject-wise accuracy, coverage stats, weak topic analysis, mock test history, and spaced repetition review."
      path="/insights"
    />
    <PageShell
      showHeader={false}
      onResume={hasResumeRoute ? onResumePractice : null}
      resumeLabel="Continue"
    >
      <section className="space-y-4 sm:space-y-5 pb-[calc(5rem+env(safe-area-inset-bottom,16px))] md:pb-10">
        {/* Hero header */}
        <header className="rounded-2xl sm:rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3.5 sm:p-5 shadow-[var(--shadow-card)] space-y-3 sm:space-y-4">
          {/* Top navigation row: Breadcrumbs/Back on left, Actions on right */}
          <div className="flex items-center justify-between gap-2.5 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink">
              <Link
                to={HOME_ROUTE}
                className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] shadow-xs focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
                aria-label="Back to Home"
                title="Home"
              >
                <FiHome className="text-base sm:text-lg shrink-0" />
              </Link>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <span className="text-[color:var(--color-text-muted)] opacity-50 text-xs select-none" aria-hidden="true">/</span>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[color:var(--color-primary-soft)] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold uppercase tracking-[0.08em] sm:tracking-[0.12em] text-[color:var(--color-primary-text)] whitespace-nowrap shrink-0">
                  <FaChartLine className="text-xs shrink-0" />
                  <span>Insights</span>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                role="switch"
                onClick={toggleTheme}
                aria-label={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
                aria-checked={isDarkMode}
                title={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
                className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-xs transition hover:bg-[color:var(--color-surface-muted)] focus:outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
              >
                {isDarkMode ? (
                  <FiSun className="h-4 w-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <FiMoon className="h-4 w-4 text-slate-600" aria-hidden="true" />
                )}
              </button>
              <Link
                to={selectedTrack === "all" ? PRACTICE_ROUTE : `${PRACTICE_ROUTE}?track=${selectedTrack}`}
                aria-label="Open Practice"
                className="inline-flex h-9 sm:h-10 items-center gap-1.5 sm:gap-2 rounded-xl bg-[color:var(--color-primary)] px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-white transition hover:bg-[color:var(--color-primary-hover)] shadow-xs sm:shadow-sm shrink-0"
              >
                <FaCompass className="text-xs sm:text-sm shrink-0" />
                <span>
                  <span className="hidden sm:inline">Open </span>Practice
                </span>
              </Link>
            </div>
          </div>

          {/* Bottom row: Title & Description on left, Track Switcher on right */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pt-2 sm:pt-3 border-t border-[color:var(--color-border)]">
            <h1 className="min-w-0 text-xl sm:text-2xl font-normal font-display tracking-normal text-[color:var(--color-text)] text-balance">
              Performance &amp; Practice Analytics
            </h1>

            {/* Track Switcher */}
            <div className="w-full md:w-auto shrink-0 overflow-x-auto scrollbar-none">
              <div className="inline-flex w-full md:w-auto items-center rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-1 text-xs font-semibold shadow-xs gap-1">
                {trackOptions.map((option) => {
                  const TrackIcon = TRACK_ICONS[option.id] || FaGraduationCap;
                  const isSelected = selectedTrack === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={`insights-track-${option.id}`}
                      onClick={() => handleTrackChange(option.id)}
                      className={`flex-1 md:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] sm:text-xs rounded-lg border transition-all whitespace-nowrap ${
                        isSelected
                          ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-sm font-bold border-[color:var(--color-border)]"
                          : "border-transparent text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)]"
                      }`}
                    >
                      <TrackIcon className="text-xs shrink-0" />
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </header>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <LoadingState
              label="Building insights from your practice and mock history..."
              layout="inline"
              size="xs"
              textClassName="text-sm text-[color:var(--color-text-muted)] font-medium"
            />
          </div>
        ) : error ? (
          <div className="rounded-[var(--radius-card)] border border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] p-4 sm:p-5 text-sm text-[color:var(--color-warning-text)] shadow-[var(--shadow-card)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <FaExclamationTriangle className="text-base shrink-0" />
                <p>{error}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center justify-center rounded-xl bg-[color:var(--color-surface)] border border-[color:var(--color-border)] px-4 py-2 text-xs font-semibold text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)] transition shadow-sm"
                >
                  Try Again
                </button>
                <Link
                  to={PRACTICE_ROUTE}
                  className="inline-flex items-center justify-center rounded-xl bg-[color:var(--color-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[color:var(--color-primary-hover)] transition shadow-sm"
                >
                  Open Practice
                </Link>
              </div>
            </div>
          </div>
        ) : (activeTab !== "mock-history" && summary.attemptedQuestionCount <= 0 && !hasMockAttempts) ? (
          <div className="rounded-[var(--radius-card)] border border-dashed border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-6 sm:p-8 text-center shadow-[var(--shadow-soft)]">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)]">
              <FaLightbulb />
            </div>
            <h2 className="mt-4 text-xl font-semibold text-[color:var(--color-text)]">No insights yet</h2>
            <p className="mt-2 text-sm leading-6 text-[color:var(--color-text-muted)]">
              Start solving a few questions and this page will highlight your weak subjects and subtopics.
            </p>
            <Link
              to={PRACTICE_ROUTE}
              className="mt-5 inline-flex min-h-[48px] items-center rounded-2xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-sky-700"
            >
              Start Practice
            </Link>
          </div>
        ) : (
          <>
            {/* Tab navigation */}
            <nav
              aria-label="Performance insights navigation"
              className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none overscroll-x-contain rounded-2xl border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-1 sm:p-1.5 shadow-xs"
            >
              {TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                const TabIcon = tab.icon;
                const shortLabel = tab.id === "practice-log"
                  ? "Daily Log"
                  : tab.id === "review"
                    ? "Review"
                    : tab.id === "wrong"
                      ? "Wrong"
                      : tab.id === "mock-history"
                        ? "Mocks"
                        : tab.id === "infographics"
                          ? "Charts"
                          : "Overview";
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      if (el) {
                        tabButtonRefs.current[tab.id] = el;
                      }
                    }}
                    type="button"
                    aria-label={tab.label}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => handleTabChange(tab.id)}
                    className={`shrink-0 sm:flex-1 sm:min-w-0 min-h-[42px] inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-xl border px-3 py-2 sm:px-3 sm:py-2.5 text-xs font-semibold transition-all ${
                      isActive
                        ? "bg-[color:var(--color-surface)] text-[color:var(--color-text)] shadow-sm font-bold border-[color:var(--color-border)]"
                        : "border-transparent text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)] hover:bg-[color:var(--color-surface)]"
                    }`}
                  >
                    <TabIcon className={`text-xs shrink-0 ${isActive ? "text-sky-600 dark:text-sky-400" : ""}`} />
                    <span className="text-xs sm:text-sm whitespace-nowrap">
                      <span className="inline sm:hidden">{shortLabel}</span>
                      <span className="hidden sm:inline">{tab.label}</span>
                    </span>
                    {tab.id === "practice-log" && (
                      <span
                        className={`inline-flex items-center justify-center h-5 px-1.5 rounded-full text-[10px] font-bold uppercase tracking-[0.05em] leading-none border whitespace-nowrap ${
                          isActive
                            ? "bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/30"
                            : "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25"
                        }`}
                      >
                        New
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Tab content */}
            <div key={activeTab} className="min-h-[400px] animate-fade-in">
              {activeTab === "overview" && (
                <OverviewTab
                  insights={scopedInsights}
                  summary={summary}
                  onOpenPracticeLog={handleOpenPracticeLog}
                />
              )}
              {activeTab === "practice-log" && (
                <PracticeLogTab
                  practiceEvents={Array.isArray(scopedInsights.practiceEvents) ? scopedInsights.practiceEvents : []}
                  overviewAttemptedCount={summary.attemptedQuestionCount}
                  initialPeriod={queryParams.get("period") || "day"}
                  initialDateKey={queryParams.get("date") || ""}
                  initialSource={queryParams.get("source") || "all"}
                  initialSubject={queryParams.get("subject") || "all"}
                  onSyncUrlParams={handleSyncPracticeLogParams}
                />
              )}
              {activeTab === "review" && (
                <ReviewQueueTab reviewQueue={scopedInsights.reviewQueue || []} onSwitchTab={handleTabChange} />
              )}
              {activeTab === "infographics" && (
                <InfographicsTab
                  insights={scopedInsights}
                  summary={summary}
                  onOpenPracticeLog={handleOpenPracticeLog}
                />
              )}
              {activeTab === "wrong" && (
                <WrongAnswersTab wrongQuestions={scopedInsights.wrongQuestions || []} onSwitchTab={handleTabChange} />
              )}
              {activeTab === "mock-history" && (
                <MockHistoryPanel
                  onStartMockTest={onStartMockTest}
                  initialOpenAttemptId={requestedAttemptId}
                />
              )}
            </div>
          </>
        )}
      </section>
    </PageShell>
    </>
  );
};

export default InsightsPage;
