---
title: Welcome
description: Proof-backed audits for human-facing product surfaces.
sidebar:
  order: 0
---

`interface-audits` is a library of audit rubrics and the executable skills that run them. Each audit catches a specific class of user-facing failure that **generic accessibility scanners miss**. Scanners catch WCAG violations; these audits catch interfaces that **pass scanners but still make users hunt**.

## The law

> A product may reduce visible complexity only when it preserves user control, source access, task progress, and feature discoverability. Any simplification that forces the user to search, trust, remember, verify under strain, or lose access to necessary functions is not load reduction. It is **load displacement**.

This is the Cognitive Load Law, the first audit's foundational doctrine. Every audit in this library names where the load went — using a fixed enum (search, memory, trust, verification, navigation, configuration, source recovery, visual decoding, time, recovery/undo, feature loss) — so findings stay comparable across runs.

## The four-thing rule

Each audit must ship four things before it counts:

1. **Rubric** — doctrine and sections (markdown)
2. **Skill** — invocation contract and procedure (markdown with YAML frontmatter)
3. **Schema** — JSON Schema for findings and scorecards
4. **Evidence** — at least one completed pressure test or dogfood run

**No evidence, no official audit.** See [Architecture](../architecture/) for the lifecycle that enforces this.

## Current audits

| Audit | Prefix | State | Catches |
|---|---|---|---|
| Cognitive Load | `CL` | Frozen v0.2 + Dogfooded once | Load displacement, hidden complexity, AI trust burden, state-shift failure |
| Handler & Backend-Wiring Integrity | `HW` | Frozen v0.1.0 | Dead controls, orphan endpoints, payload drift, swallowed backend errors, false optimistic confirmations, stuck pending spinners, unguarded double-submits (via `@mcptoolshop/websketch-ir`) |
| Low-Vision | `LV` | Pressure-tested v0.1.0 | Visual access under real density (zoom/reflow, contrast on photos & charts, focus under custom themes, spatial orientation) |
| Screen Reader Task | `SR` | Pressure-tested v0.1.0 | Task continuity and completion through a screen reader — not just ARIA validity |
| Color Dependence | `CD` | Pressure-tested v0.1.0 | Meaning conveyed by color alone, including the Contrast-Pass / Hue-Fail boundary |
| Motor Access | `MA` | Pressure-tested v0.1.0 | Interaction cost for motor-impaired users (keyboard path, target size, drag dependence, timeout, undo) |
| AI Trust Surface | `AT` | Pressure-tested v0.1.0 | Forced trust, opaque AI behavior, no recovery from AI mistakes, no provenance |
| Motion Sensitivity | `MO` | Pressure-tested v0.1.0 | Vestibular triggers, animation respect, `prefers-reduced-motion`, flash/seizure thresholds |

All eight audits in the family are Pressure-tested or Frozen with committed evidence runs. Further audits are added one at a time, with evidence, when a real target justifies the work.

## Where to go from here

- **[Getting started](../getting-started/)** — clone the repo, run the verify tooling, invoke your first audit
- **[Usage](../usage/)** — invoking audits, reading evidence, interpreting scorecards
- **[Reference](../reference/)** — rubric format, finding format, schema details, load-displaced-to enum
- **[Architecture](../architecture/)** — the four-thing rule, lifecycle state machine, shared norms, schema extension model
- **[Security](../security/)** — threat surface during audit runs, evidence privacy, vulnerability reporting

## Not a generic accessibility scanner

These audits are not a replacement for [axe](https://www.deque.com/axe/), [Lighthouse](https://developer.chrome.com/docs/lighthouse), or [Pa11y](https://pa11y.org/). Those tools catch WCAG violations. This library catches what they miss — interfaces that pass automated scans but still impose hidden burden on the user.

The two should run together. The audits in this library start where the scanners stop.
