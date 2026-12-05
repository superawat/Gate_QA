/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import YearFilter from './YearFilter';

const updateFilters = vi.fn();
let filterState = {
    structuredTags: {
        yearSets: [
            { key: 'cse:2026:set-2', label: '2026 Set 2', year: 2026, set: 2, track: 'cse' },
            { key: 'cse:2026:set-1', label: '2026 Set 1', year: 2026, set: 1, track: 'cse' },
            { key: 'da:2026:set-1', label: '2026 Set 1', year: 2026, set: 1, track: 'da' },
            { key: 'cse:2024:additional', label: '2024 Additional Questions', year: 2024, isAdditional: true, track: 'cse' },
        ],
    },
    filters: { selectedYearSets: [] },
};

vi.mock('../../contexts/FilterContext', () => ({
    useFilterState: () => filterState,
    useFilterActions: () => ({ updateFilters }),
}));

describe('YearFilter', () => {
    test('marks only DA year entries with the compact DA badge', () => {
        render(<YearFilter />);

        expect(screen.getByText('DA')).toBeTruthy();
        expect(screen.getAllByText('2026 Set 1')).toHaveLength(2);
        expect(screen.getByText('2026 Set 2')).toBeTruthy();
    });

    test('uses independent track-aware keys for paired CSE and DA entries', () => {
        render(<YearFilter />);

        fireEvent.click(screen.getByText('DA'));

        expect(updateFilters).toHaveBeenCalledWith({ selectedYearSets: ['da:2026:set-1'] });

        fireEvent.click(screen.getAllByText('2026 Set 1')[0]);

        expect(updateFilters).toHaveBeenLastCalledWith({ selectedYearSets: ['cse:2026:set-1'] });
    });

    test('strips redundant Additional Questions text and renders GA • Additional badge', () => {
        render(<YearFilter />);

        expect(screen.getByText('2024')).toBeTruthy();
        expect(screen.queryByText('2024 Additional Questions')).toBeNull();
        expect(screen.getByText('GA • Additional')).toBeTruthy();

        fireEvent.click(screen.getByText('2024'));
        expect(updateFilters).toHaveBeenLastCalledWith({ selectedYearSets: ['cse:2024:additional'] });
    });

    test('renders separate selectable options for CSE and IT papers without merging', () => {
        filterState = {
            structuredTags: {
                yearSets: [
                    { key: 'cse:2009:set-0', label: '2009', year: 2009, track: 'cse' },
                    { key: 'cse:2008:set-0', label: '2008', year: 2008, track: 'cse' },
                    { key: 'it:2008:set-0', label: '2008 IT', year: 2008, track: 'it', paperScope: 'official_it' },
                    { key: 'cse:2005:set-0', label: '2005', year: 2005, track: 'cse' },
                    { key: 'it:2005:set-0', label: '2005 IT', year: 2005, track: 'it', paperScope: 'official_it' },
                    { key: 'cse:2004:set-0', label: '2004', year: 2004, track: 'cse' },
                    { key: 'it:2004:set-0', label: '2004 IT', year: 2004, track: 'it', paperScope: 'official_it' },
                ],
            },
            filters: { selectedYearSets: [] },
        };

        render(<YearFilter />);

        // Must display 2009 (single option)
        expect(screen.getByTestId('year-filter-cse:2009:set-0')).toBeTruthy();

        // Must display separate checkboxes for 2008 CSE and 2008 IT
        const cse2008 = screen.getByTestId('year-filter-cse:2008:set-0');
        const it2008 = screen.getByTestId('year-filter-it:2008:set-0');
        expect(cse2008).toBeTruthy();
        expect(it2008).toBeTruthy();

        // Must display separate checkboxes for 2005 CSE and 2005 IT
        const cse2005 = screen.getByTestId('year-filter-cse:2005:set-0');
        const it2005 = screen.getByTestId('year-filter-it:2005:set-0');
        expect(cse2005).toBeTruthy();
        expect(it2005).toBeTruthy();

        // IT options have the cyan IT badge
        const itBadges = screen.getAllByLabelText('GATE IT');
        expect(itBadges.length).toBe(3); // 2008, 2005, 2004
        itBadges.forEach((badge) => {
            expect(badge.textContent).toBe('IT');
        });

        // Must NEVER display "CSE + IT"
        expect(screen.queryByText(/CSE\s*\+\s*IT/i)).toBeNull();

        // Clicking 2008 CSE selects ONLY cse:2008:set-0
        fireEvent.click(cse2008);
        expect(updateFilters).toHaveBeenLastCalledWith({ selectedYearSets: ['cse:2008:set-0'] });

        // Clicking 2008 IT selects ONLY it:2008:set-0
        fireEvent.click(it2008);
        expect(updateFilters).toHaveBeenLastCalledWith({ selectedYearSets: ['it:2008:set-0'] });
    });

    test('shows a tick for a legacy paper key when the canonical identity is selected and emits canonical tokens', () => {
        filterState = {
            structuredTags: {
                yearSets: [
                    { key: '2026-s2', legacyKey: '2026-s2', label: '2026 Set 2', year: 2026, set: 2, track: 'cse' },
                    { key: '2024-s1', yearSetIdentity: 'da:2024:set-1', label: 'GATE DA 2024', year: 2024, set: 1, track: 'da' },
                ],
            },
            filters: { selectedYearSets: ['cse:2026:set-2'] },
        };

        render(<YearFilter />);

        // The legacy CSE row matches the canonically-stored selection and renders checked.
        const cseCheckbox = screen.getByTestId('year-filter-2026-s2');
        expect(cseCheckbox.checked).toBe(true);

        // Clicking an unchecked legacy DA row emits its track-scoped canonical key.
        const daCheckbox = screen.getByTestId('year-filter-2024-s1');
        expect(daCheckbox.checked).toBe(false);
        fireEvent.click(daCheckbox);
        expect(updateFilters).toHaveBeenLastCalledWith({ selectedYearSets: ['cse:2026:set-2', 'da:2024:set-1'] });

        // Clicking the checked legacy CSE row deselects the canonically-stored paper instead of re-adding it.
        fireEvent.click(cseCheckbox);
        expect(updateFilters).toHaveBeenLastCalledWith({ selectedYearSets: [] });
    });

    test('renders EC, EE, ME, CE branch badges and prefers practiceStructuredTags when present', () => {
        filterState = {
            structuredTags: {
                yearSets: [
                    { key: 'cse:2024:set-1', label: '2024 Set 1', year: 2024, track: 'cse' },
                ],
            },
            practiceStructuredTags: {
                yearSets: [
                    { key: 'ec:2024:set-1', label: '2024 Set 1', year: 2024, set: 1, track: 'ec' },
                    { key: 'ee:2023:set-1', label: '2023 Set 1', year: 2023, set: 1, track: 'ee' },
                    { key: 'me:2011:set-1', label: '2011 Set 1', year: 2011, set: 1, track: 'me' },
                    { key: 'ce:2015:set-2', label: '2015 Set 2', year: 2015, set: 2, track: 'ce' },
                    { key: 'da:2024:set-1', label: 'GATE DA 2024', year: 2024, set: 1, track: 'da' },
                ],
            },
            filters: { selectedYearSets: [] },
        };

        render(<YearFilter />);

        expect(screen.getByLabelText('GATE EC').textContent).toBe('EC');
        expect(screen.getByLabelText('GATE EE').textContent).toBe('EE');
        expect(screen.getByLabelText('GATE ME').textContent).toBe('ME');
        expect(screen.getByLabelText('GATE CE').textContent).toBe('CE');
        expect(screen.getByLabelText('GATE DA').textContent).toBe('DA');
        expect(screen.getByText('2024')).toBeTruthy();
        expect(screen.queryByText('GATE DA 2024')).toBeNull();
    });
});
