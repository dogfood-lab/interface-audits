state: Frozen v0.1.0
audit_prefix: HW
catches: causal execution and state-truth displacement (dead controls, orphan endpoints, payload contract drift, swallowed backend errors, false optimistic confirmations, stuck pending spinners, unguarded double-submits)

# Handler & Backend-Wiring Integrity Audit

## What burden this catches

Static accessibility scanners (`axe`, `Lighthouse`, `Pa11y`) inspect DOM markup at rest: an unscripted `<button type="button">Save Changes</button>` or a submit button whose `catch {}` block silently discards an `HTTP 500` or MCP `isError: true` response can score `100/100` while failing every user attempt to persist work.

This audit catches **causal execution and transactional state-truth displacement**—interfaces whose buttons, forms, toggles, and drawers look healthy at rest yet drop user actions, hit orphaned or drifted backend contracts, swallow failures, render false optimistic confirmations, hang in stuck pending spinners, or fire duplicate non-idempotent writes. It uses [`@mcptoolshop/websketch-ir`](https://www.npmjs.com/package/@mcptoolshop/websketch-ir) (`v2.3.2`) as its selector-free intermediate representation and structural `diff(before, after)` oracle.

The audit's law:

> An interactive control that looks enabled, passes accessibility conformance, and accepts a click—yet drops the intent, talks to an orphaned or drifted backend contract, swallows an error, or claims success when the write failed—has not simplified the interface; it has displaced causal verification and state recovery onto the user.

## Sections

| # | Key | What it asks |
|---|---|---|
| 1 | `control_inventory_and_handler_attachment` | Does every enabled interactive primitive execute a bound handler and produce a dispatch or structural UI delta (`dead_control`)? |
| 2 | `backend_route_and_action_existence` | Does every backend-bound control resolve to a live registered route, Server Action, or RPC/IPC/MCP handler (`unmapped_or_orphan_endpoint`)? |
| 3 | `payload_and_response_schema_parity` | Do outbound requests and inbound responses satisfy the active wire schema without dropped fields or `TypeError`s (`payload_contract_drift`)? |
| 4 | `error_surface_fidelity` | Under fault injection (`4xx`/`5xx`, `QuotaExceededError`, `isError: true`), does the UI render an honest error surface (`swallowed_backend_error`)? |
| 5 | `optimistic_ui_and_transactional_honesty` | Does the UI never claim success (and always roll back optimistic mutations) when the backend rejects a write (`false_optimistic_confirmation`)? |
| 6 | `loading_timeout_and_recovery` | Do loading/disabled transitions always settle or expose cancellation after response, error, or timeout (`stuck_pending_spinner`)? |
| 7 | `double_submit_and_idempotency` | Are non-idempotent write controls protected against rapid `< 250 ms` double-actuation via pending-disable or `Idempotency-Key` (`unguarded_double_submit`)? |
| 8 | `dynamic_and_conditional_control_coverage` | Process gate: did `WebSketchCapture` `diff()` discover modal/drawer/tab controls and achieve `100%` in-scope `CoverageLedger` verification? |

## State

**Frozen v0.1.0.** Anchored in 12 protocol and empirical specifications (`[F1]`–`[F12]`), verified by a deterministic **10-control `node:http` reference calibration fixture** (`tests/handler-wiring.test.mjs` — `10/10` coverage, `7/7` hard-failure classes detected, `0/3` false positives), and validated across **two independent full-stack pressure/dogfood runs with zero rubric modification between PT0 and PT1**:

1. **PT0 ([`evidence/pt0-ai-jam-cockpit/`](evidence/pt0-ai-jam-cockpit/), 2026-12-14):** `@mcptoolshop/ai-jam-sessions@2.12.0` Browser Cockpit (`apps/cockpit`, `21/21` in-scope controls, `100.0%` coverage) — caught `5` Observed findings (`3H / 2M`) + `5` positive observations across `localStorage` quota swallowing in Panel/Review modes, missing Ollama `AbortSignal` timeouts, and unguarded dynamic `[data-drill]` rejections.
2. **PT1 ([`evidence/pt1-charter-worlds-studio/`](evidence/pt1-charter-worlds-studio/), 2026-12-14):** `charter-worlds@1.0.0-rc.1` React 19 Studio UI + Node HTTP/WebSocket Studio Server (`src/client/` + `src/server/studio-server.ts`, `21/21` controls, `100.0%` coverage) — verified `100%` 1:1 `api.ts` <-> `studio-server.ts` route/CSRF parity and `PaidSpendModal` honesty (`5` positive observations) while catching `6` Observed findings (`4H / 2M`) across missing anchor/split-export `try/catch` wrappers and unguarded Create World modal double-submits. Rubric required **zero changes** on PT1, qualifying `HW` for `Frozen v0.1.0` per [`../../shared/audit-lifecycle.md`](../../shared/audit-lifecycle.md).

## Boundaries with sibling audits

- **[`ai-trust-surface`](../ai-trust-surface/RUBRIC.md) (`AT`):** `AT` evaluates probabilistic AI provenance, calibrated confidence, and placebo model-preference controls; `HW` evaluates deterministic handler-to-backend execution and error truthfulness across all UI controls.
- **[`motor-access`](../motor-access/RUBRIC.md) (`MA`):** `MA` evaluates target size, keyboard paths, timeouts, and undo; `HW` S7 evaluates wire-level idempotency and pending-disable re-entrancy locking under rapid double-actuation.

## Files

| Path | What |
|---|---|
| [`RUBRIC.md`](RUBRIC.md) | Canonical 8-section doctrine, Handler-Wiring Integrity Law, severity preconditions, `load_displaced_to` table |
| [`skill/SKILL.md`](skill/SKILL.md) | Executable 3-stage mapping, walkthrough, fault-injection, and redaction procedure |
| [`schemas/control-wiring-map.schema.json`](schemas/control-wiring-map.schema.json) | Stage 1 `WebSketchCapture` → backend contract & sandbox isolation schema |
| [`schemas/finding.extensions.json`](schemas/finding.extensions.json) | `HW-*` finding receipt extensions (`failure_class`, `control_ref`, `receipts`) + `CoverageLedger` |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history, calibration suite results, and PT0 + PT1 freeze trail |

## Hard-failure patterns this audit detects

1. **`dead_control`** — Enabled button/form/link with zero handler execution and zero structural UI delta (`S1`).
2. **`unmapped_or_orphan_endpoint`** — Control dispatches to a `404`/`405` route, stale `Next-Action` ID, or absent RPC/MCP handler (`S2`).
3. **`payload_contract_drift`** — Outbound wire payload or inbound response violates active schema (`S3`).
4. **`swallowed_backend_error`** — Backend error (`4xx`/`5xx`, `QuotaExceededError`, `isError: true`) produces `no_change` on screen (`S4`).
5. **`false_optimistic_confirmation`** — Positive `"Saved"`/`"Revoked"` confirmation persists despite failed backend mutation (`S5`).
6. **`stuck_pending_spinner`** — Control remains permanently disabled / `aria-busy` after error or timeout (`S6`).
7. **`unguarded_double_submit`** — Rapid double-click dispatches `>= 2` non-idempotent mutations without lock or `Idempotency-Key` (`S7`).

## How to invoke

> Run handler-wiring audit on `<target_url>` with repo `<path>`

Or run the deterministic verifier and 10-control reference calibration harness locally:

```bash
node scripts/verify-handler-wiring.mjs
npm test
```
