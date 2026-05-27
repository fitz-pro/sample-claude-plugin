---
name: developer-skill
description: Procedure for the developer role. Used by the developer agent to write failing tests (red phase) and then make them pass (green phase). Owns phases 3 (tests) and 4 (code), with a gate after each. Triggered after the planner has finished and the user is ready to implement, or when the user explicitly invokes the developer.
---

# Developer Skill — Tests + Implement

Procedure executed by the developer agent. Two internal phases (tests then code), gate after each.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## Phase 3 — Failing tests (gate at end)

### 3.1 Gate + start

```bash
python <bundle>/_workflow-core/scripts/validate_phase.py 3
python <bundle>/developer-skill/scripts/check_open_questions.py
python <bundle>/_workflow-core/scripts/update_state.py 3 in_progress
```

If `validate_phase.py` exits 4 (already approved), see [redo handling](#redo-handling).

If `check_open_questions.py` exits 1, the planner's artifacts contain unresolved `[BLOCKER]` markers. **Stop immediately.** Do not run any further scripts. Print the script's stderr output to the user verbatim, ending with:

> Answer the question on the plan before proceed.

Do not attempt to interpret or auto-resolve the blocker. The user must update `context.md` and/or `plan.md` (removing the `[BLOCKER]` prefix once answered) and re-invoke the developer agent. This may require redoing the planner phase — if so, the user runs `update_state.py 2 in_progress --redo`.

This check runs **only at the start of phase 3**. Once tests are approved (gate 2), phase 4 inherits the cleared state and does not re-run the check.

### 3.2 Re-read plan + conventions

Read `.claude/workflow/<KEY>/plan.md` (TDD strategy + Files to change) and `CLAUDE.md`. Look at 2-3 existing tests in the same area for style — match their imports, render helpers, mock patterns.

### 3.3 Write the test files

For each planned test:
- Vitest: `describe`, `it`, `expect`, `vi.fn()`, `vi.mock()`
- Use the project's existing render / setup utilities
- Test **behavior**, not implementation
- Cover design states when applicable: loading, error, empty, success
- Mock at boundaries (API, modules) — don't reach inside components
- Realistic data shapes matching the API contract from `context.md`
- Clear arrange / act / assert structure per test

See `references/dev-quality.md` for anti-patterns to avoid.

### 3.4 Verify failure modes

Run tests scoped:
```bash
npx vitest run <test-paths>
```

Then classify failures with `check_failure_modes.py`:
```bash
python <bundle>/developer-skill/scripts/check_failure_modes.py <test-paths>
```

Each test must fail for the **right** reason (implementation missing) — not the **wrong** reason (broken import, bad mock, type error). Fix the test until it fails correctly. **Do not write production code yet.**

### 3.5 Document and gate

Fill `templates/tests-written.md.template` and save to `.claude/workflow/<KEY>/tests-written.md`.

```bash
python <bundle>/_workflow-core/scripts/update_state.py 3 complete --data '{
  "tests_added": <N>,
  "test_files": ["src/.../X.test.tsx"]
}'
```

Print **Gate 2 — developer finished tests** summary. **Stop.**

When user approves:
```bash
python <bundle>/_workflow-core/scripts/update_state.py 3 approved
```

Continue to phase 4 (same agent, same context — just the next phase).

## Phase 4 — Implementation (gate at end)

### 4.1 Gate + start

```bash
python <bundle>/_workflow-core/scripts/validate_phase.py 4
python <bundle>/_workflow-core/scripts/update_state.py 4 in_progress
```

### 4.2 Implement file by file, in plan order

For each file in `plan.md`:
1. Open or create
2. Make the smallest change set that moves relevant tests red → green
3. Match design specs exactly when a design ticket exists — spacing, colors, typography, all states (default/hover/focus/active/disabled/loading/error/empty), accessibility
4. Reuse existing utilities — don't duplicate
5. Handle the API contract precisely: field names, error cases, loading/retry behavior

Use the codebase-explorer subagent if you need to find patterns/utilities you don't already know about.

### 4.3 Run tests as you go

After each meaningful chunk:
```bash
npx vitest run <path>
```

When in-scope work is done, run the full suite:
```bash
npx vitest run
```

If a previously-passing test breaks, **stop and figure out why** before continuing. Don't just rewrite the broken test.

### 4.4 Stay in scope

- No abstractions the plan didn't call for
- No "while I'm here" refactors
- No new dependencies unless planned

Outside-scope findings go to `.claude/workflow/<KEY>/followups.md`. Don't slip them into this PR.

### 4.5 Mark complete and gate

```bash
python <bundle>/_workflow-core/scripts/update_state.py 4 complete --data '{
  "files_changed": ["src/...", "src/..."],
  "test_suite_passing": true,
  "followups_count": <N>
}'
```

Print **Gate 3 — developer finished implementation** summary. **Stop.**

When user approves:
```bash
python <bundle>/_workflow-core/scripts/update_state.py 4 approved
```

Hand off to reviewer.

## Redo handling

Same pattern as planner. If `validate_phase.py` exits 4:
- Stop, summarize what's already approved and what would be invalidated
- Offer: show existing / redo (cascade) / cancel
- If confirmed: `update_state.py <N> in_progress --redo`

Important: redoing **phase 3 (tests)** invalidates **phase 4 (code)** if it was approved. The cascade is automatic. You'll need to re-implement after revising tests.

Redoing **phase 4 (code)** doesn't invalidate phase 3 (tests are still valid). Reviewer phases get invalidated.

## What this skill does NOT do

- Doesn't modify the plan (if the plan is wrong, stop and tell the user)
- Doesn't run lint/types/full review (reviewer does that)
- Doesn't commit or push
