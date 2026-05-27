/**
 * Core helpers used by all workflow scripts.
 *
 * Resolves repo root, ticket key, and workspace paths consistently.
 * Reads/writes state.json atomically.
 *
 * State machine still tracks 6 internal phases for granularity, but they're
 * grouped into role blocks owned by skills:
 *
 *   planner    -> phases 1 (context), 2 (plan)        -> planner-skill
 *   developer  -> phases 3 (tests),   4 (code)        -> developer-skill
 *   reviewer   -> phase  5 (review)                   -> reviewer-skill
 *   pusher     -> phase  6 (push)                     -> push-skill
 *
 * In quick mode, phases 1/2/5 are pre-skipped; quick-skill handles 3+4 and
 * push-skill handles 6 (mode-aware).
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const PHASES = [
  "1_context",
  "2_plan",
  "3_tests",
  "4_code",
  "5_review",
  "6_push",
];

// Which role-skill owns which phases. Used by redo-cascade and by error messages.
export const PHASE_ROLE = {
  "1_context": "planner",
  "2_plan": "planner",
  "3_tests": "developer",
  "4_code": "developer",
  "5_review": "reviewer",
  "6_push": "pusher",
};

export const ROLE_PHASES = {
  planner: [1, 2],
  developer: [3, 4],
  reviewer: [5],
  pusher: [6],
};

export const VALID_STATUSES = new Set([
  "pending",
  "in_progress",
  "complete",
  "approved",
  "rejected",
  "skipped",
]);

// Statuses that satisfy "this phase is done" for prereq checks.
export const DONE_STATUSES = new Set(["approved", "skipped"]);

// Phases that get pre-skipped in quick mode. Quick mode does the work in phases
// 3, 4, 6 via quick-skill; planner-skill and reviewer phase 5 are bypassed.
export const QUICK_SKIPPED_PHASES = ["1_context", "2_plan", "5_review"];

/**
 * Mirrors Python's SystemExit so scripts can `try/catch` the same way
 * validate_phase.mjs does around readState().
 */
export class WorkflowExit extends Error {
  constructor(message, code = 1) {
    super(message);
    this.name = "WorkflowExit";
    this.code = code;
  }
}

export function fail(msg, code = 1) {
  throw new WorkflowExit(msg, code);
}

export function ok(msg) {
  process.stdout.write(msg + "\n");
}

/**
 * Top-level runner. Each script's main() should be passed here.
 * Converts WorkflowExit into process.exit; other errors propagate as crashes.
 */
export function runMain(mainFn) {
  try {
    const code = mainFn();
    process.exit(code ?? 0);
  } catch (err) {
    if (err instanceof WorkflowExit) {
      if (err.message) process.stderr.write(err.message + "\n");
      process.exit(err.code);
    }
    throw err;
  }
}

export function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function findRepoRoot(start) {
  let current = path.resolve(start ?? process.cwd());
  while (true) {
    if (fs.existsSync(path.join(current, ".git"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new WorkflowExit(
    "ERROR: not inside a git repo. The workflow only operates inside a git repository."
  );
}

export function workflowRoot(repoRoot) {
  const root = repoRoot ?? findRepoRoot();
  return path.join(root, ".claude", "workflow");
}

export function resolveTicket(ticket) {
  if (ticket) {
    return ticket.trim().toUpperCase();
  }

  const root = workflowRoot();
  if (!fs.existsSync(root)) {
    throw new WorkflowExit(
      "ERROR: no .claude/workflow/ directory found. The implementor agent runs first to set this up."
    );
  }

  const children = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  if (children.length === 0) {
    throw new WorkflowExit(
      "ERROR: no workflow workspace found. The implementor agent runs first to set this up."
    );
  }
  if (children.length > 1) {
    const keys = [...children].sort().join(", ");
    throw new WorkflowExit(
      `ERROR: multiple workspaces found (${keys}). Pass --ticket explicitly.`
    );
  }
  return children[0];
}

export function workspacePath(ticket) {
  return path.join(workflowRoot(), resolveTicket(ticket));
}

export function statePath(ticket) {
  return path.join(workspacePath(ticket), "state.json");
}

export function readState(ticket) {
  const p = statePath(ticket);
  if (!fs.existsSync(p)) {
    throw new WorkflowExit(
      `ERROR: state.json not found at ${p}. The implementor agent creates it.`
    );
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

export function writeState(state, ticket) {
  state.updated_at = nowIso();
  const p = statePath(ticket);
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.state-${crypto.randomBytes(6).toString("hex")}.tmp`
  );
  try {
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, p);
  } catch (err) {
    if (fs.existsSync(tmp)) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // best-effort cleanup
      }
    }
    throw err;
  }
}

export function initialState(
  ticket,
  title = "",
  mode = "full",
  triageData = null
) {
  const phases = {};
  for (const p of PHASES) {
    phases[p] = { status: "pending" };
  }

  let currentPhase = 1;
  let currentRole = "planner";

  if (mode === "quick") {
    for (const p of QUICK_SKIPPED_PHASES) {
      phases[p] = { status: "skipped", skipped_at: nowIso() };
    }
    currentPhase = 3;
    currentRole = "developer";
  }

  return {
    ticket: ticket.toUpperCase(),
    title,
    mode,
    created_at: nowIso(),
    updated_at: nowIso(),
    current_phase: currentPhase,
    current_role: currentRole,
    triage_data: triageData,
    phases,
    data: {
      related_tickets: { design: null, backend: null, qa: null },
      figma_urls: [],
      files_planned: [],
      tests_added: 0,
      files_changed: [],
      branch: null,
      commit_sha: null,
      followups_count: 0,
    },
  };
}

/** Read the workflow mode, defaulting to 'full' for back-compat with old state.json files. */
export function getMode(state) {
  const mode = state.mode;
  if (mode !== "full" && mode !== "quick") return "full";
  return mode;
}

/** True if the given phase counts as 'done' (approved or skipped). */
export function isPhaseDone(state, phaseNum) {
  const status = state.phases?.[phaseKey(phaseNum)]?.status;
  return DONE_STATUSES.has(status);
}

export function phaseKey(phaseNum) {
  if (!Number.isInteger(phaseNum) || phaseNum < 1 || phaseNum > 6) {
    throw new WorkflowExit(
      `ERROR: invalid phase number ${phaseNum}. Must be 1-6.`
    );
  }
  return PHASES[phaseNum - 1];
}
