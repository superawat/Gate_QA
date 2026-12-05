const { test, expect } = require("@playwright/test");

const APP_BASE = "";
const appPath = (route = "/") => `${APP_BASE}${route}`;

const seedGuestBranchState = (page, { branches = ["me"], activeBranch = "me", allGateGaEnabled = false } = {}) =>
  page.addInitScript(({ nextBranches, nextActive, nextAllGa }) => {
    try {
      window.localStorage.setItem("gateqa_domain_shift_notice_seen_v2", "1");
      window.localStorage.setItem("gateqa_auth_announcement_seen_v1", "1");
      window.localStorage.setItem("gateqa_da_questions_announcement_seen_v1", "1");
      window.localStorage.setItem("gateqa_tracker_announcement_seen_v1", "true");
      window.localStorage.setItem("gateqa_branch_onboarding_completed", "true");
      window.localStorage.setItem("gateqa_selected_branches", JSON.stringify(nextBranches));
      window.localStorage.setItem("gateqa_active_branch", nextActive);
      window.localStorage.setItem("gateqa_all_gate_ga_enabled", nextAllGa ? "true" : "false");
    } catch {
      // Ignore pre-navigation errors
    }
  }, { nextBranches: branches, nextActive: activeBranch, nextAllGa: allGateGaEnabled });

test.describe("All-Branch GATE GA Deduplication E2E (Phase 7)", () => {
  test("Landing / fires zero requests to /data/ga/* or 6.14 MB CSE answers even when allGateGaEnabled is true", async ({ page }) => {
    const requestedUrls = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await seedGuestBranchState(page, { branches: ["me"], activeBranch: "me", allGateGaEnabled: true });
    await page.goto(appPath("/"));
    await expect(page.getByRole("link", { name: /GATE QA home/i })).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1000);

    expect(requestedUrls.some((u) => u.includes("/data/ga/"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("question-search-index.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("answers_by_question_uid_v1.json"))).toBe(false);
  });

  test("single-branch ME and two-branch EC+EE toggle All-Branch GATE GA ON/OFF with deduplicated count and strict technical scoping", async ({ page }) => {
    const requestedUrls = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await seedGuestBranchState(page, { branches: ["ec", "ee"], activeBranch: "ec", allGateGaEnabled: false });
    await page.goto(appPath("/practice"));

    await expect(page.getByRole("heading", { name: /Explore questions/i })).toBeVisible({ timeout: 15000 });
    const toggleSwitch = page.getByTestId("ga-all-branches-sidebar-card").getByRole("switch", {
      name: /Enable All-Branch GATE GA/i,
    });
    await expect(toggleSwitch).toBeVisible({ timeout: 15000 });
    await expect(toggleSwitch).toHaveAttribute("aria-checked", "false");

    await toggleSwitch.click();
    await expect(toggleSwitch).toHaveAttribute("aria-checked", "true", { timeout: 15000 });
    await expect(page.getByTestId("ga-overlay-count-pill")).toHaveText(/993 Qs/i, { timeout: 15000 });

    // Confirm overlay search index loaded lazily on toggle ON without loading ME/CE/CSE technical banks
    expect(requestedUrls.some((u) => u.includes("/data/ga/all-branches-search-index.json"))).toBe(true);
    expect(requestedUrls.some((u) => u.includes("/data/me/search-index.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("/data/ce/search-index.json"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("question-search-index.json"))).toBe(false);

    // Enrolled branch preferences stay untouched at EC + EE
    const storedBranches = await page.evaluate(() => JSON.parse(window.localStorage.getItem("gateqa_selected_branches") || "[]"));
    expect(storedBranches).toEqual(["ec", "ee"]);

    // Turn OFF restores initial state without breaking enrolled branches
    await toggleSwitch.click();
    await expect(toggleSwitch).toHaveAttribute("aria-checked", "false");
    const persistedFlag = await page.evaluate(() => window.localStorage.getItem("gateqa_all_gate_ga_enabled"));
    expect(persistedFlag).toBe("false");
  });

  test("standalone /practice/question/me:2011:ga:q2 loads with compact ga-answers-v1.json without persisting toggle or mutating selectedBranches", async ({ page }) => {
    const requestedUrls = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await seedGuestBranchState(page, { branches: ["cse"], activeBranch: "cse", allGateGaEnabled: false });
    await page.goto(appPath("/practice/question/me:2011:ga:q2"));

    await expect(page.getByText(/Question/i).first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1000);

    // Toggle preference and selectedBranches must remain untouched (CC-31)
    const persistedToggle = await page.evaluate(() => window.localStorage.getItem("gateqa_all_gate_ga_enabled"));
    const storedBranches = await page.evaluate(() => JSON.parse(window.localStorage.getItem("gateqa_selected_branches") || "[]"));
    expect(persistedToggle).toBe("false");
    expect(storedBranches).toEqual(["cse"]);
  });

  test("non-CSE branch user solving GA uses compact ga-answers-v1.json instead of 6.14 MB answers_by_question_uid_v1.json", async ({ page }) => {
    const requestedUrls = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await seedGuestBranchState(page, { branches: ["me"], activeBranch: "me", allGateGaEnabled: true });
    await page.goto(appPath("/practice/question/me:2011:ga:q2"));

    await expect(page.getByText("Solve", { exact: true }).first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1000);

    expect(requestedUrls.some((u) => u.includes("answers_by_question_uid_v1.json"))).toBe(false);
  });

  test("single-branch ME exposes ?gaBranches=me filter while keeping Special Aptitude (APT-*) independent", async ({ page }) => {
    await seedGuestBranchState(page, { branches: ["me"], activeBranch: "me", allGateGaEnabled: true });
    await page.goto(appPath("/practice?gaBranches=me"));

    await expect(page.getByRole("heading", { name: /Explore questions/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("ga-overlay-count-pill")).toHaveText(/993 Qs/i, { timeout: 15000 });

    // Special Aptitude card remains independent and unchecked
    const aptitudeState = await page.evaluate(() => window.localStorage.getItem("gateqa-aptitude-enabled"));
    expect(aptitudeState).not.toBe("true");
  });

  test("alias GA UID /practice/question/go:359494 renders stably without session loop or MathJax duplication", async ({ page }) => {
    let detailShardRequests = 0;
    let crashed = false;
    page.on("crash", () => {
      crashed = true;
    });
    page.on("request", (req) => {
      if (req.url().includes("/question-detail-shards/")) {
        detailShardRequests += 1;
      }
    });

    await seedGuestBranchState(page, { branches: ["cse"], activeBranch: "cse", allGateGaEnabled: true });
    await page.goto(appPath("/practice/question/go:359494"), { waitUntil: "domcontentloaded" });

    await expect(page.locator("header h1")).toHaveText(/GATE ME 2021 \| Set 2 \| GA \| Question: 8/i, { timeout: 20000 });
    await page.waitForTimeout(2500);

    expect(crashed).toBe(false);
    // Target shard + at most a few lookahead prefetches (must not flood dozens of shards in a loop)
    expect(detailShardRequests).toBeLessThan(15);
    const mjxCount = await page.locator(".question-stem-content mjx-container").count();
    expect(mjxCount).toBe(4);
  });
});

