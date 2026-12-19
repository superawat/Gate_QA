/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi, beforeEach } from "vitest";

const navigateMock = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => navigateMock,
}));

import HomeMarquee, { getMarqueeUpdates, MARQUEE_UPDATES, GATE_EXAM_DATES_ROUTE } from "./HomeMarquee";
import { BRANCH_PREFERENCE_STORAGE_KEY } from "../../utils/branchPreference";

describe("HomeMarquee", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  test("renders GATE 2027 label and branch-wise schedule chips, without the old announcements", () => {
    render(<HomeMarquee />);

    expect(screen.getByText("GATE 2027")).toBeTruthy();
    expect(screen.getAllByText("All Papers").length).toBeGreaterThan(0);
    ["CS", "DA", "EC", "EE", "ME", "CE", "IN"].forEach((badge) => {
      expect(screen.getAllByText(badge).length).toBeGreaterThan(0);
    });
    // Old announcement chips are removed.
    expect(screen.queryByText("WHAT'S NEW")).toBeNull();
    expect(screen.queryByText("UGC NET")).toBeNull();
    expect(screen.queryByText("Study Tracker")).toBeNull();
    expect(screen.queryByRole("button", { name: "Pause announcements" })).toBeNull();
    expect(screen.getByRole("button", { name: "READ: Open GATE 2027 full exam dates and paper schedule" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Profile and Disciplines" })).toBeNull();
  });

  test("every chip carries its exam date and opens the full GATE 2027 schedule article", () => {
    MARQUEE_UPDATES.forEach((item) => {
      expect(item.route).toBe("/blog/gate-2027-exam-dates");
      expect(item.text).toMatch(/Feb/);
    });
    expect(GATE_EXAM_DATES_ROUTE).toBe("/blog/gate-2027-exam-dates");
    expect(MARQUEE_UPDATES[0].badge).toBe("All Papers");
    expect(MARQUEE_UPDATES.find((item) => item.badge === "CS").text).toContain("3 shifts");
    expect(MARQUEE_UPDATES.find((item) => item.badge === "CS").text).toContain("CS1");
    ["DA", "EC", "CE"].forEach((badge) => {
      expect(MARQUEE_UPDATES.find((item) => item.badge === badge).text).toContain("2 shifts");
    });
    expect(MARQUEE_UPDATES.find((item) => item.badge === "EE").text).toContain("7 Feb");
    expect(MARQUEE_UPDATES.find((item) => item.badge === "CE").text).toContain("20 Feb");
  });

  test("visitor's enrolled branches are shown first, in their own order", () => {
    const badges = getMarqueeUpdates({ selectedBranches: ["me", "cse"] }).map((item) => item.badge);
    expect(badges.slice(0, 3)).toEqual(["All Papers", "ME", "CS"]);

    const defaultBadges = getMarqueeUpdates().map((item) => item.badge);
    expect(defaultBadges.slice(0, 2)).toEqual(["All Papers", "CS"]);
  });

  test("clicking a branch chip navigates to the GATE 2027 exam dates article", () => {
    render(<HomeMarquee />);

    const csChip = screen.getAllByRole("button", { name: /^CS\s/i })[0];
    fireEvent.click(csChip);
    expect(navigateMock).toHaveBeenCalledWith("/blog/gate-2027-exam-dates");
  });

  test("EC-enrolled visitor sees the EC chip first after the overview chip", () => {
    window.localStorage.setItem(BRANCH_PREFERENCE_STORAGE_KEY, JSON.stringify(["ec"]));

    render(<HomeMarquee />);

    const knownBadges = ["All Papers", "CS", "DA", "EC", "EE", "ME", "CE", "IN"];
    const chipBadges = screen
      .getAllByRole("button")
      .map((button) => knownBadges.find((badge) => button.textContent?.startsWith(badge)))
      .filter(Boolean);
    expect(chipBadges[0]).toBe("All Papers");
    expect(chipBadges[1]).toBe("EC");
  });

  test("clicking 'READ' CTA navigates to the GATE 2027 schedule blog", () => {
    render(<HomeMarquee />);

    const cta = screen.getByRole("button", { name: "READ: Open GATE 2027 full exam dates and paper schedule" });
    fireEvent.click(cta);
    expect(navigateMock).toHaveBeenCalledWith("/blog/gate-2027-exam-dates");
  });

  test("touch interactions toggle the paused state for mobile accessibility", () => {
    const { container } = render(<HomeMarquee />);
    const strip = container.querySelector(".home-marquee-strip");
    expect(strip.classList.contains("home-marquee-strip--paused")).toBe(false);

    fireEvent.touchStart(strip);
    expect(strip.classList.contains("home-marquee-strip--paused")).toBe(true);

    fireEvent.touchEnd(strip);
    expect(strip.classList.contains("home-marquee-strip--paused")).toBe(false);
  });
});
