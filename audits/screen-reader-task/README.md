state: Pressure-tested v0.1.0 (PT0 on react.dev/learn, 2026-06-02)
audit_prefix: SR
catches: task continuity and completion through a screen reader (landmark quality, action discoverability, task-path continuity, dynamic-update handling, error recovery) — not just ARIA validity

# Screen Reader Task Audit

## What burden this catches

This audit catches interfaces that pass ARIA validators but still cannot be *finished* with a screen reader — forms that read as valid but cannot be submitted, single-page apps that swap views and leave the screen reader behind, dynamic updates that fire into a region nobody hears, errors the user cannot perceive, and modals that leak the page behind them.

Automated checkers answer "is the ARIA valid?" This audit answers "can a screen reader user complete the task?" — find what to do, do it, recover when it fails, and always know where they are.

The audit's law:

> A screen reader experience is not accessible because it is valid. It is accessible only when an assistive-technology user can **complete the task** — find what to do, do it, recover when it fails, and always know where they are. Valid ARIA that does not complete the task is not access. It is the appearance of access.

## The discriminator from axe / ARIA validators

Axe and the other validators check ARIA **validity**: does the role exist, is the attribute spelled right, is the accessible name non-empty. This audit checks whether the experience **completes the task** — a fundamentally different question. A screen reader walking a form that *passes axe* may still be unable to submit it. Validity is necessary and not sufficient; every section keeps the completion framing.

## Sections

| # | Key | What it checks |
|---|---|---|
| 0 | `landmark_quality` | Distinguishing landmark labels and heading hierarchy that predicts the task's sections |
| 1 | `action_discoverability` | Whether primary actions and custom widgets can be found and operated to completion |
| 2 | `task_path_continuity` | Focus management and spoken orientation across client-side SPA route and step transitions |
| 3 | `dynamic_update_handling` | Runtime live-region announcements (empty-at-insertion, surviving render load) |
| 4 | `error_recovery` | Perceivable error/empty states (avoiding NKWYDK) and programmatic field-error association |
| 5 | `mode_switching` | Modal/drawer containment across virtual cursor, element listings, and VoiceOver rotor |
| 6 | `configuration_cost` | Skip-navigation reachability and effort to adjust verbosity or AT-facing controls |
| 7 | `evidence` | Whether an end-to-end task was evaluated across named AT/browser pairs |

## Boundary with the Handler-Wiring audit

This audit is a sibling of [`handler-wiring`](../handler-wiring/RUBRIC.md) (`HW`), not an overlap:

- **Screen Reader Task (`SR`)** evaluates whether assistive-technology users hear and navigate state transitions, live-region announcements, and focus handoffs across named AT/browser pairs (`at_browser_pairs`).
- **Handler & Backend-Wiring (`HW`)** evaluates whether actuating a control fires a wired handler/endpoint, validates request/response contracts, and avoids silent swallowed errors or dead controls for all users.

## State

**Pressure-tested v0.1.0.** One pressure test completed ([`evidence/pt0-react-dev-learn/`](evidence/pt0-react-dev-learn/), 2026-06-02) against `react.dev/learn` (interactive Sandpack tutorial flow); the rubric required zero edits. Next transition (`Pressure-tested -> Frozen`) awaits a live AT (`NVDA+Firefox` / `VoiceOver+Safari`) PT1 on a route-driven SPA.

The pre-run PT0 candidate shortlist is preserved in [`evidence/PT0-candidates.md`](evidence/PT0-candidates.md). See [`CHANGELOG.md`](CHANGELOG.md) for version history.

## Files

| Path | What |
|---|---|
| [`RUBRIC.md`](RUBRIC.md) | Canonical audit doctrine — 8 sections, the Screen Reader Task Law, Section 4 severity precondition, `AT/browser pairs` field, Research grounding |
| [`skill/SKILL.md`](skill/SKILL.md) | Executable skill that runs the audit |
| [`schemas/finding.extensions.json`](schemas/finding.extensions.json) | Screen-reader-specific extension to the base finding schema (`at_browser_pairs`) |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history |
| [`evidence/`](evidence/) | Completed pressure-test evidence (`pt0-react-dev-learn/`) and pre-PT0 shortlist (`PT0-candidates.md`) |

## Evidence

| Run | Type | Target | Outcome |
|---|---|---|---|
| [`pt0-react-dev-learn/`](evidence/pt0-react-dev-learn/) | Pressure test (Path 2 DOM/source) | `react.dev/learn` interactive tutorial + Sandpack | 13 findings (2 Critical, 6 High, 4 Medium, 1 Low) + 5 open questions + 7 positive observations; 3/4 hard-failure patterns exercised; Sandpack error pane missing `aria-live`; rubric unchanged |

## Research grounding

The audit's existence is an empirical claim. Conformance-only auditing systematically misses the majority of real screen reader task failures: automated tools find ~57% of issues by volume and cover ~32% of WCAG 2.1 AA criteria (Deque 2021), 49.6% of real task problems map to no WCAG Success Criterion (Power et al. 2012), and a traversal-aware LLM checker still left a 38-point coverage gap against semantic, task-level failures (Zhong et al. 2025). The full grounding — 21 verified findings, each connected to the section it justifies — is in [`RUBRIC.md`](RUBRIC.md#research-grounding).

## Hard-failure patterns this audit detects

1. **Passes axe, cannot be submitted** — a form reads as valid but the action is unannounced or the validation error is silent (Section 1 Action discoverability + Section 4 Error recovery)
2. **The view changed and the screen reader was left behind** — a client-side route change leaves focus on the trigger or on a bare wrapper, announcing nothing (Section 2 Task path continuity)
3. **The page changed under the user and they never heard it** — a dynamic update with no live region, or a live region pre-populated at insertion (Section 3 Dynamic update handling)
4. **The user cannot tell whether they failed or simply missed it** — an error/empty state with no landmark, live region, or heading (Section 4 Error recovery, the NKWYDK pattern)

Three of the four patterns (`3/4`) were exercised in PT0 ([`evidence/pt0-react-dev-learn/`](evidence/pt0-react-dev-learn/)); live route-change announcements remain queued for a live-AT PT1.

## How to invoke

If running through Claude Code or the skill harness:

> Run screen-reader-task audit on `<target>`

See [`skill/SKILL.md`](skill/SKILL.md) for the full trigger list, inputs, outputs, and procedure. The audit is run against a **task** (complete and submit a form; find and open a record; correct an error and retry), on **named AT/browser pairs**, not against a page in the abstract.
