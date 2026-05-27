#!/usr/bin/env node
/**
 * generate_ac_table.mjs — Build a starter AC audit table.
 *
 * Usage:
 *   node generate_ac_table.mjs [--ticket FE-1234]
 *
 * Reads context.md to extract ACs and QA test cases (verbatim), then writes
 * a starter ac-check.md from the template. Claude fills in "Where satisfied"
 * and the Status column manually after the file is generated.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  ok,
  resolveTicket,
  runMain,
  workspacePath,
} from "../../_workflow-core/scripts/_helpers.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Return the body of the section under `header` (## or ###), up to the next #/##/### header. */
function extractSection(md, header) {
  const headerRe = new RegExp(`^${escapeRegex(header)}\\s*\\n`, "m");
  const m = headerRe.exec(md);
  if (!m) return "";
  const rest = md.slice(m.index + m[0].length);
  const nextRe = /^#{1,3}\s/m;
  const next = nextRe.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function extractBulletedItems(sectionBody) {
  const items = [];
  for (const line of sectionBody.split(/\r?\n/)) {
    const m = /^\s*[-*]\s+(.*)$/.exec(line);
    if (m && m[1].trim() && !m[1].startsWith("_(")) {
      items.push(m[1].trim());
    }
  }
  return items;
}

function extractNumberedItems(sectionBody) {
  const items = [];
  for (const line of sectionBody.split(/\r?\n/)) {
    const m = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (m && m[1].trim()) {
      items.push(m[1].trim());
    }
  }
  return items;
}

function applyReplacements(template, replacements) {
  let out = template;
  for (const [key, val] of Object.entries(replacements)) {
    out = out.split(`{{${key}}}`).join(String(val));
  }
  return out;
}

function main() {
  const { values } = parseArgs({
    options: {
      ticket: { type: "string" },
    },
    allowPositionals: false,
    strict: true,
  });

  const ticket = resolveTicket(values.ticket);
  const ws = workspacePath(ticket);
  const context = fs.readFileSync(path.join(ws, "context.md"), "utf8");

  const acs = extractBulletedItems(extractSection(context, "### Acceptance criteria"));
  const qa = extractNumberedItems(extractSection(context, "## QA test cases"));

  const templatePath = path.join(__dirname, "..", "templates", "ac-check.md.template");
  const template = fs.readFileSync(templatePath, "utf8");

  const acRows = acs.length > 0
    ? acs.map((ac, i) => `| ${i + 1} | ${ac} | _(fill in)_ | _(\u2705/\u26a0\ufe0f/\u274c)_ |`).join("\n")
    : "| - | _(none found)_ | - | - |";

  const qaRows = qa.length > 0
    ? qa.map((q, i) => `| ${i + 1} | ${q} | _(fill in)_ | |`).join("\n")
    : "| - | _(none found)_ | - | - |";

  const rendered = applyReplacements(template, {
    TICKET_KEY: ticket,
    AC_ROWS: acRows,
    QA_ROWS: qaRows,
    AC_COVERED: "_(fill in)_",
    AC_TOTAL: String(acs.length),
    TEST_COUNT: "_(fill in)_",
    QA_AUTO: "_(fill in)_",
    QA_MANUAL: "_(fill in)_",
    QA_SKIPPED: "_(fill in)_",
    OPEN_ISSUES: "_(none, or list here)_",
  });

  const out = path.join(ws, "ac-check.md");
  fs.writeFileSync(out, rendered, "utf8");
  ok(`Wrote ${out}`);
  ok(`  ACs found: ${acs.length}, QA cases found: ${qa.length}`);
  ok("  Now fill in 'Where satisfied' and 'Coverage' columns.");
  return 0;
}

runMain(main);
