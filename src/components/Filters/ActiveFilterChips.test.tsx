/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import ActiveFilterChips from "./ActiveFilterChips";
import { FilterActionsContext, FilterStateContext } from "../../contexts/FilterContext";
import { ALL_GATE_GA_BRANCHES } from "../../utils/allGateGaPreference";

describe("ActiveFilterChips", () => {
  const renderWithContext = (
    stateOverrides: Record<string, any> = {},
    actionOverrides: Record<string, any> = {}
  ) => {
    const updateFilters = vi.fn();
    const clearFilters = vi.fn();
    const mockState = {
      filters: {
        selectedYearSets: [],
        selectedSubjects: [],
        selectedSubtopics: [],
        selectedGaBranches: [],
        selectedTypes: ["MCQ", "MSQ", "NAT"],
        yearRange: [2010, 2026],
        hideSolved: false,
        showOnlySolved: false,
        showOnlyBookmarked: false,
        searchQuery: "",
        ...(stateOverrides.filters || {}),
      },
      structuredTags: {
        minYear: 2010,
        maxYear: 2026,
        subjects: [{ slug: "algorithms", label: "Algorithms" }],
        yearSets: [{ key: "cse:2024:set-1", label: "2024 Set 1", year: 2024, track: "cse" }],
        structuredSubtopics: {},
        questionTypes: ["MCQ", "MSQ", "NAT"],
        ...(stateOverrides.structuredTags || {}),
      },
      ...stateOverrides,
    };

    render(
      <FilterStateContext.Provider value={mockState}>
        <FilterActionsContext.Provider value={{ updateFilters, clearFilters, ...actionOverrides }}>
          <ActiveFilterChips />
        </FilterActionsContext.Provider>
      </FilterStateContext.Provider>
    );

    return { updateFilters, clearFilters };
  };

  test("renders consolidated 'GA: All papers' chip when all 6 branches are active and clears selectedGaBranches", () => {
    const { updateFilters } = renderWithContext({
      filters: {
        selectedGaBranches: [...ALL_GATE_GA_BRANCHES],
      },
    });

    expect(screen.getByText("GA: All papers")).toBeTruthy();
    expect(screen.queryByText("GA · CSE")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove all-branch General Aptitude filter" }));
    expect(updateFilters).toHaveBeenCalledWith({ selectedGaBranches: [] });
  });

  test("renders 'GA · <BRANCH>' chips for 1-5 selected branches", () => {
    const { updateFilters } = renderWithContext({
      filters: {
        selectedGaBranches: ["me", "ec"],
      },
    });

    expect(screen.getByText("GA · ME")).toBeTruthy();
    expect(screen.getByText("GA · EC")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove ME General Aptitude filter" }));
    expect(updateFilters).toHaveBeenCalledWith({ selectedGaBranches: ["ec"] });
  });

  test("renders non-enrolled year-set chips and resolves practiceStructuredTags labels (CC-36)", () => {
    renderWithContext({
      filters: {
        selectedYearSets: ["me:2011:set-1"],
        selectedSubjects: ["ga"],
        selectedSubtopics: ["quantitative-aptitude"],
        yearRange: [2011, 2026],
      },
      practiceStructuredTags: {
        minYear: 2010,
        maxYear: 2026,
        subjects: [{ slug: "ga", label: "General Aptitude" }],
        yearSets: [{ key: "me:2011:set-1", label: "2011 Set 1", year: 2011, set: 1, track: "me" }],
        structuredSubtopics: {
          ga: [{ slug: "quantitative-aptitude", label: "Quantitative Aptitude" }],
        },
        questionTypes: ["MCQ", "MSQ", "NAT"],
      },
    });

    expect(screen.getByText("2011 Set 1")).toBeTruthy();
    expect(screen.getByText("ME")).toBeTruthy();
    expect(screen.getByText("General Aptitude")).toBeTruthy();
    expect(screen.getByText("Quantitative Aptitude")).toBeTruthy();
    expect(screen.getByText("2011 - 2026")).toBeTruthy();
  });

  test("resolves metadata and removes canonical year-set chips even when structured yearSets use legacy keys", () => {
    const { updateFilters } = renderWithContext({
      filters: {
        selectedYearSets: ["cse:2024:additional"],
      },
      structuredTags: {
        minYear: 2010,
        maxYear: 2026,
        subjects: [{ slug: "ga", label: "General Aptitude" }],
        yearSets: [{ key: "2024-additional", year: 2024, isAdditional: true, paperScope: "additional_ga", label: "2024 Additional Questions", track: "cse" }],
        structuredSubtopics: {},
        questionTypes: ["MCQ", "MSQ", "NAT"],
      },
    });

    expect(screen.getByText("2024")).toBeTruthy();
    expect(screen.getByText("Additional")).toBeTruthy();
    const removeButtons = screen.getAllByRole("button");
    fireEvent.click(removeButtons[0]);
    expect(updateFilters).toHaveBeenCalledWith({ selectedYearSets: [] });
  });
});
