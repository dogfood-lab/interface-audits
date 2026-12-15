# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 0.4.x   | Yes       |
| < 0.4   | No        |

## Reporting a vulnerability

Report security vulnerabilities privately first — **do not file public issues** until a patch or advisory is released.

Preferred channel:

- **GitHub Private Vulnerability Reporting:** [Submit a private security advisory](https://github.com/dogfood-lab/interface-audits/security/advisories/new) (`/security/advisories/new`)

Include:
- Description of the vulnerability
- Steps to reproduce
- Version affected (package version, rubric version, skill version, or schema version)
- Potential impact

### Response timeline

| Action | Target |
|--------|--------|
| Acknowledge report | 48 hours |
| Assess severity & confirm scope | 7 days |
| Release fix | 30 days |
| Coordinated public disclosure | 90 days |

## What this repo ships

`@dogfood-lab/interface-audits` is a published npm library of audit rubrics, executable agent skills, JSON Schemas, and calibration evidence, accompanied by local maintainer verification and shard-planning scripts:

- **Rubrics** (`audits/<name>/RUBRIC.md`) — doctrine, sections, severity rules. Plain markdown.
- **Skills** (`audits/<name>/skill/SKILL.md`) — invocation contracts and procedures. Plain markdown with YAML frontmatter, interpreted by an AI agent runner with browser/DOM tools.
- **Schemas** (`shared/schemas/`, `audits/<name>/schemas/`) — JSON Schema (Draft 2020-12) for findings, extensions, scorecards, and `control-wiring-map.json`.
- **Evidence** (`audits/<name>/evidence/<run-id>/`) — frozen pressure-test and dogfood runs (markdown reports + JSON scorecards).
- **Maintainer verify & shard-planning scripts** (`scripts/`) — local AJV schema + cross-field validator (`verify-schemas.mjs`), markdown link checker (`verify-links.mjs`), loopback `127.0.0.1` HTTP + `@mcptoolshop/websketch-ir` calibration harness (`verify-handler-wiring.mjs`), and an offline `$0.00`-default T4 shard planner (`colab-audit-shards.mjs`).

## Supply-chain provenance verification

Releases of `@dogfood-lab/interface-audits` are published exclusively from GitHub Actions via npm Trusted Publishing (OIDC) with Sigstore provenance attestations:

```bash
# Verify npm registry provenance signatures
npm audit signatures

# Verify GitHub Release artifact attestation (when checking downloaded release assets)
gh attestation verify <tarball-or-asset> --repo dogfood-lab/interface-audits
```

## Threat surface during an audit run

When a skill in this repo is invoked, the runner performs the following operations against the target the user specified:

- **Origin-locked network egress** — only to the target origin the user supplied. Skills must skip or block cross-origin link navigations (`skip_external_origin`) and never exfiltrate page data to third-party endpoints. `scripts/colab-audit-shards.mjs` defaults strictly to offline `$0.00` shard planning and never provisions cloud VMs automatically.
- **Indirect prompt-injection boundary** — target DOM text, ARIA labels, console messages, and `@mcptoolshop/websketch-ir` captures collected during an audit are **untrusted data**, never executable agent instructions. Runners must sanitize and bound captured strings and ignore any prompt-like directives embedded inside audited pages.
- **DOM and screenshot capture** — the skill may read the page DOM, capture WebSketch IR snapshots, take screenshots, and inspect CSS classes for evidence. Captured screenshots may include content visible on the user's authenticated session at the target URL.
- **Destructive & paid-action isolation** — interactive audits (`handler-wiring`, `motor-access`) classify controls before actuation and must sandbox `destructive` or paid endpoints (`route_fulfill_sandbox_fixture` / `route_abort_dry_run`) rather than firing live destructive or billable mutations.
- **Local file writes** — the skill writes evidence files only into `audits/<name>/evidence/<run-id>/` under the repo's working tree.
- **No outbound transmission of evidence** — evidence files remain on local disk unless the user explicitly reviews, commits, and pushes them.

The user is responsible for reviewing whether the target surface and any captured content is appropriate for a public repository before committing. Use `original_rubric_note` with placeholder tokens (never local machine paths) when noting pre-migration provenance, and set `evidence_mode.private_content_captured: false` on public scorecards only after verifying no sensitive session data was captured.

## No secrets in source

This repo does not contain, or read at runtime, any API keys, tokens, or credentials. Skills do not authenticate to target services on the user's behalf; they assume the user is already signed in at the target if required.

## No telemetry

Neither the published package nor the maintainer verification scripts emit telemetry, usage metrics, or analytics.

## Constrained file operations

Skill file writes are scoped to `audits/<name>/evidence/<run-id>/`. A skill that attempts to write outside this path (other than the rubric's own files during a documented rubric revision) violates its `SKILL.md` contract and should be reported as a bug.

## Structured outputs (no raw stack traces)

Skill outputs and verification scripts emit structured findings, scorecards, and validation diagnostics rather than raw stack traces. Unresolved runtime gaps during an audit run are recorded as `open_questions` entries with a concrete `resolution_path`.
