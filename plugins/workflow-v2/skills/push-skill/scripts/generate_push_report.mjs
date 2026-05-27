#!/usr/bin/env node
/**
 * generate_push_report.mjs — Assemble push-report.md for human approval.
 *
 * Usage:
 *   node generate_push_report.mjs [--ticket KEY] [--branch-pattern PATTERN] [--base BRANCH] [--quick]
 *
 * Steps:
 *   1. Compute branch name from ticket title + key (slugified)
 *   2. Get list of changed files from `git diff --name-only <base>`
 *   3. Get diff stats
 *   4. Draft a commit message from state.json + plan.md
 *   5. Run sanity checks (working tree, base up-to-date, hooks)
 *   6. Fill the template
 *
 * Branch pattern placeholders:
 *   {key}   — ticket key (uppercase)
 *   {slug}  — slugified title (max 5 words, lowercase, hyphenated)
 *
 * --quick flag: produces a lean report — omits the AC-audit and manual-checklist
 *   rows in the sanity-check table. Used by quick-skill (phase 5 is skipped, so
 *   those artifacts don't exist).
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  fail,
  findRepoRoot,
  ok,
  readState,
  resolveTicket,
  runMain,
  workspacePath,
} from "../../_workflow-core/scripts/_helpers.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_SUFFIXES = [".test.tsx", ".test.ts", ".spec.tsx", ".spec.ts"];

function slugify(text, maxWords = 5) {
  let s = text.toLowerCase();
  s = s.replace(/[^a-z0-9\s-]/g, "");
  const words = s.split(/\s+/).filter(Boolean).slice(0, maxWords);
  const joined = words
    .join("-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return joined || "change";
}

function runCmd(args, cwd) {
  const r = spawnSync(args[0], args.slice(1), {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const out = ((r.stdout ?? "") + (r.stderr ?? "")).trim();
  return [r.status ?? 1, out];
}

function detectBaseBranch(repo, override) {
  if (override) return override;
  for (const candidate of ["main", "master", "develop"]) {
    const [rc] = runCmd(["git", "rev-parse", "--verify", candidate], repo);
    if (rc === 0) return candidate;
  }
  const [rc, out] = runCmd(["git", "rev-parse", "--abbrev-ref", "@{u}"], repo);
  if (rc === 0 && out) return out;
  return "main";
}

function commitTypeForFiles(files) {
  const isTest = (f) => TEST_SUFFIXES.some((s) => f.endsWith(s));
  if (files.length > 0 && files.every(isTest)) return "test";
  if (files.some((f) => /fix|bug/i.test(f))) return "fix";
  return "feat";
}

function applyReplacements(template, replacements) {
  let out = template;
  for (const [key, val] of Object.entries(replacements)) {
    out = out.split(`{{${key}}}`).join(String(val));
  }
  return out;
}

function formatPattern(pattern, vars) {
  return pattern.replace(/\{(\w+)\}/g, (m, name) =>
    name in vars ? String(vars[name]) : m
  );
}

function main() {
  const { values } = parseArgs({
    options: {
      ticket: { type: "string" },
      "branch-pattern": { type: "string", default: "feature/{slug}-{key}" },
      base: { type: "string" },
      quick: { type: "boolean", default: false },
    },
    allowPositionals: false,
    strict: true,
  });

  const ticket = resolveTicket(values.ticket);
  const repo = findRepoRoot();
  const state = readState(ticket);
  const title = state.title ?? "";
  if (!title) {
    fail("ERROR: state.json has no title. Set it via update_state.mjs --data.");
  }

  // Quick mode can be inferred from state.mode if --quick isn't explicit.
  const quick = values.quick || state.mode === "quick";

  const slug = slugify(title);
  const branch = formatPattern(values["branch-pattern"], { key: ticket, slug });
  if (!/^[A-Za-z0-9._/\-]+$/.test(branch)) {
    fail(`ERROR: generated branch name has invalid characters: ${JSON.stringify(branch)}`);
  }

  const base = detectBaseBranch(repo, values.base);

  let files;
  {
    const [rc, out] = runCmd(["git", "diff", "--name-only", base], repo);
    if (rc !== 0) {
      const [, statusOut] = runCmd(["git", "status", "--porcelain"], repo);
      files = statusOut
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((l) => l.slice(3));
    } else {
      files = out.split(/\r?\n/).filter((f) => f.trim());
    }
  }

  if (files.length === 0) {
    fail("ERROR: no changed files detected. Did the developer phase complete?");
  }

  let linesAdded = "?";
  let linesRemoved = "?";
  {
    const [, statOut] = runCmd(["git", "diff", "--shortstat", base], repo);
    const mAdd = /(\d+) insertion/.exec(statOut);
    if (mAdd) linesAdded = mAdd[1];
    const mDel = /(\d+) deletion/.exec(statOut);
    if (mDel) linesRemoved = mDel[1];
  }

  const commitType = commitTypeForFiles(files);
  const summary = title.length < 60 ? title : `${title.slice(0, 57)}...`;
  const commitMessage =
    `${commitType}: ${summary} [${ticket}]\n\n` +
    "<short body — what changed and why>\n\n" +
    `Refs: ${ticket}`;

  const [, branchOut] = runCmd(["git", "branch", "--show-current"], repo);
  const onBase = branchOut.trim() === base;

  const [, statusOut] = runCmd(["git", "status", "--porcelain"], repo);
  const untrackedUnrelated = [];
  for (const line of statusOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const filePath = line.slice(3);
    if (!files.includes(filePath)) {
      untrackedUnrelated.push(filePath);
    }
  }

  const workingTreeCheck =
    untrackedUnrelated.length === 0
      ? "\u2705 clean"
      : `\u26a0\ufe0f ${untrackedUnrelated.length} unrelated file(s)`;

  runCmd(["git", "fetch", base, "--quiet"], repo);
  const [behindRc, behindOut] = runCmd(
    ["git", "rev-list", "--count", `${base}..@{upstream}`],
    repo
  );
  const baseUpToDate =
    behindRc !== 0 || behindOut.trim() === "0"
      ? "\u2705 yes"
      : `\u26a0\ufe0f ${behindOut.trim()} commits behind`;

  const hooksDir = path.join(repo, ".git", "hooks");
  const preCommitPath = path.join(hooksDir, "pre-commit");
  let hasPreCommit = false;
  if (fs.existsSync(preCommitPath)) {
    const lstat = fs.lstatSync(preCommitPath);
    hasPreCommit = !lstat.isSymbolicLink();
  }
  const hooksOk = hasPreCommit
    ? "\u26a0\ufe0f pre-commit hook present (will run on commit)"
    : "\u2705 none active";

  const checks = state.data?.checks_passing ?? {};
  const checksValues = Object.values(checks);
  const checksGreen =
    checksValues.length > 0 && checksValues.every(Boolean)
      ? "\u2705 tests, types, lint"
      : "\u26a0\ufe0f re-run before push";

  // Full-mode-only rows: AC audit + manual verification.
  let fullModeRows = "";
  if (!quick) {
    const acAuditComplete = fs.existsSync(path.join(workspacePath(ticket), "ac-check.md"))
      ? "\u2705"
      : "\u274c missing";
    const manualConfirmed =
      state.phases?.["5_review"]?.status === "approved"
        ? "\u2705 user confirmed"
        : "\u274c not yet";
    fullModeRows =
      `| AC audit complete (ac-check.md) | ${acAuditComplete} |\n` +
      `| Manual verification confirmed by user | ${manualConfirmed} |`;
  }

  const headsUp = [];
  if (untrackedUnrelated.length > 0) {
    const sample = untrackedUnrelated.slice(0, 5).join(", ");
    const more = untrackedUnrelated.length > 5 ? "..." : "";
    headsUp.push(
      `- Working tree has ${untrackedUnrelated.length} unrelated file(s) — they will NOT be committed: ${sample}${more}`
    );
  }
  if (!onBase) {
    headsUp.push(
      `- Currently on branch \`${branchOut.trim()}\`, not \`${base}\`. Branch creation will start from current HEAD.`
    );
  }
  if (hasPreCommit) {
    headsUp.push(
      "- A pre-commit hook will run when committing. If it fails, the push will abort."
    );
  }
  if (headsUp.length === 0) {
    headsUp.push("_(none — looks clean)_");
  }

  const fileList = files.map((f) => `- \`${f}\``).join("\n");

  const templatePath = path.join(__dirname, "..", "templates", "push-report.md.template");
  const template = fs.readFileSync(templatePath, "utf8");

  const rendered = applyReplacements(template, {
    TICKET_KEY: ticket,
    MODE: quick ? "quick" : "full",
    BRANCH_NAME: branch,
    FILE_COUNT: String(files.length),
    FILE_LIST: fileList,
    LINES_ADDED: linesAdded,
    LINES_REMOVED: linesRemoved,
    COMMIT_MESSAGE: commitMessage,
    WORKING_TREE_CHECK: workingTreeCheck,
    BASE_UP_TO_DATE: baseUpToDate,
    HOOKS_OK: hooksOk,
    CHECKS_GREEN: checksGreen,
    FULL_MODE_ROWS: fullModeRows,
    HEADS_UP_NOTES: headsUp.join("\n"),
  });

  const outPath = path.join(workspacePath(ticket), "push-report.md");
  fs.writeFileSync(outPath, rendered, "utf8");
  ok(`Wrote ${outPath}`);
  ok(`  Mode:   ${quick ? "quick" : "full"}`);
  ok(`  Branch: ${branch}`);
  ok(`  Files:  ${files.length}`);
  return 0;
}

runMain(main);
