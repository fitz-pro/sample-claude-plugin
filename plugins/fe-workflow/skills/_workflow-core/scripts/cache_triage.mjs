#!/usr/bin/env node
/**
 * cache_triage.mjs — Cache the triage payload into state.triage_data.
 *
 * Usage:
 *   node cache_triage.mjs <TICKET> [--ticket FE-1234] < <json-on-stdin>
 *
 * Reads a single JSON object from STDIN and stores it verbatim into
 * state.triage_data, then writes state.json. Does NOT change any phase status.
 *
 * Why stdin (not an arg, not a file): the triage payload contains the ticket
 * description — free text with quotes, apostrophes, newlines, `$`, backticks.
 * A quoted heredoc (`<<'EOF'`) passes it literally, so there's no shell-escaping
 * fragility, and no temporary `*-triage.json` file is left behind.
 *
 * Requires the workspace to already exist (run init_workflow.mjs first).
 */

import fs from "node:fs";
import { parseArgs } from "node:util";

import {
  fail,
  ok,
  readState,
  resolveTicket,
  runMain,
  writeState,
} from "./_helpers.mjs";

function main() {
  const { values, positionals } = parseArgs({
    options: {
      ticket: { type: "string" },
    },
    allowPositionals: true,
    strict: true,
  });

  if (positionals.length > 1) {
    fail("Usage: node cache_triage.mjs <TICKET> [--ticket KEY]  (JSON payload on stdin)");
  }

  const ticket = resolveTicket(values.ticket ?? positionals[0]);

  let raw;
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch (e) {
    fail(`ERROR: could not read triage JSON from stdin: ${e.message}`);
  }
  if (!raw || raw.trim() === "") {
    fail(
      "ERROR: no triage JSON on stdin. Pipe it via a quoted heredoc, e.g.\n" +
        "  node cache_triage.mjs <KEY> <<'TRIAGE_EOF'\n  { ... }\n  TRIAGE_EOF"
    );
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    fail(`ERROR: stdin is not valid JSON: ${e.message}`);
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    fail("ERROR: triage data must be a JSON object.");
  }

  const state = readState(ticket);
  state.triage_data = data;
  writeState(state, ticket);

  ok(`Cached triage_data for ${ticket} (${raw.length} bytes from stdin).`);
  return 0;
}

runMain(main);
