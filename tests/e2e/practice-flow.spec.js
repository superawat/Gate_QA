const { test, expect } = require("@playwright/test");
const { getSampleAptitudeQuestion, getSampleQuestion } = require("./helpers");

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

async function waitForPracticeList(page) {
  await expect(
    page.getByRole("heading", { name: /Explore questions/i })
  ).toBeVisible({ timeout: 15000 });
  await expect(
    page.locator(".practice-question-row").first()
  ).toBeVisible({ timeout: 15000 });
}

test("landing page loads without runtime errors", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message || String(error));
  });

  await page.goto(appPath("/"));
  await expect(page.getByRole("link", { name: /GATE QA home/i })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("random practice opens a solve route", async ({ page }) => {
  await page.goto(appPath("/"));
  await expect(page.getByRole("button", { name: /Practice.*fresh/i })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: /Practice.*fresh/i }).click();
  await expect(page).toHaveURL(/\/practice\/question\/.+/, { timeout: 15000 });
  await expect(page.getByText("Solve", { exact: true }).first()).toBeVisible({ timeout: 15000 });
});

test("subject filter updates result context", async ({ page }) => {
  await page.goto(appPath("/practice"));
  await waitForPracticeList(page);

  const subjectCheckbox = page.getByRole("checkbox", { name: "Algorithms", exact: true });
  await expect(subjectCheckbox).toBeVisible({ timeout: 15000 });
  await subjectCheckbox.check();

  await expect(page).toHaveURL(/subjects=algorithms/);
  await expect(subjectCheckbox).toBeChecked({ timeout: 8000 });
});

test("year filter deduplicates CSE rows, ticks selected checkbox, and preserves tick after reload", async ({ page }) => {
  await page.goto(appPath("/practice"));
  await waitForPracticeList(page);

  const cseYearCheckbox = page.getByTestId("year-filter-cse:2026:set-2");
  await expect(cseYearCheckbox).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("year-filter-2026-s2")).toHaveCount(0);
  await expect(cseYearCheckbox).not.toBeChecked();

  await cseYearCheckbox.click();
  await expect(cseYearCheckbox).toBeChecked({ timeout: 8000 });
  await expect(page).toHaveURL(/years=2026-s2/);

  await page.reload();
  await waitForPracticeList(page);
  await expect(page.getByTestId("year-filter-cse:2026:set-2")).toBeChecked({ timeout: 15000 });

  await page.getByTestId("year-filter-cse:2026:set-2").click();
  await expect(page.getByTestId("year-filter-cse:2026:set-2")).not.toBeChecked({ timeout: 8000 });
});

test("search input filters and can be cleared", async ({ page }) => {
  await page.goto(appPath("/practice"));
  await waitForPracticeList(page);
  const searchInput = page.getByLabel(/Search questions/i).first();
  await expect(searchInput).toBeVisible({ timeout: 15000 });
  await searchInput.fill("zzzz-no-match-token");

  await expect(page.getByText(/No questions match these filters/i)).toBeVisible({ timeout: 15000 });
  await searchInput.fill("");
  await waitForPracticeList(page);
});

test("deep-link question route opens the requested uid", async ({ page }) => {
  const sampleQuestion = getSampleQuestion();
  const encodedUid = encodeURIComponent(sampleQuestion.question_uid);

  await page.goto(appPath(`/practice/question/${encodedUid}`));
  await expect(page).toHaveURL(new RegExp(`/practice/question/${encodedUid}`));
  await expect(page.getByText("Question not found.")).toHaveCount(0);
});

test("aptitude toggle injects standalone subjects into the unified practice filters", async ({ page }) => {
  const aptitudeQuestion = getSampleAptitudeQuestion();
  await page.goto(appPath("/practice"));
  await waitForPracticeList(page);

  const toggle = page.getByRole("switch", { name: /Enable Special Aptitude Practice/i });
  await expect(toggle).toBeVisible({ timeout: 15000 });
  await toggle.click();

  await expect(page.getByRole("checkbox", { name: "English", exact: true })).toBeVisible({ timeout: 15000 });

  await page.getByLabel(/Search questions/i).fill(aptitudeQuestion.uid);
  await expect(page.getByText(/No questions match these filters/i)).toHaveCount(0);
  await expect(page.getByText(/SSC|CGL|CHSL|MTS|CPO|Tier|Staff Selection/i)).toHaveCount(0);
});

test("APT direct links automatically enable the unified aptitude toggle", async ({ page }) => {
  const aptitudeQuestion = getSampleAptitudeQuestion();
  const encodedUid = encodeURIComponent(aptitudeQuestion.uid);

  // Navigating to an APT direct link should automatically enable Aptitude mode rather than redirecting
  await page.goto(appPath(`/practice/question/${encodedUid}`));
  await expect(page).toHaveURL(new RegExp(`/practice/question/${encodedUid}`));
  await expect(page.getByRole("button", { name: /Back to Results/i })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("Question not found.")).toHaveCount(0);

  // Verify that the preference is successfully persisted in localStorage
  const localStorageEnabled = await page.evaluate(() => {
    return localStorage.getItem("gateqa-aptitude-enabled");
  });
  expect(localStorageEnabled).toBe("true");
});

test("share button copies a deep-link URL", async ({ context, page }) => {
  const sampleQuestion = getSampleQuestion();
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  } catch {
    // Permission grant optional on headless/mock environments
  }

  await page.goto(appPath(`/practice/question/${encodeURIComponent(sampleQuestion.question_uid)}`));
  await page.getByRole("button", { name: /Copy question link/i }).click();
  await expect(page.getByText("Link copied!")).toBeVisible();

  const copiedText = await page.evaluate(async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
      return "";
    }
    try {
      return await navigator.clipboard.readText();
    } catch {
      return "";
    }
  });

  if (copiedText) {
    expect(copiedText).toContain("/practice/question/");
    expect(copiedText).toContain(encodeURIComponent(sampleQuestion.question_uid));
    expect(copiedText).not.toContain("?question=");
  }
});

test("self-hosted MathJax typesets math under CSP with zero cdnjs requests or violations", async ({ page }) => {
  const cspViolations = [];
  const cdnjsRequests = [];
  const localMathjaxRequests = [];

  await page.addInitScript(() => {
    window.__gateqaCspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__gateqaCspViolations.push({
        violatedDirective: event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });
  });

  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("cdnjs.cloudflare.com")) {
      cdnjsRequests.push(url);
    }
    if (url.includes("/mathjax/")) {
      localMathjaxRequests.push(url);
    }
  });

  page.on("console", (msg) => {
    if (msg.type() === "error" && /content security policy/i.test(msg.text())) {
      cspViolations.push(msg.text());
    }
  });

  await page.goto(appPath("/practice/question/go%3A527"));
  await expect(page.locator("mjx-container").first()).toBeVisible({ timeout: 15000 });

  const domViolations = await page.evaluate(() => window.__gateqaCspViolations || []);
  expect(domViolations).toEqual([]);
  expect(cspViolations).toEqual([]);
  expect(cdnjsRequests).toEqual([]);
  expect(localMathjaxRequests.some((url) => url.endsWith("/mathjax/tex-mml-chtml.js"))).toBe(true);
});

test("SPA redirect normalizes ?//evil.com without throwing SecurityError", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message || String(error));
  });

  await page.goto(appPath("/?//evil.com"));
  await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  await expect(page.getByRole("link", { name: /GATE QA home/i })).toBeVisible();

  await page.goto(appPath("/?//practice&subjects=algorithms"));
  await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/practice\?subjects=algorithms$/);
  await waitForPracticeList(page);

  expect(pageErrors).toEqual([]);
});
