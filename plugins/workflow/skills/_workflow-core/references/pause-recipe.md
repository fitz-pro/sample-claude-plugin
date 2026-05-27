# Pause-for-Approval Recipe

Every gate ends the agent's turn with the same shape. Predictability matters more than personality — the user should skim the last 4 lines and know exactly what happened.

## Format

```
✅ Gate <N> — <role> finished <phase>
📁 Artifacts: <comma-separated paths, relative to repo root>
📊 <2–4 facts, terse>
⏭️  Next: <one sentence about what comes next + approval prompt>
```

## Per-gate examples

**Gate 1 — planner finishes context + plan:**
```
✅ Gate 1 — planner finished grab + plan
📁 Artifacts: .claude/workflow/FE-1234/{context.md, plan.md}
📊 Linked: DESIGN-1234, BE-1234, QA-1234. Plan: 4 files, 7 tests, 1 risk.
⏭️  Next: developer agent writes failing tests. Approve plan, or revise?
```

**Gate 2 — developer finishes tests:**
```
✅ Gate 2 — developer finished tests (red phase)
📁 Artifacts: 2 test files, .claude/workflow/FE-1234/tests-written.md
📊 7 tests, all failing for the right reason. QA cases covered: 5/5.
⏭️  Next: developer continues to implementation. Approve tests, or revise?
```

**Gate 3 — developer finishes implementation:**
```
✅ Gate 3 — developer finished implementation (green phase)
📁 Artifacts: 4 files changed (see state.json)
📊 All 7 tests passing. Suite: 312 ✅, 0 ❌. 1 followup parked.
⏭️  Next: reviewer agent audits ACs and prepares manual checklist. Approve, or revise?
```

**Gate 4 — reviewer finishes review:**
```
✅ Gate 4 — reviewer finished review
📁 Artifacts: .claude/workflow/FE-1234/{ac-check.md, manual-checklist.md}
📊 Findings: 0 blocking, 2 recommended (parked), 3 acknowledged. ACs covered: 4/4.
⏭️  Next: run through manual-checklist.md in the browser. Say "manual checks pass" when ready to push.
```

**Gate 5 — reviewer assembled push-report (awaiting human push approval):**
```
✅ Gate 5 — reviewer prepared push
📁 Artifacts: .claude/workflow/FE-1234/{push-report.md, pr-description.md}
📊 Branch: feature/user-dropdown-FE-1234. 4 files. Commit drafted.
⏭️  Review push-report.md. Say "push it" to push, or edit the commit first.
```

**After human says "push it" — reviewer executes:**
```
✅ Pushed
📊 Branch: feature/user-dropdown-FE-1234, 1 commit (sha abc1234). Pushed to origin.
⏭️  Open the PR in your git host UI and paste pr-description.md. Workflow done.
```

## Rules

- Use the exact emojis. They make the summary skimmable in long chats.
- Keep facts under ~120 chars.
- Never replace with a chatty alternative — predictability is the feature.
- Standard summary comes **last** in the turn. Errors, warnings, questions go above it.
- After a gate, **stop**. Don't preempt the next phase.
