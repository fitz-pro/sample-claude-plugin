#!/usr/bin/env node
/**
 * init_workflow.mjs — Initialize a new workflow workspace.
 *
 * Usage:
 *   node init_workflow.mjs FE-1234 [--title "..."] [--mode full|quick] [--triage-data PATH]
 *
 * Creates .claude/workflow/<TICKET>/ and writes initial state.json.
 * Refuses to clobber an existing workspace unless --force.
 * Called by the implementor agent after the triage step.
 *
 * Modes:
 *   full  — default. All 6 phases start pending; planner/developer/reviewer skills run.
 *   quick — phases 1, 2, 5 pre-skipped at init; quick-skill handles phases 3, 4, 6.
 *
 * --triage-data PATH points to a JSON file produced by ticket-fetcher in triage mode.
 * Its contents are stored in state.triage_data so phase 1 (full mode) or quick-skill
 * can reuse the data without re-fetching the main Jira ticket.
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
      "triage-data": { type: "string" },
      force: { type: "boolean", default: false },
    },
    allowPositionals: true,
    strict: true,
  });

  if (positionals.length !== 1) {
    fail(
      "Usage: node init_workflow.mjs <TICKET> [--title \"...\"] [--mode full|quick] [--triage-data PATH] [--force]"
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

  let triageData = null;
  const triagePathArg = values["triage-data"];
  if (triagePathArg) {
    const triagePath = path.resolve(triagePathArg);
    if (!fs.existsSync(triagePath)) {
      fail(`ERROR: triage data file not found: ${triagePath}`);
    }
    let raw;
    try {
      raw = fs.readFileSync(triagePath, "utf8");
    } catch (e) {
      fail(`ERROR: could not read triage data file: ${e.message}`);
    }
    try {
      triageData = JSON.parse(raw);
    } catch (e) {
      fail(`ERROR: triage data file is not valid JSON: ${e.message}`);
    }
    if (triageData === null || typeof triageData !== "object" || Array.isArray(triageData)) {
      fail("ERROR: triage data must be a JSON object.");
    }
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
  const state = initialState(ticket, values.title, values.mode, triageData);
  writeState(state, ticket);

  ok(`Initialized workspace at ${path.relative(repo, ws)}/`);
  if (values.mode === "quick") {
    ok("  state.json created. mode=quick, current_phase=3, current_role=developer.");
    ok("  Phases 1, 2, 5 pre-skipped. quick-skill handles 3, 4, 6.");
  } else {
    ok("  state.json created. mode=full, current_phase=1, current_role=planner.");
  }
  if (triageData) {
    ok("  Triage data cached in state.triage_data.");
  }
  return 0;
}

runMain(main);
