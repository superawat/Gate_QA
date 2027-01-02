---
name: anti-slop-ui
description: Mandatory GateQA UI design restraint and de-slop workflow for writing new UI, editing existing components/styles, or auditing and refactoring pages to remove AI slop (gratuitous gradients, glowing borders, border beams, excessive glassmorphism, bouncy hover-lifts, card-in-card clutter, raw hex drift, emoji chrome, marketing copy fluff, and mobile viewport bugs). Always load alongside baseline-ui and better-typography before modifying any JSX, TSX, or CSS UI code.
---

# GateQA Anti-Slop UI Skill

Use this skill in **two modes**:
1. **Authoring mode:** Whenever creating or modifying UI components, pages, layouts, modals, tables, charts, or CSS in `src/`.
2. **De-slop / Audit mode:** Whenever reviewing or improving existing screens to remove generic AI-generated visual clutter while preserving GateQA's usability, high density, dark/light theme parity, and tests.

Companion skills (load together when doing UI work):
- `baseline-ui`: information density, `100dvh`, safe-area insets, accessibility primitives, motion limits. *(Override note: GateQA does **not** install `clsx` / `tailwind-merge` / `cn()` — see Section 2.)*
- `better-typography`: type scale, line-height, 60–75ch measure, `tabular-nums`, `16px` mobile inputs, punctuation.

**Precedence when instructions conflict:**
- This skill is the visual-style source of truth for GateQA UI. It **supersedes conflicting legacy visual notes** in `.llm-memory/domain/ui.md`, old changelog entries, and companion skills (for example legacy DEC-176 glow/gradient Home cards or `baseline-ui`'s `cn()` requirement).
- Functional contracts, routes, storage/sync schemas, `question_uid`, `data-testid`, accessibility contracts, and the frozen TCS iON exam shell remain governed by `AGENTS.md` and must never be broken for a visual cleanup.
- If an existing visual pattern is unclear, keep behavior intact and report it as a follow-up rather than refactoring broadly.

---

## 1. Visual Philosophy (GateQA Identity)

GateQA is a **calm, dense, high-signal engineering study workstation** — not a SaaS marketing page, crypto dashboard, or neon AI demo.

- **Editorial headings, crisp utilitarian body:** `DM Serif Display` (`--font-display`) strictly for brand headers and top-level editorial titles; `Inter` (`--font-sans`) for UI chrome, question stems, options, math, and tables.
- **Flat, border-first hierarchy:** Separate regions with whitespace, hairline `1px solid var(--color-border)` dividers, and tonal surfaces (`--color-bg` → `--color-surface` → `--color-surface-muted`) rather than stacked shadows, blurs, or nested bordered cards.
- **One dominant accent per view:** `--color-primary` (`#0369a1` light / `#0284c7` dark). Reserve `--color-accent`, `--color-success-*`, `--color-warning-*`, `--color-danger-*`, `--color-info-*`, and `--color-purple-*` for real semantic meaning (verdicts, difficulty, streak freeze, DA/branch tags, charts).
- **Show real study data, not ornament:** Keep marks, question type, accuracy, progress, and keyboard actions visible without decorative wrappers or redundant filler copy.

---

## 2. Hard Stack Rules (Do Not Hallucinate)

1. **No `cn()` helper:** `package.json` does **not** include `clsx` or `tailwind-merge`. Never write `import { cn } from "@/lib/utils"`. Combine conditional classes with `[base, cond && "active"].filter(Boolean).join(" ")` or clean template literals.
2. **Tailwind CSS v3.3.2:** `darkMode: ["class", '[data-theme="dark"]']`. Prefer CSS variables over duplicating `dark:*` palette overrides.
3. **Theme tokens in `src/index.css` are authoritative:**
   - Surfaces & borders: `--color-bg`, `--color-surface`, `--color-surface-muted`, `--color-border`
   - Text: `--color-text`, `--color-text-muted`
   - Brand & accent: `--color-primary`, `--color-primary-hover`, `--color-primary-soft`, `--color-primary-soft-hover`, `--color-primary-text`, `--color-primary-border`, `--color-accent`, `--color-accent-soft`
   - Semantic triples (`-soft`, `-text`, `-border`): `--color-success-*`, `--color-warning-*`, `--color-danger-*`, `--color-info-*`, `--color-neutral-*`, `--color-purple-*`
   - Typography & shape: `--font-display`, `--font-sans`, `--radius-card` (`14px`), `--shadow-card`, `--shadow-soft`
   - Charts: `--chart-grid`, `--chart-tick`, `--chart-tick-secondary`, `--chart-cursor`, `--chart-tooltip-*`, `--chart-ring-track`, `--chart-series-*`, `--chart-accuracy-*`
   - **Token class idiom:** GateQA uses Tailwind's explicit-color form — `bg-[color:var(--color-surface)]`, `text-[color:var(--color-text-muted)]`, `border-[color:var(--color-border)]`, `rounded-[var(--radius-card)]`, `shadow-[var(--shadow-card)]`. Do not use bare `bg-[var(--color-surface)]` or duplicate palette hexes.
4. **Icons:** Use `react-icons` (`Fi`, `Fa`). Never use raw Unicode emojis as UI action icons, badges, headings, or navigation labels.
5. **No unrequested commits or new UI libraries:** Don't add packages (`lucide-react`, `clsx`, component kits) just to style a view. `framer-motion` is installed but not the default; prefer CSS transitions unless motion is genuinely required.
6. **Icons inside controls:** Decorative icons get `aria-hidden="true"`; icon-only buttons need both `aria-label` and `title`.

---

## 3. Protected Exceptions (Do Not "De-Slop")

Before removing any style, verify it is **not** one of these intentional GateQA invariants:

- **Active Mock Test Exam Shell (1:1 TCS iON Replica):** Exam-stage surfaces (`MockTestShell.jsx` exam stage, `MockTestHeader.jsx`, `MockTestActionBar.jsx`, `MockTestQuestion.jsx`, `QuestionPalette.jsx`, `MockTest.css`) are intentionally frozen to mirror TCS iON (forced light mode, official 5-state palette colors, ≥1024px desktop layout). *(Pre-exam `MockTestPortal.jsx`, `MockTestSetup.jsx`, and `MockTestResults.jsx` may be cleaned up when tests and layout parity stay intact.)*
- **Scientific Calculator:** `calculator/calculator.html` keeps official exam layout parity (forced light during mock exams, dark mode synced via `postMessage` during practice).
- **Solve Action Bar & In-Card Discussion Link:** Keep `AnswerPanel.jsx` bottom bar order strictly `[Submit Answer] [Tray] | [Detailed Solution] [Ask AI] [Previous] [Next]`, with the GateOverflow Discussion link inside `DetailedSolutionView.jsx` card header only.
- **Data-Meaningful Color Scales:**
  - Activity Heatmap intensity ramp, Streak amber ring, and Freeze ice-cyan cells (meaningful state encoding — keep readable, tone down excess glow if asked).
  - Tracker 4-stage progressive ratio palette (Yellow / Orange / Pink / Green).
  - Multi-branch discipline badges (`CSE`, `DA`, `EC`, `EE`, `ME`, `CE`) and question type/verdict pills (`MCQ`, `MSQ`, `NAT`, `MTA`).
- **Functional / Brand Motion:**
  - Theme switch View Transition (`::view-transition-old/new(root)` clipPath).
  - Static splash & `LoadingState` brand loader (`gateqa_loader_*.webp`).
  - `HomeMarquee.jsx` calm scroll (already has `prefers-reduced-motion` fallback).

---

## 4. AI Slop Catalog (Ban → Replace)

| AI Slop Pattern | Why It Hurts | GateQA Replacement |
| :--- | :--- | :--- |
| **Gratuitous gradients** (`bg-gradient-to-*`, radial spotlight overlays, gradient text, multi-color hero cards) | Generic AI template look; lowers contrast and dark-mode parity | Solid `bg-[color:var(--color-surface)]` or `bg-[color:var(--color-surface-muted)]` with `border border-[color:var(--color-border)]`. Use subtle tonal tint (`bg-[color:var(--color-primary-soft)]`) for a single focal item at most. |
| **Neon glows, border beams, idle breathing pulses** (`BorderBeam`, `tracker-glow-breathe`, `box-shadow: 0 0 12px ...`, `animate-bounce`/`ping` on static chrome) | Visual noise, steals focus while studying, fails reduced-motion expectations | Static `1px` border (`border-[color:var(--color-border)]` or `border-[color:var(--color-primary-border)]`). Reserve `animate-pulse` strictly for active loading skeletons, and wrap any decorative motion in `@media (prefers-reduced-motion: reduce)`. |
| **Gratuitous glassmorphism** (`backdrop-blur-*` on normal cards, pseudo-element glossy `::before` bevel masks, `::after` hover spotlights) | Muddy text over busy backgrounds, extra compositing cost, inconsistent dark mode | Opaque `bg-[color:var(--color-surface)]`. Allow subtle blur **only** on modal scrims or sticky translucent bars over scrolling content where separation aids reading. |
| **Card-in-card nesting & stacked shadows** (3+ nested bordered/rounded boxes, double drop shadows on every panel) | Wastes horizontal/vertical space, creates cluttered "box soup" | One outer container; separate inner groups with whitespace, subtle `bg-[color:var(--color-surface-muted)]` band, or hairline `border-b` / `divide-y` dividers. Reserve shadows for primary cards and elevated overlays (modals, popovers, dropdowns). |
| **Hover-lifts & bouncy transitions** (`hover:-translate-y-1`, `translateY(-4px)`, `cubic-bezier(0.34, 1.56, 0.64, 1)`, `duration-300`/`500`, `transition-all`) | Makes dense workstation controls feel twitchy and sluggish | `transition-colors duration-150` (≤ `200ms`, compositor-only `transform`/`opacity` when motion is warranted). Subtle border/background shift on hover — no floating cards. |
| **Puffy radii & empty marketing gutters** (`rounded-2xl`/`rounded-3xl` on dense panels/tables, `p-8` cards, wide empty side gutters) | Low information density, forces extra scrolling on laptops and phones | `rounded-[var(--radius-card)]` (`14px`) for primary containers, `rounded-xl` (`12px`) or `rounded-lg` (`8px`) for inner controls, `p-4 sm:p-5` padding, full useful viewport width for study/table views. |
| **Raw hex & arbitrary Tailwind drift** (`bg-[#...]`, `text-[#...]`, `dark:bg-slate-800` overriding tokens, `stroke="#0ea5e9"` in charts, ad-hoc `text-[11px]`) | Breaks light/dark consistency and creates theme drift across 50+ files | Semantic token classes (`bg-[color:var(--color-surface)]`, `text-[color:var(--color-text-muted)]`, `border-[color:var(--color-border)]`), chart tokens (`stroke="var(--chart-series-accuracy)"`), and the standard Tailwind text scale (`text-xs` floor for labels, `text-base sm:text-sm` for inputs). |
| **Stacked pills, eyebrow tags & duplicate CTAs** (decorative badge above every heading, "NEW"/"PRO"/"AI" pills everywhere, redundant buttons across header + body + card) | Dilutes real status signals like `MSQ`, `NAT`, `DA`, `Incorrect` | Zero decorative badges. One metadata pill max when actionable/factual. Keep every action in one clear location (respecting `MobileSolveActionBar` vs `AnswerPanel` split). |
| **Marketing fluff & emoji copy** ("ULTRA PREMIUM", "Supercharge your prep!", raw emojis in buttons/titles, subtitle restating the heading) | Reads synthetic and crowds tight layouts | Plain, specific, student-facing phrasing (e.g., `"Filter Questions"` not `"Smart Discovery Hub"`). Omit subtitles that merely rephrase the heading. Use `react-icons` instead of emojis. |
| **Mobile & viewport slop** (`h-screen`, `min-h-screen`, `100vh`, missing `safe-area-inset`, `<16px` inputs on iOS, `<40px` touch targets, `div` click handlers) | URL-bar jumps, iOS auto-zoom, home-indicator overlap, broken keyboard focus | `h-[100dvh]` / `min-h-[100dvh]`, `pb-[calc(...+env(safe-area-inset-bottom,0px))]`, `text-base sm:text-sm` on `<input>`/`<textarea>`/`<select>`, native `<button>`/`<a>`, visible focus ring, `aria-label` + `title` on icon-only buttons. |
| **Numeric jitter & wrapping slop** (missing `tabular-nums` on timers/scores/counts/tables, `text-balance` on long paragraphs, `select-none` on content) | Shifting columns during timers/filters, poor readability, blocked copy | `tabular-nums` on changing numbers and numeric table columns, `text-balance` on headings only, `text-pretty` on paragraphs, keep question stems/notes/solutions selectable. |
| **Dense-table sprawl** (card-per-row where a table fits, unlabeled icon-only row actions, numeric columns left-aligned, horizontal page scroll instead of contained `overflow-x-auto`) | Slows scanning and comparison of scores/accuracy across attempts or topics | Dense table rows with `divide-y` and `tabular-nums`, sticky header/identifier columns only when needed, right-aligned numeric columns, and one clear row action group. Use mobile cards only below `sm` when a table would be unreadable. |
| **Data-viz slop** (rainbow series, gradient area fills, 3D effect/pie overload, dual y-axes by habit, tooltips missing units, chart colors hardcoded in hex) | Misleads students and breaks dark mode | Recharts with `--chart-*` tokens, single-purpose lines/bars, units and full labels in tooltips, tabular summary readouts, and no gradients/glows. Ensure axes/legends use `--chart-tick` tokens. |
| **Overlay & keyboard slop** (blurred nested modals, `z-[9999]`, no Escape close/focus trap, background still scrollable, no `aria-labelledby`) | Traps keyboard users, causes scroll bleed and stacking bugs | Reuse `src/hooks/useFocusTrap.js`, `role="dialog"` or `"alertdialog"`, `aria-modal="true"`, labelled title, opaque surface with subtle scrim, existing z-index layers (`z-50` standard, reserve `z-[100]` for top-level policy modals), and lock background interaction. |
| **Dead empty states & browser dialogs** (blank box, "No data", `alert()`/`confirm()`/`prompt()` for destructive resets) | Leaves users stuck or breaks workstation feel | One clear explanation + one primary next action button. Inline errors next to the failing control. Accessible confirmation modal/dialog for destructive actions (e.g., resetting progress). |

---

## 5. Canonical GateQA Component Recipes

Use these patterns as starting points; rename/extend only when a real state requires it. Preserve existing `data-testid`, `aria-*`, and prop contracts.

### Surfaces & primary button
- **Primary panel:** `rounded-[var(--radius-card)] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] shadow-[var(--shadow-card)]` with `p-4 sm:p-5`.
- **Muted inset group:** `rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface-muted)]` or a hairline `border-b border-[color:var(--color-border)]`.
- **Primary action:** `inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[color:var(--color-primary)] px-3.5 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[color:var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-primary-border)] disabled:cursor-not-allowed disabled:opacity-50`.
- **Secondary action:** same shape with `border border-[color:var(--color-border)] bg-[color:var(--color-surface)] text-[color:var(--color-text)] hover:bg-[color:var(--color-surface-muted)]`.
- **Icon-only control:** at least `h-10 w-10` (`min-h-[40px] min-w-[40px]`), centered `react-icons` glyph, `aria-label`, `title`, and `aria-hidden="true"` on the icon. Destructive actions use the danger tokens rather than ad-hoc colors.

### Inputs & forms
- Use a real `<label htmlFor>` — never placeholder-only labels. Stack label, control, and inline error/hint.
- Control classes: `w-full rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-2 text-base sm:text-sm text-[color:var(--color-text)] placeholder:text-[color:var(--color-text-muted)] focus:border-[color:var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-primary-border)]`.
- Errors sit directly below the control with `role="alert"` (or `aria-describedby` + `aria-invalid="true"`). Keep buttons enabled until submission fails; disable only while a request is in flight.
- Checkboxes/radios keep a native input plus a visible token border/focus ring; do not remove labels or use `select-none` on explanatory copy.

### Modals, drawers & confirmations
- Call `useFocusTrap(dialogRef, isOpen, onClose)` from `src/hooks/useFocusTrap.js` (handles Escape, Tab trap, initial focus).
- Markup: scrim (`fixed inset-0` dim backdrop, subtle blur allowed only here), panel with `role="dialog"` or `"alertdialog"`, `aria-modal="true"`, `aria-labelledby="..."` (and `aria-describedby` for destructive confirmations), `max-h-[calc(100dvh-...)] overflow-y-auto`, safe-area padding on mobile.
- For destructive confirmations use the existing inline confirm-dialog pattern (see `MockHistoryPanel.jsx` delete dialog) rather than `window.confirm`. Never stack two modals with different arbitrary z-indexes.

### Tables, lists & charts
- Table wrappers use `overflow-x-auto`, rows use `divide-y divide-[color:var(--color-border)]`, numeric columns use `text-right tabular-nums`; keep header labels scannable and sortable controls as real `<button>` elements.
- Card density rule: on desktop, one outer card containing rows/dividers beats a grid of mini-cards unless each item is a distinct destination/action.
- Recharts: import chart tokens for grids, ticks, tooltips, and series; no raw hex literals, no gradient fills, no dual y-axes unless comparison truly requires two units. Format values with units in the tooltip and keep summary numbers `tabular-nums`.

### States & feedback
- **Empty:** one plain explanation + one primary next action (e.g., "Start a mock test" / "Practice questions"), optional secondary link.
- **Loading:** use `LoadingState` / `BrandLoader` for page or route loads, or compact skeleton blocks (`animate-pulse` allowed only here); avoid full-page spinners that block navigation.
- **Error:** inline alert near the failing region using `--color-danger-*` tokens with `role="alert"`; never use browser dialogs or silent failure.

---

## 6. Workflow A: Writing New or Updated UI

Before writing JSX/TSX/CSS:
1. Check existing sibling components and CSS tokens in `src/index.css` — reuse GateQA's established surface, border, button, and spacing patterns before inventing new styles.
2. Decide the **single primary action** and **single dominant accent** for the view.
3. Verify it obeys Section 3 (Protected Exceptions) and avoids every row of Section 4 (AI Slop Catalog).

While coding:
- Use semantic tokens (`*[color:var(--color-*)]`), `tabular-nums`, `100dvh`, `env(safe-area-inset-bottom, 0px)`, and `text-base sm:text-sm` on inputs.
- Keep animations ≤ `200ms`, compositor-only (`transform`, `opacity`), and guarded by `prefers-reduced-motion`.
- Avoid adding CSS to the bottom of `src/index.css` unless shared across multiple components; prefer scoped Tailwind utilities using CSS custom properties.
- Preserve `data-testid`, `aria-*`, `role`, and semantic elements already used by tests and keyboard flows.

Before finishing:
- Run the Slop Scanner (Section 8) scoped to your changed files and confirm zero **newly introduced** violations.
- Run Section 9 verification checks.

---

## 7. Workflow B: Improving Existing UI (De-Slop Audit & Refactor)

When asked to remove AI slop or polish an existing screen/component:

1. **Scope tightly:** Pick one screen, shell, or component family at a time. Never rewrite the entire app or restyle `src/index.css` blindly in one turn.
2. **Audit first (read-only):** Run `npm run qa:audit-ui-slop -- <target files/dirs>` (Section 8) and read the actual JSX/CSS rules. Check for Protected Exceptions (Section 3).
3. **Prioritize high-impact slop first:**
   - `HIGH`: unreadable contrast, broken dark/light mode, horizontal overflow at `360px`, `100vh`/`h-screen` jumps, `<16px` mobile inputs, missing `aria-label`/focus, unguarded infinite animation, browser `confirm`/`alert`.
   - `MEDIUM`: gratuitous gradients, `BorderBeam` / glow pulses, glossy `backdrop-blur` cards, nested card-in-card borders, hover-lifts / `>200ms` transitions, raw hex colors overriding tokens, tiny ad-hoc type, chart palette drift.
   - `LOW`: redundant subtitle copy, decorative eyebrow badges, minor spacing/alignment polish, `select-none` overreach.
4. **Minimal, surgical refactor:** Keep component props, data flows, routes, `question_uid`, `data-testid`, and aria contracts intact so behavior and tests don't regress. Delete dead CSS rules made obsolete by your edit (do not leave orphaned `@keyframes`).
5. **Report clearly:** Summarize changes in a compact table (`Severity | Location | Before | After | Why`) and list what was verified vs `Not verified`.

---

## 8. UI Slop Scanner

Primary command (cross-platform Node script, source of truth for patterns):

```powershell
npm run qa:audit-ui-slop -- src/components/Insights/MockHistoryPanel.jsx
npm run qa:audit-ui-slop -- src/pages/InsightsPage.jsx --limit 10
npm run qa:audit-ui-slop -- src --limit 20
npm run qa:audit-ui-slop -- src --json
npm run qa:audit-ui-slop -- src/components/Home --fail-on high
```

- `--limit <n>` caps rows printed per rule in text mode (JSON always contains all findings).
- `--fail-on high|medium|low|any` turns findings into a non-zero exit code (default `none` while the existing backlog is being burned down).
- Scans `src/**/*.{jsx,tsx,js,ts,css}`, ignoring tests (`*.test.*` / `*.spec.*`), `node_modules`, `dist`, and build artifacts.
- Protected exam-shell files (Section 3) are skipped during directory scans; naming one explicitly scans it with a `[PROTECTED EXAM SHELL]` warning.
- Rules cover: `viewport-vh`, `browser-dialog`, `small-input` (multiline-aware, allows `text-base sm:text-sm`), `gradients`, `glass-blur`, `idle-motion`, `loading-pulse`, `glow-shadow`, `hover-lift`, `slow-motion`, `puffy-radius`, `raw-hex`, `dark-override`, `tiny-text`, `low-weight`, `select-none`, `emoji-chrome`, `framer-motion`.
- Token definitions (`--color-*: #...`) in `src/index.css` are exempt from `raw-hex`; everything else should migrate to `var(--...)` tokens.
- The scanner is advisory: inspect each hit in context and verify protected exceptions before editing.

### Known Slop Backlog Snapshot (`2027-01-02` — re-scan live files before editing)
- `src/index.css`: `.home-action-card` glossy `::before`/`::after`, `backdrop-filter: blur(12px)`, `300ms` transitions, `translateY(-4px)` lift; `@keyframes tracker-glow-breathe` & `tracker-target-sway` (un-guarded pink pulse + bouncy `cubic-bezier(0.34, 1.56, 0.64, 1)`).
- `src/components/UI/BorderBeam.jsx` + `src/components/HomeSearch/HomeSearchBar.jsx` (`enableBorderBeam` orbiting cyan/blue beam).
- `src/components/Insights/MockHistoryPanel.jsx`: raw hex chart/action colors (`#0ea5e9`, `#125B9A`), `text-[9px]`/`[10px]`/`[11px]`, `transition-all`, `duration-300`, `backdrop-blur-[1px]` on modal scrim (acceptable) and dark palette overrides.
- `src/components/Filters/FilterSidebar.jsx`, `src/components/Tracker/TrackerHierarchicalTable.jsx`, `src/components/Home/StreakBanner.jsx`, `src/components/Layout/GlobalNavigationDrawer.jsx`, `src/pages/InsightsPage.jsx`, `src/components/Profile/UserProfileHub.jsx`, `src/components/MockTest/MockTestPortal.jsx` (concentrated gradients / blur / glow / hover-lift / raw hex hits).
- `src/components/MockTest/MockTestSetup.jsx:904` (`lg:max-h-[calc(100vh-255px)]` — convert to `100dvh`); small mobile input classes on setup number fields (`text-sm` or `text-xs` without `text-base` mobile base).
- Browser dialogs still present: `src/components/Layout/AppHeader.jsx:305`, `src/components/Question/QuestionNotes.jsx:147`.

---

## 9. Verification Checklist

Before declaring UI work complete:
- **Scanner:** `npm run qa:audit-ui-slop -- <changed files>` shows no newly introduced violations (or explicitly note accepted protected/exception hits).
- **Theme parity:** Check both light mode and `[data-theme="dark"]` (surfaces, borders, text, muted text, disabled states, hover states, focus rings, SVGs/charts).
- **Responsive sanity:** `360px` mobile (no horizontal overflow, `16px` inputs, `>= 40px` touch targets, `safe-area-inset-bottom`), `768px` tablet, and `1280px+` desktop.
- **Accessibility & motion:** Keyboard Tab order, visible focus indicator, `aria-label` + `title` on icon-only buttons, dialog focus trap/Escape, `prefers-reduced-motion` honored, readable contrast.
- **Automated checks:**
  ```powershell
  npx vitest run <affected-test-files>   # Or: npm run test:unit
  npm run typecheck
  ```
  Run `npm run qa:a11y:axe` when modifying shared layout shells or interactive landmarks and Playwright is configured.
- **Logs & memory:** For meaningful UI refactors or new design rules, log an entry in the active monthly files (`docs/changelog/CHANGELOG_YYYY_MM.md`, `.llm-memory/decisions/decisions_YYYY_MM.md`, `.llm-memory/progress/progress_YYYY_MM.md`) with full `YYYY-MM-DD HH:MM IST` timestamp and update `.llm-memory/domain/ui.md` if view contracts changed.
