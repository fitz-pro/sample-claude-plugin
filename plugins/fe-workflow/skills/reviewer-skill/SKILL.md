---
name: reviewer-skill
description: Reviewer procedure for fe-workflow phase 5 (full mode), executed inline by the reviewer-worker. Runs the authoritative full checks + reviews the diff inline, audits ACs against the diff, prepares manual verification checklist, classifies findings as 🔴 blocking / 🟡 recommended / ⚪ followups. Hands phase 6 (push) to push-skill — reviewer-skill does NOT push.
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

### 5.2 Run the authoritative checks AND review the diff (both inline)

You run inside the `reviewer-worker` subagent. Do both yourself — don't dispatch a diff-reviewer subagent (workers can't spawn subagents).

1. Kick off the **single authoritative full check** in the background so it runs while you read the diff:
   ```bash
   node <bundle>/_workflow-core/scripts/run_checks.mjs    # full vitest + type-check + lint
   ```
   Run it with `run_in_background` so you can review the diff concurrently, then collect its result before you synthesize.

2. While checks run, review the diff **inline** following [`_workflow-core/references/diff-review.md`](../_workflow-core/references/diff-review.md): read `git diff <base>..HEAD`, walk it file-by-file against the plan, and build the findings set (🔴 blocking / 🟡 recommended / ⚪ followups / acknowledged-good). Keep the raw diff in your context; don't echo it.

Collect both, then synthesize.

**On `run_checks.mjs` failure**: do NOT stop — record the failures as 🔴 findings alongside your diff findings in the same review summary, so the developer fixes both in one kickback cycle.

### 5.2.1 Check automation dict (non-blocking, best-effort)

Optionally verify the automation-dict is in sync with the source. **`update_dict.py` belongs to the separate `automation-dict` plugin — it is NOT under this plugin's `<bundle>`.** So resolve it best-effort: if the `automation-dict` plugin is installed, its script is at `$AUTOMATION_DICT_ROOT/scripts/update_dict.py` (its own `CLAUDE_PLUGIN_ROOT`), which this worker cannot reliably resolve. Practically:

- If you can locate the script (e.g. the project documents its path, or it exists at a known location), run `python <path>/update_dict.py check`.
- If you cannot locate it, **skip silently** — do not fail the review, and do not try `<bundle>/automation-dict/...` (that path does not exist; `<bundle>` is fe-workflow's bundle, not automation-dict's).

When the check does run:

- Exit 0 → silent, proceed to 5.4.
- Exit 1 → dict is out of sync. Note as a 🟡 **recommended** finding. Do NOT auto-update; the developer or user decides whether to fix it now or park as a followup. Finding text:

  > 🟡 `public/automation-dict.json` is out of sync with source. Run the automation-dict plugin's `update_dict.py update` and commit. Affects: `<list of changed modules from the check output>`.

### 5.3 (merged into 5.2 — diff review happens there)

This section is intentionally empty; the inline diff review lives in 5.2 alongside the checks. Step numbering preserved so cross-references in the rest of the workflow don't drift.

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

Do **not** run an interactive "how to proceed" popup. Fold this summary into what you return; the orchestrator owns the user's decision. The only thing that determines whether the workflow pauses is **whether there are 🔴 blocking findings** (see 5.8).

### 5.7 Durably record blocking findings (for a possible kickback)

If there are any 🔴 blocking findings, append them to `.claude/workflow/<KEY>/followups.md` under a "Reviewer kickback" section **before you return**, so they survive if the orchestrator sends the work back to the developer. You do **not** run the redo transition yourself — the orchestrator runs `update_state.mjs 4 in_progress --redo` and re-dispatches `developer-worker` if the user chooses to fix them. When the developer comes back, the reviewer re-runs phase 5 from the top.

### Escalation after repeated kickbacks

If you've kicked back the same area three times, **propose a different approach** instead of asking for another tweak. Three iterations on the same issue means the original approach probably needs rethinking, not refinement.

Example phrasing:

> "We've been back-and-forth on the focus management three times. I think the abstraction is wrong — let me propose a different approach: extract a `useFocusTrap` hook from a tested example. Want to try that instead?"

Track which areas have been kicked back across iterations (the followups.md "Reviewer kickback" section helps). When you notice the third iteration on the same area, surface this in the review summary instead of producing another round of nitpicks on the existing approach.

### 5.8 Mark complete — review is non-gating unless it found blockers

Review is **not** a user gate in its own right. Mark phase 5 complete with an honest `blocking_count`:

```bash
node <bundle>/_workflow-core/scripts/update_state.mjs 5 complete --data '{
  "checks_passing": {"tests": <bool>, "types": <bool>, "lint": <bool>},
  "ac_count": <N>,
  "manual_checks_queued": <M>,
  "blocking_count": <B>,
  "recommended_count": <X>
}'
```

Then return ONE of two summaries (the orchestrator branches on it):

- **Clean (`blocking_count == 0` and checks green):**

  ```
  ✅ Review clean — <TICKET-KEY>
  📁 Artifacts: .claude/workflow/<KEY>/{ac-check.md, manual-checklist.md}
  📊 Checks ✅ (tests/types/lint). ACs covered: <N>/<N>. Recommended (parked): <X>. Manual checks to run before push: <M>.
  ⏭️  No blockers — proceeding to push prep. Run manual-checklist.md in the browser before you confirm the push.
  ```

  This is **not** a stop. The orchestrator auto-approves phase 5 and dispatches `push-worker`; the human's checkpoint is the push gate (where they can run the manual checklist first). Recommended (🟡) items are parked in `followups.md`, not blocking.

- **Blocking (`blocking_count > 0`, or a check failed):**

  ```
  🔴 Review found <B> blocking issue(s) — <TICKET-KEY>
  📁 Artifacts: .claude/workflow/<KEY>/{ac-check.md, manual-checklist.md}; blockers in followups.md
  📊 <one line per blocker: file:line — issue>
  ⏭️  Send back to developer to fix, or override and proceed?
  ```

  This **is** a stop. The orchestrator presents it and, on "send back to developer", runs `update_state.mjs 4 in_progress --redo` and re-dispatches `developer-worker`.

Either way, reviewer-skill does NOT run `update_state 5 approved` (the orchestrator does) and does NOT handle phase 6 (push).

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
