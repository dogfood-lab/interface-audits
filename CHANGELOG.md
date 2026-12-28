# Changelog

All notable changes to **interface-audits** (the monorepo).

This file follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) and uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Per-audit changelogs live at `audits/<name>/CHANGELOG.md` and track each audit's rubric version independently of the monorepo version.

## [Unreleased]

## [0.5.0] - 2026-12-28

### Changed — Pre-Existing 7-Audit Fleet Modernization, Node 22 Standardization & Site/CI Hardening

- **Node 22 floor & lockstep runtime standardization (`#31`, `#27`, `#29`):**
  - Standardized `engines.node` to `>=22.0.0`, added `.nvmrc` (`22`), locked `@mcptoolshop/shipcheck@^1.0.10` in `devDependencies` with `verify.sh` using `npm ci`, and aligned `verify.yml`, `release.yml` (OIDC sandbox retry hardening), `CONTRIBUTING.md`, `SHIP_GATE.md`, and handbook docs.
  - Upgraded the Starlight handbook site to Astro `7.5.3` / Starlight `0.43.4` / `@mcptoolshop/site-theme@2.4.0` with light-mode emerald accents (`#25`), PR-gated `site` CI + `npm audit` checks (`0` vulnerabilities), and `pages.yml` audit verification (`#29`).
- **CLI, Colab shard planner & calibration reliability (`#28`, `#30`, `#32`):**
  - Fixed `scripts/colab-audit-shards.mjs` `minRateCuPerHr` budget math and `ColabSessionManager` `capCu: maxCu` wiring with strict CLI parsing (`#28`).
  - Hardened CLI entrypoints and verifier scripts (`verify-schemas.mjs`, `verify-links.mjs`, `verify-handler-wiring.mjs`) and fixed Windows symlink junction handling in `tests/fuzz.test.mjs` (`#30`).
  - Fixed the reference HTTP calibration server shutdown stall, deduplicated calibration runs, and expanded negative + secret-redaction + Colab shard test coverage (`#32`).
- **`8/8` extension schema + cross-field scorecard verification (`scripts/verify-schemas.mjs`, `#24`):**
  - Expanded AJV validation so **every** audit's `schemas/finding.extensions.json` (`CL`, `HW`, `LV`, `SR`, `CD`, `MA`, `AT`, `MO`) is enforced on every committed scorecard (widening `cognitive-load` `section_5_taxonomy` to accept `'n/a (<reason>)'` notes and `color-dependence` `contrast_pass_hue_fail` to `["boolean", "null"]` for non-color-pair process findings without mutating historical findings).
  - Added automated cross-field checks across all 13 scorecards: unique `audit_prefix` headers across `audits/*/README.md`, `finding.id` prefix conformance, `finding.section` / `secondary_section` membership in `scorecard.sections`, and exact `summary.{critical,high,medium,low}_count` + `summary.sections_{passed,warned,failed}` parity.
  - Corrected four hand-typed `summary` count typos in historical scorecards (`cognitive-load` `pt2-outlook-doc-fallback` `3H/3M`, `color-dependence` `pt0-vscode-actions` `6` warned sections, `low-vision` `pt0-mdn-aria` `4` Mediums, `screen-reader-task` `pt0-react-dev-learn` `6` Highs) and redacted four legacy machine-path strings in `original_rubric_note`.
- **Synchronized all 7 pre-existing audits (`README.md`, `RUBRIC.md`, `skill/SKILL.md`, `CHANGELOG.md`):**
  - Replaced leftover `Draft — not yet pressure-tested` body copy and footers across `low-vision`, `screen-reader-task`, `color-dependence`, `motor-access`, `ai-trust-surface`, and `motion-sensitivity` with their verified `Pressure-tested v0.1.0` PT0 records, added uniform `Sections` and `Evidence` tables across all 8 audits, and documented sibling boundaries with `handler-wiring` (`HW`).
  - Fixed `SKILL.md` contract drift: `low-vision` section key (`font_spacing_extensions` → `font_and_spacing`), `motor-access` extension field reference (`motor_access` → `interaction_cost_class`), `screen-reader-task` relative links (`../../shared/*` → `../../../shared/*`), `audit_id` prefix alignment (`sr-`, `cd-`, `at-`), and `color-dependence/README.md` citation alignment (removing dropped `Sajek 2025` and correcting `DaltonLens 2021`).
- **Security, Ship Gate & Handbook refresh (`SECURITY.md`, `SHIP_GATE.md`, `SCORECARD.md`, `site/`):**
  - Replaced bouncing `noreply` vulnerability email with GitHub Private Vulnerability Reporting (`/security/advisories/new`), documented indirect prompt-injection & destructive-control sandbox boundaries plus `npm audit signatures` OIDC provenance verification, and updated `SHIP_GATE.md` / `SCORECARD.md` (`47/50`) for public npm OIDC publishing.

## [0.4.0] - 2026-12-14

### Added — 8th Official Audit: Handler & Backend-Wiring Integrity (`HW`, Frozen `v0.1.0`)

- **`audits/handler-wiring/`** (`HW`, [issue #22](https://github.com/dogfood-lab/interface-audits/issues/22)) — catches **causal execution and transactional state-truth displacement**: interactive controls that pass DOM/WCAG scanners at rest yet drop user intent (`dead_control`), hit unimplemented routes (`unmapped_or_orphan_endpoint`), drift from backend payload/response schemas (`payload_contract_drift`), swallow `4xx`/`5xx`/storage/RPC errors (`swallowed_backend_error`), render false success confirmations (`false_optimistic_confirmation`), hang in unrecoverable spinners (`stuck_pending_spinner`), or fire duplicate non-idempotent writes (`unguarded_double_submit`).
  - **8 sections (`S1`–`S8`) & 12 protocol/empirical anchors (`[F1]`–`[F12]`):** Powered by `@mcptoolshop/websketch-ir@^2.3.2` content-addressed `WebSketchCapture` trees, text-invariant `structural_anchor` hashes, 4-tier `HandlerSignal` extraction, `diff(before, after)` dynamic modal/tab discovery, and 3-tier sandboxed Pass-B fault injection.
  - **Schemas & reference calibration verifier:** Added `audits/handler-wiring/schemas/control-wiring-map.schema.json`, `audits/handler-wiring/schemas/finding.extensions.json` (`failure_class`, `control_ref`, `receipts`, `$defs.CoverageLedger`), `scripts/verify-handler-wiring.mjs`, and `tests/handler-wiring.test.mjs` — spinning up a live 10-control `node:http` reference calibration server (`10/10` control coverage, `7/7` failure classes caught, `0/3` false positives) and cross-verifying committed evidence bundles.
  - **Zero-spend Colab T4 shard planner (`scripts/colab-audit-shards.mjs`):** Integrated `@mcptoolshop/colab-compute@^0.2.0` (`npm run colab:plan`) to bin-pack multi-route `control-wiring-map.json` portfolios across balanced `T4` shards offline at `$0.00`, refusing paid execution unless `--execute` and an explicit `--max-cu <cap>` budget guard are supplied.

### Pressure-tested & Frozen — PT0 + PT1 (`zero` rubric changes → `Frozen v0.1.0`)

| Run | Target | Coverage | Findings | Overall |
|---|---|---|---|---|
| `pt0-ai-jam-cockpit` | `@mcptoolshop/ai-jam-sessions@2.12.0` Browser Cockpit (`apps/cockpit`, `e4bf027f`) | `21/21` in-scope (`100.0%`, +1 exempt external) | 5 Observed (`3H / 2M`) + 1 OQ + 5 positive obs | **fail** |
| `pt1-charter-worlds-studio` | `charter-worlds@1.0.0-rc.1` React 19 Studio + Node HTTP/WS Server (`63b2564`) | `21/21` in-scope (`100.0%`) | 6 Observed (`4H / 2M`) + 0 OQ + 5 positive obs | **fail** |

PT1 exercised a distinct full-stack React Fiber + REST/CSRF + WebSocket + `PaidSpendModal` architecture with **zero rubric modifications**, advancing `audits/handler-wiring/` directly from `Draft` → `Pressure-tested` → **`Frozen v0.1.0`** per [`shared/audit-lifecycle.md`](shared/audit-lifecycle.md).

## [0.3.1] - 2026-12-08

### Security & Verification

- **OpenSSF Scorecard & Best Practices hardening:** Added `.github/workflows/scorecard.yml`, expanded `SECURITY.md` and `CONTRIBUTING.md`, and added the OpenSSF Best Practices Passing badge.
- **Supply-chain & CI pinning:** Hardened GitHub Actions workflows (`pages.yml`, `release.yml`, `verify.yml`) with SHA-pinned Node-24 actions, minimal `permissions`, Dependabot ecosystem coverage, and `npm audit` dependency updates (`glob`, `brace-expansion`, `fast-uri`).
- **Fuzz & verification improvements:** Added property-based fuzz tests (`tests/fuzz.test.mjs` with `fast-check`) and strengthened `scripts/verify-schemas.mjs`, `scripts/verify-links.mjs`, and `verify.sh` (including npm 11 shipcheck compatibility).

## [0.3.0] - 2026-06-14

### Added — 2 new Pressure-tested audits (study swarm → external verification → author → PT0)

Two audits authored and pressure-tested in one swarm, taking the family from 5 to **7 audits**. Both are **Pressure-tested v0.1.0** (PT0 landed, rubric unchanged) and are now in the [README](README.md) "Current audits" table.

- **`audits/ai-trust-surface/`** (`AT`) — forced trust, opaque AI behavior, no recovery from AI mistakes, no provenance. 8 sections (Source provenance · Reversibility · Inspection affordances · Confidence communication · Adaptation transparency · User control · Configuration cost · Evidence); **30 verified findings**; `at_trust_pattern` + `hax_phase` extension fields; reference-and-extend boundary with cognitive-load Section 4 — adopts its Critical precondition so it does not over-fire on generic unsourced output.
- **`audits/motion-sensitivity/`** (`MO`) — vestibular triggers, animation respect, `prefers-reduced-motion`, and the flash/seizure thresholds (the only physical-injury Critical in the repo). 7 sections (Animation · Loading motion · Vestibular trigger patterns · prefers-reduced-motion respect · Auto-playing media · Configuration cost · Evidence); **33 verified findings**; `mo_trigger_pattern` + `wcag_sc` extension fields; sibling-but-non-overlapping boundary with low-vision Section 5 (`forced-colors` vs `prefers-reduced-motion`).

### Pressure-tested — 2 PT0s, 2026-06-14

| Audit | Target | Findings | Overall |
|---|---|---|---|
| ai-trust-surface | Bing SSR search + 6 fetch-verified first-party AI-trust docs | 9 (5H / 4M), **4 Observed**, 2 OQ, 3 positive obs | **warn** |
| motion-sensitivity | linear.app (Path 2 — HTML + all 17 stylesheets) | 3 (1H / 2L), 4 OQ, 4 positive obs | **warn** |

Both pressure tests exercised the discipline rule **without over-firing — no Critical fired on either.** AT's Section 0 Critical-precondition was evaluated and correctly did not trigger (the one overclaim candidate, an Anthropic blog post, keeps its first-party copy qualified), and MO downgraded four findings on second pass (e.g. an opacity-only grid-dot field High → Low). The AT run's **Section 7 passed on a reproducible Bing misfire** — a query returned dictionary results while still rendering the "Content was generated with AI" label with no confidence cue — and its DuckDuckGo citation was validated for existence AND faithfulness against the cited Wikipedia source. An initial AT attempt against Perplexity 403-walled WebFetch and is retained as `audits/ai-trust-surface/evidence/pt0-perplexity/` (the doc-fallback that motivated a target-discovery study swarm → the fetchable Bing re-target).

### Grounding + external verification

Authored by a study swarm: **10 parallel research agents** (5 per audit) produced 77 candidate citations; **2 external-verifier agents** then ran the research-grounded-advisor protocol's Step-4 gate — a retrieval oracle (WebFetch against arXiv / DOI / W3C, family-independent) plus two decorrelated non-Claude groundedness families (`mistral-small:24b` + `granite4.1:30b`, reasoning-stripped, receiving only `{claim, source_title, abstract_snippet}`). Result: **63 verified KEEP findings** (AT 30, MO 33), 6 dropped, **0 fabricated, 0 flagged**. The oracle did real work — it dropped a Bisdorff-2013 prevalence claim because the retrieved source reports the *opposite*, caught a misattributed Si-2023 numeric, and baked in several year / author / URL corrections (preserved verbatim in the rubrics). Per-audit hardening + PT0 trails are in each audit's CHANGELOG.

## [0.2.0] - 2026-06-02

### npm

First release on npm under the `@dogfood-lab/interface-audits` package name. Published via OIDC Trusted Publishing from `release.yml` (no long-lived `NPM_TOKEN` secret), with Sigstore provenance attestation. `package.json` `"private": true` flag removed for this cut. The package ships the audit rubrics + skills + shared schemas as read-references; the `audit-cli` and `audit-mcp` runner artifacts remain separate future packages (ROADMAP TL-1 / TL-2).

### Pressure-tested — 4 PT0s, 2026-06-02

Same-day PT0 dogfood swarm on the 4 Draft audits authored earlier in the day. **All 4 audits advanced Draft → Pressure-tested.**

| Audit | Target | Findings | Sections | Overall |
|---|---|---|---|---|
| low-vision | MDN ARIA docs | 10 (2C / 4H / 3M) + 5 OQ | 1 pass · 5 warn · **2 fail** | **fail** |
| screen-reader-task | react.dev/learn | 13 (2C / 5H / 4M / 1L) + 5 OQ | 0 pass · 6 warn · **2 fail** | **fail** |
| color-dependence | microsoft/vscode GitHub Actions | 10 (1C / 4H / 5M) + 5 OQ | 0 pass · 5 warn · **1 fail** | **fail** |
| motor-access | GOV.UK Design System | 8 (0C / 2H / 2M / 4L) + 4 OQ + **12 positive observations** | 2 pass · 6 warn · 0 fail | **warn** |

Totals: 41 findings (5C / 15H / 14M / 5L), 19 open questions. All findings Inferred (Path 2 / WebFetch DOM-fallback — no live browser, AT, or simulator). 13 rubric-revision candidates surfaced and parked per the discipline rule (none load-bearing; each is a polish/refinement for a future PT2). Per-audit headline findings + parked candidates in each audit's CHANGELOG.

**Three headline catches across the 4 PTs:**

- **CD-03 on Primer (vscode-actions):** Primer's own design-token source ships a `light-protanopia-deuteranopia` theme override swapping green→blue and red→orange. *The vendor's own configuration is direct evidence the default red/green pair fails under CVD even when contrast passes* — the audit's central Contrast-Pass / Hue-Fail discriminator, observed in the wild.
- **LV-05 / LV-08 on MDN Yari:** zero `forced-colors` media queries in any MDN Yari CSS file. The canonical web-docs site silently breaks for users in Windows High Contrast Mode.
- **SR-08 / SR-10 on react.dev:** Sandpack's runtime-error pane has no `aria-live` region — a screen reader user gets no signal when their code throws.

The MA result on GOV.UK (0 fails, 12 positive observations) is the calibration anti-control: the audit produces honest bounded findings on a motor-access-conscious design system without inventing drama. Same shape as cog-load's Dogfood-1 result.

### Added — 4 Draft audits (2026-06-02)

- **`audits/low-vision/`** (`LV`) — visual access under real density. 8 sections; 25 research-grounded findings; reference-and-extend boundary with cognitive-load Section 1.
- **`audits/screen-reader-task/`** (`SR`) — task continuity and completion through a screen reader; the validity-vs-completion boundary rule is the load-bearing framing. 8 sections; 21 findings; AT/browser-pair extension field.
- **`audits/color-dependence/`** (`CD`) — meaning conveyed by color alone; the Contrast-Pass / Hue-Fail boundary is the discriminator from WCAG 1.4.3 contrast scans. 7 sections; 18 findings; CVD-class + simulation-confirmation extension fields.
- **`audits/motor-access/`** (`MA`) — interaction cost (exclusion vs cost) for motor-impaired users. 8 sections; 29 findings; `interaction_cost_class` extension field.

Each Draft ships the full four-thing skeleton (Rubric + Skill + Schema + PT0 candidate shortlist) minus evidence. Per the lifecycle ([`shared/audit-lifecycle.md`](shared/audit-lifecycle.md)), they are **not listed in the [README](README.md) "Current audits" table** until at least one pressure test runs.

Authored by a parallel study swarm (16 research agents → 4 same-stage verifiers → 4 author agents) then hardened by an external-verifier pass: a retrieval oracle (WebFetch, family-independent) and a decorrelated different-family LLM lens (Mistral + IBM Granite via Ollama). The oracle caught **one fabricated DOI** (CD F13 — resolved to a 2024 dental paper, not the stated CVD work) and five misattributions/title errors; all corrected before commit. The LLM lenses produced only false positives, again validating the research-grounded-advisor protocol's prior receipt that parametric LLMs miss what retrieval catches. Per-audit hardening trails are recorded in each audit's CHANGELOG.

## [0.1.0] - 2026-05-12

### Added

- Initial public release of the `interface-audits` monorepo at `dogfood-lab/interface-audits`.
- **First audit:** `audits/cognitive-load/` imported at rubric version `0.2.0` (Frozen + Dogfooded once). See [`audits/cognitive-load/CHANGELOG.md`](audits/cognitive-load/CHANGELOG.md) for that audit's history.
- **Shared norms** under `shared/`:
  - [`audit-lifecycle.md`](shared/audit-lifecycle.md) — 5-state machine (Draft → Pressure-tested → Frozen → Dogfooded → Revised)
  - [`evidence-states.md`](shared/evidence-states.md) — Observed / Inferred / Open question
  - [`severity-model.md`](shared/severity-model.md) — Critical / High / Medium / Low + 1-Critical-or-3-Highs section-Fail threshold
  - [`finding-format.md`](shared/finding-format.md) — finding contract + load-displaced-to enum
  - [`pressure-test-protocol.md`](shared/pressure-test-protocol.md) — PT vs dogfood, setup, procedure, exit criteria
  - [`schemas/finding.base.schema.json`](shared/schemas/finding.base.schema.json) and [`schemas/scorecard.base.schema.json`](shared/schemas/scorecard.base.schema.json) — JSON Schema for findings + scorecards
- **Four-thing rule** for official audits: Rubric + Skill + Schema + Evidence.
- **Brand asset** (`.brand/readme.png`) and README header wired with logo + badges + threat model + footer.
- **Quality gates** (Phase 0 shipcheck): SECURITY.md, LICENSE (MIT), SHIP_GATE.md, SCORECARD.md, verify.sh.
- **CI workflow** (`.github/workflows/verify.yml`) running schema validation, markdown lint, link check, and shipcheck audit on every push and PR.
- **Dependabot configuration** for GitHub Actions and npm ecosystems.
- **Repository metadata** — public, MIT-licensed, topics set, homepage pointing to GitHub Pages.

### Security

- Documented threat surface in [`SECURITY.md`](SECURITY.md): skills perform network egress only to the user-supplied target URL; evidence files are local-only; no telemetry; no secret handling.
- Per-audit `private_content_captured: false` field on the scorecard schema documents whether a run captured sensitive content before commit.

[Unreleased]: https://github.com/dogfood-lab/interface-audits/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/dogfood-lab/interface-audits/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/dogfood-lab/interface-audits/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/dogfood-lab/interface-audits/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/dogfood-lab/interface-audits/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/dogfood-lab/interface-audits/releases/tag/v0.1.0
