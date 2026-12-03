/**
 * @vitest-environment jsdom
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import {
  ALL_GATE_GA_BRANCHES,
  ALL_GATE_GA_ENABLED_CHANGE_EVENT,
  ALL_GATE_GA_ENABLED_STORAGE_KEY,
  readAllGateGaEnabled,
  useAllGateGaEnabled,
  writeAllGateGaEnabled,
} from "./allGateGaPreference";

function PreferenceProbe() {
  const [enabled, setEnabled] = useAllGateGaEnabled();
  return (
    <div>
      <span data-testid="ga-pref-value">{String(enabled)}</span>
      <button type="button" onClick={() => setEnabled((prev) => !prev)}>
        Toggle
      </button>
    </div>
  );
}

describe("allGateGaPreference", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test("defaults to true and persists explicit false/true values cleanly", () => {
    expect(ALL_GATE_GA_BRANCHES).toEqual(["cse", "da", "ec", "ee", "me", "ce"]);
    expect(readAllGateGaEnabled()).toBe(true);

    writeAllGateGaEnabled(false);
    expect(window.localStorage.getItem(ALL_GATE_GA_ENABLED_STORAGE_KEY)).toBe("false");
    expect(readAllGateGaEnabled()).toBe(false);

    writeAllGateGaEnabled(true);
    expect(window.localStorage.getItem(ALL_GATE_GA_ENABLED_STORAGE_KEY)).toBe("true");
    expect(readAllGateGaEnabled()).toBe(true);
  });

  test("synchronizes across instances via custom event and storage event (CC-40)", () => {
    render(
      <>
        <PreferenceProbe />
        <PreferenceProbe />
      </>
    );

    const values = screen.getAllByTestId("ga-pref-value");
    expect(values.map((el) => el.textContent)).toEqual(["true", "true"]);

    const toggleButtons = screen.getAllByRole("button", { name: "Toggle" });
    fireEvent.click(toggleButtons[0]);

    expect(values.map((el) => el.textContent)).toEqual(["false", "false"]);

    act(() => {
      window.localStorage.setItem(ALL_GATE_GA_ENABLED_STORAGE_KEY, "true");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: ALL_GATE_GA_ENABLED_STORAGE_KEY,
          newValue: "true",
        })
      );
    });
    expect(values.map((el) => el.textContent)).toEqual(["true", "true"]);

    act(() => {
      window.dispatchEvent(
        new CustomEvent(ALL_GATE_GA_ENABLED_CHANGE_EVENT, {
          detail: { enabled: false },
        })
      );
    });
    expect(values.map((el) => el.textContent)).toEqual(["false", "false"]);
  });
});
