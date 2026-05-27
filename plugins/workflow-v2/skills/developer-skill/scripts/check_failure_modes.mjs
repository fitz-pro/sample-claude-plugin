#!/usr/bin/env node
/**
 * check_failure_modes.mjs — Verify Vitest failures are "right reason" failures.
 *
 * Usage:
 *   node check_failure_modes.mjs <test-file> [<test-file> ...]
 *
 * Runs vitest on the given files (JSON reporter) and classifies each failure:
 *
 *   RIGHT_REASON  — implementation missing (component/function/hook not exported,
 *                   expected element absent, assertion on real DOM not yet rendered)
 *   WRONG_REASON  — broken import, bad mock, type error, syntax error,
 *                   setup failure (config/jest-dom/path-alias problems)
 *
 * Exit codes:
 *   0 — every failure is a right-reason failure (or no failures)
 *   2 — at least one wrong-reason failure detected
 *   3 — vitest itself crashed before running tests
 */

import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

import { fail, runMain } from "../../_workflow-core/scripts/_helpers.mjs";

const WRONG_REASON_PATTERNS = [
  [/Cannot find module/i, "broken import"],
  [/Failed to resolve import/i, "broken import"],
  [/Cannot find name '\w+'/i, "missing identifier (likely import or type)"],
  [/is not a function/i, "mock or import returns wrong shape"],
  [/is not defined/i, "missing import or declaration"],
  [/SyntaxError/i, "syntax error"],
  [/TypeError: .* is not a constructor/i, "wrong import / mock"],
  [/ReferenceError/i, "undefined reference"],
  [/Transform failed/i, "config or compile error"],
  [/PluginError/i, "config or compile error"],
  [/jest-dom .* not.*extend/i, "test setup not loading jest-dom"],
];

const RIGHT_REASON_PATTERNS = [
  /Unable to find an? .*element/i,
  /Unable to find role/i,
  /Unable to find a label/i,
  /received .* but expected/i,
  /expected .* to (?:equal|be|contain|match)/i,
  /Expected .* to have been called/i,
  /Test was not implemented/i,
  /received undefined/i,
];

function classify(message) {
  for (const [pat, reason] of WRONG_REASON_PATTERNS) {
    if (pat.test(message)) {
      return ["WRONG_REASON", reason];
    }
  }
  for (const pat of RIGHT_REASON_PATTERNS) {
    if (pat.test(message)) {
      return ["RIGHT_REASON", "expected behavior not yet implemented"];
    }
  }
  return ["AMBIGUOUS", "unclassified \u2014 manual review needed"];
}

function main() {
  const { positionals } = parseArgs({
    options: {},
    allowPositionals: true,
    strict: true,
  });

  if (positionals.length === 0) {
    fail("Usage: node check_failure_modes.mjs <test-file> [<test-file> ...]");
  }

  const cmd = "npx";
  const args = ["vitest", "run", "--reporter=json", ...positionals];

  const result = spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 50 * 1024 * 1024,
    shell: process.platform === "win32",
  });

  if (result.error) {
    if (result.error.code === "ENOENT") {
      process.stderr.write("ERROR: npx not found. Make sure Node.js is installed.\n");
      return 3;
    }
    process.stderr.write(`ERROR: failed to run vitest: ${result.error.message}\n`);
    return 3;
  }

  if (result.signal === "SIGTERM" || result.signal === "SIGKILL") {
    process.stderr.write("ERROR: vitest timed out after 180s.\n");
    return 3;
  }

  let payload;
  try {
    payload = JSON.parse(result.stdout);
  } catch (e) {
    process.stderr.write("ERROR: could not parse vitest JSON output.\n");
    process.stderr.write("--- vitest stdout ---\n");
    process.stderr.write(result.stdout + "\n");
    process.stderr.write("--- vitest stderr ---\n");
    process.stderr.write(result.stderr + "\n");
    return 3;
  }

  const right = [];
  const wrong = [];
  const ambiguous = [];
  for (const testResult of payload.testResults ?? []) {
    for (const assertion of testResult.assertionResults ?? []) {
      if (assertion.status !== "failed") continue;
      const messages = (assertion.failureMessages ?? []).join(" ");
      const [verdict, reason] = classify(messages);
      const entry = {
        test: assertion.fullName ?? assertion.title,
        file: testResult.name,
        reason,
      };
      if (verdict === "RIGHT_REASON") right.push(entry);
      else if (verdict === "WRONG_REASON") wrong.push(entry);
      else ambiguous.push(entry);
    }
  }

  process.stdout.write("\n=== Failure Mode Report ===\n");
  process.stdout.write(
    `Right-reason failures: ${right.length} (good \u2014 implementation missing)\n`
  );
  for (const r of right) {
    process.stdout.write(`  \u2705 ${r.test} \u2014 ${r.reason}\n`);
  }
  if (wrong.length > 0) {
    process.stdout.write(
      `\nWrong-reason failures: ${wrong.length} (BAD \u2014 fix the test)\n`
    );
    for (const w of wrong) {
      process.stdout.write(`  \u274c ${w.test} \u2014 ${w.reason}\n`);
    }
  }
  if (ambiguous.length > 0) {
    process.stdout.write(
      `\nAmbiguous: ${ambiguous.length} (review manually)\n`
    );
    for (const a of ambiguous) {
      process.stdout.write(`  \u26a0\ufe0f  ${a.test} \u2014 ${a.reason}\n`);
    }
  }

  if (wrong.length > 0) return 2;
  return 0;
}

runMain(main);
