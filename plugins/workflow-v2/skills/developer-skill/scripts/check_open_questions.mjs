#!/usr/bin/env node
/**
 * check_open_questions.mjs — Block developer phase 3 if unresolved [BLOCKER] markers exist.
 *
 * Usage:
 *   node check_open_questions.mjs [--ticket FE-1234]
 *
 * Scans context.md and plan.md for [BLOCKER] markers (case-insensitive) that
 * indicate open questions which must be answered before the developer can proceed.
 *
 * Sectioning (context.md, written by fill_context.mjs):
 *   Open questions are rendered in three buckets. Only markers inside
 *   "Outstanding blockers" matter — that's where unanswered blockers go.
 *   Markers inside "Resolved this session" are historical (they show the
 *   answer the user picked at planner phase 1) and must NOT trip this check.
 *
 * For context.md, we scan only between the "### Outstanding blockers" header
 * and the next "###" or "---" boundary. For plan.md, we scan the whole file
 * (plans don't have buckets; a [BLOCKER] in a plan is a blocker, period).
 *
 * Backward compatibility: if context.md does NOT contain "### Outstanding
 * blockers" (e.g. it was written by the legacy fill_context.mjs), fall back
 * to scanning the whole file — same behavior as before this change.
 *
 * Exit codes:
 *   0 — clean, no blockers found
 *   1 — blockers found; prints them with file:line refs and the user-facing message
 */

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import {
  findRepoRoot,
  resolveTicket,
  runMain,
  workspacePath,
} from "../../_workflow-core/scripts/_helpers.mjs";

const MARKER_RE = /\[BLOCKER\]/i;
const OUTSTANDING_HEADER_RE = /^###\s+Outstanding blockers\s*$/i;
const SECTION_BOUNDARY_RE = /^(###\s|---\s*$|---$)/;

function splitLines(text) {
  if (text === "") return [];
  return text.replace(/\r?\n$/, "").split(/\r?\n/);
}

function rtrim(s) {
  return s.replace(/\s+$/, "");
}

function scanLines(lines) {
  const hits = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (MARKER_RE.test(lines[i])) {
      hits.push([i + 1, rtrim(lines[i])]);
    }
  }
  return hits;
}

function scanContextMd(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const lines = splitLines(fs.readFileSync(filePath, "utf8"));
  let start = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (OUTSTANDING_HEADER_RE.test(lines[i].trim())) {
      start = i + 1;
      break;
    }
  }
  if (start === null) {
    return scanLines(lines);
  }
  let end = lines.length;
  for (let j = start; j < lines.length; j += 1) {
    if (SECTION_BOUNDARY_RE.test(lines[j])) {
      end = j;
      break;
    }
  }
  const section = lines.slice(start, end);
  const result = [];
  for (let i = 0; i < section.length; i += 1) {
    if (MARKER_RE.test(section[i])) {
      result.push([i + start + 1, rtrim(section[i])]);
    }
  }
  return result;
}

function scanPlanMd(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return scanLines(splitLines(fs.readFileSync(filePath, "utf8")));
}

function main() {
  const { values } = parseArgs({
    options: {
      ticket: { type: "string" },
    },
    allowPositionals: false,
    strict: true,
  });

  const ticket = resolveTicket(values.ticket);
  const repo = findRepoRoot();
  const ws = workspacePath(ticket);

  const allHits = [];
  for (const [lineNo, line] of scanContextMd(path.join(ws, "context.md"))) {
    allHits.push([path.join(ws, "context.md"), lineNo, line]);
  }
  for (const [lineNo, line] of scanPlanMd(path.join(ws, "plan.md"))) {
    allHits.push([path.join(ws, "plan.md"), lineNo, line]);
  }

  if (allHits.length === 0) {
    return 0;
  }

  process.stderr.write("ERROR: unresolved [BLOCKER] markers found in workflow artifacts:\n");
  process.stderr.write("\n");
  for (const [f, lineNo, line] of allHits) {
    const rel = path.relative(repo, f);
    process.stderr.write(`  ${rel}:${lineNo}\n`);
    process.stderr.write(`    ${line.trim()}\n`);
  }
  process.stderr.write("\n");
  process.stderr.write("Answer the question on the plan before proceed.\n");
  return 1;
}

runMain(main);
