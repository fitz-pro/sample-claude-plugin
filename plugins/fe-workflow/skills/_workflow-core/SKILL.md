---
name: workflow-core
description: Shared spine used by every role-skill (planner, developer, reviewer, push, quick). Holds state schema, mode + gate logic, path conventions, shared scripts (state machine + run_checks), and standard chat summary format. Not invoked directly — referenced by role-skills and the implementor agent.
---

# Workflow Core

Shared infrastructure for the role-based frontend workflow. The `/implementor` command (main conversation) dispatches a per-phase **worker subagent** based on phase and mode; each worker executes the matching role-skill procedure in its own disposable context and returns only a gate summary. All built on this core.

## Modes and phase mapping

The state machine tracks 6 internal phases for granularity. Mode determines which **worker** runs them (the worker executes the named role-skill procedure). Full mode has **3 user gates**.

| Mode | Worker | Phases | Gates |
|------|--------|--------|-------|
| Full | planner-worker | 1 (context), 2 (plan) | **Gate 1 — plan** (after phase 2) |
| Full | developer-worker | 3 (tests), 4 (code) | **Gate 2 — implementation** (one gate; phase 3→4 is internal, no stop) |
| Full | reviewer-worker | 5 (review) | **non-gating** — auto-proceeds unless it finds 🔴 blockers (then it stops) |
| Full | push-worker | 6 (push) | **Gate 3 — push** (worker assembles; orchestrator gates on "push it" + runs the push) |
| Quick | (none, pre-skipped) | 1, 2, 5 | — |
| Quick | quick-worker | 3+4 (collapsed) | 1 user gate |
| Quick | push-worker | 6 | 1 push gate (orchestrator-owned, "push it") |

Phase 6 is owned by push-worker in both modes. Phase 3 in quick mode is updated alongside phase 4 so the state machine stays consistent (quick-worker creates a stub `tests-written.md` to satisfy the phase-4 validate check). In full mode, phase 3 is likewise self-approved internally by developer-worker (tests + code are one gate).

## Workspace + paths

All artifacts live in `.claude/workflow/<TICKET-KEY>/`. See [`references/path-conventions.md`](references/path-conventions.md) for the full layout. Quick-mode workspaces only produce `state.json`, `tests-written.md` (stub), `push-report.md`, and `pr-description.md`.

## State machine

`state.json` is the single source of truth. Full schema + lifecycle in [`references/state-schema.md`](references/state-schema.md).

Phase status values: `pending` → `in_progress` → `complete` → `approved` (or `rejected`). `skipped` is a terminal status set at init for quick-mode bypassed phases. Only `approved` or `skipped` satisfies a prereq for the next phase. `approved` → `in_progress` requires `--redo` and cascades downstream.

## Required scripts

Scripts under `_workflow-core/scripts/`. The command and role-skills call these directly:

- `init_workflow.mjs <KEY>` — create workspace + initial state.json skeleton (`triage_data` null)
- `cache_triage.mjs <KEY>` — read a triage JSON object from **stdin** and store it into `state.triage_data` (no phase change; no temp file)
- `validate_phase.mjs <N>` — hard gate before starting phase N
- `update_state.mjs <phase> <status>` — atomic transition (supports `--data`, `--top-data`, `--redo`, `--then`, `--then-start`)
- `read_state.mjs` — inspect state
- `run_checks.mjs` — run vitest + type-check + lint (shared with reviewer + push; supports `--scope`)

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
