#!/usr/bin/env node

/**
 * UGC NET CSE pipeline — stage 1: fetch the official GateOverflow exports.
 *
 * Both assets come from GATEOverflow/GO-PDFs GitHub releases, which are served
 * over plain HTTPS (no Cloudflare challenge):
 *
 *   - `ugcnet` release          -> book_filter6.html  (lossless HTML book, Dec 2004 .. Jun 2023)
 *   - `ugcnetcse-2027` release  -> ugcnet.pdf         (GO id/URL index + answer keys, through Jun 2026)
 *
 * Usage:
 *   node scripts/ugcnet-pipeline/01-fetch-sources.mjs [--force]
 */

import fs from "node:fs";
import path from "node:path";
import { AUDIT_DIR, SOURCES_DIR, ensureDir, formatBytes, parseArgs, sha256, writeJson } from "./lib.mjs";

const RELEASE_API = "https://api.github.com/repos/GATEOverflow/GO-PDFs/releases";

const ASSETS = [
  {
    id: "book_html",
    releaseTag: "ugcnet",
    assetName: "book_filter6.html",
    fileName: "book_filter6.html",
    description: "Lossless HTML book for UGC NET CSE (Dec 2004 - Jun 2023)",
  },
  {
    id: "pdf_index",
    releaseTag: "ugcnetcse-2027",
    assetName: "ugcnet.pdf",
    fileName: "ugcnet-2027.pdf",
    description: "PDF index + answer keys for UGC NET CSE (through Jun 2026)",
  },
];

const MANIFEST_PATH = path.join(AUDIT_DIR, "source-manifest.json");

async function loadReleaseMetadata() {
  const response = await fetch(RELEASE_API, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "GateQA-UGCNet-pipeline" },
  });
  if (!response.ok) {
    throw new Error(`GitHub release metadata failed: HTTP ${response.status}`);
  }
  const releases = await response.json();
  const byTag = new Map();
  for (const release of Array.isArray(releases) ? releases : []) {
    byTag.set(release.tag_name, release);
  }
  return byTag;
}

async function downloadAsset(asset) {
  const url = `https://github.com/GATEOverflow/GO-PDFs/releases/download/${asset.releaseTag}/${asset.assetName}`;
  const response = await fetch(url, { redirect: "follow", headers: { "User-Agent": "GateQA-UGCNet-pipeline" } });
  if (!response.ok) {
    throw new Error(`${asset.assetName}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const targetPath = path.join(SOURCES_DIR, asset.fileName);
  ensureDir(path.dirname(targetPath));
  fs.writeFileSync(targetPath, buffer);
  return { url, bytes: buffer.length, sha256: sha256(buffer), targetPath };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { force: false });
  const force = Boolean(args.force);

  console.log("\nUGC NET CSE — stage 1: fetch official GO-PDFs sources\n");
  ensureDir(SOURCES_DIR);

  const releases = await loadReleaseMetadata();
  const records = [];

  for (const asset of ASSETS) {
    const targetPath = path.join(SOURCES_DIR, asset.fileName);
    const release = releases.get(asset.releaseTag);
    const expectedBytes = release?.assets?.find((item) => item.name === asset.assetName)?.size ?? null;
    const existingBytes = fs.existsSync(targetPath) ? fs.statSync(targetPath).size : null;

    if (!force && existingBytes && (!expectedBytes || existingBytes === expectedBytes)) {
      const buffer = fs.readFileSync(targetPath);
      console.log(`  cached  ${asset.fileName}  ${formatBytes(buffer.length)}`);
      records.push({
        id: asset.id,
        description: asset.description,
        releaseTag: asset.releaseTag,
        releasePublishedAt: release?.published_at ?? null,
        assetName: asset.assetName,
        file: path.relative(process.cwd(), targetPath).replace(/\\/g, "/"),
        bytes: buffer.length,
        sha256: sha256(buffer),
        status: "cached",
      });
      continue;
    }

    const download = await downloadAsset(asset);
    console.log(`  fetched ${asset.fileName}  ${formatBytes(download.bytes)}`);
    records.push({
      id: asset.id,
      description: asset.description,
      releaseTag: asset.releaseTag,
      releasePublishedAt: release?.published_at ?? null,
      assetName: asset.assetName,
      url: download.url,
      file: path.relative(process.cwd(), download.targetPath).replace(/\\/g, "/"),
      bytes: download.bytes,
      sha256: download.sha256,
      status: "downloaded",
    });
  }

  writeJson(MANIFEST_PATH, {
    version: 1,
    generatedAt: new Date().toISOString(),
    sources: records,
  });

  console.log(`\n  manifest: ${path.relative(process.cwd(), MANIFEST_PATH)}\n`);
}

main().catch((error) => {
  console.error(`\nFatal: ${error.message}\n`);
  process.exit(1);
});
