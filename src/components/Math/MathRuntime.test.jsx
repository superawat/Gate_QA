/**
 * @vitest-environment jsdom
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

const capturedProps = [];

vi.mock("better-react-mathjax", () => ({
  MathJaxContext: ({ children, ...props }) => {
    capturedProps.push(props);
    return <div data-testid="mock-mathjax-context">{children}</div>;
  },
  MathJax: ({ children, className }) => (
    <div data-testid="mock-mathjax" className={className}>
      {children}
    </div>
  ),
}));

import {
  MATHJAX_FONT_URL,
  MATHJAX_SRC,
  MathContent,
  MathRuntimeProvider,
} from "./MathRuntime";

describe("MathRuntime self-hosting & CSP hygiene", () => {
  test("passes local self-hosted MathJax src and fontURL to MathJaxContext", async () => {
    capturedProps.length = 0;

    render(
      <MathRuntimeProvider>
        <MathContent>$x^2 + y^2 = z^2$</MathContent>
      </MathRuntimeProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("mock-mathjax-context")).toBeTruthy();
    });

    expect(MATHJAX_SRC).toBe("/mathjax/tex-mml-chtml.js");
    expect(MATHJAX_FONT_URL).toBe("/mathjax/output/chtml/fonts/woff-v2");
    expect(MATHJAX_SRC).not.toContain("cdnjs.cloudflare.com");

    expect(capturedProps[0]).toMatchObject({
      src: "/mathjax/tex-mml-chtml.js",
      config: expect.objectContaining({
        startup: expect.objectContaining({
          typeset: false,
          ready: expect.any(Function),
        }),
        chtml: expect.objectContaining({
          fontURL: "/mathjax/output/chtml/fonts/woff-v2",
        }),
        options: expect.objectContaining({
          skipHtmlTags: expect.arrayContaining(["mjx-container", "mjx-assistive-mml"]),
        }),
      }),
    });
  });

  test("public/mathjax contains self-hosted MathJax 3.2.2 script and woff-v2 fonts", () => {
    const root = process.cwd();
    const scriptPath = path.join(root, "public", "mathjax", "tex-mml-chtml.js");
    const fontPath = path.join(
      root,
      "public",
      "mathjax",
      "output",
      "chtml",
      "fonts",
      "woff-v2",
      "MathJax_Main-Regular.woff"
    );

    expect(fs.existsSync(scriptPath)).toBe(true);
    expect(fs.existsSync(fontPath)).toBe(true);
  });

  test("sync-mathjax mirrors lazy-load TeX autoload extensions (DEC-429, go:422955 \\boldsymbol)", () => {
    const root = process.cwd();
    const syncScript = fs.readFileSync(
      path.join(root, "scripts", "deployment", "sync-mathjax.mjs"),
      "utf8"
    );
    expect(syncScript).toContain("input");
    expect(syncScript).toContain("extensions");

    const publicExtDir = path.join(root, "public", "mathjax", "input", "tex", "extensions");
    const boldsymbolPath = path.join(publicExtDir, "boldsymbol.js");
    expect(fs.existsSync(boldsymbolPath)).toBe(true);
    expect(fs.statSync(boldsymbolPath).size).toBeGreaterThan(0);

    const sourceExtDir = path.join(
      root,
      "node_modules",
      "mathjax-full",
      "es5",
      "input",
      "tex",
      "extensions"
    );
    if (fs.existsSync(sourceExtDir)) {
      const expected = fs.readdirSync(sourceExtDir).filter((f) => f.endsWith(".js"));
      expect(expected.length).toBeGreaterThan(0);
      for (const file of expected) {
        expect(fs.existsSync(path.join(publicExtDir, file)), file).toBe(true);
      }
    }
  });

  test("index.html enforces a baseline CSP without unsafe-inline scripts or cdnjs", () => {
    const root = process.cwd();
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("script-src 'self' https://www.googletagmanager.com https://gc.zgo.at;");
    expect(html).not.toContain("cdnjs.cloudflare.com");

    const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scriptTags.length).toBeGreaterThan(0);

    for (const [, attrs, body] of scriptTags) {
      const isJsonLd = /type\s*=\s*["']application\/ld\+json["']/i.test(attrs);
      const srcMatch = attrs.match(/src\s*=\s*["']([^"']+)["']/i);
      if (isJsonLd) {
        expect(() => JSON.parse(body)).not.toThrow();
      } else {
        expect(srcMatch).toBeTruthy();
        expect(body.trim()).toBe("");
        const src = srcMatch[1];
        if (src.startsWith("/js/")) {
          expect(fs.existsSync(path.join(root, "public", src.slice(1)))).toBe(true);
        }
      }
    }
  });
});

