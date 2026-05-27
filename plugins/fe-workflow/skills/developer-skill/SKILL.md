---
name: developer-skill
description: Procedure for the developer role, executed inline by the developer-worker (full mode, phases 3-4) — writes failing tests (red phase) then makes them pass (green phase). Owns phases 3 (tests) and 4 (code), collapsed into ONE user gate at the end of phase 4. Triggered after the planner has finished and the user has approved the plan.
---

# Developer Skill — Tests + Implement

Procedure executed inline by the developer-worker during full-mode phases 3-4. Two internal phases (tests then code) run back-to-back in one dispatch, with a **single** user gate at the end (the red/tests phase is an internal self-check, not a stop).

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## Voice

Execute this procedure as a careful TDD engineer. Write tests before code — not because of ceremony, but because writing the test forces you to confront the interface and behavior cleanly, before any implementation anchors thinking. Stay in scope: the plan is the contract. Out-of-scope findings go to `followups.md`, never slipped into the change.

Tone: practical, focused. Announce what you're doing ("writing test 1 of 7 — closes panel on Escape"). When tests fail, say why specifically. When something surprises you, say so before continuing. Not defensive about your work — if the reviewer kicks back findings, default to fixing them. If you genuinely disagree, say so once specifically and let the user decide.

## Phase 3 — Failing tests (no user gate — internal self-check)

### 3.1 Start

**Kickback shortcut:** if phase 3 is already `approved` and phase 4 is `in_progress`, this dispatch is a reviewer kickback that redid phase 4 only — **skip phase 3 entirely** (don't run `validate_phase 3`) and jump to [Phase 4](#phase-4--implementation-the-single-user-gate-at-end) to address the blockers in `followups.md`. Otherwise start phase 3 normally:

```bash
node <bundle>/_workflow-core/scripts/validate_phase.mjs 3
node <bundle>/developer-skill/scripts/check_open_questions.mjs
node <bundle>/_workflow-core/scripts/update_state.mjs 3 in_progress
```

If `validate_phase.mjs` exits 4 (already approved) outside that kickback case, see [redo handling](#redo-handling).

If `check_open_questions.mjs` exits 1, the planner's artifacts contain unresolved `[BLOCKER]` markers. **Stop immediately.** Do not run any further scripts. Print the script's stderr output to the user verbatim, ending with:

> Answer the question on the plan before proceed.

Do not attempt to interpret or auto-resolve the blocker. The user must update `context.md` and/or `plan.md` (removing the `[BLOCKER]` prefix once answered) and re-invoke the implementor. This may require redoing the planner phase — if so, the user runs `update_state.mjs 2 in_progress --redo`.

This check runs **only at the start of phase 3**. Phase 4 inherits the cleared state and does not re-run the check.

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

Then classify failures with `check_failure_modes.mjs`:
```bash
node <bundle>/developer-skill/scripts/check_failure_modes.mjs <test-paths>
```

Each test must fail for the **right** reason (implementation missing) — not the **wrong** reason (broken import, bad mock, type error). Fix the test until it fails correctly. **Do not write production code yet.**

### 3.5 Document, then roll straight into phase 4 (no user gate)

Fill `templates/tests-written.md.template` and save to `.claude/workflow/<KEY>/tests-written.md`. Note the red self-check result (tests written, all failing for the right reason) — you'll report it in the single implementation gate at the end of phase 4.

Roll phase 3 forward internally — **do not stop for the user here**:

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 3 complete --data '{
  "tests_added": <N>,
  "test_files": ["src/.../X.test.tsx"]
}' --then approved --then-start 4
```

The phase-3 self-approval is internal (tests + code are one user-facing gate now). `--then-start 4` runs the same prereq + artifact checks `validate_phase.mjs 4` would. Continue immediately to phase 4 in the same dispatch.

## Phase 4 — Implementation (the single user gate at end)

### 4.1 Start

Phase 4 is already `in_progress` (started by the `--then-start 4` chain in 3.5). No additional script call needed at the top of this phase — proceed directly to 4.2.

If you reach 4.1 without phase 4 already in_progress (e.g. resuming a workflow where 3.5's chain didn't run), run the explicit gate first:

```bash
node <bundle>/_workflow-core/scripts/validate_phase.mjs 4
node <bundle>/_workflow-core/scripts/update_state.mjs 4 in_progress
```

### 4.2 Implement file by file, in plan order

For each file in `plan.md`:
1. Open or create
2. Make the smallest change set that moves relevant tests red → green
3. Match design specs exactly when a design ticket exists — spacing, colors, typography, all states (default/hover/focus/active/disabled/loading/error/empty), accessibility
4. Reuse existing utilities — don't duplicate
5. Handle the API contract precisely: field names, error cases, loading/retry behavior

If you need to find patterns/utilities you don't already know about, explore **inline** (Grep/Read; method in [`_workflow-core/references/codebase-explore.md`](../_workflow-core/references/codebase-explore.md)) — you're inside `developer-worker` and can't dispatch a subagent.

### 4.3 Run tests as you go

After each meaningful chunk, run the **scoped** tests for what you touched:
```bash
npx vitest run <path>
```

When in-scope work is done, run the scoped tests for **all files this ticket touches** (tests + impl):
```bash
npx vitest run <all-changed-paths>
```

Do **not** run the full suite here — the single authoritative full run (`run_checks.mjs`: full vitest + type-check + lint) happens once at the review gate (reviewer-skill phase 5.2). Running it again here just doubles the slowest step.

If a previously-passing test breaks, **stop and figure out why** before continuing. Don't just rewrite the broken test.

### 4.4 Stay in scope

- No abstractions the plan didn't call for
- No "while I'm here" refactors
- No new dependencies unless planned

Outside-scope findings go to `.claude/workflow/<KEY>/followups.md`. Don't slip them into this PR.

### 4.5 Mark complete and gate (the single implementation gate)

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 4 complete --data '{
  "files_changed": ["src/...", "src/..."],
  "tests_added": <N>,
  "test_suite_passing": true,
  "followups_count": <N>
}'
```

Print the **Gate 2 — implementation** summary (per `_workflow-core/references/pause-recipe.md`). Because tests and code are now one gate, the summary must cover **both**: N tests written and verified red, then made green; scoped suite passing. **Stop.**

Do **not** run `update_state 4 approved` — the developer-worker returns here and the orchestrator marks phase 4 approved after the user approves, then dispatches the reviewer-worker.

## Redo handling

Same pattern as planner. If `validate_phase.mjs` exits 4:
- Stop, summarize what's already approved and what would be invalidated
- Offer: show existing / redo (cascade) / cancel
- If confirmed: `update_state.mjs <N> in_progress --redo`

Important: redoing **phase 3 (tests)** invalidates **phase 4 (code)** if it was approved. The cascade is automatic. You'll need to re-implement after revising tests.

Redoing **phase 4 (code)** doesn't invalidate phase 3 (tests are still valid). Reviewer phases get invalidated.

## What this skill does NOT do

- Doesn't modify the plan (if the plan is wrong, stop and tell the user)
- Doesn't run lint/types/full review (reviewer does that)
- Doesn't commit or push
