# Deployment

GateQA deploys as a static site to GitHub Pages.

Live URL: `https://gateqa.in/`

## Build artifact requirements

- `dist/.nojekyll`
- `dist/calculator/calculator.html`
- `dist/question-bank-manifest.json`
- `dist/question-search-index.json`
- `dist/question-detail-shards/*.json`
- `dist/questions-with-answers.json`
- `dist/data/answers/*.json`
- `dist/logo.png`

## Build command

```bash
npm run build
```

Current build chain:

1. `node scripts/precompute-subtopics.mjs`
2. `node scripts/build-public-artifacts.mjs`
3. `node scripts/deployment/sync-calculator.mjs --public`
4. `vite build`
5. `node scripts/deployment/ensure-nojekyll.mjs`
6. `node scripts/deployment/sync-calculator.mjs --dist`

## Hosting configuration

- `vite.config.js` base is `/`.
- `package.json` homepage is `https://gateqa.in/`.
- runtime static fetches use `import.meta.env.BASE_URL`.

## Environment variables & secrets (Authentication & Cloud Sync)

For production deployments on GitHub Pages (`https://gateqa.in/`), configure the following variables under **GitHub Repository Settings → Secrets and variables → Actions**:

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | Variables / Secrets | Public Supabase project URL (`https://<project-ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Variables / Secrets | Browser-safe Supabase Anonymous/Public API Key |

> 💡 **Graceful Fallback:** If these variables are not configured, Vite builds still succeed completely and GateQA operates in 100% functional Guest Mode. Adding them enables optional Google Sign-In and cloud sync on production.

## CI/CD workflows

### `.github/workflows/node.js.yml`

- triggers: `push` and `pull_request` on `main` (with workflow concurrency cancelling superseded PR runs while keeping `main` deploys serialized)
- permissions & secret isolation:
  - workflow default `permissions: contents: read`
  - `test_and_build` job (`permissions: contents: read`, `persist-credentials: false`): checks out, runs on `ubuntu-24.04` / Node 24 (`FORCE_JAVASCRIPT_ACTIONS_TO_NODE24=true`), and gates `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` injection plus `Verify production auth configuration` strictly to `push` on `refs/heads/main` so PRs (including external fork PRs without secrets) build and test in Guest Mode fallback
  - `test_and_build` runs `npm ci`, `npm run test:unit`, `npm run qa:validate-data`, `npm run build`, Playwright Chromium install, `npm run test:e2e`, `npm run qa:a11y:axe`, `npm run qa:validate-bundle-budget`, `npm run qa:validate-landing-network`, `npm run lighthouse:mobile`, and `npm run qa:validate-public-parity`, verifies `.nojekyll`, `CNAME`, calculator bundle, self-hosted MathJax bundle, and generated public artifacts, archives `dist/` into `gateqa-dist.tar`, and uploads it as `gateqa-dist` (`retention-days: 1`) on `push` to `main` (preserving `.nojekyll` and colon-containing prerendered SEO paths such as `go:1000/index.html` that `actions/upload-artifact` otherwise rejects)
  - `deploy` job (`needs: test_and_build`, `if: github.event_name == 'push' && github.ref == 'refs/heads/main'`, `permissions: contents: write, pages: write, id-token: write`): checks out with `persist-credentials: false`, downloads and extracts `gateqa-dist.tar` into `dist`, re-verifies `.nojekyll`, `CNAME`, calculator, MathJax, prerendered question pages, and generated public artifacts, and deploys `dist` to `gh-pages` via `JamesIves/github-pages-deploy-action`
- action pinning: all third-party actions (`actions/checkout` v6.1.0, `actions/setup-node` v6.5.0, `actions/upload-artifact` v7.0.2, `actions/download-artifact` v8.0.2, `JamesIves/github-pages-deploy-action` v4.9.0) are pinned to immutable 40-character commit SHAs

### `.github/workflows/gate-question-pipeline.yml` (Retired in DEC-242)

- removed in DEC-242 to prevent unverified automated scrapes, cron issue noise, and race conditions with manual curation runbooks
- run `scripts/pipeline/*.mjs` locally per `docs/DATA_PIPELINE.md` when ingesting a new exam year

## Manual deploy

```bash
npm run build
npx gh-pages -d dist
```

Alternative:

```bash
git subtree push --prefix dist origin gh-pages
```

## Manual data refresh deploy

When a year is imported locally instead of through GitHub Actions:

1. run the relevant `scripts/pipeline/*.mjs` stages
2. confirm `audit/validation-report-{year}.json` passes
3. run `npm run build`
4. publish the generated `dist/` folder with the normal GitHub Pages flow

For the exact data-ingestion sequence, use `docs/DATA_PIPELINE.md`.

## Pre-deploy checklist

- [ ] `npm run build` succeeds.
- [ ] generated public artifacts are refreshed (`question-bank-manifest.json`, `question-search-index.json`, `docs/generated/data-status.json`).
- [ ] generated detail shards are refreshed under `public/question-detail-shards/`.
- [ ] if aptitude data changed, `public/aptitude-search-index.json`, `public/data/aptitude/`, and referenced `public/images/aptitude/` are refreshed and aptitude QA gates pass.
- [ ] if this deploy includes a manual data import, `audit/validation-report-{year}.json` shows `passed: true`.
- [ ] Precompute output was generated (`src/generated/subtopicLookup.json` in build workspace).
- [ ] `dist/.nojekyll` exists.
- [ ] `dist/calculator/calculator.html` exists.
- [ ] `dist/question-bank-manifest.json`, `dist/question-search-index.json`, and `dist/question-detail-shards/*.json` exist.
- [ ] required question/answer JSON files exist in `dist`.
- [ ] base path and live URL are aligned.

## Post-deploy smoke checks

- [ ] app loads without blank screen
- [ ] landing loads before practice entry without pulling the full bank on the critical path
- [ ] practice entry fetches the search index and answer lookups without downloading the full bank
- [ ] the first opened practice question resolves from the matching detail shard
- [ ] filters open and apply
- [ ] share deep-link works
- [ ] calculator button and `Ctrl+K` work
- [ ] ProgressManager export/import controls visible in filter sidebar

## Lighthouse check

```bash
npm run build
npm run lighthouse:mobile
```

Current assertions:

- performance >= 0.80 (warn)
- accessibility >= 0.95 (error)
- LCP <= 3500 ms (warn)
- CLS <= 0.1 (error)

## Troubleshooting

### JSON/asset 404s

- verify `base: '/'` in `vite.config.js`

### Missing generated lookup

- run `npm run precompute`
- confirm `src/generated/subtopicLookup.json` exists in local workspace

### Calculator missing

- verify root `calculator/` exists
- rerun `npm run build`

### Missing `.nojekyll`

- rerun `npm run build` (helper script creates it)
