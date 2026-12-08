import { useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export const UGCNET_ENABLED_STORAGE_KEY = "gateqa_include_ugcnet";
export const UGCNET_ENABLED_CHANGE_EVENT = "gateqa:ugcnet-enabled-change";
export const DEFAULT_UGCNET_ENABLED = false;

export const UGCNET_PAPER1_STORAGE_KEY = "gateqa_include_ugcnet_paper1";
export const UGCNET_PAPER1_CHANGE_EVENT = "gateqa:ugcnet-paper1-change";
export const DEFAULT_UGCNET_PAPER1_ENABLED = false;

type BoolSetter = Dispatch<SetStateAction<boolean>>;
type BoolState = [boolean, BoolSetter];
type BoolChangeEvent = CustomEvent<{ enabled: boolean }>;

const isBoolChangeEvent = (event: Event): event is BoolChangeEvent => {
  return (
    "detail" in event &&
    typeof (event as CustomEvent<{ enabled?: unknown }>).detail?.enabled === "boolean"
  );
};

export const readUgcnetEnabled = (): boolean => {
  if (typeof window === "undefined") {
    return DEFAULT_UGCNET_ENABLED;
  }

  // Force enable synchronously if directly landing on a UGC NET question route,
  // preventing initial-tick race condition redirects before React useEffect hydrates.
  if (
    window.location.pathname.includes("/question/ugcnet:") ||
    window.location.hash.includes("/question/ugcnet:")
  ) {
    return true;
  }

  // Auto-enable if URL search params contain UGC NET year set keys (e.g. ?years=ugcnet:2026-june:p2).
  try {
    const params = new URLSearchParams(window.location.search);
    const rawYears = params.get("years");
    if (rawYears && rawYears.split(",").some((t) => t.trim().toLowerCase().startsWith("ugcnet:"))) {
      return true;
    }
  } catch {
    // Ignore parse errors
  }

  try {
    const rawValue = window.localStorage.getItem(UGCNET_ENABLED_STORAGE_KEY);
    if (rawValue === null) {
      return DEFAULT_UGCNET_ENABLED;
    }
    return rawValue === "true" || rawValue === "1";
  } catch {
    return DEFAULT_UGCNET_ENABLED;
  }
};

export const writeUgcnetEnabled = (enabled: unknown): boolean => {
  const nextEnabled = Boolean(enabled);
  if (typeof window === "undefined") {
    return nextEnabled;
  }

  try {
    window.localStorage.setItem(UGCNET_ENABLED_STORAGE_KEY, String(nextEnabled));
  } catch {
    // Keep the in-memory state usable when storage is blocked.
  }

  window.dispatchEvent(new CustomEvent(UGCNET_ENABLED_CHANGE_EVENT, {
    detail: { enabled: nextEnabled },
  }));
  return nextEnabled;
};

export const useUgcnetEnabled = (): BoolState => {
  const [enabled, setEnabledState] = useState(readUgcnetEnabled);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === UGCNET_ENABLED_STORAGE_KEY) {
        setEnabledState(readUgcnetEnabled());
      }
    };
    const handleCustomEvent = (event: Event) => {
      if (isBoolChangeEvent(event)) {
        setEnabledState(event.detail.enabled);
      } else {
        setEnabledState(readUgcnetEnabled());
      }
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(UGCNET_ENABLED_CHANGE_EVENT, handleCustomEvent);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(UGCNET_ENABLED_CHANGE_EVENT, handleCustomEvent);
    };
  }, []);

  const setEnabled: BoolSetter = useCallback((valueOrUpdater) => {
    const current = readUgcnetEnabled();
    const resolved = typeof valueOrUpdater === "function"
      ? valueOrUpdater(current)
      : valueOrUpdater;
    const nextEnabled = writeUgcnetEnabled(resolved);
    setEnabledState(nextEnabled);
  }, []);

  return [enabled, setEnabled];
};

export const readUgcnetPaper1Enabled = (): boolean => {
  if (typeof window === "undefined") {
    return DEFAULT_UGCNET_PAPER1_ENABLED;
  }
  try {
    const rawValue = window.localStorage.getItem(UGCNET_PAPER1_STORAGE_KEY);
    if (rawValue === null) return DEFAULT_UGCNET_PAPER1_ENABLED;
    return rawValue === "true" || rawValue === "1";
  } catch {
    return DEFAULT_UGCNET_PAPER1_ENABLED;
  }
};

export const writeUgcnetPaper1Enabled = (enabled: unknown): boolean => {
  const nextEnabled = Boolean(enabled);
  if (typeof window === "undefined") return nextEnabled;
  try {
    window.localStorage.setItem(UGCNET_PAPER1_STORAGE_KEY, String(nextEnabled));
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(UGCNET_PAPER1_CHANGE_EVENT, {
    detail: { enabled: nextEnabled },
  }));
  return nextEnabled;
};

export const useUgcnetPaper1Enabled = (): BoolState => {
  const [enabled, setEnabledState] = useState(readUgcnetPaper1Enabled);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === UGCNET_PAPER1_STORAGE_KEY) {
        setEnabledState(readUgcnetPaper1Enabled());
      }
    };
    const handleCustomEvent = (event: Event) => {
      if (isBoolChangeEvent(event)) {
        setEnabledState(event.detail.enabled);
      } else {
        setEnabledState(readUgcnetPaper1Enabled());
      }
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(UGCNET_PAPER1_CHANGE_EVENT, handleCustomEvent);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(UGCNET_PAPER1_CHANGE_EVENT, handleCustomEvent);
    };
  }, []);

  const setEnabled: BoolSetter = useCallback((valueOrUpdater) => {
    const current = readUgcnetPaper1Enabled();
    const resolved = typeof valueOrUpdater === "function"
      ? valueOrUpdater(current)
      : valueOrUpdater;
    const nextEnabled = writeUgcnetPaper1Enabled(resolved);
    setEnabledState(nextEnabled);
  }, []);

  return [enabled, setEnabled];
};

