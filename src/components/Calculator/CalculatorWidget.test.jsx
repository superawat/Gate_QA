/**
 * @vitest-environment jsdom
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import CalculatorWidget from "./CalculatorWidget";

describe("CalculatorWidget cross-frame postMessage origin hygiene", () => {
  beforeEach(() => {
    document.documentElement.setAttribute("data-theme", "light");
  });

  test("posts theme message with window.location.origin instead of wildcard '*'", async () => {
    const postMessageSpy = vi.fn();

    render(<CalculatorWidget isOpen={true} onClose={vi.fn()} />);

    const iframe = screen.getByTitle("GATE Scientific Calculator");
    Object.defineProperty(iframe, "contentWindow", {
      configurable: true,
      value: { postMessage: postMessageSpy },
    });

    fireEvent.load(iframe);

    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: "GATEQA_SET_THEME", theme: "light" },
      window.location.origin
    );
    expect(postMessageSpy.mock.calls[0][1]).not.toBe("*");

    document.documentElement.setAttribute("data-theme", "dark");

    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
    });
    expect(postMessageSpy).toHaveBeenLastCalledWith(
      { type: "GATEQA_SET_THEME", theme: "dark" },
      window.location.origin
    );
  });

  test("calculator.html rejects cross-origin GATEQA_SET_THEME messages and accepts same-origin messages", () => {
    const root = process.cwd();
    const calcHtmlPath = path.join(root, "calculator", "calculator.html");
    const publicCalcHtmlPath = path.join(root, "public", "calculator", "calculator.html");
    const html = fs.readFileSync(calcHtmlPath, "utf8");
    const syncedHtml = fs.readFileSync(publicCalcHtmlPath, "utf8");
    expect(syncedHtml).toBe(html);

    // Prepare minimal DOM expected by calculator.html theme script
    document.body.innerHTML =
      '<div id="calcBody"></div><div id="helpSection"></div><button id="helpBtn"></button>';

    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
    expect(scriptMatch).toBeTruthy();

    // Execute the inline theme listener script in the jsdom window
    const fn = new Function(scriptMatch[1]);
    fn();

    // Cross-origin message must be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example",
        data: { type: "GATEQA_SET_THEME", theme: "dark" },
      })
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.body.classList.contains("dark-theme")).toBe(false);

    // Same-origin message from a foreign non-parent source must be ignored
    const foreignSource = {};
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        source: foreignSource,
        data: { type: "GATEQA_SET_THEME", theme: "dark" },
      })
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    // Same-origin message from parent window must be applied
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        source: window.parent,
        data: { type: "GATEQA_SET_THEME", theme: "dark" },
      })
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.body.classList.contains("dark-theme")).toBe(true);
  });
});

