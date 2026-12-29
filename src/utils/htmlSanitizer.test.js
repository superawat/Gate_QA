/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  sanitizeInlineStyle,
  sanitizeQuestionHtml,
  sanitizeEditorialHtml,
} from "./htmlSanitizer";
import { EDITORIAL_PAGES } from "../data/editorialPages";

describe("htmlSanitizer", () => {
  describe("sanitizeInlineStyle", () => {
    test("preserves safe formatting styles used in question stems and editorial copy", () => {
      const style = sanitizeInlineStyle(
        "list-style-type: upper-alpha; margin-top: 1rem; padding-left: 1.75rem; text-align: center; color: #1f2937;"
      );
      expect(style).toBe(
        "list-style-type: upper-alpha; margin-top: 1rem; padding-left: 1.75rem; text-align: center; color: #1f2937"
      );
    });

    test("strips UI redressing positioning properties while retaining safe declarations", () => {
      const style = sanitizeInlineStyle(
        "position: fixed; inset: 0; top: 0; left: 0; z-index: 99999; pointer-events: auto; opacity: 0.9; color: red;"
      );
      expect(style).toBe("color: red");
    });

    test("strips CSS url(), image-set(), expression(), var(), @import, comments, and backslash escapes", () => {
      expect(
        sanitizeInlineStyle("background-color: url(https://evil.example/leak.png)")
      ).toBe("");
      expect(
        sanitizeInlineStyle("background-color: image-set(url(x.png) 1x)")
      ).toBe("");
      expect(
        sanitizeInlineStyle("width: expression(alert(1))")
      ).toBe("");
      expect(
        sanitizeInlineStyle("color: u\\72l(https://evil.example)")
      ).toBe("");
      expect(
        sanitizeInlineStyle("po/*obfuscated*/sition: fixed; color: blue")
      ).toBe("color: blue");
      expect(
        sanitizeInlineStyle("color: var(--secret); margin: 4px")
      ).toBe("margin: 4px");
      expect(
        sanitizeInlineStyle("color: red /* unclosed")
      ).toBe("");
    });

    test("returns empty string for non-string or empty input", () => {
      expect(sanitizeInlineStyle("")).toBe("");
      expect(sanitizeInlineStyle(null)).toBe("");
      expect(sanitizeInlineStyle(undefined)).toBe("");
    });
  });

  describe("sanitizeQuestionHtml", () => {
    test("strips dangerous inline style attributes and <style> tags", () => {
      const dirty = `
        <style>body { display: none; }</style>
        <div style="position: fixed; top: 0; z-index: 9999; background-color: url(https://evil.test/x);">Overlay</div>
        <ol class="question-options" style="list-style-type: upper-alpha; margin-top: 1rem;">
          <li style="margin: 0.4rem 0;">Option A</li>
        </ol>
        <pre class="gateqa-code-block" data-lang="c">int x = 1;</pre>
      `;

      const clean = sanitizeQuestionHtml(dirty);
      expect(clean).not.toContain("<style");
      expect(clean).not.toContain("position:");
      expect(clean).not.toContain("z-index");
      expect(clean).not.toContain("url(");
      expect(clean).toContain('style="list-style-type: upper-alpha; margin-top: 1rem"');
      expect(clean).toContain('style="margin: 0.4rem 0"');
      expect(clean).toContain('data-lang="c"');
    });

    test("preserves side-by-side HTML tables and colspan for go:523037 (DEC-482)", () => {
      const shardPath = path.resolve(process.cwd(), "public/question-detail-shards/2026-s1.json");
      const shard = JSON.parse(fs.readFileSync(shardPath, "utf8"));
      const clean = sanitizeQuestionHtml(shard.recordsByQuestionUid["go:523037"].question);

      expect(clean).not.toMatch(/<img\b/i);
      expect(clean).toContain('class="gateqa-side-by-side-tables"');
      expect(clean.match(/<table\b/gi)).toHaveLength(2);
      expect(clean).toContain('colspan="2"');
      expect(clean).toContain("SDD1");
      expect(clean).toContain("SDD2");
    });
  });

  describe("sanitizeEditorialHtml", () => {
    test("strips XSS vectors and unsafe styles while hardening target=_blank anchors", () => {
      const dirty = `
        <p>Safe <strong style="position: fixed; color: green;">text</strong></p>
        <img src="x" onerror="alert(1)" />
        <script>alert(1)</script>
        <a href="https://gate2027.iitm.ac.in" target="_blank">Official</a>
        <a href="javascript:alert(1)">Bad</a>
      `;

      const clean = sanitizeEditorialHtml(dirty);
      expect(clean).not.toContain("<script");
      expect(clean).not.toContain("onerror");
      expect(clean).not.toContain("javascript:");
      expect(clean).not.toContain("position:");
      expect(clean).toContain('style="color: green"');
      expect(clean).toContain('target="_blank"');
      expect(clean).toContain('rel="noopener noreferrer"');
    });

    test("preserves legitimate SVG charts and linearGradient fills from EDITORIAL_PAGES", () => {
      const cutoffPage = EDITORIAL_PAGES.find(
        (p) => p.legacyPath === "/gate-cutoff" || p.path === "/gate-cutoff"
      );
      expect(cutoffPage).toBeTruthy();

      const svgSnippet = cutoffPage.richCopy.find(
        (item) => typeof item === "string" && item.includes("<svg")
      );
      expect(svgSnippet).toBeTruthy();

      const clean = sanitizeEditorialHtml(svgSnippet);
      expect(clean).toContain("<svg");
      expect(clean).toContain("<linearGradient");
      expect(clean).toContain("url(#blue-gradient)");
    });
  });
});
