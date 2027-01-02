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

import { readFile, realpath, stat } from 'node:fs/promises';
import { glob } from 'glob';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDirectRun, parseCliOrExit } from './cli-utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const USAGE = [
  'Usage: node scripts/verify-links.mjs [options]',
  '',
  'Verifies that every relative and repo-root markdown link in every *.md file',
  'in the repository resolves to an existing file.',
  '',
  'Options:',
  '  -h, --help           Show this help message',
].join('\n');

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
  const hashIdx = href.indexOf('#');
  const queryIdx = href.indexOf('?');
  let cut = -1;
  if (hashIdx !== -1 && queryIdx !== -1) {
    cut = Math.min(hashIdx, queryIdx);
  } else if (hashIdx !== -1) {
    cut = hashIdx;
  } else if (queryIdx !== -1) {
    cut = queryIdx;
  }
  return cut === -1 ? href : href.slice(0, cut);
}

export function isPathInsideRoot(targetPath, rootDir = REPO_ROOT) {
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(targetPath);
  const normRoot = process.platform === 'win32' ? absRoot.toLowerCase() : absRoot;
  const normTarget = process.platform === 'win32' ? absTarget.toLowerCase() : absTarget;
  const rel = path.relative(normRoot, normTarget);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !rel.startsWith('../');
}

export function resolveLinkTarget(filePath, href, repoRoot = REPO_ROOT) {
  const rawRel = stripAnchor(href);
  if (!rawRel) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rawRel);
  } catch {
    decoded = rawRel;
  }
  const absRoot = path.resolve(repoRoot);
  if (/^[A-Za-z]:[/\\]/.test(decoded) || decoded.startsWith('\\\\')) {
    return path.resolve(decoded);
  }
  if (decoded.startsWith('/')) {
    return path.resolve(absRoot, decoded.replace(/^\/+/, ''));
  }
  return path.resolve(path.dirname(filePath), decoded);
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

function isEscaped(str, index) {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function skipOptionalWhitespace(content, start) {
  let p = start;
  let sawNewline = false;
  while (p < content.length) {
    const ch = content[p];
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      p++;
    } else if (ch === '\n' && !sawNewline) {
      sawNewline = true;
      p++;
    } else {
      break;
    }
  }
  return p;
}

function parseInlineDestination(content, start) {
  let p = skipOptionalWhitespace(content, start);
  if (p >= content.length || content[p] === ')') return null;

  let href = '';
  if (content[p] === '<') {
    const destStart = p + 1;
    p = destStart;
    while (p < content.length) {
      const ch = content[p];
      if (ch === '\\' && p + 1 < content.length) {
        p += 2;
        continue;
      }
      if (ch === '>') break;
      if (ch === '<' || ch === '\n' || ch === '\r') return null;
      p++;
    }
    if (p >= content.length || content[p] !== '>') return null;
    href = content.slice(destStart, p);
    p++; // consume '>'
  } else {
    const destStart = p;
    let parenDepth = 0;
    while (p < content.length) {
      const ch = content[p];
      if (ch === '\\' && p + 1 < content.length) {
        p += 2;
        continue;
      }
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') break;
      if (ch === '(') {
        parenDepth++;
        if (parenDepth > 32) return null;
        p++;
        continue;
      }
      if (ch === ')') {
        if (parenDepth === 0) break;
        parenDepth--;
        p++;
        continue;
      }
      p++;
    }
    if (p === destStart || parenDepth !== 0) return null;
    href = content.slice(destStart, p);
  }

  const afterDest = p;
  p = skipOptionalWhitespace(content, afterDest);
  if (p < content.length && content[p] === ')') {
    return { href, endPos: p + 1 };
  }

  // Optional title: "..." | '...' | (...)
  if (p > afterDest && p < content.length && (content[p] === '"' || content[p] === "'" || content[p] === '(')) {
    const closeChar = content[p] === '(' ? ')' : content[p];
    p++;
    while (p < content.length) {
      const ch = content[p];
      if (ch === '\\' && p + 1 < content.length) {
        p += 2;
        continue;
      }
      if (ch === closeChar) break;
      if (ch === '\n' && p + 1 < content.length && content[p + 1] === '\n') return null;
      p++;
    }
    if (p >= content.length || content[p] !== closeChar) return null;
    p = skipOptionalWhitespace(content, p + 1);
    if (p < content.length && content[p] === ')') {
      return { href, endPos: p + 1 };
    }
  }

  return null;
}

export function extractLinks(raw) {
  const content = stripCode(raw);
  const links = [];
  const lastCloseParen = content.lastIndexOf(')');

  if (lastCloseParen !== -1) {
    const bracketStack = [];
    for (let i = 0; i < content.length; i++) {
      const ch = content[i];
      if (ch === '\\' && i + 1 < content.length) {
        i++;
        continue;
      }
      if (ch === '[') {
        bracketStack.push(i);
        continue;
      }
      if (ch === ']') {
        if (bracketStack.length === 0) continue;
        const openBracket = bracketStack.pop();
        if (i + 1 < content.length && content[i + 1] === '(' && i + 2 <= lastCloseParen) {
          const parsed = parseInlineDestination(content, i + 2);
          if (parsed) {
            const isImage =
              openBracket > 0 &&
              content[openBracket - 1] === '!' &&
              !isEscaped(content, openBracket - 1);
            const text = content.slice(openBracket + 1, i);
            links.push({ isImage, text, href: parsed.href });
            i = parsed.endPos - 1;
          }
        }
      }
    }
  }

  // Reference-style link definitions: [label]: destination "optional title"
  const refDefRe = /^ {0,3}\[([^\]\n]+)\]:[ \t]*(?:<([^<>\r\n]+)>|([^\s<>]+))(?=[ \t]*(?:$|\r|["'(]))/;
  for (const line of content.split('\n')) {
    const match = line.match(refDefRe);
    if (!match) continue;
    const label = match[1].trim();
    const href = match[2] ?? match[3];
    if (!label || !href || label.includes('[')) continue;
    links.push({ isImage: false, text: label, href });
  }

  return links;
}

const READ_CONCURRENCY = 16;

async function pathExistsInsideRoot(targetPath, realRoot, existsCache) {
  const cacheKey = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
  let pending = existsCache.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      try {
        await stat(targetPath);
        const realTarget = await realpath(targetPath);
        return isPathInsideRoot(realTarget, realRoot);
      } catch {
        return false;
      }
    })();
    existsCache.set(cacheKey, pending);
  }
  return pending;
}

export async function main(repoRoot = REPO_ROOT) {
  const absRoot = path.resolve(repoRoot);
  let realRoot = absRoot;
  try {
    realRoot = await realpath(absRoot);
  } catch {
    realRoot = absRoot;
  }

  const files = (await glob(MD_GLOB, { cwd: absRoot, absolute: true, ignore: IGNORE })).sort();
  if (files.length === 0) {
    console.error('No markdown files found.');
    process.exit(1);
  }

  // 541ab47a + ded74f92: Read markdown files concurrently and deduplicate stat+realpath
  // containment checks across shared link targets while preserving deterministic order.
  const existsCache = new Map();
  const perFileResults = new Array(files.length);
  let nextIdx = 0;
  const workerCount = Math.min(READ_CONCURRENCY, files.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= files.length) return;
        const file = files[idx];
        const rel = path.relative(absRoot, file);
        const raw = await readFile(file, 'utf8');
        const extracted = extractLinks(raw);

        const linkChecks = [];
        for (const { href } of extracted) {
          if (isExternal(href) || isAnchor(href)) continue;
          const target = resolveLinkTarget(file, href, absRoot);
          if (!target) continue;
          linkChecks.push({ href, target });
        }

        const outcomes = await Promise.all(
          linkChecks.map(async ({ href, target }) => {
            if (!isPathInsideRoot(target, absRoot)) {
              return { href, ok: false, escaped: true };
            }
            const ok = await pathExistsInsideRoot(target, realRoot, existsCache);
            return { href, ok, escaped: false };
          })
        );

        perFileResults[idx] = { rel, outcomes };
      }
    })
  );

  let broken = 0;
  let checked = 0;
  for (const { rel, outcomes } of perFileResults) {
    for (const { href, ok, escaped } of outcomes) {
      checked++;
      if (!ok) {
        broken++;
        const suffix = escaped ? ' (escapes repository root)' : '';
        console.error(`[BROKEN] ${rel} -> ${href}${suffix}`);
      }
    }
  }

  if (broken > 0) {
    console.error(`\n${broken} broken link(s) of ${checked} relative link(s) across ${files.length} markdown file(s).`);
    process.exit(1);
  }
  console.log(`All ${checked} relative link(s) resolve across ${files.length} markdown file(s).`);
}

if (isDirectRun(import.meta.url)) {
  parseCliOrExit({ usage: USAGE });
  main().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(2);
  });
}
