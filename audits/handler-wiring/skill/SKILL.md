---
name: handler-wiring-audit
description: Run the Handler & Backend-Wiring Integrity (HW) audit on a web application or full-stack surface using @mcptoolshop/websketch-ir structural captures, multi-protocol backend route mapping, and sandboxed fault-injection receipts.
---

# Handler & Backend-Wiring Integrity Audit Skill (`HW`)

## Triggers

Invoke when the user asks to:
- `Run handler-wiring audit on <target_url> [with repo <path> | openapi <spec>]`
- `Audit every button and backend handler on <target_url>`
- `Check dead buttons, swallowed errors, or API contract drift on <target_url>`

## Non-Negotiable Safety & Privacy Invariants (`SECURITY.md`)

1. **Strict Origin Egress Lock:** Only send requests to `<target_url>`'s origin. Intercept and abort any cross-origin navigation or third-party outbound webhook, recording external links as `actuation_status: "exempt_external"` (`mapping_status: "exempt_external_nav"`).
2. **Three-Tier Write & Destructive Sandbox:**
   - `read_only`: Live passthrough on target origin.
   - `reversible_write`: Dry-run header (`X-Interface-Audit-Dry-Run: 1`), local ephemeral/savepoint state, or `page.route()` sandbox fulfillment on live production targets, followed by **Pass B** fault injection (`HTTP 500` / `422`, `QuotaExceededError`, or MCP `result.isError: true`).
   - `destructive` (`style_intent: "destructive"`, `DELETE`, or `delete`/`revoke`/`destroy`/`charge`/`pay`/`bake`/`publish` tokens): **Mandatory `route_fulfill_sandbox_fixture`** — capture the outbound wire payload for schema verification, block real transmission, and run dual fulfillment (Pass A `200 OK` fixture, Pass B `500` fault fixture).
3. **Evidence Scope & Redaction:** Write outputs strictly under `audits/handler-wiring/evidence/<run-id>/`. Strip cookies, `Authorization` headers, tokens, PII, raw JS stack traces, and local machine paths (`original_rubric_note` redaction). Assert `"private_content_captured": false` in `evidence_mode` only after manual/automated redaction verification. Never Spend GPU/Colab CUs unless `--execute` is explicitly authorized by the user.

---

## Three-Stage Procedure

### Stage 1 — Backend ↔ UI Mapping (`control-wiring-map.json`)

1. **Index Backend & Client Call Sites** (choose `full_repo_plus_live`, `openapi_plus_live`, or `live_blackbox_only`):
   - **HTTP REST / GraphQL:** Extract `(method, path_pattern, request_schema, response_schema)` and client `fetch` / SDK call sites.
   - **Next.js Server Actions:** Index `'use server'` exports / `server-reference-manifest.json` keyed by `(POST, pathname, Next-Action)`.
   - **WebSocket / IPC / MCP / Local Storage:** Index message discriminators, MCP `tools/call` tool names (treating `result.isError === true` as error envelope), and `localStorage` persistence keys.
2. **Capture Initial `WebSketchCapture` (`@mcptoolshop/websketch-ir`):**
   - Compile visible DOM primitives (`BUTTON`, `LINK`, `INPUT`, `CHECKBOX`, `RADIO`, `FORM`, `MODAL`, `TABLE`) and validate with `validateCapture()` / `parseCapture()`.
   - Record `fingerprintCapture(capture)` and `fingerprintLayout(capture)`.
3. **Four-Tier `HandlerSignal` Extraction Cascade:**
   - **Tier 1 (`dom_attribute`):** `<a href>` (excluding `#` / `javascript:void(0)`), `<form action>`, `<button type="submit">` inside `<form>` (`type="button"` fails Tier 1).
   - **Tier 2 (`framework_fiber_vnode`):** Per-node component props (`__reactProps$`, Vue/Svelte vnode handlers), flagging empty `() => {}` stubs.
   - **Tier 3 (`cdp_listener`):** `DOMDebugger.getEventListeners({ objectId, depth: 1, pierce: true })` (never `depth: -1`, which misattributes root delegation to dead buttons).
   - **Tier 4 (`ast_static_callgraph`):** Join handler source location / component name to Stage 1 client call sites to populate `expected_dispatches`.
4. **Anchor & Classify:**
   - Pair 64-bit FNV-1a `node_id` with a text-invariant `structural_anchor` (`landmark_path`, `role`, `sibling_ordinal`, quantized `bbox_norm`) so pending label changes (`"Save"` → `"Saving..."`) never orphan identity.
   - Write `audits/handler-wiring/evidence/<run-id>/control-wiring-map.json` conforming to `../schemas/control-wiring-map.schema.json`.

### Stage 2 — Quotient Walkthrough, Dynamic Reveal & Fault Injection

1. Maintain a queue of unvisited controls and a visited layout set keyed by `fingerprintLayout(capture)` (preventing infinite pagination/list loops).
2. For each in-scope control:
   - Capture `before` (`fingerprintCapture`).
   - Actuate under its `isolation_strategy` (**Pass A**). Sample `pending` state (`control_disabled_while_pending`, `fingerprint_pending`) and settled `after` state (`diff(before, after)`).
   - If `diff(before, after)` reveals new interactive primitives (e.g., `MODAL`, drawer, tab panel, dropdown menu), append them to `control-wiring-map.json` with `discovery_phase: "dynamic_diff_reveal"` and `revealed_by_parent_node_id`.
   - For `reversible_write` and `destructive` controls:
     - Run **Pass B (Fault Injection):** Replay actuation against synthetic `HTTP 500` / `422` (or `QuotaExceededError` / MCP `isError: true`) and inspect `diff(before, after)` for `error_surface_rendered` vs. `no_change` (`S4`) or `success_confirmation` (`S5`).
     - Run **Double-Actuation Probe (`S7`):** On non-idempotent controls (`idempotent: false`), fire two actuations `< 100 ms` apart under a `150 ms` in-flight hold and check `request_count === 1 || idempotency_key_present === true`.

### Stage 3 — Truth-Table Classification & Evidence Output

Classify each control receipt via `scripts/verify-handler-wiring.mjs` (`evaluateControlObservation`) and write four files into `audits/handler-wiring/evidence/<run-id>/`:

1. `control-wiring-map.json` — Validated against `audits/handler-wiring/schemas/control-wiring-map.schema.json`.
2. `handler-wiring-findings.md` — Narrative findings following [`RUBRIC.md`](../RUBRIC.md) & [`../../../shared/finding-format.md`](../../../shared/finding-format.md).
3. `handler-wiring-scorecard.json` — Validated against `shared/schemas/scorecard.base.schema.json` + `audits/handler-wiring/schemas/finding.extensions.json` (including `coverage_ledger` for Section 8).
4. `remediation-priority-list.md` — Findings ranked by `severity × leverage`.

Verify locally before finishing:

```bash
npm run verify
```

### Optional: Sharded Portfolio Batch Evaluation on Colab T4 (`@mcptoolshop/colab-compute`)

When auditing large multi-route or multi-repo `WebSketchCapture` bundles (e.g., `50+` captured route maps), generate a `$0.00` dry-run T4 shard plan first:

```bash
node scripts/colab-audit-shards.mjs --plan
```

Only execute paid Colab Compute Units when the user explicitly authorizes `--execute --max-cu <cap>`.
