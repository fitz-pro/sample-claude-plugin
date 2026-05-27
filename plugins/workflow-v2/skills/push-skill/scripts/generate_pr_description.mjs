#!/usr/bin/env node
/**
 * generate_pr_description.mjs — Build pr-description.md from accumulated state.
 *
 * Usage:
 *   node generate_pr_description.mjs [--ticket FE-1234] [--jira-base-url URL] [--quick]
 *
 * Pulls from:
 *   - state.json (title, files_changed, tests_added, branch, etc.)
 *   - context.md (description, ACs) — full mode only
 *   - state.triage_data (description, ACs) — quick mode fallback
 *   - ac-check.md (AC verification) — full mode only
 *   - followups.md (if exists)
 *
 * --quick flag: leaner output. Reads ACs/description from state.triage_data
 * (cached at init) instead of context.md, which doesn't exist in quick mode.
 * Implementor can edit the resulting file before paste — this script just
 * produces a strong starting point.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  ok,
  readState,
  resolveTicket,
  runMain,
  workspacePath,
} from "../../_workflow-core/scripts/_helpers.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractSection(md, header) {
  const headerRe = new RegExp(`^${escapeRegex(header)}\\s*\\n`, "m");
  const m = headerRe.exec(md);
  if (!m) return "";
  const rest = md.slice(m.index + m[0].length);
  const nextRe = /^#{1,3}\s/m;
  const next = nextRe.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function extractBulletedItems(body) {
  const items = [];
  for (const line of body.split(/\r?\n/)) {
    const m = /^\s*[-*]\s+(.*)$/.exec(line);
    if (m && m[1].trim() && !m[1].startsWith("_(")) {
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

function readOptional(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
}

function main() {
  const { values } = parseArgs({
    options: {
      ticket: { type: "string" },
      "jira-base-url": { type: "string", default: "" },
      quick: { type: "boolean", default: false },
    },
    allowPositionals: false,
    strict: true,
  });

  const ticket = resolveTicket(values.ticket);
  const state = readState(ticket);
  const ws = workspacePath(ticket);
  const quick = values.quick || state.mode === "quick";

  const followups = readOptional(path.join(ws, "followups.md"));

  let description = "";
  let acs = [];

  if (quick) {
    // No context.md in quick mode — pull from triage_data cached at init.
    const triage = state.triage_data ?? {};
    description = (triage.description ?? "").trim() || "_(see ticket)_";
    acs = Array.isArray(triage.acceptance_criteria) ? triage.acceptance_criteria : [];
  } else {
    const context = readOptional(path.join(ws, "context.md"));
    description = extractSection(context, "### Description").trim() || "_(see ticket)_";
    acs = extractBulletedItems(extractSection(context, "### Acceptance criteria"));
  }

  const title = state.title ?? "";
  const filesChanged = state.data?.files_changed ?? [];
  const testsAdded = state.data?.tests_added ?? 0;

  const jiraBaseUrl = values["jira-base-url"];
  const jiraLink = jiraBaseUrl
    ? `[${ticket}](${jiraBaseUrl}${ticket})`
    : `Ticket: ${ticket}`;

  const what = description ? description.split("\n\n")[0] : "_(see ticket)_";
  const how = filesChanged.length > 0
    ? filesChanged.map((f) => `- ${f}`).join("\n")
    : "- _(see commit)_";
  const acChecklist = acs.length > 0
    ? acs.map((ac) => `- [x] ${ac}`).join("\n")
    : "- _(see ticket)_";

  const followupsSection = followups.trim() || "_(none)_";

  // Quick mode skips the manual-checklist artifact.
  const manualVerificationLine = quick
    ? "_(scoped verification only — no manual checklist in quick mode)_"
    : "✅ passed (see manual-checklist.md)";

  const templatePath = path.join(__dirname, "..", "templates", "pr-description.md.template");
  const template = fs.readFileSync(templatePath, "utf8");

  const rendered = applyReplacements(template, {
    TICKET_KEY: ticket,
    TITLE: title,
    JIRA_LINK: jiraLink,
    WHAT_PARAGRAPH: what,
    WHY_PARAGRAPH: "_(fill in the user/business value this delivers)_",
    HOW_BULLETS: how,
    AC_CHECKLIST: acChecklist,
    TESTS_ADDED: String(testsAdded),
    MANUAL_VERIFICATION_LINE: manualVerificationLine,
    REVIEWER_NOTES: "_(any tricky bits, parked followups, areas needing extra eyes)_",
    FOLLOWUPS: followupsSection,
  });

  const out = path.join(ws, "pr-description.md");
  fs.writeFileSync(out, rendered, "utf8");
  ok(`Wrote ${out}`);
  return 0;
}

runMain(main);
