import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../");

const mathjaxEs5Dir = path.join(projectRoot, "node_modules", "mathjax-full", "es5");
const sourceScript = path.join(mathjaxEs5Dir, "tex-mml-chtml.js");
const sourceFontsDir = path.join(mathjaxEs5Dir, "output", "chtml", "fonts", "woff-v2");

const publicDir = path.join(projectRoot, "public", "mathjax");
const distDir = path.join(projectRoot, "dist", "mathjax");

const args = new Set(process.argv.slice(2));
const shouldCopyPublic = args.has("--public");
const shouldCopyDist = args.has("--dist");

function ensureSourceExists() {
  if (fs.existsSync(sourceScript) && fs.existsSync(sourceFontsDir)) {
    return;
  }
  console.error("MathJax 3.2.2 assets not found under node_modules/mathjax-full/es5.");
  process.exit(1);
}

function copyMathJaxBundle(targetRoot, label) {
  const targetScript = path.join(targetRoot, "tex-mml-chtml.js");
  const targetFontsDir = path.join(targetRoot, "output", "chtml", "fonts", "woff-v2");

  fs.rmSync(targetRoot, { recursive: true, force: true });
  fs.mkdirSync(targetFontsDir, { recursive: true });
  fs.copyFileSync(sourceScript, targetScript);
  fs.cpSync(sourceFontsDir, targetFontsDir, { recursive: true });
  console.log(`Synced MathJax 3.2.2 assets to ${label}`);
}

ensureSourceExists();

if (!shouldCopyPublic && !shouldCopyDist) {
  copyMathJaxBundle(publicDir, "public/mathjax");
  if (fs.existsSync(path.join(projectRoot, "dist"))) {
    copyMathJaxBundle(distDir, "dist/mathjax");
  }
  process.exit(0);
}

if (shouldCopyPublic) {
  copyMathJaxBundle(publicDir, "public/mathjax");
}

if (shouldCopyDist) {
  const distRoot = path.join(projectRoot, "dist");
  if (!fs.existsSync(distRoot)) {
    console.warn("dist/ not found. Skipping MathJax sync to dist.");
    process.exit(0);
  }
  copyMathJaxBundle(distDir, "dist/mathjax");
}

