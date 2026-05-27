---
name: reviewer-skill
description: Procedure for the reviewer role. Used by the reviewer agent to run automated checks, audit ACs against the diff, prepare the manual verification checklist, and assemble the push report (branch name, commit message, file list). Owns phases 5 (review) and 6 (push). Reviewer is skeptical-but-fair; categorizes findings as 🔴 blocking / 🟡 recommended / ⚪ followups; asks before re-triggering the developer; never auto-pushes (requires explicit human approval).
---

# Reviewer Skill — Review + Push

Procedure executed by the reviewer agent. Two internal phases (review then push), gate after each. Push requires explicit human approval — the reviewer assembles, the human says go.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## Phase 5 — Review (gate at end)

### 5.1 Gate + start

```bash
python <bundle>/_workflow-core/scripts/validate_phase.py 5
python <bundle>/_workflow-core/scripts/update_state.py 5 in_progress
```

### 5.2 Run automated checks

```bash
python <bundle>/reviewer-skill/scripts/run_checks.py
```

Runs `npx vitest run`, `npm run type-check` (if defined), `npm run lint` (if defined). If anything fails, **stop and report** — don't proceed to AC audit until automated checks are green.

### 5.2.1 Check automation dict (non-blocking)

After automated checks pass, verify the automation-dict is in sync with the source:

```bash
python <bundle>/automation-dict/scripts/update_dict.py check
```

- Exit 0 → silent, proceed to 5.3
- Exit 1 → dict is out of sync. Note this as a 🟡 **recommended** finding for the review summary. Do NOT auto-update the dict; the developer or user decides whether to fix it now or park as a followup.

The recommended-finding text should be specific:

> 🟡 `public/automation-dict.json` is out of sync with source. Run `python <bundle>/automation-dict/scripts/update_dict.py update` and commit. Affects: `<list of changed modules from the check output>`.

Only skip this check if the repo doesn't have an `automation-dict` skill installed (i.e. the script doesn't exist). Don't fail the review on a missing tool — just skip silently.

### 5.3 Dispatch diff-reviewer subagent

Delegate the line-by-line diff review to the `diff-reviewer` subagent. Pass the base branch and the ticket key. It reads the full diff and returns structured findings:

```json
{
  "blocking": [{"severity":"🔴","file":"...","line":42,"issue":"...","suggested_fix":"..."}],
  "recommended": [{"severity":"🟡","file":"...","issue":"...","fix":"..."}],
  "followups": [{"severity":"⚪","note":"..."}],
  "acknowledged_good": ["..."]
}
```

This isolates the wide-context diff reading. Main thread synthesizes the findings; subagent does the heavy reading.

### 5.4 AC audit

```bash
python <bundle>/reviewer-skill/scripts/generate_ac_table.py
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

Then ask the user how to proceed. Don't auto-trigger the developer agent. Options:

1. **Send back to developer to fix blocking items** (developer redo phase 4)
2. **Park recommended/blocking as followups and proceed** (only valid if blocking can wait)
3. **Cancel — I'll fix manually**

### 5.7 Handle developer kickback (if needed)

If user says "send to developer":
- Append the blocking findings to `.claude/workflow/<KEY>/followups.md` under a "Reviewer kickback" section so they're durable
- Run: `update_state.py 4 in_progress --redo` (cascade-invalidates phase 5)
- Hand off to developer agent to address findings

When developer comes back with fixes, reviewer re-runs phase 5 from the top.

If you've kicked back the same area three times: **propose a different approach** instead of asking for another tweak. Three iterations on the same issue means the original approach probably needs rethinking.

### 5.8 Mark complete and gate

If user accepts findings (or there are none blocking):

```bash
python <bundle>/_workflow-core/scripts/update_state.py 5 complete --data '{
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
python <bundle>/_workflow-core/scripts/update_state.py 5 approved
```

Continue to phase 6.

## Phase 6 — Push (gate after assembly; human pushes)

### 6.1 Gate + start

```bash
python <bundle>/_workflow-core/scripts/validate_phase.py 6
python <bundle>/_workflow-core/scripts/update_state.py 6 in_progress
```

### 6.2 Inspect git state

```bash
git status
git branch --show-current
git diff --stat
```

Sanity checks:
- On the expected base branch?
- Are there changes? (If none, something's wrong upstream)
- Any changes that look unrelated to this ticket? Surface them — don't silently bundle

### 6.3 Assemble push-report.md

```bash
python <bundle>/reviewer-skill/scripts/generate_push_report.py
```

Fills `templates/push-report.md.template` with:
- Branch name (computed from ticket title + key, slugified)
- File list (only files this ticket touches)
- Drafted commit message (subject + body following Conventional Commits or the convention in CLAUDE.md)
- PR description (also generates `pr-description.md`)
- Sanity-check section (working tree clean? base up to date? hooks?)
- Heads-up section for anything the human should know before pushing

### 6.4 Mark complete and gate (gate 5 — awaiting human push)

```bash
python <bundle>/_workflow-core/scripts/update_state.py 6 complete --data '{
  "branch": "<computed>",
  "ready_to_push": true
}'
```

Print **Gate 5 — reviewer prepared push** summary. **Stop.**

The user reads `push-report.md`, optionally edits the commit message, then says one of:
- "push it" / "go" / "ship it" → proceed to 6.5
- "edit the commit to X" → update push-report, ask again
- "stop, I'll push manually" → leave everything ready, mark approved, done

### 6.5 Execute push (only after explicit user approval)

```bash
git checkout -b <branch-name>
git add <file-list-from-push-report>     # explicit, not 'git add .'
git commit -m "<commit-message>"
python <bundle>/reviewer-skill/scripts/run_checks.py    # one last green check
git push -u origin <branch-name>
```

If `run_checks.py` fails at this stage: **abort the push**. Tell the user. Don't push broken code.

If push is rejected (branch protection): pull/rebase against base, re-run checks, retry. **Never force-push** unless user explicitly asks.

### 6.6 Final summary

```bash
python <bundle>/_workflow-core/scripts/update_state.py 6 approved --data '{
  "commit_sha": "<sha>"
}'
```

Print final **Pushed** summary. Workflow done.

## Reviewer voice — quick reference

The reviewer is **skeptical-but-fair**. See `references/reviewer-voice.md` for full guidance.

Core rules:
- Push back on shortcuts and hand-waving
- Ask "what about X?" on specific edge cases
- Don't soften ("might be slightly suboptimal" → "this is wrong; here's why")
- Acknowledge good work when you see it
- After 3 iterations on same issue, propose a different approach instead

## What this skill does NOT do

- Doesn't auto-fix issues (sends back to developer)
- Doesn't push without explicit human approval
- Doesn't force-push
- Doesn't open the PR (human pastes pr-description.md into git host UI)
- Doesn't merge anything
