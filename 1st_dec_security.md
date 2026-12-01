# GateQA Security Audit — 1 December 2026

**Repository:** `GATE_QA` (branch `main`, `v1.1.0`)
**Audit type:** Manual source review + dependency audit + live black-box probe of the production surface (`https://gateqa.in`, Supabase project `mzulvslowjolwdqfldqo`)
**Auditor:** AI agent (read-only audit; no production writes performed)

---

## 1. Verdict

**No critical, remotely-exploitable data-exposure flaw was found.** The things that would normally be fatal for a Supabase static app are all correct: only the `anon` key ships to the browser, the `service_role` key appears nowhere in the repo or in git history, and the live REST API correctly refuses anonymous access to every user table.

However, the repo is **not in a "clean" security posture**. There **were 2 high-severity production dependency issues**; both have since been patched (see SEC-01/SEC-02 status notes), and `npm audit --omit=dev` now reports **0**. The bigger structural gap is that the app has **zero security headers** (no CSP) while storing the Supabase session JWT in `localStorage`, and it loads third-party code at runtime from a CDN without integrity checks. Any XSS anywhere in this app is therefore an instant session-token theft.

| Severity | Count | Where |
|---|---|---|
| Critical | **0** | — |
| High | **0 open** (2 fixed) | Production dependencies (React Router, DOMPurify) |
| Medium | **4** | Missing security headers/CSP, CDN supply chain, CI secret exposure, open signups |
| Low | **4** | `.env` ignore gap, unsanitized static HTML, dev-tool chain advisories, no automated dependency/security process |
| Informational | **4** | Defence-in-depth / data-integrity notes (SEC-11…SEC-14) |

**Bottom line:** the dependency Highs are fixed; next is a CSP, self-hosting MathJax, and splitting the CI workflow. Everything else is hardening.

---

## 2. Findings

### SEC-01 — React Router: XSS via open redirects (High)

**Status: FIXED (2026-12-01).** `react-router-dom` is now `7.18.7` (`@remix-run/router` is gone from the tree) and every attacker-influenceable redirect sink is validated by `sanitizeInternalRoute()` in `src/utils/routes.ts` before it reaches `navigate()`. `npm audit --omit=dev` now reports **0 vulnerabilities**. Implementation notes are at the end of this section.

**Evidence**

| Package | Installed | Advisory range |
|---|---|---|
| `react-router-dom` | 6.30.1 | affected `6.0.0-alpha.0 – 6.30.2` |
| `react-router` | 6.30.1 | affected `6.0.0 – 7.17.0` |
| `@remix-run/router` | 1.23.0 | affected `<= 1.23.2` |

Advisories (from `npm audit`):

- `GHSA-2w69-qvjg-hvjx` — **React Router vulnerable to XSS via Open Redirects** (CVSS **8.0**)
- `GHSA-2j2x-hqr9-3h42` — same-origin redirect with path starting `//` causes open redirect
- `GHSA-9jcx-v3wj-wh4m` — unexpected external redirect via untrusted paths (CVSS 6.5)
- `GHSA-wrjc-x8rr-h8h6` — open redirect via backslash in `<Link>` / `useNavigate`
- `GHSA-337j-9hxr-rhxg` — arbitrary constructor injection in `deserializeErrors()` (SSR hydration only — **not applicable**, this is an SPA)

**Impact in this app.** The XSS-via-open-redirect primitive needs a caller that passes attacker-influenced text to `navigate()` or `<Link to>`. There is one such sink in the codebase:

- `src/pages/SolvePage.jsx:376-380` — `navigate(location.state.returnTo)` redirects to an arbitrary value taken from router state.

Router state is not directly URL-settable, so this is not a trivially reachable exploit today, but it is exactly the shape the advisory warns about, and it becomes exploitable the moment any link/deep-link path starts populating `returnTo` (`?returnTo=//evil.example`-style handling is a very common next feature). Because the session JWT lives in `localStorage` (SEC-13), an XSS here is an account takeover.

**Fix.** `GHSA-wrjc-x8rr-h8h6` is only fixed in `7.18.0+`; there is no 6.x patch. Upgrade:

```bash
npm i react-router-dom@^7.18.7
```

Then re-run `npm run typecheck && npm run test:unit && npm run test:e2e`. v7 is API-compatible for the `BrowserRouter`/`Routes`/`useNavigate` surface used here, but verify: `src/App.jsx`, `src/contexts/FilterContext.tsx`, `src/pages/SolvePage.jsx`, `src/components/MockTest/MockTestShell.jsx`.

Regardless of version, harden the redirect sink:

```js
// SolvePage.jsx — reject protocol-relative / absolute / backslash paths
const isSafeInternalPath = (p) =>
  typeof p === "string" && p.startsWith("/") && !p.startsWith("//") && !p.includes("\\");
if (isSafeInternalPath(location.state?.returnTo)) navigate(location.state.returnTo);
```

**Implementation (landed)**

1. **Dependency bump.** `package.json` / `package-lock.json`: `react-router-dom@^7.18.7`, `dompurify@^3.5.0`. `npm audit --omit=dev` → `0` advisories.
2. **Shared route sanitiser** (`src/utils/routes.ts`):
   - `sanitizeInternalRoute(value, fallback)` rejects absolute and scheme URLs, protocol-relative `//host`, backslash and percent-encoded backslash (`/%5C`), control characters/newlines, and over-long values; anything not starting with a single `/` is rejected.
   - `sanitizeInternalSearch(value, fallback)` normalises a query string and rejects control characters.
   - `splitInternalRoute(value, fallback)` returns validated `{ pathname, search }` for `navigate()`.
3. **Applied at every sink:**
   - `src/utils/lastSession.js` — `readLastSession()` and `writeLastSession()` sanitise `route`/`exploreSearch`, so a hand-edited `localStorage` entry or an imported workspace backup cannot carry an off-site route into the router.
   - `src/utils/workspaceFile.js` — `lastSession` is sanitised on both snapshot export and import.
   - `src/App.jsx` — `handleResumePractice()` and `getLegacyRedirectTarget({ mode: "resume" })` use `splitInternalRoute()`, falling back to `/practice` when the stored route is unsafe.
   - `src/pages/SolvePage.jsx` — `handleBackToResults()` validates `location.state.returnTo` before navigating.
4. **React Router v7 behavioural fix.** v7 wraps navigations in `React.startTransition`, which exposed a latent URL↔filter sync loop in `src/contexts/FilterContext.tsx` (the hydrate and serialize effects rewrote each other's query strings, and a late-arriving `replace` navigation could resurrect pruned filters). Fixed with a pending-hydration marker, a bounded record of searches the provider itself wrote, and a `useNavigationType() === 'REPLACE'` guard so only genuine external/POP location changes are hydrated.
5. **Regression tests:** `src/utils/routes.test.js` (30 tests), `src/utils/lastSession.test.js` (13 tests), `src/pages/SolvePage.test.jsx` (unsafe `returnTo` never navigates off-origin), plus the existing `FilterContext.test.jsx` suite (55 tests) now covering the v7 transition ordering.

---

### SEC-02 — DOMPurify 3.3.1 has many sanitiser bypasses (High in this context)

**Status: PARTIALLY FIXED (2026-12-01).** Upgraded to `dompurify@3.5.0`; `npm audit --omit=dev` is clean. The recommended bypass-payload regression test is still outstanding.

**Evidence.** `dompurify@3.3.1` (installed) is affected by **20 advisories** up to `3.4.16`, including:

- `GHSA-v2wj-7wpq-c8vv` — XSS in DOMPurify (CVSS 6.1)
- `GHSA-crv5-9vww-q3g8` — `SAFE_FOR_TEMPLATES` bypass (CVSS 6.8)
- `GHSA-v9jr-rg53-9pgp` — prototype pollution → XSS (CVSS 6.9)
- `GHSA-76mc-f452-cxcm` — hook mutation pollutes `DEFAULT_ALLOWED_TAGS/ATTR` (CVSS 6.1)
- `GHSA-h8r8-wccr-v5f2`, `GHSA-39q2-94rc-95cp`, `GHSA-cjmm-f4jc-qw8r`, …

**Why High here.** DOMPurify is the *only* defence for every piece of HTML the app renders:

- `src/components/Question/Question.jsx:75`
- `src/components/QuestionDetail/DetailedSolutionView.jsx:76`
- `src/components/MockTest/MockTestQuestion.jsx:245,249,258,268`

All three call `DOMPurify.sanitize(...)` with `ADD_ATTR: ["data-lang", "style"]`. The content being sanitised is scraped question/solution HTML (GateOverflow, AptitudeBank, PDF ingestion), i.e. HTML from third-party sources that has never been trusted — several advisories affect the *default* configuration, not exotic options.

**Fix**

```bash
npm i dompurify@^3.5.0
```

Then add a regression test that feeds known bypass payloads (`<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>`) through the real component and asserts no `onerror`/`<script>` survives. Also consider dropping `style` from `ADD_ATTR` and moving the handful of needed inline styles to classes.

---

### SEC-03 — No security headers at all on production (Medium)

**Evidence.** Live response headers for `https://gateqa.in/`:

```
HTTP/1.1 200 OK
Server: GitHub.com
Via: 1.1 varnish
```

Missing: `Content-Security-Policy`, `X-Frame-Options` / `frame-ancestors`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`.

**Impact.**
- No CSP ⇒ any XSS (SEC-01/SEC-02/SEC-04) executes with full privileges and can read `localStorage`, which holds the Supabase session.
- No `X-Frame-Options` ⇒ the app is **frameable**, so clickjacking is possible (e.g. framing the practice page and overlaying "Sign in with Google" / "Solve" buttons).
- GitHub Pages does not let you set response headers. Two workable options:
  1. **Put Cloudflare (free) or another proxy in front** and add the headers via Transform Rules. This is the only way to get a real, header-based CSP with `frame-ancestors`.
  2. **Meta-tag CSP as an interim** in `index.html` (weaker — cannot express `frame-ancestors` and forces `'unsafe-inline'` because `index.html` has inline bootstrap scripts and GTM).

Minimum policy once GTM/GA/MathJax are accounted for:

```
default-src 'self';
script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com;
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src https://fonts.gstatic.com;
img-src 'self' data: https:;
connect-src 'self' https://*.supabase.co https://www.google-analytics.com https://*.google-analytics.com;
frame-ancestors 'self';
base-uri 'self';
object-src 'none';
```

Note: `img-src https:` is required today because question HTML can reference arbitrary image hosts (SEC-12).

---

### SEC-04 — MathJax is loaded from a third-party CDN at runtime, without SRI (Medium)

**Evidence.** `src/components/Math/MathRuntime.jsx:61-101` mounts `<MathJaxContext config={MATHJAX_CONFIG}>` and never passes `src` or any integrity option, so `better-react-mathjax@2.0.2` falls back to its default:

```
DEFAULT_V3_SRC="https://cdnjs.cloudflare.com/ajax/libs/mathjax/3.2.2/es5/tex-mml-chtml.js"
```

(`node_modules/better-react-mathjax/esm/MathJaxContext/MathJaxContext.js`)

**Impact.** A compromise of cdnjs (or of that specific package path) yields **arbitrary JavaScript on `gateqa.in`** for every visitor, with no CSP to stop it (SEC-03) and a session token in `localStorage` (SEC-13). MathJax 3.2.2 is also from 2022 and is not covered by `npm audit` because it is fetched at runtime rather than resolved from `package.json`. This contradicts the project's own "zero external hotlinks" principle (DEC-183), which currently only covers images.

**Fix.** Self-host. `mathjax-full@^3.2.2` is already present in `node_modules` (transitive dep of `better-react-mathjax`):

1. Copy the ES5 bundle into `public/vendor/mathjax/` (or emit it via a small `scripts/` step, and add it to `.gitignore` as a generated asset).
2. Pass it explicitly and use the renderer the config actually declares (`svg` in `MATHJAX_CONFIG`, so use the SVG bundle rather than CHTML):

```jsx
<MathJaxContext config={MATHJAX_CONFIG} src="/vendor/mathjax/tex-mml-svg.js">
```

3. Add it to the service-worker core cache so offline still works (`public/sw.js`).

---

### SEC-05 — CI runs repo code with deployment secrets and write permissions on pull requests (Medium)

**Evidence.** `.github/workflows/node.js.yml`

```yaml
on:
  push:    { branches: ["main"] }
  pull_request: { branches: ["main"] }
...
    env:
      VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}
      VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}
    permissions:
      contents: 'write'
      id-token: 'write'
      pages: "write"
...
    - run: npm ci
    - run: npm run test:unit
    - run: npm run build
...
    - uses: JamesIves/github-pages-deploy-action@v4
```

**Impact.**
- The `pull_request` job (`npm ci`, Vitest, Vite build) executes **arbitrary code from the PR** (package.json scripts, Vite config, test files, and every dependency's install script) while `VITE_SUPABASE_*` secrets are in the environment. Any pull request from a branch inside this repo can exfiltrate those secrets. (Fork PRs don't receive secrets, so the exposure requires an in-repo branch / collaborator account.)
- `contents: write` + `id-token: write` are granted to the **build job** rather than isolated to a deploy job. If any step is compromised it can push to the repo or mint an OIDC token.
- Third-party actions are pinned to **mutable tags** (`@v4`, `@v6`), so an upstream tag move/compromise executes unreviewed code with those permissions.

**Fix (recommended shape)**

1. Split into two workflows:
   - `pr-build.yml`: `on: pull_request`, **no secrets**, `permissions: contents: read`, runs typecheck/unit tests/build.
   - `deploy.yml`: `on: push: branches: [main]`, `permissions: contents: write, pages: write, id-token: write`, keeps the Supabase secrets, runs the build and deploys.
2. Pin every action to a full commit SHA with a version comment, e.g.
   `uses: actions/checkout@<40-hex-sha> # v6.0.0`.
3. Add `npm audit --omit=dev --audit-level=high` as a non-blocking (or blocking) CI step, and `--ignore-scripts` on `npm ci` if install scripts aren't needed.

---

### SEC-06 — Signups are open and 6 auth providers are enabled beyond the one the UI offers (Medium)

**Evidence.** `GET /auth/v1/settings` with the public anon key:

```json
{"external":{"anonymous_users":false,"email":true,"google":true, ...},
 "disable_signup":false,
 "mailer_autoconfirm":false,
 "passkeys_enabled":false,
 "sms_provider":"twilio"}
```

The app only ever calls `signInWithOAuth({ provider: "google" })` (`src/contexts/AuthContext.jsx:289-294`).

**Impact.** Anyone can hit `/auth/v1/signup` and/or `/auth/v1/otp` directly and:
- create unlimited accounts (each one gets a `user_progress` row),
- generate unlimited confirmation / magic-link emails through your Supabase project (email quota abuse; `mailer_autoconfirm:false` at least means they can't self-verify, but the send still happens and can be used to spray traffic at arbitrary addresses).

**Fix.** In Supabase → Authentication → Providers/Settings: disable **Email** signups (keep Google), or set `disable_signup = true` if you want invite-only. Optionally enable Supabase's built-in auth rate limits (default 30/hr/IP is generous for this app).

---

### SEC-07 — `.env` itself is not git-ignored (Low)

**Evidence.** `.gitignore:17-20` ignores `.env.local`, `.env.development.local`, `.env.test.local`, `.env.production.local`, but **not** `.env`, `.env.development`, `.env.production`, etc.

**Impact.** A developer who follows the very common convention of putting `VITE_SUPABASE_*` in `.env` commits credentials. Today only the anon key would leak (which is public by design), but the same file is where a `service_role` key would inevitably end up.

**Fix**

```gitignore
.env
.env.*
!.env.example
```

---

### SEC-08 — Unsanitised `dangerouslySetInnerHTML` in the editorial pages (Low)

**Evidence.** `src/pages/EditorialPage.jsx` lines 292, 378, 394, 420, 447, 454, 461, 465, 522, 536 render `richCopy`/table cells via `dangerouslySetInnerHTML` with no sanitiser.

**Impact.** Low today: the content comes from the hard-coded `src/data/editorialPages.js`, so only a committer can inject. It becomes a real XSS the day this copy moves to a CMS, JSON import, or MDX from a contributor.

**Fix.** Wrap with the already-imported-in-other-places DOMPurify helper, e.g. a single `sanitizeEditorialHtml()` in `src/utils/` used by all ten call sites, or stop using raw HTML and model the rich copy as structured nodes.

---

### SEC-09 — Dev-tool dependency advisories, including 4 "critical" (Low)

`npm audit` (full, including devDependencies): **50** advisories - 4 critical, 33 high, 9 moderate, 4 low. Production-only (`--omit=dev`): **0** after the 2026-12-01 fixes (was 4: SEC-01, SEC-02).

The criticals are all dev-only and reachable only via tooling that already executes repository code:

| Package | Advisory | Reached via |
|---|---|---|
| `cross-spawn` 7.0.0–7.0.6 | command injection on Windows spawning `.bat` | `@lhci/cli` → `puppeteer` |
| `proxy-addr` 1.1.0–2.0.7 | IP spoofing via IPv4-mapped IPv6 | `@lhci/cli` → express |
| `tinypool` `<=2.1.1` | prototype pollution → RCE | `vitest` |
| `vitest` `<=4.1.10` | (via tinypool) | dev |

Also notable dev-only: `rollup` arbitrary file write via path traversal (build), `postcss` XSS via unescaped `</style>` (build), `sharp`/libvips/libheif CVEs (image pipeline), `undici` (many), `lodash` prototype pollution (via lhci).

**Fix.** `npm audit fix` clears most of these inside the current semver ranges; a few (`vitest`, `@lhci/cli`) need a dev-tool major bump, so schedule that separately. None of them ship in `dist/`, so priority is low — but do it in its own commit so it doesn't get tangled with SEC-01/02.

---

### SEC-10 — No automated dependency or vulnerability process (Low)

`Get-ChildItem .github` returns only `workflows/node.js.yml`. There is no `dependabot.yml`, no `SECURITY.md`, no `npm audit` gate, no lockfile-integrity check, and no `CODEOWNERS` for workflow files.

**Fix.**
- `.github/dependabot.yml` with two ecosystems: `npm` (weekly) and `github-actions` (weekly). This alone would have caught SEC-01/SEC-02.
- `.github/workflows/security.yml` running `npm audit --omit=dev --audit-level=high` on `push` and a weekly schedule.
- `SECURITY.md` with a contact address that isn't the public issue tracker.
- `.github/CODEOWNERS` requiring review on `.github/workflows/**`, `package.json`, `package-lock.json`, `supabase/**`.

---

### SEC-11 — Data-driven `href` with no protocol allowlist (Informational)

`src/components/Question/Question.jsx:118` renders `<a href={question.link}>` straight from question data. React escapes the attribute, but it does **not** block `javascript:` URLs. Because these values come from build artifacts rather than runtime input, this is not currently exploitable — add a `safeExternalUrl()` helper (allow only `https:`, fall back to the GateOverflow search URL) as cheap insurance.

For contrast, `src/utils/solutionLink.js` already does this correctly: it parses candidate links with `new URL()` and requires `GATEOVERFLOW_HOST_RE` (lines 1, 148-215), so a `javascript:`/foreign-host `reference_link` is discarded. That is the pattern to reuse.

### SEC-12 — Question HTML can reference arbitrary remote images (Informational)

DOMPurify allows `<img src>` on any host. Since question stems are scraped, this means third-party tracking pixels inside question content, and it forces `img-src https:` in any CSP. Given DEC-183 ("zero external hotlinks"), add an image-host allowlist to the sanitiser (a `DOMPurify.addHook('afterSanitizeAttributes', …)` that rewrites non-`/question-images/` sources), or verify the mirroring pipeline (`scripts/mirror-gateoverflow-images.mjs`) covers 100% of stems and then hard-enforce it.

### SEC-13 — Supabase session JWT is persisted in `localStorage` (Informational)

`src/services/supabase.js:21-29` — `persistSession: true`, default storage. This is Supabase's standard behaviour (there is no cookie-based option in `supabase-js`), and the app has no server-side session to hijack beyond Supabase's own RLS. The consequence is that **any XSS is a full account takeover**, which is exactly why SEC-02/SEC-03/SEC-04 matter more than their nominal severity. No change required beyond those three.

### SEC-14 — Progress data is client-authored and unbounded (Informational)

`src/utils/cloudSyncManager.js` upserts `localStorage` contents (solved sets, notes, `progress_records`, mock history) into `user_progress`/`user_tracker` with only RLS enforcing ownership. A user can fabricate any progress, and can push large JSON payloads into their own row. This is an integrity/cost concern, not a confidentiality one — acceptable for a study app, but worth a size cap (`jsonb` length assertions or a `check (pg_column_size(...) < N)`) if the free tier's 500 MB becomes tight.

---

## 3. Verified-good controls (do not regress these)

| Check | Result | Evidence |
|---|---|---|
| No `service_role` key anywhere in repo or history | **Pass** | decoded `.env.local` JWT → `{"role":"anon"}`; `git log -S "SERVICE_ROLE_KEY"` clean; no `sk_`/JWT patterns matched across `src/`, `scripts/`, `public/`, `docs/`, `supabase/`, `.github/` |
| The gh-pages bundle only contains the **anon** key | **Pass** | JWT extracted from `origin/gh-pages` JS decodes to `role: anon` |
| `.env.local` is not committed | **Pass** | `git ls-files` shows only `.env.example` |
| Anonymous reads of user tables are denied | **Pass (live)** | `GET /rest/v1/{user_progress,profiles,user_tracker,sync_log}` with anon key → `401 {"code":"42501","message":"permission denied for table …"}` |
| Only the expected tables exist | **Pass (live)** | probes for `questions`, `feedback`, `reports`, `submissions`, `users`, `profiles_public`, `question_reports`, `sync_logs` → `PGRST205 not found`; schema hints expose only `profiles`, `user_progress`, `user_tracker`, `sync_log` |
| RLS policies are least-privilege and use `(select auth.uid())` | **Pass (repo)** | `supabase/migrations/20260901_user_tracker.sql:65-84`; matching `user_progress`/`profiles`/`sync_log` policies + grant revocations in `docs/supabase/supabase_security_audit_and_cleanup.sql` |
| `SECURITY DEFINER` function is hardened | **Pass** | `handle_new_auth_user()` sets `search_path = public` and is `revoke`d from `public, anon, authenticated` (audit SQL lines 15-38); the tracker trigger uses an empty `search_path` |
| Email auto-confirm is disabled | **Pass (live)** | `mailer_autoconfirm: false` |
| All question/solution HTML passes through a sanitiser | **Pass** | the only three `dangerouslySetInnerHTML` sinks for question data are `Question.jsx:138`, `DetailedSolutionView.jsx:152`, `MockTestQuestion.jsx:475/497/680` — all DOMPurify-wrapped |
| User notes cannot inject HTML | **Pass** | `src/components/Question/QuestionNotes.jsx:198` renders `{note}` as text inside `<p className="whitespace-pre-wrap">` |
| No `eval` / `new Function` / `document.write` | **Pass** | repo-wide grep in `src/` returns only two `window.open(..., "noopener,noreferrer")` calls |
| No reverse-tabnabbing | **Pass** | every `target="_blank"` in `src/` has a nearby `rel="noopener noreferrer"` (0 violations) |
| External links from question data are host-allowlisted | **Pass** (for discussion links) | `src/utils/solutionLink.js:1,148-215` parses with `new URL()` and requires `GATEOVERFLOW_HOST_RE`; only `question.link` (SEC-11) is unvalidated |
| Service worker does not cache authenticated API traffic | **Pass** | `public/sw.js:27-46` only runtime-caches same-origin static paths; `shouldRuntimeCache` rejects cross-origin, and no Supabase URL is listed |
| OAuth redirect is origin-pinned | **Pass** | `AuthContext.jsx:292` uses `redirectTo: window.location.origin` |
| Sign-out does not destroy local data | **Pass** | `AuthContext.jsx:305-312` only clears session state |
| JSON-LD injection is escaped | **Pass** | `SEOHead.jsx:192` escapes `<` to `\u003c`; prerender escaping is consistent (`scripts/prerender-seo-pages.mjs:342-352`) |

---

## 4. Prioritised remediation plan

| # | Action | Effort | Fixes |
|---|---|---|---|
| 1 | ~~`npm i dompurify@^3.5.0`~~ **done** — bypass regression test still to add | 30 min | SEC-02 |
| 2 | ~~`react-router-dom@^7.18.7` + internal-route validation on every redirect sink~~ **done** | 2–3 h | SEC-01 |
| 3 | Add security headers via Cloudflare (CSP with `frame-ancestors`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS) | 1 h | SEC-03 |
| 4 | Self-host MathJax (`src="/vendor/mathjax/tex-mml-svg.js"`) and add to SW cache | 1–2 h | SEC-04 |
| 5 | Split CI into PR-build (no secrets) + deploy (main only); SHA-pin actions | 1 h | SEC-05 |
| 6 | Disable Email signup in Supabase Auth (Google-only) | 5 min | SEC-06 |
| 7 | Fix `.gitignore` for `.env` | 1 min | SEC-07 |
| 8 | DOMPurify-wrap `EditorialPage.jsx` HTML; add `safeExternalUrl()` for `question.link` | 1 h | SEC-08, SEC-11 |
| 9 | `npm audit fix` (dev-only advisories), add Dependabot + `SECURITY.md` + CODEOWNERS | 1 h | SEC-09, SEC-10 |
| 10 | Add image-host allowlist hook to the sanitiser | 2 h | SEC-12 |

---

## 5. Unknowns / things this audit could not verify

1. **RLS enforcement on the authenticated path.** Anonymous access is denied by *grants*, which proves the audit SQL's step 6 ran, but only an authenticated request can prove `relrowsecurity` is `true` on `user_progress`/`profiles`/`sync_log`. Run `docs/supabase/supabase_security_audit_and_cleanup.sql` lines 125-151 in the SQL editor and confirm `rls_enabled = true` for all three, plus zero policies with `'public' = any(roles)`.
2. **Supabase project settings not exposed via the API:** JWT expiry (`iat`/`exp` in the anon key span ~10 years, which is expected for anon keys), per-IP auth rate limits, leaked-password protection, and redirect-URL allowlist contents. Verify in the dashboard that `https://gateqa.in` and `https://www.gateqa.in` (if used) are the only allowed redirect URLs — otherwise the OAuth flow can be pointed elsewhere.
3. **Google Cloud OAuth client configuration** (authorised JS origins / redirect URIs, consent-screen scopes). Not visible from the repo.
4. **`dist/` contents.** `dist/` is present locally but git-ignored; this audit verified `origin/gh-pages` contains only the anon key, not the full built bundle byte-for-byte.
5. **GitHub org-level settings:** branch protection on `main`, required reviews, secret scanning, Dependabot alerts, and Actions allow-list. Recommend enabling all of them.

---

## 6. Appendix — commands used

```powershell
# dependency advisories
npm audit --json --omit=dev
npm audit --json
npm audit fix --dry-run --omit=dev

# decode the shipped key (never print the key itself)
# -> {"iss":"supabase","ref":"mzulvslowjolwdqfldqo","role":"anon","iat":...,"exp":...}

# live authorization probe (anon key, read-only, limit=1)
curl -s -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
  "https://<project>.supabase.co/rest/v1/user_progress?select=*&limit=1"
# -> 401 {"code":"42501","message":"permission denied for table user_progress"}

# auth surface
curl -s -H "apikey: $ANON" "https://<project>.supabase.co/auth/v1/settings"
# -> disable_signup:false, email:true, google:true, mailer_autoconfirm:false

# production headers
curl -sI https://gateqa.in/
# -> only Server / Via

# source-level sweeps
#   dangerouslySetInnerHTML / innerHTML, eval / new Function / document.write,
#   target="_blank" without rel, localStorage usage, fetch() to absolute URLs,
#   high-entropy secret patterns, .env tracking, git history for service_role
```

Raw `npm audit` JSON artefacts were written to `scratch/npm-audit-prod.json` and `scratch/npm-audit-all.json` (`scratch/` is git-ignored).
