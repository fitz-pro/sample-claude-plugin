---
name: planner-skill
description: Procedure for the planner role. Used by the planner agent to grab a Jira ticket, gather context (linked tickets, Figma specs, API contract, QA cases), explore the codebase, and produce a file-level implementation plan. Owns phases 1 (context) and 2 (plan), gating once at the end. Triggered when the user mentions a ticket key or asks to plan a feature.
---

# Planner Skill — Grab + Plan

Procedure executed by the planner agent. Two internal phases (context + plan), one gate at the end.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## Phase 1 — Context (no gate)

### 1.1 Extract ticket key + initialize

From the user's message, find the ticket key (e.g. `FE-1234`). If not present, ask. Don't proceed without one.

```bash
python <bundle>/_workflow-core/scripts/validate_phase.py 1
python <bundle>/_workflow-core/scripts/init_workflow.py <KEY> --title "<title once known>"
python <bundle>/_workflow-core/scripts/update_state.py 1 in_progress
```

If `validate_phase.py` exits 4 (already approved), see [redo handling](#redo-handling) below.

### 1.2 Read repo conventions

Read `CLAUDE.md` (or `AGENTS.md`) at repo root to internalize conventions.

### 1.3 Dispatch ticket-fetcher subagent

Delegate the wide Jira+Figma fetching to the `ticket-fetcher` subagent. Pass the ticket key and prefix-mapping hints. Wait for structured JSON back.

The subagent:
- Fetches the main ticket (title, description, ACs, status, parent, linked issues)
- **Detects what's already in the description** — Figma URLs, API contract, test cases
- **Skips linked-ticket fetches** for any category satisfied by the main description
- For categories NOT satisfied: fetches the linked ticket (description + status only — no labels, comments, or other metadata)
- Fetches Figma frames via Figma MCP for every Figma URL found (whether from main or linked)

You receive structured data in the shape `fill_context.py` expects. Don't re-fetch.

### 1.4 Sanity-check the context

Before writing the artifact, scan the data for anomalies:
- Backend ticket not done? → flag as blocker in open questions
- Design ticket has Figma URL but it's inaccessible? → flag
- Conflicting specs (Figma vs description)? → flag both, don't pick a side
- Acceptance criteria missing or unclear? → flag

Anomalies go in the **Open questions** section of context.md, not silently dropped.

### 1.5 Render context.md

```bash
python <bundle>/planner-skill/scripts/fill_context.py --data <subagent-output.json>
```

This deterministically fills `templates/context.md.template` from the subagent's JSON.

## Phase 2 — Plan (gate at end)

### 2.1 Mark transition

```bash
python <bundle>/_workflow-core/scripts/update_state.py 1 complete --data '<phase-1 facts>'
python <bundle>/_workflow-core/scripts/update_state.py 1 approved
python <bundle>/_workflow-core/scripts/validate_phase.py 2
python <bundle>/_workflow-core/scripts/update_state.py 2 in_progress
```

The planner self-approves phase 1 (it's an internal transition within the planner's role). The user approves phase 2 at the gate.

### 2.2 Dispatch codebase-explorer subagent

Delegate codebase exploration to the `codebase-explorer` subagent. Pass the feature description (one paragraph from context.md) and stack info. Wait for structured summary back:
- Existing components/hooks/utilities to reuse
- Patterns to follow (with file references)
- Potential conflicts (does this already exist?)
- Neighbor test files for style reference

### 2.3 Draft the plan

Use the template at `templates/plan.md.template` and fill every section honestly. See `references/plan-quality.md` for the quality bar, the per-file detail format, and the test list format.

### 2.4 Mark complete and gate

```bash
python <bundle>/_workflow-core/scripts/update_state.py 2 complete --data '{
  "files_planned": ["src/.../X.tsx", ...],
  "tests_planned_count": 7,
  "risks_count": 1
}'
```

Print the standard chat summary for **Gate 1 — planner finished grab + plan** (see core's pause-recipe). **Stop.**

When user approves:
```bash
python <bundle>/_workflow-core/scripts/update_state.py 2 approved
```

Then hand off — the developer agent picks up next when triggered.

## Redo handling

If `validate_phase.py` exits 4 for phase 1 or 2, the user is asking to redo work that was already approved. **Stop. Do not auto-overwrite.**

Tell the user:
- Which phase is already approved
- Which downstream phases will be invalidated (from the warning output)
- Three options:
  1. Show me the existing artifact (no changes)
  2. Redo this phase (cascade-invalidate downstream)
  3. Cancel

If they confirm redo:
```bash
python <bundle>/_workflow-core/scripts/update_state.py <N> in_progress --redo
```

Then proceed normally from that step.

## What this skill does NOT do

- Write tests (developer's job)
- Write code (developer's job)
- Modify `src/` files (only `.claude/workflow/<KEY>/`)
- Self-approve phase 2 (user approves; that's the gate)
