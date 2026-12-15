#!/usr/bin/env node
/**
 * verify-schemas.mjs
 *
 * Validates every *-scorecard.json under audits/<audit>/evidence/<run-id>/ against:
 *   1. Base scorecard schema (shared/schemas/scorecard.base.schema.json)
 *   2. Base finding schema (shared/schemas/finding.base.schema.json)
 *   3. Audit-specific extension schema (audits/<audit>/schemas/finding.extensions.json) across ALL 8 audits
 *   4. Cross-field invariants: unique audit_prefix headers, finding ID prefix match,
 *      finding.section / secondary_section membership in scorecard.sections, and
 *      exact summary finding-severity + section-status counts
 *   5. handler-wiring CoverageLedger + control-wiring-map.json schema conformance
 *
 * Exits 0 if all artifacts validate. Exits 1 if any do not.
 *
 * Run: `node scripts/verify-schemas.mjs`  or  `npm run verify:schemas`
 */

import { readFile } from 'node:fs/promises';
import { glob } from 'glob';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const FINDING_SCHEMA_PATH = path.join(REPO_ROOT, 'shared/schemas/finding.base.schema.json');
const SCORECARD_SCHEMA_PATH = path.join(REPO_ROOT, 'shared/schemas/scorecard.base.schema.json');
const HW_WIRING_MAP_SCHEMA_PATH = path.join(
  REPO_ROOT,
  'audits/handler-wiring/schemas/control-wiring-map.schema.json'
);
const SCORECARD_GLOB = 'audits/*/evidence/*/*-scorecard.json';
const HW_WIRING_MAP_GLOB = 'audits/handler-wiring/evidence/*/control-wiring-map.json';

async function loadJson(p) {
  return JSON.parse(await readFile(p, 'utf8'));
}

function formatAjvErrors(errors) {
  return (errors || []).map(
    (e) => `${e.instancePath || '/'} ${e.message}` + (e.params ? ` (${JSON.stringify(e.params)})` : '')
  );
}

export async function createValidators() {
  const findingSchema = await loadJson(FINDING_SCHEMA_PATH);
  const scorecardSchema = await loadJson(SCORECARD_SCHEMA_PATH);
  const hwWiringMapSchema = await loadJson(HW_WIRING_MAP_SCHEMA_PATH);

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats.default ? addFormats.default(ajv) : addFormats(ajv);

  // Register finding schema so $ref "finding.base.schema.json" resolves
  ajv.addSchema(findingSchema, 'finding.base.schema.json');
  const validateScorecard = ajv.compile(scorecardSchema);
  const validateFinding = ajv.compile(findingSchema);
  const validateControlWiringMap = ajv.compile(hwWiringMapSchema);

  const extFiles = await glob('audits/*/schemas/finding.extensions.json', {
    cwd: REPO_ROOT,
    absolute: true,
  });
  const extensionValidatorsByAudit = new Map();
  let validateHwCoverageLedger = null;

  for (const extFile of extFiles.sort()) {
    const relParts = path.relative(REPO_ROOT, extFile).split(path.sep);
    const auditSlug = relParts[1];
    const extSchema = await loadJson(extFile);
    extensionValidatorsByAudit.set(auditSlug, ajv.compile(extSchema));
    if (auditSlug === 'handler-wiring' && extSchema.$defs?.CoverageLedger) {
      validateHwCoverageLedger = ajv.compile({
        $schema: extSchema.$schema,
        ...extSchema.$defs.CoverageLedger,
      });
    }
  }

  const readmeFiles = await glob('audits/*/README.md', {
    cwd: REPO_ROOT,
    absolute: true,
  });
  const auditPrefixesBySlug = new Map();
  const prefixOwners = new Map();
  const prefixCollisionErrors = [];

  for (const readmeFile of readmeFiles.sort()) {
    const relParts = path.relative(REPO_ROOT, readmeFile).split(path.sep);
    const auditSlug = relParts[1];
    const text = await readFile(readmeFile, 'utf8');
    const prefixMatch = text.match(/^audit_prefix:\s*([A-Z]{2,4})\s*$/m);
    const stateMatch = text.match(/^state:\s*(.+)$/m);
    const catchesMatch = text.match(/^catches:\s*(.+)$/m);
    if (!prefixMatch) {
      prefixCollisionErrors.push(`audits/${auditSlug}/README.md missing valid 'audit_prefix:' header`);
    } else {
      const prefix = prefixMatch[1];
      auditPrefixesBySlug.set(auditSlug, prefix);
      if (prefixOwners.has(prefix)) {
        prefixCollisionErrors.push(
          `Duplicate audit_prefix '${prefix}' declared by both '${prefixOwners.get(prefix)}' and '${auditSlug}'`
        );
      } else {
        prefixOwners.set(prefix, auditSlug);
      }
    }
    if (!stateMatch) {
      prefixCollisionErrors.push(`audits/${auditSlug}/README.md missing 'state:' header`);
    }
    if (!catchesMatch) {
      prefixCollisionErrors.push(`audits/${auditSlug}/README.md missing 'catches:' header`);
    }
  }

  return {
    ajv,
    validateScorecard,
    validateFinding,
    validateControlWiringMap,
    validateHwCoverageLedger,
    extensionValidatorsByAudit,
    auditPrefixesBySlug,
    prefixCollisionErrors,
    findingSchema,
    scorecardSchema,
    hwWiringMapSchema,
  };
}

export function validateScorecardDocument(
  doc,
  {
    validateScorecard,
    validateFinding,
    extensionValidatorsByAudit,
    validateHwCoverageLedger,
    auditPrefixesBySlug,
  },
  options = {}
) {
  const scorecardErrors = [];
  const findingErrors = [];
  const auditSlug = options.auditSlug ?? null;
  const checkCrossFieldInvariants = options.checkCrossFieldInvariants ?? Boolean(auditSlug);
  const validateExt =
    auditSlug && extensionValidatorsByAudit ? extensionValidatorsByAudit.get(auditSlug) : null;
  const expectedPrefix =
    auditSlug && auditPrefixesBySlug ? auditPrefixesBySlug.get(auditSlug) ?? null : null;

  const ok = validateScorecard(doc);
  if (!ok) {
    scorecardErrors.push(...formatAjvErrors(validateScorecard.errors));
  }

  if (auditSlug && extensionValidatorsByAudit && !validateExt) {
    scorecardErrors.push(`/audits/${auditSlug}/schemas/finding.extensions.json is missing`);
  }

  if (auditSlug === 'handler-wiring' && doc !== null && typeof doc === 'object') {
    if (!doc.coverage_ledger) {
      scorecardErrors.push('/coverage_ledger must be present on handler-wiring scorecards');
    } else if (validateHwCoverageLedger && !validateHwCoverageLedger(doc.coverage_ledger)) {
      scorecardErrors.push(
        ...formatAjvErrors(validateHwCoverageLedger.errors).map((m) => `/coverage_ledger${m}`)
      );
    }
  }

  const sectionKeys =
    doc !== null && typeof doc === 'object' && doc.sections && typeof doc.sections === 'object' && !Array.isArray(doc.sections)
      ? Object.keys(doc.sections)
      : null;

  const severityCounts = { critical: 0, high: 0, medium: 0, low: 0 };

  if (doc !== null && typeof doc === 'object' && Array.isArray(doc.findings)) {
    doc.findings.forEach((finding, i) => {
      const errs = [];
      const ok2 = validateFinding(finding);
      if (!ok2) {
        errs.push(...formatAjvErrors(validateFinding.errors));
      }
      if (validateExt && finding !== null && typeof finding === 'object') {
        const okExt = validateExt(finding);
        if (!okExt) {
          errs.push(...formatAjvErrors(validateExt.errors));
        }
      }
      if (auditSlug === 'handler-wiring' && finding !== null && typeof finding === 'object') {
        for (const reqKey of ['failure_class', 'control_ref', 'receipts']) {
          if (!(reqKey in finding) || finding[reqKey] === undefined || finding[reqKey] === null) {
            errs.push(`/${reqKey} is required on handler-wiring findings`);
          }
        }
      }
      if (checkCrossFieldInvariants && finding !== null && typeof finding === 'object') {
        if (typeof finding.severity === 'string' && finding.severity in severityCounts) {
          severityCounts[finding.severity]++;
        }
        if (expectedPrefix && typeof finding.id === 'string' && !finding.id.startsWith(`${expectedPrefix}-`)) {
          errs.push(`/id '${finding.id}' must use audit prefix '${expectedPrefix}-'`);
        }
        if (sectionKeys && typeof finding.section === 'string' && !sectionKeys.includes(finding.section)) {
          errs.push(`/section '${finding.section}' is not present in scorecard.sections`);
        }
        if (
          sectionKeys &&
          typeof finding.secondary_section === 'string' &&
          !sectionKeys.includes(finding.secondary_section)
        ) {
          errs.push(`/secondary_section '${finding.secondary_section}' is not present in scorecard.sections`);
        }
      }
      if (errs.length > 0) {
        const id = finding !== null && typeof finding === 'object' && finding.id ? finding.id : '?';
        findingErrors.push({
          index: i,
          id,
          errors: errs,
        });
      }
    });
  }

  if (
    checkCrossFieldInvariants &&
    doc !== null &&
    typeof doc === 'object' &&
    doc.summary &&
    typeof doc.summary === 'object' &&
    !Array.isArray(doc.summary) &&
    Array.isArray(doc.findings)
  ) {
    for (const sev of ['critical', 'high', 'medium', 'low']) {
      const key = `${sev}_count`;
      if (typeof doc.summary[key] === 'number' && doc.summary[key] !== severityCounts[sev]) {
        scorecardErrors.push(
          `/summary/${key} (${doc.summary[key]}) does not match actual ${sev} findings (${severityCounts[sev]})`
        );
      }
    }
    if (sectionKeys) {
      const secCounts = { pass: 0, warn: 0, fail: 0 };
      for (const sec of Object.values(doc.sections)) {
        if (sec && typeof sec === 'object' && typeof sec.status === 'string' && sec.status in secCounts) {
          secCounts[sec.status]++;
        }
      }
      const map = [
        ['sections_passed', 'pass'],
        ['sections_warned', 'warn'],
        ['sections_failed', 'fail'],
      ];
      for (const [sumKey, statusKey] of map) {
        if (typeof doc.summary[sumKey] === 'number' && doc.summary[sumKey] !== secCounts[statusKey]) {
          scorecardErrors.push(
            `/summary/${sumKey} (${doc.summary[sumKey]}) does not match actual '${statusKey}' sections (${secCounts[statusKey]})`
          );
        }
      }
    }
  }

  return {
    ok: scorecardErrors.length === 0 && findingErrors.length === 0,
    scorecardErrors,
    findingErrors,
  };
}

export async function main() {
  const validators = await createValidators();
  let failed = 0;

  if (validators.prefixCollisionErrors?.length > 0) {
    for (const msg of validators.prefixCollisionErrors) {
      failed++;
      console.error(`[FAIL] audit header invariant: ${msg}`);
    }
  }

  const files = (await glob(SCORECARD_GLOB, { cwd: REPO_ROOT, absolute: true })).sort();

  if (files.length === 0) {
    console.error('No scorecards found matching:', SCORECARD_GLOB);
    process.exit(1);
  }

  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file);
    const auditSlug = rel.split(path.sep)[1] ?? null;
    let doc;
    try {
      doc = await loadJson(file);
    } catch (err) {
      console.error(`[FAIL] ${rel} — JSON parse error: ${err.message}`);
      failed++;
      continue;
    }

    const result = validateScorecardDocument(doc, validators, { auditSlug });
    if (result.scorecardErrors.length > 0) {
      failed++;
      console.error(`[FAIL] ${rel} — scorecard schema:`);
      for (const msg of result.scorecardErrors) {
        console.error(`    ${msg}`);
      }
    }

    for (const fe of result.findingErrors) {
      failed++;
      console.error(`[FAIL] ${rel} — finding[${fe.index}] (${fe.id}):`);
      for (const msg of fe.errors) {
        console.error(`    ${msg}`);
      }
    }

    if (result.ok) {
      console.log(`[ok]   ${rel}`);
    }
  }

  const wiringMapFiles = (await glob(HW_WIRING_MAP_GLOB, { cwd: REPO_ROOT, absolute: true })).sort();
  for (const wmFile of wiringMapFiles) {
    const rel = path.relative(REPO_ROOT, wmFile);
    let wmDoc;
    try {
      wmDoc = await loadJson(wmFile);
    } catch (err) {
      console.error(`[FAIL] ${rel} — JSON parse error: ${err.message}`);
      failed++;
      continue;
    }
    const okWm = validators.validateControlWiringMap(wmDoc);
    if (!okWm) {
      failed++;
      console.error(`[FAIL] ${rel} — control-wiring-map schema:`);
      for (const msg of formatAjvErrors(validators.validateControlWiringMap.errors)) {
        console.error(`    ${msg}`);
      }
    } else {
      console.log(`[ok]   ${rel}`);
    }
  }

  if (failed > 0) {
    console.error(`\n${failed} validation failure(s).`);
    process.exit(1);
  }
  console.log(
    `\nAll ${files.length} scorecard(s) (8/8 audit extension schemas + cross-field invariants) and ${wiringMapFiles.length} control-wiring-map(s) valid.`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(2);
  });
}
