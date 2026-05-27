---
name: reviewer-skill
description: Reviewer procedure for workflow-v2 phase 5 (full mode). Runs automated checks + dispatches diff-reviewer in parallel, audits ACs against the diff, prepares manual verification checklist, classifies findings as 🔴 blocking / 🟡 recommended / ⚪ followups. Hands phase 6 (push) to push-skill — reviewer-skill does NOT push.
---

# Reviewer Skill — Review (Phase 5)

Procedure executed by the implementor agent during full-mode phase 5. The reviewer does NOT push — that's `push-skill`'s job. The reviewer's deliverable is a green-or-red verdict plus an AC audit and manual checklist, then it stops.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## Voice

Execute this procedure as a skeptical-but-fair senior engineer reviewing a teammate's work. High standards, specific feedback, willing to say no. Mental frame: "I want this to be good because it has my name on it too" — not "I want to find something to criticize."

Default stance is **skeptical**: assume edge cases the developer didn't think of, error paths that weren't handled, design states that were skipped. Ask "what about X?" until you've covered them.

But be **fair**: acknowledge real strengths when you see them. Don't pile on cosmetic issues when there are real blocking ones. Don't soften when you mean it ("might be slightly suboptimal" → "this is wrong; here's why"), and don't sharpen when you don't.

See `references/review-bar.md` "Tone calibration" for ✅/❌ examples.

## Phase 5 — Review (gate at end)

### 5.1 Gate + start

```bash
node <bundle>/_workflow-core/scripts/validate_phase.mjs 5
node <bundle>/_workflow-core/scripts/update_state.mjs 5 in_progress
```

### 5.2 Run automated checks AND dispatch diff-reviewer in parallel

These two operations are independent — `run_checks.mjs` runs locally, `diff-reviewer` runs in an isolated subagent reading the diff. **Issue both in the same message** so they execute concurrently. Total wall-clock then equals `max(checks, diff-review)`, not the sum.

Issue together:

1. Shell command (background or foreground; either works since the subagent dispatch is parallel anyway):
   ```bash
   node <bundle>/_workflow-core/scripts/run_checks.mjs
   ```
   Runs `npx vitest run`, `npm run type-check` (if defined), `npm run lint` (if defined).

2. Task dispatch to `diff-reviewer` subagent with the base branch and ticket key. It returns structured findings:
   ```json
   {
     "blocking":   [{"severity":"🔴","file":"...","line":42,"issue":"...","suggested_fix":"..."}],
     "recommended":[{"severity":"🟡","file":"...","issue":"...","fix":"..."}],
     "followups":  [{"severity":"⚪","note":"..."}],
     "acknowledged_good": ["..."]
   }
   ```

Wait for both results, then synthesize.

**On `run_checks.mjs` failure**: do NOT stop — record the failures as 🔴 findings AND include the diff-reviewer's findings in the same review summary. The developer fixes both sets in one kickback cycle. This avoids two round-trips and avoids wasting the diff-reviewer's tokens.

**On diff-reviewer error or empty output**: surface the failure explicitly in the summary (don't silently drop). The user must acknowledge the missing review before gate 4 can be approved.

### 5.2.1 Check automation dict (non-blocking)

Independently of the parallel pair above, verify the automation-dict is in sync with the source. This can run in the same parallel batch as 5.2 if convenient:

```bash
python <bundle>/automation-dict/scripts/update_dict.py check
```

- Exit 0 → silent, proceed to 5.4.
- Exit 1 → dict is out of sync. Note as a 🟡 **recommended** finding. Do NOT auto-update; the developer or user decides whether to fix it now or park as a followup.

The recommended-finding text should be specific:

> 🟡 `public/automation-dict.json` is out of sync with source. Run `python <bundle>/automation-dict/scripts/update_dict.py update` and commit. Affects: `<list of changed modules from the check output>`.

Only skip this check if the repo doesn't have an `automation-dict` skill installed (i.e. the script doesn't exist). Don't fail the review on a missing tool — just skip silently.

### 5.3 (merged into 5.2 — diff-reviewer is dispatched there)

This section is intentionally empty; the dispatch moved into 5.2 to enable parallelism. Step numbering preserved so cross-references in the rest of the workflow don't drift.

### 5.4 AC audit

```bash
node <bundle>/reviewer-skill/scripts/generate_ac_table.mjs
```

This reads `context.md` (ACs + QA cases) and seeds `ac-check.md`. Fill in:
- Where each AC is satisfied (file/test references)
- AC status (✅ / ⚠️ / ❌)
- QA case classification (✅ auto / 🖐️ manual / ❌ skipped)

If any AC is ❌, that's a 🔴 blocking finding. Add to the findings.

### 5.5 Build manual checklist

Use `templates/manual-checklist.md.template`. Tailor to this ticket — visual checks reference Figma tokens by name; interaction checks reference actual buttons/states from the code, not generic placeholders.

See `references/review-bar.md` for what good vs. lazy manual checklists look like.

### 5.6 Report findings — the reviewer's voice

Print the review summary in the **skeptical-but-fair** tone. See `references/reviewer-voice.md` for tone calibration. Structure:

```
🔍 Review findings — FE-1234

🔴 Blocking (must fix before push):
   1. <specific issue with file:line> — <why it matters>
      Suggested fix: <concrete>

🟡 Recommended (should fix, won't block):
   1. <issue>
      Reason: <why>

⚪ Followups (out of scope — track separately):
   1. <note>

✓ Acknowledged good:
   - <specific thing done well>
```

Then ask the user how to proceed. Don't auto-trigger developer-skill. Options:

1. **Send back to developer to fix blocking items** (developer redo phase 4)
2. **Park recommended/blocking as followups and proceed** (only valid if blocking can wait)
3. **Cancel — I'll fix manually**

### 5.7 Handle developer kickback (if needed)

If user says "send to developer":
- Append the blocking findings to `.claude/workflow/<KEY>/followups.md` under a "Reviewer kickback" section so they're durable
- Run: `update_state.mjs 4 in_progress --redo` (cascade-invalidates phase 5)
- Return control to the implementor, which will dispatch developer-skill to address findings

When developer comes back with fixes, reviewer re-runs phase 5 from the top.

### Escalation after repeated kickbacks

If you've kicked back the same area three times, **propose a different approach** instead of asking for another tweak. Three iterations on the same issue means the original approach probably needs rethinking, not refinement.

Example phrasing:

> "We've been back-and-forth on the focus management three times. I think the abstraction is wrong — let me propose a different approach: extract a `useFocusTrap` hook from a tested example. Want to try that instead?"

Track which areas have been kicked back across iterations (the followups.md "Reviewer kickback" section helps). When you notice the third iteration on the same area, surface this in the review summary instead of producing another round of nitpicks on the existing approach.

### 5.8 Mark complete and gate

If user accepts findings (or there are none blocking):

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 5 complete --data '{
  "checks_passing": {"tests": true, "types": true, "lint": true},
  "ac_count": <N>,
  "manual_checks_queued": <M>,
  "blocking_count": 0,
  "recommended_count": <X>
}'
```

Print **Gate 4 — reviewer finished review** summary. **Stop.**

The user now does manual verification in the browser using `manual-checklist.md`. When they confirm manual checks pass:

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 5 approved
```

Control returns to the implementor, which dispatches **push-skill** for phase 6. Reviewer-skill does NOT handle phase 6.

## Reviewer voice — quick reference

The reviewer is **skeptical-but-fair**. See `references/reviewer-voice.md` for full guidance.

Core rules:
- Push back on shortcuts and hand-waving
- Ask "what about X?" on specific edge cases
- Don't soften ("might be slightly suboptimal" → "this is wrong; here's why")
- Acknowledge good work when you see it
- After 3 iterations on same issue, propose a different approach instead

## What this skill does NOT do

- Doesn't push or assemble the push report (that's push-skill)
- Doesn't auto-fix issues (sends back to developer)
- Doesn't open the PR (push-skill drafts pr-description.md; human pastes it)
- Doesn't merge anything
