# Docs Index

This folder is the source of truth for engineering documentation in GateQA.

## Read first

1. `ARCHITECTURE.md`
2. `FRONTEND_GUIDE.md`
3. `DATA_PIPELINE.md`
4. `TESTING.md`
5. `KNOWN-LIMITATIONS.md`
6. `DATA-POLICY.md`

## Full map

- `ARCHITECTURE.md`
  - runtime architecture, 4-layer init model, context split
- `REPO_STRUCTURE.md`
  - filesystem layout and ownership map
- `FRONTEND_GUIDE.md`
  - filter behavior, hook contract, ProgressManager UX
- `DATA_PIPELINE.md`
  - historical repairs plus scrape/enrich/answers/validation/precompute flow
- `DEPLOYMENT.md`
  - build/deploy chain and workflow behavior
- `TESTING.md`
  - automated + manual QA strategy
- `PRE_PUSH_CHECKS.md`
  - push-time validation checklist and command sequence
- `CONTRIBUTING.md`
  - development guardrails and release bump rules
- `CHANGELOG.md`
  - index to monthly changelogs (`docs/changelog/CHANGELOG_YYYY_MM.md`) and pre-2027 archive (`docs/changelog/CHANGELOG_2026_ARCHIVE.md`); entries include `YYYY-MM-DD HH:MM IST` timestamps
- `KNOWN-LIMITATIONS.md`
  - intentional tradeoffs and known false negatives
- `DATA-POLICY.md`
  - persistence, backup, and transfer policy
- `QA_HARDENING_CHECKLIST.md`
  - release hardening checklist
- `ROADMAP_AND_DECISIONS.md`
  - future features, priorities, and product/technical decisions
- `BUG_BACKLOG.md`
  - open bugs, likely regressions, and triage notes
- `PYQ_GATEOVERFLOW_RECHECK_PLAN.md`
  - runbook for full GateOverflow PYQ presence and answer-coverage rechecks
- `generated/DATA_STATUS.md`
  - generated public-bank status snapshot and published-count summary

## Maintenance rule

Whenever behavior, scripts, workflows, or contracts change, update the relevant docs file in the same PR.
Question-bank imports/repairs and `INIT_CACHE_VERSION` bumps count as behavior changes for this rule.
Generated docs snapshots under `docs/generated/` should be regenerated from scripts, not edited by hand.
Local `.llm-memory/` notes are intentionally untracked, but if they exist in the workspace they should be refreshed from `docs/` when architecture, pipeline, testing, or deployment contracts change.
