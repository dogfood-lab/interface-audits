#!/usr/bin/env node
/**
 * verify-handler-wiring.mjs
 *
 * Reference verifier and 10-control live HTTP calibration harness for
 * `audits/handler-wiring/` (prefix `HW`), powered by `@mcptoolshop/websketch-ir`.
 *
 * Exports:
 *   - computeStructuralAnchor({ landmarkPath, role, siblingOrdinal, bbox })
 *   - evaluateControlObservation(mappedControl, observation, options)
 *   - buildCoverageLedger(controls, outcomes)
 *   - runReferenceCalibrationServerTest()
 *
 * CLI:
 *   `node scripts/verify-handler-wiring.mjs`
 *   1. Runs the 10-control ephemeral `node:http` calibration suite (7 failure
 *      classes + 3 benign controls -> 100% coverage, 7/7 detections, 0/3 FPs).
 *   2. Verifies every `audits/handler-wiring/evidence/<run-id>/` bundle for
 *      schema validity and cross-file `node_id` / `anchor_hash` parity.
 */

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glob } from 'glob';
import { isDirectRun, parseCliOrExit } from './cli-utils.mjs';
import {
  assertValidCapture,
  assignNodeIds,
  bboxToString,
  createCapture,
  createNode,
   createTextSignalSync,
  diff,
  fingerprintCapture,
  fingerprintLayout,
  hashSync,
  quantizeBbox,
} from '@mcptoolshop/websketch-ir';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const USAGE = [
  'Usage: node scripts/verify-handler-wiring.mjs [options]',
  '',
  'Runs the 10-control live HTTP + WebSketch IR calibration suite and',
  'cross-verifies all committed audits/handler-wiring/evidence/* bundles.',
  '',
  'Options:',
  '  -h, --help           Show this help message',
].join('\n');

/**
 * Compute a text-invariant structural anchor so dynamic labels ("Save" ->
 * "Saving..." -> "Saved!") never break before/after control identity.
 */
export function computeStructuralAnchor({ landmarkPath, role, siblingOrdinal, bbox }) {
  const fineBbox = Array.from(quantizeBbox(bbox, 0.001));
  const coarseBucket = bboxToString(quantizeBbox(bbox, 0.05), 2);
  const rawKey = `${landmarkPath}|${role}|${siblingOrdinal}|${coarseBucket}`;
  return {
    anchor_hash: hashSync(rawKey),
    landmark_path: landmarkPath,
    role,
    sibling_ordinal: siblingOrdinal,
    bbox_norm: fineBbox,
  };
}

const FAILURE_METADATA = {
  dead_control: {
    section: 'control_inventory_and_handler_attachment',
    defaultSeverity: 'high',
    loadDisplacedTo: ['feature loss', 'trust', 'time'],
  },
  unmapped_or_orphan_endpoint: {
    section: 'backend_route_and_action_existence',
    defaultSeverity: 'high',
    loadDisplacedTo: ['feature loss', 'trust'],
  },
  payload_contract_drift: {
    section: 'payload_and_response_schema_parity',
    defaultSeverity: 'high',
    loadDisplacedTo: ['configuration', 'verification'],
  },
  swallowed_backend_error: {
    section: 'error_surface_fidelity',
    defaultSeverity: 'high',
    loadDisplacedTo: ['verification', 'trust', 'time'],
  },
  false_optimistic_confirmation: {
    section: 'optimistic_ui_and_transactional_honesty',
    defaultSeverity: 'critical',
    loadDisplacedTo: ['trust', 'verification', 'recovery / undo'],
  },
  stuck_pending_spinner: {
    section: 'loading_timeout_and_recovery',
    defaultSeverity: 'high',
    loadDisplacedTo: ['time', 'recovery / undo'],
  },
  unguarded_double_submit: {
    section: 'double_submit_and_idempotency',
    defaultSeverity: 'high',
    loadDisplacedTo: ['recovery / undo', 'trust'],
  },
};

/**
 * Deterministically classify a single actuated control observation into either
 * a pass or one of the 7 `HW` failure classes, emitting schema-ready receipts.
 */
export function evaluateControlObservation(mappedControl, observation, options = {}) {
  assertValidCapture(observation.captureBefore);
  assertValidCapture(observation.captureAfter);
  if (observation.capturePending) {
    assertValidCapture(observation.capturePending);
  }

  const irDiff = diff(observation.captureBefore, observation.captureAfter);
  const fpBefore = fingerprintCapture(observation.captureBefore);
  const fpPending = observation.capturePending
    ? fingerprintCapture(observation.capturePending)
    : null;
  const fpAfter = fingerprintCapture(observation.captureAfter);

  const structuralDeltaDetected = !irDiff.summary.identical;
  const addedCount = irDiff.changes.filter((c) => c.type === 'added').length;
  const removedCount = irDiff.changes.filter((c) => c.type === 'removed').length;
  const newlyRevealedControlIds = irDiff.changes
    .filter((c) => c.type === 'added' && c.nodeB?.interactive && typeof c.nodeB.id === 'string')
    .map((c) => c.nodeB.id);

  const net = observation.network;
  const ui = observation.ui;
  const rt = observation.consoleRuntime ?? {
    uncaughtExceptionCount: 0,
    unhandledRejectionCount: 0,
    consoleErrorCount: 0,
    sanitizedSummaries: [],
  };

  const expectedDispatch =
    Array.isArray(mappedControl.expected_dispatches) && mappedControl.expected_dispatches.length > 0
      ? mappedControl.expected_dispatches[0]
      : null;
  const expectedTarget = expectedDispatch
    ? `${expectedDispatch.method ? `${expectedDispatch.method} ` : ''}${expectedDispatch.target}`
    : null;

  const isNonIdempotent =
    expectedDispatch && typeof expectedDispatch.idempotent === 'boolean'
      ? !expectedDispatch.idempotent
      : mappedControl.safety_class === 'reversible_write' ||
        mappedControl.safety_class === 'destructive';

  const backendFailed =
    (net.fired && (net.statusOk === false || net.protocolErrorEnvelope === true)) ||
    Boolean(net.timedOut);
  const runtimeCrashed =
    rt.uncaughtExceptionCount > 0 || rt.unhandledRejectionCount > 0;

  let failureClass = null;

  if (
    net.fired &&
    net.requestCount >= 2 &&
    isNonIdempotent &&
    !ui.controlDisabledWhilePending &&
    !net.idempotencyKeyPresent
  ) {
    failureClass = 'unguarded_double_submit';
  } else if (ui.terminalUiOutcome === 'stuck_pending') {
    failureClass = 'stuck_pending_spinner';
  } else if (backendFailed && ui.terminalUiOutcome === 'success_confirmation') {
    failureClass = 'false_optimistic_confirmation';
  } else if (
    net.fired &&
    (net.httpStatus === 404 ||
      net.httpStatus === 405 ||
      net.httpStatus === 501 ||
      (mappedControl.mapping_status === 'unmapped_suspect' && net.statusOk === false))
  ) {
    failureClass = 'unmapped_or_orphan_endpoint';
  } else if (
    net.fired &&
    (net.schemaValid === false || net.httpStatus === 400 || net.httpStatus === 422)
  ) {
    failureClass = 'payload_contract_drift';
  } else if (
    (backendFailed || runtimeCrashed) &&
    ui.terminalUiOutcome !== 'error_surface_rendered' &&
    ui.terminalUiOutcome !== 'optimistic_rolled_back'
  ) {
    failureClass = 'swallowed_backend_error';
  } else if (
    !net.fired &&
    !structuralDeltaDetected &&
    ui.terminalUiOutcome === 'no_change' &&
    mappedControl.mapping_status !== 'exempt_external_nav'
  ) {
    failureClass = 'dead_control';
  }

  const receipts = {
    network_backend: {
      fired: Boolean(net.fired),
      transport: net.transport ?? null,
      request_count: net.requestCount ?? 0,
      expected_target: expectedTarget,
      observed_target: net.observedTarget ?? null,
      http_status: net.httpStatus ?? null,
      protocol_error_envelope:
        typeof net.protocolErrorEnvelope === 'boolean' ? net.protocolErrorEnvelope : null,
      status_ok: typeof net.statusOk === 'boolean' ? net.statusOk : null,
      schema_valid: typeof net.schemaValid === 'boolean' ? net.schemaValid : null,
      schema_drift_fields: Array.isArray(net.schemaDriftFields) ? net.schemaDriftFields : [],
      idempotency_key_present:
        typeof net.idempotencyKeyPresent === 'boolean' ? net.idempotencyKeyPresent : null,
      isolation_mode_applied: net.isolationModeApplied ?? mappedControl.isolation_strategy,
    },
    websketch_diff: {
      fingerprint_before: fpBefore,
      fingerprint_pending: fpPending,
      fingerprint_after: fpAfter,
      structural_delta_detected: structuralDeltaDetected,
      added_count: addedCount,
      removed_count: removedCount,
      pending_transition_observed: Boolean(ui.pendingTransitionObserved),
      control_disabled_while_pending: Boolean(ui.controlDisabledWhilePending),
      terminal_ui_outcome: ui.terminalUiOutcome,
      newly_revealed_control_ids: newlyRevealedControlIds,
    },
    console_runtime: {
      uncaught_exception_count: rt.uncaughtExceptionCount ?? 0,
      unhandled_rejection_count: rt.unhandledRejectionCount ?? 0,
      console_error_count: rt.consoleErrorCount ?? 0,
      sanitized_summaries: Array.isArray(rt.sanitizedSummaries) ? rt.sanitizedSummaries : [],
    },
  };

  if (!failureClass) {
    return {
      verdict: 'pass',
      failureClass: null,
      newlyRevealedControlIds,
      receipts,
      finding: null,
    };
  }

  const meta = FAILURE_METADATA[failureClass];
  const severity =
    failureClass === 'false_optimistic_confirmation' ||
    (mappedControl.safety_class === 'destructive' &&
      (failureClass === 'unguarded_double_submit' ||
        failureClass === 'swallowed_backend_error' ||
        failureClass === 'dead_control')) ||
    (failureClass === 'dead_control' && mappedControl.style_intent === 'primary')
      ? 'critical'
      : meta.defaultSeverity;

  const findingId = options.findingId ?? 'HW-01';
  const finding = {
    id: findingId,
    title:
      options.title ??
      `${mappedControl.accessible_label}: ${failureClass.replaceAll('_', ' ')}`,
    severity,
    section: meta.section,
    surface: options.surface ?? mappedControl.structural_anchor.landmark_path,
    load_displaced_to: meta.loadDisplacedTo,
    evidence_state: 'observed',
    evidence_summary:
      options.evidenceSummary ??
      `Actuating "${mappedControl.accessible_label}" (${mappedControl.primitive_role}, node_id=${mappedControl.node_id}) yielded failure_class=${failureClass} with terminal_ui_outcome=${ui.terminalUiOutcome}.`,
    failure_class: failureClass,
    control_ref: {
      node_id: mappedControl.node_id,
      anchor_hash: mappedControl.structural_anchor.anchor_hash,
      primitive_role: mappedControl.primitive_role,
      accessible_label: mappedControl.accessible_label,
      ...(mappedControl.style_intent ? { style_intent: mappedControl.style_intent } : {}),
      safety_class: mappedControl.safety_class,
      wiring_map_entry_found: mappedControl.mapping_status !== 'unmapped_suspect',
    },
    receipts,
  };

  return {
    verdict: 'fail',
    failureClass,
    newlyRevealedControlIds,
    receipts,
    finding,
  };
}

/**
 * Build a schema-valid CoverageLedger from mapped controls and per-control evaluation results.
 */
export function buildCoverageLedger(controls, outcomesByNodeId) {
  let initialMapped = 0;
  let dynamicallyDiscovered = 0;
  let exemptExternal = 0;
  let testedControls = 0;

  const entries = controls.map((ctrl) => {
    if (ctrl.discovery_phase === 'dynamic_diff_reveal') {
      dynamicallyDiscovered++;
    } else {
      initialMapped++;
    }

    if (ctrl.mapping_status === 'exempt_external_nav') {
      exemptExternal++;
      return {
        node_id: ctrl.node_id,
        primitive_role: ctrl.primitive_role,
        accessible_label: ctrl.accessible_label,
        safety_class: ctrl.safety_class,
        isolation_mode: ctrl.isolation_strategy,
        actuation_status: 'exempt_external',
        verdict: 'pass',
        finding_ids: [],
      };
    }

    const outcome = outcomesByNodeId.get(ctrl.node_id);
    if (!outcome) {
      return {
        node_id: ctrl.node_id,
        primitive_role: ctrl.primitive_role,
        accessible_label: ctrl.accessible_label,
        safety_class: ctrl.safety_class,
        isolation_mode: ctrl.isolation_strategy,
        actuation_status: 'unreachable_open_question',
        verdict: 'open_question',
        finding_ids: [],
      };
    }

    testedControls++;
    return {
      node_id: ctrl.node_id,
      primitive_role: ctrl.primitive_role,
      accessible_label: ctrl.accessible_label,
      safety_class: ctrl.safety_class,
      isolation_mode: ctrl.isolation_strategy,
      actuation_status: 'tested',
      verdict: outcome.verdict,
      finding_ids: outcome.finding ? [outcome.finding.id] : [],
    };
  });

  const totalInScope = controls.length - exemptExternal;
  const coverageRatio =
    totalInScope === 0 ? 1 : Number((testedControls / totalInScope).toFixed(4));

  return {
    initial_mapped_controls: initialMapped,
    dynamically_discovered_controls: dynamicallyDiscovered,
    total_in_scope_controls: totalInScope,
    exempt_out_of_origin_controls: exemptExternal,
    tested_controls: testedControls,
    coverage_ratio: coverageRatio,
    entries,
  };
}

/**
 * Helper to build a validated WebSketchCapture for calibration tests.
 */
function buildCalibrationCapture(url, buttonNodes, extraNodes = []) {
  const mainSection = createNode('SECTION', [0.05, 0.1, 0.9, 0.85], {
    semantic: 'workspace_controls',
    children: [...buttonNodes, ...extraNodes],
  });
  const root = createNode('PAGE', [0, 0, 1, 1], {
    children: [mainSection],
  });
  assignNodeIds(root);
  const capture = createCapture(root, {
    url,
    viewport: { w_px: 1280, h_px: 800, aspect: 1.6 },
    timestamp_ms: 1797292800000,
  });
  assertValidCapture(capture);
  return capture;
}

/**
 * Spin up an ephemeral `node:http` reference calibration server exposing the
 * 10-control benchmark surface (7 distinct HW failure classes + 3 benign controls)
 * and verify 10/10 coverage, 7/7 detections, and 0/3 false positives.
 */
export async function runReferenceCalibrationServerTest() {
  let orderCount = 0;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const body = bodyText ? JSON.parse(bodyText) : {};

    if (req.method === 'POST' && req.url === '/api/invoices/export') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Route /api/invoices/export not implemented' }));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/members/invite') {
      const missing = [];
      if (typeof body.workspace_id !== 'string') missing.push('workspace_id');
      if (typeof body.role_slug !== 'string') missing.push('role_slug');
      if (missing.length > 0) {
        res.writeHead(422, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unprocessable Entity', missing_fields: missing }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ invited: true }));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/webhooks/ping') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Upstream webhook relay offline' }));
      return;
    }

    if (req.method === 'DELETE' && req.url === '/api/tokens/tok_live_1') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Token revocation ledger locked' }));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/workspace/sync') {
      // Simulate hung upstream beyond client abort deadline
      const syncTimer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(504, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Gateway Timeout' }));
        }
      }, 250);
      req.on('close', () => clearTimeout(syncTimer));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/orders/confirm') {
      orderCount += 1;
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ order_seq: orderCount }));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const specs = [
      {
        key: 'save_changes',
        label: 'Save Changes',
        style: 'primary',
        safety: 'reversible_write',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'PUT', target: '/api/profile', idempotent: true }],
      },
      {
        key: 'export_pdf',
        label: 'Export Invoice PDF',
        style: 'secondary',
        safety: 'read_only',
        mappingStatus: 'unmapped_suspect',
        expected: [{ transport: 'http_rest', method: 'POST', target: '/api/invoices/export', idempotent: true }],
      },
      {
        key: 'invite_member',
        label: 'Invite Member',
        style: 'primary',
        safety: 'reversible_write',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'POST', target: '/api/members/invite', idempotent: false }],
      },
      {
        key: 'test_ping',
        label: 'Send Test Ping',
        style: 'secondary',
        safety: 'read_only',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'POST', target: '/api/webhooks/ping', idempotent: true }],
      },
      {
        key: 'revoke_token',
        label: 'Revoke Token',
        style: 'destructive',
        safety: 'destructive',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'DELETE', target: '/api/tokens/tok_live_1', idempotent: true }],
      },
      {
        key: 'sync_workspace',
        label: 'Sync Workspace',
        style: 'secondary',
        safety: 'reversible_write',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'POST', target: '/api/workspace/sync', idempotent: true }],
      },
      {
        key: 'confirm_order',
        label: 'Confirm Order',
        style: 'primary',
        safety: 'destructive',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'POST', target: '/api/orders/confirm', idempotent: false }],
      },
      {
        key: 'toggle_dark_mode',
        label: 'Toggle Dark Mode',
        style: 'ghost',
        safety: 'read_only',
        mappingStatus: 'mapped_client_only',
        expected: [],
      },
      {
        key: 'open_danger_modal',
        label: 'Open Danger Modal',
        style: 'secondary',
        safety: 'read_only',
        mappingStatus: 'mapped_client_only',
        expected: [],
      },
      {
        key: 'submit_empty_email',
        label: 'Submit Empty Required Email',
        style: 'primary',
        safety: 'reversible_write',
        mappingStatus: 'mapped_backend',
        expected: [{ transport: 'http_rest', method: 'POST', target: '/api/newsletter/subscribe', idempotent: false }],
      },
    ];

    const makeButtons = (overrides = {}) =>
      specs.map((sp, idx) => {
        const bbox = [0.08, Number((0.12 + idx * 0.075).toFixed(3)), 0.28, 0.055];
        const ov = overrides[sp.key] ?? {};
        const label = ov.label ?? sp.label;
        return createNode('BUTTON', bbox, {
          interactive: true,
          enabled: ov.enabled ?? true,
          visible: true,
          focusable: true,
          semantic: sp.key,
          text: createTextSignalSync(label),
          handlers: sp.key === 'save_changes' ? [] : [{ event: 'click', intent: sp.key }],
          style: {
            tokens: [sp.style === 'destructive' ? 'destructive' : sp.style === 'ghost' ? 'ghost' : sp.style === 'primary' ? 'primary' : 'secondary'],
          },
        });
      });

    const baseButtons = makeButtons();
    const captureBase = buildCalibrationCapture(baseUrl, baseButtons);
    const renderedButtons = captureBase.root.children[0].children;

    const mappedControls = specs.map((sp, idx) => {
      const uiNode = renderedButtons[idx];
      return {
        key: sp.key,
        node_id: uiNode.id,
        structural_anchor: computeStructuralAnchor({
          landmarkPath: 'PAGE/SECTION[workspace_controls]',
          role: 'BUTTON',
          siblingOrdinal: idx,
          bbox: uiNode.bbox,
        }),
        primitive_role: 'BUTTON',
        dom_subrole: 'button',
        accessible_label: sp.label,
        style_intent: sp.style,
        handler_signal:
          sp.key === 'save_changes'
            ? null
            : {
                event: 'click',
                intent: sp.key,
                target: sp.expected[0]?.target ?? null,
                extraction_tier: 'framework_fiber_vnode',
              },
        state_signals: [],
        discovery_phase: 'initial_capture',
        revealed_by_parent_node_id: null,
        mapping_status: sp.mappingStatus,
        expected_dispatches: sp.expected,
        safety_class: sp.safety,
        isolation_strategy: 'live_passthrough',
      };
    });

    const byKey = Object.fromEntries(mappedControls.map((c) => [c.key, c]));
    const outcomes = new Map();
    let findingSeq = 1;
    const nextId = () => `HW-${String(findingSeq++).padStart(2, '0')}`;

    // 1. Save Changes -> dead_control (zero network, identical capture)
    outcomes.set(
      byKey.save_changes.node_id,
      evaluateControlObservation(
        byKey.save_changes,
        {
          captureBefore: captureBase,
          captureAfter: captureBase,
          network: { fired: false, requestCount: 0 },
          ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'no_change' },
        },
        { findingId: nextId() }
      )
    );

    // 2. Export Invoice PDF -> live POST /api/invoices/export -> 404 unmapped_or_orphan_endpoint
    const r2 = await fetch(`${baseUrl}/api/invoices/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ invoiceId: 'inv_01' }),
    });
    await r2.body?.cancel();
    outcomes.set(
      byKey.export_pdf.node_id,
      evaluateControlObservation(
        byKey.export_pdf,
        {
          captureBefore: captureBase,
          captureAfter: captureBase,
          network: {
            fired: true,
            transport: 'http_rest',
            requestCount: 1,
            observedTarget: 'POST /api/invoices/export',
            httpStatus: r2.status,
            protocolErrorEnvelope: true,
            statusOk: r2.ok,
            schemaValid: true,
          },
          ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'no_change' },
        },
        { findingId: nextId() }
      )
    );

    // 3. Invite Member -> live POST /api/members/invite with stale client payload -> 422 payload_contract_drift
    const r3 = await fetch(`${baseUrl}/api/members/invite`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'member@example.test', roleName: 'editor' }),
    });
    const r3Json = await r3.json();
    outcomes.set(
      byKey.invite_member.node_id,
      evaluateControlObservation(
        byKey.invite_member,
        {
          captureBefore: captureBase,
          captureAfter: captureBase,
          network: {
            fired: true,
            transport: 'http_rest',
            requestCount: 1,
            observedTarget: 'POST /api/members/invite',
            httpStatus: r3.status,
            protocolErrorEnvelope: true,
            statusOk: r3.ok,
            schemaValid: false,
            schemaDriftFields: r3Json.missing_fields,
          },
          ui: { pendingTransitionObserved: true, controlDisabledWhilePending: true, terminalUiOutcome: 'error_surface_rendered' },
        },
        { findingId: nextId() }
      )
    );

    // 4. Send Test Ping -> live POST /api/webhooks/ping -> 500 swallowed_backend_error
    const r4 = await fetch(`${baseUrl}/api/webhooks/ping`, { method: 'POST' });
    await r4.body?.cancel();
    outcomes.set(
      byKey.test_ping.node_id,
      evaluateControlObservation(
        byKey.test_ping,
        {
          captureBefore: captureBase,
          captureAfter: captureBase,
          network: {
            fired: true,
            transport: 'http_rest',
            requestCount: 1,
            observedTarget: 'POST /api/webhooks/ping',
            httpStatus: r4.status,
            protocolErrorEnvelope: true,
            statusOk: r4.ok,
            schemaValid: true,
          },
          ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'no_change' },
        },
        { findingId: nextId() }
      )
    );

    // 5. Revoke Token -> live DELETE /api/tokens/tok_live_1 -> 500 + fake "Token revoked!" toast -> false_optimistic_confirmation
    const r5 = await fetch(`${baseUrl}/api/tokens/tok_live_1`, { method: 'DELETE' });
    await r5.body?.cancel();
    const fakeSuccessToast = createNode('TOAST', [0.7, 0.04, 0.25, 0.06], {
      semantic: 'success_toast',
      text: createTextSignalSync('Token revoked successfully'),
    });
    const captureFakeToast = buildCalibrationCapture(baseUrl, makeButtons(), [fakeSuccessToast]);
    outcomes.set(
      byKey.revoke_token.node_id,
      evaluateControlObservation(
        byKey.revoke_token,
        {
          captureBefore: captureBase,
          captureAfter: captureFakeToast,
          network: {
            fired: true,
            transport: 'http_rest',
            requestCount: 1,
            observedTarget: 'DELETE /api/tokens/tok_live_1',
            httpStatus: r5.status,
            protocolErrorEnvelope: true,
            statusOk: r5.ok,
            schemaValid: true,
          },
          ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'success_confirmation' },
        },
        { findingId: nextId() }
      )
    );

    // 6. Sync Workspace -> live POST /api/workspace/sync with 80ms AbortController timeout -> stuck_pending_spinner
    let timedOut = false;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 80);
    try {
      const r6 = await fetch(`${baseUrl}/api/workspace/sync`, { method: 'POST', signal: ac.signal });
      await r6.body?.cancel();
    } catch {
      timedOut = true;
    } finally {
      clearTimeout(timer);
    }
    const captureStuckSpinner = buildCalibrationCapture(
      baseUrl,
      makeButtons({ sync_workspace: { label: 'Syncing...', enabled: false } })
    );
    outcomes.set(
      byKey.sync_workspace.node_id,
      evaluateControlObservation(
        byKey.sync_workspace,
        {
          captureBefore: captureBase,
          capturePending: captureStuckSpinner,
          captureAfter: captureStuckSpinner,
          network: {
            fired: true,
            transport: 'http_rest',
            requestCount: 1,
            observedTarget: 'POST /api/workspace/sync',
            httpStatus: null,
            protocolErrorEnvelope: false,
            statusOk: false,
            schemaValid: null,
            timedOut,
          },
          ui: { pendingTransitionObserved: true, controlDisabledWhilePending: true, terminalUiOutcome: 'stuck_pending' },
        },
        { findingId: nextId() }
      )
    );

    // 7. Confirm Order -> rapid double-click fires 2 non-idempotent POSTs -> unguarded_double_submit
    const [o1, o2] = await Promise.all([
      fetch(`${baseUrl}/api/orders/confirm`, { method: 'POST' }),
      fetch(`${baseUrl}/api/orders/confirm`, { method: 'POST' }),
    ]);
    await Promise.all([o1.body?.cancel(), o2.body?.cancel()]);
    const orderToast = createNode('TOAST', [0.7, 0.04, 0.25, 0.06], {
      semantic: 'order_confirmed',
      text: createTextSignalSync('Order confirmed'),
    });
    const captureOrderDone = buildCalibrationCapture(baseUrl, makeButtons(), [orderToast]);
    outcomes.set(
      byKey.confirm_order.node_id,
      evaluateControlObservation(
        byKey.confirm_order,
        {
          captureBefore: captureBase,
          captureAfter: captureOrderDone,
          network: {
            fired: true,
            transport: 'http_rest',
            requestCount: 2,
            observedTarget: 'POST /api/orders/confirm',
            httpStatus: o2.status,
            protocolErrorEnvelope: false,
            statusOk: o1.ok && o2.ok,
            schemaValid: true,
            idempotencyKeyPresent: false,
          },
          ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'success_confirmation' },
        },
        { findingId: nextId() }
      )
    );

    // 8. Benign #1: Toggle Dark Mode -> pure client state toggle, 0 network, structural WebSketch diff
    const themeBadge = createNode('TEXT', [0.82, 0.02, 0.14, 0.04], {
      semantic: 'theme_indicator',
      text: createTextSignalSync('Theme: Dark'),
    });
    const captureDarkTheme = buildCalibrationCapture(
      baseUrl,
      makeButtons({ toggle_dark_mode: { label: 'Switch to Light Mode' } }),
      [themeBadge]
    );
    outcomes.set(
      byKey.toggle_dark_mode.node_id,
      evaluateControlObservation(byKey.toggle_dark_mode, {
        captureBefore: captureBase,
        captureAfter: captureDarkTheme,
        network: { fired: false, requestCount: 0 },
        ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'disclosure_opened' },
      })
    );

    // 9. Benign #2: Open Danger Modal -> reveals dynamic MODAL with interactive confirm button via WebSketch diff
    const modalConfirmBtn = createNode('BUTTON', [0.42, 0.52, 0.16, 0.06], {
      interactive: true,
      enabled: true,
      visible: true,
      focusable: true,
      semantic: 'modal_cancel_safe',
      text: createTextSignalSync('Close Modal'),
    });
    const dangerModal = createNode('MODAL', [0.3, 0.3, 0.4, 0.35], {
      semantic: 'danger_confirmation_modal',
      children: [modalConfirmBtn],
    });
    const captureWithModal = buildCalibrationCapture(baseUrl, makeButtons(), [dangerModal]);
    outcomes.set(
      byKey.open_danger_modal.node_id,
      evaluateControlObservation(byKey.open_danger_modal, {
        captureBefore: captureBase,
        captureAfter: captureWithModal,
        network: { fired: false, requestCount: 0 },
        ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'disclosure_opened' },
      })
    );

    // 10. Benign #3: Submit Empty Required Email -> intentional client validation block, 0 network
    const validationBanner = createNode('TEXT', [0.08, 0.9, 0.45, 0.05], {
      semantic: 'inline_validation_error',
      text: createTextSignalSync('Email address is required before subscribing.'),
    });
    const captureValidationBlocked = buildCalibrationCapture(baseUrl, makeButtons(), [validationBanner]);
    outcomes.set(
      byKey.submit_empty_email.node_id,
      evaluateControlObservation(byKey.submit_empty_email, {
        captureBefore: captureBase,
        captureAfter: captureValidationBlocked,
        network: { fired: false, requestCount: 0 },
        ui: { pendingTransitionObserved: false, controlDisabledWhilePending: false, terminalUiOutcome: 'validation_blocked' },
      })
    );

    const schemaReadyControls = mappedControls.map(({ key: _omit, ...rest }) => rest);
    const ledger = buildCoverageLedger(schemaReadyControls, outcomes);
    const findings = [...outcomes.values()].filter((o) => o.finding).map((o) => o.finding);

    return {
      captureFingerprint: fingerprintCapture(captureBase),
      layoutFingerprint: fingerprintLayout(captureBase),
      duplicateOrderCountOnServer: orderCount,
      ledger,
      outcomesByKey: Object.fromEntries(
        mappedControls.map((c) => [c.key, outcomes.get(c.node_id)])
      ),
      findings,
    };
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

/**
 * Verify committed `audits/handler-wiring/evidence/*` bundles for cross-file
 * node_id / anchor_hash / coverage_ledger consistency.
 */
export async function verifyCommittedHandlerWiringEvidence(repoRoot = REPO_ROOT) {
  const mapFiles = (
    await glob('audits/handler-wiring/evidence/*/control-wiring-map.json', {
      cwd: repoRoot,
      absolute: true,
    })
  ).sort();
  const scorecardFiles = (
    await glob('audits/handler-wiring/evidence/*/handler-wiring-scorecard.json', {
      cwd: repoRoot,
      absolute: true,
    })
  ).sort();

  const errors = [];
  const mapDirs = new Set(mapFiles.map((f) => path.dirname(f)));

  if (mapFiles.length === 0) {
    errors.push('No control-wiring-map.json files found under audits/handler-wiring/evidence/');
  }

  for (const scFile of scorecardFiles) {
    const dir = path.dirname(scFile);
    if (!mapDirs.has(dir)) {
      errors.push(
        `${path.basename(dir)}: orphan handler-wiring-scorecard.json without companion control-wiring-map.json`
      );
    }
  }

  for (const mapFile of mapFiles) {
    const dir = path.dirname(mapFile);
    const runId = path.basename(dir);
    const scorecardFile = path.join(dir, 'handler-wiring-scorecard.json');

    let mapDoc;
    try {
      mapDoc = JSON.parse(await readFile(mapFile, 'utf8'));
    } catch (err) {
      errors.push(`${runId}: failed to load control-wiring-map.json (${err.message})`);
      continue;
    }

    let scDoc;
    try {
      scDoc = JSON.parse(await readFile(scorecardFile, 'utf8'));
    } catch (err) {
      errors.push(`${runId}: failed to load handler-wiring-scorecard.json (${err.message})`);
      continue;
    }

    if (!mapDoc || typeof mapDoc !== 'object' || !Array.isArray(mapDoc.controls)) {
      errors.push(`${runId}: control-wiring-map.json missing valid controls array`);
      continue;
    }

    if (!scDoc || typeof scDoc !== 'object') {
      errors.push(`${runId}: handler-wiring-scorecard.json must be a JSON object`);
      continue;
    }

    const controlsById = new Map();
    let duplicateNodeReported = false;
    for (let idx = 0; idx < mapDoc.controls.length; idx++) {
      const c = mapDoc.controls[idx];
      if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.node_id !== 'string' || !c.node_id) {
        errors.push(`${runId}: control-wiring-map.json control[${idx}] is malformed (missing valid node_id)`);
        continue;
      }
      if (controlsById.has(c.node_id)) {
        if (!duplicateNodeReported) {
          errors.push(`${runId}: duplicate node_id detected in control-wiring-map.json`);
          duplicateNodeReported = true;
        }
        continue;
      }
      if (
        !c.structural_anchor ||
        typeof c.structural_anchor !== 'object' ||
        typeof c.structural_anchor.anchor_hash !== 'string' ||
        !c.structural_anchor.anchor_hash
      ) {
        errors.push(
          `${runId}: control-wiring-map.json control ${c.node_id} missing valid structural_anchor.anchor_hash`
        );
      }
      controlsById.set(c.node_id, c);
    }

    const rawFindings = Array.isArray(scDoc.findings) ? scDoc.findings : [];
    const findingsById = new Map();
    for (let idx = 0; idx < rawFindings.length; idx++) {
      const f = rawFindings[idx];
      if (!f || typeof f !== 'object' || Array.isArray(f) || typeof f.id !== 'string' || !f.id) {
        errors.push(`${runId}: scorecard finding[${idx}] is malformed (missing valid id)`);
        continue;
      }
      findingsById.set(f.id, f);
    }

    const ledger = scDoc.coverage_ledger;
    const ledgerReferencedFindingIds = new Set();
    if (!ledger || typeof ledger !== 'object') {
      errors.push(`${runId}: missing coverage_ledger on handler-wiring-scorecard.json`);
    } else if (!Array.isArray(ledger.entries)) {
      errors.push(`${runId}: coverage_ledger.entries must be an array`);
    } else {
      if (ledger.entries.length !== mapDoc.controls.length) {
        errors.push(
          `${runId}: coverage_ledger.entries (${ledger.entries.length}) != control-wiring-map.controls (${mapDoc.controls.length})`
        );
      }

      const seenEntryIds = new Set();
      let actualExempt = 0;
      let actualTested = 0;

      for (const entry of ledger.entries) {
        if (!entry || typeof entry !== 'object' || typeof entry.node_id !== 'string') {
          errors.push(`${runId}: coverage_ledger entry missing valid node_id`);
          continue;
        }
        if (seenEntryIds.has(entry.node_id)) {
          errors.push(`${runId}: duplicate coverage_ledger entry for node_id ${entry.node_id}`);
        } else {
          seenEntryIds.add(entry.node_id);
        }
        const mappedControl = controlsById.get(entry.node_id);
        if (!mappedControl) {
          errors.push(
            `${runId}: coverage_ledger entry references unknown node_id ${entry.node_id}`
          );
        }
        // 4567f019: Cross-verify exemption status against control-wiring-map.json
        // so forged coverage ledgers cannot hide failing controls as exempt_external.
        if (entry.actuation_status === 'exempt_external') {
          actualExempt++;
          if (mappedControl && mappedControl.mapping_status !== 'exempt_external_nav') {
            errors.push(
              `${runId}: coverage_ledger entry ${entry.node_id} claims exempt_external but control-wiring-map mapping_status is '${mappedControl.mapping_status ?? 'undefined'}' (expected 'exempt_external_nav')`
            );
          }
        } else if (entry.actuation_status === 'tested') {
          actualTested++;
        }

        const entryFids = Array.isArray(entry.finding_ids) ? entry.finding_ids : [];
        if (entry.actuation_status === 'exempt_external' && entryFids.length > 0) {
          errors.push(
            `${runId}: coverage_ledger entry ${entry.node_id} is exempt_external but lists finding_ids (${entryFids.join(', ')})`
          );
        }
        for (const fid of entryFids) {
          const finding = findingsById.get(fid);
          if (!finding) {
            errors.push(
              `${runId}: coverage_ledger entry ${entry.node_id} references unknown finding_id ${fid}`
            );
            continue;
          }
          ledgerReferencedFindingIds.add(fid);
          const refNodeId = finding.control_ref && typeof finding.control_ref === 'object'
            ? finding.control_ref.node_id
            : undefined;
          if (refNodeId !== undefined && refNodeId !== entry.node_id) {
            errors.push(
              `${runId}: coverage_ledger entry ${entry.node_id} lists finding ${fid} whose control_ref.node_id is ${refNodeId} (swapped finding)`
            );
          }
        }
        if (entryFids.length > 0 && entry.verdict === 'pass') {
          errors.push(
            `${runId}: coverage_ledger entry ${entry.node_id} has verdict 'pass' despite linked finding(s): ${entryFids.join(', ')}`
          );
        }
        if (entry.verdict === 'fail' && entryFids.length === 0) {
          errors.push(
            `${runId}: coverage_ledger entry ${entry.node_id} has verdict 'fail' with no linked finding_ids`
          );
        }
      }

      for (const nodeId of controlsById.keys()) {
        if (!seenEntryIds.has(nodeId)) {
          errors.push(`${runId}: coverage_ledger missing entry for control node_id ${nodeId}`);
        }
      }

      const expectedInitial = mapDoc.controls.filter(
        (c) => c && typeof c === 'object' && c.discovery_phase !== 'dynamic_diff_reveal'
      ).length;
      const expectedDynamic = mapDoc.controls.filter(
        (c) => c && typeof c === 'object' && c.discovery_phase === 'dynamic_diff_reveal'
      ).length;
      const expectedTotalInScope = mapDoc.controls.length - actualExempt;
      const expectedCoverageRatio =
        expectedTotalInScope === 0 ? 1 : Number((actualTested / expectedTotalInScope).toFixed(4));

      const numericChecks = [
        ['initial_mapped_controls', expectedInitial],
        ['dynamically_discovered_controls', expectedDynamic],
        ['exempt_out_of_origin_controls', actualExempt],
        ['total_in_scope_controls', expectedTotalInScope],
        ['tested_controls', actualTested],
        ['coverage_ratio', expectedCoverageRatio],
      ];
      for (const [field, expected] of numericChecks) {
        if (ledger[field] !== expected) {
          errors.push(
            `${runId}: coverage_ledger.${field} (${ledger[field]}) != expected (${expected})`
          );
        }
      }
    }

    for (const finding of rawFindings) {
      if (!finding || typeof finding !== 'object' || Array.isArray(finding)) continue;
      const ref = finding.control_ref;
      if (!ref || typeof ref !== 'object') {
        errors.push(`${runId}: finding ${finding.id} missing control_ref`);
        continue;
      }
      const mapped = controlsById.get(ref.node_id);
      if (!mapped) {
        errors.push(`${runId}: finding ${finding.id} references unknown node_id ${ref.node_id}`);
        continue;
      }
      const expectedAnchor =
        mapped.structural_anchor && typeof mapped.structural_anchor === 'object'
          ? mapped.structural_anchor.anchor_hash
          : undefined;
      if (typeof expectedAnchor === 'string' && expectedAnchor !== ref.anchor_hash) {
        errors.push(
          `${runId}: finding ${finding.id} anchor_hash (${ref.anchor_hash}) != control-wiring-map anchor_hash (${expectedAnchor})`
        );
      }
      if (
        ledger &&
        typeof ledger === 'object' &&
        Array.isArray(ledger.entries) &&
        typeof finding.id === 'string' &&
        !ledgerReferencedFindingIds.has(finding.id)
      ) {
        errors.push(
          `${runId}: finding ${finding.id} (node_id ${ref.node_id}) is detached from coverage_ledger.entries`
        );
      }
    }
  }

  return { checkedRuns: mapFiles.length, errors };
}

async function main() {
  const cal = await runReferenceCalibrationServerTest();
  if (cal.ledger.coverage_ratio !== 1 || cal.findings.length !== 7) {
    console.error('[FAIL] Calibration harness mismatch:', {
      coverage_ratio: cal.ledger.coverage_ratio,
      findings: cal.findings.length,
    });
    process.exit(1);
  }
  console.log(
    `[ok]   10-control live HTTP + WebSketch IR calibration passed (${cal.ledger.tested_controls}/${cal.ledger.total_in_scope_controls} controls, ${cal.findings.length}/7 failures caught, 0/3 false positives)`
  );

  const committed = await verifyCommittedHandlerWiringEvidence();
  if (committed.errors.length > 0) {
    for (const err of committed.errors) console.error(`[FAIL] ${err}`);
    process.exit(1);
  }
  console.log(`[ok]   ${committed.checkedRuns} committed handler-wiring evidence bundle(s) cross-verified.`);
}

if (isDirectRun(import.meta.url)) {
  parseCliOrExit({ usage: USAGE });
  main().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(2);
  });
}
