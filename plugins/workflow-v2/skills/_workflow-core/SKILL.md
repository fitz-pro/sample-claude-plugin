---
name: workflow-core
description: Shared spine used by every role-skill (planner, developer, reviewer, push, quick). Holds state schema, mode + gate logic, path conventions, shared scripts (state machine + run_checks), and standard chat summary format. Not invoked directly — referenced by role-skills and the implementor agent.
---

# Workflow Core

Shared infrastructure for the role-based frontend workflow. One orchestrator agent (`implementor`) dispatches role-skills based on phase and mode, all built on this core.

## Modes and phase mapping

The state machine tracks 6 internal phases for granularity. Mode determines which skill handles them.

| Mode | Owned by | Phases | Gates |
|------|----------|--------|-------|
| Full | planner-skill | 1 (context), 2 (plan) | 1 gate after phase 2 |
| Full | developer-skill | 3 (tests), 4 (code) | 2 gates after phases 3 and 4 |
| Full | reviewer-skill | 5 (review) | 1 gate after phase 5 |
| Full | push-skill | 6 (push) | 1 gate before push |
| Quick | (none, pre-skipped) | 1, 2, 5 | — |
| Quick | quick-skill | 3+4 (collapsed) | 1 user gate |
| Quick | push-skill | 6 | 1 user gate before push |

Phase 6 is owned by push-skill in both modes (since v2.2). Phase 3 in quick mode is updated alongside phase 4 so the state machine stays consistent (quick-skill creates a stub `tests-written.md` to satisfy the phase-4 validate check).

## Workspace + paths

All artifacts live in `.claude/workflow/<TICKET-KEY>/`. See [`references/path-conventions.md`](references/path-conventions.md) for the full layout. Quick-mode workspaces only produce `state.json`, `tests-written.md` (stub), `push-report.md`, and `pr-description.md`.

## State machine

`state.json` is the single source of truth. Full schema + lifecycle in [`references/state-schema.md`](references/state-schema.md).

Phase status values: `pending` → `in_progress` → `complete` → `approved` (or `rejected`). `skipped` is a terminal status set at init for quick-mode bypassed phases. Only `approved` or `skipped` satisfies a prereq for the next phase. `approved` → `in_progress` requires `--redo` and cascades downstream.

## Required scripts

Four scripts under `_workflow-core/scripts/`. Each role-skill calls these directly:

- `init_workflow.mjs <KEY>` — create workspace + initial state.json
- `validate_phase.mjs <N>` — hard gate before starting phase N
- `update_state.mjs <phase> <status>` — atomic transition (supports `--data`, `--top-data`, `--redo`, `--then`, `--then-start`)
- `read_state.mjs` — inspect state
- `run_checks.mjs` — run vitest + type-check + lint (shared with reviewer + push)

Detailed flag reference: [`references/required-scripts.md`](references/required-scripts.md).

## Redo with cascade

When a user asks to redo a previously-approved phase:

1. Implementor runs `validate_phase.mjs N` and gets exit 4 with a warning listing which downstream phases will be invalidated.
2. Implementor **stops**, summarizes the impact, asks for confirmation, and offers options: show existing artifact / redo with cascade / cancel.
3. On confirmation: `update_state.mjs N in_progress --redo` flips downstream `approved` phases to `rejected`. `skipped` phases are not affected.

**Escalating quick → full for a phase**: same mechanism. To un-skip phase 2 in a quick-mode workspace, run `update_state.mjs 2 in_progress --redo`.

## Standard chat summary at gate

Every gate ends with the same 4-line summary. Format spec + per-gate examples in [`references/pause-recipe.md`](references/pause-recipe.md).

## Recognizing approval

Approval signals: "approved", "ok", "looks good", "yes", "proceed", "next", "go", "continue", "ship it", 👍.

Rejection signals: "redo", "revise", "change", "fix this", "not yet".

Ambiguous responses ("hmm", "what about X?") are not approvals — engage with the question.

## What this skill does not do

- Not invoked directly. Role-skills and the implementor agent reference it.
- Does not do any phase work. Role-skills do.
- Does not interact with Jira, Figma, git, or test runners.
