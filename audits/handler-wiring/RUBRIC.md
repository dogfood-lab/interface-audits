# Handler & Backend-Wiring Integrity Audit

> **Handler-Wiring Integrity Law**
>
> An interactive control that looks enabled, passes accessibility conformance, and accepts a click—yet drops the intent, talks to an orphaned or drifted backend contract, swallows an error, or claims success when the write failed—has not simplified the interface; it has displaced causal verification and state recovery onto the user.

> This audit does not ask whether a button has an ARIA label or 4.5:1 contrast. It asks **what happens when the user actuates every interactive control on the surface**—whether a real handler fires, dispatches a contract-valid payload to a live backend or local store, guards against duplicate mutation, and renders a truthful UI state transition on both success and failure.

## Purpose

Static accessibility scanners (`axe`, `Lighthouse`, `Pa11y`) evaluate DOM trees at rest. An unscripted `<button type="button">Save Changes</button>` or a submit button whose `catch (err) {}` block silently discards a `500` response scores `100/100` on every WCAG check while failing every user attempt to persist work.

This audit evaluates **deterministic transactional honesty** using [`@mcptoolshop/websketch-ir`](https://www.npmjs.com/package/@mcptoolshop/websketch-ir) (`v2.3+`) as a selector-free UI intermediate representation and structural before/after diff oracle (`diff(captureBefore, captureAfter)`). It is intended for:

- Full-stack web applications, SPAs, local-first Studio/Cockpit UIs with HTTP/WebSocket/IPC sidecars, Next.js Server Action surfaces, and MCP-backed web dashboards
- Pre-release and post-refactor audits where backend endpoints, schemas, or component props evolved independently of UI markup
- Catching silent causal regressions that neither static OpenAPI diff tools nor passive RUM "rage-click" heuristics detect alone

It is **not**:

- A WCAG 2.2 conformance scan (use `axe` / `Lighthouse` / `Pa11y` for static semantics and contrast)
- An epistemic AI-hallucination or citation-provenance review (owned by [`ai-trust-surface`](../ai-trust-surface/RUBRIC.md) `AT`)
- A physical target-size, keyboard-trap, or pointer-drag audit (owned by [`motor-access`](../motor-access/RUBRIC.md) `MA`)

### Boundary with AI Trust Surface (`AT`) and Motor Access (`MA`)

- **`ai-trust-surface` (`AT`)** owns probabilistic model honesty (citations, calibrated confidence, placebo preference toggles). **`handler-wiring` (`HW`)** owns deterministic wiring honesty across *every* interactive primitive (`BUTTON`, `FORM`, `LINK`, `INPUT`, `CHECKBOX`, `RADIO`). When an AI "Regenerate" or "Thumbs down" button drops its network request or swallows a `500`, `HW` scores the broken handler wiring (`HW` S1/S4); when the request succeeds (`200 OK`) but has zero downstream effect on model adaptation, `AT` S5 (`placebo_control`) owns it.
- **`motor-access` (`MA`)** owns undo availability and physical actuation cost. **`handler-wiring` (`HW`)** S7 (`unguarded_double_submit`) owns wire-level idempotency and pending-state re-entrancy locking when an anxious or motor-tremor double-click strikes a non-idempotent control within `< 300 ms`.

## How to use this audit

1. **Index & Map (Stage 1):** Index backend routes/actions/RPCs/local stores (when repo or OpenAPI spec is available) and compile the live DOM into a `WebSketchCapture` via `@mcptoolshop/websketch-ir`. Write `control-wiring-map.json` pairing each interactive `UINode`'s 64-bit FNV-1a `node_id` with a text-invariant `structural_anchor`, 4-tier `HandlerSignal`, expected backend dispatch, and safety class (`read_only`, `reversible_write`, `destructive`).
2. **Walk & Fault-Inject (Stage 2):** Walk **100% of in-scope controls** (quotienting visited states by `fingerprintLayout(capture)` and enqueueing dynamically revealed `MODAL`/menu controls discovered via `diff()`). For `reversible_write` and `destructive` controls, run both **Pass A** (`200 OK` / dry-run or sandboxed fulfillment) and **Pass B** (synthetic `500` / `422` or MCP `isError: true` fault injection).
3. **Record Three Orthogonal Receipts per Control:**
   - `network_backend` (did the expected route/store fire, match schema, and return `2xx`?)
   - `websketch_diff` (`fingerprint_before`, `fingerprint_pending`, `fingerprint_after`, `structural_delta_detected`, `terminal_ui_outcome`)
   - `console_runtime` (uncaught exceptions, unhandled promise rejections, sanitized error summaries)
4. **Score Sections 1–8:** Walk the eight sections in order. Any section Fail (`>= 1` Critical or `>= 3` Highs, or `< 100%` unexcused control coverage in Section 8) produces an overall Fail.

---

## Research & protocol grounding

1. **Static DOM accessibility conformance is orthogonal to event-handler liveness: `<button type="button">` inside a `<form>` carries valid button semantics while suppressing native HTML form submission if no script listener binds to it.** WHATWG HTML Living Standard §4.10.5 (`button` element `type=button` state). Grounds S1's Tier-1 rule flagging unscripted `type="button"` primitives inside forms as `dead_control`.
2. **Framework synthetic event delegation attaches root-level listeners that make naive ancestor-listener queries (`DOMDebugger.getEventListeners` with `depth: -1`) report every inert child element as "bound."** Chrome DevTools Protocol `DOMDebugger.getEventListeners` specification & React Fiber synthetic event architecture (`__reactProps$` per-node binding vs. root container delegation). Grounds Stage 1's Four-Tier Handler Extraction Cascade (`depth: 1, pierce: true` + fiber props inspection + Stage 2 actuation proof).
3. **Passive RUM "dead-click" heuristics only observe absence of DOM/network mutation within a timeout window; they cannot detect requests sent to deprecated endpoints, drifted payload schemas, or false optimistic success toasts.** Empirical observability gap across session-replay dead/rage-click detectors vs. contract-aware verification. Grounds pairing Stage 1 static route/schema indexing with Stage 2 `WebSketchCapture` structural diffing.
4. **Independent client/server evolution causes silent payload contract drift when request fields are renamed, dropped, or coerced without shared runtime validation.** OpenAPI 3.1 / JSON Schema Draft 2020-12 wire-validation literature. Grounds S3 (`payload_contract_drift`) checking outbound wire payloads and inbound response bodies against declared route schemas.
5. **In Next.js App Router applications, `'use server'` functions multiplex over `POST` to the page pathname discriminated by the `Next-Action` header hash from `server-reference-manifest.json`; bundle/server skew produces unrecognized-action failures invisible to URL-only route mappers.** Next.js Server Actions wire protocol. Grounds S2 keying Server Action dispatches by `(POST, pathname, Next-Action)` rather than bare URL.
6. **Model Context Protocol (MCP) JSON-RPC `tools/call` responses report tool execution failures inside HTTP/JSON-RPC success envelopes via `result.isError: true` rather than transport-level error codes.** MCP Specification (`tools/call` error reporting). Grounds S4 and S5 treating `result.isError === true` (and GraphQL `200 OK` with non-empty `errors[]`) identically to HTTP `4xx`/`5xx` failures.
7. **Empty `catch {}` blocks and unhandled rejected Promises leave users facing an unchanged screen after a failed action, forcing manual page reloads or out-of-band record checks to determine whether work was lost.** Asynchronous JS exception-handling empirical studies. Grounds S4 (`swallowed_backend_error`) requiring an observable `error_surface_rendered` structural delta in `diff(captureBefore, captureAfter)` under Pass B fault injection.
8. **Optimistic UI updates that emit immediate success confirmation ("Saved", "Deleted", optimistic list removal) without rolling back or surfacing an error banner when the underlying mutation rejects actively deceive the user about persisted system state.** Optimistic concurrency & eventual-consistency UX failure taxonomy. Grounds S5 (`false_optimistic_confirmation`) as an automatic **Critical** on `destructive` or core data-loss writes and **High** on `reversible_write` controls.
9. **Unbounded `await` handlers without `finally` state cleanup or request timeouts trap buttons in permanent `disabled` / `"Saving..."` states (`stuck_pending`), locking users out of retry without destroying local draft state via hard refresh.** UI state-machine liveness & recovery doctrine. Grounds S6 (`stuck_pending_spinner`).
10. **Non-idempotent write endpoints (`POST` order, invite, bake, or token creation) actuated twice within `< 300 ms` create duplicate server records or race hazards unless guarded by immediate pending-disable (`disabled` / `aria-busy`) or an `Idempotency-Key` header.** IETF HTTPAPI `Idempotency-Key` header specification (`draft-ietf-httpapi-idempotency-key-header`). Grounds S7 (`unguarded_double_submit`).
11. **WebSocket connections opened inside Web Workers bypass single page-level CDP network listeners unless `Target.attachToTarget` monitors worker sessions.** Chrome DevTools Protocol `Target` & `Network.webSocketFrameSent` specification. Grounds Stage 2 multi-target WebSocket receipt collection.
12. **Content-inclusive node hashes (64-bit FNV-1a over label text) mutate as soon as a clicked button changes label from `"Save"` to `"Saving..."`, whereas layout-and-role structural anchors (`landmark_path + role + sibling_ordinal + quantized bbox`) remain invariant across pending transitions.** `@mcptoolshop/websketch-ir` `hash.ts` & `diff.ts` (`fingerprintCapture` vs. `fingerprintLayout`). Grounds pairing `node_id` with `structural_anchor` in `control-wiring-map.json` and quotienting dynamic crawls by `fingerprintLayout`.

---

## Section 1 — Dead Controls (`dead_control`)

**Purpose.** Verify that every enabled interactive primitive actually executes a bound handler and produces an observable backend dispatch or valid client state transition when actuated.

**Failure modes.**
- `<button type="button">` inside or outside a `<form>` with no event listener attached (`extraction_tier: "none"`).
- Placeholder callbacks (`onClick={() => {}}`, `href="#"`, `javascript:void(0)`) left behind in shipped UI.
- Controls disabled visually via CSS (`opacity: 0.5`) without `disabled` / `aria-disabled="true"`, or enabled visually while early-returning silently because a hidden precondition is unmet.

**Audit questions.**
1. When actuated in a valid state, does the control either fire a backend/IPC/storage dispatch (`network_backend.fired === true`) or produce a non-empty `WebSketchCapture` structural delta (`structural_delta_detected === true`, e.g., modal/tab/theme toggle or inline validation)?
2. If the control is intentionally inactive in the current state, does it expose programmatic `disabled` / `aria-disabled="true"` and explain why?

**Standards / research anchors.** `[F1]`, `[F2]`, `[F3]`.

**Severity classification.**
- **Critical:** Core workflow submit/save/primary CTA (`style_intent: "primary"` or sole task completion path) is completely inert (`feature loss`, `time`).
- **High:** Secondary workflow action (export, filter apply, modal action, audio/preview trigger) is inert (`feature loss`, `verification`).
- **Medium:** Auxiliary convenience control (copy button, secondary toolbar shortcut) is inert with an obvious manual workaround.

**Automation.** Yes (`network_backend.fired === false && structural_delta_detected === false`).

---

## Section 2 — Unmapped or Orphan Endpoints (`unmapped_or_orphan_endpoint`)

**Purpose.** Catch frontend controls wired to nonexistent, removed, method-mismatched, or build-skewed backend routes, Server Actions, or RPC/IPC/MCP handlers.

**Failure modes.**
- Frontend calls `POST /api/v1/export` after backend migrated to `/api/v2/export` (`HTTP 404` / `405`).
- Stale Next.js `Next-Action` hash after deployment skew (`unrecognized-action-error`).
- Desktop/sidecar UI dispatches an IPC channel or MCP tool name (`tools/call`) absent from the server registry.
- Static repo scan (`full_repo_plus_live`) shows `mapping_status: "unmapped_suspect"` where client `fetch` URL matches zero registered server routes.

**Audit questions.**
1. Does every `mapped_backend` control resolve to an existing route/handler in the backend index and receive a non-`404`/`405`/`501` route match at runtime?
2. When an optional local sidecar or daemon is offline by design in standalone mode, does the UI preflight reachability and disable or clearly badge sidecar-only buttons rather than firing blind `ERR_CONNECTION_REFUSED` / `404` requests?

**Standards / research anchors.** `[F3]`, `[F5]`, `[F6]`.

**Severity classification.**
- **Critical:** Primary data-persistence or task-completion control targets an orphan `404`/`405` endpoint.
- **High:** Feature button (export, bake, sync, preview) targets an unregistered route or unpreflighted missing sidecar endpoint without graceful capability gating.
- **Medium:** Non-essential telemetry/prefetch endpoint returns `404` without degrading visible user state.

**Automation.** Yes (`http_status` in `{404, 405, 501}` or static `unmapped_suspect` confirmed on wire).

---

## Section 3 — Payload Contract Drift (`payload_contract_drift`)

**Purpose.** Verify that outbound request payloads and inbound responses conform to the backend's active parameter and schema contract.

**Failure modes.**
- UI sends `{ userEmail }` while backend schema requires `{ email }` (`HTTP 400` / `422` validation failure caused by client code, not user input, or silent server-side field drop).
- Backend response omits or renames a field the UI handler dereferences, triggering a `TypeError` in `console_runtime` during response rendering.

**Audit questions.**
1. Does the outbound wire payload satisfy the route's request schema (`schema_valid === true`, `schema_drift_fields: []`) when valid form inputs are supplied?
2. Does the UI parse the live response schema without throwing runtime `TypeError` / schema exceptions?

**Standards / research anchors.** `[F4]`, `[F6]`.

**Severity classification.**
- **Critical:** Contract drift blocks valid user submissions (`400`/`422` on valid input) or silently drops required user data fields on write.
- **High:** Response schema drift throws a client exception that aborts UI state update after the backend mutation already committed.
- **Medium:** Optional parameter drift causes a non-fatal fallback or ignored filter flag.

**Automation.** Yes (in `full_repo_plus_live` and `openapi_plus_live` modes via Ajv wire validation + `console_runtime`).

---

## Section 4 — Swallowed Backend Errors (`swallowed_backend_error`)

**Purpose.** Ensure that when a backend request, WebSocket command, local storage write, or MCP tool call fails, the surface renders an honest, perceivable error state rather than failing silently.

**Failure modes.**
- `try { await fetch(...) } catch {}` or `.catch(console.error)` with zero UI feedback (`terminal_ui_outcome: "no_change"`).
- `fetch()` response unchecked for `!res.ok` (treating `HTTP 500` JSON error body as empty data).
- GraphQL `200 OK` with `errors: [...]` or MCP `result.isError === true` treated as a no-op without alerting the user.
- `localStorage.setItem` `QuotaExceededError` or blocked storage caught and discarded while user believes changes auto-saved.

**Audit questions.**
1. Under Pass B fault injection (`HTTP 500` / `422`, network abort, `QuotaExceededError`, or MCP `isError: true`), does `diff(captureBefore, captureAfter)` show `terminal_ui_outcome: "error_surface_rendered"` (alert banner, inline error message, or retry affordance)?
2. Does the surface preserve the user's unsaved input so they can retry without re-typing?

**Standards / research anchors.** `[F6]`, `[F7]`, `[F11]`.

**Severity classification.**
- **Critical:** User-initiated write/save/delete fails on the backend with zero visible error indicator *and* discards user input.
- **High:** Backend/sidecar error (`4xx`/`5xx` or `isError: true`) produces `terminal_ui_outcome: "no_change"` (silent failure; user must inspect DevTools or reload to discover failure).
- **Medium:** Error indicator appears briefly (`< 1.5 s` ephemeral toast) or lacks actionable context, forcing guesswork.

**Automation.** Yes (via Pass B `page.route()` / sandbox fault injection + `websketch_diff`).

---

## Section 5 — False Optimistic Confirmation (`false_optimistic_confirmation`)

**Purpose.** Catch the most deceptive failure class in modern web apps: telling the user an action succeeded (`"Saved!"`, `"Token revoked"`, item removed from list) when the backend rejected or failed the operation.

**Failure modes.**
- Optimistic UI state mutation commits before `await fetch(...)` and fails to roll back (`optimistic_rolled_back` missing) when `res.ok === false` or the Promise rejects.
- Success toast fires unconditionally after `fetch()` resolves (`HTTP 500` does not reject `fetch()` unless `res.ok` is checked!).
- Local UI badge flips to `"Synced"` / `"Saved"` even though persistence threw or timed out.

**Audit questions.**
1. Under Pass B fault injection (`HTTP 500` / `403` or `isError: true`), does the UI **never** end in `terminal_ui_outcome: "success_confirmation"`?
2. If optimistic UI updates are used, does failure deterministically trigger `optimistic_rolled_back` + `error_surface_rendered`?

**Standards / research anchors.** `[F7]`, `[F8]`.

**Severity classification (Precondition-Gated).**
- **Critical:** Any `destructive` control (revoke token, delete record, cancel order, security setting) or core authoring save renders `success_confirmation` on a failed backend write (`trust`, `verification`, `recovery / undo`).
- **High:** Non-destructive `reversible_write` (preference toggle, tag edit, bookmark) retains false optimistic state after backend rejection without rollback.

**Automation.** Yes (`status_ok === false && terminal_ui_outcome === "success_confirmation"`).

---

## Section 6 — Stuck Pending Spinners (`stuck_pending_spinner`)

**Purpose.** Verify that pending/loading transitions are bounded and recoverable—never stranding controls in permanent `disabled` or `"Saving..."` states when a request errors, aborts, or times out.

**Failure modes.**
- `setLoading(true)` before `await apiCall()` without `try ... finally { setLoading(false) }`, leaving the button permanently disabled on rejection.
- Missing `AbortSignal` / request timeout on hung backend or offline sidecar streams, trapping a modal or toolbar in `aria-busy="true"` indefinitely.

**Audit questions.**
1. After both Pass A (`200 OK`) and Pass B (`500` / network timeout) settle, does the control exit its pending state (`terminal_ui_outcome !== "stuck_pending"`) and restore retry capability?
2. Long-running operations (`> 3 s`, such as bakes or audio renders) expose a working Cancel button (`AbortController`) rather than locking the entire UI?

**Standards / research anchors.** `[F9]`.

**Severity classification.**
- **Critical:** Stuck pending lock traps a modal or page with unsaved user work and no cancel/escape path short of a destructive browser reload.
- **High:** Individual action button remains permanently disabled (`stuck_pending`) after a transient error or timeout.
- **Medium:** Pending spinner clears eventually (`> 15 s` default socket timeout) with no cancel button during the wait.

**Automation.** Yes (`fingerprint_pending` persists past settle window; `terminal_ui_outcome === "stuck_pending"`).

---

## Section 7 — Unguarded Double-Submit (`unguarded_double_submit`)

**Purpose.** Ensure rapid double-actuation (`< 250 ms` double-click or Enter-key bounce) on non-idempotent write controls cannot dispatch duplicate mutations.

**Failure modes.**
- `POST` button remains enabled during in-flight `fetch()` (`control_disabled_while_pending: false`), lacks an in-flight mutex ref, and sends no `Idempotency-Key` header—dispatching `request_count >= 2` identical mutations on a rapid double-click.

**Audit questions.**
1. When a non-idempotent `reversible_write` or `destructive` control (`expected_dispatches[*].idempotent === false`) receives two rapid actuations while the first request is held in flight (`150 ms` synthetic latency), does it either suppress the second dispatch (`request_count === 1` via pending-disable / in-flight lock) or attach an identical `Idempotency-Key` (`idempotency_key_present === true`)?

**Standards / research anchors.** `[F10]`.

**Severity classification.**
- **Critical:** Financial, paid-compute/GPU-spend, destructive, or external-notification action dispatches duplicate non-idempotent mutations on double-click.
- **High:** Standard record-creation `POST` (create item, duplicate project, post comment, enqueue job) creates duplicate entries on double-click.
- **Low:** Idempotent `PUT` / state overwrite dispatches twice harmlessly (redundant traffic only).

**Automation.** Yes (double-click probe under `150 ms` route hold checking `request_count` + `control_disabled_while_pending` + `idempotency_key_present`).

---

## Section 8 — Control Coverage Completeness (`control_coverage_completeness`)

**Purpose.** Process gate ensuring the audit actually mapped and tested **every** reachable interactive control on the audited surface—not a cherry-picked happy path—and exercised fault paths (`Pass B`) on write controls.

**Audit questions (Process Gate).**
1. Does `control-wiring-map.json` exist and validate against `schemas/control-wiring-map.schema.json`?
2. Did the walkthrough record a `CoverageLedger` covering both initial controls (`initial_capture`) and dynamically revealed modal/drawer/tab controls (`dynamic_diff_reveal` via `fingerprintLayout` quotienting)?
3. Were fault-injection probes (`Pass B`) executed on at least one write/backend control (or documented as `live_blackbox_only` / `client_only` if the surface has zero network writes)?

**Scoring Section 8.**
- **Pass:** `tested_controls === total_in_scope_controls` (`coverage_ratio === 1.0`), `control-wiring-map.json` schema-valid, and fault-path exercised where backend writes exist.
- **Warn:** `< 100%` actuation solely because role-locked, paid-gate, or unauthenticated controls could not be safely reached and every such control is logged as `unreachable_open_question` in `CoverageLedger` and `open_questions[]`.
- **Fail:** Any reachable in-scope interactive primitive was skipped without explanation, `control-wiring-map.json` is missing, or write controls were tested only on `200 OK` happy paths.

**Automation.** Yes (`CoverageLedger` validation in `scripts/verify-schemas.mjs`).

---

## Mapping `HW` Failure Classes to `load_displaced_to`

Every finding uses **only** values from the shared 11-item `load_displaced_to` enum (`shared/schemas/finding.base.schema.json`):

| `failure_class` | Section | Primary `load_displaced_to` values |
|---|---|---|
| `dead_control` | `dead_control` (`S1`) | `feature loss`, `verification`, `time` |
| `unmapped_or_orphan_endpoint` | `unmapped_or_orphan_endpoint` (`S2`) | `feature loss`, `verification`, `configuration` |
| `payload_contract_drift` | `payload_contract_drift` (`S3`) | `verification`, `recovery / undo`, `time` |
| `swallowed_backend_error` | `swallowed_backend_error` (`S4`) | `verification`, `trust`, `source recovery` |
| `false_optimistic_confirmation` | `false_optimistic_confirmation` (`S5`) | `trust`, `verification`, `recovery / undo` |
| `stuck_pending_spinner` | `stuck_pending_spinner` (`S6`) | `time`, `recovery / undo`, `feature loss` |
| `unguarded_double_submit` | `unguarded_double_submit` (`S7`) | `recovery / undo`, `verification`, `trust` |

---

## Finding format

Every finding in `handler-wiring-findings.md` conforms to [`../../shared/finding-format.md`](../../shared/finding-format.md) and carries the structured extension fields in `handler-wiring-scorecard.json` (`schemas/finding.extensions.json`):

```markdown
## Finding HW-01 — <short title>

Severity: Critical | High | Medium | Low
Section: dead_control | unmapped_or_orphan_endpoint | payload_contract_drift | swallowed_backend_error | false_optimistic_confirmation | stuck_pending_spinner | unguarded_double_submit
Surface: <route / landmark / control accessible label>
Load displaced to: <one or more shared enum values>
Evidence state: Observed | Inferred | Open question
Failure class: <failure_class enum>
Control ref: node_id `<16-hex>` · anchor `<16-hex>` · `<ROLE>` ("<label>", `<safety_class>`)

Issue:
<one paragraph describing the broken handler, contract mismatch, or false state transition>

Why it matters:
<one paragraph naming the verification, trust, time, recovery/undo, or feature-loss cost displaced onto the user>

Evidence:
<wire receipt + WebSketch before/after fingerprint & diff summary + sanitized console summary>

Fix:
<one paragraph concrete code/contract remediation preserving safety and truthfulness>
```

---

## Running this as a skill & automated verifier

- **Executable Skill:** [`skill/SKILL.md`](skill/SKILL.md) (`Run handler-wiring audit on <target_url> [with repo <path> | openapi <spec>]`).
- **Deterministic `@mcptoolshop/websketch-ir` Verifier & 10-Control Calibration Suite:** `node scripts/verify-handler-wiring.mjs` and `node --test tests/handler-wiring.test.mjs`.
- **Optional Zero-Default-Spend Colab T4 Sharded Batch Planner:** `node scripts/colab-audit-shards.mjs --plan` (uses `@mcptoolshop/colab-compute` for `$0.00` dry-run shard planning across `1x`–`2x T4` workers when scaling multi-route capture bundles).

## References

- WHATWG HTML Living Standard, §4.10.5 The `button` element (`[F1]`).
- Chrome DevTools Protocol, `DOMDebugger.getEventListeners` & `Target.attachToTarget` / `Network.webSocketFrameSent` (`[F2]`, `[F11]`).
- OpenAPI Initiative, OpenAPI Specification v3.1.0 & JSON Schema Draft 2020-12 (`[F4]`).
- Next.js App Router Server Actions Protocol (`Next-Action` & `server-reference-manifest.json`) (`[F5]`).
- Model Context Protocol Specification, `tools/call` `isError` result semantics (`[F6]`).
- IETF HTTPAPI Working Group, *The `Idempotency-Key` HTTP Header Field* (`draft-ietf-httpapi-idempotency-key-header`) (`[F10]`).
- `@mcptoolshop/websketch-ir` v2.3.2 (`grammar.ts`, `hash.ts`, `diff.ts`) (`[F12]`).
