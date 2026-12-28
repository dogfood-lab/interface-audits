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

  const requestedWorkers = options.workers ?? 2;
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
  const approxRateCuPerHour = cardSpec?.approxCuPerHour ?? 1.96;
  const estTotalCu = Number((estWallHours * workerCount * approxRateCuPerHour).toFixed(4));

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

  const tasks = maps.map((m) => ({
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

  const manager = new ColabSessionManager({
    executor: options.executor,
    capCu: maxCu,
    maxRateCuPerHr: maxCu,
  });

  const batchResult = await runShardedOllamaBatch(manager, tasks, {
    sessionPrefix: 'ia-hw-shard',
    maxWorkers: plan.workerCount,
    cardChain: [plan.card],
    shape: plan.cardShape,
    warmupModel: plan.model,
  });

  return {
    plan,
    summary: JSON.parse(scrubColabSecrets(JSON.stringify(batchResult))),
  };
}

async function cli() {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const workersIdx = args.indexOf('--workers');
  const workers = workersIdx !== -1 ? Number.parseInt(args[workersIdx + 1], 10) : 2;
  const cardIdx = args.indexOf('--card');
  const card = cardIdx !== -1 ? args[cardIdx + 1] : DEFAULT_CARD;
  const maxCuIdx = args.indexOf('--max-cu');
  const maxCu = maxCuIdx !== -1 ? Number.parseFloat(args[maxCuIdx + 1]) : NaN;

  const maps = await discoverRepoWiringMaps();
  if (!execute) {
    const plan = buildAuditShardPlan(maps, { card, workers });
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const res = await executeColabAuditBatch(maps, { card, workers, maxCu });
  console.log(JSON.stringify(res, null, 2));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  cli().catch((err) => {
    console.error(scrubColabSecrets(err instanceof Error ? err.message : String(err)));
    process.exit(1);
  });
}
