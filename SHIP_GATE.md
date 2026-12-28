# Ship Gate

> Detected tags: `[all]` `[npm]`
>
> Published to npm as `@dogfood-lab/interface-audits` (rubrics, skills, JSON Schemas, and calibration evidence; OIDC Trusted Publishing). This repo currently has no standalone runner CLI binary, MCP server, vsix, or desktop artifact; items tagged `[cli]`, `[mcp]`, `[vsix]`, or `[desktop]` are SKIP'd with explicit future-applicability tracking below.

**Tags:** `[all]` every repo · `[npm]` `[pypi]` `[vsix]` `[desktop]` `[container]` published artifacts · `[mcp]` MCP servers · `[cli]` CLI tools

---

## A. Security Baseline

- [x] `[all]` SECURITY.md exists (2026-12-15) — see [`SECURITY.md`](SECURITY.md), includes GitHub Private Vulnerability Reporting (`/security/advisories/new`), supported `0.4.x` versions, response timeline, indirect prompt-injection boundary, and npm OIDC provenance verification
- [x] `[all]` README includes threat model paragraph (2026-05-12) — see "Threat surface" section of the README
- [x] `[all]` No secrets, tokens, or credentials in source or diagnostics output (2026-05-12) — verified via `git log` and `grep -R` over the repo at first push; no `.env`, no `.key`, no inline tokens
- [x] `[all]` No telemetry by default (2026-05-12) — stated explicitly in [`SECURITY.md`](SECURITY.md). No skill in this repo collects or transmits telemetry of any kind.

### Default safety posture

- [ ] `[cli|mcp|desktop]` SKIP: this repo currently has no CLI, MCP server, or desktop artifact. The audit skills are markdown contracts interpreted by Claude; they do not natively execute. Tracked under "Future applicability" below.
- [x] `[cli|mcp|desktop]` File operations constrained to known directories (2026-05-12) — documented in [`SECURITY.md`](SECURITY.md): skill file writes are scoped to `audits/<name>/evidence/<run-id>/`. This applies today to skill-driven runs even though no native CLI exists.
- [ ] `[mcp]` SKIP: no MCP server in this repo. When a runner MCP ships, this gate must be re-checked.
- [ ] `[mcp]` SKIP: no MCP server in this repo. The skill's output contract (findings + scorecard) is structured by design — see [`shared/finding-format.md`](shared/finding-format.md) and JSON schemas — so when an MCP runner ships, the structured-error rule is already satisfied at the data layer.

## B. Error Handling

- [x] `[all]` Errors follow the Structured Error Shape (2026-12-15) — applies to skill outputs and verification scripts. Every finding carries required fields (`id`, `severity`, `section`, `surface`, `load_displaced_to`, `evidence_state`, `evidence_summary`). Schemas enforce the base + per-audit extension shape across all 8 audits ([`shared/schemas/finding.base.schema.json`](shared/schemas/finding.base.schema.json), [`shared/schemas/scorecard.base.schema.json`](shared/schemas/scorecard.base.schema.json), `audits/*/schemas/finding.extensions.json`), and `scripts/verify-schemas.mjs` validates prefix uniqueness, section membership, and exact summary counts on every commit.
- [ ] `[cli]` SKIP: no CLI yet. When a runner CLI ships, exit-code policy must follow shipcheck B2 (0 ok, 1 user error, 2 runtime error, 3 partial success). Note: the existing `verify.sh` already follows this — exits 0 on success, 1 on validation failures, 2 on unexpected errors.
- [ ] `[cli]` SKIP: no CLI yet. When a runner CLI ships, this must be re-checked. Note: `verify-schemas.mjs` and `verify-links.mjs` print structured error lines (no raw stacks) by design; only the AJV `errors` array is rendered, not a thrown `Error.stack`.
- [ ] `[mcp]` SKIP: no MCP server. When one ships, re-check.
- [ ] `[mcp]` SKIP: no MCP server. The audit's Inferred / Open-question evidence states already encode the "degrade gracefully" doctrine at the data layer — an audit with insufficient evidence produces Open questions, not crashes. Reference for the future MCP design.
- [ ] `[desktop]` SKIP: no desktop artifact.
- [ ] `[vscode]` SKIP: no VS Code extension.

## C. Operator Docs

- [x] `[all]` README current (2026-05-12) — what it does, install/setup (`npm install` for dev verify; audits otherwise consumed as plain markdown), usage (skills invoked via Claude or compatible runner), supported platforms (Node 22+ for verify tooling; markdown-only consumption is platform-agnostic). See [`README.md`](README.md).
- [x] `[all]` CHANGELOG.md (Keep a Changelog format) (2026-05-12) — see [`CHANGELOG.md`](CHANGELOG.md) (monorepo) and [`audits/cognitive-load/CHANGELOG.md`](audits/cognitive-load/CHANGELOG.md) (per-audit). Both use `[version] - YYYY-MM-DD` headings with `Added` / `Changed` / `Security` / `Status` / `Evidence` subsections.
- [x] `[all]` LICENSE file present and repo states support status (2026-12-15) — MIT. See [`LICENSE`](LICENSE). Supported versions stated in [`SECURITY.md`](SECURITY.md): `0.4.x` Yes, `< 0.4` No.
- [ ] `[cli]` SKIP: no CLI yet. When a runner CLI ships, `--help` must be accurate per shipcheck C4.
- [ ] `[cli|mcp|desktop]` SKIP: no CLI/MCP/desktop yet. Skill output verbosity is documented per-skill in `audits/<name>/skill/SKILL.md`; when a runner CLI ships, this gate must be re-checked with secrets-redaction discipline.
- [ ] `[mcp]` SKIP: no MCP server. Skill tools are documented in their `SKILL.md` under "Inputs / Optional context / Outputs / Procedure"; the same contract format will apply when an MCP runner ships.
- [x] `[complex]` HANDBOOK.md / operator docs (2026-05-12, partial) — the Starlight handbook scaffolded under `site/` ships in this release at https://dogfood-lab.github.io/interface-audits/handbook/. Daily-ops coverage is light because the audit framework has no daemons or recovery scenarios yet. Will expand as runners ship.

## D. Shipping Hygiene

- [x] `[all]` `verify` script exists (2026-12-15) — [`verify.sh`](verify.sh) runs 8/8 schema + extension validation, `handler-wiring` live HTTP calibration, relative link check, `fast-check` + unit tests, `npm audit`, and `shipcheck audit` in one command (`npm run verify`).
- [x] `[all]` Version in manifest matches git tag (2026-12-15, on release) — [`package.json`](package.json) version matches the active `v0.4.x` release tag; `v1.0.0` remains reserved per `ROADMAP.md` Rule #1 until shared schemas and all 8 audit rubrics freeze across multiple targets.
- [x] `[all]` Dependency scanning runs in CI (2026-05-12) — `npm audit --audit-level=high` runs in CI (`.github/workflows/verify.yml`), and Dependabot opens weekly PRs (`.github/dependabot.yml`).
- [x] `[all]` Automated dependency update mechanism exists (2026-05-12) — [`.github/dependabot.yml`](.github/dependabot.yml) covers `github-actions` and `npm` ecosystems, weekly schedule.
- [x] `[npm]` Clean `npm pack --dry-run` tarball & OIDC provenance (2026-12-15) — [`package.json`](package.json) sets `"files": ["audits/", "shared/", ".brand/", "SECURITY.md", "CHANGELOG.md", "ROADMAP.md", "SHIP_GATE.md", "SCORECARD.md"]` and publishes `@dogfood-lab/interface-audits` via npm Trusted Publishing (OIDC) in `.github/workflows/release.yml`.
- [x] `[npm]` `engines.node` set (2026-05-12) — `engines.node: ">=22.0.0"` in [`package.json`](package.json).
- [x] `[npm]` Lockfile committed (2026-05-12) — `package-lock.json` committed at repo root.
- [ ] `[vsix]` SKIP: not a VS Code extension.
- [ ] `[desktop]` SKIP: not a desktop app.

## E. Identity (soft gate — does not block ship)

- [x] `[all]` Logo in README header (2026-05-12) — `.brand/readme.png` (interface-audits beagle), wired into README at width=400, centered.
- [x] `[all]` Translations (polyglot-mcp, 8 languages) (2026-05-12) — `README.{ja,zh,es,fr,hi,it,pt-BR}.md` produced locally via TranslateGemma (local Ollama); language nav bar wired into `README.md`.
- [x] `[org]` Landing page (@mcptoolshop/site-theme) (2026-05-12) — landing page scaffolded under `site/`, deployed via GitHub Pages at https://dogfood-lab.github.io/interface-audits/.
- [x] `[all]` GitHub repo metadata: description, homepage, topics (2026-05-12) — `gh repo view` confirms description, homepage, and topics set.

---

## Gate Rules

**Hard gate (A–D):** Must pass before any version is tagged or published.
If a section doesn't apply, mark `SKIP:` with justification — don't leave it unchecked.

**Soft gate (E):** Should be done. Product ships without it, but isn't "whole."

---

## Future applicability

Items currently SKIP'd that will need to be re-checked when the corresponding surface ships:

| When | Items to re-check |
|------|-------------------|
| First runner CLI ships | A5 (`--allow-*` flags), B2 (exit codes), B3 (no stack traces without `--debug`), C4 (`--help` accuracy), C5 (logging levels) |
| First runner MCP server ships | A5 (default safety posture), A7 (network egress off), A8 (no stack traces), B4 (structured tool errors), B5 (graceful degradation), C6 (tool documentation) |
| First desktop/vsix artifact | D8, D9, B6, B7 |

This list is the working punch-list for future shipcheck reaudits — not optional items left vague.
