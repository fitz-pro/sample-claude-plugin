# State Schema (`state.json`)

Single source of truth. Lives at `.claude/workflow/<TICKET-KEY>/state.json`.

## Full schema

```json
{
  "ticket": "FE-1234",
  "title": "User profile dropdown",
  "created_at": "2026-04-30T08:00:00Z",
  "updated_at": "2026-04-30T10:42:13Z",
  "current_phase": 4,
  "current_role": "developer",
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

## Status values

| Value | Meaning |
|-------|---------|
| `pending` | Hasn't started (default) |
| `in_progress` | Started, artifact not yet written |
| `complete` | Artifact written, awaiting approval |
| `approved` | User confirmed; downstream may proceed |
| `rejected` | User asked to redo; will be re-run |

## Lifecycle rules

- `pending → in_progress` — phase starts (gate must pass)
- `in_progress → complete` — phase finishes writing artifacts
- `complete → approved` — user approves
- `complete → rejected` — user asks to revise
- `rejected → in_progress` — agent re-runs the phase
- `approved → in_progress` — **only with `--redo`**, cascades downstream

## Redo cascade

When `update_state.py N in_progress --redo` is called:
- Phase N flips to `in_progress` with a `redo_at` timestamp
- All phases `>N` that were `approved` flip to `rejected` with `rejected_reason: "cascade: phase N redone"`
- `current_phase` resets to N

This ensures downstream artifacts can't silently reference a stale upstream artifact.

## Atomic updates

`update_state.py` reads → mutates → writes via tmp file + `os.replace`. No partial writes. Concurrent writes are last-write-wins (don't run two updates simultaneously).

## Adding phase-specific data

Pass `--data` with a JSON object; merges shallowly into `data`:

```bash
python _workflow-core/scripts/update_state.py 1 complete \
  --data '{"related_tickets":{"design":"DESIGN-1234"},"figma_urls":["https://..."]}'
```

Nested dicts merge one level deep.
