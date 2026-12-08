# Contributing to interface-audits

Thank you for contributing to **interface-audits**.

## Before opening a pull request

1. **Open an issue first** for any new audit, rubric revision, or schema change.
2. Follow the lifecycle contract in [`shared/audit-lifecycle.md`](shared/audit-lifecycle.md) and the pressure-test discipline in [`shared/pressure-test-protocol.md`](shared/pressure-test-protocol.md): **no evidence, no official audit**.
3. Keep all findings and scorecards compliant with [`shared/schemas/finding.base.schema.json`](shared/schemas/finding.base.schema.json) and [`shared/schemas/scorecard.base.schema.json`](shared/schemas/scorecard.base.schema.json).

## Local verification

Requirements: Node 20+.

```bash
npm ci
npm run verify:schemas
npm run verify:links
npm test
npm audit --audit-level=high
```

For full verification (including Shipcheck hard gates A–D):

```bash
npm run verify
```

If you modify `site/`, verify the static Astro/Starlight build:

```bash
cd site
npm ci
npm run build
```

## Privacy and security hygiene

- Review any screenshots, URLs, and evidence files before committing. Never commit private session content, credentials, tokens, or local machine paths.
- Report security issues privately via [`SECURITY.md`](SECURITY.md) rather than opening a public issue.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
