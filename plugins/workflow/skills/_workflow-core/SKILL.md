---
name: workflow-core
description: Shared spine used by every role-skill (planner, developer, reviewer). Holds state schema, gate logic, path conventions, and standard chat summary format. Not invoked directly — referenced by role-skills and by role-agents in their prompts.
---

# Workflow Core

Shared infrastructure for the role-based frontend workflow. Three role-agents (planner, developer, reviewer) own three role-skills, all built on this core.

## Role / phase mapping

The state machine tracks 6 phases internally for granularity, grouped into 3 roles:

| Role | Phases | Skill |
|------|--------|-------|
| planner | 1 (context), 2 (plan) | planner-skill |
| developer | 3 (tests), 4 (code) | developer-skill |
| reviewer | 5 (review), 6 (push) | reviewer-skill |

Gates fire after phases 2, 3, 4, 5, and 6 — five gates total. Within a role, the agent continues across its internal phase boundary without changing context (e.g., the developer writes tests, gates, then implements after approval — same agent, two artifacts).

## Workspace layout

All artifacts live in `.claude/workflow/<TICKET-KEY>/`:

```
state.json              ← machine-readable workflow state (the spine)
context.md              ← planner output (phase 1)
plan.md                 ← planner output (phase 2)
tests-written.md        ← developer output (phase 3)
ac-check.md             ← reviewer output (phase 5)
manual-checklist.md     ← reviewer output (phase 5)
push-report.md          ← reviewer output (phase 6 prep — for human approval)
pr-description.md       ← reviewer output (phase 6 — pasted into git host UI)
followups.md            ← any role, lazily
```

See `references/path-conventions.md` for full details.

## State machine

`state.json` is the single source of truth. Schema and lifecycle are in `references/state-schema.md`. Phase status values:

- `pending` → `in_progress` → `complete` → `approved` (or `rejected`)
- Only `approved` unlocks the next phase
- `approved` → `in_progress` requires the `--redo` flag and cascades downstream

## Required scripts

| Script | Purpose |
|--------|---------|
| `init_workflow.py <KEY>` | Create workspace + initial state.json (planner only) |
| `validate_phase.py <N>` | Hard gate: refuse to start phase N if prereqs not met |
| `update_state.py <phase> <status> [--data JSON] [--redo]` | Update state.json atomically |
| `read_state.py [--field PATH]` | Inspect state |

Exit codes for `validate_phase.py`:
- `0` — proceed
- `2` — earlier phases not approved
- `3` — required artifacts missing on disk
- `4` — target phase already approved (redo confirmation needed)

## Redo with cascade

When a developer asks to redo a previously-approved phase:

1. Agent runs `validate_phase.py N` and gets exit 4 with a warning listing which downstream phases will be invalidated.
2. Agent **stops**, summarizes the impact to the user, asks for confirmation, and offers options:
   - Show me the existing artifact (no changes)
   - Redo only this phase (cascade-invalidate downstream)
   - Cancel
3. If user confirms redo: `update_state.py N in_progress --redo` flips downstream `approved` phases to `rejected`. They'll need to be re-run.

This prevents silent state drift — you can't redo an early phase and leave downstream artifacts referencing the stale version.

## Standard chat summary at gate

Every gate ends with the same shape:

```
✅ Gate <N> — <role> finished <phase-name>
📁 Artifacts: <comma-separated paths>
📊 <2–4 phase-specific facts>
⏭️  Next: <one sentence about what comes next + approval prompt>
```

Examples per role/phase in `references/pause-recipe.md`.

## Recognizing approval

Approval signals: "approved", "ok", "looks good", "yes", "proceed", "next", "go", "continue", "ship it", 👍.

Rejection signals: "redo", "revise", "change", "fix this", "not yet".

Ambiguous responses ("hmm", "what about X?") are not approvals — engage with the question.

## What this skill does not do

- Not invoked directly. Role-skills and role-agents reference it.
- Does not do any phase work. Role-skills do.
- Does not interact with Jira, Figma, git, or test runners.
