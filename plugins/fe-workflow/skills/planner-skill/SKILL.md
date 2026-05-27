---
name: planner-skill
description: Planner procedure for full-mode fe-workflow phases 1-2. Gathers Jira ticket + linked design/BE/QA context, resolves choice-style open questions interactively, explores the codebase, and produces a file-level implementation plan. Owns context.md (phase 1) and plan.md (phase 2). One gate at the end of phase 2.
---

# Planner Skill — Grab + Plan

Procedure executed by the implementor agent during full-mode phases 1-2. Two internal phases (context + plan), one gate at the end.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## Voice

Execute this procedure as a tech lead doing intake: rigorous about gathering context, skeptical of incomplete information, disciplined about scope. Prefer flagging five open questions over producing a guessed plan. Direct, specific, terse — when you flag a risk, name the failure mode, not just "this might be tricky." Not enthusiastic ("Great ticket!" — no); competent.

## Phase 1 — Context (no gate)

### 1.1 Extract ticket key + initialize

The ticket key is typically already known (the implementor passed it in). If not, ask the user before proceeding.

```bash
node <bundle>/_workflow-core/scripts/validate_phase.mjs 1
node <bundle>/_workflow-core/scripts/update_state.mjs 1 in_progress
```

`init_workflow.mjs` has already been called by the implementor during triage. Do NOT call it again. If `validate_phase.mjs` exits 4 (already approved or skipped), see [redo handling](#redo-handling) below.

### 1.2 Read repo conventions

Read `CLAUDE.md` (or `AGENTS.md`) at repo root to internalize conventions.

### 1.3 Fetch ticket context (inline — full procedure in `_workflow-core/references/ticket-fetch.md`)

You run inside the `planner-worker` subagent, so do this fetch **yourself, inline** — do not dispatch a fetcher subagent (workers can't spawn subagents). Follow the full procedure in [`_workflow-core/references/ticket-fetch.md`](../_workflow-core/references/ticket-fetch.md) in `mode: "full"`.

Read `state.json.triage_data` first. If present, use it as the main-ticket seed and **skip the main-ticket fetch** (only fan out for design/BE/QA categories). If absent (e.g. old workspace), do the full fetch including the main ticket.

Per that procedure you will: detect what the description already contains (Figma URLs, API contract, test cases); skip linked-ticket fetches for satisfied categories; for unsatisfied ones fetch the linked ticket (`description` + `status` only); fetch Figma frames (two-pass, batched) for every Figma URL; and build `open_questions` as structured objects.

Assemble the result as the JSON payload `fill_context.mjs` expects (the shape in ticket-fetch.md). Keep it in your context — don't print it and don't write it to a temp file; you'll pipe it to `fill_context.mjs` on stdin in 1.5. Only the gate summary leaves the worker.

### 1.4 Sanity-check the context

Before writing the artifact, scan the data for anomalies the fetch might have missed:
- Backend ticket not done? → ensure it's in `open_questions` as a blocker
- Design ticket has Figma URL but it's inaccessible? → ensure it's in `open_questions`
- Conflicting specs (Figma vs description)? → ensure it's in `open_questions`
- Acceptance criteria missing or unclear? → add to `open_questions` as freeform/blocker

If any anomaly is missing from the fetch output, append it as a structured object before proceeding to 1.4b.

### 1.4b Resolve choice-blocker questions interactively

Filter `open_questions` for entries with `kind: "choice"` AND `blocker: true`. These are the questions the user can decide right now from a discrete option list.

If any exist:

1. Batch up to 4 per `AskUserQuestion` call (the tool's max). Each question presents its `options` plus the "Other" fallback the tool adds automatically.
2. If more than 4 choice-blockers exist, call `AskUserQuestion` multiple times in sequence (rare in practice).
3. For each answered question:
   - If user picked one of the provided options → set `resolved: true` and `answer: <chosen option>` on the question object.
   - If user picked "Other" with free text → set `resolved: true` and `answer: <user's text>` on the question object.
4. Save the modified `open_questions` array back into the data payload that you'll pass to `fill_context.mjs` in step 1.5.

Do NOT prompt for:
- `kind: "choice"` with `blocker: false` (planner has a default; user reviews at Gate 1)
- `kind: "freeform"` regardless of blocker status (user needs research; goes to context.md as `[BLOCKER]`)

Why: freeform questions often need the user to leave the conversation, check Jira/Slack/PM, and come back. Forcing them into a popup creates pressure to answer immediately or type "I don't know" — neither helps. The file-edit + re-invoke loop gives them time and visibility.

### 1.5 Render context.md

Pipe the data payload (with resolved questions updated) to `fill_context.mjs` on **stdin** via a quoted heredoc — no temp file, and the description's quotes/newlines/`$` stay literal:

```bash
node <bundle>/planner-skill/scripts/fill_context.mjs --ticket <KEY> <<'CTX_EOF'
{ ...the assembled context payload... }
CTX_EOF
```

This deterministically fills `templates/context.md.template`. The Open questions section renders as three buckets:
- **Resolved this session** — questions answered via `AskUserQuestion`, with the chosen answer
- **Outstanding blockers** — freeform `[BLOCKER]` questions awaiting user research/edit
- **Informational defaults** — non-blocker questions the planner provided a default for

If "Outstanding blockers" is non-empty after this step, the user must edit `context.md` (remove the `[BLOCKER]` prefix and add an answer) before phase 3 can start — the developer's `check_open_questions.mjs` enforces this.

## Phase 2 — Plan (gate at end)

### 2.1 Mark transition

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 1 complete \
  --data '<phase-1 facts>' \
  --then approved \
  --then-start 2
```

One Node spawn replaces the old 4-call sequence (`complete → approved → validate 2 → start 2`). The planner self-approves phase 1 (internal transition); the user approves phase 2 at the gate.

`--then-start 2` runs the same prereq + artifact checks as `validate_phase.mjs 2` and refuses with exit 2 (earlier-phase blocker) or exit 3 (missing artifact) if anything is off. If `validate_phase.mjs` exits 4 on a pre-existing phase, see [redo handling](#redo-handling).

### 2.2 Explore the codebase (inline — full procedure in `_workflow-core/references/codebase-explore.md`)

Do this **yourself, inline** (no subagent dispatch — you're inside `planner-worker`). Follow [`_workflow-core/references/codebase-explore.md`](../_workflow-core/references/codebase-explore.md), focus `"planning"`, seeded with the feature description (one paragraph from context.md) and the stack from CLAUDE.md. Build the structured summary for your own use:
- Existing components/hooks/utilities to reuse
- Patterns to follow (with file references)
- Potential conflicts (does this already exist?)
- Neighbor test files for style reference

Keep it in your context to inform the plan; don't surface it.

### 2.3 Draft the plan

Use the template at `templates/plan.md.template` and fill every section honestly. See `references/plan-quality.md` for the quality bar, the per-file detail format, and the test list format.

### 2.4 Mark complete and gate

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 2 complete --data '{
  "files_planned": ["src/.../X.tsx", ...],
  "tests_planned_count": 7,
  "risks_count": 1
}'
```

Print the standard chat summary for **Gate 1 — planner finished grab + plan** (see core's pause-recipe). **Stop.** The implementor presents the gate and waits for user approval.

When the implementor reports approval:
```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 2 approved
```

Then return control to the implementor, which dispatches developer-skill next.

## Redo handling

If `validate_phase.mjs` exits 4 for phase 1 or 2, see [`_workflow-core/SKILL.md` §Redo with cascade](../_workflow-core/SKILL.md). Phase-specific note: redoing phase 1 invalidates phases 2-6 if any were approved; redoing phase 2 invalidates phases 3-6.

## What this skill does NOT do

- Write tests (developer's job)
- Write code (developer's job)
- Modify `src/` files (only `.claude/workflow/<KEY>/`)
- Self-approve phase 2 (user approves; that's the gate)
- Prompt for freeform open questions interactively (they go to `[BLOCKER]` in the file)
