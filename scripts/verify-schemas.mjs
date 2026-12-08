#!/usr/bin/env node
/**
 * verify-schemas.mjs
 *
 * Validates every *-scorecard.json under audits/<audit>/evidence/<run-id>/ against
 * the base scorecard schema (shared/schemas/scorecard.base.schema.json) and every
 * embedded finding against the base finding schema. Audit-specific extensions are
 * allowed (the base schema sets additionalProperties: true).
 *
 * Exits 0 if all scorecards validate. Exits 1 if any do not.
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
const SCORECARD_GLOB = 'audits/*/evidence/*/*-scorecard.json';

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

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats.default ? addFormats.default(ajv) : addFormats(ajv);

  // Register finding schema so $ref "finding.base.schema.json" resolves
  ajv.addSchema(findingSchema, 'finding.base.schema.json');
  const validateScorecard = ajv.compile(scorecardSchema);
  const validateFinding = ajv.compile(findingSchema);

  return { ajv, validateScorecard, validateFinding, findingSchema, scorecardSchema };
}

export function validateScorecardDocument(doc, { validateScorecard, validateFinding }) {
  const scorecardErrors = [];
  const findingErrors = [];

  const ok = validateScorecard(doc);
  if (!ok) {
    scorecardErrors.push(...formatAjvErrors(validateScorecard.errors));
  }

  if (doc !== null && typeof doc === 'object' && Array.isArray(doc.findings)) {
    doc.findings.forEach((finding, i) => {
      const ok2 = validateFinding(finding);
      if (!ok2) {
        const id = finding !== null && typeof finding === 'object' && finding.id ? finding.id : '?';
        findingErrors.push({
          index: i,
          id,
          errors: formatAjvErrors(validateFinding.errors),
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
  const files = await glob(SCORECARD_GLOB, { cwd: REPO_ROOT, absolute: true });

  if (files.length === 0) {
    console.error('No scorecards found matching:', SCORECARD_GLOB);
    process.exit(1);
  }

  let failed = 0;
  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file);
    let doc;
    try {
      doc = await loadJson(file);
    } catch (err) {
      console.error(`[FAIL] ${rel} — JSON parse error: ${err.message}`);
      failed++;
      continue;
    }

    const result = validateScorecardDocument(doc, validators);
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

  if (failed > 0) {
    console.error(`\n${failed} validation failure(s).`);
    process.exit(1);
  }
  console.log(`\nAll ${files.length} scorecard(s) valid against base schemas.`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(2);
  });
}
