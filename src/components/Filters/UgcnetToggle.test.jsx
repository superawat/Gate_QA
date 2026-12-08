/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, test, expect, vi, beforeEach } from "vitest";
import UgcnetToggle from "./UgcnetToggle";
import * as FilterContextModule from "../../contexts/FilterContext";

describe("UgcnetToggle", () => {
  const mockUpdateFilters = vi.fn();
  const mockSetIncludeUgcnet = vi.fn();
  const mockSetIncludeUgcnetPaper1 = vi.fn();

  const baseFilterState = {
    includeUgcnet: true,
    includeUgcnetPaper1: false,
    ugcnetLoading: false,
    ugcnetError: "",
    isCseEnrolled: true,
    structuredTags: {
      subjects: [
        { slug: "ugcnet:algorithms", label: "Algorithms", count: 140 },
        { slug: "ugcnet:os", label: "Operating Systems & Distributed", count: 110 },
        { slug: "isro:os", label: "Operating Systems", count: 95 },
      ],
      structuredSubtopics: {
        "ugcnet:algorithms": [
          { slug: "ugcnet:dynamic-programming", label: "Dynamic Programming" },
          { slug: "ugcnet:sorting", label: "Sorting" },
        ],
        "ugcnet:os": [
          { slug: "ugcnet:paging", label: "Paging" },
        ],
      },
    },
    filters: {
      selectedSubjects: [],
      selectedSubtopics: [],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const setup = (overrides = {}) => {
    vi.spyOn(FilterContextModule, "useFilterState").mockReturnValue({
      ...baseFilterState,
      ...overrides,
    });
    vi.spyOn(FilterContextModule, "useFilterActions").mockReturnValue({
      updateFilters: mockUpdateFilters,
      setIncludeUgcnet: mockSetIncludeUgcnet,
      setIncludeUgcnetPaper1: mockSetIncludeUgcnetPaper1,
    });

    return render(<UgcnetToggle />);
  };

  test("does not render when CSE is not enrolled", () => {
    const { container } = setup({ isCseEnrolled: false });
    expect(container.firstChild).toBeNull();
  });

  test("renders toggle and calls setIncludeUgcnet on click", () => {
    setup({ includeUgcnet: false });
    const toggle = screen.getByRole("checkbox", { name: /UGC NET CS questions/i });
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(mockSetIncludeUgcnet).toHaveBeenCalledWith(true);
  });

  test("renders Paper 1 sub-toggle and UGC NET subjects when enabled", () => {
    setup({ includeUgcnet: true, includeUgcnetPaper1: false });
    const paper1 = screen.getByRole("checkbox", { name: /Include Paper 1/i });
    expect(paper1.checked).toBe(false);
    fireEvent.click(paper1);
    expect(mockSetIncludeUgcnetPaper1).toHaveBeenCalledWith(true);

    expect(screen.getByText("Algorithms")).toBeTruthy();
    expect(screen.getByText("Operating Systems & Distributed")).toBeTruthy();
    expect(screen.queryByText("Operating Systems")).toBeNull();

    const algoCheckbox = screen.getByRole("checkbox", { name: /Algorithms/i });
    fireEvent.click(algoCheckbox);
    expect(mockUpdateFilters).toHaveBeenCalledWith({ selectedSubjects: ["ugcnet:algorithms"] });
  });
});

