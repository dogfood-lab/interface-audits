# Changelog — Handler & Backend-Wiring Integrity Audit (`HW`)

## v0.1.0 — 2026-12-14 (Draft → Pressure-tested → Frozen)

- **Authored 8-section rubric & skill ([issue #22](https://github.com/dogfood-lab/interface-audits/issues/22)):**
  - Grounded `RUBRIC.md` in 12 protocol and empirical specifications (`[F1]`–`[F12]`: WHATWG `<button type="button">` default suppression, CDP `DOMDebugger.getEventListeners` `depth: 1` vs. React root delegation, Next.js `Next-Action` manifest skew, MCP `tools/call` `result.isError: true`, IETF `Idempotency-Key`, and `@mcptoolshop/websketch-ir` `v2.3.2` FNV-1a `fingerprintCapture` vs. `fingerprintLayout`).
  - Added standalone-compilable `schemas/finding.extensions.json` (`failure_class`, `control_ref`, `receipts`, `$defs.CoverageLedger`) and `schemas/control-wiring-map.schema.json`.
  - Shipped `scripts/verify-handler-wiring.mjs` + `tests/handler-wiring.test.mjs` 10-control `node:http` reference calibration fixture (`10/10` `100.0%` coverage ledger, `7/7` hard-failure detections `HW-01`..`HW-07`, `0/3` false positives) and optional `$0`-default Colab T4 sharded batch planner (`scripts/colab-audit-shards.mjs` via `@mcptoolshop/colab-compute@^0.2.0`).
- **PT0 (`evidence/pt0-ai-jam-cockpit/`, 2026-12-14):**
  - Audited `@mcptoolshop/ai-jam-sessions@2.12.0` Browser Cockpit (`apps/cockpit`, `21/21` in-scope controls, `100.0%` coverage; `5` Observed findings `3H / 2M` + `5` positive observations), advancing `HW` from `Draft` → `Pressure-tested v0.1.0`.
- **PT1 (`evidence/pt1-charter-worlds-studio/`, 2026-12-14):**
  - Audited `charter-worlds@1.0.0-rc.1` React 19 Studio UI + Node HTTP/WebSocket Studio Server (`src/client/` + `src/server/studio-server.ts`, `21/21` controls, `100.0%` coverage; `6` Observed findings `4H / 2M` + `5` positive observations). All findings classified cleanly under Sections 1–8 with **zero rubric modifications**, advancing `HW` from `Pressure-tested v0.1.0` → **`Frozen v0.1.0`**.
