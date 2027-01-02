import React, { useEffect, useId, useState } from "react";
import { FaSearch, FaTimes } from "react-icons/fa";

import { useFilterActions, useFilterState } from "../../contexts/FilterContext";
import type { FilterActionsShape, FilterStateShape } from "../../types";

const DEFAULT_DEBOUNCE_MS = 300;

interface QuestionSearchInputProps {
  label?: string;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  helperText?: string;
  compact?: boolean;
  debounceMs?: number;
  hideLabel?: boolean;
  id?: string;
  ariaKeyShortcuts?: string;
}

const QuestionSearchInput = ({
  label = "Search questions",
  placeholder = "Search by keyword, tag, or question text",
  className = "",
  inputClassName = "",
  helperText = "",
  compact = false,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  hideLabel = false,
  id: providedId,
  ariaKeyShortcuts,
}: QuestionSearchInputProps) => {
  const generatedId = useId();
  const inputId = providedId || `question-search-${generatedId}`;
  const helperId = helperText ? `${inputId}-hint` : undefined;
  const { filters = {} } = useFilterState() as FilterStateShape;
  const { updateFilters } = useFilterActions() as FilterActionsShape;
  const [draftValue, setDraftValue] = useState(filters.searchQuery || "");

  useEffect(() => {
    setDraftValue(filters.searchQuery || "");
  }, [filters.searchQuery]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      if (draftValue !== filters.searchQuery) {
        updateFilters({ searchQuery: draftValue });
      }
    }, debounceMs);

    return () => window.clearTimeout(timeoutId);
  }, [debounceMs, draftValue, filters.searchQuery, updateFilters]);

  const hasValue = String(draftValue || "").trim() !== "";

  return (
    <div className={`${hideLabel ? "" : "space-y-1.5"} ${className}`}>
      <label
        htmlFor={inputId}
        className={hideLabel ? "sr-only" : "block text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--color-text-muted)]"}
      >
        {label}
      </label>

      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[color:var(--color-text-muted)]">
          <FaSearch className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        </span>

        <input
          id={inputId}
          type="search"
          value={draftValue}
          onChange={(event) => setDraftValue(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          aria-describedby={helperId}
          aria-keyshortcuts={ariaKeyShortcuts}
          className={`w-full rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] pl-8 sm:pl-10 pr-9 text-[color:var(--color-text)] transition-colors duration-150 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden ${
            compact ? "min-h-[38px] sm:min-h-[36px] py-1.5 text-base sm:text-sm" : "min-h-[48px] py-3 text-base sm:text-sm"
          } ${inputClassName}`}
        />

        {hasValue ? (
          <button
            type="button"
            onClick={() => {
              setDraftValue("");
              updateFilters({ searchQuery: "" });
            }}
            className={`absolute inset-y-0 right-0 flex ${compact ? "min-h-[36px] min-w-[36px] rounded-r-xl" : "min-h-[44px] min-w-[44px] rounded-r-2xl"} items-center justify-center text-[color:var(--color-text-muted)] transition hover:text-[color:var(--color-text)] focus:outline-none focus:ring-2 focus:ring-sky-500`}
            aria-label="Clear search text"
          >
            <FaTimes className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {helperText ? (
        <p id={helperId} className="text-xs leading-5 text-[color:var(--color-text-muted)]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
};

export default QuestionSearchInput;
