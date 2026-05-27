#!/usr/bin/env node
/**
 * fill_context.mjs — Render context.md from structured Jira/Figma data.
 *
 * Claude calls this AFTER fetching from Jira/Figma MCPs. The normalized data
 * JSON is read from STDIN (no temp file); this script fills the template and
 * writes context.md.
 *
 * Usage (pipe the JSON via a quoted heredoc so quotes/newlines/`$` stay literal):
 *   node fill_context.mjs --ticket FE-1234 <<'CTX_EOF'
 *   { ...normalized data... }
 *   CTX_EOF
 *
 * Why stdin: avoids leaving a temporary `*-full-context.json` behind and dodges
 * shell-escaping of the ticket description (same pattern as cache_triage.mjs).
 *
 * Why a script: deterministic templating with placeholder safety beats Claude
 * re-typing the same structure each time.
 *
 * Open-questions schema (structured form):
 *   Each entry is an object with:
 *     id, text, kind ("choice" | "freeform"), blocker (bool)
 *     options (choice only — list of strings)
 *     resolved (bool, default false), answer (string, present if resolved)
 *
 *   The template renders three buckets:
 *     - Resolved this session  — entries with resolved=true (answers shown)
 *     - Outstanding blockers   — entries with blocker=true and resolved=false
 *                                (rendered with [BLOCKER] prefix so the
 *                                developer's check_open_questions.mjs finds them)
 *     - Informational defaults — entries with blocker=false and resolved=false
 *                                (the planner provided a default; user can
 *                                override at gate 1)
 *
 * Backward compatibility:
 *   If `open_questions` is a list of strings (legacy format), each string is
 *   treated as a freeform/blocker entry by default. Items already prefixed
 *   `[BLOCKER]` keep the prefix.
 *
 * Input JSON shape (all fields optional except ticket_key, title):
 * {
 *   "ticket_key": "FE-1234",
 *   "title": "...",
 *   ...
 *   "open_questions": [...]   <- list of objects (new) or strings (legacy)
 * }
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  fail,
  ok,
  resolveTicket,
  runMain,
  workspacePath,
} from "../../_workflow-core/scripts/_helpers.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function bullets(items, indent = "") {
  if (!items || items.length === 0) {
    return `${indent}_(none)_`;
  }
  return items.map((item) => `${indent}- ${item}`).join("\n");
}

function numbered(items) {
  if (!items || items.length === 0) {
    return "_(none)_";
  }
  return items.map((item, i) => `${i + 1}. ${item}`).join("\n");
}

function normalizeOpenQuestions(raw) {
  const normalized = [];
  for (const item of raw ?? []) {
    if (typeof item === "string") {
      let text = item.trim();
      let blocker = false;
      if (text.toLowerCase().startsWith("[blocker]")) {
        blocker = true;
        text = text.slice("[BLOCKER]".length).replace(/^[ :\-]+/, "");
      }
      normalized.push({
        kind: "freeform",
        blocker,
        text,
        resolved: false,
      });
    } else if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      const entry = {
        kind: item.kind ?? "freeform",
        blocker: Boolean(item.blocker ?? false),
        text: item.text ?? "",
        resolved: Boolean(item.resolved ?? false),
      };
      if ("answer" in item) {
        entry.answer = item.answer;
      }
      normalized.push(entry);
    }
  }
  return normalized;
}

function renderOpenQuestions(entries) {
  const resolved = [];
  const outstanding = [];
  const informational = [];
  for (const q of entries) {
    const text = q.text ?? "";
    if (q.resolved) {
      const answer = q.answer ?? "";
      resolved.push(answer ? `${text}\n  _Answer:_ ${answer}` : text);
    } else if (q.blocker) {
      outstanding.push(`[BLOCKER] ${text}`);
    } else {
      informational.push(text);
    }
  }
  return [bullets(resolved), bullets(outstanding), bullets(informational)];
}

function applyReplacements(template, replacements) {
  let out = template;
  for (const [key, val] of Object.entries(replacements)) {
    out = out.split(`{{${key}}}`).join(String(val));
  }
  return out;
}

function render(data, template) {
  const design = data.design ?? {};
  const backend = data.backend ?? {};
  const qa = data.qa ?? {};

  const openQuestions = normalizeOpenQuestions(data.open_questions);
  const [oqResolved, oqOutstanding, oqInformational] = renderOpenQuestions(openQuestions);

  const replacements = {
    TICKET_KEY: data.ticket_key ?? "",
    TICKET_TITLE: data.title ?? "",
    DESCRIPTION: data.description ?? "_(no description)_",
    ACCEPTANCE_CRITERIA_BULLETS: bullets(data.acceptance_criteria ?? []),
    DESIGN_TICKET: design.ticket ?? "none",
    FIGMA_URLS_BULLETS: bullets(design.figma_urls ?? []),
    DESIGN_SPECS: design.specs ?? "_(no design ticket)_",
    BACKEND_TICKET: backend.ticket ?? "none",
    BACKEND_BLOCKER: backend.blocker ? "\u26a0\ufe0f YES" : "no",
    API_ENDPOINTS: backend.endpoints ?? "_(no backend ticket)_",
    QA_TICKET: qa.ticket ?? "none",
    QA_TEST_CASES_VERBATIM: numbered(qa.test_cases ?? []),
    OPEN_QUESTIONS_RESOLVED: oqResolved,
    OPEN_QUESTIONS_OUTSTANDING: oqOutstanding,
    OPEN_QUESTIONS_INFORMATIONAL: oqInformational,
  };

  return applyReplacements(template, replacements);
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

  let raw;
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch (e) {
    fail(`ERROR: could not read context payload from stdin: ${e.message}`);
  }
  if (!raw || raw.trim() === "") {
    fail(
      "ERROR: no context JSON on stdin. Pipe it via a quoted heredoc, e.g.\n" +
        "  node fill_context.mjs --ticket <KEY> <<'CTX_EOF'\n  { ... }\n  CTX_EOF"
    );
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    fail(`ERROR: stdin is not valid JSON: ${e.message}`);
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    fail("ERROR: context data must be a JSON object.");
  }
  if (!data.ticket_key) {
    data.ticket_key = ticket;
  }

  const templatePath = path.join(__dirname, "..", "templates", "context.md.template");
  const template = fs.readFileSync(templatePath, "utf8");

  const rendered = render(data, template);
  const outPath = path.join(workspacePath(ticket), "context.md");
  fs.writeFileSync(outPath, rendered, "utf8");

  ok(`Wrote ${outPath}`);
  return 0;
}

runMain(main);
