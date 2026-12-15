# Handler & Backend-Wiring Integrity Audit — Findings (PT0)

**Audit ID:** `hw-20261214-ai-jam-cockpit-pt0`
**Target:** `@mcptoolshop/ai-jam-sessions@2.12.0` — Browser Cockpit (`apps/cockpit`, commit `e4bf027f`)
**Primary URL:** `http://127.0.0.1:5173/` (loopback Vite cockpit)
**Run ID:** `pt0-ai-jam-cockpit`
**Method:** 3-stage `@mcptoolshop/websketch-ir` (`v2.3.2`) control mapping (`c58ef9da5c42c561`) + full-repo handler/storage/HTTP call-graph verification + Pass-B fault injection on `localStorage` quota and local Ollama (`http://127.0.0.1:11434`) endpoints
**Date:** 2026-12-14
**Rubric version:** `v0.1.0` (frozen 2026-12-14)
**Control coverage:** `21 / 21` in-scope controls tested (`100.0%`, plus `1` exempt external attribution link `freepats.zenvoid.org`)

---

## Executive Summary

The `@mcptoolshop/ai-jam-sessions` `v2.12.0` Browser Cockpit has exemplary handler hygiene on its original Piano Roll surface (`apps/cockpit/src/main.ts`), where previous hardening waves wired `localStorage` quota failures (`writeStorageItem` + `SESSION_SAVE_BLOCKED_MESSAGE`), Web Audio autoplay blocks, Web MIDI permission denials, Salamander Grand sample fetch failures, and untrusted JSON score imports directly to `#score-status` (`aria-live="polite"`). Zero dead controls (`0` `dead_control`) and zero missing routes (`0` `unmapped_or_orphan_endpoint`) exist across all four cockpit modes (`Instr`, `Vocal`, `Panel`, `Review`).

However, running the **Handler & Backend-Wiring (`HW`)** audit across the Cockpit's two newer full-view tabs — **Composition Panel (`apps/cockpit/src/panel.ts`)** and **Listening Review (`apps/cockpit/src/review.ts`)** — surfaced **5 genuine handler-to-backend/storage integrity failures** (`3 High`, `2 Medium`) that pass every static accessibility and visual check:

1. **`HW-01` (High — `swallowed_backend_error`):** `panel.ts` bypasses `platform-status.ts` and silently swallows `localStorage.setItem` `QuotaExceededError` / `SecurityError` inside `saveStoredRun()` while rendering `"Run complete — N votes"` or `"Local-model run complete"`.
2. **`HW-02` (High — `swallowed_backend_error`):** `review.ts` silently swallows `localStorage.setItem` failures inside `save()` when recording reviewer listening marks (`Mark (M)`), rendering the mark card as saved without warning the listener to export marks before closing the tab.
3. **`HW-03` (High — `stuck_pending_spinner`):** `panel.ts` `realizeEngine()` and `askJudge()` issue `POST http://127.0.0.1:11434/api/chat` requests with `2x` retry loops, no `AbortSignal.timeout(...)`, and no user `Cancel` control while `preparing = true` locks `#panel-llm-start`.
4. **`HW-04` (Medium — `unguarded_double_submit`):** `#panel-start` (`"Start run"`) never sets `disabled = true` or `aria-busy` during async preparation (unlike `#panel-llm-start`), and clicking it during an active multi-trial blind A/B session overwrites `run` without confirmation.
5. **`HW-05` (Medium — `swallowed_backend_error`):** Dynamically injected `[data-drill]` (`"Hear a voicing"`) buttons in `#panel-llm-view` invoke `void playDrillDown(...)` with no `try/catch`, leaking an unhandled promise rejection and stranding `#panel-status` on `"Rendering <song> / <sys>…"` when `realize()` throws.

---

## Section 1 — Control Inventory & Handler Attachment (`PASS`)

All `22` mapped controls (`17` initial capture controls + `5` dynamically revealed controls across `#panel-view`, `#panel-llm-view`, and `#review-view`) bind live DOM listeners (`1` exempt external attribution link).

- **PO-04:** Every header mode toggle (`#mode-instrument`, `#mode-vocal`, `#mode-panel`, `#mode-review`), voice/tuning selector, floating transport button (`#btn-record`, `#btn-play`, `#btn-stop`, `#btn-loop`, `#btn-undo`, `#btn-redo`), score action (`#btn-clear`, `#btn-reset`, `#btn-panic`, `#btn-export-score`, `#btn-import-score`), and keyboard shortcut overlay (`?` -> `#shortcuts-overlay`) executes a verified state or I/O transition.

---

## Section 2 — Backend Route & Action Existence (`PASS`)

- Local asset fetches (`GET /samples/salamander/manifest.json` + `.ogg` velocity layers in `apps/cockpit/src/salamander-sampler.ts:88, 107`), local Ollama daemon endpoints (`GET http://127.0.0.1:11434/api/tags` and `POST http://127.0.0.1:11434/api/chat` in `apps/cockpit/src/panel.ts:298, 622, 739`, permitted by `connect-src` CSP in `apps/cockpit/index.html:6`), and versioned `localStorage` keys (`ai-jam-cockpit:state`, `ai-jam-panel:runs`, `ai-jam-review:v1`) all map to real targets.

---

## Section 3 — Payload & Response Schema Parity (`PASS`)

- **PO-03:** `validateImportedNote()` and `importScore()` (`apps/cockpit/src/main.ts:3905-3983, 4031-4066`) validate every untrusted JSON note field, migrate legacy `startSec`/`durationSec` shapes using the snapshot's own clamped BPM, and enforce `MAX_IMPORT_NOTES` before mutating state. `persistence.ts:269-330` idempotently migrates `v1`/`v2` blobs to `v3`, and `panel.ts:313-315, 755` validates Ollama JSON replies via `parseEngineSpecArray` and `parseJudgeReply`.

---

## Section 4 — Error-Surface Fidelity (`FAIL`)

### Finding HW-01 — Panel run persistence silently swallows `localStorage` quota/security errors while reporting run complete

- **Severity:** High
- **Failure class:** `swallowed_backend_error`
- **Section:** `error_surface_fidelity` (secondary: `optimistic_ui_and_transactional_honesty`)
- **Surface:** `apps/cockpit/src/panel.ts:174-180` — `#panel-vote-a`, `#panel-vote-b`, `#panel-start`, `#panel-llm-start` (`saveStoredRun`)
- **Load displaced to:** `verification`, `trust`, `recovery / undo`
- **Evidence state:** Observed ([control-wiring-map.json](./control-wiring-map.json), [handler-wiring-scorecard.json](./handler-wiring-scorecard.json))

**Issue:**
In `apps/cockpit/src/main.ts:385-389`, Piano Roll autosave delegates to `writeStorageItem()` and `storageSaveFailureStatus()` (`apps/cockpit/src/platform-status.ts:7-9, 18-34`), displaying `"Could not save this session — browser storage is full or blocked. Your work stays until this tab closes; use Export JSON to keep it."` on `#score-status`. By contrast, `apps/cockpit/src/panel.ts:174-180` writes up to 20 full BWS/human-audio run records to `localStorage` inside a silent empty `catch`:

```ts
function saveStoredRun(rec: PanelStoredRun): void {
  try {
    const prev = loadAllRuns().filter((r) => r.createdAt !== rec.createdAt);
    localStorage.setItem(PANEL_RUNS_STORAGE_KEY, serializeAllPanelRuns([rec, ...prev].slice(0, 20)));
    renderHistory();
  } catch { /* private mode / quota */ }
}
```

**Why it matters:**
A blind human-audio listening run or multi-model LLM judge run takes several minutes of focused auditioning. When `localStorage.setItem` throws `QuotaExceededError` or private-browsing `SecurityError`, `#panel-progress` and `#panel-status` still announce `"Run complete — N votes"` (`panel.ts:470`) or `"Local-model run complete"` (`panel.ts:721`) with zero indication that `#panel-history` persistence failed and that closing or refreshing the tab will permanently destroy the run unless the user clicks `Export JSON`.

**Fix:**
Route `saveStoredRun()` through `writeStorageItem()` from `./platform-status.js`. When `ok === false`, render `SESSION_SAVE_BLOCKED_MESSAGE` in `#panel-status` (`setStatus(SESSION_SAVE_BLOCKED_MESSAGE, "failed")` or a dedicated persistent warning banner above `#panel-history`) so the evaluator knows to click `#panel-export` / `#panel-llm-export`.

---

### Finding HW-02 — Listening Review `Mark (M)` silently swallows `localStorage` save failures without warning listener to export marks

- **Severity:** High
- **Failure class:** `swallowed_backend_error`
- **Section:** `error_surface_fidelity`
- **Surface:** `apps/cockpit/src/review.ts:98-107, 365, 383-401` — `#review-mark` (`"Mark (M)"`) and `#review-start` (`"Start session"`)
- **Load displaced to:** `verification`, `trust`, `recovery / undo`
- **Evidence state:** Observed

**Issue:**
`apps/cockpit/src/review.ts:98-100` persists reviewer metadata, calibrated listening sessions, and timestamped defect marks (`ai-jam-review:v1`) via:

```ts
function save(): void {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* private window: marks live for this page only */ }
}
```

When `localStorage.setItem` throws, `mark()` (`review.ts:383-401`) still appends the interactive `.review-card` to `#review-marks` and updates `#review-count` (`"N in this mix"`), leaving `#review-status` blank.

**Why it matters:**
The inline comment acknowledges *"private window: marks live for this page only"*, yet that crucial fact is hidden in TypeScript source comments rather than communicated to the human reviewer. A reviewer annotating a 4-minute sung mix in a private window or full storage profile receives positive visual confirmation for every mark and loses the entire review session on reload.

**Fix:**
Use `writeStorageItem()` in `review.ts:save()` and, on `false`, unhide `#review-status` (`status(SESSION_SAVE_BLOCKED_MESSAGE, "failed")`) advising the reviewer to use `Export marks` (`#review-export`) before closing the tab.

---

**Positive observations for Section 4:**
- **PO-01:** `apps/cockpit/src/main.ts:381-389, 545-565, 729-742, 2990-3011` surfaces `localStorage` quota errors, suspended `AudioContext` autoplay blocks, missing Web MIDI support, and `404`/corrupt Salamander Grand sample packs directly in `#score-status` (`aria-live="polite"`).

---

## Section 5 — Optimistic UI & Transactional Honesty (`WARN`)

Cross-referenced with **HW-01** (completion status displayed without storage-failure warning).

- **PO-02:** `apps/cockpit/src/panel.ts:264-274` (`realize()`) refuses to silently substitute a heuristic voicing when the local Ollama `engine` fails, halting the trial with an explicit `failed` banner rather than poisoning blind A/B scores.
- **PO-05:** `apps/cockpit/src/main.ts:3447-3468` (`#btn-reset`) cancels any pending debounced autosave timer and sets `suppressNextAutosave = true` before calling `safeClearStorage()`, preventing `visibilitychange`/`pagehide` listeners from resurrecting a session the user just reset.

---

## Section 6 — Loading, Timeout & Recovery (`FAIL`)

### Finding HW-03 — Panel Ollama `/api/chat` calls lack `AbortSignal` timeout or `Cancel` control, locking run controls when inference stalls

- **Severity:** High
- **Failure class:** `stuck_pending_spinner`
- **Section:** `loading_timeout_and_recovery`
- **Surface:** `apps/cockpit/src/panel.ts:222-249, 298-326, 641-762` — `#panel-llm-start` (`"Start local-model run"`) and `#panel-start` (`"Start run"`)
- **Load displaced to:** `time`, `recovery / undo`
- **Evidence state:** Observed

**Issue:**
Both `realizeEngine()` (`panel.ts:298-310`) and `askJudge()` (`panel.ts:739-752`) call `fetch("http://127.0.0.1:11434/api/chat", { method: "POST", ... })` inside a 2-attempt retry loop with **no `signal: AbortSignal.timeout(...)`** and **no user-accessible `Cancel` button**. While `startLlmRun()` executes `N_songs * N_judges` sequential chat completions, `preparing` is `true` and `#panel-llm-start.disabled` is `true` (`panel.ts:643-644`).

**Why it matters:**
If local Ollama accepts the TCP connection (`probeLocalModel` passes) but stalls loading weights into VRAM/RAM or hangs mid-generation, `fetch()` waits indefinitely (`300s+` browser socket timeout). Neither `#panel-llm-start` nor `#panel-start` can recover without a full page reload.

**Fix:**
Attach a composed `AbortSignal.any([userAbortController.signal, AbortSignal.timeout(45_000)])` to every `/api/chat` and `/api/tags` call in `panel.ts`, render a `"Cancel run"` button next to `#panel-llm-start` / `#panel-start` while `preparing === true`, and restore idle UI cleanly on abort.

### Open Question OQ-01 — Default per-request timeout ceiling for local CPU vs. GPU Ollama judges
- **Resolution path:** Measure 95th-percentile cold-load TTFT for 7B–14B local judge models on CPU-only laptops versus dedicated GPUs (`30s`–`45s` typical) and allow overriding the timeout or cancelling manually via UI.

---

## Section 7 — Double-Submit & Idempotency (`WARN`)

### Finding HW-04 — Panel `"Start run"` (`#panel-start`) leaves button visually enabled during flight and overwrites active trial runs without guard

- **Severity:** Medium
- **Failure class:** `unguarded_double_submit`
- **Section:** `double_submit_and_idempotency`
- **Surface:** `apps/cockpit/src/panel.ts:101, 222-249` — `#panel-start` (`"Start run"`)
- **Load displaced to:** `recovery / undo`, `trust`
- **Evidence state:** Observed

**Issue:**
`startLlmRun()` (`panel.ts:644`) explicitly disables `#panel-llm-start` while `preparing === true`. By contrast, `startRun()` (`panel.ts:222-249`) sets the internal `preparing = true` boolean at line 224 without setting `($("panel-start") as HTMLButtonElement).disabled = true` or `aria-busy="true"`. Furthermore, once `prepareCurrentTrial()` finishes (`preparing = false` at line 247), `#panel-start` remains active right beside `Export JSON`: an accidental second click mid-run immediately overwrites `run = emptyRunRecord(...)` (`panel.ts:232`) and resets `trialIndex = 0`, discarding all in-progress blind A/B votes before completion.

**Fix:**
Disable `#panel-start` (and set `aria-busy="true"`) throughout `preparing === true` inside `startRun()`, and when `run && run.votes.length > 0 && trialIndex < run.trials.length`, either prompt or save the partial run to history before resetting `run`.

---

## Section 8 — Dynamic & Conditional Control Coverage (`WARN`)

Diffing `WebSketchCapture` states across `#mode-panel` (`By ear` + `Local models`) and `#mode-review` expanded the control inventory from `17` initial controls to `22` total controls (`5` `dynamic_diff_reveal` controls), exposing **HW-05** on dynamically injected buttons inside `#panel-llm-view`.

### Finding HW-05 — Dynamically revealed `[data-drill]` (`"Hear a voicing"`) buttons lack `try/catch`, leaking unhandled rejection and stranding loading banner

- **Severity:** Medium
- **Failure class:** `swallowed_backend_error`
- **Section:** `dynamic_and_conditional_control_coverage` (secondary: `error_surface_fidelity`)
- **Surface:** `apps/cockpit/src/panel.ts:118-121, 787-791, 809-825` — `#panel-llm-view button[data-drill]`
- **Load displaced to:** `verification`, `time`
- **Evidence state:** Observed

**Issue:**
After a local-model run finishes (or is reopened from `#panel-history`), `renderLlmView()` (`panel.ts:787-791`) injects `<button type="button" data-drill ...>` controls delegated via `panel.ts:118-121`:

```ts
$("panel-llm-view").addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-drill]");
  if (btn) void playDrillDown(btn.dataset.drillSong ?? "", btn.dataset.drillSys ?? "");
});
```

Unlike `prepareCurrentTrial()` (`panel.ts:342-347, 363-372`), `playDrillDown()` (`panel.ts:809-825`) sets `setStatus("Rendering <song> / <sys>…", "loading")` and awaits `realize()` + `renderClipOffline()` with **no `try/catch`**. Reopening a historical LLM run when Ollama is offline and clicking `<song> · engine` throws at `panel.ts:270-272`, emitting an unhandled promise rejection and leaving `#panel-status` permanently stuck in the amber `loading` state.

**Fix:**
Wrap the body of `playDrillDown()` in `try { ... } catch (err) { setStatus(\`Could not play voicing (\${err instanceof Error ? err.message : String(err)}).\`, "failed"); }`.
