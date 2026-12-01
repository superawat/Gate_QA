/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";
import EditorialPage from "./EditorialPage";

vi.mock("../components/Layout/PageShell", () => ({
  default: ({ children }) => <div data-testid="page-shell">{children}</div>,
}));

vi.mock("../components/SEO/SEOHead", () => ({
  default: () => null,
  buildBreadcrumbSchema: () => ({}),
  buildWebPageSchema: () => ({}),
}));

describe("EditorialPage sanitization", () => {
  test("sanitizes all richCopy HTML sinks against XSS and CSS UI-redressing", () => {
    const maliciousPage = {
      path: "/blog/test-xss",
      keyword: "Security Test",
      eyebrow: "Guide",
      h1: "Security Test Page",
      description: "Test page",
      ctaHref: "/practice",
      ctaLabel: "Practice",
      breadcrumbs: [{ name: "Home", url: "https://gateqa.in/" }],
      richCopy: [
        { type: "h2", text: "Section One" },
        'Prose with <img src="x" onerror="window.__xss1=true" /> and <span style="position: fixed; top: 0; color: teal;">styled</span>',
        {
          type: "callout",
          variant: "info",
          text: 'Callout <script>window.__xss2=true</script><a href="https://gateqa.in" target="_blank">Link</a>',
        },
        {
          type: "ul",
          items: ['Item <svg onload="window.__xss3=true"></svg> safe'],
        },
        {
          type: "table",
          headers: ["Col"],
          rows: [['Cell <a href="javascript:alert(1)">bad</a>']],
        },
        {
          type: "subject-comparison",
          title: "Subject",
          statusText: "Updated",
          prevSyllabus: '<div style="z-index: 9999; position: fixed;">Old</div>',
          nextSyllabus: '<div style="margin-top: 4px;">New</div>',
          changes: '<span onclick="alert(1)">Changes</span>',
          impact: '<style>body{display:none}</style>Impact',
        },
        {
          type: "split-callout",
          okItems: ['OK <img src="x" onerror="alert(1)" />'],
          warnItems: ['Warn <span style="background-color: url(https://evil.test)">x</span>'],
        },
      ],
    };

    const { container } = render(
      <MemoryRouter>
        <EditorialPage data={maliciousPage} />
      </MemoryRouter>
    );

    expect(screen.getByText("Security Test Page")).toBeTruthy();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("style")).toBeNull();
    expect(container.innerHTML).not.toContain("onerror");
    expect(container.innerHTML).not.toContain("onload");
    expect(container.innerHTML).not.toContain("onclick");
    expect(container.innerHTML).not.toContain("javascript:");
    expect(container.innerHTML).not.toContain("position:");
    expect(container.innerHTML).not.toContain("z-index");
    expect(container.innerHTML).not.toContain("url(");
    expect(container.innerHTML).toContain("color: teal");
    expect(container.innerHTML).toContain("margin-top: 4px");
    const link = screen.getByRole("link", { name: "Link" });
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("noreferrer");
  });
});

