state: Pressure-tested v0.1.0 (PT0 on GitHub Actions / microsoft/vscode, 2026-06-02)
audit_prefix: CD
catches: meaning conveyed by color alone (status badges, chart/graph encodings, form-validation signals, mode/state indication) and hue-confusion that hides behind a passing luminance-contrast check

# Color Dependence Audit

## What burden this catches

This audit catches interfaces that pass a luminance-contrast scan but still withhold meaning from color-vision-deficient users — status that exists only as a red-vs-green dot, charts where the only difference between series is hue, form errors signaled only by a red border, modes indicated only by a color change. Roughly 1 in 12 men cannot reliably distinguish red from green; for them, a color-only signal is no signal at all.

Generic accessibility scanners answer "is the contrast high enough?" This audit answers a question no scanner can answer: "if the user cannot tell these two hues apart, does the interface still tell them what they need to know?"

The audit's law:

> A product may use color to carry meaning only when that meaning survives the loss of hue. Any status, value, mode, or signal that exists *only* as a difference in color — and collapses for a color-vision-deficient user even after the contrast check passes — is not communicated. It is **communicated to some users and withheld from others**.

## Sections

| # | Key | What it checks |
|---|---|---|
| 0 | `color_only_conveyance` | Status badges, indicators, and links distinguished solely by hue (including Contrast-Pass / Hue-Fail pairs) |
| 1 | `chart_graph_encoding` | Data series, colormaps, and legends relying on hue alone or >8 color-only categories |
| 2 | `form_validation` | Required-field and validation-error states signaled solely by border/text hue |
| 3 | `mode_state_indication` | Active tabs, toggles, or operational modes communicated solely by color shifts |
| 4 | `cvd_simulation` | Methods gate: physiological CVD model (Brettel/Viénot/Machado) + sRGB-to-linear decode qualification |
| 5 | `configuration_cost` | Reachability and genuine effectiveness (non-confusion axis + non-color cues) of color-blind modes |
| 6 | `evidence` | Dense meaningful state + two-tier BLOCK rule (CVD-tester confirmation required for BLOCK) |

## State

**Pressure-tested v0.1.0.** One pressure test completed ([`evidence/pt0-vscode-actions/`](evidence/pt0-vscode-actions/), 2026-06-02) against `microsoft/vscode` GitHub Actions; the rubric required zero edits and caught direct first-party Contrast-Pass / Hue-Fail evidence via Primer's `light-protanopia-deuteranopia` token swap. Revision candidates (`RC-CD-01`..`03`) are parked in [`CHANGELOG.md`](CHANGELOG.md) pending a live-simulator PT1.

The pre-run PT0 calibration-target shortlist is preserved in [`evidence/PT0-candidates.md`](evidence/PT0-candidates.md).

## Files

| Path | What |
|---|---|
| [`RUBRIC.md`](RUBRIC.md) | Canonical audit doctrine — 7 sections, the Color Dependence Law, the Contrast-Pass / Hue-Fail boundary rule, the Section 4 methods gate, research grounding |
| [`skill/SKILL.md`](skill/SKILL.md) | Executable skill that runs the audit |
| [`schemas/finding.extensions.json`](schemas/finding.extensions.json) | Color-dependence-specific extension to the base finding schema (`cvd_class_affected`, `contrast_pass_hue_fail`, `simulation_confirmation`) |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history and pending changes |
| [`evidence/`](evidence/) | Completed pressure-test evidence (`pt0-vscode-actions/`) and pre-PT0 shortlist (`PT0-candidates.md`) |

## Evidence

| Run | Type | Target | Outcome |
|---|---|---|---|
| [`pt0-vscode-actions/`](evidence/pt0-vscode-actions/) | Pressure test (Path 2 DOM/tokens) | `github.com/microsoft/vscode/actions` | 10 findings (1 Critical, 4 High, 5 Medium) + 5 open questions + 4 positive observations; 3/5 hard-failure patterns exercised incl. direct Contrast-Pass / Hue-Fail confirmation; rubric unchanged |

## Research grounding

The rubric is grounded in 18 externally verified findings from the CVD and WCAG literature — population prevalence (Birch 2012; Almustanyir 2025; Hofmann & Palczewski 2015), the scanner gap (W3C SC 1.4.1; SC 1.4.3), chart-encoding failure rates (Angerbauer 2022; Crameri 2020; Nuñez 2018; Tseng 2023; Guha 2022; Wong 2011), the luminance-vs-hue independence that justifies the boundary rule (Machado 2009), and the simulation-tooling pitfalls that drive the methods gate (Lillo 2014; DaltonLens 2021; Jamil & Denes 2024). Each finding is cited inline in [`RUBRIC.md`](RUBRIC.md) under "Research grounding" and connected to the section, question, or severity rule it justifies.

## Hard-failure patterns this audit detects

1. **Status conveyed only by color** (Section 0) — green/red dot, colored badge, link-by-color-only, with no label, icon, or shape.
2. **Chart that does not read without color** (Section 1) — color-only legends, rainbow/jet or red-green diverging colormaps, >8 color-only categories.
3. **Form error signaled only by hue** (Section 2) — red border with no error text or icon; required marked by color alone.
4. **Mode/state indicated only by color** (Section 3) — active tab, edit/view, record/live shown only as a color change.
5. **The Contrast-Pass / Hue-Fail trap** (every section) — a color pair passes WCAG 1.4.3 luminance contrast yet collapses to one perceived hue under protan/deutan simulation. This is the failure scanners cannot see and the reason the audit exists.

Three of the five patterns (`status_color_only`, `form_error_hue_only`, `contrast_pass_hue_fail`) were exercised in PT0 ([`evidence/pt0-vscode-actions/`](evidence/pt0-vscode-actions/)); `chart_unreadable_without_color` and live `mode_state_hue_only` remain queued for PT1.

## How to invoke

If running through Claude Code or the skill harness:

> Run color-dependence audit on `<target>`

See [`skill/SKILL.md`](skill/SKILL.md) for the full trigger list, inputs, outputs, and procedure. Note the Section 4 methods gate: the skill will not record CVD findings until the simulation tool is qualified (physiological model + sRGB-linearization check).
