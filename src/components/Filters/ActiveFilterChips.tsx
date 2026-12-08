import React, { useMemo } from 'react';
import { useFilterState, useFilterActions } from '../../contexts/FilterContext';
import { FaTimes } from 'react-icons/fa';
import { QuestionService } from '../../services/QuestionService';
import { formatTrackYearSetLabel, parseTrackYearSetKey, resolveCanonicalYearSetKey } from '../../utils/examTrack';
import { ALL_GATE_GA_BRANCHES } from '../../utils/allGateGaPreference';
import type {
    FilterActionsShape,
    FilterStateShape,
    StructuredSubtopics,
} from '../../types';

const BRANCH_CHIP_STYLES: Record<string, string> = {
    ec: 'border-amber-300/70 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300',
    ee: 'border-yellow-300/70 bg-yellow-50 text-yellow-800 dark:border-yellow-700/60 dark:bg-yellow-950/40 dark:text-yellow-300',
    me: 'border-blue-300/70 bg-blue-50 text-blue-800 dark:border-blue-700/60 dark:bg-blue-950/40 dark:text-blue-300',
    ce: 'border-emerald-300/70 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300',
};

const ActiveFilterChips = () => {
    const { filters = {}, structuredTags = {}, practiceStructuredTags } = useFilterState() as FilterStateShape;
    const { updateFilters, clearFilters } = useFilterActions() as FilterActionsShape;
    const activeTags = practiceStructuredTags ?? structuredTags;
    const {
        selectedYearSets = [],
        selectedSubjects = [],
        selectedSubtopics = [],
        selectedGaBranches = [],
        selectedTypes = [],
        yearRange,
        hideSolved = false,
        showOnlySolved = false,
        showOnlyBookmarked = false,
        searchQuery = ''
    } = filters;
    const {
        minYear = 0,
        maxYear = 0,
        subjects = [],
        yearSets = [],
        structuredSubtopics = {},
        questionTypes = ['MCQ', 'MSQ', 'NAT'],
    } = activeTags;

    const subjectLabelBySlug = useMemo(
        () => new Map(subjects.map((subject) => [subject.slug, subject.label])),
        [subjects]
    );

    const yearSetByKey = useMemo(() => {
        const map = new Map<string, any>();
        yearSets.forEach((yearSet) => {
            if (yearSet?.key) {
                map.set(yearSet.key, yearSet);
            }
            const canonical = resolveCanonicalYearSetKey(yearSet);
            if (canonical && !map.has(canonical)) {
                map.set(canonical, yearSet);
            }
        });
        return map;
    }, [yearSets]);

    const subtopicLabelBySlug = useMemo(() => {
        const map = new Map<string, string>();
        const subtopicsBySubject = structuredSubtopics as StructuredSubtopics;
        Object.keys(subtopicsBySubject || {}).forEach((subjectSlug) => {
            (subtopicsBySubject[subjectSlug] || []).forEach((subtopic) => {
                if (!map.has(subtopic.slug)) {
                    map.set(subtopic.slug, subtopic.label);
                }
            });
        });
        return map;
    }, [structuredSubtopics]);

    const availableTypes = Array.isArray(questionTypes) && questionTypes.length > 0
        ? questionTypes
        : ['MCQ', 'MSQ', 'NAT'];
    const isTypeConstrained = Array.isArray(selectedTypes)
        && selectedTypes.length > 0
        && selectedTypes.length < availableTypes.length;

    const removeYear = (yearSetKey: string) => {
        const targetCanonical = resolveCanonicalYearSetKey(yearSetKey);
        updateFilters({
            selectedYearSets: selectedYearSets.filter((y) => y !== yearSetKey && resolveCanonicalYearSetKey(y) !== targetCanonical),
        });
    };

    const removeSubject = (subjectSlug: string) => {
        updateFilters({ selectedSubjects: selectedSubjects.filter((subject) => subject !== subjectSlug) });
    };

    const removeSubtopic = (subtopicSlug: string) => {
        updateFilters({ selectedSubtopics: selectedSubtopics.filter((s) => s !== subtopicSlug) });
    };

    const removeGaBranch = (branch: string) => {
        updateFilters({ selectedGaBranches: selectedGaBranches.filter((b) => b !== branch) });
    };

    const resetRange = () => {
        updateFilters({ yearRange: [minYear, maxYear] });
    };

    const resetTypes = () => {
        updateFilters({ selectedTypes: [...availableTypes] });
    };

    const resetHideSolved = () => {
        updateFilters({ hideSolved: false });
    };

    const resetShowOnlySolved = () => {
        updateFilters({ showOnlySolved: false });
    };

    const resetShowBookmarkedOnly = () => {
        updateFilters({ showOnlyBookmarked: false });
    };

    const resetSearchQuery = () => {
        updateFilters({ searchQuery: '' });
    };

    const isRangeActive = yearRange && (yearRange[0] !== minYear || yearRange[1] !== maxYear);
    const hasSearchQuery = String(searchQuery || '').trim() !== '';
    const hasActiveFilters = selectedYearSets.length > 0
        || selectedSubjects.length > 0
        || selectedSubtopics.length > 0
        || selectedGaBranches.length > 0
        || isTypeConstrained
        || isRangeActive
        || hideSolved
        || showOnlySolved
        || showOnlyBookmarked
        || hasSearchQuery;

    if (!hasActiveFilters) return null;

    return (
        <div className="flex flex-wrap gap-1.5 mt-2 mb-1 animate-fadeIn">
            {hasSearchQuery && (
                <span className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-text)] shadow-sm">
                    Search: {searchQuery}
                    <button
                        type="button"
                        aria-label="Remove search filter"
                        onClick={resetSearchQuery}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-text-muted)] transition hover:bg-[color:var(--color-surface-muted)] hover:text-[color:var(--color-text)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]"
                    >
                        <FaTimes />
                    </button>
                </span>
            )}

            {selectedYearSets.map((yearSetKey) => {
                const yearMeta = yearSetByKey.get(yearSetKey) || yearSetByKey.get(resolveCanonicalYearSetKey(yearSetKey));
                const parsedKey = parseTrackYearSetKey(yearSetKey);
                const trackToken = String(yearMeta?.track || parsedKey?.track || '').toLowerCase();
                const isDa = trackToken === 'da';
                const isIt = trackToken === 'it';
                const isIsro = trackToken === 'isro';
                const isUgcnet = trackToken === 'ugcnet';
                const isEngineeringBranch = ['ec', 'ee', 'me', 'ce'].includes(trackToken);
                const isAdditional = Boolean(
                    yearMeta?.paperScope === 'additional_ga' ||
                    parsedKey?.isAdditional ||
                    /additional/i.test(yearSetKey)
                );
                const rawLabel = String(formatTrackYearSetLabel(yearSetKey) || QuestionService.formatYearSetLabel(yearSetKey) || '').trim();
                const label = isAdditional
                    ? (rawLabel.replace(/\s*additional(?:\s+questions?)?/i, '').trim() || (parsedKey?.year ? String(parsedKey.year) : rawLabel))
                    : isEngineeringBranch
                        ? (rawLabel.replace(/^(?:gate\s+)?(?:ec|ee|me|ce)\s+/i, '').trim() || rawLabel)
                        : rawLabel;

                return (
                    <span key={yearSetKey} className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-primary-text)] shadow-sm">
                        {label}
                        {isEngineeringBranch && (
                            <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide ${BRANCH_CHIP_STYLES[trackToken] || ''}`}>
                                {trackToken.toUpperCase()}
                            </span>
                        )}
                        {isIsro && (
                            <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-amber-700 dark:text-amber-300">
                                ISRO
                            </span>
                        )}
                        {isUgcnet && (
                            <span className="rounded-full border border-teal-400/40 bg-teal-400/10 px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-teal-700 dark:text-teal-300">
                                UGC NET
                            </span>
                        )}
                        {isDa && (
                            <span className="rounded-full border border-[color:var(--color-purple-border)] bg-[color:var(--color-purple-soft)] px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-[color:var(--color-purple-text)]">
                                DA
                            </span>
                        )}
                        {isIt && (
                            <span className="rounded-full border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-cyan-800 dark:text-cyan-300">
                                IT
                            </span>
                        )}
                        {isAdditional && (
                            <span className="rounded-full border border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-[color:var(--color-warning-text)]">
                                Additional
                            </span>
                        )}
                        <button type="button" onClick={() => removeYear(yearSetKey)} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-primary-text)] transition hover:bg-[color:var(--color-primary-soft-hover)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]">
                            <FaTimes />
                        </button>
                    </span>
                );
            })}

            {isRangeActive && (
                <span className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-purple-border)] bg-[color:var(--color-purple-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-purple-text)] shadow-sm">
                    {yearRange[0]} - {yearRange[1]}
                    <button type="button" onClick={resetRange} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-purple-text)] transition hover:bg-[color:var(--color-purple-soft)] focus:outline-none focus:ring-2 focus:ring-purple-500 text-[10px]">
                        <FaTimes />
                    </button>
                </span>
            )}

            {isTypeConstrained && (
                <span className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-info-border)] bg-[color:var(--color-info-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-info-text)] shadow-sm">
                    Types: {selectedTypes.join(', ')}
                    <button
                        type="button"
                        aria-label="Reset question type filter"
                        onClick={resetTypes}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-info-text)] transition hover:bg-[color:var(--color-info-soft)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]"
                    >
                        <FaTimes />
                    </button>
                </span>
            )}

            {selectedSubjects.map((subjectSlug) => (
                <span key={subjectSlug} className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-success-border)] bg-[color:var(--color-success-soft)] px-2.5 py-0.5 text-xs font-medium capitalize text-[color:var(--color-success-text)] shadow-sm">
                    {subjectLabelBySlug.get(subjectSlug) || subjectSlug}
                    {subjectSlug.startsWith('isro:') && (
                        <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-amber-700 dark:text-amber-300">
                            ISRO
                        </span>
                    )}
                    {subjectSlug.startsWith('ugcnet:') && (
                        <span className="rounded-full border border-teal-400/40 bg-teal-400/10 px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-teal-700 dark:text-teal-300">
                            UGC NET
                        </span>
                    )}
                    {subjectSlug.startsWith('da:') && (
                        <span className="rounded-full border border-[color:var(--color-purple-border)] bg-[color:var(--color-purple-soft)] px-1.5 py-0.2 text-[9px] font-semibold leading-none tracking-wide text-[color:var(--color-purple-text)]">
                            DA
                        </span>
                    )}
                    <button type="button" onClick={() => removeSubject(subjectSlug)} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-success-text)] transition hover:bg-[color:var(--color-success-soft)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]">
                        <FaTimes />
                    </button>
                </span>
            ))}

            {ALL_GATE_GA_BRANCHES.every((branch) => selectedGaBranches.includes(branch)) ? (
                <span
                    key="ga-all-papers"
                    className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-sky-300/70 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 shadow-sm dark:border-sky-700/60 dark:bg-sky-950/40 dark:text-sky-200"
                >
                    GA: All papers
                    <button
                        type="button"
                        aria-label="Remove all-branch General Aptitude filter"
                        onClick={() => updateFilters({ selectedGaBranches: [] })}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-sky-700 transition hover:bg-sky-100 focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px] dark:text-sky-300 dark:hover:bg-sky-900/50"
                    >
                        <FaTimes />
                    </button>
                </span>
            ) : selectedGaBranches.map((branch) => {
                const branchUpper = branch.toUpperCase();
                return (
                    <span
                        key={`ga-${branch}`}
                        className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-success-border)] bg-[color:var(--color-success-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-success-text)] shadow-sm"
                    >
                        GA · {branchUpper}
                        <button
                            type="button"
                            aria-label={`Remove ${branchUpper} General Aptitude filter`}
                            onClick={() => removeGaBranch(branch)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-success-text)] transition hover:bg-[color:var(--color-success-soft)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]"
                        >
                            <FaTimes />
                        </button>
                    </span>
                );
            })}

            {selectedSubtopics.map((subtopicSlug) => (
                <span key={subtopicSlug} className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-warning-text)] shadow-sm">
                    {subtopicLabelBySlug.get(subtopicSlug) || subtopicSlug}
                    <button type="button" onClick={() => removeSubtopic(subtopicSlug)} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-warning-text)] transition hover:bg-[color:var(--color-warning-soft)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]">
                        <FaTimes />
                    </button>
                </span>
            ))}

            {hideSolved && (
                <span className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-success-border)] bg-[color:var(--color-success-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-success-text)] shadow-sm">
                    Hide solved
                    <button type="button" onClick={resetHideSolved} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-success-text)] transition hover:bg-[color:var(--color-success-soft)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]">
                        <FaTimes />
                    </button>
                </span>
            )}

            {showOnlySolved && (
                <span className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-primary-border)] bg-[color:var(--color-primary-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-primary-text)] shadow-sm">
                    Solved only
                    <button type="button" onClick={resetShowOnlySolved} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-primary-text)] transition hover:bg-[color:var(--color-primary-soft-hover)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]">
                        <FaTimes />
                    </button>
                </span>
            )}

            {showOnlyBookmarked && (
                <span className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--color-warning-text)] shadow-sm">
                    Bookmarked only
                    <button type="button" onClick={resetShowBookmarkedOnly} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[color:var(--color-warning-text)] transition hover:bg-[color:var(--color-warning-soft)] focus:outline-none focus:ring-2 focus:ring-sky-500 text-[10px]">
                        <FaTimes />
                    </button>
                </span>
            )}

            <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-[30px] sm:min-h-[32px] items-center gap-1.5 rounded-full border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-1 text-xs font-semibold text-[color:var(--color-text)] shadow-sm transition hover:border-[color:var(--color-neutral-border)] hover:bg-[color:var(--color-surface-muted)] focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
                <FaTimes className="text-[10px]" />
                Clear all
            </button>
        </div>
    );
};

export default ActiveFilterChips;
