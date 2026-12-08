#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 4 (optional, resumable): scrape the questions that
 * only exist in the PDF index (and, optionally, harvest answers for questions whose
 * official key is still `TBA`/`Q-Q`).
 *
 * gateoverflow.in HTML is behind a Cloudflare managed challenge for scripted
 * clients (plain fetch -> HTTP 403 "Just a moment..."). This script therefore uses
 * a headed, persistent Playwright profile, exactly like
 * scripts/pipeline/scrape-upvotes-browser.mjs: the operator solves the challenge
 * once by hand, cookies persist on disk, and every later page load is a normal
 * browser navigation. No automated bypass, single tab, sequential requests.
 *
 * Input : audit/ugcnet/delta-scrape-queue.json      (from 03-parse-pdf-index.py)
 *         audit/ugcnet/missing-answers.json         (with --answers-only)
 * Output: audit/ugcnet/live-scraped-questions.json  (consumed by 05-build-dataset.mjs)
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/04-scrape-delta.mjs --limit 40 --resume
 *   node scripts/ugcnet-pipeline/04-scrape-delta.mjs --answers-only --limit 60 --resume
 *
 * If the headless-launched Edge cannot settle the Turnstile widget, start Edge by hand
 * and attach instead (no automation switches at all):
 *   & "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe" `
 *       --remote-debugging-port=9222 --remote-allow-origins=* `
 *       --user-data-dir="$PWD\audit\ugcnet\.browser-profile" https://gateoverflow.in/tags?search=ugcnet
 *   node scripts/ugcnet-pipeline/04-scrape-delta.mjs --connect http://127.0.0.1:9222 --limit 40 --resume
 */

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { AUDIT_DIR, ROOT, cleanText, ensureDir, parseArgs, readJson, writeJson } from "./lib.mjs";

const QUEUE_PATH = path.join(AUDIT_DIR, "delta-scrape-queue.json");
const MISSING_PATH = path.join(AUDIT_DIR, "missing-answers.json");
const OUTPUT_PATH = path.join(AUDIT_DIR, "live-scraped-questions.json");
const PROFILE_DIR = path.join(AUDIT_DIR, ".browser-profile");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildQueue(options) {
  if (options.answersOnly) {
    const missing = readJson(MISSING_PATH, { records: [] });
    return (missing.records || []).map((record) => ({
      go_id: String(record.question_uid || "").replace("go:", ""),
      url: record.link,
      title: record.title,
      raw_key: null,
      mode: "answers",
    }));
  }
  const queue = readJson(QUEUE_PATH, { queue: [] });
  return (queue.queue || []).map((item) => ({ ...item, mode: "html" }));
}

async function waitForGateOverflow(page, timeoutMs) {
  try {
    await page.waitForSelector(".qa-q-view, .qa-main-heading, .qa-q-list", { timeout: timeoutMs, state: "attached" });
    return true;
  } catch {
    return false;
  }
}

async function isCloudflareBlocked(page) {
  try {
    const title = (await page.title()) || "";
    if (/just a moment|attention required|verify you are human/i.test(title)) return true;
    const body = await page.evaluate(() => document.body?.innerText?.slice(0, 400) || "");
    return /just a moment|verify you are human|enable javascript and cookies/i.test(body);
  } catch {
    return false;
  }
}

async function extractQuestion(page) {
  return page.evaluate(() => {
    const clean = (value) => String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    const int = (value) => {
      const parsed = Number.parseInt(clean(value).replace(/,/g, ""), 10);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    const view = document.querySelector(".qa-q-view");
    const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href") || location.href;

    let questionHtml = "";
    if (view) {
      // The question body lives in `[itemprop="text"]`; taking the whole `.qa-q-view`
      // drags along voting widgets, forms and related-question tag lists.
      const contentNode = view.querySelector('[itemprop="text"]');
      const clone = (contentNode || view).cloneNode(true);
      if (!contentNode) {
        for (const selector of [
          ".qa-q-view-who",
          ".qa-q-view-when",
          ".qa-q-view-flags",
          ".qa-q-view-buttons",
          ".qa-q-view-tags",
          ".qa-q-view-extra",
          ".qa-q-view-c-list",
          ".qa-q-view-follows",
          ".qa-q-view-answer-link",
          ".qa-q-view-waiting",
          ".qa-voting",
          ".qa-voting-container",
          "form",
          "script",
          "style",
        ]) {
          clone.querySelectorAll(selector).forEach((node) => node.remove());
        }
      }
      questionHtml = clone.innerHTML;
    }

    const heading =
      document.querySelector(".qa-main-heading h1")?.textContent ||
      document.querySelector(".qa-q-view .qa-q-view-content h2")?.textContent ||
      document.querySelector("h1")?.textContent ||
      document.title;

    // Only the post's own tag list; `.qa-tag-link` also matches related-question tags.
    const scopedTags = [
      ...document.querySelectorAll(".qa-q-view-tags .qa-tag-link"),
      ...document.querySelectorAll(".qa-q-view-extra .qa-tag-link"),
    ];
    const tagSource = scopedTags.length ? scopedTags : [...document.querySelectorAll(".qa-tag-link")];
    const tags = [...new Set(tagSource.map((node) => clean(node.textContent)).filter(Boolean))];

    // "<span>Answer:</span><button>C</button>" widget that GateOverflow renders
    // above the community answers.
    let widgetAnswer = null;
    const widgetHtml = (view || document).innerHTML || "";
    const widgetMatch = widgetHtml.match(/<span>\s*Answer:\s*<\/span>\s*<button[^>]*>([\s\S]*?)<\/button>/i);
    if (widgetMatch) {
      const token = clean(widgetMatch[1]).toUpperCase();
      if (/^[A-E]$/.test(token) || token === "MTA") widgetAnswer = token;
    }

    const answers = [...document.querySelectorAll("article.qa-a-list-item")].map((row) => {
      const content = row.querySelector(".qa-a-item-content");
      const voteNode = row.querySelector(".qa-netvote-count-data");
      return {
        answer_id: row.getAttribute("data-answerid") || row.id || null,
        is_selected: row.classList.contains("qa-a-list-item-selected"),
        votes: voteNode ? int(voteNode.textContent) : 0,
        author: clean(row.querySelector(".qa-a-item-who a, .qa-a-item-who")?.textContent || ""),
        answer_html: content ? content.innerHTML : "",
        answer_text: clean(content?.textContent || ""),
      };
    });

    let views = 0;
    const viewNode = document.querySelector(".qa-view-count, .qa-q-view-stats");
    if (viewNode) {
      const match = String(viewNode.textContent || "").match(/([\d,]+)\s*view/i);
      if (match) views = int(match[1]);
    }

    const questionUpvotes = int(document.querySelector(".qa-q-view .qa-netvote-count-data")?.textContent || "0");

    return {
      title: clean(heading).replace(/\s*-\s*GATE Overflow.*$/i, ""),
      canonical_url: canonical,
      question_html: questionHtml.trim(),
      tags,
      widget_answer: widgetAnswer,
      answers,
      upvote_meta: {
        questionUpvotes,
        answerCount: answers.length,
        maxAnswerUpvotes: answers.reduce((max, answer) => Math.max(max, answer.votes), 0),
        selectedAnswerUpvotes: answers.filter((answer) => answer.is_selected).reduce((best, answer) => Math.max(best, answer.votes), 0),
        views,
      },
    };
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2), {
    limit: "40",
    delay: "31000",
    channel: "msedge",
    captchaTimeout: "150000",
  });

  const limit = Math.max(1, Number.parseInt(options.limit, 10) || 40);
  const delayMs = Math.max(0, Number.parseInt(options.delay, 10) || 31000);
  const resume = Boolean(options.resume);
  const headless = Boolean(options.headless);
  const connectUrl = options.connect ? String(options.connect) : null;
  const browserChannel = String(options.channel || "msedge");
  const captchaTimeoutMs = Math.max(10_000, Number.parseInt(options.captchaTimeout, 10) || 150000);
  const outputPath = options.output ? path.resolve(ROOT, options.output) : OUTPUT_PATH;

  console.log("\nUGC NET CSE — stage 4: scrape GateOverflow delta (browser)\n");

  const queue = buildQueue({ answersOnly: Boolean(options.answersOnly) });
  if (!queue.length) {
    console.log("  queue is empty — nothing to do.\n");
    return;
  }

  const existing = resume ? readJson(outputPath, { version: 1, records: {} }) : { version: 1, records: {} };
  const records = { ...(existing.records || {}) };
  const done = new Set(Object.entries(records).filter(([, row]) => !row?.error).map(([id]) => id));

  // Errored ids stay in the file for diagnosis but are retried: most are transient
  // (browser window closed, navigation timeout) and the queue is finite.
  const pending = queue.filter((item) => item.go_id && (!records[item.go_id] || records[item.go_id].error));
  console.log(`  queue              ${queue.length}`);
  console.log(`  already scraped    ${done.size}`);
  console.log(`  this run           ${Math.min(limit, pending.length)}`);
  console.log(`  delay              ${delayMs}ms (robots.txt Crawl-delay compliance)`);
  console.log(`  mode               ${connectUrl ? `cdp ${connectUrl}` : headless ? "headless" : "headed"} (${browserChannel})\n`);

  if (!pending.length) {
    console.log("  nothing pending.\n");
    return;
  }

  ensureDir(path.dirname(outputPath));

  // A human solves the challenge in this window; we do not touch the challenge
  // itself. Chromium only advertises `navigator.webdriver` because Playwright adds
  // `--enable-automation`, and Turnstile refuses to settle while that is set, so the
  // switch is dropped here (the browser stays automation-free, no fingerprint spoofing).
  //
  // `--connect http://127.0.0.1:9222` is the escape hatch: it attaches to a browser the
  // operator launched by hand, so the challenge is passed by a completely normal Edge.
  let browser = null;
  let context;
  if (connectUrl) {
    browser = await chromium.connectOverCDP(connectUrl);
    context = browser.contexts()[0] || (await browser.newContext());
  } else {
    context = await chromium.launchPersistentContext(PROFILE_DIR, {
      channel: browserChannel,
      headless,
      viewport: { width: 1366, height: 900 },
      locale: "en-IN",
      ignoreDefaultArgs: ["--enable-automation"],
    });
  }
  const shutdown = async () => {
    if (browser) await browser.close().catch(() => {});
    else await context.close().catch(() => {});
  };
  const page =
    (connectUrl && context.pages().find((candidate) => /gateoverflow\.in/.test(candidate.url()))) ||
    context.pages()[0] ||
    (await context.newPage());

  const saveCheckpoint = () => {
    writeJson(outputPath, {
      version: 1,
      generatedAt: new Date().toISOString(),
      count: Object.keys(records).length,
      records,
    });
  };

  if (!(connectUrl && /gateoverflow\.in/.test(page.url()))) {
    console.log("  opening https://gateoverflow.in/tags?search=ugcnet — complete any Cloudflare check by hand…");
    await page.goto("https://gateoverflow.in/tags?search=ugcnet", { waitUntil: "domcontentloaded", timeout: 90_000 }).catch(() => {});
  }
  const ready = await waitForGateOverflow(page, captchaTimeoutMs);
  if (!ready || (await isCloudflareBlocked(page))) {
    await shutdown();
    console.error("\n  Still blocked by Cloudflare. Finish the challenge in the browser window and re-run.\n");
    process.exit(2);
  }

  let processed = 0;
  let failures = 0;
  let consecutiveBlocks = 0;

  for (const item of pending.slice(0, limit)) {
    const url = item.url || `https://gateoverflow.in/${item.go_id}`;
    processed += 1;
    process.stdout.write(`  [${processed}] ${item.go_id} ${cleanText(item.title || "").slice(0, 60)} … `);

    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90_000 });
      const status = response ? response.status() : 0;
      const loaded = await waitForGateOverflow(page, 20_000);

      if (!loaded || status === 403 || (await isCloudflareBlocked(page))) {
        records[item.go_id] = { go_id: item.go_id, url, error: "cloudflare_or_timeout", http_status: status, scrapedAt: new Date().toISOString() };
        failures += 1;
        consecutiveBlocks += 1;
        console.log(`blocked (HTTP ${status})`);

        // A single miss is usually a slow render or a false negative, not a
        // challenge; only a run of them means the clearance is gone.
        if (consecutiveBlocks >= 3) {
          saveCheckpoint();
          console.log("  3 consecutive blocks — stopping this run, finish the Cloudflare check and re-run");
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 60_000));
        continue;
      }

      consecutiveBlocks = 0;
      const extracted = await extractQuestion(page);
      records[item.go_id] = {
        go_id: item.go_id,
        url,
        http_status: status,
        scrapedAt: new Date().toISOString(),
        slug: (extracted.canonical_url.match(/gateoverflow\.in\/\d+\/([^/?#]+)/) || [])[1] || item.slug || null,
        ...extracted,
        raw_key: item.raw_key ?? null,
      };
      console.log(`ok (${extracted.answers.length} answers, widget ${extracted.widget_answer || "-"})`);
    } catch (error) {
      const message = String(error.message || error);
      if (/has been closed|Target closed|browser has been closed|Session closed/i.test(message)) {
        console.log("browser closed — stopping this run");
        break;
      }
      records[item.go_id] = {
        go_id: item.go_id,
        url,
        error: message.slice(0, 200),
        scrapedAt: new Date().toISOString(),
      };
      failures += 1;
      console.log(`error: ${message.slice(0, 80)}`);
    }

    if (processed % 10 === 0) saveCheckpoint();
    if (processed < limit && processed < pending.length) await sleep(delayMs);
  }

  saveCheckpoint();
  await shutdown();

  console.log(`\n  processed          ${processed}`);
  console.log(`  failures           ${failures}`);
  console.log(`  total records      ${Object.keys(records).length}`);
  console.log(`  output             ${path.relative(ROOT, outputPath).replace(/\\/g, "/")}`);
  console.log("  next: node scripts/ugcnet-pipeline/05-build-dataset.mjs\n");
}

main().catch((error) => {
  console.error(`\nFatal: ${error.message}\n`);
  process.exit(1);
});
