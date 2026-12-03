import React, { useContext, useEffect, useMemo, useState } from "react";
import { FiCompass, FiRefreshCw } from "react-icons/fi";
import { FilterActionsContext, FilterStateContext } from "../../contexts/FilterContext";
import {
  ALL_GATE_GA_BRANCHES,
  GATE_GA_BRANCH_OPTIONS,
  useAllGateGaEnabled,
} from "../../utils/allGateGaPreference";

export default function GaAllBranchesToggle({ variant = "sidebar", className = "" }) {
  const [localAllGateGaEnabled, setLocalAllGateGaEnabled] = useAllGateGaEnabled();
  const filterState = useContext(FilterStateContext);
  const filterActions = useContext(FilterActionsContext);

  const allGateGaEnabled = typeof filterState?.allGateGaEnabled === "boolean"
    ? filterState.allGateGaEnabled
    : localAllGateGaEnabled;
  const setAllGateGaEnabled = filterActions?.setAllGateGaEnabled || setLocalAllGateGaEnabled;

  const isSidebar = variant === "sidebar";
  const isOnboarding = variant === "onboarding";

  const activeTags = filterState?.practiceStructuredTags || filterState?.structuredTags || {};
  const filters = filterState?.filters || {};
  const selectedGaBranches = Array.isArray(filters.selectedGaBranches) ? filters.selectedGaBranches : [];
  const selectedSubjects = Array.isArray(filters.selectedSubjects) ? filters.selectedSubjects : [];
  const selectedSubtopics = Array.isArray(filters.selectedSubtopics) ? filters.selectedSubtopics : [];
  const gaOverlayLoading = Boolean(filterState?.gaOverlayLoading);
  const gaOverlayError = String(filterState?.gaOverlayError || "");
  const updateFilters = filterActions?.updateFilters;
  const retryGaOverlay = filterActions?.retryGaOverlay;

  const gaSubtopics = useMemo(() => {
    const rawList = activeTags?.structuredSubtopics?.ga || [];
    return [...rawList].sort((left, right) =>
      String(left?.label || left?.slug || "").localeCompare(String(right?.label || right?.slug || ""))
    );
  }, [activeTags?.structuredSubtopics?.ga]);

  const gaQuestionCount = useMemo(() => {
    const gaSubject = (activeTags?.subjects || []).find((s) => s?.slug === "ga");
    return Number(gaSubject?.count || 0);
  }, [activeTags?.subjects]);

  const selectedSubtopicSet = useMemo(() => new Set(selectedSubtopics), [selectedSubtopics]);
  const gaSubtopicSlugs = useMemo(
    () => gaSubtopics.map((subtopic) => subtopic?.slug).filter(Boolean),
    [gaSubtopics]
  );

  const [isTopicsExpanded, setIsTopicsExpanded] = useState(false);

  useEffect(() => {
    if (gaSubtopicSlugs.some((slug) => selectedSubtopicSet.has(slug))) {
      setIsTopicsExpanded(true);
    }
  }, [gaSubtopicSlugs, selectedSubtopicSet]);

  const isAllSixSelected = ALL_GATE_GA_BRANCHES.every((code) => selectedGaBranches.includes(code));
  const hasGaFilterActive = selectedGaBranches.length > 0;
  const allGaSubtopicsSelected = gaSubtopicSlugs.length > 0
    && gaSubtopicSlugs.every((slug) => selectedSubtopicSet.has(slug));

  const handleToggleEnabled = () => {
    setAllGateGaEnabled((prev) => !prev);
  };

  const applyGaBranchesUpdate = (nextBranches) => {
    if (!updateFilters) return;
    const cleanedSubjects = selectedSubjects.filter(
      (slug) => slug !== "da:general-aptitude" && slug !== "ga"
    );
    if (cleanedSubjects.length !== selectedSubjects.length) {
      updateFilters({
        selectedGaBranches: nextBranches,
        selectedSubjects: cleanedSubjects,
      });
      return;
    }
    updateFilters({ selectedGaBranches: nextBranches });
  };

  const handleToggleFilterGaOnlyAllSix = () => {
    if (isAllSixSelected) {
      applyGaBranchesUpdate([]);
      return;
    }
    applyGaBranchesUpdate([...ALL_GATE_GA_BRANCHES]);
  };

  const handleToggleSourceBranch = (branchCode) => {
    if (selectedGaBranches.includes(branchCode)) {
      applyGaBranchesUpdate(selectedGaBranches.filter((code) => code !== branchCode));
      return;
    }
    applyGaBranchesUpdate([...selectedGaBranches, branchCode]);
  };

  const handleSubtopicToggle = (subtopicSlug) => {
    if (!updateFilters) return;
    const nextSubtopics = selectedSubtopics.includes(subtopicSlug)
      ? selectedSubtopics.filter((slug) => slug !== subtopicSlug)
      : [...selectedSubtopics, subtopicSlug];
    updateFilters({ selectedSubtopics: nextSubtopics });
  };

  const handleBulkSubtopicsToggle = () => {
    if (!updateFilters || gaSubtopicSlugs.length === 0) return;
    if (allGaSubtopicsSelected) {
      const removeSet = new Set(gaSubtopicSlugs);
      updateFilters({
        selectedSubtopics: selectedSubtopics.filter((slug) => !removeSet.has(slug)),
      });
      return;
    }
    const nextSet = new Set(selectedSubtopics);
    gaSubtopicSlugs.forEach((slug) => nextSet.add(slug));
    updateFilters({ selectedSubtopics: Array.from(nextSet) });
  };

  if (isOnboarding) {
    return (
      <div
        data-testid="ga-all-branches-onboarding-card"
        className={`rounded-[12px] border p-3.5 sm:px-5 sm:py-3.5 transition-colors duration-150 ${
          allGateGaEnabled
            ? "bg-[#14181E] border-[#6B9BFF] ring-1 ring-[#6B9BFF]/30"
            : "bg-[#14181E] border-[#2A313B]"
        } ${className}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FiCompass className="h-4 w-4 shrink-0 text-[#6B9BFF]" aria-hidden="true" />
              <span className="text-sm sm:text-[15px] font-semibold text-[#E8EDF4]">
                All-Branch GATE GA
              </span>
              <span className="rounded-full border border-[#1D4ED8]/40 bg-[#131B2A] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#93C5FD]">
                Shared Syllabus
              </span>
              <span className="rounded-full border border-[#2A313B] bg-[#1B2129] px-2 py-0.5 text-[10px] font-medium text-[#9AA4B2]">
                Does not count toward 2-paper cap
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#9AA4B2]">
              Practice deduplicated General Aptitude PYQs from all 6 GATE papers (CSE, DA, EC, EE, ME &amp; CE) alongside your selected discipline(s).
            </p>
          </div>

          <button
            type="button"
            role="switch"
            id="onboarding-all-gate-ga-toggle"
            aria-label="Enable All-Branch GATE GA"
            aria-checked={allGateGaEnabled}
            onClick={handleToggleEnabled}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6B9BFF] ${
              allGateGaEnabled ? "bg-[#6B9BFF]" : "bg-[#2A313B]"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-150 ${
                allGateGaEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>
    );
  }

  if (!isSidebar) {
    return (
      <div
        data-testid="ga-all-branches-profile-card"
        className={`rounded-xl border p-4 transition-colors duration-150 ${
          allGateGaEnabled
            ? "bg-[#EFF5FF] dark:bg-[#1C2B41] border-[#285FC7]/50 dark:border-[#477FE8]/50"
            : "bg-[#EEF1F5]/50 dark:bg-[#1C222B]/60 border-[#DCE2E9] dark:border-[#30363D]"
        } ${className}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FiCompass className="h-4 w-4 shrink-0 text-[#285FC7] dark:text-[#477FE8]" aria-hidden="true" />
              <span className="text-sm font-bold text-[#1F2937] dark:text-[#E6EDF3]">
                All-Branch GATE General Aptitude
              </span>
              <span className="rounded-full border border-[#285FC7]/30 dark:border-[#477FE8]/40 bg-white/80 dark:bg-[#161B22] px-2 py-0.5 text-[10px] font-semibold text-[#285FC7] dark:text-[#93c5fd] tabular-nums">
                6 Papers · 0 Slots Used
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#9DA7B3]">
              Include deduplicated GATE GA PYQs from CSE, DA, EC, EE, ME &amp; CE in Practice without using a discipline slot.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            id="profile-all-gate-ga-toggle"
            aria-label="Enable All-Branch GATE GA"
            aria-checked={allGateGaEnabled}
            onClick={handleToggleEnabled}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#285FC7] dark:focus-visible:ring-[#477FE8] ${
              allGateGaEnabled ? "bg-[#285FC7] dark:bg-[#477FE8]" : "bg-slate-300 dark:bg-slate-600"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-150 ${
                allGateGaEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="ga-all-branches-sidebar-card"
      className={`gate-all-ga-section-wrapper flex min-h-0 flex-col overflow-hidden rounded-xl border border-sky-300/70 bg-sky-50/50 dark:border-sky-700/50 dark:bg-sky-950/20 p-3 ${className}`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <FiCompass className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="text-sm font-semibold text-sky-800 dark:text-sky-300">
              All-Branch GATE GA
            </span>
            {allGateGaEnabled && !gaOverlayLoading && gaQuestionCount > 0 ? (
              <span
                data-testid="ga-overlay-count-pill"
                className="rounded-full border border-sky-300/70 bg-sky-100/90 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none text-sky-800 dark:border-sky-700/60 dark:bg-sky-900/50 dark:text-sky-200"
              >
                {gaQuestionCount.toLocaleString()} Qs
              </span>
            ) : (
              <span className="rounded-full border border-sky-300/60 bg-sky-100/70 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-sky-700 dark:border-sky-700/50 dark:bg-sky-900/40 dark:text-sky-300">
                6 Papers
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-snug text-[color:var(--color-text-muted)]">
            {allGateGaEnabled
              ? (gaOverlayLoading ? "Loading unified GA across 6 branches..." : "Deduplicated GA from CSE, DA, EC, EE, ME & CE")
              : "Practice official GA across all 6 GATE branches"}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          id="all-gate-ga-toggle"
          aria-label="Enable All-Branch GATE GA"
          aria-checked={allGateGaEnabled}
          onClick={handleToggleEnabled}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
            allGateGaEnabled ? "bg-sky-600 dark:bg-sky-500" : "bg-[color:var(--color-neutral-border)]"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[color:var(--color-surface)] shadow transition-transform duration-150 ${
              allGateGaEnabled ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {/* Loading / Retry states */}
      {allGateGaEnabled && gaOverlayLoading && (
        <div className="mt-3 border-t border-sky-200/60 dark:border-sky-800/50 pt-2.5">
          <div className="flex items-center gap-2 py-1 text-xs text-[color:var(--color-text-muted)] animate-pulse">
            <span className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
            Loading unified General Aptitude index...
          </div>
        </div>
      )}

      {allGateGaEnabled && gaOverlayError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-2.5 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span className="min-w-0 flex-1 truncate font-medium" title={gaOverlayError}>
            Failed to load GA index
          </span>
          {retryGaOverlay && (
            <button
              type="button"
              onClick={retryGaOverlay}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-400/70 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:bg-amber-900/40 dark:text-amber-100"
            >
              <FiRefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      )}

      {/* Expanded controls when enabled */}
      {allGateGaEnabled && (
        <div className="mt-3 space-y-2.5 border-t border-sky-200/70 dark:border-sky-800/50 pt-3">
          {/* Quick Filter GA Only (All 6) + context note */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="filter-ga-only-all6"
              aria-pressed={isAllSixSelected}
              onClick={handleToggleFilterGaOnlyAllSix}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isAllSixSelected
                  ? "border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500"
                  : "border-sky-300/80 bg-[color:var(--color-surface)] text-sky-800 hover:bg-sky-100/70 dark:border-sky-700/60 dark:text-sky-300 dark:hover:bg-sky-900/40"
              }`}
            >
              Filter GA Only (All 6)
            </button>
            <span className="text-[11px] text-[color:var(--color-text-muted)] truncate">
              {hasGaFilterActive ? `${selectedGaBranches.length}/6 GA active` : "Tech + All GA"}
            </span>
          </div>

          {/* 6 Source Branch Chips */}
          <div>
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">
              Filter by GA Source Paper
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="GA source branches">
              {GATE_GA_BRANCH_OPTIONS.map((branch) => {
                const isSelected = selectedGaBranches.includes(branch.code);
                return (
                  <button
                    key={branch.code}
                    type="button"
                    data-testid={`ga-source-chip-${branch.code}`}
                    aria-pressed={isSelected}
                    aria-label={`Filter ${branch.shortLabel} General Aptitude`}
                    title={branch.label}
                    onClick={() => handleToggleSourceBranch(branch.code)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                      isSelected
                        ? "border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500"
                        : "border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text-muted)] hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300"
                    }`}
                  >
                    {branch.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unioned GA Subtopics */}
          {gaSubtopics.length > 0 && (
            <div className="pt-0.5">
              <div className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-xs font-medium text-[color:var(--color-text)]">
                  GA Topics <span className="tabular-nums text-[color:var(--color-text-muted)]">({gaSubtopics.length})</span>
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsTopicsExpanded((prev) => !prev)}
                    aria-label={isTopicsExpanded ? "Hide General Aptitude topics" : "Show General Aptitude topics"}
                    className="rounded border border-sky-300/70 dark:border-sky-700/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 dark:hover:bg-sky-900/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  >
                    {isTopicsExpanded ? "Hide" : "Show"}
                  </button>
                  {isTopicsExpanded && (
                    <button
                      type="button"
                      onClick={handleBulkSubtopicsToggle}
                      aria-label={allGaSubtopicsSelected ? "Clear all General Aptitude topics" : "Select all General Aptitude topics"}
                      className="rounded border border-[color:var(--color-primary-border)] px-2 py-0.5 text-xs font-semibold text-[color:var(--color-primary-text)] hover:bg-[color:var(--color-primary-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    >
                      {allGaSubtopicsSelected ? "Clear All" : "Select All"}
                    </button>
                  )}
                </div>
              </div>

              {isTopicsExpanded && (
                <div className="ml-2 mt-1.5 max-h-48 space-y-1 overflow-y-auto border-l-2 border-sky-300/60 dark:border-sky-700/50 pl-2.5 pr-1">
                  {gaSubtopics.map((subtopic) => (
                    <label key={subtopic.slug} className="group/sub flex min-w-0 cursor-pointer items-center py-0.5">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                        checked={selectedSubtopicSet.has(subtopic.slug)}
                        onChange={() => handleSubtopicToggle(subtopic.slug)}
                      />
                      <span
                        className="ml-2 truncate text-xs text-[color:var(--color-text-muted)] group-hover/sub:text-[color:var(--color-text)]"
                        title={subtopic.label}
                      >
                        {subtopic.label}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

