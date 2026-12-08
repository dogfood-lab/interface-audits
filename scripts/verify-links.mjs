#!/usr/bin/env node
/**
 * verify-links.mjs
 *
 * Verifies that every relative markdown link in every *.md file in the repo
 * resolves to an existing file. Skips:
 *   - External links (http/https/mailto/tel/anchor-only)
 *   - Links inside fenced code blocks (```...```)
 *   - Links inside inline code spans (`...`)
 *
 * Exits 0 if all relative links resolve. Exits 1 if any are broken.
 *
 * Run: `node scripts/verify-links.mjs`  or  `npm run verify:links`
 */

import { readFile, stat } from 'node:fs/promises';
import { glob } from 'glob';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const MD_GLOB = '**/*.md';
const IGNORE = [
  'node_modules/**',
  'site/node_modules/**',
  'site/dist/**',
  'site/.astro/**',
  // Starlight handbook content uses URL-style links (e.g. `../architecture/`)
  // that resolve via Astro routing, not filesystem. `npm run build` is the
  // validator for those — broken Starlight links fail the build.
  'site/src/content/docs/**',
  '.git/**',
];

export function isExternal(href) {
  if (typeof href !== 'string') return false;
  return /^([a-z][a-z0-9+.-]*:)?\/\//i.test(href) || /^(mailto|tel):/i.test(href);
}

export function isAnchor(href) {
  return typeof href === 'string' && href.startsWith('#');
}

export function stripAnchor(href) {
  if (typeof href !== 'string') return '';
  const i = href.indexOf('#');
  return i === -1 ? href : href.slice(0, i);
}

function blankPreservingNewlines(line) {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    out += ch === '\r' ? '\r' : ' ';
  }
  return out;
}

function stripInlineCodeLine(line) {
  if (!line.includes('`')) return line;

  const runs = [];
  const byLen = new Map();
  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      const start = i;
      while (i < line.length && line[i] === '`') i++;
      const len = i - start;
      const idx = runs.length;
      runs.push({ start, len });
      let list = byLen.get(len);
      if (!list) {
        list = [];
        byLen.set(len, list);
      }
      list.push(idx);
    } else {
      i++;
    }
  }

  if (runs.length < 2) return line;

  const chars = line.split('');
  const cursors = new Map();
  let r = 0;
  while (r < runs.length) {
    const { start, len } = runs[r];
    const list = byLen.get(len);
    let c = cursors.get(len) ?? 0;
    while (c < list.length && list[c] <= r) c++;
    cursors.set(len, c);
    if (c < list.length) {
      const closeRunIdx = list[c];
      const end = runs[closeRunIdx].start + runs[closeRunIdx].len;
      for (let k = start; k < end; k++) {
        if (chars[k] !== '\r') chars[k] = ' ';
      }
      cursors.set(len, c + 1);
      r = closeRunIdx + 1;
    } else {
      r++;
    }
  }
  return chars.join('');
}

function parseFenceOpen(line) {
  let i = 0;
  while (i < 3 && i < line.length && line[i] === ' ') i++;
  if (i >= line.length) return null;
  const ch = line[i];
  if (ch !== '`' && ch !== '~') return null;
  let len = 0;
  while (i + len < line.length && line[i + len] === ch) len++;
  if (len < 3) return null;
  const rest = line.slice(i + len);
  if (ch === '`' && rest.includes('`')) return null;
  return { ch, len };
}

function isFenceClose(line, fence) {
  let i = 0;
  while (i < 3 && i < line.length && line[i] === ' ') i++;
  if (i >= line.length || line[i] !== fence.ch) return false;
  let len = 0;
  while (i + len < line.length && line[i + len] === fence.ch) len++;
  if (len < fence.len) return false;
  for (let j = i + len; j < line.length; j++) {
    const c = line[j];
    if (c !== ' ' && c !== '\t' && c !== '\r') return false;
  }
  return true;
}

export function stripCode(content) {
  if (typeof content !== 'string') return '';
  const lines = content.split('\n');
  let activeFence = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (activeFence) {
      lines[idx] = blankPreservingNewlines(line);
      if (isFenceClose(line, activeFence)) {
        activeFence = null;
      }
    } else {
      const open = parseFenceOpen(line);
      if (open) {
        activeFence = open;
        lines[idx] = blankPreservingNewlines(line);
      } else {
        lines[idx] = stripInlineCodeLine(line);
      }
    }
  }

  return lines.join('\n');
}

export function extractLinks(raw) {
  const content = stripCode(raw);
  const links = [];
  let searchFrom = 0;

  while (searchFrom < content.length) {
    const mid = content.indexOf('](', searchFrom);
    if (mid === -1) break;

    // Walk backward from `mid` to find matching `[` without crossing `]` or `[`
    let openBracket = -1;
    for (let i = mid - 1; i >= 0; i--) {
      const ch = content[i];
      if (ch === ']') break;
      if (ch === '[') {
        openBracket = i;
        break;
      }
    }

    if (openBracket === -1) {
      searchFrom = mid + 2;
      continue;
    }

    const hrefStart = mid + 2;
    if (hrefStart >= content.length) break;

    // Href cannot start with whitespace or `)`
    const first = content[hrefStart];
    if (first === ')' || first === ' ' || first === '\t' || first === '\r' || first === '\n') {
      searchFrom = mid + 2;
      continue;
    }

    let pos = hrefStart;
    while (pos < content.length) {
      const ch = content[pos];
      if (ch === ')' || ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') break;
      pos++;
    }

    if (pos >= content.length) {
      searchFrom = mid + 2;
      continue;
    }

    const href = content.slice(hrefStart, pos);
    let validClose = false;
    let endPos = pos;

    if (content[pos] === ')') {
      validClose = true;
      endPos = pos + 1;
    } else {
      // Optional title: \s+"[^"]*"
      let ws = pos;
      while (ws < content.length && (content[ws] === ' ' || content[ws] === '\t' || content[ws] === '\r' || content[ws] === '\n')) {
        ws++;
      }
      if (ws > pos && ws < content.length && content[ws] === '"') {
        const closeQuote = content.indexOf('"', ws + 1);
        if (closeQuote !== -1 && closeQuote + 1 < content.length && content[closeQuote + 1] === ')') {
          validClose = true;
          endPos = closeQuote + 2;
        }
      }
    }

    if (!validClose) {
      searchFrom = mid + 2;
      continue;
    }

    const isImage = openBracket > 0 && content[openBracket - 1] === '!';
    const text = content.slice(openBracket + 1, mid);
    links.push({ isImage, text, href });
    searchFrom = endPos;
  }

  return links;
}

async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function main() {
  const files = await glob(MD_GLOB, { cwd: REPO_ROOT, absolute: true, ignore: IGNORE });
  if (files.length === 0) {
    console.error('No markdown files found.');
    process.exit(1);
  }

  let broken = 0;
  let checked = 0;
  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file);
    const raw = await readFile(file, 'utf8');
    const dir = path.dirname(file);

    for (const { href } of extractLinks(raw)) {
      if (isExternal(href) || isAnchor(href)) continue;

      const targetRel = stripAnchor(href);
      if (!targetRel) continue;

      checked++;
      const target = path.resolve(dir, targetRel);
      // eslint-disable-next-line no-await-in-loop
      const exists = await pathExists(target);
      if (!exists) {
        broken++;
        console.error(`[BROKEN] ${rel} -> ${href}`);
      }
    }
  }

  if (broken > 0) {
    console.error(`\n${broken} broken link(s) of ${checked} relative link(s) across ${files.length} markdown file(s).`);
    process.exit(1);
  }
  console.log(`All ${checked} relative link(s) resolve across ${files.length} markdown file(s).`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(2);
  });
}
