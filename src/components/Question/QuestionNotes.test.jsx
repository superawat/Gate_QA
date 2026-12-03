/**
 * @vitest-environment jsdom
 */
import React from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import QuestionNotes from "./QuestionNotes";

const enqueueChangeMock = vi.fn();

vi.mock("../../utils/syncQueue", () => ({
  enqueueChange: (...args) => enqueueChangeMock(...args),
}));

vi.mock("../Math/MathRuntime", () => ({
  MathContent: ({ children, className }) => <div className={className}>{children}</div>,
}));

describe("QuestionNotes alias parity (CC-21)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    enqueueChangeMock.mockReset();
  });

  test("reads the most recently updated note across aliasStorageKeys and writes to canonical without deleting alias notes", () => {
    window.localStorage.setItem(
      "gate_qa_user_notes",
      JSON.stringify({
        "me:2011:ga:q2": { text: "Older short note", updatedAt: "2026-04-01T10:00:00.000Z" },
        "go:2165": { text: "Newer CSE note via alias", updatedAt: "2026-04-05T12:00:00.000Z" },
      })
    );

    const onHasNoteChange = vi.fn();
    render(
      <QuestionNotes
        storageKey="me:2011:ga:q2"
        aliasStorageKeys={["go:2165"]}
        onHasNoteChange={onHasNoteChange}
      />
    );

    expect(screen.getByText("Newer CSE note via alias")).toBeTruthy();
    expect(onHasNoteChange).toHaveBeenCalledWith(true);

    // Edit & save on canonical card
    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "Canonical updated derivation note" } });
    fireEvent.click(screen.getByRole("button", { name: /save note/i }));

    const storedNotes = JSON.parse(window.localStorage.getItem("gate_qa_user_notes") || "{}");
    expect(storedNotes["me:2011:ga:q2"].text).toBe("Canonical updated derivation note");
    // Alias note must NEVER be deleted
    expect(storedNotes["go:2165"]).toEqual({
      text: "Newer CSE note via alias",
      updatedAt: "2026-04-05T12:00:00.000Z",
    });
    expect(enqueueChangeMock).toHaveBeenCalledWith(
      "NOTE",
      expect.objectContaining({
        questionUid: "me:2011:ga:q2",
        text: "Canonical updated derivation note",
      })
    );
  });

  test("falls back to the longest note across aliasStorageKeys when timestamps are absent or equal", () => {
    window.localStorage.setItem(
      "gate_qa_user_notes",
      JSON.stringify({
        "me:2011:ga:q2": "short",
        "go:2165": "much longer alias note with derivation steps",
      })
    );

    render(
      <QuestionNotes
        storageKey="me:2011:ga:q2"
        aliasStorageKeys={["go:2165"]}
      />
    );

    expect(screen.getByText("much longer alias note with derivation steps")).toBeTruthy();
  });
});

