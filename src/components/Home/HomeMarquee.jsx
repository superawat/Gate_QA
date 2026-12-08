import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiArrowRight, FiUser, FiZap } from "react-icons/fi";
import { BRANCH_PREFERENCE_EVENT, readBranchPreferences } from "../../utils/branchPreference";
import { writeUgcnetEnabled } from "../../utils/ugcnetPreference";
import {
  MOCK_ROUTE,
  PRACTICE_ROUTE,
  PROFILE_ROUTE,
  TRACKER_ROUTE,
} from "../../utils/routes";

export function resolveIsCseEnrolled() {
  try {
    const prefs = readBranchPreferences();
    const selected = prefs?.selectedBranches || [];
    return selected.length === 0 || selected.includes("cse");
  } catch {
    return true;
  }
}

/**
 * Simple, friendly platform announcements written in plain language.
 * Branch-aware so every chip navigates to a valid, logical destination.
 */
export function getMarqueeUpdates({ isCseEnrolled = true } = {}) {
  return [
    {
      id: "ugcnet-cse",
      badge: "UGC NET",
      isNew: true,
      text: isCseEnrolled
        ? "UGC NET Computer Science papers are now live under CSE — click to enable and practice."
        : "UGC NET Computer Science papers are now live for CSE — add CSE in Profile to unlock.",
      route: isCseEnrolled ? PRACTICE_ROUTE : PROFILE_ROUTE,
      enableUgcnet: isCseEnrolled,
    },
    {
      id: "ugcnet-mocks",
      badge: isCseEnrolled ? "Zero Penalty" : "Exam Builder",
      text: isCseEnrolled
        ? "Build custom UGC NET timed exams with zero negative marking and review topic insights."
        : "Build custom timed exams by topic, year, and negative marking with full analysis.",
      route: MOCK_ROUTE,
      enableUgcnet: isCseEnrolled,
    },
    {
      id: "all-branch-ga",
      badge: "All Branches",
      text: "Every branch now shares the same General Aptitude practice bank, so you never solve a question twice.",
      route: `${PRACTICE_ROUTE}?gaBranches=cse,da,ec,ee,me,ce`,
    },
    {
      id: "ga-pillars",
      badge: "Clear Topics",
      text: "General Aptitude is grouped into clean syllabus pillars for focused topic-by-topic revision.",
      route: `${PRACTICE_ROUTE}?subjects=ga`,
    },
    {
      id: "study-tracker",
      badge: "Study Tracker",
      text: "Track syllabus completion, revisions, and exam countdowns alongside your daily practice.",
      route: TRACKER_ROUTE,
    },
  ];
}

export const MARQUEE_UPDATES = getMarqueeUpdates({ isCseEnrolled: true });

/**
 * HomeMarquee — a clean, accessible announcement strip shown directly below the
 * header on the home page, highlighting recent additions and direct quick actions.
 */
export default function HomeMarquee() {
  const navigate = useNavigate();
  const [isPaused, setIsPaused] = useState(false);
  const [isCseEnrolled, setIsCseEnrolled] = useState(resolveIsCseEnrolled);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncBranchEnrollment = () => {
      setIsCseEnrolled(resolveIsCseEnrolled());
    };
    window.addEventListener(BRANCH_PREFERENCE_EVENT, syncBranchEnrollment);
    window.addEventListener("storage", syncBranchEnrollment);
    return () => {
      window.removeEventListener(BRANCH_PREFERENCE_EVENT, syncBranchEnrollment);
      window.removeEventListener("storage", syncBranchEnrollment);
    };
  }, []);

  const updates = useMemo(
    () => getMarqueeUpdates({ isCseEnrolled }),
    [isCseEnrolled],
  );

  const handleItemClick = useCallback(
    (item) => {
      if (item?.enableUgcnet) {
        writeUgcnetEnabled(true);
      }
      navigate(item?.route || PROFILE_ROUTE);
    },
    [navigate],
  );

  const handleProfileClick = useCallback(() => {
    navigate(PROFILE_ROUTE);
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
      aria-label="Platform updates and announcements"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Left fixed label */}
      <span className="home-marquee-label" aria-hidden="true">
        <FiZap className="home-marquee-icon" aria-hidden="true" />
        <span className="home-marquee-label-text">
          <span className="home-marquee-label-full">WHAT'S NEW</span>
          <span className="home-marquee-label-short">NEW</span>
        </span>
      </span>

      {/* Scrolling track */}
      <div className="home-marquee-overflow">
        <ul className="home-marquee-track" role="list">
          {items.map((item, index) => {
            const isDuplicate = index >= updates.length;
            return (
              /* eslint-disable-next-line react/no-array-index-key */
              <li
                key={`${item.id}-${index}`}
                className={`home-marquee-item ${isDuplicate ? "home-marquee-item--duplicate" : ""}`}
                aria-hidden={isDuplicate ? "true" : undefined}
              >
                <button
                  type="button"
                  className={`home-marquee-chip ${item.isNew ? "home-marquee-chip--highlight" : ""}`}
                  tabIndex={isDuplicate ? -1 : 0}
                  aria-label={`${item.badge}: ${item.text}`}
                  onClick={() => handleItemClick(item)}
                >
                  <span className="home-marquee-chip-badge">{item.badge}</span>
                  <span className="home-marquee-chip-text">{item.text}</span>
                  <FiArrowRight className="home-marquee-chip-arrow" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Right CTA — fixed Profile button */}
      <button
        type="button"
        className="home-marquee-cta"
        onClick={handleProfileClick}
        aria-label="Open Profile and Disciplines"
      >
        <FiUser className="text-xs shrink-0" aria-hidden="true" />
        <span className="home-marquee-cta-label">
          <span className="home-marquee-cta-text-full">Profile</span>
          <span className="home-marquee-cta-text-short">Profile</span>
        </span>
        <FiArrowRight className="home-marquee-cta-arrow" aria-hidden="true" />
      </button>
    </div>
  );
}
