/**
 * @vitest-environment jsdom
 */
import React from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const refreshProgressState = vi.fn();

vi.mock("../../contexts/FilterContext", () => ({
  useFilterState: () => ({
    solvedQuestionIds: ["go:1"],
    bookmarkedQuestionIds: [],
    allQuestions: [],
    practiceQuestions: [],
    progressStorageKeys: undefined,
    progressExportPrefix: "gateqa-progress",
    includeExtendedProgress: true,
  }),
  useFilterActions: () => ({
    refreshProgressState,
  }),
}));

import ProgressManager from "./ProgressManager";
import { buildWorkspaceSnapshot } from "../../utils/workspaceFile";

class MockFileReader {
  readAsText(file) {
    Promise.resolve()
      .then(() => file.text())
      .then((text) => {
        this.result = text;
        this.onload?.({ target: { result: text } });
      })
      .catch((error) => {
        this.onerror?.(error);
      });
  }
}

describe("ProgressManager", () => {
  beforeEach(() => {
    window.localStorage.clear();
    refreshProgressState.mockReset();
    vi.stubGlobal("FileReader", MockFileReader);
  });

  test("imports canonical v1 workspace backups exported by saveWorkspaceFile()", async () => {
    window.localStorage.setItem("gate_qa_solved_questions", JSON.stringify(["go:10", "go:20"]));
    window.localStorage.setItem("gate_qa_bookmarked_questions", JSON.stringify(["go:30"]));
    window.localStorage.setItem("gate_qa_da_solved_questions", JSON.stringify(["da:2024:q1"]));
    const snapshot = buildWorkspaceSnapshot(window.localStorage);
    window.localStorage.clear();

    const { container } = render(<ProgressManager />);
    const input = container.querySelector('input[type="file"]');
    const file = new File([JSON.stringify(snapshot)], "gateqa-backup.json", {
      type: "application/json",
    });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Import Progress/i)).toBeTruthy();
    });

    expect(screen.getByRole("button", { name: /Merge/i }).disabled).toBe(true);
    expect(screen.getByText("3")).toBeTruthy(); // 2 GATE + 1 DA solved

    fireEvent.click(screen.getByRole("button", { name: /Replace - discard existing progress/i }));

    await waitFor(() => {
      expect(screen.getByText(/Full workspace restored successfully/i)).toBeTruthy();
    });

    expect(refreshProgressState).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem("gate_qa_solved_questions"))).toEqual(["go:10", "go:20"]);
    expect(JSON.parse(window.localStorage.getItem("gate_qa_da_solved_questions"))).toEqual(["da:2024:q1"]);
  });

  test("imports legacy flat UserProfileHub backups with Merge disabled", async () => {
    const flatDump = {
      gate_qa_solved_questions: JSON.stringify(["go:99"]),
      gateqa_progress_v1: JSON.stringify({ "go:99": { attempts: 1, correct: true } }),
      gateqa_sync_meta: JSON.stringify({ lastSuccessfulProgressSync: "2026-01-01T00:00:00Z" }),
    };

    const { container } = render(<ProgressManager />);
    const input = container.querySelector('input[type="file"]');
    const file = new File([JSON.stringify(flatDump)], "gateqa_backup_flat.json", {
      type: "application/json",
    });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Import Progress/i)).toBeTruthy();
    });

    expect(screen.getByRole("button", { name: /Merge/i }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Replace - discard existing progress/i }));

    await waitFor(() => {
      expect(screen.getByText(/Full workspace restored successfully/i)).toBeTruthy();
    });

    expect(JSON.parse(window.localStorage.getItem("gate_qa_solved_questions"))).toEqual(["go:99"]);
    const syncMeta = JSON.parse(window.localStorage.getItem("gateqa_sync_meta"));
    expect(syncMeta.lastSuccessfulProgressSync).toBeUndefined();
    expect(syncMeta.lastLocalProgressUpdate).toBeTruthy();
  });

  test("keeps Merge enabled for progress-only legacy JSONs", async () => {
    const legacyProgress = {
      gate_qa_solved_questions: ["go:5"],
      gate_qa_bookmarked_questions: ["go:6"],
    };

    const { container } = render(<ProgressManager />);
    const input = container.querySelector('input[type="file"]');
    const file = new File([JSON.stringify(legacyProgress)], "legacy.json", {
      type: "application/json",
    });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Import Progress/i)).toBeTruthy();
    });

    expect(screen.getByRole("button", { name: /Merge/i }).disabled).toBe(false);
  });

  test("shows clear unsupported message for legacy entities backups", async () => {
    const entitiesPayload = {
      schemaVersion: 1,
      entities: {
        userState: {
          records: [{ questionUid: "go:1", isSolved: true, isBookmarked: false }],
        },
      },
    };

    const { container } = render(<ProgressManager />);
    const input = container.querySelector('input[type="file"]');
    const file = new File([JSON.stringify(entitiesPayload)], "entities.json", {
      type: "application/json",
    });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Import Progress/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Replace - discard existing progress/i }));

    await waitFor(() => {
      expect(screen.getByText(/not supported by this importer/i)).toBeTruthy();
    });
  });

  test("shows clear quota error toast when storage stays full on workspace restore", async () => {
    const snapshot = buildWorkspaceSnapshot(window.localStorage);
    snapshot.data.gate.solvedQuestions = ["go:42"];
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      const err = new Error("Quota exceeded");
      err.name = "QuotaExceededError";
      err.code = 22;
      throw err;
    });

    const { container } = render(<ProgressManager />);
    const input = container.querySelector('input[type="file"]');
    const file = new File([JSON.stringify(snapshot)], "gateqa-backup.json", {
      type: "application/json",
    });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Import Progress/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Replace - discard existing progress/i }));

    await waitFor(() => {
      expect(screen.getByText(/Browser storage is full/i)).toBeTruthy();
    });
    vi.restoreAllMocks();
  });
});

