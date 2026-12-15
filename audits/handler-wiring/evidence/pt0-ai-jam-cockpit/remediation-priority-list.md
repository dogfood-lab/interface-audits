# Remediation Priority List (PT0)

**Audit:** `hw-20261214-ai-jam-cockpit-pt0`
**Target:** `@mcptoolshop/ai-jam-sessions@2.12.0` — Browser Cockpit (`apps/cockpit`, commit `e4bf027f`)
**Date:** 2026-12-14

Findings are ordered by severity × user-data-loss risk × ease of fix.

---

## Critical — None

Zero Critical findings (`0` `false_optimistic_confirmation` on destructive backend mutations; `0` dead primary CTAs).

---

## High

### 1. HW-01 — Surface `localStorage` save failures in `panel.ts` (`saveStoredRun`)

**Section:** `error_surface_fidelity` | **Failure class:** `swallowed_backend_error` | **Surface:** `apps/cockpit/src/panel.ts:174-180`

**Why first:** A blind human-audio or multi-judge local-LLM evaluation run represents several minutes of human listening effort. Reusing the `writeStorageItem` + `SESSION_SAVE_BLOCKED_MESSAGE` helper that `apps/cockpit/src/platform-status.ts` already ships takes ~6 lines of code and eliminates silent run loss in private windows or full storage profiles.

**Suggested fix:** Import `writeStorageItem` and `SESSION_SAVE_BLOCKED_MESSAGE` from `./platform-status.js` in `apps/cockpit/src/panel.ts`. When `writeStorageItem((k, v) => localStorage.setItem(k, v), PANEL_RUNS_STORAGE_KEY, payload)` returns `false`, display `SESSION_SAVE_BLOCKED_MESSAGE` in `#panel-status` (`"failed"` banner) prompting immediate `Export JSON`.
- **Effort:** Very low · **Impact:** High

---

### 2. HW-02 — Surface `localStorage` save failures in `review.ts` (`save`)

**Section:** `error_surface_fidelity` | **Failure class:** `swallowed_backend_error` | **Surface:** `apps/cockpit/src/review.ts:98-100`

**Why second:** Identical silent-data-loss class on reviewer listening marks (`Mark (M)`). Reviewers marking defects across a multi-minute sung mix see cards accumulate in `#review-marks` with no warning when `localStorage` is blocked.

**Suggested fix:** Route `review.ts:save()` through `writeStorageItem()` from `./platform-status.js` and call `status(SESSION_SAVE_BLOCKED_MESSAGE, "failed")` when storage writes fail so the listener clicks `#review-export` (`Export marks`) before closing the tab.
- **Effort:** Very low · **Impact:** High

---

### 3. HW-03 — Add `AbortSignal.timeout` + `"Cancel run"` control to Panel Ollama `/api/chat` calls

**Section:** `loading_timeout_and_recovery` | **Failure class:** `stuck_pending_spinner` | **Surface:** `apps/cockpit/src/panel.ts:298-326, 641-762`

**Why third:** Stalled local Ollama weight loads or hung generation calls lock `#panel-llm-start` (`disabled = true`) and `preparing = true` until tab reload.

**Suggested fix:** Pass `signal: AbortSignal.any([runAbortController.signal, AbortSignal.timeout(45_000)])` to `fetch(`${ENGINE_URL}/api/chat`, ...)` in `realizeEngine()` and `askJudge()`, expose a `"Cancel"` button while `preparing === true`, and transition `#panel-status` cleanly to `"Run cancelled"` or `"Local model timed out after 45s"`.
- **Effort:** Low · **Impact:** High

---

## Medium

### 4. HW-05 — Wrap `playDrillDown()` (`[data-drill]` buttons) in `try/catch`

**Section:** `dynamic_and_conditional_control_coverage` | **Failure class:** `swallowed_backend_error` | **Surface:** `apps/cockpit/src/panel.ts:118-121, 809-825`

**Suggested fix:** Wrap `playDrillDown()` in `try/catch` matching `prepareCurrentTrial()` (`panel.ts:342-347`), calling `setStatus(..., "failed")` instead of leaking an unhandled rejection and stranding `"Rendering <song> / <sys>…"` when reopening historical runs with Ollama stopped.
- **Effort:** Very low · **Impact:** Medium

---

### 5. HW-04 — Disable `#panel-start` during `preparing` and guard active blind-run resets

**Section:** `double_submit_and_idempotency` | **Failure class:** `unguarded_double_submit` | **Surface:** `apps/cockpit/src/panel.ts:222-249`

**Suggested fix:** Mirror `#panel-llm-start`'s `disabled = true` / `finally { disabled = false }` lifecycle on `#panel-start`, and confirm (or auto-archive to history) before overwriting an in-progress `run` with `votes.length > 0` and remaining trials.
- **Effort:** Low · **Impact:** Medium

---

## Summary Table

| ID | Severity | Section | Failure Class | Effort | Impact |
|----|----------|---------|---------------|--------|--------|
| `HW-01` | High | `error_surface_fidelity` | `swallowed_backend_error` | Very low | High |
| `HW-02` | High | `error_surface_fidelity` | `swallowed_backend_error` | Very low | High |
| `HW-03` | High | `loading_timeout_and_recovery` | `stuck_pending_spinner` | Low | High |
| `HW-05` | Medium | `dynamic_and_conditional_control_coverage` | `swallowed_backend_error` | Very low | Medium |
| `HW-04` | Medium | `double_submit_and_idempotency` | `unguarded_double_submit` | Low | Medium |
