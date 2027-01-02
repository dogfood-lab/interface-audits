import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { glob } from 'glob';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import fc from 'fast-check';

const execFileAsync = promisify(execFile);
const CLI_POOL_CONCURRENCY = Math.min(4, Math.max(2, os.availableParallelism?.() ?? 4));

async function runNodeAsync(args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, args, {
      encoding: 'utf8',
      ...options,
    });
    return { status: 0, stdout, stderr };
  } catch (err) {
    return {
      status: typeof err.code === 'number' ? err.code : 1,
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? '',
    };
  }
}

async function runPool(items, worker, concurrency = CLI_POOL_CONCURRENCY) {
  const results = new Array(items.length);
  let next = 0;
  const count = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (next < items.length) {
        const idx = next++;
        results[idx] = await worker(items[idx], idx);
      }
    })
  );
  return results;
}

import {
  createValidators,
  validateScorecardDocument,
} from '../scripts/verify-schemas.mjs';
import {
  isExternal,
  isAnchor,
  stripAnchor,
  resolveLinkTarget,
  stripCode,
  extractLinks,
} from '../scripts/verify-links.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const LOAD_ENUM = [
  'search',
  'memory',
  'trust',
  'verification',
  'navigation',
  'configuration',
  'source recovery',
  'visual decoding',
  'time',
  'recovery / undo',
  'feature loss',
];
const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const EVIDENCE_STATES = ['observed', 'inferred', 'open_question'];
const SECTION_STATUSES = ['pass', 'warn', 'fail'];
const OVERALL_STATUSES = ['audited_clean', 'warn', 'fail'];

const upperPrefixArb = fc
  .array(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), { minLength: 2, maxLength: 4 })
  .map((chars) => chars.join(''));
const digitsArb = fc
  .array(fc.constantFrom(...'0123456789'), { minLength: 1, maxLength: 4 })
  .map((chars) => chars.join(''));
const findingIdArb = fc.tuple(upperPrefixArb, digitsArb).map(([p, d]) => `${p}-${d}`);

const validFindingArb = fc.record({
  id: findingIdArb,
  title: fc.string({ minLength: 1, maxLength: 200 }),
  severity: fc.constantFrom(...SEVERITIES),
  section: fc.string({ minLength: 1, maxLength: 40 }),
  surface: fc.string({ minLength: 1, maxLength: 60 }),
  load_displaced_to: fc.array(fc.constantFrom(...LOAD_ENUM), { minLength: 1, maxLength: 5 }),
  evidence_state: fc.constantFrom(...EVIDENCE_STATES),
  evidence_summary: fc.option(fc.string({ maxLength: 200 }), { nil: undefined }),
  severity_note: fc.option(fc.string({ maxLength: 200 }), { nil: undefined }),
});

const validScorecardArb = fc.record({
  audit_id: fc.string({ minLength: 1, maxLength: 60 }),
  rubric_version: fc.string({ minLength: 1, maxLength: 40 }),
  target: fc.record({
    type: fc.constantFrom('url', 'screenshot', 'component_code', 'documentation'),
    value: fc.string({ minLength: 1, maxLength: 120 }),
  }),
  context: fc.record({
    user_type: fc.string({ maxLength: 40 }),
    task: fc.string({ maxLength: 60 }),
    session_continuous_minutes: fc.nat({ max: 600 }),
  }),
  sections: fc.dictionary(
    fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/),
    fc.record({
      status: fc.constantFrom(...SECTION_STATUSES),
      finding_ids: fc.array(findingIdArb, { maxLength: 5 }),
    })
  ),
  summary: fc.record({
    overall_status: fc.constantFrom(...OVERALL_STATUSES),
    critical_count: fc.nat({ max: 100 }),
    high_count: fc.nat({ max: 100 }),
    medium_count: fc.nat({ max: 100 }),
    low_count: fc.nat({ max: 100 }),
  }),
  findings: fc.array(validFindingArb, { maxLength: 6 }),
});

describe('Schema validator property-based fuzz tests', async () => {
  const validators = await createValidators();

  it('accepts arbitrary valid findings under base finding schema', () => {
    fc.assert(
      fc.property(validFindingArb, (finding) => {
        const clean = Object.fromEntries(
          Object.entries(finding).filter(([, v]) => v !== undefined)
        );
        assert.equal(validators.validateFinding(clean), true);
      }),
      { numRuns: 250 }
    );
  });

  it('rejects findings with invalid IDs, empty load_displaced_to, or oversized titles', () => {
    const badIdArb = fc.oneof(
      fc.constant(''),
      fc.constant('a-1'),
      fc.constant('A-1'),
      fc.constant('ABCDE-1'),
      fc.constant('AB-'),
      fc.constant('AB_12'),
      fc.stringMatching(/^[a-z]{2,4}-[0-9]+$/)
    );

    fc.assert(
      fc.property(validFindingArb, badIdArb, (finding, badId) => {
        const invalid = { ...finding, id: badId };
        assert.equal(validators.validateFinding(invalid), false);
      }),
      { numRuns: 150 }
    );

    fc.assert(
      fc.property(validFindingArb, (finding) => {
        assert.equal(validators.validateFinding({ ...finding, load_displaced_to: [] }), false);
        assert.equal(
          validators.validateFinding({ ...finding, title: 'x'.repeat(201) }),
          false
        );
      }),
      { numRuns: 100 }
    );
  });

  it('accepts arbitrary valid scorecards in validateScorecardDocument', () => {
    fc.assert(
      fc.property(validScorecardArb, (doc) => {
        const sanitized = {
          ...doc,
          findings: doc.findings.map((f) =>
            Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined))
          ),
        };
        const result = validateScorecardDocument(sanitized, validators);
        assert.equal(result.ok, true, JSON.stringify(result));
      }),
      { numRuns: 200 }
    );
  });

  it('never throws on arbitrary/malformed JSON values in validateScorecardDocument', () => {
    const hostileInputArb = fc.oneof(
      fc.anything(),
      fc.constant(null),
      fc.constant(undefined),
      fc.record({ findings: fc.array(fc.anything(), { maxLength: 5 }) }),
      fc.jsonValue()
    );

    fc.assert(
      fc.property(hostileInputArb, (doc) => {
        const result = validateScorecardDocument(doc, validators);
        assert.equal(typeof result.ok, 'boolean');
        assert.ok(Array.isArray(result.scorecardErrors));
        assert.ok(Array.isArray(result.findingErrors));
      }),
      { numRuns: 300 }
    );
  });

  it('compiles all audit extension schemas and validates extension enums', async () => {
    const extFiles = await glob('audits/*/schemas/finding.extensions.json', {
      cwd: REPO_ROOT,
      absolute: true,
    });
    assert.ok(extFiles.length >= 8, `Expected >=8 extension schemas, got ${extFiles.length}`);

    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats.default ? addFormats.default(ajv) : addFormats(ajv);

    for (const file of extFiles) {
      const schema = JSON.parse(await readFile(file, 'utf8'));
      const validateExt = ajv.compile(schema);
      assert.equal(validateExt({}), true, `${path.relative(REPO_ROOT, file)} should accept empty object`);
      // Arbitrary extra objects with non-colliding fields should not crash validator
      fc.assert(
        fc.property(fc.dictionary(fc.string(), fc.jsonValue()), (obj) => {
          const ok = validateExt(obj);
          assert.equal(typeof ok, 'boolean');
        }),
        { numRuns: 30 }
      );
    }
  });

  it('enforces 8/8 extension schemas, audit_prefix match, section membership, and summary count parity', () => {
    assert.equal(validators.prefixCollisionErrors.length, 0);
    assert.equal(validators.auditPrefixesBySlug.size, 8);

    const baseDoc = {
      audit_id: 'cd-20261215-unit',
      rubric_version: 'v0.1.0',
      target: { type: 'url', value: 'https://example.com' },
      context: { user_type: 'developer', task: 'check status' },
      sections: {
        color_only_conveyance: { status: 'warn', finding_ids: ['CD-01'] },
        evidence: { status: 'pass', finding_ids: [] },
      },
      summary: {
        overall_status: 'warn',
        critical_count: 0,
        high_count: 1,
        medium_count: 0,
        low_count: 0,
        sections_passed: 1,
        sections_warned: 1,
        sections_failed: 0,
      },
      findings: [
        {
          id: 'CD-01',
          title: 'Status dot relies on hue only',
          severity: 'high',
          section: 'color_only_conveyance',
          surface: 'run table',
          load_displaced_to: ['visual decoding'],
          evidence_state: 'observed',
          contrast_pass_hue_fail: null,
        },
      ],
    };

    const okRes = validateScorecardDocument(baseDoc, validators, { auditSlug: 'color-dependence' });
    assert.equal(okRes.ok, true, JSON.stringify(okRes));

    // Wrong audit prefix (LV-01 inside color-dependence)
    const badPrefix = structuredClone(baseDoc);
    badPrefix.findings[0].id = 'LV-01';
    const rPrefix = validateScorecardDocument(badPrefix, validators, { auditSlug: 'color-dependence' });
    assert.equal(rPrefix.ok, false);
    assert.ok(rPrefix.findingErrors[0].errors.some((e) => e.includes("audit prefix 'CD-'")));

    // Invalid extension field value (contrast_pass_hue_fail string instead of boolean|null)
    const badExt = structuredClone(baseDoc);
    badExt.findings[0].contrast_pass_hue_fail = 'not-a-boolean';
    const rExt = validateScorecardDocument(badExt, validators, { auditSlug: 'color-dependence' });
    assert.equal(rExt.ok, false);

    // Unknown section key on finding
    const badSec = structuredClone(baseDoc);
    badSec.findings[0].section = 'nonexistent_section';
    const rSec = validateScorecardDocument(badSec, validators, { auditSlug: 'color-dependence' });
    assert.equal(rSec.ok, false);
    assert.ok(rSec.findingErrors[0].errors.some((e) => e.includes('not present in scorecard.sections')));

    // Mismatched summary severity count
    const badCount = structuredClone(baseDoc);
    badCount.summary.high_count = 2;
    const rCount = validateScorecardDocument(badCount, validators, { auditSlug: 'color-dependence' });
    assert.equal(rCount.ok, false);
    assert.ok(rCount.scorecardErrors.some((e) => e.includes('/summary/high_count')));

    // Mismatched summary section status count
    const badSecCount = structuredClone(baseDoc);
    badSecCount.summary.sections_warned = 0;
    const rSecCount = validateScorecardDocument(badSecCount, validators, { auditSlug: 'color-dependence' });
    assert.equal(rSecCount.ok, false);
    assert.ok(rSecCount.scorecardErrors.some((e) => e.includes('/summary/sections_warned')));

    // Duplicate finding IDs
    const dupFinding = structuredClone(baseDoc);
    dupFinding.findings.push(structuredClone(baseDoc.findings[0]));
    dupFinding.summary.high_count = 2;
    const rDup = validateScorecardDocument(dupFinding, validators, { auditSlug: 'color-dependence' });
    assert.equal(rDup.ok, false);
    assert.ok(rDup.findingErrors.some((fe) => fe.errors.some((e) => e.includes('duplicated'))));

    // Dangling sections.*.finding_ids reference
    const danglingSec = structuredClone(baseDoc);
    danglingSec.sections.color_only_conveyance.finding_ids = ['CD-01', 'CD-99'];
    const rDangling = validateScorecardDocument(danglingSec, validators, { auditSlug: 'color-dependence' });
    assert.equal(rDangling.ok, false);
    assert.ok(rDangling.scorecardErrors.some((e) => e.includes("unknown finding 'CD-99'")));

    // Contradictory overall_status: audited_clean with findings/warned sections
    const cleanWithFindings = structuredClone(baseDoc);
    cleanWithFindings.summary.overall_status = 'audited_clean';
    const rClean = validateScorecardDocument(cleanWithFindings, validators, { auditSlug: 'color-dependence' });
    assert.equal(rClean.ok, false);
    assert.ok(rClean.scorecardErrors.some((e) => e.includes('/summary/overall_status')));

    // Contradictory overall_status: audited_clean with critical finding
    const cleanWithCritical = structuredClone(baseDoc);
    cleanWithCritical.findings[0].severity = 'critical';
    cleanWithCritical.summary.critical_count = 1;
    cleanWithCritical.summary.high_count = 0;
    cleanWithCritical.summary.overall_status = 'audited_clean';
    const rCleanCrit = validateScorecardDocument(cleanWithCritical, validators, { auditSlug: 'color-dependence' });
    assert.equal(rCleanCrit.ok, false);
    assert.ok(rCleanCrit.scorecardErrors.some((e) => e.includes("must be 'fail'")));

    // Contradictory overall_status: warn with failed section
    const warnWithFailSec = structuredClone(baseDoc);
    warnWithFailSec.sections.color_only_conveyance.status = 'fail';
    warnWithFailSec.summary.sections_warned = 0;
    warnWithFailSec.summary.sections_failed = 1;
    warnWithFailSec.summary.overall_status = 'warn';
    const rWarnFail = validateScorecardDocument(warnWithFailSec, validators, { auditSlug: 'color-dependence' });
    assert.equal(rWarnFail.ok, false);
    assert.ok(rWarnFail.scorecardErrors.some((e) => e.includes("must be 'fail'")));

    // Valid rubric_path resolves to existing file, missing rubric_path fails
    const validRubric = structuredClone(baseDoc);
    validRubric.rubric_path = '../../RUBRIC.md';
    const rValidRubric = validateScorecardDocument(validRubric, validators, { auditSlug: 'color-dependence' });
    assert.equal(rValidRubric.ok, true, JSON.stringify(rValidRubric));

    const missingRubric = structuredClone(baseDoc);
    missingRubric.rubric_path = '../../DOES_NOT_EXIST.md';
    const rMissingRubric = validateScorecardDocument(missingRubric, validators, { auditSlug: 'color-dependence' });
    assert.equal(rMissingRubric.ok, false);
    assert.ok(rMissingRubric.scorecardErrors.some((e) => e.includes('/rubric_path')));
  });

  it('detects audit directories missing README.md and fails when zero wiring maps exist', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ia-schemas-'));
    try {
      await mkdir(path.join(tmpDir, 'audits', 'no-readme-audit'), { recursive: true });
      const tmpValidators = await createValidators(tmpDir);
      assert.ok(
        tmpValidators.prefixCollisionErrors.some((e) => e.includes('audits/no-readme-audit/README.md is missing'))
      );

      // Run main(tmpDir) with a valid scorecard but zero control-wiring-map.json files
      const auditDir = path.join(tmpDir, 'audits', 'color-dependence');
      await mkdir(path.join(auditDir, 'schemas'), { recursive: true });
      await mkdir(path.join(auditDir, 'evidence', 'run-1'), { recursive: true });
      await rm(path.join(tmpDir, 'audits', 'no-readme-audit'), { recursive: true, force: true });
      await writeFile(
        path.join(auditDir, 'README.md'),
        'audit_prefix: CD\nstate: active\ncatches: hue dependence\n',
        'utf8'
      );
      await writeFile(path.join(auditDir, 'RUBRIC.md'), '# Rubric\n', 'utf8');
      await writeFile(
        path.join(auditDir, 'schemas', 'finding.extensions.json'),
        JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' }),
        'utf8'
      );
      await writeFile(
        path.join(auditDir, 'evidence', 'run-1', 'color-dependence-scorecard.json'),
        JSON.stringify({
          audit_id: 'cd-20261228-test',
          rubric_version: 'v0.1.0',
          rubric_path: '../../RUBRIC.md',
          target: { type: 'url', value: 'https://example.com' },
          context: { user_type: 'dev', task: 'check' },
          sections: { s1: { status: 'pass', finding_ids: [] } },
          summary: {
            overall_status: 'audited_clean',
            critical_count: 0,
            high_count: 0,
            medium_count: 0,
            low_count: 0,
            sections_passed: 1,
            sections_warned: 0,
            sections_failed: 0,
          },
          findings: [],
        }),
        'utf8'
      );

      const scriptUrl = pathToFileURL(path.join(REPO_ROOT, 'scripts/verify-schemas.mjs')).href;
      const res = await runNodeAsync([
        '--input-type=module',
        '-e',
        `import { main } from ${JSON.stringify(scriptUrl)}; await main(${JSON.stringify(tmpDir)});`,
      ]);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /No control-wiring-map\.json files found/);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates arbitrary MappedControl documents against control-wiring-map.schema.json', () => {
    const hex16Arb = fc
      .array(fc.constantFrom(...'0123456789abcdef'), { minLength: 16, maxLength: 16 })
      .map((chars) => chars.join(''));
    const unitNumArb = fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000);

    const mappedControlArb = fc.record({
      node_id: hex16Arb,
      structural_anchor: fc.record({
        anchor_hash: hex16Arb,
        landmark_path: fc.string({ minLength: 1, maxLength: 60 }),
        role: fc.constantFrom('BUTTON', 'LINK', 'INPUT', 'CHECKBOX', 'RADIO', 'FORM'),
        sibling_ordinal: fc.nat({ max: 50 }),
        bbox_norm: fc.tuple(unitNumArb, unitNumArb, unitNumArb, unitNumArb),
      }),
      primitive_role: fc.constantFrom('BUTTON', 'LINK', 'INPUT', 'CHECKBOX', 'RADIO', 'FORM'),
      accessible_label: fc.string({ minLength: 1, maxLength: 80 }),
      discovery_phase: fc.constantFrom('initial_capture', 'dynamic_diff_reveal'),
      mapping_status: fc.constantFrom(
        'mapped_backend',
        'mapped_client_only',
        'polymorphic_conditional',
        'unmapped_suspect',
        'exempt_external_nav'
      ),
      safety_class: fc.constantFrom('read_only', 'reversible_write', 'destructive'),
      isolation_strategy: fc.constantFrom(
        'live_passthrough',
        'dry_run_header',
        'route_fulfill_sandbox_fixture',
        'db_savepoint_rollback',
        'skip_external_origin'
      ),
    });

    const wiringMapArb = fc.record({
      schema_version: fc.constant('1.0.0'),
      target_url: fc.constant('http://127.0.0.1:4173/cockpit'),
      captured_at: fc.constant('2026-12-14T23:00:00Z'),
      websketch_capture_fingerprint: hex16Arb,
      websketch_layout_fingerprint: hex16Arb,
      backend_index_summary: fc.record({
        indexing_mode: fc.constantFrom(
          'full_repo_plus_live',
          'openapi_plus_live',
          'live_blackbox_only'
        ),
        http_routes: fc.nat({ max: 100 }),
        server_actions: fc.nat({ max: 50 }),
        rpc_ws_ipc_mcp_handlers: fc.nat({ max: 50 }),
        client_call_sites: fc.nat({ max: 200 }),
      }),
      controls: fc.array(mappedControlArb, { maxLength: 8 }),
    });

    fc.assert(
      fc.property(wiringMapArb, (doc) => {
        const ok = validators.validateControlWiringMap(doc);
        assert.equal(ok, true, JSON.stringify(validators.validateControlWiringMap.errors));
      }),
      { numRuns: 150 }
    );
  });
});

describe('Markdown link validator property-based fuzz tests', () => {
  it('stripCode preserves line count and never throws on arbitrary markdown', () => {
    const mdTokenArb = fc.oneof(
      fc.string(),
      fc.constant('```'),
      fc.constant('~~~'),
      fc.constant('`'),
      fc.constant('``'),
      fc.constant('\n'),
      fc.constant('\r\n'),
      fc.constant('[link](missing.md)'),
      fc.constant('![img](./pic.png)')
    );
    const mdDocArb = fc.array(mdTokenArb, { maxLength: 40 }).map((parts) => parts.join(''));

    fc.assert(
      fc.property(mdDocArb, (doc) => {
        const stripped = stripCode(doc);
        assert.equal(typeof stripped, 'string');
        assert.equal(stripped.split('\n').length, doc.split('\n').length);
      }),
      { numRuns: 300 }
    );
  });

  it('stripCode blanks links inside fenced code blocks (including empty/CRLF fences) and inline spans', () => {
    const safePathArb = fc.stringMatching(/^[a-z0-9_/-]{1,25}\.md$/);
    const safeTextArb = fc.stringMatching(/^[a-z0-9 ]{1,20}$/);

    fc.assert(
      fc.property(safeTextArb, safePathArb, fc.boolean(), (text, target, useTilde) => {
        const fence = useTilde ? '~~~' : '```';
        const md = `${fence}\n[${text}](${target})\n${fence}\n\nInline \`[${text}](${target})\` here.`;
        const links = extractLinks(md);
        assert.equal(links.length, 0);
      }),
      { numRuns: 150 }
    );
  });

  it('extractLinks recovers unescaped markdown links outside code', () => {
    const safePathArb = fc.stringMatching(/^[a-z0-9_/-]{1,25}\.md$/);
    const safeTextArb = fc.stringMatching(/^[a-z0-9 ]{1,20}$/);

    fc.assert(
      fc.property(safeTextArb, safePathArb, fc.boolean(), (text, target, isImg) => {
        const prefix = isImg ? '!' : '';
        const md = `See ${prefix}[${text}](${target}) for details.`;
        const links = extractLinks(md);
        assert.equal(links.length, 1);
        assert.equal(links[0].href, target);
        assert.equal(links[0].text, text);
        assert.equal(links[0].isImage, isImg);
      }),
      { numRuns: 150 }
    );
  });

  it('extractLinks and stripCode handle adversarial repeated brackets and backticks in linear time', () => {
    const start = performance.now();
    const adversarial = '['.repeat(20000) + '`'.repeat(20000) + ']('.repeat(5000);
    const links = extractLinks(adversarial);
    const elapsedMs = performance.now() - start;
    assert.ok(Array.isArray(links));
    assert.ok(elapsedMs < 1000, `Adversarial input took too long: ${elapsedMs.toFixed(1)}ms`);
  });

  it('isExternal, isAnchor, and stripAnchor uphold invariants on arbitrary inputs', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constant(null), fc.constant(undefined)), (href) => {
        const ext = isExternal(href);
        const anc = isAnchor(href);
        const stripped = stripAnchor(href);
        assert.equal(typeof ext, 'boolean');
        assert.equal(typeof anc, 'boolean');
        assert.equal(typeof stripped, 'string');
        assert.equal(stripped.includes('#'), false);
        if (anc) assert.equal(stripped, '');
      }),
      { numRuns: 300 }
    );

    assert.equal(isExternal('https://example.com'), true);
    assert.equal(isExternal('MAILTO:user@example.com'), true);
    assert.equal(isExternal('TEL:+123456'), true);
    assert.equal(isExternal('//example.com/a'), true);
    assert.equal(isExternal('./relative.md'), false);
    assert.equal(stripAnchor('./doc.md?tab=1#section'), './doc.md');
    assert.equal(stripAnchor('./doc.md#section?tab=1'), './doc.md');
  });

  it('extracts linked badges, nested brackets, angle-bracket destinations, and reference-style links', () => {
    const md = [
      '[![Build](./badge.svg)](./broken-badge-target.md)',
      'See [Guide [v2] notes](./nested-bracket.md) for details.',
      'Open [Spaced Doc](<./docs/my guide.md> "Guide Title").',
      'Check [Ref Link][ref-1] and [Spaced Ref][ref-2].',
      '',
      '[ref-1]: ./ref-target.md "Reference Title"',
      '[ref-2]: <./docs/ref with spaces.md>',
      '```md',
      '[![Ignored](./ignored-badge.svg)](./ignored-target.md)',
      '[ignored-ref]: ./ignored-ref.md',
      '```',
      'Inline `[inline-ref]: ./inline-ignored.md` text.',
    ].join('\n');

    const links = extractLinks(md);
    const hrefs = links.map((l) => l.href);

    assert.ok(hrefs.includes('./badge.svg'));
    assert.ok(hrefs.includes('./broken-badge-target.md'));
    assert.ok(hrefs.includes('./nested-bracket.md'));
    assert.ok(hrefs.includes('./docs/my guide.md'));
    assert.ok(hrefs.includes('./ref-target.md'));
    assert.ok(hrefs.includes('./docs/ref with spaces.md'));
    assert.ok(!hrefs.includes('./ignored-badge.svg'));
    assert.ok(!hrefs.includes('./ignored-target.md'));
    assert.ok(!hrefs.includes('./ignored-ref.md'));
    assert.ok(!hrefs.includes('./inline-ignored.md'));
  });

  it('anchors leading-slash links to repoRoot and decodes percent-encoded and query-string links', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ia-links-'));
    try {
      await mkdir(path.join(tmpDir, 'docs'), { recursive: true });
      await writeFile(path.join(tmpDir, 'ROOT.md'), '# Root\n', 'utf8');
      await writeFile(path.join(tmpDir, 'docs', 'my guide.md'), '# Guide\n', 'utf8');
      await writeFile(path.join(tmpDir, 'docs', 'badge.svg'), '<svg/>', 'utf8');

      const docPath = path.join(tmpDir, 'docs', 'index.md');
      assert.equal(resolveLinkTarget(docPath, '/ROOT.md', tmpDir), path.join(tmpDir, 'ROOT.md'));
      assert.equal(
        resolveLinkTarget(docPath, './my%20guide.md?tab=1#top', tmpDir),
        path.join(tmpDir, 'docs', 'my guide.md')
      );

      // Valid links pass
      await writeFile(
        docPath,
        [
          '[![Badge](./badge.svg)](/ROOT.md)',
          '[Nested [v1]](./my%20guide.md?raw=1#intro)',
          '[Angle](<./my guide.md>)',
          '[ref]: /ROOT.md?view=full#top',
        ].join('\n'),
        'utf8'
      );

      const scriptUrl = pathToFileURL(path.join(REPO_ROOT, 'scripts/verify-links.mjs')).href;
      const okRes = await runNodeAsync([
        '--input-type=module',
        '-e',
        `import { main } from ${JSON.stringify(scriptUrl)}; await main(${JSON.stringify(tmpDir)});`,
      ]);
      assert.equal(okRes.status, 0, okRes.stderr);

      // Broken badge, nested-bracket, angle-bracket, reference, and leading-slash links fail
      await writeFile(
        docPath,
        [
          '[![Badge](./badge.svg)](./missing-badge-target.md)',
          '[Nested [v1]](./missing-nested.md)',
          '[Angle](<./missing angle.md>)',
          '[broken-ref]: ./missing-ref.md',
          '[Root Missing](/NO_SUCH_ROOT_FILE.md)',
        ].join('\n'),
        'utf8'
      );
      const failRes = await runNodeAsync([
        '--input-type=module',
        '-e',
        `import { main } from ${JSON.stringify(scriptUrl)}; await main(${JSON.stringify(tmpDir)});`,
      ]);
      assert.equal(failRes.status, 1);
      assert.match(failRes.stderr, /missing-badge-target\.md/);
      assert.match(failRes.stderr, /missing-nested\.md/);
      assert.match(failRes.stderr, /missing angle\.md/);
      assert.match(failRes.stderr, /missing-ref\.md/);
      assert.match(failRes.stderr, /\/NO_SUCH_ROOT_FILE\.md/);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('CLI entrypoint symlink and strict flag handling', () => {
  const scripts = [
    { rel: 'scripts/verify-schemas.mjs', extraArgs: [] },
    { rel: 'scripts/verify-links.mjs', extraArgs: [] },
    { rel: 'scripts/verify-handler-wiring.mjs', extraArgs: [] },
    { rel: 'scripts/colab-audit-shards.mjs', extraArgs: ['--plan'] },
  ];

  it('executes all four scripts through a symlinked repo path with non-empty stdout', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ia-symlink-'));
    const symlinkRepo = path.join(tmpDir, 'repo-link');
    try {
      await symlink(REPO_ROOT, symlinkRepo, process.platform === 'win32' ? 'junction' : 'dir');
      const results = await runPool(scripts, async ({ rel, extraArgs }) => {
        const scriptPath = path.join(symlinkRepo, rel);
        const res = await runNodeAsync([scriptPath, ...extraArgs], { cwd: symlinkRepo });
        return { rel, res };
      });
      for (const { rel, res } of results) {
        assert.equal(res.status, 0, `${rel} failed via symlink: ${res.stderr}`);
        assert.ok(res.stdout.trim().length > 0, `${rel} produced empty stdout via symlink`);
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('prints usage on --help (exit 0) and rejects unknown flags (exit 2) for all four scripts', async () => {
    const cases = scripts.flatMap(({ rel }) => {
      const scriptPath = path.join(REPO_ROOT, rel);
      return [
        { rel, kind: 'help', args: [scriptPath, '--help'] },
        { rel, kind: 'bogus', args: [scriptPath, '--bogus-unknown-flag'] },
      ];
    });
    const results = await runPool(cases, async (entry) => ({
      ...entry,
      res: await runNodeAsync(entry.args, { cwd: REPO_ROOT }),
    }));
    for (const { rel, kind, res } of results) {
      if (kind === 'help') {
        assert.equal(res.status, 0, `${rel} --help failed: ${res.stderr}`);
        assert.match(res.stdout, /Usage:/, `${rel} --help missing Usage`);
      } else {
        assert.equal(res.status, 2, `${rel} --bogus-unknown-flag exited ${res.status}`);
        assert.ok(res.stderr.trim().length > 0, `${rel} --bogus-unknown-flag had empty stderr`);
      }
    }
  });

  it('ded74f92: verify-links and verify-schemas reject relative path escapes and absolute rubric_path', async () => {
    const tmpBase = await mkdtemp(path.join(os.tmpdir(), 'ia-escape-'));
    const repoDir = path.join(tmpBase, 'repo');
    const outsideFile = path.join(tmpBase, 'outside-secret.md');
    try {
      await mkdir(path.join(repoDir, 'docs'), { recursive: true });
      await writeFile(outsideFile, '# Outside Secret\n', 'utf8');
      await writeFile(
        path.join(repoDir, 'docs', 'index.md'),
        '[Escape](../../outside-secret.md)\n',
        'utf8'
      );

      // 1. verify-links must fail when a relative link escapes repoRoot to an existing host file
      const linksUrl = pathToFileURL(path.join(REPO_ROOT, 'scripts/verify-links.mjs')).href;
      const escRes = await runNodeAsync([
        '--input-type=module',
        '-e',
        `import { main } from ${JSON.stringify(linksUrl)}; await main(${JSON.stringify(repoDir)});`,
      ]);
      assert.equal(escRes.status, 1, `Expected exit 1 for escaping link, got ${escRes.status}`);
      assert.match(escRes.stderr, /escapes repository root/);

      // 2. verify-schemas must reject absolute and repo-escaping rubric_path values
      const validators = await createValidators();
      const baseDoc = {
        audit_id: 'cd-20261215-escape',
        rubric_version: 'v0.1.0',
        rubric_path: '../../../../../../outside-secret.md',
        target: { type: 'url', value: 'https://example.com' },
        context: { user_type: 'developer', task: 'check escape' },
        sections: { evidence: { status: 'pass', finding_ids: [] } },
        summary: {
          overall_status: 'audited_clean',
          critical_count: 0,
          high_count: 0,
          medium_count: 0,
          low_count: 0,
          sections_passed: 1,
          sections_warned: 0,
          sections_failed: 0,
        },
        findings: [],
      };
      const relEscape = validateScorecardDocument(baseDoc, validators, {
        auditSlug: 'color-dependence',
        repoRoot: repoDir,
        scorecardPath: path.join(repoDir, 'audits', 'color-dependence', 'evidence', 'r1', 'cd-scorecard.json'),
      });
      assert.equal(relEscape.ok, false);
      assert.ok(relEscape.scorecardErrors.some((e) => e.includes('escapes repository root')));

      const absRubric = validateScorecardDocument(
        { ...baseDoc, rubric_path: outsideFile },
        validators,
        {
          auditSlug: 'color-dependence',
          repoRoot: repoDir,
          scorecardPath: path.join(repoDir, 'audits', 'color-dependence', 'evidence', 'r1', 'cd-scorecard.json'),
        }
      );
      assert.equal(absRubric.ok, false);
      assert.ok(absRubric.scorecardErrors.some((e) => e.includes('must be a relative path')));
    } finally {
      await rm(tmpBase, { recursive: true, force: true });
    }
  });
});
