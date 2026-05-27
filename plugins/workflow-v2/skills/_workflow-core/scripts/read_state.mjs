#!/usr/bin/env node
/**
 * read_state.mjs — Read state.json (whole or one field).
 *
 * Usage:
 *   node read_state.mjs [--ticket FE-1234] [--field PATH]
 *
 * --field uses dot.notation: e.g. --field current_phase
 *                                 --field current_role
 *                                 --field phases.2_plan.status
 *                                 --field data.related_tickets.design
 *
 * Output is JSON for objects/arrays, raw value for scalars.
 */

import { parseArgs } from "node:util";

import { fail, readState, resolveTicket, runMain } from "./_helpers.mjs";

function lookup(state, dotted) {
  let cur = state;
  for (const part of dotted.split(".")) {
    if (cur !== null && typeof cur === "object" && !Array.isArray(cur) && part in cur) {
      cur = cur[part];
    } else {
      fail(`ERROR: field ${JSON.stringify(dotted)} not found in state.`);
    }
  }
  return cur;
}

function main() {
  const { values } = parseArgs({
    options: {
      ticket: { type: "string" },
      field: { type: "string" },
    },
    allowPositionals: false,
    strict: true,
  });

  const ticket = resolveTicket(values.ticket);
  const state = readState(ticket);

  if (values.field) {
    const val = lookup(state, values.field);
    if (val !== null && typeof val === "object") {
      process.stdout.write(JSON.stringify(val, null, 2) + "\n");
    } else {
      process.stdout.write(String(val) + "\n");
    }
  } else {
    process.stdout.write(JSON.stringify(state, null, 2) + "\n");
  }
  return 0;
}

runMain(main);
