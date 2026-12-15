# Remediation Priority List (PT1)

**Audit:** `hw-20261214-charter-worlds-studio-pt1`
**Target:** `charter-worlds@1.0.0-rc.1` — React 19 Studio UI + Node HTTP/WebSocket Server (commit `63b2564`)
**Date:** 2026-12-14

Findings are ordered by severity × user-data-loss risk × ease of fix.

---

## Critical — None

Zero Critical findings (`PaidSpendModal` + `SpendGuard` prevent any false optimistic confirmation or unconfirmed paid cloud spend).

---

## High

### 1. HW-03 — Guard dirty project switches in `openProjectById` and add `try/catch` to `openProjectById` & `handleExportSplit`

**Section:** `error_surface_fidelity` | **Failure class:** `swallowed_backend_error` | **Surface:** `src/client/App.tsx:149-164, 736-750`

**Why first:** Switching projects via the topbar `<select>` while `dirty === true` silently overwrites `project` and clears `dirty` without saving or confirming, risking loss of unsaved room/dialogue/quest edits — and both `openProjectById` and `handleExportSplit` leak unhandled `ApiError` rejections without toasting on HTTP `4xx`/`5xx`.

**Suggested fix:** In `openProjectById`, auto-save (`if (dirty && project) await saveProject(project)`) or prompt confirmation before loading the next project, and wrap both `openProjectById` and `handleExportSplit` in `try/catch` calling `showToast(...)` (plus an `exportingSplit` busy guard).
- **Effort:** Low · **Impact:** High

---

### 2. HW-01 — Add `try/catch` + `showToast` to `handleUploadAnchor` (`POST .../anchor`)

**Section:** `error_surface_fidelity` | **Failure class:** `swallowed_backend_error` | **Surface:** `src/client/App.tsx:338-365` & `src/client/components/inspector/AnchorsTab.tsx:150-167`

**Why second:** Anchor plates are a core Studio authoring workflow (4-tier dropzones + stage `"Pin Frame"`). Wrapping `handleUploadAnchor` in `try/catch` (matching `handleUploadSplat` immediately below it in `App.tsx`) surfaces `413 PAYLOAD_TOO_LARGE` and `400` `sharp` decode errors via `showToast(...)` in 5 lines of code.

**Suggested fix:** Wrap `handleUploadAnchor` in `try { ... } catch (err) { showToast(\`Anchor upload failed: \${err instanceof Error ? err.message : String(err)}\`); }`.
- **Effort:** Very low · **Impact:** High

---

### 3. HW-04 — Add `creatingProject` busy guard + `disabled` state to Create World modal submit (`POST /api/projects`)

**Section:** `double_submit_and_idempotency` | **Failure class:** `unguarded_double_submit` | **Surface:** `src/client/App.tsx:284-309, 1662`

**Why third:** Rapid double-click or double-Enter on `"Create Town"` / `"Create Room"` dispatches duplicate non-idempotent `POST /api/projects` requests, writing duplicate world folders to disk.

**Suggested fix:** Add `creatingProject` boolean state in `App.tsx`, guard `handleCreateSubmit` against re-entry, and pass `disabled={creatingProject}` to `<button type="submit">`.
- **Effort:** Very low · **Impact:** High

---

### 4. HW-02 — Add `try/catch` + in-flight disablement to `handleDeleteAnchor` and `handleDeleteSplat` (`DELETE`)

**Section:** `error_surface_fidelity` | **Failure class:** `swallowed_backend_error` | **Surface:** `src/client/App.tsx:367-374, 418-425`

**Suggested fix:** Wrap `handleDeleteAnchor` and `handleDeleteSplat` in `try/catch` with `showToast(\`Remove failed: ...\`)` and disable `"Remove"` while the `DELETE` call is in flight.
- **Effort:** Very low · **Impact:** Medium-High

---

## Medium

### 5. HW-06 — Add `AbortSignal.timeout` ceilings to `src/client/api.ts` `fetch()` calls

**Section:** `loading_timeout_and_recovery` | **Failure class:** `stuck_pending_spinner` | **Surface:** `src/client/api.ts:106-130, 707-791`

**Suggested fix:** Attach `AbortSignal.timeout(30_000)` to `requestJson()` and `AbortSignal.timeout(120_000)` (with user Cancel support in the `.cwbundle` modal) to archive download/upload helpers so `saving` / `bundleBusy` / `rpgBusy` always recover cleanly on stalled sockets.
- **Effort:** Low · **Impact:** Medium

---

### 6. HW-05 — Surface manual `"Re-probe :8090"` and `"Copy Launch Cmd"` errors in Worker Probe modal

**Section:** `dynamic_and_conditional_control_coverage` | **Failure class:** `swallowed_backend_error` | **Surface:** `src/client/App.tsx:137-147, 1590-1610`

**Suggested fix:** Toast on manual `refreshWorkerProbe(true)` errors and add `.catch(...)` fallback toast to `navigator.clipboard?.writeText(cmd)` on `"Copy Launch Cmd"`.
- **Effort:** Very low · **Impact:** Low-Medium

---

## Summary Table

| ID | Severity | Section | Failure Class | Effort | Impact |
|----|----------|---------|---------------|--------|--------|
| `HW-03` | High | `error_surface_fidelity` | `swallowed_backend_error` | Low | High |
| `HW-01` | High | `error_surface_fidelity` | `swallowed_backend_error` | Very low | High |
| `HW-04` | High | `double_submit_and_idempotency` | `unguarded_double_submit` | Very low | High |
| `HW-02` | High | `error_surface_fidelity` | `swallowed_backend_error` | Very low | Medium-High |
| `HW-06` | Medium | `loading_timeout_and_recovery` | `stuck_pending_spinner` | Low | Medium |
| `HW-05` | Medium | `dynamic_and_conditional_control_coverage` | `swallowed_backend_error` | Very low | Low-Medium |
