# Handler & Backend-Wiring Integrity Audit — Findings (PT1)

**Audit ID:** `hw-20261214-charter-worlds-studio-pt1`
**Target:** `charter-worlds@1.0.0-rc.1` — React 19 Studio UI + Node HTTP/WebSocket Studio Server (`src/client` + `src/server/studio-server.ts`, commit `63b2564`)
**Primary URL:** `http://127.0.0.1:4310/` (strict loopback Studio server)
**Run ID:** `pt1-charter-worlds-studio`
**Method:** 3-stage `@mcptoolshop/websketch-ir` (`v2.3.2`) control mapping (`4bc94400b1098399`) + full-stack `src/client/api.ts` <-> `src/server/studio-server.ts` route/CSRF/schema parity verification + Pass-B fault trace (`$0.00` spend; `PaidSpendModal` audited under Tier-2 sandbox isolation)
**Date:** 2026-12-14
**Rubric version:** `v0.1.0` (frozen 2026-12-14 — zero rubric changes required after PT1)
**Control coverage:** `21 / 21` in-scope controls tested (`100.0%`, `14` initial + `7` dynamically revealed across modals & inspector tabs)

---

## Executive Summary & Rubric Freeze Validation

Running **PT1** on `charter-worlds@1.0.0-rc.1` exercised a completely different full-stack architecture from PT0: React 19 Fiber JSX event handlers (`extraction_tier: "framework_fiber_vnode"`), `23` authenticated REST endpoints (`X-Charter-Token` CSRF header + loopback `Origin` enforcement), a binary WebSocket stage relay (`ws://127.0.0.1:4310/api/stage`), and an explicit cloud-spend confirmation modal (`PaidSpendModal.tsx`).

**Zero rubric modifications** were needed to classify every control, route, and failure mode in PT1, qualifying `audits/handler-wiring/` directly for **`Frozen v0.1.0`** under [`shared/audit-lifecycle.md`](../../../../shared/audit-lifecycle.md).

Across `21` mapped controls (`100.0%` coverage), every single `fetch()` call in `src/client/api.ts` resolves 1:1 to a live handler in `src/server/studio-server.ts` (`0` `dead_control`, `0` `unmapped_or_orphan_endpoint`, `0` `payload_contract_drift`, `0` `false_optimistic_confirmation`), and `PaidSpendModal` + `SpendGuard` set a high bar for transactional honesty (`PO-01`). At the same time, the audit uncovered **6 real handler-wiring gaps** (`4 High`, `2 Medium`) where specific sibling controls omitted the `try/catch` + `showToast` or busy-flag guards applied elsewhere in `App.tsx`:

1. **`HW-01` (High — `swallowed_backend_error`):** 4-tier Anchor upload dropzones (`AnchorsTab.tsx:150-167` -> `App.tsx:338-365`) omit `catch`, leaking HTTP `400`/`413`/`403` `ApiError` rejections silently while sibling Splat/Sprite/Voice uploads toast cleanly.
2. **`HW-02` (High — `swallowed_backend_error`):** Destructive Anchor `"Remove"` and Splat `"Remove"` buttons (`App.tsx:367-374, 418-425`) omit `try/catch` and in-flight disablement on `DELETE` endpoints.
3. **`HW-03` (High — `swallowed_backend_error`):** Topbar `"Export Phase 2 Split"` (`App.tsx:736-750`) and `"Select World Project"` (`App.tsx:149-164`) omit `try/catch` (and project switching silently resets `dirty` without saving or confirming unsaved edits).
4. **`HW-04` (High — `unguarded_double_submit`):** Create World modal `"Create Town"` / `"Create Room"` submit button (`App.tsx:284-309, 1662`) has no in-flight busy/disabled guard or `Idempotency-Key` on non-idempotent `POST /api/projects`.
5. **`HW-05` (Medium — `swallowed_backend_error`):** Worker Probe modal `"Re-probe :8090"` (`App.tsx:137-147`) swallows `/api/worker/probe` HTTP failures via an empty `catch`, and `"Copy Launch Cmd"` (`App.tsx:1596-1598`) omits `.catch()` on `navigator.clipboard.writeText`.
6. **`HW-06` (Medium — `stuck_pending_spinner`):** `src/client/api.ts` `requestJson` and archive download `fetch()` calls omit `AbortSignal.timeout(...)`, leaving `bundleBusy` / `saving` / `rpgBusy` controls locked if large binary transfers stall.

---

## Section 1 — Control Inventory & Handler Attachment (`PASS`)

All `21` mapped controls (`14` topbar/stage/inspector shell controls + `7` modal/tab controls revealed via `WebSketchCapture` `diff()`) attach live React Fiber event handlers (`0` `dead_control`).

---

## Section 2 — Backend Route & Action Existence (`PASS`)

- **PO-03:** Complete 1:1 route parity verified between `src/client/api.ts` and `src/server/studio-server.ts` across all `23` HTTP endpoints (`/api/bootstrap`, `/api/worker/probe`, `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/:id`, `/import-wf`, `/import-bundle`, `/bundle`, `/export/player.zip`, `/export/engine.zip`, `/export/split`, `/rooms/:roomId/anchor`, `/rooms/:roomId/splat`, `/rooms/:roomId/import-poses`, `/occupants/:id/sprite`, `/hotspots/:id/sprite`, `/dialogues/:id/nodes/:nodeId/voice`, `/rpg/{start,state,action,advance,save,load,stop}`) plus `ws://127.0.0.1:4310/api/stage`, with automatic `X-Charter-Token` CSRF header attachment (`src/client/api.ts:111-113`).

---

## Section 3 — Payload & Response Schema Parity (`PASS`)

- **PO-02:** Client and server share canonical TypeScript schemas (`src/shared/schema.ts`, `src/shared/rpg-types.ts`), and `loadRpgCheckpoint()` (`src/client/api.ts:321-361`) models HTTP `409 SNAPSHOT_PACK_MISMATCH` as a typed discriminated union (`StudioRpgLoadMismatch`) carrying `backupJson` and `savedPackHash` so authors can trigger deterministic state migration (`migrate: true`) without data loss.

---

## Section 4 — Error-Surface Fidelity (`FAIL`)

### Finding HW-01 — Anchor image upload dropzones omit `try/catch` around `POST /api/projects/:id/rooms/:roomId/anchor`, swallowing `400`/`413`/`403` `ApiError`s into unhandled rejections

- **Severity:** High
- **Failure class:** `swallowed_backend_error`
- **Section:** `error_surface_fidelity`
- **Surface:** `src/client/components/inspector/AnchorsTab.tsx:150-167, 560-578, 624-642, 700-716` & `src/client/App.tsx:338-365, 1173-1181`
- **Load displaced to:** `verification`, `trust`, `time`
- **Evidence state:** Observed ([control-wiring-map.json](./control-wiring-map.json), [handler-wiring-scorecard.json](./handler-wiring-scorecard.json))

**Issue:**
In `src/client/App.tsx`, `handleUploadSplat` (`lines 383-415`), `handleUploadOccupantSprite` (`lines 435-456`), `handleUploadHotspotSprite` (`lines 468-531`), `handleUploadDialogueNodeVoice` (`lines 542-565`), and `handleImportPoses` (`lines 570-590`) all wrap their backend upload calls in `try { ... } catch (err) { showToast('... upload failed: ...'); }`.

By contrast, `AnchorsTab.tsx:150-167` uses `try { ... await onUploadAnchor(...); } finally { setUploadingSlot(null); }` with **no `catch`**, and `App.tsx:338-365` (`handleUploadAnchor`, also called by `WalkableStage` `onPinCanvasFrame` at `App.tsx:1173-1181`) has **no `try/catch`**:

```tsx
const handleUploadAnchor = async (
  roomId: string,
  slot: ClientAnchorSlot,
  base64Data: string,
  architecturalOnly: boolean,
  provenanceKind: 'manual-upload' | 'pinned-walk-frame' = 'manual-upload',
) => {
  if (!project) return;
  if (dirty) {
    await saveProject(project);
    setDirty(false);
  }
  const res = await uploadRoomAnchor({ ... });
  ...
  showToast(`Pinned ${slot} anchor ...`);
};
```

**Why it matters:**
When an author drops a high-resolution concept PNG whose base64 JSON envelope exceeds `MAX_JSON_BODY_BYTES` (`14 MiB`, HTTP `413 PAYLOAD_TOO_LARGE` at `studio-server.ts:107, 205`) or an unsupported/corrupt image rejected by `sharp` (HTTP `400`), the `"Compressing via sharp (≤44,000 B)…"` label briefly flashes and reverts to idle with **zero toast or inline error**, leaking an unhandled promise rejection (`void handleFileSelected(...)`).

**Fix:**
Wrap the body of `handleUploadAnchor` in `src/client/App.tsx:338-365` in `try { ... } catch (err) { showToast(\`Anchor upload failed: \${err instanceof Error ? err.message : String(err)}\`); }`, matching `handleUploadSplat`.

---

### Finding HW-02 — Destructive Anchor and Splat `"Remove"` buttons lack `try/catch` and in-flight disablement on `DELETE` endpoints

- **Severity:** High
- **Failure class:** `swallowed_backend_error`
- **Section:** `error_surface_fidelity` (secondary: `double_submit_and_idempotency`)
- **Surface:** `src/client/App.tsx:367-374, 418-425` & `src/client/components/inspector/AnchorsTab.tsx:516-521, 585-591, 668-675`
- **Load displaced to:** `verification`, `trust`
- **Evidence state:** Observed

**Issue:**
`handleDeleteAnchor` (`App.tsx:367-374`) and `handleDeleteSplat` (`App.tsx:418-425`) call `deleteRoomAnchor` (`DELETE /api/projects/:id/rooms/:roomId/anchor/:slot`) and `deleteRoomSplat` (`DELETE /api/projects/:id/rooms/:roomId/splat`) with no `try/catch` and no pending disabled state on the `"Remove"` buttons (`onClick={() => void onDeleteAnchor(...)}`).

**Why it matters:**
If the Studio server returns `403`, `404`, or `500` (or was stopped in the terminal), clicking `"Remove"` produces no UI response and leaks an unhandled `ApiError` rejection, leaving the stale preview card mounted with no explanation.

**Fix:**
Wrap both `handleDeleteAnchor` and `handleDeleteSplat` in `try/catch` calling `showToast(\`Remove failed: ...\`)`, and track `deletingSlot` / `deletingSplat` in `AnchorsTab.tsx` to disable `"Remove"` while the `DELETE` request is in flight.

---

### Finding HW-03 — Topbar `"Export Phase 2 Split"` and `"Select World Project"` omit `try/catch`, swallowing HTTP `4xx`/`5xx` failures (and discarding dirty edits on project switch)

- **Severity:** High
- **Failure class:** `swallowed_backend_error`
- **Section:** `error_surface_fidelity` (secondary: `optimistic_ui_and_transactional_honesty`)
- **Surface:** `src/client/App.tsx:149-164, 736-750, 980-991, 1097-1104`
- **Load displaced to:** `verification`, `recovery / undo`, `trust`
- **Evidence state:** Observed

**Issue:**
1. `handleExportSplit` (`App.tsx:736-750`, wired via `onClick={() => void handleExportSplit()}` at line 1100) calls `await fetchPhase2SplitExport(project.id)` (`GET /api/projects/:id/export/split`) with no `try/catch` and no busy guard — unlike `handleExportBundle`, `handleExportPlayerZip`, and `handleExportEngineZip` (`App.tsx:630-713`).
2. `openProjectById` (`App.tsx:149-164`, wired via `onChange={(e) => void openProjectById(e.target.value)}` at line 983) calls `await loadProject(id)` (`GET /api/projects/:id`) with no `try/catch`, and when `dirty === true`, overwrites `project` and calls `setDirty(false)` (`line 161`) without auto-saving or confirming!

**Fix:**
Wrap `handleExportSplit` and `openProjectById` in `try/catch` with `showToast(...)`, add an `exportingSplit` disabled guard to `"Export Phase 2 Split"`, and auto-save (or prompt confirmation) in `openProjectById` when `dirty === true` (matching `handleExportBundle`'s `if (dirty) await handleSave()` pattern).

---

## Section 5 — Optimistic UI & Transactional Honesty (`WARN`)

Cross-referenced with **HW-03** (`dirty` state silently discarded on project dropdown change).

- **PO-01:** `PaidSpendModal.tsx:16-53` (`autoFocus` on `"Cancel ($0)"`, explicit USD/sec rate and estimated burst cost) paired with server-side `SpendGuard` (`studio-server.ts:65, 305-306`) guarantees zero unconfirmed or optimistic paid Genie 4 spend, updating topbar USD and RPD counters strictly from server-verified `SpendSummary` payloads.

---

## Section 6 — Loading, Timeout & Recovery (`WARN`)

### Finding HW-06 — Studio REST client (`api.ts`) omits `AbortSignal` timeouts, leaving `bundleBusy` / `saving` / `rpgBusy` buttons indefinitely disabled on stalled responses

- **Severity:** Medium
- **Failure class:** `stuck_pending_spinner`
- **Section:** `loading_timeout_and_recovery`
- **Surface:** `src/client/api.ts:106-130, 715, 741, 772` & `src/client/App.tsx:204-218, 630-713, 753-787`
- **Load displaced to:** `time`, `recovery / undo`
- **Evidence state:** Observed

**Issue:**
`requestJson()` (`api.ts:106-130`) and the binary archive download functions (`downloadProjectBundle`, `downloadPlayerZip`, `downloadEngineZip` at `api.ts:707-791`) invoke `fetch(url, ...)` without `AbortSignal.timeout(...)`. If a multi-room `.cwbundle.tgz` / `.zip` stream or sidecar boot stalls without closing the TCP socket, `bundleBusy`, `saving`, or `rpgBusy` remains `true` indefinitely (`"Exporting…"`, `"Saving…"`, `"Booting RPG…"`), and closing the export modal with `Escape` leaves `bundleBusy` locked when the user reopens it.

**Fix:**
Add default `AbortSignal.timeout(30_000)` on JSON metadata mutations (`requestJson`) and `AbortSignal.timeout(120_000)` (plus an optional `AbortController` cancel button in the export modal) on large binary archive uploads/downloads.

---

## Section 7 — Double-Submit & Idempotency (`FAIL`)

### Finding HW-04 — Create New Room / Town modal submit button lacks in-flight disablement or idempotency guard on non-idempotent `POST /api/projects`

- **Severity:** High
- **Failure class:** `unguarded_double_submit`
- **Section:** `double_submit_and_idempotency`
- **Surface:** `src/client/App.tsx:284-309, 1622-1666` & `src/client/api.ts:152-161` — `"Create Town"` / `"Create Room"`
- **Load displaced to:** `recovery / undo`, `trust`
- **Evidence state:** Observed

**Issue:**
`handleCreateSubmit` (`App.tsx:284-309`) stops any active RPG session, sends `POST /api/projects` (`createProject`), and refreshes project summaries without setting a `creating` state or disabling `<button type="submit" className="primary">` (`App.tsx:1662`). Because `POST /api/projects` mints a fresh project directory per call without an `Idempotency-Key`, a rapid double-click or double-Enter creates two duplicate world projects on disk before `setNewModalKind(null)` unmounts the modal at line 302.

**Fix:**
Add `const [creatingProject, setCreatingProject] = useState(false)` in `App.tsx`, guard `if (!newModalKind || creatingProject) return;`, and bind `disabled={creatingProject}` (`{creatingProject ? 'Creating…' : ...}`) on the modal submit button.

---

**Positive observations for Section 7:**
- **PO-04:** `Save Changes` (`saving`), `Play RPG` / `Stop RPG` (`rpgBusy`), and all three archive export buttons in the `.cwbundle` modal (`bundleBusy`) enforce synchronous re-entry guards and `disabled` attributes throughout flight.

---

## Section 8 — Dynamic & Conditional Control Coverage (`WARN`)

Diffing `WebSketchCapture` across the `Anchors` inspector tab and the 4 Studio modals (`Create World`, `Export .cwbundle`, `Town Audit`, `Worker Probe`, plus `PaidSpendModal`) added `7` `dynamic_diff_reveal` controls (`21` total), catching **HW-01**, **HW-02**, **HW-04**, **HW-05**, and **HW-06** inside dynamically mounted surfaces.

### Finding HW-05 — Worker Probe modal `"Re-probe :8090"` swallows `/api/worker/probe` HTTP errors and `"Copy Launch Cmd"` leaves clipboard rejection unhandled

- **Severity:** Medium
- **Failure class:** `swallowed_backend_error`
- **Section:** `dynamic_and_conditional_control_coverage` (secondary: `error_surface_fidelity`)
- **Surface:** `src/client/App.tsx:137-147, 1590-1610` — Worker Probe Modal
- **Load displaced to:** `verification`, `configuration`
- **Evidence state:** Observed

**Issue:**
1. While silent failure is appropriate for the automatic boot-time background probe (`App.tsx:174-178`), the explicit `"Re-probe :8090"` button inside the Worker Probe modal (`App.tsx:1607`) calls `refreshWorkerProbe()` (`lines 137-147`), which swallows all HTTP/network errors via `catch { // ignore probe failure }` — leaving stale `workerProbe` badges on screen with no toast if the Studio server itself failed (`500` or disconnected).
2. The adjacent `"Copy Launch Cmd"` button (`App.tsx:1590-1602`) calls `void navigator.clipboard?.writeText(cmd).then(() => { showToast('Copied...'); })` with no `.catch(...)` and no fallback message when `navigator.clipboard` is unavailable or denied.

**Fix:**
Pass `{ manual: true }` to `refreshWorkerProbe(true)` from `"Re-probe :8090"` so manual re-probes surface `showToast(\`Worker probe failed: ...\`)` (and mark `workerProbe` offline on Studio error), and append `.catch(() => showToast('Clipboard access blocked — select and copy command manually.'))` on `"Copy Launch Cmd"`.

---

**Positive observations for Section 8:**
- **PO-05:** `Town Audit` modal (`App.tsx:1313-1529`) dynamically links every reachability/encounter/equipment audit finding button (`handleFocusAuditFinding`) directly to the offending room and `RoomInspector` tab via monotonic `nonce`.
