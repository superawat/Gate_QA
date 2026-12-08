import React from 'react';
import YearFilter from './YearFilter';
import YearRangeFilter from './YearRangeFilter';
import TopicFilter from './TopicFilter';
import AptitudeTopicFilter from './AptitudeTopicFilter';
import ProgressFilterToggles from './ProgressFilterToggles';
import DaToggle from './DaToggle';
import IsroToggle from './IsroToggle';
import UgcnetToggle from './UgcnetToggle';
import BranchTopicFilter from './BranchTopicFilter';
import GaAllBranchesToggle from './GaAllBranchesToggle';
import { useFilterState, useFilterActions } from '../../contexts/FilterContext';

const TYPE_BUTTON_STYLES = {
    MCQ: {
        selected: 'bg-[color:var(--color-info-soft)] text-[color:var(--color-info-text)] border-[color:var(--color-info-border)] hover:bg-[color:var(--color-primary-soft-hover)]',
        unselected: 'bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] border-[color:var(--color-border)] hover:bg-[color:var(--color-surface)] hover:text-[color:var(--color-text)]'
    },
    MSQ: {
        selected: 'bg-[color:var(--color-warning-soft)] text-[color:var(--color-warning-text)] border-[color:var(--color-warning-border)] hover:bg-[color:var(--color-warning-soft)]',
        unselected: 'bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] border-[color:var(--color-border)] hover:bg-[color:var(--color-surface)] hover:text-[color:var(--color-text)]'
    },
    NAT: {
        selected: 'bg-[color:var(--color-purple-soft)] text-[color:var(--color-purple-text)] border-[color:var(--color-purple-border)] hover:bg-[color:var(--color-purple-soft)]',
        unselected: 'bg-[color:var(--color-surface-muted)] text-[color:var(--color-text-muted)] border-[color:var(--color-border)] hover:bg-[color:var(--color-surface)] hover:text-[color:var(--color-text)]'
    }
};
const QUESTION_TYPES = ['MCQ', 'MSQ', 'NAT'];

const FilterSidebar = ({ className = "", onClose, isDrawer = false }) => {
    const {
        filteredQuestions,
        practiceFilteredQuestions,
        totalQuestions,
        practiceTotalQuestions,
        filters,
        structuredTags,
        practiceStructuredTags,
        isCseEnrolled = true,
        isDaEnrolled = false,
        isEcEnrolled = false,
        isEeEnrolled = false,
        isMeEnrolled = false,
        isCeEnrolled = false,
    } = useFilterState();
    const activeFilteredQuestions = practiceFilteredQuestions ?? filteredQuestions;
    const activeTotalQuestions = practiceTotalQuestions ?? totalQuestions;
    const activeStructuredTags = practiceStructuredTags ?? structuredTags;

    const {
        updateFilters,
        clearFilters,
        setHideSolved,
        setShowOnlyBookmarked,
        setShowOnlySolved,
        setUnlockDetailedSolutions
    } = useFilterActions();
    const questionTypes = Array.isArray(activeStructuredTags.questionTypes) && activeStructuredTags.questionTypes.length > 0
        ? activeStructuredTags.questionTypes
        : QUESTION_TYPES;
    const selectedTypes = Array.isArray(filters.selectedTypes) ? filters.selectedTypes : [...questionTypes];
    const hideYearFilters = activeStructuredTags.hideYearFilters || questionTypes.length === 1 && questionTypes[0] === 'MCQ' && activeStructuredTags.yearSets?.length === 0;
    const hasSearchQuery = String(filters.searchQuery || '').trim() !== '';
    const isRangeActive = Array.isArray(filters.yearRange)
        && filters.yearRange.length === 2
        && (
            Number(filters.yearRange[0]) !== Number(activeStructuredTags.minYear)
            || Number(filters.yearRange[1]) !== Number(activeStructuredTags.maxYear)
        );
    const hasActiveFilters = filters.selectedYearSets.length > 0
        || filters.selectedSubjects.length > 0
        || filters.selectedSubtopics.length > 0
        || (Array.isArray(filters.selectedGaBranches) && filters.selectedGaBranches.length > 0)
        || selectedTypes.length < questionTypes.length
        || (!hideYearFilters && isRangeActive)
        || filters.hideSolved
        || filters.showOnlySolved
        || filters.showOnlyBookmarked
        || filters.unlockDetailedSolutions
        || hasSearchQuery;

    return (
        <aside className={`flex min-h-0 flex-shrink-0 flex-col overflow-y-auto border-r border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] ${className}`}>
            {/* Reset / Clean filters (if needed) */}
            <div className="z-10 flex flex-shrink-0 items-center justify-between border-b border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-2.5">
                <span className="text-sm font-semibold tabular-nums text-[color:var(--color-text)]">
                    {activeFilteredQuestions.length} / {activeTotalQuestions} results
                </span>
                <div className="flex min-w-[3.75rem] items-center justify-end gap-2">
                    <button
                        onClick={clearFilters}
                        disabled={!hasActiveFilters}
                        aria-hidden={!hasActiveFilters}
                        className={`text-xs font-bold uppercase tracking-wide transition-colors ${hasActiveFilters ? 'text-[color:var(--color-primary-text)] hover:text-[color:var(--color-primary-hover)]' : 'pointer-events-none opacity-0'}`}
                    >
                        Reset
                    </button>
                    {onClose && (
                        <button type="button" onClick={onClose} aria-label="Close filters" className="text-[color:var(--color-text-muted)] hover:text-[color:var(--color-text)] md:hidden">
                            <span className="sr-only">Close</span>
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    )}
                </div>
            </div>


            <div className="z-10 flex-shrink-0 border-b border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-2">
                <div className="flex-1 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] p-2.5">
                    <ProgressFilterToggles
                        hideSolved={filters.hideSolved}
                        showOnlySolved={filters.showOnlySolved}
                        showOnlyBookmarked={filters.showOnlyBookmarked}
                        unlockDetailedSolutions={filters.unlockDetailedSolutions}
                        onToggleHideSolved={setHideSolved}
                        onToggleShowOnlySolved={setShowOnlySolved}
                        onToggleShowBookmarked={setShowOnlyBookmarked}
                        onToggleUnlockDetailedSolutions={setUnlockDetailedSolutions}
                    />
                </div>
            </div>

            {/* Question Type Filter (Horizontal Toggles) */}
            <div className="relative z-10 flex-shrink-0 border-b border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-4 py-3 mb-1.5">
                <div className="mb-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">Question Type</h3>
                </div>
                <div className="flex gap-2">
                    {questionTypes.map((type) => {
                        const isSelected = selectedTypes.includes(type);
                        const typeStyle = TYPE_BUTTON_STYLES[type] || TYPE_BUTTON_STYLES.MCQ;

                        return (
                            <button
                                key={type}
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const current = selectedTypes;
                                    let next;
                                    if (current.includes(type)) {
                                        next = current.filter(t => t !== type);
                                    } else {
                                        next = [...current, type];
                                    }
                                    updateFilters({ selectedTypes: next });
                                }}
                                aria-pressed={isSelected}
                                className={`flex-1 rounded-lg border px-1 py-1.5 text-sm font-semibold transition-all duration-150 ease-out active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-blue-400 cursor-pointer pointer-events-auto relative z-20 ${isSelected ? typeStyle.selected : typeStyle.unselected}`}
                            >
                                {type}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Scrollable Filter Content */}
            <div className={`p-3 ${isDrawer || onClose ? 'pb-24' : 'pb-6'}`}>
                <div className="flex flex-col gap-4">

                    {/* ── All-Branch GATE General Aptitude Card (above discipline cards) ── */}
                    <GaAllBranchesToggle variant="sidebar" />

                    {/* ── GATE CSE Section (distinct card with toggle + subjects) ── */}
                    {isCseEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-3">
                            <TopicFilter />
                        </div>
                    )}

                    {/* ── GATE DA Section (distinct card with toggle + subjects) ── */}
                    {isDaEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[color:var(--color-purple-border)] bg-[color:var(--color-purple-soft)]/50 p-3">
                            <DaToggle />
                        </div>
                    )}

                    {/* ── GATE EC (ECE) Section ── */}
                    {isEcEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-amber-300/60 bg-gradient-to-br from-amber-50/70 to-orange-50/40 dark:border-amber-700/50 dark:from-amber-950/25 dark:to-orange-950/15 p-3">
                            <BranchTopicFilter branch="ec" />
                        </div>
                    )}

                    {/* ── GATE EE Section ── */}
                    {isEeEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-yellow-300/60 bg-gradient-to-br from-yellow-50/70 to-amber-50/40 dark:border-yellow-700/50 dark:from-yellow-950/25 dark:to-amber-950/15 p-3">
                            <BranchTopicFilter branch="ee" />
                        </div>
                    )}

                    {/* ── GATE ME Section ── */}
                    {isMeEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-blue-300/60 bg-gradient-to-br from-blue-50/70 to-indigo-50/40 dark:border-blue-700/50 dark:from-blue-950/25 dark:to-indigo-950/15 p-3">
                            <BranchTopicFilter branch="me" />
                        </div>
                    )}

                    {/* ── GATE CE Section ── */}
                    {isCeEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-300/60 bg-gradient-to-br from-emerald-50/70 to-teal-50/40 dark:border-emerald-700/50 dark:from-emerald-950/25 dark:to-teal-950/15 p-3">
                            <BranchTopicFilter branch="ce" />
                        </div>
                    )}

                    {/* ── ISRO CS Section (distinct card with toggle + subjects) ── */}
                    {isCseEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-amber-300/50 bg-gradient-to-br from-amber-50/70 to-orange-50/40 dark:border-amber-700/40 dark:from-amber-950/25 dark:to-orange-950/15 p-3">
                            <IsroToggle />
                        </div>
                    )}

                    {/* ── UGC NET CS Section (distinct card with toggle + subjects) ── */}
                    {isCseEnrolled && (
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-teal-300/50 bg-gradient-to-br from-teal-50/70 to-cyan-50/40 dark:border-teal-700/40 dark:from-teal-950/25 dark:to-cyan-950/15 p-3">
                            <UgcnetToggle />
                        </div>
                    )}

                    {/* ── Aptitude Section (distinct card) ── */}
                    <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-pink-300/40 bg-gradient-to-br from-pink-50/60 to-rose-50/40 dark:border-pink-700/30 dark:from-pink-950/20 dark:to-rose-950/10 p-3">
                        <AptitudeTopicFilter />
                    </div>

                    {!hideYearFilters && (
                        <>
                            {/* ── Year Range Section (above Years) ── */}
                            <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)]">
                                <div className="mb-2 flex-shrink-0 border-b border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-3 py-2">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">Year Range</h3>
                                </div>
                                <div className="px-3 pb-3">
                                    <YearRangeFilter />
                                </div>
                            </div>

                            {/* ── Years Section ── */}
                            <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)]">
                                <div className="mb-2 flex-shrink-0 border-b border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-3 py-2">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">Years</h3>
                                </div>
                                <div className="px-3 pb-3">
                                    <YearFilter />
                                </div>
                            </div>
                        </>
                    )}

                </div>
            </div>
        </aside>
    );
};

export default FilterSidebar;
