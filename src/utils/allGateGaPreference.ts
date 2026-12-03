import { useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export const ALL_GATE_GA_ENABLED_STORAGE_KEY = "gateqa_all_gate_ga_enabled";
export const ALL_GATE_GA_ENABLED_CHANGE_EVENT = "gateqa:all-gate-ga-enabled-change";
export const DEFAULT_ALL_GATE_GA_ENABLED = true;

export const ALL_GATE_GA_BRANCHES = Object.freeze([
  "cse",
  "da",
  "ec",
  "ee",
  "me",
  "ce",
] as const);

export type GateGaBranchCode = (typeof ALL_GATE_GA_BRANCHES)[number];

export const GATE_GA_BRANCH_OPTIONS: ReadonlyArray<{
  code: GateGaBranchCode;
  shortLabel: string;
  label: string;
}> = Object.freeze([
  { code: "cse", shortLabel: "CSE", label: "Computer Science" },
  { code: "da", shortLabel: "DA", label: "Data Science & AI" },
  { code: "ec", shortLabel: "EC", label: "Electronics & Comm." },
  { code: "ee", shortLabel: "EE", label: "Electrical" },
  { code: "me", shortLabel: "ME", label: "Mechanical" },
  { code: "ce", shortLabel: "CE", label: "Civil" },
]);

type AllGateGaEnabledSetter = Dispatch<SetStateAction<boolean>>;
type AllGateGaEnabledState = [boolean, AllGateGaEnabledSetter];
type AllGateGaEnabledChangeEvent = CustomEvent<{ enabled: boolean }>;

const isAllGateGaEnabledChangeEvent = (
  event: Event,
): event is AllGateGaEnabledChangeEvent => {
  return (
    "detail" in event &&
    typeof (event as CustomEvent<{ enabled?: unknown }>).detail?.enabled === "boolean"
  );
};

export const readAllGateGaEnabled = (
  storage: Pick<Storage, "getItem"> | null | undefined =
    typeof window !== "undefined" ? window.localStorage : null
): boolean => {
  if (!storage) {
    return DEFAULT_ALL_GATE_GA_ENABLED;
  }

  try {
    const rawValue = storage.getItem(ALL_GATE_GA_ENABLED_STORAGE_KEY);
    if (rawValue === null) {
      return DEFAULT_ALL_GATE_GA_ENABLED;
    }
    return rawValue === "true" || rawValue === "1";
  } catch {
    return DEFAULT_ALL_GATE_GA_ENABLED;
  }
};

export const writeAllGateGaEnabled = (enabled: unknown): boolean => {
  const nextEnabled = Boolean(enabled);
  if (typeof window === "undefined") {
    return nextEnabled;
  }

  try {
    window.localStorage.setItem(ALL_GATE_GA_ENABLED_STORAGE_KEY, String(nextEnabled));
  } catch {
    // Keep the in-memory state usable when storage is blocked.
  }

  window.dispatchEvent(new CustomEvent(ALL_GATE_GA_ENABLED_CHANGE_EVENT, {
    detail: { enabled: nextEnabled },
  }));
  return nextEnabled;
};

export const useAllGateGaEnabled = (): AllGateGaEnabledState => {
  const [enabled, setEnabledState] = useState(readAllGateGaEnabled);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const syncFromStorage = () => {
      setEnabledState(readAllGateGaEnabled());
    };
    const syncFromEvent = (event: Event) => {
      if (isAllGateGaEnabledChangeEvent(event)) {
        setEnabledState(event.detail.enabled);
        return;
      }
      syncFromStorage();
    };

    window.addEventListener("storage", syncFromStorage);
    window.addEventListener(ALL_GATE_GA_ENABLED_CHANGE_EVENT, syncFromEvent);
    return () => {
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener(ALL_GATE_GA_ENABLED_CHANGE_EVENT, syncFromEvent);
    };
  }, []);

  const setEnabled = useCallback<AllGateGaEnabledSetter>((nextValue) => {
    setEnabledState((previousValue) => {
      const resolvedValue = typeof nextValue === "function"
        ? nextValue(previousValue)
        : nextValue;
      return writeAllGateGaEnabled(resolvedValue);
    });
  }, []);

  return [enabled, setEnabled];
};

