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

import HomeMarquee, { MARQUEE_UPDATES } from "./HomeMarquee";

describe("HomeMarquee", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("renders WHAT'S NEW label and plain-language announcement items", () => {
    render(<HomeMarquee />);

    expect(screen.getByText("WHAT'S NEW")).toBeTruthy();
    expect(screen.getAllByText(/All Branches:/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Clear Topics:/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Progress Together:/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Works Offline:/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Open Profile and Disciplines" })).toBeTruthy();
    expect(screen.getAllByText("Profile").length).toBeGreaterThan(0);
  });

  test("keeps announcement copy free of numbers and stats", () => {
    MARQUEE_UPDATES.forEach((item) => {
      expect(item.text).not.toMatch(/\d/);
      expect(item.badge).not.toMatch(/\d/);
    });
  });

  test("clicking an announcement chip navigates to its helpful feature route", () => {
    render(<HomeMarquee />);

    const gaChip = screen.getAllByRole("button", { name: /All Branches:/i })[0];
    fireEvent.click(gaChip);
    expect(navigateMock).toHaveBeenCalledWith("/practice?gaBranches=cse,da,ec,ee,me,ce");

    const trackerChip = screen.getAllByRole("button", { name: /Progress Together:/i })[0];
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
