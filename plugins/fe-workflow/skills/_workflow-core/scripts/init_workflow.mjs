#!/usr/bin/env node
/**
 * init_workflow.mjs — Initialize a new workflow workspace.
 *
 * Usage:
 *   node init_workflow.mjs FE-1234 [--title "..."] [--mode full|quick]
 *
 * Creates .claude/workflow/<TICKET>/ and writes the initial state.json skeleton
 * (state.triage_data starts null). Refuses to clobber an existing workspace unless --force.
 * Called by the implementor command after the triage step.
 *
 * Modes:
 *   full  — default. All 6 phases start pending; planner/developer/reviewer skills run.
 *   quick — phases 1, 2, 5 pre-skipped at init; quick-skill handles phases 3, 4, 6.
 *
 * Triage data is NOT passed here. After init, the orchestrator pipes the triage
 * payload straight into state.triage_data via `cache_triage.mjs` (stdin heredoc) —
 * no temporary `*-triage.json` file is created.
 */

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import {
  fail,
  findRepoRoot,
  initialState,
  ok,
  runMain,
  workflowRoot,
  writeState,
} from "./_helpers.mjs";

function main() {
  const { values, positionals } = parseArgs({
    options: {
      title: { type: "string", default: "" },
      mode: { type: "string", default: "full" },
      force: { type: "boolean", default: false },
    },
    allowPositionals: true,
    strict: true,
  });

  if (positionals.length !== 1) {
    fail(
      "Usage: node init_workflow.mjs <TICKET> [--title \"...\"] [--mode full|quick] [--force]"
    );
  }

  if (values.mode !== "full" && values.mode !== "quick") {
    fail(`ERROR: --mode must be 'full' or 'quick' (got '${values.mode}').`);
  }

  const rawTicket = positionals[0];
  const ticket = rawTicket.trim().toUpperCase();
  if (!ticket || ticket.includes("/") || ticket.includes(" ")) {
    fail(`ERROR: invalid ticket key ${JSON.stringify(rawTicket)}`);
  }

  const repo = findRepoRoot();
  const ws = path.join(workflowRoot(repo), ticket);
  const stateFile = path.join(ws, "state.json");

  if (fs.existsSync(stateFile) && !values.force) {
    fail(
      `ERROR: workspace already exists at ${path.relative(repo, stateFile)}. ` +
        `Use --force to overwrite, or read existing state with read_state.mjs.`
    );
  }

  fs.mkdirSync(ws, { recursive: true });
  const state = initialState(ticket, values.title, values.mode);
  writeState(state, ticket);

  ok(`Initialized workspace at ${path.relative(repo, ws)}/`);
  if (values.mode === "quick") {
    ok("  state.json created. mode=quick, current_phase=3, current_role=developer.");
    ok("  Phases 1, 2, 5 pre-skipped. quick-skill handles 3, 4, 6.");
  } else {
    ok("  state.json created. mode=full, current_phase=1, current_role=planner.");
  }
  ok("  triage_data is null — cache it next with cache_triage.mjs (stdin) if you have a triage payload.");
  return 0;
}

runMain(main);
