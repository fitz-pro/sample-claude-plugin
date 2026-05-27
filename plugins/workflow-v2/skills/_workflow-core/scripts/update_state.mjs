#!/usr/bin/env node
/**
 * update_state.mjs — Update state.json atomically. Supports redo with cascade
 * and `--then` / `--then-start` chains for collapsing multi-spawn phase boundaries.
 *
 * Usage:
 *   node update_state.mjs <phase-num> <status> [--ticket FE-1234] [--data JSON]
 *     [--top-data JSON] [--redo] [--then <status>]... [--then-start <N>]
 *
 * --data JSON       — merge into state.data (nested workflow data)
 * --top-data JSON   — set top-level state fields (whitelisted: title, triage_data)
 *
 * Examples:
 *   node update_state.mjs 1 in_progress
 *   node update_state.mjs 1 complete --data '{"figma_urls":["https://..."]}'
 *   node update_state.mjs 1 approved
 *   node update_state.mjs 2 in_progress --redo
 *
 *   # Chain: collapse "complete -> approved -> validate phase 4 + start it" into one spawn.
 *   node update_state.mjs 3 complete --data '{...}' --then approved --then-start 4
 *
 * Status transitions enforced (without --redo):
 *   pending      -> in_progress
 *   in_progress  -> complete | rejected
 *   complete     -> approved | rejected
 *   rejected     -> in_progress
 *
 * With --redo (only valid when current is approved/skipped, target status in_progress):
 *   - target phase moves -> in_progress
 *   - all downstream approved phases are demoted to 'rejected' with reason
 *   - --then / --then-start are not allowed with --redo
 *
 * Chain semantics (--then / --then-start):
 *   - All chain steps operate on an in-memory state object.
 *   - On any step failure, the original state.json is NOT modified (atomic).
 *   - --then <status>: apply another transition on the SAME phase as the primary call.
 *     Validated against VALID_TRANSITIONS just like the primary.
 *   - --then-start <N>: after the chain on the primary phase, validate prereqs for
 *     phase N (same logic as validate_phase.mjs) and flip it to in_progress.
 *     Exits 2 if earlier phases aren't done; exits 3 if required artifacts missing
 *     (these match validate_phase.mjs codes for diagnosability).
 *   - Multiple --then can be passed; --then-start must be last and at most one.
 */

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import {
  DONE_STATUSES,
  PHASES,
  PHASE_ROLE,
  VALID_STATUSES,
  WorkflowExit,
  fail,
  findRepoRoot,
  nowIso,
  ok,
  phaseKey,
  readState,
  resolveTicket,
  runMain,
  workspacePath,
  writeState,
} from "./_helpers.mjs";

const VALID_TRANSITIONS = {
  pending: new Set(["in_progress", "skipped"]),
  in_progress: new Set(["complete", "rejected"]),
  complete: new Set(["approved", "rejected"]),
  approved: new Set(),
  rejected: new Set(["in_progress"]),
  skipped: new Set(),
};

// Mirror of validate_phase.mjs constants so --then-start doesn't need to re-exec it.
const REQUIRED_ARTIFACTS = {
  1: [],
  2: ["context.md"],
  3: ["context.md", "plan.md"],
  4: ["context.md", "plan.md", "tests-written.md"],
  5: ["context.md", "plan.md", "tests-written.md"],
  6: ["context.md", "plan.md", "ac-check.md", "manual-checklist.md"],
};

const ARTIFACT_PRODUCER = {
  "context.md": 1,
  "plan.md": 2,
  "tests-written.md": 3,
  "ac-check.md": 5,
  "manual-checklist.md": 5,
};

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function deepMerge(base, overlay) {
  for (const [k, v] of Object.entries(overlay)) {
    if (k in base && isPlainObject(base[k]) && isPlainObject(v)) {
      Object.assign(base[k], v);
    } else {
      base[k] = v;
    }
  }
  return base;
}

// Top-level keys --top-data is allowed to set. Anything else is rejected to
// prevent accidental clobber of machine fields (phases, current_phase, etc).
const TOP_DATA_WHITELIST = new Set([
  "title",
  "triage_data",
]);

function applyTopData(state, overlay) {
  for (const [k, v] of Object.entries(overlay)) {
    if (!TOP_DATA_WHITELIST.has(k)) {
      fail(
        `ERROR: --top-data key '${k}' is not in the whitelist [${[...TOP_DATA_WHITELIST]
          .map((s) => `'${s}'`)
          .join(", ")}]. ` +
          `Use --data for nested state.data fields.`
      );
    }
    state[k] = v;
  }
}

/**
 * Apply a single status transition to the in-memory state. Throws WorkflowExit
 * on invalid transition. Updates timestamps. Does NOT write to disk.
 */
function applyTransition(state, phase, status) {
  const pk = phaseKey(phase);
  const current = state.phases?.[pk]?.status ?? "pending";
  const allowed = VALID_TRANSITIONS[current] ?? new Set();
  if (!allowed.has(status) && status !== current) {
    if (current === "approved") {
      fail(
        `ERROR: phase ${phase} is 'approved'; cannot transition to '${status}' normally.\n` +
          `  To redo this phase, pass --redo with status 'in_progress'.`
      );
    }
    const allowedList = [...allowed].sort();
    fail(
      `ERROR: invalid transition for phase ${phase}: ` +
        `'${current}' -> '${status}'. Allowed: [${allowedList
          .map((s) => `'${s}'`)
          .join(", ")}].`
    );
  }

  if (!state.phases[pk]) state.phases[pk] = { status: "pending" };
  const phaseObj = state.phases[pk];
  phaseObj.status = status;
  if (status === "in_progress") {
    phaseObj.started_at = nowIso();
  } else if (status === "complete") {
    phaseObj.completed_at = nowIso();
  } else if (status === "approved") {
    phaseObj.approved_at = nowIso();
  } else if (status === "rejected") {
    phaseObj.rejected_at = nowIso();
  }
}

/**
 * Refresh current_phase + current_role pointers based on the first non-done phase.
 */
function refreshPointers(state) {
  let nextPending = null;
  for (let i = 0; i < PHASES.length; i += 1) {
    const p = PHASES[i];
    const st = state.phases?.[p]?.status;
    if (!DONE_STATUSES.has(st)) {
      nextPending = i + 1;
      break;
    }
  }
  state.current_phase = nextPending ?? 6;
  state.current_role = PHASE_ROLE[phaseKey(state.current_phase)];
}

/**
 * Inline validate_phase logic for --then-start. Returns nothing on success;
 * throws WorkflowExit (code 2 or 3) matching validate_phase.mjs semantics.
 */
function validateStartInline(state, ticket, phase) {
  if (phase === 1) {
    const status1 = state.phases?.["1_context"]?.status;
    if (status1 === "approved" || status1 === "skipped") {
      fail(
        `ERROR: phase 1 is '${status1}'. --then-start 1 needs phase 1 fresh; ` +
          `redo it explicitly with 'update_state.mjs 1 in_progress --redo'.`,
        4
      );
    }
    return;
  }

  // Earlier phases all done?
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
    throw new WorkflowExit(
      `ERROR: cannot start phase ${phase}. Earlier phases not satisfied:\n` +
        blockers.join("\n") +
        "\n\nFix: complete and approve the listed phases first.",
      2
    );
  }

  // Required artifacts on disk (skip artifacts whose producer was skipped)?
  const ws = workspacePath(ticket);
  const repo = findRepoRoot();
  const missing = [];
  for (const fname of REQUIRED_ARTIFACTS[phase] ?? []) {
    const producerPhase = ARTIFACT_PRODUCER[fname];
    if (producerPhase !== undefined) {
      const producerStatus = state.phases?.[phaseKey(producerPhase)]?.status;
      if (producerStatus === "skipped") continue;
    }
    const artifactPath = path.join(ws, fname);
    if (!fs.existsSync(artifactPath)) {
      missing.push(`  - ${path.relative(repo, artifactPath)}`);
    }
  }
  if (missing.length > 0) {
    throw new WorkflowExit(
      `ERROR: cannot start phase ${phase}. Required artifacts missing:\n` +
        missing.join("\n") +
        "\n\nFix: re-run the producing phase.",
      3
    );
  }

  // Target phase already approved/skipped?
  const targetStatus = state.phases?.[phaseKey(phase)]?.status;
  if (targetStatus === "approved" || targetStatus === "skipped") {
    throw new WorkflowExit(
      `WARNING: phase ${phase} is already '${targetStatus}'. ` +
        `--then-start ${phase} refuses to silently flip it. ` +
        `Use 'update_state.mjs ${phase} in_progress --redo' if you mean to redo.`,
      4
    );
  }
}

function main() {
  const { values, positionals } = parseArgs({
    options: {
      ticket: { type: "string" },
      data: { type: "string" },
      "top-data": { type: "string" },
      redo: { type: "boolean", default: false },
      then: { type: "string", multiple: true },
      "then-start": { type: "string" },
    },
    allowPositionals: true,
    strict: true,
  });

  if (positionals.length !== 2) {
    fail(
      "Usage: node update_state.mjs <phase 1-6> <status> [--ticket KEY] [--data JSON] [--top-data JSON] [--redo] [--then <status>]... [--then-start <N>]"
    );
  }

  const phase = Number.parseInt(positionals[0], 10);
  if (!Number.isInteger(phase) || phase < 1 || phase > 6 || String(phase) !== positionals[0]) {
    fail(`ERROR: phase must be an integer 1-6 (got '${positionals[0]}').`);
  }
  const status = positionals[1];
  if (!VALID_STATUSES.has(status)) {
    const allowed = [...VALID_STATUSES].sort().join(", ");
    fail(`ERROR: invalid status '${status}'. Allowed: ${allowed}.`);
  }

  const thenStatuses = values.then ?? [];
  for (const s of thenStatuses) {
    if (!VALID_STATUSES.has(s)) {
      fail(
        `ERROR: --then '${s}' is not a valid status. Allowed: ${[...VALID_STATUSES]
          .sort()
          .join(", ")}.`
      );
    }
  }

  let thenStartPhase = null;
  if (values["then-start"] !== undefined) {
    thenStartPhase = Number.parseInt(values["then-start"], 10);
    if (
      !Number.isInteger(thenStartPhase) ||
      thenStartPhase < 1 ||
      thenStartPhase > 6 ||
      String(thenStartPhase) !== values["then-start"]
    ) {
      fail(`ERROR: --then-start must be an integer 1-6 (got '${values["then-start"]}').`);
    }
  }

  if (values.redo && (thenStatuses.length > 0 || thenStartPhase !== null)) {
    fail("ERROR: --then / --then-start are not allowed together with --redo.");
  }

  const ticket = resolveTicket(values.ticket);
  const state = readState(ticket);
  const pk = phaseKey(phase);
  const current = state.phases?.[pk]?.status ?? "pending";

  // -----------------------------------------------------------------------
  // Redo path: approved/skipped -> in_progress, cascade downstream
  // -----------------------------------------------------------------------
  if (values.redo) {
    if (current !== "approved" && current !== "skipped") {
      fail(
        `ERROR: --redo only valid when target phase is 'approved' or 'skipped'. ` +
          `Phase ${phase} is currently '${current}'.`
      );
    }
    if (status !== "in_progress") {
      fail(
        `ERROR: --redo only valid with status 'in_progress'. Got '${status}'.`
      );
    }

    state.phases[pk].status = "in_progress";
    state.phases[pk].started_at = nowIso();
    state.phases[pk].redo_at = nowIso();

    const cascaded = [];
    for (let i = phase + 1; i <= 6; i += 1) {
      const dk = phaseKey(i);
      if (state.phases?.[dk]?.status === "approved") {
        state.phases[dk].status = "rejected";
        state.phases[dk].rejected_at = nowIso();
        state.phases[dk].rejected_reason = `cascade: phase ${phase} (${pk}) redone`;
        cascaded.push(`${i} (${dk}, owned by ${PHASE_ROLE[dk]})`);
      }
    }

    state.current_phase = phase;
    state.current_role = PHASE_ROLE[pk];

    if (values.data) {
      let overlay;
      try {
        overlay = JSON.parse(values.data);
      } catch (e) {
        fail(`ERROR: --data must be valid JSON. ${e.message}`);
      }
      if (!isPlainObject(overlay)) {
        fail("ERROR: --data must be a JSON object.");
      }
      deepMerge(state.data, overlay);
    }

    if (values["top-data"]) {
      let overlay;
      try {
        overlay = JSON.parse(values["top-data"]);
      } catch (e) {
        fail(`ERROR: --top-data must be valid JSON. ${e.message}`);
      }
      if (!isPlainObject(overlay)) {
        fail("ERROR: --top-data must be a JSON object.");
      }
      applyTopData(state, overlay);
    }

    writeState(state, ticket);
    ok(`Redo: phase ${phase} (${pk}) -> in_progress. Role: ${PHASE_ROLE[pk]}.`);
    if (cascaded.length > 0) {
      ok("Cascade-invalidated:");
      for (const c of cascaded) {
        ok(`  - phase ${c}`);
      }
    } else {
      ok("No downstream phases to cascade (none were approved).");
    }
    return 0;
  }

  // -----------------------------------------------------------------------
  // Normal path (possibly chained): all transitions on in-memory state,
  // single writeState at end.
  // -----------------------------------------------------------------------
  applyTransition(state, phase, status);

  // --data merges after the primary transition; same behavior as pre-chain.
  if (values.data) {
    let overlay;
    try {
      overlay = JSON.parse(values.data);
    } catch (e) {
      fail(`ERROR: --data must be valid JSON. ${e.message}`);
    }
    if (!isPlainObject(overlay)) {
      fail("ERROR: --data must be a JSON object.");
    }
    deepMerge(state.data, overlay);
  }

  if (values["top-data"]) {
    let overlay;
    try {
      overlay = JSON.parse(values["top-data"]);
    } catch (e) {
      fail(`ERROR: --top-data must be valid JSON. ${e.message}`);
    }
    if (!isPlainObject(overlay)) {
      fail("ERROR: --top-data must be a JSON object.");
    }
    applyTopData(state, overlay);
  }

  // Apply chained transitions on the same phase.
  for (const nextStatus of thenStatuses) {
    applyTransition(state, phase, nextStatus);
  }

  // Update pointers based on the post-chain state for the primary phase.
  refreshPointers(state);

  // Optional --then-start: validate prereqs and flip target phase to in_progress.
  let startedPhase = null;
  if (thenStartPhase !== null) {
    validateStartInline(state, ticket, thenStartPhase);
    applyTransition(state, thenStartPhase, "in_progress");
    refreshPointers(state);
    startedPhase = thenStartPhase;
  }

  writeState(state, ticket);

  // Reporting
  const finalStatus = state.phases[pk].status;
  const chainParts = [status, ...thenStatuses].join(" -> ");
  ok(
    `Updated phase ${phase} (${pk}): ${chainParts}. ` +
      `Final status='${finalStatus}'. current_phase=${state.current_phase}, role=${state.current_role}.`
  );
  if (startedPhase !== null) {
    const startedPk = phaseKey(startedPhase);
    ok(
      `Then-started phase ${startedPhase} (${startedPk}) -> in_progress.`
    );
  }
  return 0;
}

runMain(main);
