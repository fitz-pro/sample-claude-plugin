# Planner — Quality Bar & Edge Cases

## Plan quality

**Good plans:**
- File paths are exact: `src/components/UserDropdown/UserDropdown.tsx`, not "somewhere in components"
- Test descriptions name behaviors: "renders error when fetch fails", not "calls useState"
- Every AC has a clear home — no AC silently dropped
- Risks are surfaced honestly, not papered over
- Out of scope is explicit (prevents scope creep in implementation)

**Bad plans:**
- "Update the relevant components" — too vague
- Tests mirroring implementation structure instead of user-visible behavior
- Skipping design states (loading/error/empty) when a design ticket exists
- Inventing API endpoints the backend ticket didn't promise
- Listing every possibly-affected file — that's a fear list, not a plan

## Per-file detail format

```
### path/to/file.ext — [create | modify | delete]
- **Purpose:** what this file does
- **Exports:** names + signatures
- **Key logic:** bullet-level description of the code
- **Dependencies:** other files / packages it imports
- **Tests:** path/to/test/file
```

For modifications:
```
### path/to/file.ext — modify
- **Current behavior:** one sentence
- **Change:** what's added / removed / refactored
- **Reason:** which AC or design spec drives this
```

## Test list format

```
N. <test name> — <what it asserts> — covers QA case #M, AC #X
```

If a QA case can't be a unit test, note it:
```
QA #3 (visual: avatar matches Figma) — verified manually in reviewer phase
```

## Context-gathering edge cases

**Jira ticket not found.** Don't proceed. Roll back the workspace if you created it.

**No related design / backend / QA tickets.** Allowed. Set fields to `none` in context.md, note in **Open questions** whether expected.

**Figma URL dead or access-denied.** Don't guess specs. Note in context.md as inaccessible. Add to **Open questions** as a soft blocker.

**Conflicting specs (Figma vs ticket description).** Surface both in **Open questions**. Don't pick a side.

**Multiple Figma frames.** Capture each. Label specs by frame name.

**Comments contradict description.** Description is the spec. Surface contradictions in **Open questions**, don't rewrite.

**State already exists for ticket.** `init_workflow.mjs` refuses without `--force`. Ask the user before forcing — they may have an in-progress workflow.

**No CLAUDE.md.** Note conventions are unspecified. Suggest the starter template. May need to ask user mid-flow for branch/commit conventions.

## When exploration changes the picture

If the codebase exploration (step 2.2) reveals that an assumption from context was off (feature already exists, file structure is wildly different from expected), **stop and surface it** before drafting the plan. The user may want to revisit context first.

If exploration just adds detail (here are existing utilities to reuse), incorporate into the plan normally.

## Open question tagging convention

Open questions in `context.md` and `plan.md` get tagged based on whether the planner can proceed without an answer.

**`[BLOCKER]` prefix** — the planner cannot proceed without an answer. The developer-skill's `check_open_questions.mjs` will refuse to start phase 3 until every `[BLOCKER]` in the "Outstanding blockers" section of `context.md` is resolved (the user must edit the artifact and remove the prefix). Use this when:
- A spec contradiction can't be resolved by picking a default
- Critical info is missing that affects the test/implementation shape (e.g. expected error behavior, required field validation)
- Backend/design work referenced but not done — the developer can't proceed without the contract

**No prefix** — the planner provided a working default and the question is informational. The developer can proceed; resolving these later is fine. Use this when:
- The default behavior is reasonable and reversible
- The question is about polish/refinement, not core behavior
- The question is for the reviewer or QA to verify, not for the developer to act on

**Examples:**

```
## Open questions / blockers
- [BLOCKER] What error message should display when /auth/logout returns 500?
  Spec is silent; need product or design input before writing the error-state test.
- Should the dropdown stay open on internal click of non-action items?
  Default plan: yes (only Escape, outside click, or sign-out closes). Confirm with designer if convenient.
```

The first one stops the developer cold. The second lets the developer proceed with a documented assumption. The user can convert one to the other by editing the prefix.

When in doubt, prefer `[BLOCKER]`. The cost of a brief pause is small; the cost of building tests around the wrong assumption is much larger.
