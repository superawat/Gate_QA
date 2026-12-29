/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, test, expect, beforeEach, vi } from "vitest";
import { BrowserRouter } from "react-router-dom";
import UserProfileHub from "./UserProfileHub";
import * as authContext from "../../contexts/AuthContext";
import {
  writeBranchPreferences,
  readBranchPreferences,
} from "../../utils/branchPreference";
import { readAllGateGaEnabled } from "../../utils/allGateGaPreference";

describe("UserProfileHub", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(authContext, "useAuth").mockReturnValue({
      user: { email: "candidate@gateqa.in", id: "test-user-1" },
      isAuthenticated: true,
      isGuest: false,
      triggerSync: vi.fn(),
      lastSyncedAt: null,
    });
  });


  test("renders profile hub with enrolled disciplines header and offline status badge", () => {
    writeBranchPreferences(["cse", "da"], "cse");
    render(
      <BrowserRouter>
        <UserProfileHub />
      </BrowserRouter>
    );

    expect(screen.getByText("candidate@gateqa.in")).toBeDefined();
    expect(screen.getByText(/Enrolled GATE Disciplines \(Max 2 Allowed\)/i)).toBeDefined();
    expect(screen.getByText(/2 \/ 2 Enrolled/i)).toBeDefined();
    expect(screen.getByText("Computer Science & IT")).toBeDefined();
    expect(screen.getByText("Data Science & AI")).toBeDefined();
    expect(screen.getByText("Electronics & Communication")).toBeDefined();
    expect(screen.getByText(/Authenticated Aspirant/i)).toBeDefined();

    // Verify removed sections are absent
    expect(screen.queryByText(/Personalized Study Shortcuts/i)).toBeNull();
    expect(screen.queryByText(/Target Exam Milestones/i)).toBeNull();
    expect(screen.queryByText(/Target Exam Year/i)).toBeNull();
  });

  test("allows toggling branch enrollment within max 2 limit and swapping active branch", () => {
    writeBranchPreferences(["cse"], "cse");
    render(
      <BrowserRouter>
        <UserProfileHub />
      </BrowserRouter>
    );

    const daCard = screen.getByText("Data Science & AI").closest("[role='button']");
    fireEvent.click(daCard);

    // Verify 2 branches enrolled
    const prefAfterAdd = readBranchPreferences();
    expect(prefAfterAdd.selectedBranches).toContain("da");

    // DA should show 'Set as Primary'
    const setActiveBtn = screen.getByRole("button", { name: "Set as Primary" });
    fireEvent.click(setActiveBtn);

    const prefAfterActive = readBranchPreferences();
    expect(prefAfterActive.activeBranch).toBe("da");
  });

  test("renders compact cloud sync panel and backup download action", () => {
    writeBranchPreferences(["cse", "ee"], "cse");
    render(
      <BrowserRouter>
        <UserProfileHub />
      </BrowserRouter>
    );

    expect(screen.getByText(/Cloud Sync & Offline Backup/i)).toBeDefined();
    expect(screen.getByRole("button", { name: /Sync Now/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /Download Progress Backup/i })).toBeDefined();
  });

  test("renders All-Branch GATE GA preference toggle card and keeps discipline enrollment independent", () => {
    writeBranchPreferences(["me"], "me");
    render(
      <BrowserRouter>
        <UserProfileHub />
      </BrowserRouter>
    );

    const gaSwitch = screen.getByRole("switch", { name: "Enable All-Branch GATE GA" });
    expect(gaSwitch.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(gaSwitch);

    expect(readAllGateGaEnabled()).toBe(false);
    expect(gaSwitch.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(gaSwitch);
    expect(readAllGateGaEnabled()).toBe(true);
    expect(gaSwitch.getAttribute("aria-checked")).toBe("true");
    expect(readBranchPreferences().selectedBranches).toEqual(["me"]);
  });

  test("restores both canonical v1 workspace backups and legacy flat dumps via Restore", async () => {
    writeBranchPreferences(["cse"], "cse");
    const { container } = render(
      <BrowserRouter>
        <UserProfileHub />
      </BrowserRouter>
    );

    const fileInput = container.querySelector('input[type="file"]');

    const flatDump = {
      gate_qa_solved_questions: JSON.stringify(["go:1", "go:2"]),
      gateqa_selected_branches: JSON.stringify(["cse", "da"]),
      gateqa_active_branch: "da",
    };
    fireEvent.change(fileInput, {
      target: {
        files: [new File([JSON.stringify(flatDump)], "flat.json", { type: "application/json" })],
      },
    });

    await screen.findByText(/Restored 2 solved questions/i);
    expect(readBranchPreferences().selectedBranches).toEqual(["cse", "da"]);
    expect(readBranchPreferences().activeBranch).toBe("da");

    const v1Workspace = {
      version: "1.0.0",
      data: {
        gate: { solvedQuestions: ["go:9", "go:10"] },
        da: { solvedQuestions: ["da:1"] },
      },
    };
    fireEvent.change(fileInput, {
      target: {
        files: [new File([JSON.stringify(v1Workspace)], "v1.json", { type: "application/json" })],
      },
    });

    await screen.findByText(/Restored 3 solved questions/i);
    expect(JSON.parse(localStorage.getItem("gate_qa_solved_questions"))).toEqual(["go:9", "go:10"]);
    expect(JSON.parse(localStorage.getItem("gate_qa_da_solved_questions"))).toEqual(["da:1"]);
  });
});
