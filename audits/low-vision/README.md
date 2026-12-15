state: Pressure-tested v0.1.0 (PT0 on MDN ARIA docs, 2026-06-02)
audit_prefix: LV
catches: visual access under real density (zoom/reflow, contrast on photos & charts, focus visibility under custom themes, spatial orientation on reflow, magnifier behavior)

# Low-Vision Audit

## What burden this catches

This audit catches interfaces that pass a contrast scanner at 100% zoom but break for a low-vision user at the magnification they actually use. It catches text that disappears on reflow, hero text over a photograph that no scanner can measure, chart marks that vanish against their own background, focus rings that go invisible in Windows High Contrast Mode, and the "where am I" disorientation that strikes when content reflows and the user loses their place.

Generic accessibility audits answer "does the contrast pass at default zoom?" This audit answers "can a low-vision user still read, find, and stay oriented at 200%, 400%, and beyond — under real density, real photos, real charts, and real themes?"

The audit's law:

> A surface is only accessible to a low-vision user if it remains readable, navigable, and orientable at the user's real magnification — not at 100% zoom on a designer's monitor. Any simplification that loses content, breaks reading flow, hides focus, or strips the user's place when text is enlarged has not "passed contrast." It has displaced the cost of seeing onto the user's eyes, working memory, and panning hand.

## Sections

| # | Key | What it checks |
|---|---|---|
| 0 | `zoom_and_reflow` | Content preservation, 2D-scroll avoidance, and sticky-chrome budget at 200% and 400% (320 CSS px) |
| 1 | `contrast_under_density` | 7:1 dense body-text reserve, text over photos, and data marks on chart backgrounds |
| 2 | `focus_visibility` | Focus ring survival at zoom, sticky occlusion, and `forced-colors` / Windows High Contrast Mode |
| 3 | `spatial_orientation` | Point-of-regard preservation on reflow and label–control spatial locality under magnification |
| 4 | `font_and_spacing` | Low-vision extensions beyond WCAG floors: computed `vw` behavior at zoom and sustained spacing |
| 5 | `mode_switching` | Theme and `forced-colors: active` adaptation across custom interactive states |
| 6 | `configuration_cost` | Effort required to reach zoom, theme, or display controls while already magnified |
| 7 | `evidence` | Whether real magnification above 100% and realistic dense surfaces were exercised |

## State

**Pressure-tested v0.1.0.** One pressure test completed ([`evidence/pt0-mdn-aria/`](evidence/pt0-mdn-aria/), 2026-06-02) against MDN Web Docs ARIA reference; the rubric required zero edits. Revision candidates (`RC-LV-01`..`03`) are parked in [`CHANGELOG.md`](CHANGELOG.md) pending a live-zoom + `forced-colors` PT1 to freeze `v0.1.0`.

The pre-run PT0 target shortlist is preserved in [`evidence/PT0-candidates.md`](evidence/PT0-candidates.md). See [`CHANGELOG.md`](CHANGELOG.md) for version history and parked candidates.

## Files

| Path | What |
|---|---|
| [`RUBRIC.md`](RUBRIC.md) | Canonical audit doctrine — 8 sections, Low-Vision Access Law, severity preconditions, research grounding |
| [`skill/SKILL.md`](skill/SKILL.md) | Executable skill that runs the audit |
| [`schemas/finding.extensions.json`](schemas/finding.extensions.json) | Low-vision-specific extension to the base finding schema (`lv_reflow_pattern`) |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history and parked candidates |
| [`evidence/`](evidence/) | Completed pressure-test evidence (`pt0-mdn-aria/`) and pre-PT0 shortlist (`PT0-candidates.md`) |

## Evidence

| Run | Type | Target | Outcome |
|---|---|---|---|
| [`pt0-mdn-aria/`](evidence/pt0-mdn-aria/) | Pressure test (Path 2 CSS/DOM) | MDN ARIA docs (`developer.mozilla.org`) | 10 findings (2 Critical, 4 High, 4 Medium) + 5 open questions; 4/4 hard-failure patterns exercised; zero `forced-colors` queries across MDN Yari CSS; rubric unchanged |

## Research grounding

The rubric's doctrine is anchored in 25 verified empirical findings (WebAIM low-vision surveys, the W3C Low Vision Task Force user-need model, CHI / ASSETS / ETRA magnifier studies, and the WCAG reflow / contrast / focus criteria). Each finding is connected to the specific section, question, or severity rule it justifies. See the **Research grounding** section near the top of [`RUBRIC.md`](RUBRIC.md). The citations were checked by an external retrieval-oracle verifier; uncited claims and dropped citations were excluded.

The boundary with the [Cognitive Load audit's Section 1](../cognitive-load/RUBRIC.md) (font + spacing defaults) is resolved by **reference-and-extend**: this audit reuses Cognitive Load's WCAG-floor checks and adds only the low-vision-specific thresholds (e.g. 7:1 body-text contrast on dense surfaces, where 4.5:1 is fine for Cognitive Load).

## Hard-failure patterns this audit detects

1. **Text disappears on reflow** — content present at full width is unreachable at 320 px (Section 0 Zoom & Reflow).
2. **Contrast passes the scanner but fails on real surfaces** — text over photos, marks on chart backgrounds (Section 1 Contrast under real density).
3. **Focus vanishes under the theme low-vision users enable** — `box-shadow` focus rings invisible in Windows High Contrast Mode (Section 2 Focus visibility + Section 5 Mode switching).
4. **The user loses their place when the page reflows** — point-of-regard loss, focus reset to top, severed label–input relationships under magnification (Section 3 Spatial orientation).

All four patterns were exercised (`4/4`) in PT0 ([`evidence/pt0-mdn-aria/`](evidence/pt0-mdn-aria/)).

## How to invoke

If running through Claude Code or the skill harness:

> Run low-vision audit on `<target>`

See [`skill/SKILL.md`](skill/SKILL.md) for the full trigger list, inputs, outputs, and procedure.
