# State Schema (`state.json`)

Single source of truth. Lives at `.claude/workflow/<TICKET-KEY>/state.json`.

## Full schema

```json
{
  "ticket": "FE-1234",
  "title": "User profile dropdown",
  "mode": "full",
  "created_at": "2026-04-30T08:00:00Z",
  "updated_at": "2026-04-30T10:42:13Z",
  "current_phase": 4,
  "current_role": "developer",
  "triage_data": {
    "ticket_key": "FE-1234",
    "title": "...",
    "status": "...",
    "parent": "EPIC-100",
    "description": "...",
    "acceptance_criteria": ["...", "..."]
  },
  "phases": {
    "1_context":  { "status": "approved", "completed_at": "...", "approved_at": "..." },
    "2_plan":     { "status": "approved", "completed_at": "...", "approved_at": "..." },
    "3_tests":    { "status": "approved", "completed_at": "...", "approved_at": "..." },
    "4_code":     { "status": "in_progress", "started_at": "..." },
    "5_review":   { "status": "pending" },
    "6_push":     { "status": "pending" }
  },
  "data": {
    "related_tickets": {"design": "DESIGN-1234", "backend": "BE-1234", "qa": "QA-1234"},
    "figma_urls": ["https://figma.com/..."],
    "files_planned": ["src/.../X.tsx", "src/.../X.test.tsx"],
    "tests_added": 7,
    "files_changed": [],
    "branch": null,
    "commit_sha": null,
    "followups_count": 0
  }
}
```

## Top-level fields

| Field | Purpose |
|-------|---------|
| `mode` | `"full"` (default) or `"quick"`. Set at init by the triage step. Determines which worker the orchestrator dispatches. Absent → treated as `"full"` (back-compat). |
| `triage_data` | Cached minimal ticket fetch from the triage step (title, description, ACs, status, parent). `null` at init; written by `cache_triage.mjs` (reads the payload from stdin — not by `init_workflow.mjs`). Reused by phase 1 in full mode (seed for the planner-worker's inline fetch) and by quick-worker (sole source). |

## Status values

| Value | Meaning |
|-------|---------|
| `pending` | Hasn't started (default) |
| `in_progress` | Started, artifact not yet written |
| `complete` | Artifact written, awaiting approval |
| `approved` | User confirmed; downstream may proceed |
| `rejected` | User asked to redo; will be re-run |
| `skipped` | Phase bypassed (quick mode). Counts as "done" for prereq checks. |

## Lifecycle rules

- `pending → in_progress` — phase starts (gate must pass)
- `in_progress → complete` — phase finishes writing artifacts
- `complete → approved` — user approves
- `complete → rejected` — user asks to revise
- `rejected → in_progress` — agent re-runs the phase
- `approved → in_progress` — **only with `--redo`**, cascades downstream
- `pending → skipped` — set at init by `init_workflow.mjs --mode quick` for phases 1, 2, 5

`skipped` is terminal in normal operation. To "un-skip" (escalate quick→full mid-workflow), the user must redo: `update_state.mjs <N> in_progress --redo` to run the skipped phase normally.

## Mode and skipped phases

| Mode | Phase statuses at init |
|------|------------------------|
| `full` | All 6 phases `pending` |
| `quick` | Phases 1, 2, 5 = `skipped`; phases 3, 4, 6 = `pending` |

In quick mode, the orchestrator dispatches `quick-skill` for phases 3+4 (collapsed work phase) and then `push-skill` for phase 6. Push-skill is mode-aware: it reads `state.mode` and renders a lean push report when quick.

For prereq checks: `skipped` is treated as equivalent to `approved`. So `validate_phase.mjs 4` in quick mode passes (phases 1-3 are `skipped` or `pending` — phase 3 advances normally; 1 and 2 are pre-skipped).

## Redo cascade

When `update_state.mjs N in_progress --redo` is called:
- Phase N flips to `in_progress` with a `redo_at` timestamp
- All phases `>N` that were `approved` flip to `rejected` with `rejected_reason: "cascade: phase N redone"`
- `skipped` phases are NOT affected by cascade — they stay skipped (they were bypassed, not approved)
- `current_phase` resets to N

This ensures downstream artifacts can't silently reference a stale upstream artifact.

## Atomic updates

`update_state.mjs` reads → mutates → writes via tmp file + atomic rename. No partial writes. Concurrent writes are last-write-wins (don't run two updates simultaneously).

## Adding phase-specific data

Pass `--data` with a JSON object; merges shallowly into `data`:

```bash
node _workflow-core/scripts/update_state.mjs 1 complete \
  --data '{"related_tickets":{"design":"DESIGN-1234"},"figma_urls":["https://..."]}'
```

Nested dicts merge one level deep.
