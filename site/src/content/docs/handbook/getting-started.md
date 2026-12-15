---
title: Getting Started
description: Clone, install verify tooling, invoke your first audit.
sidebar:
  order: 1
---

This guide takes you from cloning the repo to invoking your first audit — about 15 minutes if you have Node 20+ and a Claude account.

## Requirements

- **Node.js ≥ 20** for the local verify tooling (schema validation, link check, shipcheck audit).
- **Git** to clone the repo.
- **[Claude](https://claude.ai)** (or a compatible AI runner) with browser-navigation MCP tools to actually invoke an audit. The audits themselves are markdown rubrics — they don't execute natively.

## Clone and install

```bash
git clone https://github.com/dogfood-lab/interface-audits.git
cd interface-audits
npm install
```

`npm install` brings in the dev dependencies (`ajv`, `ajv-formats`, `fast-check`, `glob`, `@mcptoolshop/websketch-ir`, `@mcptoolshop/colab-compute`) used by the verify and shard-planning scripts.

## Run the verify tooling

```bash
npm run verify
```

This runs six checks in sequence:

1. **`verify:schemas`** — every `*-scorecard.json` under `audits/*/evidence/<run-id>/` validates against `shared/schemas/scorecard.base.schema.json`, `finding.base.schema.json`, and its audit-specific `audits/<audit>/schemas/finding.extensions.json` across all 8 audits — plus unique `audit_prefix` headers, section-key membership, exact `summary` severity/section counts, and `control-wiring-map.schema.json` + `CoverageLedger` for `handler-wiring`.
2. **`verify:hw`** — spins up the 10-control live `node:http` + `@mcptoolshop/websketch-ir` calibration harness (`10/10` controls, `7/7` failure classes caught, `0/3` false positives) and cross-verifies committed `handler-wiring` evidence bundles.
3. **`verify:links`** — every relative markdown link in every `*.md` file resolves to an existing file. Skips external links, anchors, and links inside fenced or inline code blocks.
4. **`npm test`** — runs property-based `fast-check` fuzz tests and `handler-wiring` calibration & zero-spend Colab T4 shard-planner unit tests (`npm run colab:plan` plans shards across multi-route portfolios offline at `$0.00`).
5. **`npm audit --audit-level=high`** — fails on any high or critical dependency vulnerability.
6. **`shipcheck audit`** — hard gates A–D of [the ship gate](https://github.com/dogfood-lab/interface-audits/blob/main/SHIP_GATE.md) must pass before any release is cut.

On a clean repo, all six exit 0.

## Invoke your first audit

The first audit is **Cognitive Load**. Tell Claude:

> Run cognitive-load audit on `<target-url-or-surface>`

Pick a target — a docs site, a dashboard, an internal tool. Claude will:

1. Walk the 8 sections of the rubric ([`audits/cognitive-load/RUBRIC.md`](https://github.com/dogfood-lab/interface-audits/blob/main/audits/cognitive-load/RUBRIC.md)).
2. Probe each section against your target's live state (via browser-navigation MCP tools).
3. Produce three outputs under `audits/cognitive-load/evidence/<run-id>/`:
   - `cognitive-load-findings.md` — the full finding report
   - `cognitive-load-scorecard.json` — per-section pass/warn/fail + summary
   - `remediation-priority-list.md` — findings ordered by severity × leverage

See [Usage](../usage/) for what to do with those outputs.

## Read past evidence

The repo ships with 13 completed audit runs across all 8 audits under `audits/<audit>/evidence/<run-id>/` — including four foundational runs in `audits/cognitive-load/evidence/`:

- **`audits/cognitive-load/evidence/pt0/`** — Pressure Test 0 on claude.ai (produced the v0.1 rubric patches)
- **`audits/cognitive-load/evidence/pt1-github-narrow/`** — Pressure Test 1 on GitHub's responsive layout (produced the v0.2 Section 5 taxonomy)
- **`audits/cognitive-load/evidence/pt2-outlook-doc-fallback/`** — Pressure Test 2 on Outlook's Simplified Ribbon (documentation-fallback calibration record)
- **`audits/cognitive-load/evidence/dogfood-1-research-os-handbook/`** — Dogfood Run 1 on the research-os handbook (`8` findings + `4` positive observations)
- **Sibling audit calibrations (`HW`, `LV`, `SR`, `CD`, `MA`, `AT`, `MO`)** — browse `audits/handler-wiring/evidence/{pt0-ai-jam-cockpit,pt1-charter-worlds-studio}/`, `audits/low-vision/evidence/pt0-mdn-aria/`, `audits/screen-reader-task/evidence/pt0-react-dev-learn/`, `audits/color-dependence/evidence/pt0-vscode-actions/`, `audits/motor-access/evidence/pt0-govuk-multi-step-form/`, `audits/ai-trust-surface/evidence/pt0-bing/`, and `audits/motion-sensitivity/evidence/pt0-linear/`.

Each run is three files. Start with `*-findings.md`.

## What's next

- **[Usage](../usage/)** — invoking audits in detail, reading scorecards, interpreting remediation lists
- **[Reference](../reference/)** — the rubric format, finding format, full load-displaced-to enum
- **[Architecture](../architecture/)** — how audits are structured, the lifecycle, the four-thing rule
