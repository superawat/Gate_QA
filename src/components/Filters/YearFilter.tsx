import React from 'react';
import { useFilterState, useFilterActions } from '../../contexts/FilterContext';
import { parseTrackYearSetKey, resolveCanonicalYearSetKey } from '../../utils/examTrack';
import type { FilterActionsShape, FilterStateShape } from '../../types';

const BRANCH_BADGE_STYLES: Record<string, { label: string; ariaLabel: string; className: string }> = {
    ec: {
        label: 'EC',
        ariaLabel: 'GATE EC',
        className: 'rounded-full border border-amber-300/70 bg-amber-50 dark:border-amber-700/60 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-amber-800 dark:text-amber-300',
    },
    ee: {
        label: 'EE',
        ariaLabel: 'GATE EE',
        className: 'rounded-full border border-yellow-300/70 bg-yellow-50 dark:border-yellow-700/60 dark:bg-yellow-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-yellow-800 dark:text-yellow-300',
    },
    me: {
        label: 'ME',
        ariaLabel: 'GATE ME',
        className: 'rounded-full border border-blue-300/70 bg-blue-50 dark:border-blue-700/60 dark:bg-blue-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-blue-800 dark:text-blue-300',
    },
    ce: {
        label: 'CE',
        ariaLabel: 'GATE CE',
        className: 'rounded-full border border-emerald-300/70 bg-emerald-50 dark:border-emerald-700/60 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-emerald-800 dark:text-emerald-300',
    },
};

const YearFilter = () => {
    const { structuredTags = {}, practiceStructuredTags, filters = {} } = useFilterState() as FilterStateShape;
    const { updateFilters } = useFilterActions() as FilterActionsShape;
    const activeTags = practiceStructuredTags ?? structuredTags;
    const { yearSets = [] } = activeTags;
    const { selectedYearSets = [] } = filters;

    // Selection tokens are canonical (`cse:2026:set-2`) while older taxonomy producers emit
    // paper-style keys (`2026-s2`). Compare and toggle on the canonical identity so a selected
    // paper always renders its tick and toggles cleanly regardless of the producer format.
    const handleYearChange = (targetKey: string) => {
        const canonicalTarget = resolveCanonicalYearSetKey(targetKey);
        const isAlreadySelected = selectedYearSets.some((selected) => resolveCanonicalYearSetKey(selected) === canonicalTarget);
        const nextYearSets = isAlreadySelected
            ? selectedYearSets.filter((selected) => resolveCanonicalYearSetKey(selected) !== canonicalTarget)
            : [...selectedYearSets, canonicalTarget];
        updateFilters({ selectedYearSets: nextYearSets });
    };

    if (!yearSets || yearSets.length === 0) return null;

    return (
        <div className="space-y-2">
            {yearSets.map((yearSet) => {
                const yearSetKey = yearSet.key;
                const rowCanonicalKey = resolveCanonicalYearSetKey(yearSet);
                const rawDisplay = String(yearSet.label || '').trim();
                const parsedKey = parseTrackYearSetKey(rowCanonicalKey);
                const explicitTrack = String(yearSet.track || yearSet.source || yearSet.paper || '').toLowerCase();
                const resolvedTrack = parsedKey?.track || explicitTrack;
                const branchBadge = BRANCH_BADGE_STYLES[resolvedTrack] || null;

                const isDaYearSet = resolvedTrack === 'da'
                    || /^gate\s+da\b/i.test(String(yearSet.label || ''));
                const isItYearSet = resolvedTrack === 'it'
                    || yearSet.paperScope === 'official_it'
                    || /^it-\d{4}/i.test(yearSetKey)
                    || /^it:/i.test(yearSetKey)
                    || /:it:/i.test(yearSetKey)
                    || /\bIT\b/i.test(rawDisplay);

                const isIsroYearSet = resolvedTrack === 'isro'
                    || /^isro:/i.test(yearSetKey)
                    || /^isro\b/i.test(rawDisplay);

                const isUgcnetYearSet = resolvedTrack === 'ugcnet'
                    || /^ugcnet:/i.test(yearSetKey)
                    || /^ugc\s*net\b/i.test(rawDisplay);

                const isAdditional = Boolean(yearSet.isAdditional
                    || yearSet.paperScope === 'additional_ga'
                    || parsedKey?.isAdditional
                    || /additional/i.test(yearSetKey)
                    || /additional/i.test(rawDisplay));
                const displayYear = isAdditional
                    ? (rawDisplay.replace(/\s*additional(?:\s+questions?)?/i, '').trim() || (yearSet.year ? String(yearSet.year) : rawDisplay))
                    : isItYearSet
                        ? (rawDisplay.replace(/\s*IT\b/i, '').trim() || (yearSet.year ? String(yearSet.year) : rawDisplay))
                        : isIsroYearSet
                            ? (rawDisplay.replace(/\s*ISRO\s*/i, '').trim() || (yearSet.year ? String(yearSet.year) : rawDisplay))
                            : isUgcnetYearSet
                                ? (rawDisplay.replace(/^UGC\s*NET\s*/i, '').trim() || (yearSet.year ? String(yearSet.year) : rawDisplay))
                                : isDaYearSet
                                ? (rawDisplay.replace(/^gate\s+da\s+/i, '').trim() || (yearSet.year ? String(yearSet.year) : rawDisplay))
                                : branchBadge
                                    ? (rawDisplay.replace(/^(?:gate\s+)?(?:ec|ee|me|ce)\s+/i, '').trim() || (yearSet.year ? String(yearSet.year) : rawDisplay))
                                    : rawDisplay;
                const isSelected = selectedYearSets.some((selected) => resolveCanonicalYearSetKey(selected) === rowCanonicalKey);

                return (
                    <label key={`${yearSetKey}-${branchBadge ? resolvedTrack : isIsroYearSet ? 'isro' : isUgcnetYearSet ? 'ugcnet' : isDaYearSet ? 'da' : isItYearSet ? 'it' : 'cse'}`} className="flex items-center cursor-pointer group">
                        <input
                            data-testid={`year-filter-${yearSetKey}`}
                            type="checkbox"
                            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            checked={isSelected}
                            onChange={() => handleYearChange(rowCanonicalKey)}
                        />
                        <span className={`ml-3 flex min-w-0 items-center gap-2 text-sm transition-colors ${isSelected ? 'font-medium text-[color:var(--color-primary-text)]' : 'text-[color:var(--color-text)] group-hover:text-[color:var(--color-primary-text)]'}`}>
                            <span className="tabular-nums">{displayYear}</span>
                            {branchBadge && (
                                <span
                                    aria-label={branchBadge.ariaLabel}
                                    className={branchBadge.className}
                                >
                                    {branchBadge.label}
                                </span>
                            )}
                            {isIsroYearSet && (
                                <span
                                    aria-label="ISRO CS"
                                    className="rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-amber-700 dark:text-amber-300"
                                >
                                    ISRO
                                </span>
                            )}
                            {isUgcnetYearSet && (
                                <span
                                    aria-label="UGC NET CS"
                                    className="rounded-full border border-teal-400/40 bg-teal-400/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-teal-700 dark:text-teal-300"
                                >
                                    UGC NET
                                </span>
                            )}
                            {isDaYearSet && (
                                <span
                                    aria-label="GATE DA"
                                    className="rounded-full border border-[color:var(--color-purple-border)] bg-[color:var(--color-purple-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-[color:var(--color-purple-text)]"
                                >
                                    DA
                                </span>
                            )}
                            {isAdditional && (
                                <span
                                    title="GA questions from other GATE papers"
                                    aria-label="Additional Questions"
                                    className="rounded-full border border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-[color:var(--color-warning-text)]"
                                >
                                    GA • Additional
                                </span>
                            )}
                            {isItYearSet && (
                                <span
                                    title="GATE Information Technology"
                                    aria-label="GATE IT"
                                    className="rounded-full border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-cyan-800 dark:text-cyan-300"
                                >
                                    IT
                                </span>
                            )}
                        </span>
                    </label>
                );
            })}
        </div>
    );
};

export default YearFilter;
