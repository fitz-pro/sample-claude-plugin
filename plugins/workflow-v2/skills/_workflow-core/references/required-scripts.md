# Required Scripts

The four state-machine scripts under `_workflow-core/scripts/`. Every role-skill calls these. All accept `--ticket KEY` (auto-detected from `current_phase` workspaces if omitted).

## `init_workflow.mjs <KEY>`

Create the workspace + initial `state.json`.

Flags:
- `--mode quick|full` — defaults to `full`. Quick pre-skips phases 1, 2, 5.
- `--title "<title>"` — title for `state.title`. Required.
- `--triage-data <path-to-json>` — cache triage payload at `state.triage_data`. Optional in quick mode (quick-skill will lazy-fetch in Q1.2 if missing).

## `validate_phase.mjs <N>`

Hard gate: refuse to start phase N if prereqs aren't met. Treats `skipped` as done.

Exit codes:
- `0` — proceed
- `2` — earlier phases not satisfied (need `approved` or `skipped`)
- `3` — required artifacts missing on disk (only counts artifacts whose producing phase wasn't skipped)
- `4` — target phase is already `approved` or `skipped` (redo confirmation needed)

## `update_state.mjs <phase> <status>`

Atomic state transition.

Flags:
- `--data JSON` — merge into `state.data` (nested workflow data).
- `--top-data JSON` — set top-level state fields. Whitelist: `title`, `triage_data`. Used by quick-skill Q1.2 for lazy-fetched triage data.
- `--redo` — only valid when target phase is `approved` or `skipped` and the new status is `in_progress`. Cascade-rejects downstream `approved` phases.
- `--then <status>` — apply another transition on the SAME phase. Repeatable. All chain steps validate against the transition graph; on failure, state.json is not modified.
- `--then-start <N>` — after the chain on the primary phase, validate prereqs for phase N (same logic as `validate_phase.mjs`) and flip it to `in_progress`. Inherits exit codes 2/3/4 from validate semantics.

The chain flags (`--then`, `--then-start`) let role-skills collapse multi-spawn phase boundaries into one Node call. Example: `update_state.mjs 1 complete --then approved --then-start 2` replaces 4 spawns with 1 (worth ~1s on Windows).

`--redo` is mutually exclusive with `--then` / `--then-start`.

## `read_state.mjs`

Inspect state.

Flags:
- `--ticket KEY` — explicit ticket key.
- `--field path.to.field` — print only that field. Examples: `phases.1_context.status`, `current_phase`, `triage_data.title`. Without `--field`, prints the whole JSON.

## `run_checks.mjs`

Run automated checks (vitest, type-check, lint). Used by reviewer-skill phase 5 and push-skill pre-push. Not part of the state machine but lives in `_workflow-core/scripts/` because it's shared between skills.

Exit code is 0 on green, nonzero on any failed check.
