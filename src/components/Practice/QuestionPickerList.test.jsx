/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import QuestionPickerList from "./QuestionPickerList";
import { QuestionService } from "../../services/QuestionService";
import { GaOverlayService } from "../../services/GaOverlayService";

describe("QuestionPickerList", () => {
  test("renders filtered questions as a direct picker list", () => {
    const handleOpenQuestion = vi.fn();

    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:1",
            title: "GATE CSE 2026 | Question: 1",
            yearSetLabel: "2026 Set 1",
            subjectLabel: "Algorithms",
            type: "mcq",
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={handleOpenQuestion}
      />
    );


    fireEvent.click(screen.getByRole("button", { name: /gate cse 2026 \| question: 1/i }));
    expect(handleOpenQuestion).toHaveBeenCalledTimes(1);
    expect(handleOpenQuestion.mock.calls[0][0].question_uid).toBe("go:1");
  });

  test("prefetches question details on pointer enter and touch start", () => {
    const ensureSpy = vi.spyOn(QuestionService, "ensureQuestionDetail").mockResolvedValue({});

    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:1",
            title: "GATE CSE 2026 | Question: 1",
            yearSetLabel: "2026 Set 1",
            subjectLabel: "Algorithms",
            type: "mcq",
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    const row = screen.getByRole("button", { name: /gate cse 2026 \| question: 1/i });
    fireEvent.pointerEnter(row);
    expect(ensureSpy).toHaveBeenCalledWith(expect.objectContaining({ question_uid: "go:1" }));

    ensureSpy.mockClear();
    fireEvent.touchStart(row);
    expect(ensureSpy).toHaveBeenCalledWith(expect.objectContaining({ question_uid: "go:1" }));

    ensureSpy.mockRestore();
  });

  test("falls back to canonical subject when subjectLabel is stale or missing", () => {
    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:2",
            title: "GATE CSE 2026 | Question: 2",
            yearSetLabel: "2026 Set 1",
            subject: "Discrete Mathematics",
            type: "mcq",
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    expect(screen.getAllByText("Discrete Mathematics").length).toBeGreaterThan(0);
  });

  test("hides the type chip when the type is unknown", () => {
    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:3",
            title: "GATE CSE 2026 | Question: 3",
            yearSetLabel: "2026 Set 1",
            subjectLabel: "Algorithms",
            type: "unknown",
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    expect(screen.queryByText("unknown")).toBeNull();
  });

  test("renders the Multi-NAT type chip for MULTI_NAT questions", () => {
    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:546",
            title: "GATE CSE 1992 | Question: 01,ii",
            yearSetLabel: "1992",
            subjectLabel: "Computer Networks",
            type: "multi_nat",
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    expect(screen.getAllByText("Multi-NAT").length).toBeGreaterThan(0);
  });

  test("renders secondary taxonomy badges in question picker items", () => {
    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:333214",
            title: "GATE CSE 2020 | Set 1 | Question: 17",
            yearSetLabel: "2020 Set 1",
            subjectLabel: "Engineering Mathematics",
            type: "nat",
            taxonomy: {
              primary: {
                subjectSlug: "engg-math",
                subjectLabel: "Engineering Mathematics",
                subtopicSlug: "probability",
                subtopicLabel: "Probability",
              },
              secondary: [
                {
                  subjectSlug: "discrete-math",
                  subjectLabel: "Discrete Mathematics",
                  subtopicSlug: "relations",
                  subtopicLabel: "Relations",
                },
              ],
            },
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    expect(screen.getAllByText("Also: Relations").length).toBeGreaterThan(0);
  });

  test("renders multi-paper GA badge and prefetches _isGaOverlay items via GaOverlayService", async () => {
    const gaSpy = vi.spyOn(GaOverlayService, "ensureQuestionDetail").mockResolvedValue({});
    const cseSpy = vi.spyOn(QuestionService, "ensureQuestionDetail").mockResolvedValue({});

    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "go:444720",
            title: "GATE CSE 2024 | GA Q1",
            yearSetLabel: "2024 Set 1",
            subjectLabel: "General Aptitude",
            type: "mcq",
            _isGaOverlay: true,
            source_papers: [
              { label: "CSE 2024 Set 1 · GA Q1" },
              { label: "GATE DA 2024 · GA Q1" },
            ],
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    expect(screen.getByTestId("ga-papers-badge").textContent).toBe("+1 paper");
    const row = screen.getByRole("button", { name: /gate cse 2024 \| ga q1/i });
    fireEvent.pointerEnter(row);

    await waitFor(() => {
      expect(gaSpy).toHaveBeenCalledWith(expect.objectContaining({ question_uid: "go:444720", _isGaOverlay: true }));
    });
    expect(cseSpy).not.toHaveBeenCalled();

    gaSpy.mockRestore();
    cseSpy.mockRestore();
  });

  test("suppresses +1 paper badge when source_papers only mirror the same branch exam", () => {
    render(
      <QuestionPickerList
        questions={[
          {
            question_uid: "ec:2022:ga:q9",
            title: "GATE EC 2022 | Set 1 | GA | Question: 9",
            track: "ec",
            source_track: "ec",
            year: 2022,
            set: 1,
            number: 9,
            yearSetLabel: "2022 Set 1",
            yearSetIdentity: "ec:2022:set-1",
            subjectLabel: "General Aptitude",
            subtopics: [{ slug: "analytical-aptitude", label: "Analytical Aptitude" }],
            type: "mcq",
            _isGaOverlay: true,
            source_papers: [
              { track: "ec", year: 2022, set: 1, number: 9, yearSetIdentity: "ec:2022:set-1", uid: "ec:2022:ga:q9", label: "EC 2022 · GA Q9" },
              { track: "cse", year: 2022, set: null, number: 9, yearSetIdentity: "cse:2022:additional", uid: "go:411686", label: "ECE 2022 · GA Q9" },
            ],
          },
        ]}
        pageStartIndex={0}
        onOpenQuestion={() => {}}
      />
    );

    expect(screen.queryByTestId("ga-papers-badge")).toBeNull();
    expect(screen.queryByTestId("ga-papers-badge-mobile")).toBeNull();
  });
});


