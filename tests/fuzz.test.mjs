import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glob } from 'glob';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import fc from 'fast-check';

import {
  createValidators,
  validateScorecardDocument,
} from '../scripts/verify-schemas.mjs';
import {
  isExternal,
  isAnchor,
  stripAnchor,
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
  });
});
