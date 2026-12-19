import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiZap } from "react-icons/fi";
import { BRANCH_PREFERENCE_EVENT, readBranchPreferences } from "../../utils/branchPreference";
import { buildBlogArticlePath } from "../../utils/routes";

export const GATE_EXAM_DATES_ROUTE = buildBlogArticlePath("gate-2027-exam-dates");

export function resolveSelectedBranches() {
  try {
    const selected = readBranchPreferences()?.selectedBranches || [];
    return selected.length > 0 ? selected : ["cse"];
  } catch {
    return ["cse"];
  }
}

/**
 * GATE 2027 branch-wise exam schedule (official IIT Madras paper schedule).
 * The overview chip comes first, then the visitor's own enrolled branch(es)
 * so the most relevant date is seen first; all chips open the full schedule.
 */
const BRANCH_SCHEDULE = [
  { branch: "cse", badge: "CS", text: "3 shifts — 6 Feb FN (CS1), 6 Feb AN (CS2), 7 Feb FN (CS3)" },
  { branch: "da", badge: "DA", text: "2 shifts — 14 Feb • DA1 (FN), DA2 (AN)" },
  { branch: "ec", badge: "EC", text: "2 shifts — 13 Feb • EC1 (FN), EC2 (AN)" },
  { branch: "ee", badge: "EE", text: "7 Feb • AN 2:30–5:30 PM" },
  { branch: "me", badge: "ME", text: "13 Feb • AN 2:30–5:30 PM" },
  { branch: "ce", badge: "CE", text: "2 shifts — 20 Feb • CE1 (FN), CE2 (AN)" },
  { branch: "in", badge: "IN", text: "14 Feb • FN 9:30 AM–12:30 PM" },
];

export function getMarqueeUpdates({ selectedBranches } = {}) {
  const selected =
    Array.isArray(selectedBranches) && selectedBranches.length > 0 ? selectedBranches : ["cse"];
  const rankOf = (branch) => {
    const index = selected.indexOf(branch);
    return index === -1 ? selected.length : index;
  };
  // Stable sort: enrolled branches first (in the visitor's own order), rest keep schedule order.
  const branches = [...BRANCH_SCHEDULE].sort((a, b) => rankOf(a.branch) - rankOf(b.branch));

  return [
    {
      id: "gate2027-overview",
      badge: "All Papers",
      isNew: true,
      text: "6, 7, 13, 14, 20 & 21 Feb 2027 • FN 9:30 AM–12:30 PM • AN 2:30–5:30 PM • Tap for full schedule",
      route: GATE_EXAM_DATES_ROUTE,
    },
    ...branches.map(({ branch, badge, text }) => ({
      id: `gate2027-${branch}`,
      badge,
      text,
      route: GATE_EXAM_DATES_ROUTE,
    })),
  ];
}

export const MARQUEE_UPDATES = getMarqueeUpdates();

/**
 * HomeMarquee — a clean, accessible announcement strip shown directly below the
 * header on the home page, showing the GATE 2027 branch-wise exam schedule.
 */
export default function HomeMarquee() {
  const navigate = useNavigate();
  const [isPaused, setIsPaused] = useState(false);
  const [selectedBranches, setSelectedBranches] = useState(resolveSelectedBranches);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncBranchSelection = () => {
      setSelectedBranches(resolveSelectedBranches());
    };
    window.addEventListener(BRANCH_PREFERENCE_EVENT, syncBranchSelection);
    window.addEventListener("storage", syncBranchSelection);
    return () => {
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, syncBranchSelection);
      window.removeEventListener("storage", syncBranchSelection);
    };
  }, []);

  const updates = useMemo(
    () => getMarqueeUpdates({ selectedBranches }),
    [selectedBranches],
  );

  const handleItemClick = useCallback(
    (item) => {
      navigate(item?.route || GATE_EXAM_DATES_ROUTE);
    },
    [navigate],
  );

  const handleScheduleClick = useCallback(() => {
    navigate(GATE_EXAM_DATES_ROUTE);
  }, [navigate]);

  const handleTouchStart = useCallback(() => {
    setIsPaused(true);
  }, []);

  const handleTouchEnd = useCallback(() => {
    setIsPaused(false);
  }, []);

  // Duplicate items so the seamless loop always has content visible.
  const items = [...updates, ...updates];

  return (
    <div
      className={`home-marquee-strip ${isPaused ? "home-marquee-strip--paused" : ""}`}
      role="region"
      aria-label="GATE 2027 exam dates and paper schedule by branch"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Left fixed label */}
      <span className="home-marquee-label" aria-hidden="true">
        <FiZap className="home-marquee-icon" aria-hidden="true" />
        <span className="home-marquee-label-text">
          <span className="home-marquee-label-full">GATE 2027</span>
          <span className="home-marquee-label-short">2027</span>
        </span>
      </span>

      {/* Scrolling track */}
      <div className="home-marquee-overflow">
        <ul className="home-marquee-track" role="list">
          {items.map((item, index) => {
            const isDuplicate = index >= updates.length;
            const chipClassName = `home-marquee-chip ${item.isNew ? "home-marquee-chip--highlight" : ""}`;
            const chipContent = (
              <>
                <span className="home-marquee-chip-badge">{item.badge}</span>{" "}
                <span className="home-marquee-chip-text">{item.text}</span>
                <FiArrowRight className="home-marquee-chip-arrow" aria-hidden="true" />
              </>
            );
            return (
              /* eslint-disable-next-line react/no-array-index-key */
              <li
                key={`${item.id}-${index}`}
                className={`home-marquee-item ${isDuplicate ? "home-marquee-item--duplicate" : ""}`}
                aria-hidden={isDuplicate ? "true" : undefined}
              >
                {isDuplicate ? (
                  // Decorative loop clone: a plain span, never a focusable control
                  // inside aria-hidden content.
                  <span className={chipClassName}>{chipContent}</span>
                ) : (
                  <button
                    type="button"
                    className={chipClassName}
                    onClick={() => handleItemClick(item)}
                  >
                    {chipContent}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Right CTA — fixed button to the full GATE 2027 schedule article */}
      <button
        type="button"
        className="home-marquee-cta"
        onClick={handleScheduleClick}
        aria-label="READ: Open GATE 2027 full exam dates and paper schedule"
      >
        <FiCalendar className="text-xs shrink-0" aria-hidden="true" />
        <span className="home-marquee-cta-label">
          <span className="home-marquee-cta-text-full">READ</span>
          <span className="home-marquee-cta-text-short">READ</span>
        </span>
        <FiArrowRight className="home-marquee-cta-arrow" aria-hidden="true" />
      </button>
    </div>
  );
}
