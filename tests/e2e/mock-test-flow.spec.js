const { test, expect } = require("@playwright/test");

const APP_BASE = "";
const appPath = (route = "/") => `${APP_BASE}${route}`;

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem("gateqa_domain_shift_notice_seen_v2", "1");
      window.localStorage.setItem("gateqa_auth_announcement_seen_v1", "1");
      window.localStorage.setItem("gateqa_da_questions_announcement_seen_v1", "1");
      window.localStorage.setItem("gateqa_tracker_announcement_seen_v1", "true");
      window.localStorage.setItem("gateqa_branch_onboarding_completed", "true");
      window.localStorage.setItem("gateqa_selected_branches", JSON.stringify(["cse"]));
      window.localStorage.setItem("gateqa_active_branch", "cse");
    } catch {
      // Ignore if called on about:blank or cross-origin before navigation
    }
  });
});

async function openMockPortal(page) {
  await page.goto(appPath("/"));
  await expect(page.getByRole("button", { name: /Mock Test/i })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: /Mock Test/i }).click();
  await expect(page).toHaveURL(/\/mock\?stage=setup/, { timeout: 15000 });
}

async function continueToFullMockSetup(page) {
  await openMockPortal(page);
  await expect(page.getByTestId("mock-portal-option-paper_mode")).toBeVisible({ timeout: 15000 });
  await page.getByTestId("mock-portal-continue").click();
  await expect(page.getByRole("heading", { name: /mock test setup/i })).toBeVisible({
    timeout: 15000,
  });
}

test("mock card is visible on the landing page", async ({ page }) => {
  await page.goto(appPath("/"));
  await expect(page.getByRole("button", { name: /Mock Test/i })).toBeVisible({
    timeout: 15000,
  });
});

test("insights entry is visible on the landing page", async ({ page }) => {
  await page.goto(appPath("/"));
  await expect(page.getByRole("button", { name: /Performance Insights/i })).toBeVisible({
    timeout: 15000,
  });
});

test("mock portal route loads from the landing CTA", async ({ page }) => {
  await openMockPortal(page);
  // "Past Paper" card is one of the 3 mode options rendered in MockTestPortal
  await expect(page.getByText("Past Paper").first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("mock-portal-continue")).toBeVisible({ timeout: 15000 });
});

test("continuing from the mock portal opens the setup screen", async ({ page }) => {
  await continueToFullMockSetup(page);
  await expect(page.getByRole("button", { name: /start mock/i })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText(/Past Paper/i).first()).toBeVisible({ timeout: 15000 });
});

test("starting a full mock shows the exam shell", async ({ page }) => {
  await continueToFullMockSetup(page);

  const startButton = page.getByRole("button", { name: /start mock/i });
  await expect(startButton).toBeEnabled({ timeout: 15000 });
  await startButton.click();

  await expect(page).toHaveURL(/\/mock\?stage=exam/, { timeout: 30000 });
  await expect(page.getByTestId("mock-timer-value")).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("button", { name: /instructions/i })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole("button", { name: /save & next/i })).toBeVisible({
    timeout: 15000,
  });
});

test("insights page loads from the landing CTA", async ({ page }) => {
  await page.goto(appPath("/"));
  await expect(page.getByRole("button", { name: /Performance Insights/i })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: /Performance Insights/i }).click();

  await expect(page).toHaveURL(/\/insights/, { timeout: 15000 });
  await expect(page.getByText("Insights").first()).toBeVisible({
    timeout: 15000,
  });
});

test("custom builder flow: submit shows outcome breakdown, home persists latest mock card, and supports exam review and practice missed", async ({ page }) => {
  await openMockPortal(page);
  await page.getByTestId("mock-portal-option-custom").click();
  await page.getByTestId("mock-portal-continue").click();

  await expect(page.getByRole("heading", { name: /mock test setup/i })).toBeVisible({ timeout: 15000 });

  // Verify Special Aptitude is disabled by default while General Aptitude is checked
  await expect(page.getByTestId("mock-toggle-special-aptitude")).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "General Aptitude" })).toBeChecked();

  const countInput = page.locator('input[type="number"][max="65"]');
  await countInput.fill("3");
  await countInput.blur();

  const startButton = page.getByRole("button", { name: /start mock/i });
  await expect(startButton).toBeEnabled({ timeout: 15000 });
  await startButton.click();

  await expect(page).toHaveURL(/\/mock\?stage=exam/, { timeout: 30000 });
  await expect(page.getByTestId("mock-submit-button")).toBeVisible({ timeout: 15000 });

  await page.getByTestId("mock-submit-button").click();
  await page.locator(".mocktest-submit-modal").getByRole("button", { name: /^Submit$/ }).click();

  // Inline outcome breakdown & Solved reassurance render immediately on Results (collapsed by default)
  await expect(page.getByTestId("mock-outcome-breakdown")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("mock-solved-reassurance")).toBeVisible();
  await expect(page.getByTestId("outcome-tab-unanswered")).toBeHidden();
  await page.getByRole("button", { name: "Expand Question-by-Question Review" }).click();
  await expect(page.getByTestId("outcome-tab-unanswered")).toBeVisible();

  await page.getByRole("button", { name: /return to dashboard/i }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15000 });

  // Home page displays Latest Mock Test Analysis card with History + Practice Missed
  await expect(page.getByTestId("home-latest-mock-card")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("home-latest-mock-practice-missed")).toBeVisible();

  // Full Analysis navigates to Insights -> Mock History with Review in Exam View
  await page.getByTestId("home-latest-mock-analysis").click();
  await expect(page).toHaveURL(/\/insights\?tab=mock-history/, { timeout: 15000 });

  const reviewExamBtn = page.locator('[data-testid^="history-review-exam-"]').first();
  await expect(reviewExamBtn).toBeVisible({ timeout: 15000 });
  await reviewExamBtn.click();
  await expect(page).toHaveURL(/\/mock\?stage=review/, { timeout: 15000 });
  await expect(page.getByTestId("mock-timer-value")).toBeVisible({ timeout: 15000 });

  // Return Home and verify Practice Missed launches /practice/question/:uid
  await page.goto(appPath("/"));
  await expect(page.getByTestId("home-latest-mock-practice-missed")).toBeVisible({ timeout: 15000 });
  await page.getByTestId("home-latest-mock-practice-missed").click();
  await expect(page).toHaveURL(/\/practice\/question\//, { timeout: 15000 });
});
