state: Pressure-tested v0.1.0 (PT0 on GOV.UK Design System, 2026-06-02)
audit_prefix: MA
catches: interaction cost for motor-impaired users (keyboard-path completeness, pointer precision / target size, drag dependence, timeout pressure, undo/error recovery)

# Motor Access Audit

## What burden this catches

This audit catches interfaces that pass standard accessibility scanners but still cost motor-impaired users more effort, more precision, or more speed than the task should require — controls reachable only by mouse, targets too small to hit without a steady hand, reorder and kanban interactions that only work by drag, session timeouts a switch-input user cannot beat, and mis-activations with no way back.

Generic accessibility audits answer "is this perceivable and labelled?" This audit answers "is this *operable* without precise hands, sustained holds, or a fast clock?" — and crucially, a scanner pass does not settle the question: Google's Accessibility Scanner recalls only ~50.85% of real visual touch-target violations, because it checks metadata bounds, not rendered bounds (MotorEase / ICSE 2024).

The audit's law:

> A task that is completable only with precise, sustained, or fast pointer input is not accessible — it is *expensive*. Any interface that requires a mouse, a drag, a small-target hit, or an act-within-N-seconds where a single click, a keyboard path, a larger target, or more time would do has not made the task harder to understand. It has made it harder to *perform*.

## Sections

| # | Key | What it checks |
|---|---|---|
| 0 | `keyboard_path` | Complete keyboard operability, logical focus sequence, and zero inescapable keyboard traps |
| 1 | `pointer_precision` | Rendered target dimensions (≥24×24 / 44×44 CSS px) and adjacent spacing against mis-taps |
| 2 | `drag_dependence` | Single-pointer / keyboard alternatives to drag-and-drop, sliders, and canvas panning |
| 3 | `timeout_pressure` | Session, wizard, and auto-advance timers that can be turned off, adjusted, or extended |
| 4 | `undo_recovery` | Up-event activation, confirmation gates, and cheap undo after accidental activation |
| 5 | `error_recovery` | Escape dismissal and low-effort recovery from failed gestures or validation errors |
| 6 | `configuration_cost` | Effort required to reach motor accommodations while already constrained |
| 7 | `evidence` | Whether keyboard-only and single-pointer-no-drag paths were exercised on realistic dense state |

## Boundary with the Handler-Wiring audit

This audit is a sibling of [`handler-wiring`](../handler-wiring/RUBRIC.md) (`HW`), not an overlap:

- **Motor Access (`MA`)** evaluates physical and temporal *interaction cost vs. exclusion* (`interaction_cost_class`) required to actuate a control or recover from a mis-tap.
- **Handler & Backend-Wiring (`HW`)** evaluates *causal execution and transactional honesty* once a control is actuated (whether a handler fires, talks to a live contract-valid route, guards against duplicate mutation, and surfaces backend errors truthfully).

## State

**Pressure-tested v0.1.0.** One pressure test completed ([`evidence/pt0-govuk-multi-step-form/`](evidence/pt0-govuk-multi-step-form/), 2026-06-02) against the GOV.UK Design System multi-task pattern; the rubric required zero edits and calibrated cleanly on a healthy target (`warn` overall, 8 findings + 12 positive observations). Revision candidates (`RC-MA-01`..`04`) are parked in [`CHANGELOG.md`](CHANGELOG.md) pending a live session-timeout PT1.

The pre-run PT0 target shortlist is preserved in [`evidence/PT0-candidates.md`](evidence/PT0-candidates.md). See [`CHANGELOG.md`](CHANGELOG.md) for version history and [`../../shared/audit-lifecycle.md`](../../shared/audit-lifecycle.md) for the state machine.

## Files

| Path | What |
|---|---|
| [`RUBRIC.md`](RUBRIC.md) | Canonical audit doctrine — 8 sections, the Motor Access Law, research grounding, severity preconditions |
| [`skill/SKILL.md`](skill/SKILL.md) | Executable skill that runs the audit |
| [`schemas/finding.extensions.json`](schemas/finding.extensions.json) | Motor-access-specific extension to the base finding schema (`interaction_cost_class`) |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history and pending changes |
| [`evidence/`](evidence/) | Completed pressure-test evidence (`pt0-govuk-multi-step-form/`) and pre-PT0 shortlist (`PT0-candidates.md`) |

## Evidence

| Run | Type | Target | Outcome |
|---|---|---|---|
| [`pt0-govuk-multi-step-form/`](evidence/pt0-govuk-multi-step-form/) | Pressure test (Path 2 DOM/CSS/JS) | GOV.UK Design System `complete-multiple-tasks` pattern | 8 findings (0 Critical, 2 High, 2 Medium, 4 Low) + 4 open questions + 12 positive observations; overall `warn` calibration on a healthy target; rubric unchanged |

## Research grounding

This audit is grounded in the empirical motor-access literature rather than first-principles improvisation. The full numbered finding list — target-size error multipliers for motor-impaired users (Chen 2013), the absolute-precision floor that defeats "slow down and aim" (Bi 2013, FFitts Law), the 55% drag-failure rate (Trewin & Pain 1999), the 3–5x drag error penalty (MacKenzie/Sellen 1991), switch-scan input at ~1.7 WPM (Koester & Arthanat 2018), and the scanner recall gap (MotorEase / ICSE 2024) — is in the "Research grounding" section of [`RUBRIC.md`](RUBRIC.md), with each finding tied to the section, question, or severity it justifies.

## Hard-failure patterns this audit detects

1. **A control works only with a mouse** — no keyboard path, or a keyboard trap (Section 0 Keyboard Path)
2. **A target is too small or too crowded to hit reliably** under tremor or limited fine control (Section 1 Pointer Precision)
3. **A reorder, slider, board, or upload only works by drag** with no single-pointer alternative (Section 2 Drag Dependence)
4. **A timeout or auto-advance moves faster than the user can act**, and cannot be extended (Section 3 Timeout Pressure)
5. **A mis-activation has no cheap way back** — no up-event activation, no confirmation, no undo (Section 4 Undo / Recovery + Section 5 Error Recovery)

The boundary that runs through all five: distinguish **exclusion** (impossible without a mouse / a drag / a fast hand — Critical) from **cost** (possible but high-effort, high-precision, or time-pressured — scales Low to High). See the boundary rule in [`RUBRIC.md`](RUBRIC.md).

At PT0 ([`evidence/pt0-govuk-multi-step-form/`](evidence/pt0-govuk-multi-step-form/)), `target_too_small_or_crowded` and `misactivation_no_recovery` were exercised while `mouse_only_control_no_keyboard_path` and `drag_only_no_single_pointer_alternative` passed cleanly on GOV.UK's semantic HTML baseline; a live-timeout PT1 is next.

## How to invoke

If running through Claude Code or the skill harness:

> Run motor-access audit on `<target>`

See [`skill/SKILL.md`](skill/SKILL.md) for the full trigger list, inputs, outputs, and procedure.
