# Roadmap

This file is the forward plan for `interface-audits`. It is **not** a marketing roadmap; it is the working punch list for "what we pick up when we sit back down at this repo."

Maintenance rule: when a roadmap item ships, **move it to `CHANGELOG.md`** under the version that shipped it; remove it from here. The roadmap should always reflect "what's pending," never "what we did."

---

## Vision

A library of audits that catch the user-burden failures **generic accessibility scanners miss**. Scanners catch WCAG violations. Each audit in this library catches a specific shape of failure that passes scanners but still imposes real cost on users.

Each audit ships four things — Rubric, Skill, Schema, Evidence — and advances through five lifecycle states — Draft → Pressure-tested → Frozen → Dogfooded → Revised. **No evidence, no official audit.**

---

## Current state (v0.4.0)

| Audit | State | Catches | Calibration evidence |
|---|---|---|---|
| cognitive-load | Frozen v0.2 + Dogfooded once | Load displacement, hidden complexity, AI trust burden, state-shift failure | PT0, PT1, PT2-doc-fallback, Dogfood-1 |
| handler-wiring | Frozen v0.1.0 (PT0 + PT1, 2026-12-14) | Dead controls, orphan endpoints, payload drift, swallowed backend errors, false optimistic confirmations, stuck spinners, unguarded double-submits (`@mcptoolshop/websketch-ir`) | 10-control live `node:http` reference calibration (`7/7` caught, `0/3` FPs) + PT0 (`ai-jam-sessions` Cockpit, 5 findings) + PT1 (`charter-worlds` Studio, 6 findings, 0 rubric changes) |
| low-vision | Pressure-tested v0.1.0 (PT0 on MDN ARIA, 2026-06-02) | Visual access under real density (zoom/reflow, contrast on photos & charts, focus under custom themes, spatial orientation, magnifier behavior) | PT0 — 10 findings (2C/4H), exercised 4/4 hard-failure patterns; rubric unchanged |
| screen-reader-task | Pressure-tested v0.1.0 (PT0 on react.dev/learn, 2026-06-02) | Task continuity and completion through a screen reader — not just ARIA validity | PT0 — 13 findings (2C/5H), exercised 3/4 hard-failure patterns; rubric unchanged |
| color-dependence | Pressure-tested v0.1.0 (PT0 on microsoft/vscode GitHub Actions, 2026-06-02) | Meaning conveyed by color alone, including the contrast-pass / hue-fail boundary scanners cannot see | PT0 — 10 findings (1C/4H), exercised 3/5 hard-failure patterns; direct CP-HF evidence from Primer's own token source; rubric unchanged |
| motor-access | Pressure-tested v0.1.0 (PT0 on GOV.UK Design System, 2026-06-02) | Interaction cost for motor-impaired users (keyboard path, target size, drag dependence, timeout pressure, undo) | PT0 — 8 findings + 12 positive observations (0C/2H), overall **warn**; calibration result on a healthy target; rubric unchanged |
| ai-trust-surface | Pressure-tested v0.1.0 (PT0 on Bing SSR + first-party AI-trust docs, 2026-06-14) | Forced trust, opaque AI behavior, no recovery from AI mistakes, no provenance | PT0 — 9 findings (5H/4M), 4 Observed, Section 7 passed on a reproducible Bing misfire; overall **warn**; rubric unchanged |
| motion-sensitivity | Pressure-tested v0.1.0 (PT0 on linear.app, 2026-06-14) | Vestibular triggers, animation respect, prefers-reduced-motion, flash/seizure thresholds | PT0 — 3 findings (1H/2L) + 4 positive observations (0C); overall **warn**; rubric unchanged |

The 4 new audits were authored by a parallel study swarm (16 research agents → 4 verifier agents → 4 author agents), hardened by a two-stage external-verifier pass (retrieval-oracle WebFetch against arXiv/DOI/W3C — caught 1 fabricated DOI and 5 misattributions; plus a decorrelated different-family LLM lens, which produced only false positives), and then **pressure-tested** by a 4-target dogfood swarm on 2026-06-02. PT0 produced 41 findings total (5 Critical, 15 High, 14 Medium, 5 Low, 19 open questions) on real public targets. **All 4 audits advanced Draft → Pressure-tested in the same day.** 13 rubric-revision candidates were surfaced across the 4 PT0s and are parked per the discipline rule — none load-bearing — for a future PT2 that produces calibrating evidence. The PT0 evidence is in each audit's `evidence/pt0-<target>/`.

---

## Near-term — next sit-down

### NT-1 · Pressure Test 3 → cognitive-load v0.3

The `simple_mode_removes_power` hard-failure pattern remains uncalibrated. PT2 was Outlook Simplified Ribbon (doc-fallback) and produced no live-observed Removed case. v0.3 candidate sub-split (`removed_with_workaround` High vs `removed_without_equivalent` Critical) is parked.

**Target shortlist, ranked by likely calibration value:**

1. **Mobile vs desktop GitHub / Slack / Notion** — strong chance of real admin/workflow/review gaps named by the vendor.
2. **A product with explicit "Basic editor" vs "Advanced editor"** — best conceptual fit if a clean example exists.
3. **Android Easy Mode / Samsung Easy Mode** — strong OS-level "simplified mode removes power" candidate.
4. **SaaS Free vs Pro tier** — clean "feature unavailable" evidence; weakest cognitive-load fit (pricing-tier removal isn't quite the same as simplification).

**Exit criteria:** at least one Section 5 finding classified `removed` with severity assigned per the sub-split, observed live (not via vendor docs).

### NT-2 · Close OQ-01 (Lighthouse / axe scanner pass)

Carried forward through PT0, PT1, PT2-doc-fallback, Dogfood-1. Section 1 (Measurable Defaults) cannot fully Pass without quantitative WCAG conformance numbers. Plan: add `npm run verify:wcag` step that runs Lighthouse + axe-core against the repo's own handbook URL, attaches a JSON report to `audits/cognitive-load/evidence/<run-id>/scanner-pass.json`. Treat scanner output as Section 1 measurement, not Section 1 judgment.

### NT-3 · Second-PT freeze candidate for the 6 newer audits

PT0 done for LV/SR/CD/MA on 2026-06-02 and for AT/MO on 2026-06-13/14 (see *Current state* above). All six are now at **Pressure-tested v0.1.0** — the next state transition is **Pressure-tested → Frozen**, which per [`shared/audit-lifecycle.md`](shared/audit-lifecycle.md) requires a *second* PT where the rubric did NOT change.

Two paths forward, per audit (advisor's call, not a hard sequence):

**A. Apply the parked PT0 candidates → cut v0.2.** Each PT0 surfaced 3–4 revision candidates (see per-audit CHANGELOGs). Applying any one promotes the rubric Pressure-tested → **Revised** at `v0.2`. Worth doing where a candidate is genuinely load-bearing — e.g. CD RC-CD-03 (formalize the palette-swap rule with Primer's `light-protanopia-deuteranopia` theme as the live exemplar) is a clean v0.2 cut.

**B. Run a second PT (PT1) on a different target, aiming for no-rubric-change → Freeze.** This is the path cog-load took (PT1 GitHub → froze at v0.2 after the PT1 patches; PT2 doc-fallback then dogfooded). Second-PT candidates from the rubric strengths:
- **LV PT1** on a target with **live forced-colors / WHCM behavior** (since MDN's lack of any `forced-colors` query was the headline finding, a target that *does* use forced-colors is the next calibration step).
- **SR PT1** on a route-driven SPA with **a working live-region implementation** (calibrate against a passing example, not just react.dev's failures).
- **CD PT1** with **a qualified CVD simulator on a live session** (close out PT0's Section 4 open question — the methods gate is currently unexercised).
- **MA PT1** on a **live service with an actual session timeout** (GOV.UK pattern docs were silent on timeouts; calibrate Section 3 against a real one).
- **AT PT1** on a **live signed-in AI surface where a wrong/fabricated answer can be triggered and its citations inspected end-to-end** (converts the PT0 open questions AT-OQ-01/02 to Observed; the Bing PT0 reached Section-7 via a misfire, but faithfulness-on-failure is still an open question).
- **MO PT1** on a **motion-heavier target with flashing media** — run a PEAT pass to exercise the Section 0 seizure Critical on real evidence, and a live-browser run with the OS Reduce Motion toggle flipped to resolve the JS/WAAPI-reintroduction open questions the linear.app CSS-only fetch could not.

### NT-4 · Close the open questions PT0 left on the table

19 open questions across the 4 PT0s (LV 5, SR 5, CD 5, MA 4). Most need live AT, live browser zoom, or a qualified CVD simulator — i.e. the live-session capabilities the Path 2 / WebFetch DOM-fallback couldn't provide. A natural second wave is a single live-session run per audit that resolves the parked open questions and either promotes them to confirmed findings or retires them.

---

## Audit family — medium-term

Each audit declares the same three header fields in its README: `state:`, `audit_prefix:`, `catches:`. Each audit adds its own extension schema; it does not redefine base fields.

The four Draft audits (`low-vision`, `screen-reader-task`, `color-dependence`, `motor-access`) authored 2026-06-02 used to live here as proposals; they are now Pressure-tested in the repo. The two remaining proposals — **AI Trust Surface** (`AT`, 8 sections) and **Motion Sensitivity** (`MO`, 7 sections) — were authored and pressure-tested on 2026-06-13/14 (study swarm → external citation verification → author → PT0) and **shipped in v0.3.0**. See **Current state** above and [`CHANGELOG.md`](CHANGELOG.md) for their hardening + PT0 trails.

There are no outstanding audit-family proposals. New audits are added one at a time, with a research-grounded rubric and a real calibration target — not by speculation. When a concrete surface justifies the next audit (a notifications / interruption-cost audit, a privacy / consent-surface audit, or a motion-sensitivity sibling, for example), it earns a proposal in this section first, then a study-swarm grounding pass, then a PT0.

---

## Tooling — long-term

### TL-1 · Runner CLI

Currently audits are invoked by asking Claude "Run cognitive-load audit on `<target>`." A real CLI replaces that with `audit run cognitive-load --target <url>` and produces evidence files directly. Probably `@dogfood-lab/audit-cli` on npm. Removes the `"private": true` flag on `package.json` when this lands. Triggers `SHIP_GATE.md` "Future applicability" items — re-check A5 / A6 / B2 / B3 / C4 / C5.

### TL-2 · Runner MCP server

An MCP server that exposes each audit as a tool. Claude (or any MCP-compatible runner) invokes it natively without prompt-engineering. Probably `@dogfood-lab/audit-mcp` on npm. Triggers `[mcp]`-tagged shipcheck items — re-check A7 / A8 / B4 / B5 / C6.

### TL-3 · Schema v2

Candidates that have accumulated and need a real version cut:

- Section 5 sub-shape split (`removed_with_workaround` / `removed_without_equivalent`) — adopt after PT3 produces live-observed Removed evidence
- `vendor_documented` field on Inferred findings (for doc-fallback runs — flag that the inference is from vendor docs not framework class)
- Audit-prefix collision check (across all audits at validation time)
- Optional `screenshot_refs[]` field on findings for evidence file references

### TL-4 · Self-audit cadence

The repo's own handbook should be re-audited by its own cognitive-load audit on a schedule — quarterly, or after substantial structural changes. Already mentioned in `.github/workflows/verify.yml` as a reminder; should become a `.github/workflows/self-audit.yml` that creates an issue listing findings (not a PR — findings inform manual remediation).

### TL-5 · WCAG 3.0 alignment

W3C WCAG 3.0 is in working draft and will eventually supersede WCAG 2.x. When it stabilizes, the "Measurable Defaults" section of cognitive-load (and the Low-Vision audit's full doctrine) will need to evolve. Park until WCAG 3 hits Candidate Recommendation status.

### TL-6 · Translations for handbook pages

Currently only `README.md` is translated. As the handbook grows, the 7 Starlight pages may need translations too. Polyglot-mcp handles it locally on TranslateGemma 12B. Not urgent until the handbook content matures.

---

## Process rules (load-bearing)

These are the rules that keep the audit honest. Carried forward from doctrine ratchets earned during v0.1.0:

1. **Never apply `v0.x → v1.0.0` mechanically.** That rule was written for mcp-tool-shop-org tool repos shipping their first stable release. A new monorepo or audit at v0.1.0 stays at v0.1.0 until breaking changes warrant a major bump. v1.0.0 is reserved for "schema and shared norms are stable enough that breaking changes warrant a major bump."

2. **Verify scripts must be real, not stubs.** `scripts/verify-schemas.mjs` and `scripts/verify-links.mjs` are working AJV + filesystem validators. Anything new added to the repo should be schema-valid and link-clean on every PR. The verify pipeline caught two real bugs in v0.1.0 evidence; that's the floor.

3. **`Inferred` is the brake against overclaiming.** A pressure test designed to find a specific failure shape (e.g. "find a Removed-power case") is at structural risk of over-fitting. Start findings at the most conservative evidence state and re-check after the run completes. Reclassification on second pass is the audit working, not the audit failing.

4. **SKIP items get applicability reasons + a Future applicability punch list.** Don't blanket-SKIP "because it's just docs." Don't write "N/A." Treat SKIP'd `[mcp]` `[cli]` `[vsix]` `[desktop]` items as a working list of "re-check when this surface ships." `SHIP_GATE.md` has the table.

5. **Translations run locally.** Per `~/.claude/CLAUDE.md` standing rule. Advisor sessions have permission; Sonnet kickoff sessions defer to user. Either way: never inside Claude's context.

6. **Each audit must declare what it catches.** README header line: `catches: <one-line description>`. If an audit can't crisply name what burden it catches that generic scanners miss, it's not ready for Draft state.

7. **Past evidence is frozen.** When a rubric advances, evidence from past runs is not rewritten. Each `evidence/<run-id>/` is a historical record of what the rubric caught at that point in time. Use `original_rubric_note` field if the rubric path moved (as it did during the migration into the monorepo).

---

## Pressure-test cadence rule

| To enter state | Required |
|---|---|
| Pressure-tested | At least 1 PT in `evidence/<pt-id>/` |
| Frozen | A PT where the rubric did **not** change |
| Dogfooded | At least 1 dogfood run with no rubric change |
| Revised (new version) | A PT or dogfood produced calibrating evidence |

A pressure test that revises the rubric earns a new minor version. A dogfood run that triggers a rubric change is a signal to elevate it to a pressure test and run again with the PT framing.

---

## External dependencies (parked, monitor)

- **WCAG 3.0** — W3C working draft. When it stabilizes, revisit Measurable Defaults across audits.
- **Microsoft HAX Toolkit** (Amershi et al. CHI 2019, "Guidelines for Human-AI Interaction") — informs AI Trust Surface audit doctrine. 18 guidelines across four phases (Initially / During interaction / When wrong / Over time).
- **Apple Human Interface Guidelines (Accessibility section)** and **Google Material Design (Accessibility)** — informs platform-specific extensions of Low-Vision / Motor Access audits.

---

## How to use this roadmap when sitting back down

1. **Pick a near-term item** (NT-1, NT-2, NT-3) and load the relevant context. Most of the context lives in `audits/cognitive-load/evidence/` (calibration records) and `shared/` (norms).
2. **If picking up a new audit:** read `shared/pressure-test-protocol.md` first, then `audits/cognitive-load/RUBRIC.md` as a reference implementation. Author the new audit's `RUBRIC.md` in `audits/<name>/` with `state: Draft` in the README header.
3. **If picking up tooling (TL-*):** scan `SHIP_GATE.md` "Future applicability" — those SKIP'd items become the work surface when the tooling ships.
4. **When something ships, move its entry from this file to `CHANGELOG.md`** under the version that shipped it. The roadmap stays a working list.

---

*Last updated: 2026-12-14. v0.4.0 ship state (8 official audits: cognitive-load and handler-wiring Frozen; low-vision, screen-reader-task, color-dependence, motor-access, ai-trust-surface, and motion-sensitivity Pressure-tested).*
