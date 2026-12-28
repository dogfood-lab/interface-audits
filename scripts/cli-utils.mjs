/**
 * cli-utils.mjs
 *
 * Shared CLI helpers for scripts in `scripts/`:
 *   - Symlink-safe direct-execution detection (`isDirectRun`)
 *   - Strict CLI flag parsing with `--help` support (`parseCliArgs` / `parseCliOrExit`)
 *
 * Uses only built-in Node 20+ APIs (`node:fs`, `node:path`, `node:url`, `node:util`).
 */

import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

function canonicalPath(filePath) {
  const resolved = path.resolve(filePath);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/**
 * Returns true when `importMetaUrl` is the script directly executed by Node,
 * even when invoked through a symlinked repository directory or binary shim.
 */
export function isDirectRun(importMetaUrl, argv1 = process.argv[1]) {
  if (!argv1 || typeof argv1 !== 'string') return false;
  const modulePath = fileURLToPath(importMetaUrl);
  return canonicalPath(argv1) === canonicalPath(modulePath);
}

/**
 * Strictly parse CLI arguments using Node's `util.parseArgs`.
 * Always registers `--help` / `-h`. Rejects unknown flags and (by default)
 * unexpected positional arguments with `exitCode: 2`.
 */
export function parseCliArgs({
  argv = process.argv.slice(2),
  options = {},
  allowPositionals = false,
  usage = '',
} = {}) {
  const mergedOptions = {
    ...options,
    help: {
      type: 'boolean',
      short: 'h',
      default: false,
    },
  };

  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: mergedOptions,
      strict: true,
      allowPositionals,
    });
  } catch (err) {
    return {
      ok: false,
      exitCode: 2,
      error: err instanceof Error ? err.message : String(err),
      usage,
    };
  }

  if (!allowPositionals && parsed.positionals.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      error: `Unexpected positional argument(s): ${parsed.positionals.join(' ')}`,
      usage,
    };
  }

  return {
    ok: true,
    help: Boolean(parsed.values.help),
    values: parsed.values,
    positionals: parsed.positionals,
    usage,
  };
}

/**
 * Parse CLI arguments or exit immediately:
 *   - `--help` / `-h` prints usage to stdout and exits 0.
 *   - Invalid/unknown flags print an error + usage hint to stderr and exit 2.
 */
export function parseCliOrExit(config) {
  const result = parseCliArgs(config);
  if (!result.ok) {
    console.error(`Error: ${result.error}`);
    if (result.usage) {
      console.error(`\n${result.usage}`);
    }
    process.exit(result.exitCode);
  }
  if (result.help) {
    if (result.usage) {
      console.log(result.usage);
    }
    process.exit(0);
  }
  return result;
}
