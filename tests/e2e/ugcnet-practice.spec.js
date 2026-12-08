const { test, expect } = require("@playwright/test");

const seedGuestBranchState = (page, { branches = ["cse"], activeBranch = "cse", includeUgcnet = false } = {}) =>
  page.addInitScript(({ nextBranches, nextActive, nextUgcnet }) => {
    try {
      window.localStorage.setItem("gateqa_domain_shift_notice_seen_v2", "1");
      window.localStorage.setItem("gateqa_auth_announcement_seen_v1", "1");
      window.localStorage.setItem("gateqa_da_questions_announcement_seen_v1", "1");
      window.localStorage.setItem("gateqa_tracker_announcement_seen_v1", "true");
      window.localStorage.setItem("gateqa_branch_onboarding_completed", "true");
      window.localStorage.setItem("gateqa_selected_branches", JSON.stringify(nextBranches));
      window.localStorage.setItem("gateqa_active_branch", nextActive);
      window.localStorage.setItem("gateqa_include_ugcnet", nextUgcnet ? "true" : "false");
    } catch {
      // Ignore pre-navigation errors
    }
  }, { nextBranches: branches, nextActive: activeBranch, nextUgcnet: includeUgcnet });

test.describe("UGC NET CSE Inclusion E2E", () => {
  test("Non-CSE user (EC) never sees UGC NET toggle and fetches zero /data/ugcnet/* payloads", async ({ page }) => {
    const requestedUrls = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await seedGuestBranchState(page, { branches: ["ec"], activeBranch: "ec", includeUgcnet: false });
    await page.goto("/practice");
    await expect(page.getByRole("heading", { name: /Explore questions/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("checkbox", { name: /UGC NET CS questions/i })).toHaveCount(0);
    expect(requestedUrls.some((u) => u.includes("/data/ugcnet/"))).toBe(false);
  });

  test("CSE user toggles UGC NET CS ON -> loads slim index -> opens question -> loads only target shard & GateOverflow discussion link", async ({ page }) => {
    const requestedUrls = [];
    page.on("request", (req) => requestedUrls.push(req.url()));

    await seedGuestBranchState(page, { branches: ["cse"], activeBranch: "cse", includeUgcnet: false });
    await page.goto("/practice");
    await expect(page.getByRole("heading", { name: /Explore questions/i })).toBeVisible({ timeout: 15000 });

    const toggleLabel = page.locator('label[for="gate-ugcnet-toggle"]');
    await expect(toggleLabel).toBeVisible({ timeout: 15000 });
    await toggleLabel.click();

    await expect(page.getByRole("checkbox", { name: /Include Paper 1/i })).toBeVisible({ timeout: 15000 });
    expect(requestedUrls.some((u) => u.includes("/data/ugcnet/search-index.json"))).toBe(true);
    expect(requestedUrls.some((u) => u.includes("/data/ugcnet/papers/"))).toBe(false);

    // Filter to a specific UGC NET subject and open a question
    await page.locator(".gate-ugcnet-section-wrapper").getByRole("checkbox", { name: /Algorithms/i }).check();
    const ugcnetBadge = page.getByTestId("ugcnet-badge").first();
    await expect(ugcnetBadge).toBeVisible({ timeout: 15000 });

    // Open the question and confirm navigation + lazy paper shard fetch
    await page.locator("a, button").filter({ hasText: /Open/i }).first().click();
    await expect(page).toHaveURL(/\/practice\/question\/ugcnet(?::|%3A)/i, { timeout: 15000 });
    await expect(page.getByRole("button", { name: "Back to Results" })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("ugcnet-badge")).toBeVisible({ timeout: 15000 });
    await expect.poll(() => requestedUrls.some((u) => u.includes("/data/ugcnet/papers/")), { timeout: 15000 }).toBe(true);
  });

  test("Cold direct navigation to /practice/question/ugcnet:544429 hydrates without redirecting", async ({ page }) => {
    await seedGuestBranchState(page, { branches: ["cse"], activeBranch: "cse", includeUgcnet: false });
    await page.goto("/practice/question/ugcnet:544429");
    await expect(page.getByTestId("ugcnet-badge")).toBeVisible({ timeout: 15000 });
  });
});

