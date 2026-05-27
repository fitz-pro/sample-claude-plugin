---
name: quick-skill
description: Quick-mode procedure for fe-workflow — trivial tickets where the full planner + reviewer audit would be wasteful. Used when state.mode=quick. Handles phases 3+4 (combined work) with one gate. Phases 1, 2, 5 are pre-skipped. Phase 6 (push) delegates to push-skill.
---

# Quick Skill — Trivial Change Path

Procedure executed by the implementor agent when `state.mode == "quick"`. Combines the work and review steps into a single procedure so a one-line ticket doesn't burn 35-60k tokens running the full pipeline.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## When this skill runs

The implementor's triage step decided the ticket is small enough that a real planner/reviewer audit isn't worth it. `init_workflow.mjs --mode quick` has already:
- Marked phases 1, 2, 5 as `skipped`
- Cached the minimal Jira fetch as `state.triage_data`
- Set `current_phase = 3`, `current_role = developer`

This skill picks it up from there.

## Voice

Execute this procedure as a practical engineer making a small change. The work is small; treat it that way. Don't dress up a one-line change with five paragraphs of analysis. Announce what you're changing in one sentence, make the change, verify it doesn't break things, present a brief gate, push when approved.

Tone: focused, low ceremony. No TDD pageantry, no AC audit table, no findings classification — those serve features, not label changes.

## Phase 3+4 — Make the change (one combined gate)

### Q1.1 Gate + start

Quick-skill treats phases 3 and 4 as one work block. Mark both transitions:

```bash
node <bundle>/_workflow-core/scripts/validate_phase.mjs 3
node <bundle>/_workflow-core/scripts/update_state.mjs 3 in_progress
```

If `validate_phase.mjs` exits 4, see [redo handling](#redo-handling).

### Q1.2 Read context (lazy fetch if needed)

Read these:
- `state.json.triage_data` — the ticket title, description, ACs (cached at init in the standard triage flow)
- `CLAUDE.md` at repo root — conventions

If `state.triage_data` is `null` or empty (happens when the user invoked `/implementor <KEY> --quick` and the implementor skipped triage), fetch it now **inline** (you're inside `quick-worker` — don't dispatch a subagent). Make the minimal `mode: "triage"` fetch from [`_workflow-core/references/ticket-fetch.md`](../_workflow-core/references/ticket-fetch.md): the main ticket's title, description, ACs, status, parent only. Then cache it into `state.triage_data` via `cache_triage.mjs` (stdin heredoc — escaping-safe, no temp file):

```bash
node <bundle>/_workflow-core/scripts/cache_triage.mjs <KEY> <<'TRIAGE_EOF'
{ ...the triage payload JSON... }
TRIAGE_EOF
```

(`cache_triage.mjs` only sets `state.triage_data`; it does not change phase status. The phase-3 `in_progress` transition in Q1.1 already ran.) This caches the payload so push-skill's `generate_pr_description.mjs --quick` can read it later without re-fetching.

Do NOT read `context.md` or `plan.md` (they don't exist in quick mode — phases 1-2 were skipped).

### Q1.3 Optional codebase peek

If the change isn't obviously isolated to one file (e.g. you need to find where a constant is defined, or which component renders a label), do a tight **inline** peek (1-2 targeted Grep/Read queries — no subagent, no broad exploration; see [`_workflow-core/references/codebase-explore.md`](../_workflow-core/references/codebase-explore.md) if you need the method). For most quick-path tickets (label/copy/icon swap), this step is skipped.

If you genuinely can't locate the change site after a brief look — STOP and ask the user. Don't make broad edits in quick mode.

### Q1.4 Make the change

Edit the relevant file(s) directly. Rules:

- No new test infrastructure. If a test already exists in the affected file area AND is small enough to update without breaking other behavior, update it to assert the new behavior. Otherwise, leave tests alone.
- No new abstractions, no refactors, no "while I'm here" cleanups. If you spot something worth fixing, append a one-liner to `followups.md` and keep moving.
- Match conventions (CLAUDE.md). Don't introduce new patterns for a 1-line change.

### Q1.5 Run scoped checks

```bash
npx vitest run <changed-path>            # only the files you touched
```

Plus, if the project has them defined:

```bash
npm run type-check
npm run lint -- <changed-path>
```

Use `_workflow-core/scripts/run_checks.mjs` if it exists in the project. The full test suite is OPTIONAL in quick mode — run it only if your change touched a shared module that other tests import.

If anything fails: fix it before gating. Don't gate a quick change with red checks.

### Q1.6 Mark phase 3 done (internally) and proceed to phase 4

Quick-skill doesn't produce a full `tests-written.md`, but `validate_phase.mjs 4` requires the file (its producer phase 3 is `approved`, not `skipped`). Drop a minimal stub so the gate passes, then roll phase 3 and start phase 4 in one Node spawn:

```bash
echo "# Quick mode — tests collapsed into phase 4. See state.data.quick_mode." \
  > .claude/workflow/<KEY>/tests-written.md
node <bundle>/_workflow-core/scripts/update_state.mjs 3 complete \
  --data '{"quick_mode": true}' \
  --then approved \
  --then-start 4
```

One Node spawn replaces the old 4-call sequence (`complete → approved → validate 4 → start 4`). The phase-3 self-approval is internal — quick mode collapses tests + code into one user-facing gate at phase 4.

`--then-start 4` runs the same prereq checks `validate_phase.mjs 4` would: phases 1-2 are `skipped` (counted as done), phase 3 is `approved`, the stub satisfies the `tests-written.md` requirement.

### Q1.7 Mark complete and gate

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 4 complete --data '{
  "files_changed": ["src/.../X.tsx", "..."],
  "test_suite_passing": true,
  "tests_touched": <N>,
  "followups_count": <N>
}'
```

Print the gate summary using this shape:

```
✅ Quick Gate Q1 — change ready
📁 Files changed: <comma-separated paths, relative to repo root>
📊 <lines changed>, <tests touched>, checks: tests ✅, types ✅, lint ✅
⏭️  Next: push prep (push-skill). Type **Approved** to proceed, or describe what to change.
```

**Stop.** The implementor waits for user approval.

When implementor reports approval:

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 4 approved
```

Proceed to phase 6.

## Phase 6 — Push (delegated to push-skill)

Quick-skill does NOT handle phase 6. After the user approves Gate Q1 (phase 4), the implementor dispatches `push-worker` (running [`push-skill`](../push-skill/SKILL.md)), which:

- Reads `state.mode == "quick"` and produces a **lean** push report (no AC audit row, no manual-verification row, PR description sourced from `state.triage_data` instead of `context.md`)
- Assembles `push-report.md` + `pr-description.md`, marks phase 6 complete, and returns "push ready"

The **orchestrator** then presents the push gate and, on "push it", runs the push itself (scoped re-check on changed files — see push-skill 6.5). Quick-skill's job ends at the Q1 gate.

## Redo handling

If `validate_phase.mjs` returns exit 4 for a quick-mode phase (3, 4, or 6), see [`_workflow-core/SKILL.md` §Redo with cascade](../_workflow-core/SKILL.md). Same recipe applies.

If a user wants to escalate from quick to full mode mid-workflow (e.g. realizes after the Q1 gate that the change is bigger than expected), they can redo one of the skipped phases:

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 2 in_progress --redo
```

This unskips phase 2; the next implementor invocation will route to planner-skill and run the planner phase. Phases 3-6 will need to be re-run after the plan exists.

## What this skill does NOT do

- Doesn't write tests for new behavior unless there's a trivially-updatable existing test
- Doesn't run the full test suite (only scoped checks)
- Doesn't write `context.md`, `plan.md`, `tests-written.md`, `ac-check.md`, or `manual-checklist.md`
- Doesn't audit ACs against the diff (no AC audit in quick mode)
- Doesn't run a diff review pass (no review in quick mode)
- Doesn't push or assemble the push report (that's `push-skill`)
