import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { COLAB_CARDS, ColabSessionManager } from '@mcptoolshop/colab-compute';
import {
  assignNodeIds,
  createCapture,
  createNode,
  createTextSignalSync,
} from '@mcptoolshop/websketch-ir';

import {
  computeStructuralAnchor,
  evaluateControlObservation,
  runReferenceCalibrationServerTest,
  verifyCommittedHandlerWiringEvidence,
} from '../scripts/verify-handler-wiring.mjs';
import {
  createValidators,
  validateScorecardDocument,
} from '../scripts/verify-schemas.mjs';
import {
  buildAuditShardPlan,
  executeColabAuditBatch,
} from '../scripts/colab-audit-shards.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const COLAB_CLI_PATH = path.resolve(__dirname, '../scripts/colab-audit-shards.mjs');

async function runColabCli(args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [COLAB_CLI_PATH, ...args]);
    return { code: 0, stdout, stderr };
  } catch (err) {
    return {
      code: typeof err.code === 'number' ? err.code : 1,
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? '',
    };
  }
}

function createStubColabExecutor({ onGenerate } = {}) {
  const calls = [];
  const executor = async (args, opts = {}) => {
    calls.push({ args: [...args], hasStdin: Boolean(opts.stdin) });
    const cmd = args[0];
    if (cmd === 'sessions') {
      return { code: 0, stdout: 'No active sessions\n', stderr: '' };
    }
    if (cmd === 'usage') {
      return { code: 0, stdout: 'Balance: 50.0 CU\nRate: 0.0 CU/hr\n', stderr: '' };
    }
    if (cmd === 'new' || cmd === 'stop') {
      return { code: 0, stdout: 'ok\n', stderr: '' };
    }
    if (cmd === 'exec') {
      const stdin = opts.stdin ?? '';
      const startMatch = stdin.match(/__CC_START_[0-9a-f]+__/);
      const endMatch = stdin.match(/__CC_END_[0-9a-f]+__/);
      const payloadMatch = stdin.match(/base64\.b64decode\("([^"]+)"\)/);
      assert.ok(startMatch && endMatch && payloadMatch, 'Expected colab-compute sentinel Python wrapper');
      const payload = JSON.parse(Buffer.from(payloadMatch[1], 'base64').toString('utf8'));

      let responseObj;
      if (payload && payload.path === '/api/generate') {
        onGenerate?.(payload.body);
        responseObj = {
          status: 200,
          body: {
            model: payload.body.model,
            response: `Audited: ${payload.body.prompt.slice(0, 48)}`,
            done: true,
            prompt_eval_count: 16,
            eval_count: 8,
          },
        };
      } else {
        responseObj = { ok: true, model: payload?.model ?? '', pulled: false };
      }
      return {
        code: 0,
        stdout: `${startMatch[0]}${JSON.stringify(responseObj)}${endMatch[0]}\n`,
        stderr: '',
      };
    }
    return { code: 1, stdout: '', stderr: `Unexpected command: ${args.join(' ')}` };
  };
  return { executor, calls };
}

describe('Handler-Wiring (HW) 10-control live HTTP + WebSketch IR calibration suite', async () => {
  const validators = await createValidators();

  it('achieves 100% control coverage, 7/7 failure detections, and 0/3 false positives', async () => {
    const cal = await runReferenceCalibrationServerTest();

    assert.equal(cal.ledger.initial_mapped_controls, 10);
    assert.equal(cal.ledger.total_in_scope_controls, 10);
    assert.equal(cal.ledger.tested_controls, 10);
    assert.equal(cal.ledger.coverage_ratio, 1);

    // 7 distinct failure classes
    assert.equal(cal.outcomesByKey.save_changes.failureClass, 'dead_control');
    assert.equal(cal.outcomesByKey.export_pdf.failureClass, 'unmapped_or_orphan_endpoint');
    assert.equal(cal.outcomesByKey.invite_member.failureClass, 'payload_contract_drift');
    assert.deepEqual(
      cal.outcomesByKey.invite_member.receipts.network_backend.schema_drift_fields,
      ['workspace_id', 'role_slug']
    );
    assert.equal(cal.outcomesByKey.test_ping.failureClass, 'swallowed_backend_error');
    assert.equal(cal.outcomesByKey.revoke_token.failureClass, 'false_optimistic_confirmation');
    assert.equal(cal.outcomesByKey.revoke_token.finding.severity, 'critical');
    assert.equal(cal.outcomesByKey.sync_workspace.failureClass, 'stuck_pending_spinner');
    assert.equal(cal.outcomesByKey.confirm_order.failureClass, 'unguarded_double_submit');
    assert.equal(cal.duplicateOrderCountOnServer, 2);

    // 3 benign controls -> 0 false positives
    assert.equal(cal.outcomesByKey.toggle_dark_mode.verdict, 'pass');
    assert.equal(cal.outcomesByKey.toggle_dark_mode.failureClass, null);

    assert.equal(cal.outcomesByKey.open_danger_modal.verdict, 'pass');
    assert.equal(cal.outcomesByKey.open_danger_modal.failureClass, null);
    assert.equal(
      cal.outcomesByKey.open_danger_modal.newlyRevealedControlIds.length,
      1,
      'WebSketch diff must reveal the dynamically mounted interactive modal button'
    );

    assert.equal(cal.outcomesByKey.submit_empty_email.verdict, 'pass');
    assert.equal(cal.outcomesByKey.submit_empty_email.failureClass, null);

    assert.equal(cal.findings.length, 7);

    // Build a full handler-wiring scorecard document and validate against all schemas
    const syntheticScorecard = {
      audit_id: 'hw-20261214-reference-calibration',
      rubric_version: 'v0.1.0 (frozen 2026-12-14)',
      target: {
        type: 'url',
        value: 'http://127.0.0.1/calibration',
      },
      context: {
        user_type: 'operator',
        task: '10-control reference calibration run',
        session_continuous_minutes: 5,
      },
      sections: {
        control_inventory_and_handler_attachment: { status: 'fail', finding_ids: ['HW-01'] },
        backend_route_and_action_existence: { status: 'fail', finding_ids: ['HW-02'] },
        payload_and_response_schema_parity: { status: 'fail', finding_ids: ['HW-03'] },
        error_surface_fidelity: { status: 'fail', finding_ids: ['HW-04'] },
        optimistic_ui_and_transactional_honesty: { status: 'fail', finding_ids: ['HW-05'] },
        loading_timeout_and_recovery: { status: 'fail', finding_ids: ['HW-06'] },
        double_submit_and_idempotency: { status: 'fail', finding_ids: ['HW-07'] },
        dynamic_and_conditional_control_coverage: { status: 'pass', finding_ids: [] },
      },
      summary: {
        overall_status: 'fail',
        critical_count: cal.findings.filter((f) => f.severity === 'critical').length,
        high_count: cal.findings.filter((f) => f.severity === 'high').length,
        medium_count: 0,
        low_count: 0,
      },
      coverage_ledger: cal.ledger,
      findings: cal.findings,
    };

    const validation = validateScorecardDocument(syntheticScorecard, validators, {
      auditSlug: 'handler-wiring',
    });
    assert.equal(validation.ok, true, JSON.stringify(validation));
  });

  it('keeps structural_anchor.anchor_hash invariant across dynamic button text transitions', () => {
    const before = computeStructuralAnchor({
      landmarkPath: 'PAGE/FORM[profile_settings]',
      role: 'BUTTON',
      siblingOrdinal: 0,
      bbox: [0.101, 0.402, 0.18, 0.052],
    });
    // Subpixel jitter during "Saving..." spinner keeps same 5% coarse grid bucket
    const duringSpinner = computeStructuralAnchor({
      landmarkPath: 'PAGE/FORM[profile_settings]',
      role: 'BUTTON',
      siblingOrdinal: 0,
      bbox: [0.104, 0.408, 0.185, 0.052],
    });
    const differentSibling = computeStructuralAnchor({
      landmarkPath: 'PAGE/FORM[profile_settings]',
      role: 'BUTTON',
      siblingOrdinal: 1,
      bbox: [0.101, 0.402, 0.18, 0.052],
    });

    assert.equal(before.anchor_hash, duringSpinner.anchor_hash);
    assert.notEqual(before.anchor_hash, differentSibling.anchor_hash);
  });

  it('enforces required HW extension fields and coverage_ledger on handler-wiring scorecards', () => {
    const brokenScorecard = {
      audit_id: 'hw-20261214-broken',
      rubric_version: 'v0.1.0',
      target: { type: 'url', value: 'http://127.0.0.1/app' },
      context: { user_type: 'dev', task: 'check', session_continuous_minutes: 1 },
      sections: { error_surface_fidelity: { status: 'fail', finding_ids: ['HW-01'] } },
      summary: {
        overall_status: 'fail',
        critical_count: 0,
        high_count: 1,
        medium_count: 0,
        low_count: 0,
      },
      findings: [
        {
          id: 'HW-01',
          title: 'Missing HW extension fields',
          severity: 'high',
          section: 'error_surface_fidelity',
          surface: 'toolbar',
          load_displaced_to: ['trust'],
          evidence_state: 'observed',
        },
      ],
    };

    const res = validateScorecardDocument(brokenScorecard, validators, {
      auditSlug: 'handler-wiring',
    });
    assert.equal(res.ok, false);
    assert.ok(res.scorecardErrors.some((e) => e.includes('coverage_ledger')));
    assert.equal(res.findingErrors.length, 1);
  });

  it('plans zero-spend T4 Colab shards deterministically and blocks uncapped execution', async () => {
    const sampleMaps = [
      {
        mapId: 'surface-a',
        target_url: 'http://127.0.0.1:4173/a',
        websketch_capture_fingerprint: '0123456789abcdef',
        websketch_layout_fingerprint: 'fedcba9876543210',
        controls: Array.from({ length: 18 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
      {
        mapId: 'surface-b',
        target_url: 'http://127.0.0.1:4173/b',
        websketch_capture_fingerprint: '1123456789abcdef',
        websketch_layout_fingerprint: 'eedcba9876543210',
        controls: Array.from({ length: 12 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
      {
        mapId: 'surface-c',
        target_url: 'http://127.0.0.1:4173/c',
        websketch_capture_fingerprint: '2123456789abcdef',
        websketch_layout_fingerprint: 'dedcba9876543210',
        controls: Array.from({ length: 7 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
    ];

    const plan = buildAuditShardPlan(sampleMaps, { workers: 2 });
    assert.equal(plan.mode, 'plan_only_zero_spend');
    assert.equal(plan.card, 'T4');
    assert.equal(plan.workerCount, 2);
    assert.equal(plan.totalControls, 37);
    // Greedy LPT: shard 0 gets 18, shard 1 gets 12 + 7 = 19
    assert.deepEqual(
      plan.shards.map((s) => s.totalControls).sort((a, b) => a - b),
      [18, 19]
    );

    await assert.rejects(
      () => executeColabAuditBatch(sampleMaps, {}),
      /Refusing paid Colab execution without explicit positive --max-cu/
    );
    await assert.rejects(
      () => executeColabAuditBatch(sampleMaps, { maxCu: 0.0001 }),
      /exceeds --max-cu cap/
    );
  });

  it('cross-verifies committed handler-wiring evidence bundles', async () => {
    const res = await verifyCommittedHandlerWiringEvidence();
    assert.deepEqual(res.errors, []);
  });

  it('honors explicit expectedDispatch.idempotent === true over safety_class for double-submit checks', () => {
    const makeCapture = (extra = []) => {
      const btn = createNode('BUTTON', [0.1, 0.1, 0.2, 0.05], {
        interactive: true,
        enabled: true,
        visible: true,
        focusable: true,
        text: createTextSignalSync('Save Profile'),
      });
      const root = createNode('PAGE', [0, 0, 1, 1], { children: [btn, ...extra] });
      assignNodeIds(root);
      return createCapture(root, {
        url: 'http://127.0.0.1/profile',
        viewport: { w_px: 1280, h_px: 800, aspect: 1.6 },
        timestamp_ms: 1797292800000,
      });
    };

    const captureBefore = makeCapture();
    const captureAfter = makeCapture([
      createNode('TOAST', [0.7, 0.05, 0.2, 0.05], { text: createTextSignalSync('Saved') }),
    ]);
    const anchor = computeStructuralAnchor({
      landmarkPath: 'PAGE/FORM[profile]',
      role: 'BUTTON',
      siblingOrdinal: 0,
      bbox: [0.1, 0.1, 0.2, 0.05],
    });

    const baseControl = {
      node_id: captureBefore.root.children[0].id,
      structural_anchor: anchor,
      primitive_role: 'BUTTON',
      accessible_label: 'Save Profile',
      style_intent: 'primary',
      mapping_status: 'mapped_backend',
      isolation_strategy: 'live_passthrough',
    };

    const doubleSubmitObservation = {
      captureBefore,
      captureAfter,
      network: {
        fired: true,
        transport: 'http_rest',
        requestCount: 2,
        observedTarget: 'PUT /api/profile',
        httpStatus: 200,
        protocolErrorEnvelope: false,
        statusOk: true,
        schemaValid: true,
        idempotencyKeyPresent: false,
      },
      ui: {
        pendingTransitionObserved: false,
        controlDisabledWhilePending: false,
        terminalUiOutcome: 'success_confirmation',
      },
    };

    // Explicit idempotent: true overrides reversible_write and destructive safety_class
    for (const safety_class of ['reversible_write', 'destructive']) {
      const res = evaluateControlObservation(
        {
          ...baseControl,
          safety_class,
          expected_dispatches: [{ transport: 'http_rest', method: 'PUT', target: '/api/profile', idempotent: true }],
        },
        doubleSubmitObservation
      );
      assert.equal(res.verdict, 'pass', `Expected pass for ${safety_class} with idempotent: true`);
      assert.equal(res.failureClass, null);
    }

    // Explicit idempotent: false triggers unguarded_double_submit even on read_only
    const nonIdempotentRes = evaluateControlObservation(
      {
        ...baseControl,
        safety_class: 'read_only',
        expected_dispatches: [{ transport: 'http_rest', method: 'POST', target: '/api/trigger', idempotent: false }],
      },
      doubleSubmitObservation
    );
    assert.equal(nonIdempotentRes.failureClass, 'unguarded_double_submit');
  });

  it('catches forged coverage_ledger entries, mismatched totals, dangling finding_ids, orphans, missing/malformed files, and empty directories', async () => {
    const srcDir = path.join(REPO_ROOT, 'audits/handler-wiring/evidence/pt0-ai-jam-cockpit');
    const srcMap = JSON.parse(await readFile(path.join(srcDir, 'control-wiring-map.json'), 'utf8'));
    const srcSc = JSON.parse(await readFile(path.join(srcDir, 'handler-wiring-scorecard.json'), 'utf8'));

    const withTempEvidence = async (setupFn) => {
      const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'ia-hw-'));
      try {
        await setupFn(tmpRoot);
        return await verifyCommittedHandlerWiringEvidence(tmpRoot);
      } finally {
        await rm(tmpRoot, { recursive: true, force: true });
      }
    };

    // 1. Empty directory (zero wiring maps)
    const emptyRes = await withTempEvidence(async (root) => {
      await mkdir(path.join(root, 'audits/handler-wiring/evidence'), { recursive: true });
    });
    assert.ok(emptyRes.errors.some((e) => e.includes('No control-wiring-map.json files found')));

    // 2. Orphan handler-wiring-scorecard.json without companion control-wiring-map.json
    const orphanRes = await withTempEvidence(async (root) => {
      const runDir = path.join(root, 'audits/handler-wiring/evidence/orphan-run');
      await mkdir(runDir, { recursive: true });
      await writeFile(path.join(runDir, 'handler-wiring-scorecard.json'), JSON.stringify(srcSc));
    });
    assert.ok(orphanRes.errors.some((e) => e.includes('orphan handler-wiring-scorecard.json')));

    // 3. Missing companion scorecard (returns error instead of throwing)
    const missingScRes = await withTempEvidence(async (root) => {
      const runDir = path.join(root, 'audits/handler-wiring/evidence/missing-sc');
      await mkdir(runDir, { recursive: true });
      await writeFile(path.join(runDir, 'control-wiring-map.json'), JSON.stringify(srcMap));
    });
    assert.ok(missingScRes.errors.some((e) => e.includes('failed to load handler-wiring-scorecard.json')));

    // 4. Malformed JSON (returns error instead of throwing)
    const badJsonRes = await withTempEvidence(async (root) => {
      const runDir = path.join(root, 'audits/handler-wiring/evidence/bad-json');
      await mkdir(runDir, { recursive: true });
      await writeFile(path.join(runDir, 'control-wiring-map.json'), JSON.stringify(srcMap));
      await writeFile(path.join(runDir, 'handler-wiring-scorecard.json'), '{not-valid-json');
    });
    assert.ok(badJsonRes.errors.some((e) => e.includes('failed to load handler-wiring-scorecard.json')));

    // 5. Forged coverage_ledger node_id, mismatched totals, and dangling finding_id
    const forgedRes = await withTempEvidence(async (root) => {
      const runDir = path.join(root, 'audits/handler-wiring/evidence/forged-run');
      await mkdir(runDir, { recursive: true });
      const badSc = structuredClone(srcSc);
      badSc.coverage_ledger.entries[0].node_id = 'deadbeefdeadbeef';
      badSc.coverage_ledger.entries[1].finding_ids = ['HW-999'];
      badSc.coverage_ledger.tested_controls = 0;
      badSc.coverage_ledger.coverage_ratio = 0;
      await writeFile(path.join(runDir, 'control-wiring-map.json'), JSON.stringify(srcMap));
      await writeFile(path.join(runDir, 'handler-wiring-scorecard.json'), JSON.stringify(badSc));
    });
    assert.ok(forgedRes.errors.some((e) => e.includes('unknown node_id deadbeefdeadbeef')));
    assert.ok(forgedRes.errors.some((e) => e.includes('missing entry for control node_id')));
    assert.ok(forgedRes.errors.some((e) => e.includes('unknown finding_id HW-999')));
    assert.ok(forgedRes.errors.some((e) => e.includes('coverage_ledger.tested_controls')));
    assert.ok(forgedRes.errors.some((e) => e.includes('coverage_ledger.coverage_ratio')));
  });

  it('computes distinct minRateCuPerHr budgets for T4, A100, G4, and CPU and enforces real GPU caps', async () => {
    const sampleMaps = [
      {
        mapId: 'surface-a',
        target_url: 'http://127.0.0.1:4173/a',
        websketch_capture_fingerprint: '0123456789abcdef',
        websketch_layout_fingerprint: 'fedcba9876543210',
        controls: Array.from({ length: 18 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
      {
        mapId: 'surface-b',
        target_url: 'http://127.0.0.1:4173/b',
        websketch_capture_fingerprint: '1123456789abcdef',
        websketch_layout_fingerprint: 'eedcba9876543210',
        controls: Array.from({ length: 12 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
      {
        mapId: 'surface-c',
        target_url: 'http://127.0.0.1:4173/c',
        websketch_capture_fingerprint: '2123456789abcdef',
        websketch_layout_fingerprint: 'dedcba9876543210',
        controls: Array.from({ length: 7 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
    ];

    const t4 = buildAuditShardPlan(sampleMaps, { card: 'T4', workers: 2 });
    const a100 = buildAuditShardPlan(sampleMaps, { card: 'A100', workers: 2 });
    const g4 = buildAuditShardPlan(sampleMaps, { card: 'G4', workers: 2 });
    const cpu = buildAuditShardPlan(sampleMaps, { card: 'CPU', workers: 2 });

    // Max shard has 19 controls => 19 * 1.8 / 3600 = 0.0095 hr * 2 workers = 0.019 worker-hr
    const expectedCu = (card) => Number((0.019 * COLAB_CARDS[card].minRateCuPerHr).toFixed(4));
    assert.equal(t4.estimatedComputeUnits, expectedCu('T4'));
    assert.equal(a100.estimatedComputeUnits, expectedCu('A100'));
    assert.equal(g4.estimatedComputeUnits, expectedCu('G4'));
    assert.equal(cpu.estimatedComputeUnits, expectedCu('CPU'));

    // Strictly ordered: CPU < T4 < A100 < G4
    assert.ok(cpu.estimatedComputeUnits < t4.estimatedComputeUnits);
    assert.ok(t4.estimatedComputeUnits < a100.estimatedComputeUnits);
    assert.ok(a100.estimatedComputeUnits < g4.estimatedComputeUnits);

    // A cap between T4 and A100 allows T4 planning check but blocks A100 and G4
    const midCap = Number(((t4.estimatedComputeUnits + a100.estimatedComputeUnits) / 2).toFixed(4));
    await assert.rejects(
      () => executeColabAuditBatch(sampleMaps, { card: 'A100', workers: 2, maxCu: midCap }),
      /exceeds --max-cu cap/
    );
    await assert.rejects(
      () => executeColabAuditBatch(sampleMaps, { card: 'G4', workers: 2, maxCu: midCap }),
      /exceeds --max-cu cap/
    );
  });

  it('rejects non-positive, NaN, and non-integer worker counts in buildAuditShardPlan', () => {
    const sampleMaps = [
      {
        mapId: 'surface-a',
        target_url: 'http://127.0.0.1:4173/a',
        websketch_capture_fingerprint: '0123456789abcdef',
        websketch_layout_fingerprint: 'fedcba9876543210',
        controls: [{ node_id: '0000000000000001' }],
      },
    ];

    for (const invalidWorkers of [NaN, 0, -1, 1.5, Infinity, 'abc', null]) {
      assert.throws(
        () => buildAuditShardPlan(sampleMaps, { workers: invalidWorkers }),
        /Invalid --workers value/
      );
    }
  });

  it('executes sharded Ollama batch against a stubbed ColabExecutor and enforces capCu on the session manager', async () => {
    const sampleMaps = [
      {
        mapId: 'surface-a',
        target_url: 'http://127.0.0.1:4173/a',
        websketch_capture_fingerprint: '0123456789abcdef',
        websketch_layout_fingerprint: 'fedcba9876543210',
        controls: Array.from({ length: 6 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
      {
        mapId: 'surface-b',
        target_url: 'http://127.0.0.1:4173/b',
        websketch_capture_fingerprint: '1123456789abcdef',
        websketch_layout_fingerprint: 'eedcba9876543210',
        controls: Array.from({ length: 4 }, (_, i) => ({ node_id: String(i).padStart(16, '0') })),
      },
    ];

    const generateRequests = [];
    const { executor, calls } = createStubColabExecutor({
      onGenerate: (body) => generateRequests.push(body),
    });

    const result = await executeColabAuditBatch(sampleMaps, {
      card: 'A100',
      workers: 2,
      model: 'qwen2.5:14b',
      maxCu: 1.5,
      executor,
    });

    assert.equal(result.plan.card, 'A100');
    assert.equal(result.plan.workerCount, 2);
    assert.equal(result.summary.stopReason, 'completed');
    assert.equal(result.summary.totalItems, 2);
    assert.equal(result.summary.succeeded, 2);
    assert.equal(result.summary.failed, 0);
    assert.equal(result.summary.allSessionsStopped, true);
    assert.equal(result.summary.workerCards.length, 2);
    for (const worker of result.summary.workerCards) {
      assert.equal(worker.card, 'A100');
      assert.match(worker.session, /^ia-hw-shard-w\d+$/);
    }

    assert.equal(generateRequests.length, 2);
    assert.ok(generateRequests.every((req) => req.model === 'qwen2.5:14b'));
    assert.ok(generateRequests.some((req) => req.prompt.includes('http://127.0.0.1:4173/a')));
    assert.ok(generateRequests.some((req) => req.prompt.includes('http://127.0.0.1:4173/b')));
    assert.ok(calls.some((c) => c.args[0] === 'new' && c.args.includes('A100')));
    assert.ok(calls.some((c) => c.args[0] === 'stop'));

    // Verify capCu enforcement via an injected ColabSessionManager whose clock exceeds capCu mid-run
    let clockMs = 1_700_000_000_000;
    const { executor: capExecutor } = createStubColabExecutor({
      onGenerate: () => {
        // Advance 1 hour so A100 burn (5.3 CU/hr) exceeds capCu (1.0 CU)
        clockMs += 3_600_000;
      },
    });
    const cappedManager = new ColabSessionManager({
      capCu: 1.0,
      stopOnExit: true,
      executor: capExecutor,
      now: () => clockMs,
    });

    const cappedResult = await executeColabAuditBatch(sampleMaps, {
      card: 'A100',
      workers: 1,
      maxCu: 1.0,
      manager: cappedManager,
    });
    assert.equal(cappedManager.capCu, 1.0);
    assert.equal(cappedResult.summary.stopReason, 'cap');
    assert.equal(cappedResult.summary.succeeded, 1);
    assert.equal(cappedResult.summary.allSessionsStopped, true);
  });

  it('validates CLI flags strictly, supports --help and --flag=value, and rejects invalid arguments', async () => {
    const helpRes = await runColabCli(['--help']);
    assert.equal(helpRes.code, 0);
    assert.match(helpRes.stdout, /Usage:/);
    assert.match(helpRes.stdout, /--plan/);
    assert.match(helpRes.stdout, /--execute/);
    assert.match(helpRes.stdout, /--max-cu/);

    const spacePlan = await runColabCli(['--plan', '--card', 'A100', '--workers', '2']);
    assert.equal(spacePlan.code, 0, spacePlan.stderr);
    const eqPlan = await runColabCli(['--plan', '--card=A100', '--workers=2']);
    assert.equal(eqPlan.code, 0, eqPlan.stderr);
    assert.deepEqual(JSON.parse(eqPlan.stdout), JSON.parse(spacePlan.stdout));
    assert.equal(JSON.parse(spacePlan.stdout).card, 'A100');

    // --max-cu=0.0001 parses identically to --max-cu 0.0001 and hits pre-flight budget rejection
    const eqMaxCu = await runColabCli(['--execute', '--max-cu=0.0001']);
    const spaceMaxCu = await runColabCli(['--execute', '--max-cu', '0.0001']);
    assert.notEqual(eqMaxCu.code, 0);
    assert.notEqual(spaceMaxCu.code, 0);
    assert.equal(eqMaxCu.stderr.trim(), spaceMaxCu.stderr.trim());
    assert.match(eqMaxCu.stderr, /exceeds --max-cu cap/);

    // Invalid flags, missing values, invalid worker counts, and unexpected positionals exit non-zero
    const badInvocations = [
      ['--bogus-unknown-flag'],
      ['--workers', 'abc'],
      ['--workers', '0'],
      ['--workers'],
      ['--card'],
      ['unexpected-positional'],
    ];
    for (const args of badInvocations) {
      const res = await runColabCli(args);
      assert.notEqual(res.code, 0, `Expected non-zero exit for args: ${args.join(' ')}`);
      assert.ok(res.stderr.trim().length > 0, `Expected error on stderr for args: ${args.join(' ')}`);
    }
  });
});
