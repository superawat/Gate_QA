/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";

import BlogArticlePage from "./BlogArticlePage";

vi.mock("../components/SEO/SEOHead", () => ({
  default: () => null,
  buildBreadcrumbSchema: () => ({}),
  buildWebPageSchema: () => ({}),
}));

describe("BlogArticlePage", () => {
  test("renders valid article by slug", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/blog/gate-cse-2027-syllabus-changes"]}>
        <Routes>
          <Route path="/blog/:slug" element={<BlogArticlePage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { level: 1, name: /GATE CS 2027 Syllabus Revision/i })).toBeTruthy();
    expect(screen.getByText(/Back to all articles/i)).toBeTruthy();
    // Site header removed from blog articles
    expect(container.querySelector(".app-header-inner")).toBeNull();
    expect(screen.queryByText("Back Home")).toBeNull();
    // Sidebars removed: single reading column on web and mobile
    expect(screen.queryByText("On this page")).toBeNull();
    expect(screen.queryByRole("heading", { name: /Boost Your Score/i })).toBeNull();
    expect(screen.queryByRole("heading", { name: /^More Articles$/i })).toBeNull();
  });

  test("renders 404 fallback with browse button when slug does not exist", () => {
    render(
      <MemoryRouter initialEntries={["/blog/unknown-post-xyz"]}>
        <Routes>
          <Route path="/blog/:slug" element={<BlogArticlePage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { level: 1, name: /Article not found/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Browse all articles/i })).toBeTruthy();
  });
});
