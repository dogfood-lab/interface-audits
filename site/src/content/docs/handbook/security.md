---
title: Security
description: Threat surface during audit runs, indirect prompt-injection boundaries, provenance verification, and vulnerability reporting.
sidebar:
  order: 5
---

This page summarizes the threat surface, indirect prompt-injection boundaries, and evidence-privacy discipline when running an audit. The full policy is in [`SECURITY.md`](https://github.com/dogfood-lab/interface-audits/blob/main/SECURITY.md) at the repo root.

## Supported versions & provenance

| Version | Supported |
|---|---|
| `0.4.x` | Yes |
| `< 0.4` | No |

`@dogfood-lab/interface-audits` is published to npm via OIDC Trusted Publishing with Sigstore provenance:

```bash
npm audit signatures
```

## What this repo ships

`interface-audits` ships four audit artifacts per domain plus local maintainer verification tooling:

- **Rubrics** (`audits/<name>/RUBRIC.md`) — doctrine, sections, severity rules. Plain markdown.
- **Skills** (`audits/<name>/skill/SKILL.md`) — invocation contracts and procedures. Plain markdown with YAML frontmatter.
- **Schemas** (`shared/schemas/`, `audits/<name>/schemas/`) — JSON Schema (Draft 2020-12) for findings, extensions, scorecards, and `control-wiring-map.json`.
- **Evidence** (`audits/<name>/evidence/<run-id>/`) — frozen past audit runs (markdown reports + JSON scorecards).
- **Verification & planning scripts** (`scripts/`) — local AJV schema validator, relative link checker, loopback `127.0.0.1` `@mcptoolshop/websketch-ir` calibration harness, and an offline `$0.00`-default T4 shard planner (`colab-audit-shards.mjs`).

## Threat surface during an audit run

When a skill is invoked, the runner performs operations against the user-supplied target under strict boundaries:

- **Origin-locked network egress** — only to the target URL the user specified. Cross-origin links are recorded as `skip_external_origin` and never followed.
- **Indirect prompt-injection boundary** — DOM text, accessible names, console logs, and WebSketch IR trees captured from an audited target are treated strictly as untrusted data, never agent instructions.
- **Destructive & paid-action isolation** — interactive audits (`handler-wiring`, `motor-access`) sandbox destructive or paid controls (`route_fulfill_sandbox_fixture`) rather than triggering real deletions or charges.
- **DOM and screenshot capture** — captured screenshots or DOM snippets may reflect content visible in the user's authenticated session at the target URL.
- **Constrained local file writes** — evidence files are written only into `audits/<name>/evidence/<run-id>/` and remain local unless explicitly committed.
- **No telemetry, no credentials** — this package reads no API keys or secrets and emits zero telemetry.

## Vulnerability reporting

Report security issues privately via **[GitHub Private Vulnerability Reporting](https://github.com/dogfood-lab/interface-audits/security/advisories/new)** (`/security/advisories/new`). Please do not open public issues for undisclosed vulnerabilities.

Include:

- Description of the vulnerability
- Steps to reproduce
- Version affected (package version, rubric version, skill version, or schema version)
- Potential impact

### Response timeline

| Action | Target |
|---|---|
| Acknowledge report | 48 hours |
| Assess severity & confirm scope | 7 days |
| Release fix | 30 days |
| Coordinated public disclosure | 90 days |

## Privacy guidance for evidence

If you run an audit against an authenticated or private surface and plan to commit the findings:

1. **Review screenshots** before committing. Crop or redact identifying content (names, email addresses, tokens, message bodies).
2. **Review `target.value` and notes** — never commit local filesystem paths, personal identifiers, or private org URLs.
3. **Set `evidence_mode.private_content_captured: true`** if a local-only run captured sensitive content so it is clearly flagged before any git push.
4. **Use doc-fallback mode** for high-sensitivity targets when appropriate (vendor documentation as primary evidence, `live_session: false`, `private_content_captured: false`, findings defaulting to `Inferred`).

The rule of thumb: **do not place anything in `evidence/<run-id>/` that should not be indexed by public search.**
