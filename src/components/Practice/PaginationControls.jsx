import React, { useState } from "react";
import { FaAngleDoubleLeft, FaAngleDoubleRight, FaChevronLeft, FaChevronRight } from "react-icons/fa";

const getVisiblePageNumbers = (currentPage, totalPages) => {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, "...", totalPages];
  }

  if (currentPage >= totalPages - 3) {
    return [1, "...", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, "...", currentPage - 1, currentPage, currentPage + 1, "...", totalPages];
};

const PaginationControls = ({
  currentPage = 1,
  totalPages = 1,
  onPageChange,
}) => {
  const [jumpPage, setJumpPage] = useState("");

  if (totalPages <= 1) {
    return null;
  }

  const handleJumpSubmit = (e) => {
    e.preventDefault();
    const pageNum = parseInt(jumpPage, 10);
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
      onPageChange(pageNum);
      setJumpPage("");
    }
  };

  const visiblePages = getVisiblePageNumbers(currentPage, totalPages);

  return (
    <nav
      aria-label="Question list pagination"
      className="practice-pagination flex flex-col gap-1.5 sm:gap-2 rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1.5 sm:px-4 sm:py-1.5 sm:shadow-[var(--shadow-soft)] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center justify-between sm:justify-start gap-3 w-full sm:w-auto">
        <p className="text-xs sm:text-sm font-medium tabular-nums text-[color:var(--color-text-muted)]">
          Page <span className="font-semibold text-[color:var(--color-text)]">{currentPage}</span> of{" "}
          <span className="font-semibold text-[color:var(--color-text)]">{totalPages}</span>
        </p>

        {/* Jump-to-page input */}
        <form onSubmit={handleJumpSubmit} className="hidden sm:flex items-center gap-1.5 text-xs text-[color:var(--color-text-muted)]">
          <label htmlFor="jump-page-input" className="sr-only">Go to page</label>
          <span>Go to</span>
          <input
            id="jump-page-input"
            type="number"
            min={1}
            max={totalPages}
            value={jumpPage}
            onChange={(e) => setJumpPage(e.target.value)}
            className="h-7 w-12 sm:w-14 rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-1.5 py-0.5 text-center text-xs font-medium tabular-nums text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
            placeholder="No."
          />
          <button
            type="submit"
            disabled={!jumpPage}
            className="h-7 rounded-md border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)] px-2 py-0.5 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Go
          </button>
        </form>
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-1 sm:gap-1.5 w-full sm:w-auto overflow-x-auto py-0.5 no-scrollbar">
        {/* First Page button */}
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(1)}
          aria-label="First page"
          title="First page"
          className="hidden sm:inline-flex h-7.5 w-7.5 min-h-[30px] min-w-[30px] shrink-0 items-center justify-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-1 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <FaAngleDoubleLeft className="text-[11px]" />
        </button>

        {/* Previous button */}
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          aria-label="Previous page"
          className="inline-flex h-8 sm:h-7.5 min-h-[34px] sm:min-h-[30px] touch-manipulation active:scale-95 shrink-0 items-center gap-1 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <FaChevronLeft className="text-[10px]" />
          <span className="hidden xs:inline">Prev</span>
        </button>

        {/* Windowed Page Number Pills */}
        <div className="flex items-center gap-1 shrink-0">
          {visiblePages.map((page, idx) => {
            if (page === "...") {
              return (
                <span
                  key={`ellipsis-${idx}`}
                  className="inline-flex h-8 sm:h-7.5 min-h-[34px] sm:min-h-[30px] min-w-[18px] sm:min-w-[24px] items-center justify-center text-xs font-bold text-[color:var(--color-text-muted)]"
                >
                  …
                </span>
              );
            }

            const isActive = page === currentPage;
            return (
              <button
                key={`page-${page}`}
                type="button"
                aria-current={isActive ? "page" : undefined}
                aria-label={`Page ${page}`}
                onClick={() => onPageChange(page)}
                className={`inline-flex h-8 sm:h-7.5 min-h-[34px] sm:min-h-[30px] min-w-[32px] sm:min-w-[30px] touch-manipulation active:scale-95 items-center justify-center rounded-lg px-2 text-xs font-semibold tabular-nums transition ${
                  isActive
                    ? "bg-[color:var(--color-primary)] text-white shadow-sm"
                    : "border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]"
                }`}
              >
                {page}
              </button>
            );
          })}
        </div>

        {/* Next button */}
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          aria-label="Next page"
          className="inline-flex h-8 sm:h-7.5 min-h-[34px] sm:min-h-[30px] touch-manipulation active:scale-95 shrink-0 items-center gap-1 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-2.5 py-1 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="hidden xs:inline">Next</span>
          <FaChevronRight className="text-[10px]" />
        </button>

        {/* Last Page button */}
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(totalPages)}
          aria-label="Last page"
          title="Last page"
          className="hidden sm:inline-flex h-7.5 w-7.5 min-h-[30px] min-w-[30px] shrink-0 items-center justify-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-1 text-xs font-semibold text-[color:var(--color-text)] transition hover:bg-[color:var(--color-surface-muted)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <FaAngleDoubleRight className="text-[11px]" />
        </button>
      </div>
    </nav>
  );
};

export default React.memo(PaginationControls);
