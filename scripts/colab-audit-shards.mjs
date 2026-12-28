#!/usr/bin/env node
/**
 * colab-audit-shards.mjs
 *
 * Optional Google Colab Compute Unit (T4-first) horizontal shard planner and
 * batch runner for scaling interface-audits over large multi-route WebSketchCapture
 * portfolios via @mcptoolshop/colab-compute.
 *
 * SAFETY DEFAULT: Runs strictly in `$0.00` offline `--plan` mode unless
 * `--execute` AND an explicit `--max-cu <number>` budget cap are passed.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glob } from 'glob';
import { isDirectRun, parseCliOrExit } from './cli-utils.mjs';
import {
  COLAB_CARDS,
  ColabSessionManager,
  DEFAULT_CARD,
  computeSafeWorkerCap,
  isValidCard,
  resolveCardShape,
  runShardedOllamaBatch,
  scrubColabSecrets,
  validateModelName,
} from '@mcptoolshop/colab-compute';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_AUDIT_MODEL = 'qwen2.5:14b';
export const EST_SECONDS_PER_CONTROL = 1.8;

const CLI_USAGE = `Usage: node scripts/colab-audit-shards.mjs [options]

Options:
  --plan               Generate a $0.00 offline shard plan (default)
  --execute            Execute sharded batch on Google Colab (requires --max-cu)
  --card <card>        Colab card tier (default: ${DEFAULT_CARD}; e.g. ${Object.keys(COLAB_CARDS).join(', ')})
  --workers <n>        Positive integer worker count (default: 2)
  --max-cu <cap>       Hard Compute Unit budget ceiling required for --execute
  --model <name>       Ollama model name (default: ${DEFAULT_AUDIT_MODEL})
  -h, --help           Show this help message and exit 0`;

/**
 * Deterministically partition control-wiring-map entries across `workerCount`
 * balanced T4 shards (LPT / round-robin by control count) at $0.00 spend.
 */
export function buildAuditShardPlan(maps, options = {}) {
  const card = options.card ?? DEFAULT_CARD; // 'T4'
  if (!isValidCard(card)) {
    throw new Error(`Invalid Colab GPU card "${card}". Expected one of: ${Object.keys(COLAB_CARDS).join(', ')}`);
  }
  const model = options.model ?? DEFAULT_AUDIT_MODEL;
  validateModelName(model);

  const requestedWorkers = options.workers === undefined ? 2 : options.workers;
  if (
    typeof requestedWorkers !== 'number' ||
    !Number.isInteger(requestedWorkers) ||
    requestedWorkers < 1
  ) {
    throw new Error(`Invalid --workers value "${options.workers}". Expected a positive integer.`);
  }
  const maxSafeWorkers = computeSafeWorkerCap(requestedWorkers, [card]);
  const workerCount = Math.max(1, Math.min(requestedWorkers, maxSafeWorkers));
  const cardSpec = COLAB_CARDS[card];
  const cardShape = resolveCardShape(card);

  const items = [];
  for (const m of maps) {
    const controls = Array.isArray(m.controls) ? m.controls : [];
    items.push({
      id: m.mapId ?? m.target_url,
      targetUrl: m.target_url,
      controlCount: controls.length,
      captureFingerprint: m.websketch_capture_fingerprint,
      layoutFingerprint: m.websketch_layout_fingerprint,
    });
  }

  // Sort descending by controlCount for balanced greedy bin packing across T4 shards
  const sorted = [...items].sort(
    (a, b) => b.controlCount - a.controlCount || String(a.id).localeCompare(String(b.id))
  );
  const shards = Array.from({ length: workerCount }, (_, idx) => ({
    shardIndex: idx,
    sessionName: `ia-hw-shard-${idx + 1}`,
    totalControls: 0,
    targets: [],
  }));

  for (const item of sorted) {
    shards.sort((a, b) => a.totalControls - b.totalControls || a.shardIndex - b.shardIndex);
    shards[0].targets.push(item);
    shards[0].totalControls += item.controlCount;
  }
  shards.sort((a, b) => a.shardIndex - b.shardIndex);

  const totalControls = items.reduce((acc, it) => acc + it.controlCount, 0);
  const maxShardControls = shards.reduce((acc, s) => Math.max(acc, s.totalControls), 0);
  const estWallHours = (maxShardControls * EST_SECONDS_PER_CONTROL) / 3600;
  const rateCuPerHr = cardSpec?.minRateCuPerHr;
  if (typeof rateCuPerHr !== 'number' || !Number.isFinite(rateCuPerHr) || rateCuPerHr <= 0) {
    throw new Error(`Missing or invalid minRateCuPerHr for Colab GPU card "${card}".`);
  }
  const estTotalCu = Number((estWallHours * workerCount * rateCuPerHr).toFixed(4));

  return {
    mode: 'plan_only_zero_spend',
    card,
    cardShape,
    model,
    workerCount,
    totalTargets: items.length,
    totalControls,
    estimatedWallSeconds: Math.ceil(maxShardControls * EST_SECONDS_PER_CONTROL),
    estimatedComputeUnits: estTotalCu,
    shards,
  };
}

export async function discoverRepoWiringMaps(repoRoot = REPO_ROOT) {
  const files = await glob('audits/handler-wiring/evidence/*/control-wiring-map.json', {
    cwd: repoRoot,
    absolute: true,
  });
  const maps = [];
  for (const f of files.sort()) {
    const raw = JSON.parse(await readFile(f, 'utf8'));
    maps.push({
      ...raw,
      mapId: path.basename(path.dirname(f)),
    });
  }
  return maps;
}

export async function executeColabAuditBatch(maps, options = {}) {
  const maxCu = Number(options.maxCu);
  if (!Number.isFinite(maxCu) || maxCu <= 0) {
    throw new Error('Refusing paid Colab execution without explicit positive --max-cu <cap>.');
  }
  const plan = buildAuditShardPlan(maps, options);
  if (plan.estimatedComputeUnits > maxCu) {
    throw new Error(
      `Estimated Colab spend (${plan.estimatedComputeUnits} CU) exceeds --max-cu cap (${maxCu} CU).`
    );
  }

  const manager =
    options.manager ??
    new ColabSessionManager({
      capCu: maxCu,
      stopOnExit: true,
      ...(options.executor ? { executor: options.executor } : {}),
    });

  const items = maps.map((m) => ({
    id: m.mapId ?? m.target_url,
    payload: {
      kind: 'generate',
      request: {
        model: plan.model,
        prompt:
          `Evaluate Handler-Wiring (HW) control map for ${m.target_url} ` +
          `(${(m.controls || []).length} controls, layout=${m.websketch_layout_fingerprint}). ` +
          `Summarize unmapped_suspect or destructive controls requiring Pass-B fault review.`,
      },
    },
  }));

  const batchResult = await runShardedOllamaBatch(manager, items, {
    cardChain: [plan.card],
    maxWorkers: plan.workerCount,
    shape: plan.cardShape,
    sessionPrefix: 'ia-hw-shard',
    warmupModel: plan.model,
  });

  return {
    plan,
    summary: JSON.parse(scrubColabSecrets(JSON.stringify(batchResult))),
  };
}

async function cli(argv = process.argv.slice(2)) {
  const { values } = parseCliOrExit({
    argv,
    usage: CLI_USAGE,
    options: {
      plan: { type: 'boolean', default: false },
      execute: { type: 'boolean', default: false },
      card: { type: 'string' },
      workers: { type: 'string' },
      'max-cu': { type: 'string' },
      model: { type: 'string' },
    },
  });

  if (values.plan && values.execute) {
    console.error('Error: Cannot combine --plan and --execute.');
    console.error(`\n${CLI_USAGE}`);
    process.exit(2);
  }

  let workers = 2;
  if (values.workers !== undefined) {
    const trimmed = values.workers.trim();
    if (!/^\d+$/.test(trimmed)) {
      console.error(`Error: Invalid --workers value "${values.workers}". Expected a positive integer.`);
      console.error(`\n${CLI_USAGE}`);
      process.exit(2);
    }
    workers = Number(trimmed);
    if (!Number.isSafeInteger(workers) || workers < 1) {
      console.error(`Error: Invalid --workers value "${values.workers}". Expected a positive integer.`);
      console.error(`\n${CLI_USAGE}`);
      process.exit(2);
    }
  }

  let maxCu = NaN;
  if (values['max-cu'] !== undefined) {
    const trimmed = values['max-cu'].trim();
    if (!trimmed || !Number.isFinite(Number(trimmed))) {
      console.error(`Error: Invalid --max-cu value "${values['max-cu']}". Expected a positive number.`);
      console.error(`\n${CLI_USAGE}`);
      process.exit(2);
    }
    maxCu = Number(trimmed);
    if (maxCu <= 0) {
      console.error(`Error: Invalid --max-cu value "${values['max-cu']}". Expected a positive number.`);
      console.error(`\n${CLI_USAGE}`);
      process.exit(2);
    }
  }

  const maps = await discoverRepoWiringMaps();
  const baseOptions = {
    card: values.card ?? DEFAULT_CARD,
    workers,
    ...(values.model !== undefined ? { model: values.model } : {}),
  };

  if (!values.execute) {
    const plan = buildAuditShardPlan(maps, baseOptions);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const res = await executeColabAuditBatch(maps, { ...baseOptions, maxCu });
  console.log(JSON.stringify(res, null, 2));
}

if (isDirectRun(import.meta.url)) {
  cli().catch((err) => {
    console.error(scrubColabSecrets(err instanceof Error ? err.message : String(err)));
    process.exit(1);
  });
}
