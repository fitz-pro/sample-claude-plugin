# Path Conventions

All paths relative to **repo root** (the directory containing `.git`).

## Workspace root

```
.claude/workflow/<TICKET-KEY>/
```

`<TICKET-KEY>` is uppercase. Scripts uppercase the key on entry.

## Artifact paths

| Path | Phase | Producer (role) |
|------|-------|-----------------|
| `state.json` | all | core |
| `context.md` | 1 | planner |
| `plan.md` | 2 | planner |
| `tests-written.md` | 3 | developer |
| `ac-check.md` | 5 | reviewer |
| `manual-checklist.md` | 5 | reviewer |
| `push-report.md` | 6 (prep) | pusher (push-skill) |
| `pr-description.md` | 6 | pusher (push-skill) |
| `followups.md` | any | any (lazy) |

## Skill bundle paths

```
.claude/skills/
├── _workflow-core/scripts/         ← shared scripts (incl. run_checks.mjs)
├── planner-skill/scripts/          ← planner scripts
├── developer-skill/scripts/        ← developer scripts
├── reviewer-skill/scripts/         ← reviewer scripts (phase 5 only)
├── push-skill/scripts/             ← push scripts (phase 6, both modes)
└── quick-skill/                    ← (no scripts; SKILL.md only)
```

Role scripts find core via `Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"`.

## Auto-detecting the ticket

Most scripts accept `--ticket KEY`; if omitted they look for exactly one subdirectory under `.claude/workflow/` and use it. Two+ workspaces → error, must pass `--ticket`.

## Resolving repo root

Walk up from cwd until `.git` is found. Error out if not in a git repo.
