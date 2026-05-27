---
name: push-skill
description: Phase-6 push procedure for workflow-v2 (both quick and full modes). Inspects git state, assembles push-report.md + pr-description.md, gates for explicit "push it" approval, then executes the push. Reads state.mode to render full or lean output. Never auto-pushes. Never force-pushes.
---

# Push Skill — Phase 6

Procedure executed by the implementor agent for phase 6, regardless of mode. The skill is mode-aware: it reads `state.mode` from `state.json` and produces a full or lean push report. The actual git commands are identical — what differs is the sanity-check coverage and the PR-description source.

**Loads:** [`_workflow-core/SKILL.md`](../_workflow-core/SKILL.md).

## When this skill runs

- **Full mode:** after `reviewer-skill` finished phase 5 and the user confirmed manual checks ("manual checks pass"). Implementor dispatches push-skill for phase 6.
- **Quick mode:** after `quick-skill` finished phases 3+4 and the user approved Gate Q1. Implementor dispatches push-skill for phase 6. Phase 5 is `skipped` — `validate_phase.mjs` treats that as done, so phase 6 may proceed.

## Voice

Mechanical and procedural. Push prep is not the place for the reviewer's skeptical voice or the developer's craftsmanship voice — it's a checklist. Be terse. Surface anything weird (unrelated files in the working tree, branch protection issues, hooks). Don't editorialize on the code.

## Phase 6 — Push (gate after assembly; human pushes)

### 6.1 Gate + start

```bash
node <bundle>/_workflow-core/scripts/validate_phase.mjs 6
node <bundle>/_workflow-core/scripts/update_state.mjs 6 in_progress
```

If `validate_phase.mjs` exits 4, see [`_workflow-core/SKILL.md` §Redo with cascade](../_workflow-core/SKILL.md).

### 6.2 Inspect git state

```bash
git status
git branch --show-current
git diff --stat
```

Sanity checks (just observe — the script in 6.3 also runs these):
- On the expected base branch?
- Are there changes? (If none, something's wrong upstream)
- Any changes that look unrelated to this ticket? Surface them — don't silently bundle

### 6.3 Assemble push-report.md and pr-description.md

```bash
node <bundle>/push-skill/scripts/generate_push_report.mjs
node <bundle>/push-skill/scripts/generate_pr_description.mjs
```

Both scripts auto-detect `state.mode`. If you need to override (rare), pass `--quick` explicitly.

`generate_push_report.mjs` fills `templates/push-report.md.template`:
- Branch name (computed from ticket title + key, slugified)
- File list (only files this ticket touches)
- Drafted commit message (Conventional Commits or the convention in CLAUDE.md)
- Sanity-check section (working tree clean? base up to date? hooks?)
- **Full mode only:** rows for AC audit (`ac-check.md` present?) and manual verification (phase 5 approved?)
- Heads-up section for anything the human should know before pushing

`generate_pr_description.mjs` fills `templates/pr-description.md.template`:
- Title, Jira link, What / Why / How
- AC checklist (from `context.md` in full mode, from `state.triage_data` in quick mode)
- Testing summary (full mode references manual-checklist.md; quick mode notes scoped verification)
- Followups (from `followups.md` if present)

### 6.4 Mark complete and gate (gate 5 / quick gate Q2 — awaiting human push)

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 6 complete --data '{
  "branch": "<computed>",
  "ready_to_push": true
}'
```

Print the gate summary:

```
✅ Gate 5 — push ready          (full mode)
✅ Quick Gate Q2 — push ready    (quick mode)
📁 Artifacts: .claude/workflow/<KEY>/{push-report.md, pr-description.md}
📊 Branch: <name>. <N> files. Commit drafted.
```

**Stop.** Call `AskUserQuestion` with:
- `header`: `"Push"`
- `question`: `"push-report.md is ready. Review it, then choose how to proceed:"`
- Three options:
  - label: `Push it` — description: `Execute git push now.` *(place first — this is the default happy path)*
  - label: `Edit commit message` — description: `Type your new commit message in the Other field, then I'll update push-report.md and ask again.`
  - label: `Stop, I'll push manually` — description: `Leave everything assembled here and finish the workflow.`

Handle responses:
- `Push it` → proceed to 6.5
- `Edit commit message` / any "Other" text that looks like a new commit message → update `push-report.md` with the new message, then re-present this same `AskUserQuestion`
- `Stop, I'll push manually` → leave everything ready, mark approved, done

### 6.5 Execute push (only after explicit user approval)

```bash
git checkout -b <branch-name>
git add <file-list-from-push-report>     # explicit, not 'git add .'
git commit -m "<commit-message>"
node <bundle>/_workflow-core/scripts/run_checks.mjs    # one last green check
git push -u origin <branch-name>
```

**Quick mode variant:** instead of the full `run_checks.mjs`, you may run scoped checks on the changed files only (`npx vitest run <changed-paths>`) — quick-mode tickets are small enough that full-suite isn't required. Use judgement.

If the final check fails at this stage: **abort the push**. Tell the user. Don't push broken code.

If push is rejected (branch protection): pull/rebase against base, re-run checks, retry. **Never force-push** unless the user explicitly asks.

### 6.6 Final summary

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 6 approved --data '{
  "commit_sha": "<sha>"
}'
```

Print:

```
✅ Pushed (<mode> mode)
📊 Branch: <name>, 1 commit (sha <sha>). Pushed to origin.
⏭️  Open the PR in your git host UI and paste pr-description.md. Workflow done.
```

## What this skill does NOT do

- Doesn't auto-push (requires explicit human approval — "push it" / "go" / "ship it")
- Doesn't force-push (unless user explicitly asks)
- Doesn't open the PR (human pastes `pr-description.md` into the git host UI)
- Doesn't merge anything
- Doesn't second-guess the code — the reviewer (full mode) or developer (quick mode) already did that
- Doesn't re-run the AC audit or manual checklist — those are reviewer territory
