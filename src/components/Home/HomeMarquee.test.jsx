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

import HomeMarquee, { getMarqueeUpdates, MARQUEE_UPDATES } from "./HomeMarquee";
import { BRANCH_ONBOARDING_KEY, BRANCH_PREFERENCE_STORAGE_KEY } from "../../utils/branchPreference";
import { UGCNET_ENABLED_STORAGE_KEY } from "../../utils/ugcnetPreference";

describe("HomeMarquee", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  test("renders WHAT'S NEW label, UGC NET update, and announcement items", () => {
    render(<HomeMarquee />);

    expect(screen.getByText("WHAT'S NEW")).toBeTruthy();
    expect(screen.getAllByText("UGC NET").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Zero Penalty").length).toBeGreaterThan(0);
    expect(screen.getAllByText("All Branches").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Clear Topics").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Study Tracker").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Pause announcements" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Profile and Disciplines" })).toBeTruthy();
  });

  test("keeps announcement copy free of numbers and stats for both CSE and non-CSE modes", () => {
    [...MARQUEE_UPDATES, ...getMarqueeUpdates({ isCseEnrolled: false })].forEach((item) => {
      expect(item.text).not.toMatch(/\d/);
      expect(item.badge).not.toMatch(/\d/);
    });
  });

  test("enables UGC NET and navigates to /practice when CSE user clicks UGC NET chip", () => {
    render(<HomeMarquee />);

    const ugcnetChip = screen.getAllByRole("button", { name: /^UGC NET:/i })[0];
    fireEvent.click(ugcnetChip);

    expect(window.localStorage.getItem(UGCNET_ENABLED_STORAGE_KEY)).toBe("true");
    expect(navigateMock).toHaveBeenCalledWith("/practice");
  });

  test("routes non-CSE users to /profile when clicking the UGC NET chip", () => {
    window.localStorage.setItem(BRANCH_PREFERENCE_STORAGE_KEY, JSON.stringify(["ec"]));
    window.localStorage.setItem(BRANCH_ONBOARDING_KEY, "true");

    render(<HomeMarquee />);

    const ugcnetChip = screen.getAllByRole("button", { name: /^UGC NET:/i })[0];
    fireEvent.click(ugcnetChip);

    expect(window.localStorage.getItem(UGCNET_ENABLED_STORAGE_KEY)).toBeNull();
    expect(navigateMock).toHaveBeenCalledWith("/profile");
  });

  test("clicking announcement chips navigates to their matching feature routes", () => {
    render(<HomeMarquee />);

    const gaChip = screen.getAllByRole("button", { name: /^All Branches:/i })[0];
    fireEvent.click(gaChip);
    expect(navigateMock).toHaveBeenCalledWith("/practice?gaBranches=cse,da,ec,ee,me,ce");

    const trackerChip = screen.getAllByRole("button", { name: /^Study Tracker:/i })[0];
    fireEvent.click(trackerChip);
    expect(navigateMock).toHaveBeenCalledWith("/tracker");
  });

  test("clicking 'Profile' CTA navigates to /profile", () => {
    render(<HomeMarquee />);

    const cta = screen.getByRole("button", { name: "Open Profile and Disciplines" });
    fireEvent.click(cta);

    expect(navigateMock).toHaveBeenCalledWith("/profile");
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
