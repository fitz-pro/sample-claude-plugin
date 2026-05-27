#!/usr/bin/env node
/**
 * run_checks.mjs — Run test/lint/typecheck and report status.
 *
 * Usage:
 *   node run_checks.mjs [--ticket FE-1234] [--scope <comma-separated paths>]
 *
 * Detects which scripts the project defines in package.json and runs whatever's
 * present from this list, in order:
 *   - vitest (`npx vitest run`; with --scope, `npx vitest run <paths...>`)
 *   - npm run type-check  (or "typecheck", or "check-types", or "tsc:check")
 *   - npm run lint        (or "eslint")
 *
 * --scope <paths> narrows the vitest run to the given files/dirs (comma-separated).
 * Type-check and lint are project-wide regardless of --scope (they don't scope
 * cleanly). Use --scope for the lightweight pre-push guard, where the full suite
 * already ran at the review gate; omit it for the authoritative review check.
 *
 * Returns 0 only if everything that ran passed.
 *
 * Shared infra — lives in _workflow-core/scripts/ so reviewer-skill (phase 5),
 * push-skill (phase 6 pre-push check), and quick-skill can all call it without
 * duplicating logic.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { findRepoRoot, runMain } from "./_helpers.mjs";

const TYPECHECK_CANDIDATES = ["type-check", "typecheck", "check-types", "tsc", "tsc:check"];
const LINT_CANDIDATES = ["lint", "eslint"];

function findScript(scripts, candidates) {
  for (const c of candidates) {
    if (c in scripts) return c;
  }
  return null;
}

function runCmd(label, cmd, args, cwd) {
  process.stdout.write(`\n=== ${label} ===\n`);
  process.stdout.write(`$ ${[cmd, ...args].join(" ")}\n`);
  const result = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    maxBuffer: 50 * 1024 * 1024,
  });
  const out = (result.stdout ?? "") + (result.stderr ?? "");
  const trimmed = out.length > 3000 ? out.slice(-3000) : out;
  process.stdout.write(trimmed);
  if (!trimmed.endsWith("\n")) process.stdout.write("\n");
  const passed = result.status === 0;
  process.stdout.write(`--- ${label}: ${passed ? "\u2705 PASS" : "\u274c FAIL"} ---\n`);
  return [passed, label];
}

function main() {
  const { values } = parseArgs({
    options: {
      ticket: { type: "string" },
      scope: { type: "string" },
      "skip-tests": { type: "boolean", default: false },
      "skip-lint": { type: "boolean", default: false },
      "skip-types": { type: "boolean", default: false },
    },
    allowPositionals: false,
    strict: true,
  });

  const scopePaths = (values.scope ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  const repo = findRepoRoot();
  const pkgPath = path.join(repo, "package.json");
  if (!fs.existsSync(pkgPath)) {
    process.stderr.write("ERROR: no package.json at repo root.\n");
    return 1;
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const scripts = pkg.scripts ?? {};

  const results = [];

  if (!values["skip-tests"]) {
    const vitestArgs = scopePaths.length > 0 ? ["vitest", "run", ...scopePaths] : ["vitest", "run"];
    const label = scopePaths.length > 0 ? "Tests (vitest, scoped)" : "Tests (vitest)";
    results.push(runCmd(label, "npx", vitestArgs, repo));
  }

  if (!values["skip-types"]) {
    const typeScript = findScript(scripts, TYPECHECK_CANDIDATES);
    if (typeScript) {
      results.push(
        runCmd(`Types (npm run ${typeScript})`, "npm", ["run", typeScript], repo)
      );
    } else {
      process.stdout.write("\n=== Types ===\n");
      process.stdout.write("(no type-check script in package.json \u2014 skipping)\n");
    }
  }

  if (!values["skip-lint"]) {
    const lintScript = findScript(scripts, LINT_CANDIDATES);
    if (lintScript) {
      results.push(
        runCmd(`Lint (npm run ${lintScript})`, "npm", ["run", lintScript], repo)
      );
    } else {
      process.stdout.write("\n=== Lint ===\n");
      process.stdout.write("(no lint script in package.json \u2014 skipping)\n");
    }
  }

  process.stdout.write("\n=== Summary ===\n");
  let allPassed = true;
  for (const [passed, label] of results) {
    process.stdout.write(`  ${passed ? "\u2705" : "\u274c"} ${label}\n`);
    allPassed = allPassed && passed;
  }

  return allPassed ? 0 : 2;
}

runMain(main);
