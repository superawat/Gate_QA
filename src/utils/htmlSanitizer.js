import DOMPurify from "dompurify";

/**
 * Safe, non-positioning CSS properties used across GateQA question stems,
 * options, detailed solutions, and editorial pages.
 *
 * Explicitly excludes positioning/layering properties (`position`, `top`, `left`,
 * `right`, `bottom`, `inset`, `z-index`, `transform`, `pointer-events`,
 * `opacity`, `visibility`, `clip-path`, `mask`, `filter`) and URL-bearing
 * properties (`background`, `background-image`, `list-style`, `list-style-image`,
 * `border-image`, `content`, `cursor`) to prevent UI redressing and CSS-based
 * external requests.
 */
const ALLOWED_STYLE_PROPERTIES = new Set([
  "background-color",
  "border",
  "border-bottom",
  "border-collapse",
  "border-color",
  "border-left",
  "border-radius",
  "border-right",
  "border-spacing",
  "border-style",
  "border-top",
  "border-width",
  "clear",
  "color",
  "display",
  "float",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "height",
  "line-height",
  "list-style-type",
  "margin",
  "margin-bottom",
  "margin-left",
  "margin-right",
  "margin-top",
  "max-height",
  "max-width",
  "min-height",
  "min-width",
  "overflow-x",
  "overflow-y",
  "padding",
  "padding-bottom",
  "padding-left",
  "padding-right",
  "padding-top",
  "text-align",
  "text-decoration",
  "vertical-align",
  "white-space",
  "width",
]);

const MAX_STYLE_VALUE_LENGTH = 256;

const DANGEROUS_CSS_VALUE_RE =
  /(?:url|image-set|-webkit-image-set|expression|var)\s*\(|@import|javascript:|vbscript:|data:|behavior\s*:|-moz-binding|\\|[{};]|\/\*|\*\/|[\u0000-\u001F\u007F]/i;

/**
 * Sanitizes an inline CSS `style` attribute value against an explicit property
 * allowlist and blocks CSS escapes, comments, URLs, and script expressions.
 *
 * @param {string} rawStyle
 * @returns {string}
 */
export function sanitizeInlineStyle(rawStyle) {
  if (typeof rawStyle !== "string" || !rawStyle.trim()) {
    return "";
  }

  // Strip well-formed CSS comments first so obfuscated names like `po/*x*/sition`
  // resolve to their real property names before allowlist checking.
  const withoutComments = rawStyle.replace(/\/\*[\s\S]*?\*\//g, "");
  if (!withoutComments.trim() || withoutComments.includes("/*") || withoutComments.includes("*/")) {
    return "";
  }

  const safeDeclarations = [];
  for (const rawDeclaration of withoutComments.split(";")) {
    const trimmed = rawDeclaration.trim();
    if (!trimmed) continue;

    const colonIndex = trimmed.indexOf(":");
    if (colonIndex <= 0) continue;

    const property = trimmed.slice(0, colonIndex).trim().toLowerCase();
    const value = trimmed.slice(colonIndex + 1).trim();

    if (!property || !value) continue;
    if (value.length > MAX_STYLE_VALUE_LENGTH) continue;
    if (!ALLOWED_STYLE_PROPERTIES.has(property)) continue;
    if (DANGEROUS_CSS_VALUE_RE.test(property) || DANGEROUS_CSS_VALUE_RE.test(value)) {
      continue;
    }

    safeDeclarations.push(`${property}: ${value}`);
  }

  return safeDeclarations.join("; ");
}

function handleSanitizeAttribute(_node, hookEvent) {
  if (!hookEvent || hookEvent.attrName !== "style") return;

  const sanitizedStyle = sanitizeInlineStyle(hookEvent.attrValue);
  if (!sanitizedStyle) {
    hookEvent.keepAttr = false;
    hookEvent.attrValue = "";
  } else {
    hookEvent.attrValue = sanitizedStyle;
  }
}

function handleAfterSanitizeAttributes(node) {
  if (
    node &&
    typeof node.tagName === "string" &&
    node.tagName.toUpperCase() === "A" &&
    node.getAttribute("target") === "_blank"
  ) {
    const existingRel = (node.getAttribute("rel") || "")
      .split(/\s+/)
      .map((token) => token.trim().toLowerCase())
      .filter(Boolean);
    const relSet = new Set(existingRel);
    relSet.add("noopener");
    relSet.add("noreferrer");
    node.setAttribute("rel", Array.from(relSet).join(" "));
  }
}

/**
 * Sanitizes untrusted or semi-trusted HTML with DOMPurify, forbidding `<style>`
 * tags and filtering inline `style` attributes via `sanitizeInlineStyle`.
 *
 * @param {string} html
 * @param {import("dompurify").Config} [options]
 * @returns {string}
 */
export function sanitizeHtml(html, options = {}) {
  const input = typeof html === "string" ? html : String(html || "");
  if (!input) return "";

  const baseForbidTags = Array.isArray(options.FORBID_TAGS) ? options.FORBID_TAGS : [];
  const mergedOptions = {
    ...options,
    FORBID_TAGS: Array.from(new Set([...baseForbidTags, "style"])),
  };

  DOMPurify.addHook("uponSanitizeAttribute", handleSanitizeAttribute);
  DOMPurify.addHook("afterSanitizeAttributes", handleAfterSanitizeAttributes);
  try {
    return DOMPurify.sanitize(input, mergedOptions);
  } finally {
    DOMPurify.removeHook("uponSanitizeAttribute", handleSanitizeAttribute);
    DOMPurify.removeHook("afterSanitizeAttributes", handleAfterSanitizeAttributes);
  }
}

/**
 * Sanitizes rendered question stems, options, and detailed solutions.
 * Preserves `data-lang` on code blocks and safe inline `style` properties.
 *
 * @param {string} html
 * @returns {string}
 */
export function sanitizeQuestionHtml(html) {
  return sanitizeHtml(html, {
    ADD_ATTR: ["data-lang"],
  });
}

/**
 * Sanitizes editorial/blog rich-copy HTML snippets while preserving
 * `target="_blank"` (hardened with `rel="noopener noreferrer"`).
 *
 * @param {string} html
 * @returns {string}
 */
export function sanitizeEditorialHtml(html) {
  return sanitizeHtml(html, {
    ADD_ATTR: ["target"],
  });
}

