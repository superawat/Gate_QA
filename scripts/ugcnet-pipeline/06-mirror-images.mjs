#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 6: mirror diagram images locally.
 *
 * GateOverflow blob endpoints (`https://gateoverflow.in/?qa=blob&qa_blobid=...`)
 * answer plain HTTPS requests with HTTP 200 (unlike the Cloudflare-protected HTML
 * pages), so diagrams can be mirrored without a browser. Raster images are
 * converted to WebP; SVG / animated GIF are kept as-is.
 *
 * Input : data/ugcnet/ugcnet-all.json  (written by 05-build-dataset.mjs)
 * Output: public/question-images/external/ugcnet/blob_<id>.webp
 *         data/ugcnet/ugcnet-all.json   (src rewritten to the local path)
 *         audit/ugcnet/broken-images.json
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/06-mirror-images.mjs [--force] [--optimize]
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { AUDIT_DIR, DATA_DIR, ROOT, ensureDir, parseArgs, readJson, writeJson } from "./lib.mjs";

const DATASET_PATH = path.join(DATA_DIR, "ugcnet-all.json");
const PAPERS_DIR = path.join(DATA_DIR, "papers");
const IMAGE_DIR = path.join(ROOT, "public", "question-images", "external", "ugcnet");
const LOCAL_PREFIX = "/question-images/external/ugcnet";
const BLOB_RE = /https?:\/\/(?:[a-z0-9-]+\.)?gateoverflow\.in\/\?qa=blob(?:&amp;|&)qa_blobid=(\d+)/gi;
const LOCAL_IMG_TAG_RE = /<img\b[^>]*\bsrc=["'](\/question-images\/external\/ugcnet\/[^"']+)["'][^>]*>/gi;

// 2x Retina budget for GateQA's max-width: min(100%, 520px) stem container
const MAX_WIDTH = 1040;
const MAX_HEIGHT = 1400;
const WEBP_QUALITY = 80;

const RASTER_EXTENSIONS = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/bmp", "bmp"],
  ["image/webp", "webp"],
]);

async function optimizeRasterToWebp(buffer) {
  return sharp(buffer)
    .rotate()
    .resize({
      width: MAX_WIDTH,
      height: MAX_HEIGHT,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: WEBP_QUALITY, effort: 6, smartSubsample: true })
    .toBuffer();
}

async function maybeOptimizeExistingWebp(webpPath) {
  const existingBuffer = fs.readFileSync(webpPath);
  const meta = await sharp(existingBuffer).metadata();
  const oversized = (meta.width || 0) > MAX_WIDTH || (meta.height || 0) > MAX_HEIGHT;
  const candidate = await optimizeRasterToWebp(existingBuffer);

  if (oversized || candidate.length < existingBuffer.length) {
    fs.writeFileSync(webpPath, candidate);
    const nextMeta = await sharp(candidate).metadata();
    return {
      optimized: true,
      bytesBefore: existingBuffer.length,
      bytesAfter: candidate.length,
      width: nextMeta.width || meta.width || null,
      height: nextMeta.height || meta.height || null,
    };
  }

  return {
    optimized: false,
    bytesBefore: existingBuffer.length,
    bytesAfter: existingBuffer.length,
    width: meta.width || null,
    height: meta.height || null,
  };
}

async function downloadBlob(blobId, force, optimize) {
  const webpName = `blob_${blobId}.webp`;
  const webpPath = path.join(IMAGE_DIR, webpName);
  if (!force && fs.existsSync(webpPath)) {
    const stats = optimize
      ? await maybeOptimizeExistingWebp(webpPath)
      : { optimized: false, bytesBefore: fs.statSync(webpPath).size, bytesAfter: fs.statSync(webpPath).size };
    return { blobId, localPath: `${LOCAL_PREFIX}/${webpName}`, reused: true, ...stats };
  }

  const existingVector = fs.existsSync(IMAGE_DIR)
    ? fs.readdirSync(IMAGE_DIR).find((name) => new RegExp(`^blob_${blobId}\\.(svg|gif)$`, "i").test(name))
    : null;
  if (!force && existingVector) {
    return { blobId, localPath: `${LOCAL_PREFIX}/${existingVector}`, reused: true, optimized: false };
  }

  const response = await fetch(`https://gateoverflow.in/?qa=blob&qa_blobid=${blobId}`, {
    headers: { "User-Agent": "GateQA-image-mirror/1.0 (+https://gateqa.in/)" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const buffer = Buffer.from(await response.arrayBuffer());

  if (contentType === "image/svg+xml") {
    const name = `blob_${blobId}.svg`;
    fs.writeFileSync(path.join(IMAGE_DIR, name), buffer);
    return { blobId, localPath: `${LOCAL_PREFIX}/${name}`, reused: false, optimized: false };
  }
  if (contentType === "image/gif") {
    const name = `blob_${blobId}.gif`;
    fs.writeFileSync(path.join(IMAGE_DIR, name), buffer);
    return { blobId, localPath: `${LOCAL_PREFIX}/${name}`, reused: false, optimized: false };
  }

  const extension = RASTER_EXTENSIONS.get(contentType) || (contentType.startsWith("image/") ? contentType.slice(6) : "bin");
  if (!RASTER_EXTENSIONS.has(contentType) || extension === "bin") {
    const name = `blob_${blobId}.${extension}`;
    fs.writeFileSync(path.join(IMAGE_DIR, name), buffer);
    return { blobId, localPath: `${LOCAL_PREFIX}/${name}`, reused: false, optimized: false, note: `content-type ${contentType}` };
  }

  const webpBuffer = await optimizeRasterToWebp(buffer);
  fs.writeFileSync(webpPath, webpBuffer);
  return {
    blobId,
    localPath: `${LOCAL_PREFIX}/${webpName}`,
    reused: false,
    optimized: true,
    bytesBefore: buffer.length,
    bytesAfter: webpBuffer.length,
  };
}

async function loadImageDimensions() {
  const dims = new Map();
  if (!fs.existsSync(IMAGE_DIR)) return dims;
  for (const name of fs.readdirSync(IMAGE_DIR)) {
    if (!/\.(webp|png|jpe?g|gif)$/i.test(name)) continue;
    try {
      const meta = await sharp(path.join(IMAGE_DIR, name)).metadata();
      if (meta.width && meta.height) {
        dims.set(`${LOCAL_PREFIX}/${name}`, { width: meta.width, height: meta.height });
      }
    } catch {
      // Ignore unreadable non-raster entries
    }
  }
  return dims;
}

function normalizeImgTagAttributes(html, dimsMap) {
  let normalizedCount = 0;
  const nextHtml = String(html || "").replace(LOCAL_IMG_TAG_RE, (fullTag, srcPath) => {
    const dim = dimsMap.get(srcPath);
    if (!dim) return fullTag;

    // Strip fixed width/height/style attributes that could distort aspect ratio on mobile/web,
    // then set proportional intrinsic width/height + lazy/async hints (CSS scales via max-width + height: auto).
    let cleaned = fullTag
      .replace(/\s+(?:width|height|style|loading|decoding)=["'][^"']*["']/gi, "")
      .replace(/\s+(?:width|height)=\d+/gi, "");

    const attrs = ` width="${dim.width}" height="${dim.height}" loading="lazy" decoding="async"`;
    cleaned = cleaned.replace(/\/?>$/, (end) => `${attrs}${end}`);
    if (cleaned !== fullTag) normalizedCount += 1;
    return cleaned;
  });
  return { html: nextHtml, normalizedCount };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { force: false, optimize: false });
  const force = Boolean(args.force);
  const optimize = Boolean(args.optimize);

  console.log("\nUGC NET CSE — stage 6: mirror & optimize diagram images\n");

  if (!fs.existsSync(DATASET_PATH)) {
    throw new Error("Missing data/ugcnet/ugcnet-all.json — run 05-build-dataset.mjs first.");
  }
  ensureDir(IMAGE_DIR);

  const dataset = readJson(DATASET_PATH, { questions: [] });
  const questions = dataset.questions || [];

  const blobIds = new Set();
  for (const question of questions) {
    for (const field of [question.question, ...(question.options || []).map((option) => option.html)]) {
      if (!field) continue;
      for (const match of String(field).matchAll(BLOB_RE)) blobIds.add(String(match[1]));
      for (const match of String(field).matchAll(/\/question-images\/external\/ugcnet\/blob_(\d+)\./gi)) {
        blobIds.add(String(match[1]));
      }
    }
  }

  console.log(`  distinct blob images ${blobIds.size}`);

  const localPathByBlobId = new Map();
  const failures = [];
  let downloaded = 0;
  let reused = 0;
  let optimizedCount = 0;
  let bytesBefore = 0;
  let bytesAfter = 0;

  for (const blobId of [...blobIds].sort()) {
    try {
      const result = await downloadBlob(blobId, force, optimize);
      localPathByBlobId.set(blobId, result.localPath);
      if (result.reused) reused += 1;
      else downloaded += 1;
      if (result.optimized) optimizedCount += 1;
      if (Number.isFinite(result.bytesBefore)) bytesBefore += result.bytesBefore;
      if (Number.isFinite(result.bytesAfter)) bytesAfter += result.bytesAfter;
      if (result.note) failures.push({ blobId, note: result.note });
    } catch (error) {
      failures.push({ blobId, error: String(error.message || error) });
    }
  }

  const dimsMap = await loadImageDimensions();

  let rewritten = 0;
  let imgAttrsNormalized = 0;
  const rewriteAndNormalize = (html) => {
    const withLocalSrc = String(html || "").replace(BLOB_RE, (match, blobId) => {
      const localPath = localPathByBlobId.get(String(blobId));
      if (!localPath) return match;
      rewritten += 1;
      return localPath;
    });
    const norm = normalizeImgTagAttributes(withLocalSrc, dimsMap);
    imgAttrsNormalized += norm.normalizedCount;
    return norm.html;
  };

  for (const question of questions) {
    if (question.question) question.question = rewriteAndNormalize(question.question);
    for (const option of question.options || []) {
      if (option.html) option.html = rewriteAndNormalize(option.html);
    }
    question.image_count = (String(question.question || "").match(/<img\b/gi) || []).length;
    question.has_images = question.image_count > 0;
  }

  dataset.generatedAt = new Date().toISOString();
  dataset.imagesMirrored = localPathByBlobId.size;
  writeJson(DATASET_PATH, dataset);

  // Keep per-paper shards in sync with mirrored paths & proportional img attributes
  if (fs.existsSync(PAPERS_DIR)) {
    const byUid = new Map(questions.map((q) => [q.question_uid, q]));
    for (const paperFile of fs.readdirSync(PAPERS_DIR).filter((f) => f.endsWith(".json"))) {
      const paperPath = path.join(PAPERS_DIR, paperFile);
      const paperPayload = readJson(paperPath, null);
      if (!paperPayload || !Array.isArray(paperPayload.questions)) continue;
      let changed = false;
      paperPayload.questions = paperPayload.questions.map((pq) => {
        const updated = byUid.get(pq.question_uid);
        if (!updated) return pq;
        if (updated.question !== pq.question || updated.image_count !== pq.image_count) {
          changed = true;
          return updated;
        }
        return pq;
      });
      if (changed) writeJson(paperPath, paperPayload);
    }
  }

  writeJson(path.join(AUDIT_DIR, "broken-images.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    requested: blobIds.size,
    failed: failures.filter((entry) => entry.error).length,
    records: failures,
  });

  console.log(`  downloaded           ${downloaded}`);
  console.log(`  already present      ${reused}`);
  console.log(`  optimized            ${optimizedCount}`);
  if (bytesBefore > 0) {
    const mbBefore = (bytesBefore / (1024 * 1024)).toFixed(2);
    const mbAfter = (bytesAfter / (1024 * 1024)).toFixed(2);
    const savedPct = (((bytesBefore - bytesAfter) / bytesBefore) * 100).toFixed(1);
    console.log(`  payload size         ${mbBefore} MB -> ${mbAfter} MB (-${savedPct}%)`);
  }
  console.log(`  failed               ${failures.filter((entry) => entry.error).length}`);
  console.log(`  img src rewritten    ${rewritten}`);
  console.log(`  img attrs normalized ${imgAttrsNormalized}`);
  console.log(`  output dir           ${path.relative(ROOT, IMAGE_DIR).replace(/\\/g, "/")}\n`);
}

main().catch((error) => {
  console.error(`\nFatal: ${error.message}\n`);
  process.exit(1);
});
