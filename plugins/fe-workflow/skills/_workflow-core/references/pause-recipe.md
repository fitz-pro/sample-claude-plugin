# Pause-for-Approval Recipe

Every gate ends the agent's turn with the same shape. Predictability matters more than personality.

## Format

```
✅ Gate <N> — <role> finished <phase>
📁 Artifacts: <comma-separated paths, relative to repo root>
📊 <2–4 facts, terse>
⏭️  Next: <one sentence about what comes next + approval prompt>
```

Post-push final summary (no approval): swap line 1 to `✅ Pushed`, drop line 2 if irrelevant.

## Rules

- Use the exact emojis. They make the summary skimmable.
- Each fact line under ~120 chars.
- Never substitute a chatty alternative — predictability is the feature.
- Standard summary comes **last** in the turn. Errors, warnings, questions go above it.
- After a gate, **stop**. Don't preempt the next phase.

## Per-gate examples

Full mode has **three** user gates — plan, implementation, push. The review step runs between implementation and push and is **not** a gate unless it finds blockers.

**Gate 1 — plan (planner-worker finished context + plan):**
```
✅ Gate 1 — plan ready
📁 Artifacts: .claude/workflow/FE-1234/{context.md, plan.md}
📊 Linked: DESIGN-1234, BE-1234, QA-1234. Plan: 4 files, 7 tests, 1 risk.
⏭️  Next: developer-worker writes failing tests then implements. Approve plan, or revise?
```

**Gate 2 — implementation (developer-worker finished tests + code in one pass):**
```
✅ Gate 2 — implementation ready
📁 Artifacts: 2 test files + 4 changed files, .claude/workflow/FE-1234/tests-written.md
📊 7 tests written (verified red) → all passing. Scoped suite green. 1 followup parked.
⏭️  Next: automated review (runs without stopping unless it finds blockers). Approve implementation, or revise?
```

**Review — clean (NOT a gate; auto-proceeds to push prep):**
```
✅ Review clean — FE-1234
📁 Artifacts: .claude/workflow/FE-1234/{ac-check.md, manual-checklist.md}
📊 Checks ✅ (tests/types/lint). ACs covered: 4/4. Recommended (parked): 2. Manual checks to run before push: 3.
⏭️  No blockers — proceeding to push prep. Run manual-checklist.md in the browser before you confirm the push.
```

**Review — blocking (IS a stop):**
```
🔴 Review found 1 blocking issue — FE-1234
📁 Artifacts: .claude/workflow/FE-1234/{ac-check.md, manual-checklist.md}; blockers in followups.md
📊 src/UserDropdown.tsx:42 — useEffect missing deps; will infinite-loop.
⏭️  Send back to developer to fix, or override and proceed?
```

**Gate 3 — push (push-worker assembled push-report; orchestrator presents this and waits for "push it"):**
```
✅ Gate 3 — push ready
📁 Artifacts: .claude/workflow/FE-1234/{push-report.md, pr-description.md}
📊 Branch: feature/user-dropdown-FE-1234. 4 files. Commit drafted.
⏭️  Review push-report.md (and run manual-checklist.md). Choose "Push it" to push, or edit the commit first.
```

**After human says "push it":**
```
✅ Pushed
📊 Branch: feature/user-dropdown-FE-1234, 1 commit (sha abc1234). Pushed to origin.
⏭️  Open the PR in your git host UI and paste pr-description.md. Workflow done.
```
