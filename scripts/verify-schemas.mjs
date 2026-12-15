#!/usr/bin/env node
/**
 * verify-schemas.mjs
 *
 * Validates every *-scorecard.json under audits/<audit>/evidence/<run-id>/ against
 * the base scorecard schema (shared/schemas/scorecard.base.schema.json), every
 * embedded finding against the base finding schema AND its audit-specific
 * finding.extensions.json schema, and every control-wiring-map.json under
 * audits/handler-wiring/evidence/<run-id>/ against control-wiring-map.schema.json.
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

  return {
    ajv,
    validateScorecard,
    validateFinding,
    validateControlWiringMap,
    validateHwCoverageLedger,
    extensionValidatorsByAudit,
    findingSchema,
    scorecardSchema,
    hwWiringMapSchema,
  };
}

export function validateScorecardDocument(
  doc,
  { validateScorecard, validateFinding, extensionValidatorsByAudit, validateHwCoverageLedger },
  options = {}
) {
  const scorecardErrors = [];
  const findingErrors = [];
  const auditSlug = options.auditSlug ?? null;
  const validateExt =
    auditSlug && extensionValidatorsByAudit ? extensionValidatorsByAudit.get(auditSlug) : null;

  const ok = validateScorecard(doc);
  if (!ok) {
    scorecardErrors.push(...formatAjvErrors(validateScorecard.errors));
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

  if (doc !== null && typeof doc === 'object' && Array.isArray(doc.findings)) {
    doc.findings.forEach((finding, i) => {
      const errs = [];
      const ok2 = validateFinding(finding);
      if (!ok2) {
        errs.push(...formatAjvErrors(validateFinding.errors));
      }
      if (
        auditSlug === 'handler-wiring' &&
        validateExt &&
        finding !== null &&
        typeof finding === 'object'
      ) {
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

  return {
    ok: scorecardErrors.length === 0 && findingErrors.length === 0,
    scorecardErrors,
    findingErrors,
  };
}

export async function main() {
  const validators = await createValidators();
  const files = (await glob(SCORECARD_GLOB, { cwd: REPO_ROOT, absolute: true })).sort();

  if (files.length === 0) {
    console.error('No scorecards found matching:', SCORECARD_GLOB);
    process.exit(1);
  }

  let failed = 0;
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
    `\nAll ${files.length} scorecard(s) and ${wiringMapFiles.length} control-wiring-map(s) valid.`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(2);
  });
}
