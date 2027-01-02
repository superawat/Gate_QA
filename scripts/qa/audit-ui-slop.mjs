#!/usr/bin/env node
/**
 * GateQA UI Slop Scanner
 *
 * Scans JSX/TSX/JS/TS/CSS files for generic AI-generated UI patterns that
 * violate `.agents/skills/anti-slop-ui/SKILL.md`.
 *
 * Usage:
 *   npm run qa:audit-ui-slop
 *   npm run qa:audit-ui-slop -- src/components/Home src/pages/HomePage.jsx
 *   npm run qa:audit-ui-slop -- src --limit 10
 *   npm run qa:audit-ui-slop -- src --json
 *   npm run qa:audit-ui-slop -- src --fail-on high
 *
 * Exit code is 0 by default even when findings exist (the existing codebase
 * has a known backlog). Pass `--fail-on high|medium|low|any` to use it as a
 * CI gate for touched files.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DEFAULT_TARGETS = ["src"];
const SOURCE_EXTENSIONS = new Set([".jsx", ".tsx", ".js", ".ts", ".css"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  "test-results",
  "public",
  ".vite",
]);

// Frozen 1:1 TCS iON exam surfaces (SKILL.md Section 3). Skipped during
// directory scans; still scanned if a protected file is named explicitly.
const PROTECTED_FILES = new Set([
  "src/components/MockTest/MockTestShell.jsx",
  "src/components/MockTest/MockTestHeader.jsx",
  "src/components/MockTest/MockTestActionBar.jsx",
  "src/components/MockTest/MockTestQuestion.jsx",
  "src/components/MockTest/QuestionPalette.jsx",
  "src/components/MockTest/MockTest.css",
]);

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

const LINE_RULES = [
  {
    id: "viewport-vh",
    severity: "high",
    message: "Use 100dvh (h-[100dvh] / min-h-[100dvh]) and safe-area insets instead of h-screen / 100vh.",
    test: (line) => /\bh-screen\b|\bmin-h-screen\b|100vh\b/.test(line),
  },
  {
    id: "browser-dialog",
    severity: "high",
    message: "Replace alert/confirm/prompt with a styled accessible dialog (useFocusTrap + role=alertdialog).",
    test: (line) =>
      /\bwindow\.(?:alert|confirm|prompt)\s*\(/.test(line)
      || /(?<![\w.$])(?:alert|confirm|prompt)\s*\(/.test(line),
  },
  {
    id: "gradients",
    severity: "medium",
    message: "Replace decorative gradients with flat var(--color-*) surfaces and border hierarchy.",
    test: (line) =>
      /bg-gradient-to-|linear-gradient\(|radial-gradient\(/.test(line),
  },
  {
    id: "glass-blur",
    severity: "medium",
    message: "Remove glassmorphism blur from normal cards. Allow subtle blur only on modal scrims or sticky translucent bars.",
    test: (line) => /backdrop-blur|backdrop-filter:\s*blur/.test(line),
  },
  {
    id: "idle-motion",
    severity: "medium",
    message: "Remove idle/attention-seeking motion (bounce, ping, glow pulses, border beams) from static chrome.",
    test: (line) =>
      /animate-(?:bounce|ping)\b|glow-breathe|border-beam|BorderBeam|tracker-target-sway/.test(line),
  },
  {
    id: "loading-pulse",
    severity: "low",
    message: "animate-pulse is allowed only for active loading skeletons; remove it from static or persistent chrome.",
    test: (line) => /\banimate-pulse\b/.test(line),
  },
  {
    id: "glow-shadow",
    severity: "medium",
    message: "Replace neon glow shadows with a flat 1px border token.",
    test: (line) => /shadow-\[0_0_|box-shadow:[^;]*0\s+0\s+\d+px/.test(line),
  },
  {
    id: "hover-lift",
    severity: "medium",
    message: "Remove hover translate lifts; use flat border/background color feedback instead.",
    test: (line) =>
      /hover:-translate-y-|translateY\(-[2-9]px\)|cubic-bezier\(0\.34,\s*1\.56/.test(line),
  },
  {
    id: "slow-motion",
    severity: "medium",
    message: "Keep interaction feedback <=200ms and avoid transition-all; animate only transform/opacity or colors.",
    test: (line) =>
      /\bduration-(?:300|500|700|1000)\b|\btransition-all\b|cubic-bezier\(0\.34,\s*1\.56|transition:[^;]*(?:[3-9]\d{2}|[1-9]\d{3,})ms/.test(line),
  },
  {
    id: "puffy-radius",
    severity: "low",
    message: "Prefer var(--radius-card) (14px) / rounded-xl / rounded-lg on dense panels and controls.",
    test: (line) => /\brounded-(?:2xl|3xl)\b/.test(line),
  },
  {
    id: "raw-hex",
    severity: "medium",
    message: "Use semantic token classes such as bg-[color:var(--color-surface)] / text-[color:var(--color-text-muted)] instead of raw hex.",
    test: (line, relPath) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
        return false;
      }
      if (relPath.endsWith(".css")) {
        if (trimmed.startsWith("--")) return false; // :root token definitions are authoritative
        if (trimmed.includes("var(--")) {
          // Ignore hex-looking text inside comments or token fallbacks.
          return /(?:color|background|border|fill|stroke|shadow|outline)[^:]*:\s*[^;]*#[0-9a-fA-F]{3,8}\b/.test(trimmed);
        }
        return /#[0-9a-fA-F]{3,8}\b/.test(trimmed);
      }
      // Palette utility classes and inline color styles/objects in JS/JSX.
      return /(?:bg|text|border|ring|fill|stroke|from|via|to|shadow|outline)-\[#[0-9a-fA-F]{3,8}\]/.test(line)
        || /(?:color|background|backgroundColor|borderColor|fill|stroke)\s*:\s*["']#[0-9a-fA-F]{3,8}["']/.test(line)
        || /["'`]#[0-9a-fA-F]{6}["'`]/.test(line);
    },
  },
  {
    id: "dark-override",
    severity: "medium",
    message: "Use theme-aware var(--color-*) tokens instead of dark:* palette overrides (dark:bg-slate-800 etc.).",
    test: (line) =>
      /\bdark:(?:bg|text|border|ring|fill|stroke|shadow)-(?!\[(?:color:)?var\()/.test(line),
  },
  {
    id: "tiny-text",
    severity: "medium",
    message: "Avoid ad-hoc 9–11px text; use the Tailwind scale (text-xs = 12px floor for labels).",
    test: (line) =>
      /text-\[(?:[0-9]|1[01])px\]|font-size:\s*(?:[0-9]|1[01])px\b/.test(line),
  },
  {
    id: "low-weight",
    severity: "low",
    message: "Weights 100–300 below 18px reduce readability; verify size >= text-lg or use font-normal.",
    test: (line) => /\bfont-(?:thin|extralight|light)\b/.test(line),
  },
  {
    id: "select-none",
    severity: "low",
    message: "Do not disable text selection globally; keep select-none only on drag/gesture surfaces.",
    test: (line) => /\bselect-none\b|user-select:\s*none/.test(line),
  },
  {
    id: "emoji-chrome",
    severity: "low",
    message: "Use react-icons (Fi/Fa) instead of raw emoji for UI actions, badges, or chrome.",
    test: (line) => /\p{Extended_Pictographic}/u.test(line),
  },
  {
    id: "framer-motion",
    severity: "low",
    message: "Prefer CSS transitions; if framer-motion is required, verify <=200ms, compositor props, and reduced-motion handling.",
    test: (line) =>
      /from\s+["']framer-motion["']|<motion\.[a-zA-Z]+|AnimatePresence/.test(line),
  },
];

const isTestFile = (fileName) => /\.(?:test|spec)\.[^.]+$/i.test(fileName);

const toPosix = (filePath) => filePath.split(path.sep).join("/");

const normalizeRelative = (absolutePath) => toPosix(path.relative(ROOT, absolutePath));

const collectFiles = (target) => {
  const absoluteTarget = path.resolve(ROOT, target);
  if (!fs.existsSync(absoluteTarget)) {
    throw new Error(`Target not found: ${target}`);
  }

  const stat = fs.statSync(absoluteTarget);
  if (stat.isFile()) {
    const fileName = path.basename(absoluteTarget);
    if (!SOURCE_EXTENSIONS.has(path.extname(absoluteTarget).toLowerCase()) || isTestFile(fileName)) {
      return [];
    }
    return [{ absolutePath: absoluteTarget, explicit: true }];
  }

  if (!stat.isDirectory()) {
    return [];
  }

  const files = [];
  const stack = [absoluteTarget];
  while (stack.length > 0) {
    const currentDir = stack.pop();
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          stack.push(fullPath);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      if (!SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      if (isTestFile(entry.name)) continue;
      files.push({ absolutePath: fullPath, explicit: false });
    }
  }
  return files;
};

const findOpeningTags = (content, tagNames) => {
  const tags = [];
  const startRegex = new RegExp(`<(${tagNames.join("|")})\\b`, "g");
  let match;
  while ((match = startRegex.exec(content)) !== null) {
    const start = match.index;
    let index = startRegex.lastIndex;
    let quote = null;
    let braceDepth = 0;
    let end = -1;
    for (; index < content.length; index += 1) {
      const char = content[index];
      if (quote) {
        if (char === "\\" && index + 1 < content.length) {
          index += 1;
          continue;
        }
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") {
        quote = char;
        continue;
      }
      if (char === "{") {
        braceDepth += 1;
        continue;
      }
      if (char === "}" && braceDepth > 0) {
        braceDepth -= 1;
        continue;
      }
      if (char === ">" && braceDepth === 0) {
        end = index + 1;
        break;
      }
    }
    if (end === -1) break;
    tags.push({
      tagName: match[1].toLowerCase(),
      text: content.slice(start, end),
      start,
    });
    startRegex.lastIndex = end;
  }
  return tags;
};

const scanSmallInputs = (relPath, content, addFinding) => {
  if (!/\.(?:jsx|tsx)$/i.test(relPath)) return;
  const tags = findOpeningTags(content, ["input", "textarea", "select"]);
  for (const tag of tags) {
    const hasSmallBaseTextSize =
      /(?<![\w:-])text-(?:xs|sm)\b/.test(tag.text)
      || /(?<![\w:-])text-\[(?:[0-9]|1[0-5])px\]/.test(tag.text)
      || /fontSize\s*:\s*["']?(?:[0-9]|1[0-5])px/.test(tag.text);
    if (!hasSmallBaseTextSize) continue;
    const line = content.slice(0, tag.start).split("\n").length;
    addFinding({
      ruleId: "small-input",
      severity: "high",
      file: relPath,
      line,
      message: `<${tag.tagName}> text is <16px on mobile (iOS zooms the page). Use text-base sm:text-sm.`,
      code: tag.text.replace(/\s+/g, " ").trim().slice(0, 180),
    });
  }
};

const parseArgs = (argv) => {
  const options = {
    json: false,
    failOn: "none",
    limit: 15,
    targets: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: node scripts/qa/audit-ui-slop.mjs [targets...] [options]",
          "",
          "Options:",
          "  --json                 Print machine-readable JSON",
          "  --limit <n>            Max findings printed per rule in text mode (default 15)",
          "  --fail-on <severity>   Exit 1 if findings of this severity or higher exist (high|medium|low|any|none)",
        ].join("\n"),
      );
      process.exit(0);
    } else if (arg === "--fail-on") {
      options.failOn = String(argv[index + 1] || "").toLowerCase();
      index += 1;
    } else if (arg === "--limit") {
      const parsed = Number.parseInt(argv[index + 1], 10);
      options.limit = Number.isFinite(parsed) && parsed > 0 ? parsed : 15;
      index += 1;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      options.targets.push(arg);
    }
  }
  if (!["none", "high", "medium", "low", "any"].includes(options.failOn)) {
    throw new Error(`Invalid --fail-on value: ${options.failOn}`);
  }
  if (options.targets.length === 0) {
    options.targets = [...DEFAULT_TARGETS];
  }
  return options;
};

const main = () => {
  const options = parseArgs(process.argv.slice(2));
  const collected = new Map();
  for (const target of options.targets) {
    for (const entry of collectFiles(target)) {
      const relPath = normalizeRelative(entry.absolutePath);
      const existing = collected.get(relPath);
      collected.set(relPath, {
        absolutePath: entry.absolutePath,
        explicit: Boolean(existing?.explicit || entry.explicit),
      });
    }
  }

  const findings = [];
  const skippedProtected = [];
  let scannedFiles = 0;

  const addFinding = (finding) => {
    findings.push(finding);
  };

  for (const [relPath, meta] of [...collected.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const isProtected = PROTECTED_FILES.has(relPath);
    if (isProtected && !meta.explicit) {
      skippedProtected.push(relPath);
      continue;
    }

    const content = fs.readFileSync(meta.absolutePath, "utf8");
    scannedFiles += 1;
    const lines = content.split(/\r?\n/);

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const rule of LINE_RULES) {
        if (!rule.test(line, relPath)) continue;
        addFinding({
          ruleId: rule.id,
          severity: rule.severity,
          file: relPath,
          line: index + 1,
          message: rule.message,
          code: line.trim().slice(0, 180),
        });
      }
    }

    scanSmallInputs(relPath, content, addFinding);
  }

  findings.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
      || a.ruleId.localeCompare(b.ruleId)
      || a.file.localeCompare(b.file)
      || a.line - b.line,
  );

  const counts = {
    high: findings.filter((item) => item.severity === "high").length,
    medium: findings.filter((item) => item.severity === "medium").length,
    low: findings.filter((item) => item.severity === "low").length,
    total: findings.length,
  };

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          scannedFiles,
          skippedProtected,
          counts,
          findings,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `UI Slop Audit — scanned ${scannedFiles} file(s) [${options.targets.join(", ")}]`,
    );
    console.log(
      `Findings: ${counts.total} total (${counts.high} high, ${counts.medium} medium, ${counts.low} low)`,
    );
    if (skippedProtected.length > 0) {
      console.log(
        `Protected exam-shell files skipped (${skippedProtected.length}): ${skippedProtected.join(", ")}`,
      );
    }

    for (const severity of ["high", "medium", "low"]) {
      const severityFindings = findings.filter((item) => item.severity === severity);
      if (severityFindings.length === 0) continue;
      console.log(`\n${severity.toUpperCase()} (${severityFindings.length})`);

      const ruleIds = [...new Set(severityFindings.map((item) => item.ruleId))];
      for (const ruleId of ruleIds) {
        const ruleFindings = severityFindings.filter((item) => item.ruleId === ruleId);
        console.log(`  [${ruleId}] (${ruleFindings.length}) ${ruleFindings[0].message}`);
        for (const finding of ruleFindings.slice(0, options.limit)) {
          const protectedTag = PROTECTED_FILES.has(finding.file) ? " [PROTECTED EXAM SHELL]" : "";
          console.log(`    ${finding.file}:${finding.line}${protectedTag}`);
          if (finding.code) console.log(`      ${finding.code}`);
        }
        if (ruleFindings.length > options.limit) {
          console.log(`    ... ${ruleFindings.length - options.limit} more (use --limit to show more)`);
        }
      }
    }

    if (findings.length === 0) {
      console.log("\nNo UI slop patterns matched.");
    }
  }

  if (options.failOn !== "none" && findings.length > 0) {
    const threshold =
      options.failOn === "any" ? 2 : SEVERITY_ORDER[options.failOn] ?? 2;
    const hasFailingFinding = findings.some(
      (finding) => SEVERITY_ORDER[finding.severity] <= threshold,
    );
    if (hasFailingFinding) {
      process.exitCode = 1;
    }
  }
};

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
