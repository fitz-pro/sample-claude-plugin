#!/usr/bin/env node
/**
 * validate_phase.mjs — Hard gate. Refuses to run a phase if its prerequisites aren't met.
 *
 * Usage:
 *   node validate_phase.mjs <phase-num> [--ticket FE-1234]
 *
 * Exit codes:
 *   0 — phase may proceed
 *   1 — generic error (bad input, missing repo, etc.)
 *   2 — earlier phases not satisfied (gate refuses)
 *   3 — required artifacts missing on disk (gate refuses)
 *   4 — target phase is already approved (redo confirmation needed)
 *
 * Rules:
 *   - Phase 1 may always proceed (it creates the workspace).
 *   - Phase N (N>1) requires all phases 1..N-1 to be 'approved' or 'skipped'
 *     AND any required artifacts to exist on disk.
 *   - 'skipped' (quick mode) counts as done for prereq satisfaction.
 *   - In quick mode, artifacts produced only by skipped phases are not required.
 *   - If target phase is already 'approved', exits 4 with redo guidance.
 *   - A 'skipped' target phase exits 4 too — the user must --redo to run it.
 */

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import {
  DONE_STATUSES,
  PHASE_ROLE,
  WorkflowExit,
  fail,
  findRepoRoot,
  ok,
  phaseKey,
  readState,
  resolveTicket,
  runMain,
  workspacePath,
} from "./_helpers.mjs";

const REQUIRED_ARTIFACTS = {
  1: [],
  2: ["context.md"],
  3: ["context.md", "plan.md"],
  4: ["context.md", "plan.md", "tests-written.md"],
  5: ["context.md", "plan.md", "tests-written.md"],
  6: ["context.md", "plan.md", "ac-check.md", "manual-checklist.md"],
};

// Which artifact comes from which producing phase. Used to suppress
// artifact-missing errors when the producing phase was skipped (quick mode).
const ARTIFACT_PRODUCER = {
  "context.md": 1,
  "plan.md": 2,
  "tests-written.md": 3,
  "ac-check.md": 5,
  "manual-checklist.md": 5,
};

function stderrLines(lines) {
  process.stderr.write(lines.join("\n") + "\n");
}

function main() {
  const { values, positionals } = parseArgs({
    options: {
      ticket: { type: "string" },
    },
    allowPositionals: true,
    strict: true,
  });

  if (positionals.length !== 1) {
    fail("Usage: node validate_phase.mjs <phase 1-6> [--ticket KEY]");
  }
  const phase = Number.parseInt(positionals[0], 10);
  if (!Number.isInteger(phase) || phase < 1 || phase > 6 || String(phase) !== positionals[0]) {
    fail(`ERROR: phase must be an integer 1-6 (got '${positionals[0]}').`);
  }

  if (phase === 1) {
    // Special case: phase 1 may always start, but if state already exists
    // and phase 1 is approved/skipped, that's a redo/already-bypassed case.
    try {
      const state = readState(values.ticket);
      const status1 = state.phases?.["1_context"]?.status;
      if (status1 === "approved") {
        const role = PHASE_ROLE["1_context"];
        stderrLines([
          "WARNING: phase 1 (context) is already 'approved' for this ticket.",
          `  Owned by: ${role} agent`,
          "  Re-running will overwrite context.md and invalidate downstream phases.",
          "  To redo: pass --redo to update_state.mjs when starting.",
          "  To inspect: read .claude/workflow/<TICKET>/state.json or context.md.",
        ]);
        return 4;
      }
      if (status1 === "skipped") {
        stderrLines([
          "WARNING: phase 1 (context) is 'skipped' (quick mode).",
          "  To run it, you must redo: `update_state.mjs 1 in_progress --redo`.",
        ]);
        return 4;
      }
    } catch (err) {
      if (err instanceof WorkflowExit) {
        // No state yet — fresh start, fine.
      } else {
        throw err;
      }
    }
    ok("Phase 1 may proceed (no prerequisites).");
    return 0;
  }

  const ticket = resolveTicket(values.ticket);
  const state = readState(ticket);
  const ws = workspacePath(ticket);
  const repo = findRepoRoot();

  // Already approved or skipped? Warn (exit 4).
  const targetStatus = state.phases?.[phaseKey(phase)]?.status;
  if (targetStatus === "approved" || targetStatus === "skipped") {
    const role = PHASE_ROLE[phaseKey(phase)];
    const downstreamApproved = [];
    for (let i = phase + 1; i <= 6; i += 1) {
      if (state.phases?.[phaseKey(i)]?.status === "approved") {
        downstreamApproved.push(`${i} (${phaseKey(i)})`);
      }
    }

    const msgLines = [];
    if (targetStatus === "approved") {
      msgLines.push(
        `WARNING: phase ${phase} (${phaseKey(phase)}) is already 'approved'.`,
        `  Owned by: ${role} agent`,
        "  Re-running will overwrite its artifacts."
      );
    } else {
      msgLines.push(
        `WARNING: phase ${phase} (${phaseKey(phase)}) is 'skipped' (quick mode).`,
        `  Owned by: ${role} agent`,
        "  Running it would escalate this workflow to full mode for this phase."
      );
    }
    if (downstreamApproved.length > 0) {
      msgLines.push(
        `  Downstream approved phases will be invalidated: ${downstreamApproved.join(", ")}`
      );
    }
    msgLines.push(
      `  To redo: run \`update_state.mjs ${phase} in_progress --redo\` to confirm.`
    );
    stderrLines(msgLines);
    return 4;
  }

  // Earlier phases all done (approved or skipped)?
  const blockers = [];
  for (let i = 1; i < phase; i += 1) {
    const k = phaseKey(i);
    const st = state.phases?.[k]?.status ?? "pending";
    if (!DONE_STATUSES.has(st)) {
      blockers.push(
        `  - phase ${i} (${k}) is '${st}', must be 'approved' or 'skipped' (owned by ${PHASE_ROLE[k]})`
      );
    }
  }

  if (blockers.length > 0) {
    const msg =
      `ERROR: cannot start phase ${phase}. Earlier phases not satisfied:\n` +
      blockers.join("\n") +
      "\n\nFix: complete and approve the listed phases first.";
    throw new WorkflowExit(msg, 2);
  }

  // Required artifacts on disk? Skip artifacts whose producing phase was skipped.
  const missing = [];
  for (const fname of REQUIRED_ARTIFACTS[phase] ?? []) {
    const producerPhase = ARTIFACT_PRODUCER[fname];
    if (producerPhase !== undefined) {
      const producerStatus = state.phases?.[phaseKey(producerPhase)]?.status;
      if (producerStatus === "skipped") {
        continue;
      }
    }
    const artifactPath = path.join(ws, fname);
    if (!fs.existsSync(artifactPath)) {
      missing.push(`  - ${path.relative(repo, artifactPath)}`);
    }
  }

  if (missing.length > 0) {
    const msg =
      `ERROR: cannot start phase ${phase}. Required artifacts missing:\n` +
      missing.join("\n") +
      "\n\nFix: re-run the producing phase.";
    throw new WorkflowExit(msg, 3);
  }

  ok(
    `Phase ${phase} may proceed. Ticket: ${ticket}, role: ${PHASE_ROLE[phaseKey(phase)]}.`
  );
  return 0;
}

runMain(main);
