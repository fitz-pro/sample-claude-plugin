# Required Scripts

The state-machine scripts under `_workflow-core/scripts/`. The command and role-skills call these. All accept `--ticket KEY` (auto-detected from the single workspace under `.claude/workflow/` if omitted).

## `init_workflow.mjs <KEY>`

Create the workspace + initial `state.json` skeleton (`state.triage_data` starts `null`).

Flags:
- `--mode quick|full` — defaults to `full`. Quick pre-skips phases 1, 2, 5.
- `--title "<title>"` — title for `state.title`. Required.

Triage data is NOT passed here anymore — cache it separately with `cache_triage.mjs` (below).

## `cache_triage.mjs <KEY>`

Read a single triage JSON object from **stdin** and store it verbatim at `state.triage_data`. No phase transition. Requires the workspace to exist (run `init_workflow.mjs` first).

Pipe the payload via a quoted heredoc so the description's quotes/apostrophes/newlines/`$` are literal (no escaping, no temp file):

```bash
node cache_triage.mjs FE-1234 <<'TRIAGE_EOF'
{ "mode":"triage", "ticket_key":"FE-1234", "title":"…", "description":"…", "acceptance_criteria":[…] }
TRIAGE_EOF
```

Used by the `/implementor` command after init (full/standard triage) and by `quick-worker` for the lazy fetch (quick-skill Q1.2). Replaces the old `init --triage-data <file>` path (which left an orphaned `*-triage.json`) and the fragile inline `--top-data '{"triage_data":…}'`.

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
- `--top-data JSON` — set top-level state fields inline. Whitelist: `title`, `triage_data`. (For triage data prefer `cache_triage.mjs` via stdin — it avoids shell-escaping the description.)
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

Run automated checks (vitest, type-check, lint). Used by reviewer-skill phase 5 (full, authoritative) and push-skill pre-push (scoped guard). Not part of the state machine but lives in `_workflow-core/scripts/` because it's shared between skills.

Flags:
- `--scope <comma-separated paths>` — narrow the **vitest** run to those files/dirs (`npx vitest run <paths…>`). Type-check and lint stay project-wide (they don't scope cleanly). Use for the pre-push guard, where the full suite already ran at the review gate; omit for the authoritative review check.
- `--skip-tests` / `--skip-types` / `--skip-lint` — skip an individual check.

The full suite should run **once** per workflow (review gate). Don't add unscoped runs elsewhere.

Exit code is 0 on green, nonzero on any failed check.
