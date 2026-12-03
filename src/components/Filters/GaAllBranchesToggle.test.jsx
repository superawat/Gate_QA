/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import GaAllBranchesToggle from "./GaAllBranchesToggle";
import { FilterActionsContext, FilterStateContext } from "../../contexts/FilterContext";
import {
  ALL_GATE_GA_BRANCHES,
  readAllGateGaEnabled,
  writeAllGateGaEnabled,
} from "../../utils/allGateGaPreference";
import { readBranchPreferences, writeBranchPreferences } from "../../utils/branchPreference";

describe("GaAllBranchesToggle", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  const renderSidebar = (stateOverrides = {}, actionOverrides = {}) => {
    const updateFilters = vi.fn();
    const retryGaOverlay = vi.fn();
    const mockState = {
      allGateGaEnabled: readAllGateGaEnabled(),
      gaOverlayEnabled: readAllGateGaEnabled(),
      gaOverlayLoading: false,
      gaOverlayError: "",
      filters: {
        selectedGaBranches: [],
        selectedSubjects: [],
        selectedSubtopics: [],
        ...(stateOverrides.filters || {}),
      },
      practiceStructuredTags: {
        subjects: [{ slug: "ga", label: "General Aptitude", count: 993 }],
        structuredSubtopics: {
          ga: [
            { slug: "quantitative-aptitude", label: "Quantitative Aptitude" },
            { slug: "verbal-aptitude", label: "Verbal Aptitude" },
          ],
        },
        ...(stateOverrides.practiceStructuredTags || {}),
      },
      ...stateOverrides,
    };

    render(
      <FilterStateContext.Provider value={mockState}>
        <FilterActionsContext.Provider value={{ updateFilters, retryGaOverlay, ...actionOverrides }}>
          <GaAllBranchesToggle variant="sidebar" />
        </FilterActionsContext.Provider>
      </FilterStateContext.Provider>
    );

    return { updateFilters, retryGaOverlay };
  };

  test("renders switch ON by default and toggling OFF persists preference without mutating selectedBranches", () => {
    writeBranchPreferences(["me"], "me");
    renderSidebar();

    const toggle = screen.getByRole("switch", { name: "Enable All-Branch GATE GA" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("filter-ga-only-all6")).toBeTruthy();

    fireEvent.click(toggle);

    expect(readAllGateGaEnabled()).toBe(false);
    expect(readBranchPreferences().selectedBranches).toEqual(["me"]);
  });

  test("renders 6 source chips, 'Filter GA Only (All 6)' toggle, count pill, and unioned GA subtopics when ON", () => {
    writeAllGateGaEnabled(true);
    const { updateFilters } = renderSidebar({
      allGateGaEnabled: true,
      gaOverlayEnabled: true,
    });

    expect(screen.getByTestId("ga-overlay-count-pill").textContent).toBe("993 Qs");
    expect(screen.getByText("Tech + All GA")).toBeTruthy();

    for (const branch of ALL_GATE_GA_BRANCHES) {
      expect(screen.getByTestId(`ga-source-chip-${branch}`)).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId("filter-ga-only-all6"));
    expect(updateFilters).toHaveBeenLastCalledWith({
      selectedGaBranches: [...ALL_GATE_GA_BRANCHES],
    });

    fireEvent.click(screen.getByTestId("ga-source-chip-me"));
    expect(updateFilters).toHaveBeenLastCalledWith({
      selectedGaBranches: ["me"],
    });

    fireEvent.click(screen.getByRole("button", { name: "Show General Aptitude topics" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Quantitative Aptitude" }));
    expect(updateFilters).toHaveBeenLastCalledWith({
      selectedSubtopics: ["quantitative-aptitude"],
    });
  });

  test("clears selectedGaBranches when 'Filter GA Only (All 6)' is already active and clicked again", () => {
    writeAllGateGaEnabled(true);
    const { updateFilters } = renderSidebar({
      allGateGaEnabled: true,
      gaOverlayEnabled: true,
      filters: {
        selectedGaBranches: [...ALL_GATE_GA_BRANCHES],
        selectedSubjects: ["da:general-aptitude"],
        selectedSubtopics: [],
      },
    });

    const allSixBtn = screen.getByTestId("filter-ga-only-all6");
    expect(allSixBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(allSixBtn);

    expect(updateFilters).toHaveBeenCalledWith({
      selectedGaBranches: [],
      selectedSubjects: [],
    });
  });

  test("renders loading indicator and offline retry banner on error", () => {
    writeAllGateGaEnabled(true);
    const { retryGaOverlay } = renderSidebar({
      allGateGaEnabled: true,
      gaOverlayEnabled: true,
      gaOverlayLoading: true,
      gaOverlayError: "Offline",
    });

    expect(screen.getByText(/Loading unified General Aptitude index/i)).toBeTruthy();
    const retryBtn = screen.getByRole("button", { name: /Retry/i });
    fireEvent.click(retryBtn);
    expect(retryGaOverlay).toHaveBeenCalledTimes(1);
  });

  test("supports standalone onboarding and profile variants synced via preference store", () => {
    render(
      <>
        <GaAllBranchesToggle variant="onboarding" />
        <GaAllBranchesToggle variant="profile" />
      </>
    );

    const switches = screen.getAllByRole("switch", { name: "Enable All-Branch GATE GA" });
    expect(switches).toHaveLength(2);
    expect(switches.every((el) => el.getAttribute("aria-checked") === "true")).toBe(true);

    fireEvent.click(switches[0]);
    expect(readAllGateGaEnabled()).toBe(false);
    expect(switches.every((el) => el.getAttribute("aria-checked") === "false")).toBe(true);
  });
});

