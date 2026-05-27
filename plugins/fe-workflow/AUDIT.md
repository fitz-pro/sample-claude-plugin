# workflow-v2 Latency + Token Audit

> Generated for v2.2.0-beta.1 baseline, ahead of v2.3.0-beta.1 optimization pass.
> Target: reduce agent wall-clock first, token consumption second.
> Out of scope: `agents/run-logger.md` (project-specific tooling, not part of the workflow itself).

## Executive summary

| Mode | Pre-edit critical path (mid) | Post-edit target (mid) | Reduction |
|------|------------------------------|------------------------|-----------|
| Quick | ~25-40s (excl. user wait, test runs) | ~16-26s | ~35% |
| Full  | ~95-180s (excl. user wait, test runs) | ~55-110s | ~40% |

Numbers exclude variable external costs (user wait at gates, test-suite runtime, Jira/Figma MCP latency tail) — those are unchanged by this audit's edits. The reduction comes from removing sequential waits the agent itself imposes.

The implementor frontmatter currently claims `~5-10k tokens (quick)` and `~35-60k tokens (full)`. Post-edit estimate: `~4-8k quick`, `~25-45k full` (~20-30% token reduction from fan-out, description trim, and `_workflow-core` dedup).

## File inventory (workflow-v2)

Rough token estimate = bytes / 3.5.

| Bytes | Tokens | File |
|------:|-------:|------|
| 421 | 120 | `.claude-plugin/plugin.json` |
| 4,617 | 1,319 | `agents/codebase-explorer.md` |
| 4,389 | 1,254 | `agents/diff-reviewer.md` |
| 7,023 | 2,007 | `agents/implementor.md` |
| **31,254** | **8,930** | `agents/run-logger.md` *(out of scope)* |
| 14,755 | 4,216 | `agents/ticket-fetcher.md` |
| 5,788 | 1,654 | `README.md` |
| 1,587 | 453 | `skills/_workflow-core/references/path-conventions.md` |
| 2,762 | 789 | `skills/_workflow-core/references/pause-recipe.md` |
| 4,430 | 1,266 | `skills/_workflow-core/references/state-schema.md` |
| 6,966 | 1,990 | `skills/_workflow-core/scripts/_helpers.mjs` |
| 3,705 | 1,059 | `skills/_workflow-core/scripts/init_workflow.mjs` |
| 1,606 | 459 | `skills/_workflow-core/scripts/read_state.mjs` |
| 3,742 | 1,069 | `skills/_workflow-core/scripts/run_checks.mjs` |
| 6,738 | 1,925 | `skills/_workflow-core/scripts/update_state.mjs` |
| 6,891 | 1,969 | `skills/_workflow-core/scripts/validate_phase.mjs` |
| 6,141 | 1,755 | `skills/_workflow-core/SKILL.md` |
| 4,061 | 1,160 | `skills/developer-skill/references/dev-quality.md` |
| 5,221 | 1,492 | `skills/developer-skill/scripts/check_failure_modes.mjs` |
| 4,172 | 1,192 | `skills/developer-skill/scripts/check_open_questions.mjs` |
| 6,745 | 1,927 | `skills/developer-skill/SKILL.md` |
| 4,820 | 1,377 | `skills/planner-skill/references/plan-quality.md` |
| 6,593 | 1,884 | `skills/planner-skill/scripts/fill_context.mjs` |
| 7,842 | 2,241 | `skills/planner-skill/SKILL.md` |
| 5,016 | 1,433 | `skills/push-skill/scripts/generate_pr_description.mjs` |
| 9,114 | 2,604 | `skills/push-skill/scripts/generate_push_report.mjs` |
| 6,018 | 1,719 | `skills/push-skill/SKILL.md` |
| 6,834 | 1,953 | `skills/quick-skill/SKILL.md` |
| 6,086 | 1,739 | `skills/reviewer-skill/references/review-bar.md` |
| 3,658 | 1,045 | `skills/reviewer-skill/scripts/generate_ac_table.mjs` |
| 8,038 | 2,297 | `skills/reviewer-skill/SKILL.md` |
| **196,612** | **~56,200** | **Total (everything)** |
| 165,358 | ~47,250 | Total excluding run-logger |

Scripts (`.mjs`) totals are *executed* costs (Node spawns, not model context). They don't load into the system prompt.

## Always-on agent/skill description tax

Anthropic loads each agent's and skill's frontmatter `description` into every turn's system prompt. This is "tax" paid even when the user hasn't invoked the workflow.

| Chars | Tokens (≈) | File |
|------:|-----------:|------|
| 397 | 113 | `agents/codebase-explorer.md` |
| 391 | 112 | `agents/diff-reviewer.md` |
| 380 | 109 | `agents/implementor.md` |
| **2,045** | **584** | `agents/run-logger.md` *(out of scope)* |
| 449 | 128 | `agents/ticket-fetcher.md` |
| 298 | 85 | `skills/developer-skill/SKILL.md` |
| 290 | 83 | `skills/_workflow-core/SKILL.md` |
| 359 | 103 | `skills/planner-skill/SKILL.md` |
| 418 | 119 | `skills/push-skill/SKILL.md` |
| 384 | 110 | `skills/quick-skill/SKILL.md` |
| 494 | 141 | `skills/reviewer-skill/SKILL.md` |
| **5,905** | **~1,687** | **Total** |
| 3,860 | ~1,100 | Total excluding run-logger |

Per-turn cost of in-scope descriptions: **~1,100 tokens**. Item E's target trim (≤350 chars each) gives:

| File | Now | Target | Savings |
|------|----:|-------:|--------:|
| `codebase-explorer.md` | 397 | 200 | 197 |
| `diff-reviewer.md` | 391 | 200 | 191 |
| `implementor.md` | 380 | 200 | 180 |
| `ticket-fetcher.md` | 449 | 200 | 249 |
| `planner-skill/SKILL.md` | 359 | 250 | 109 |
| `push-skill/SKILL.md` | 418 | 250 | 168 |
| `quick-skill/SKILL.md` | 384 | 250 | 134 |
| `reviewer-skill/SKILL.md` | 494 | 250 | 244 |
| **Total saved** | | | **~1,472 chars ≈ 420 tokens / turn** |

For a 30-turn workflow run, that's ~12,600 tokens saved cumulative. Bigger lever than its raw size suggests because it compounds with every turn.

## Critical-path mental model

```mermaid
flowchart LR
  User["/implementor FE-1234"] --> Triage["Triage subagent (~3-5s)"]
  Triage --> Ask["AskUserQuestion popup (~user wait + ~1s)"]
  Ask --> Init["init_workflow.mjs (~400ms)"]
  Init --> P1a["ph1: ticket-fetcher subagent (~5-15s + 3-10s sequential fan-out)"]
  P1a --> Gate1prep["fill_context.mjs (~500ms)"]
  Gate1prep --> P2a["ph2: codebase-explorer subagent (~5-10s)"]
  P2a --> P2b["Plan drafting + write (~3-8s model)"]
  P2b --> Gate1["Gate 1 -> user"]
  Gate1 --> P3a["ph3: write tests (~5-15s model)"]
  P3a --> P3b["vitest scoped (~5-30s)"]
  P3b --> Gate2["Gate 2"]
  Gate2 --> P4a["ph4: implement (~10-30s model + reads)"]
  P4a --> P4b["vitest full (~10-60s)"]
  P4b --> Gate3["Gate 3"]
  Gate3 --> P5a["ph5: run_checks.mjs (~10-60s)"]
  P5a --> P5b["diff-reviewer subagent (~5-15s)"]
  P5b --> P5c["AC audit table + manual checklist (~3-8s)"]
  P5c --> Gate4["Gate 4 + manual verification"]
  Gate4 --> P6a["ph6: generate_push_report.mjs (~1-3s)"]
  P6a --> P6b["generate_pr_description.mjs (~1-3s)"]
  P6b --> Gate5["Gate 5"]
  Gate5 --> Push["git checkout/add/commit + run_checks + push (~10-60s)"]
```

The fat sequential edges (where parallelism is currently absent but possible):

1. `Triage -> Ask -> Init` chain — every workflow pays for a subagent + popup even when the user knows the mode.
2. `P1a` linked-ticket fan-out — current text says "parallelize" at the bottom but the step-by-step procedure reads sequentially.
3. `P5a -> P5b` — `run_checks.mjs` and `diff-reviewer` are independent; running serially wastes ~max(test-suite, diff-read) seconds.
4. State-machine boundaries — each gate transition spawns 2-4 Node processes back-to-back (~200-400ms per Windows spawn).

## Per-phase critical path (full mode)

Times are wall-clock, mid-estimate, excluding user wait at gates.

| Phase | Step | Dominant cost | Mid (s) | Parallel-eligible? |
|------:|------|---------------|--------:|--------------------|
| Triage | ticket-fetcher dispatch | subagent + MCP | 4 | Skip via `--quick`/`--full` (Item B) |
| Triage | AskUserQuestion popup | tool RTT + user | 1 + user | Skip via `--quick`/`--full` (Item B) |
| Triage | init_workflow.mjs | Node spawn | 0.4 | No |
| 1 | ticket-fetcher (full mode) | subagent + 3-7 MCP calls | 12 | Item C: 5-6s |
| 1->2 | self-approval dance (4 spawns) | Node × 4 | 1.5 | Item D/F: 0.4 |
| 2 | codebase-explorer | subagent + file reads | 8 | No |
| 2 | plan drafting | model gen + write | 5 | No |
| 2->3 | gate-approval transition (3 spawns) | Node × 3 | 1.0 | Item D/F: 0.4 |
| 3 | write tests | model gen | 10 | No |
| 3 | scoped vitest | test runtime | 15 | No |
| 3->4 | gate-approval transition (3 spawns) | Node × 3 | 1.0 | Item D/F: 0.4 |
| 4 | implement | model gen + edits | 20 | No |
| 4 | full vitest | test runtime | 30 | No |
| 4->5 | gate-approval transition (3 spawns) | Node × 3 | 1.0 | Item D/F: 0.4 |
| 5 | run_checks (full) | test runtime | 30 | **Item A: parallel with diff-reviewer** |
| 5 | diff-reviewer | subagent + diff reads | 8 | **Item A: parallel with run_checks** |
| 5 | AC audit + manual checklist | model gen | 5 | No |
| 5->6 | gate-approval transition (3 spawns) | Node × 3 | 1.0 | Item D: 0.4 |
| 6 | generate_push_report + pr_desc | Node × 2 | 1.0 | Already independent — could batch |
| 6 | push execution | git + run_checks + push | 40 | No (sequential by necessity) |

**Full-mode total (mid):** ~193s pre-edit, ~140s post-edit (Item A saves ~22s by parallelizing 5; Item C saves ~6s in phase 1; Items D+F save ~3s across boundaries; Item B saves ~5s at triage). **Reduction: ~27%.**

## Per-phase critical path (quick mode)

| Phase | Step | Dominant cost | Mid (s) | Parallel-eligible? |
|------:|------|---------------|--------:|--------------------|
| Triage | ticket-fetcher dispatch | subagent + MCP | 4 | Skip via `--quick` (Item B) |
| Triage | AskUserQuestion popup | tool RTT + user | 1 + user | Skip via `--quick` (Item B) |
| Triage | init_workflow.mjs | Node spawn | 0.4 | No |
| 3+4 | Q1.2 lazy fetch (post-edit, DC3:B5) | minimal MCP | 2 | If pre-declared `--quick` |
| 3+4 | Q1.4 make change | model gen + edits | 8 | No |
| 3+4 | Q1.5 scoped checks | test runtime | 8 | No |
| 3+4 | Q1.6 internal transitions (4 spawns) | Node × 4 | 1.5 | Item D/F: 0.4 |
| 4->6 | gate-approval transition (3 spawns) | Node × 3 | 1.0 | Item D: 0.4 |
| 6 | generate_push_report + pr_desc | Node × 2 | 1.0 | Batchable |
| 6 | push execution | git + run_checks + push | 25 | No |

**Quick-mode total (mid):** ~52s pre-edit, ~34s post-edit (Item B saves ~5s at triage; Items D+F save ~2s at boundaries; Item C N/A; Item A N/A — phase 5 skipped). **Reduction: ~35%.**

## Ranked findings (top 10)

Ranked by `(wall-clock saved × frequency) / risk`.

| Rank | Item | Finding | Wall-clock saved | Frequency | Risk | Win |
|-----:|------|---------|-----------------:|-----------|------|-----|
| 1 | A | Phase 5 review: dispatch diff-reviewer in parallel with run_checks.mjs | 5-30s typical, up to 60s | Every full-mode workflow | Low (Item A1 design choice) | High |
| 2 | C | Ticket-fetcher fan-out: explicitly batch linked-ticket + Figma fetches in one message | 3-10s | Every multi-link full ticket | Low | High |
| 3 | B | Pre-declared `--quick` flag skips triage subagent + popup | 5-10s + user RTT | Every pre-declared workflow | Medium (state.triage_data must be populated lazily) | High |
| 4 | F+D | Collapse phase-boundary Node spawn chains (4 → 1) | 1-2s per workflow | 5+ boundaries per workflow | Low | Medium |
| 5 | E | Trim frontmatter descriptions (~250 chars → ~200) | <1s + ~420 tokens/turn | Every turn (compounds) | Medium (auto-discovery) | Medium |
| 6 | H | Lean `_workflow-core/SKILL.md`: dedupe tables to references | ~3KB context per skill load × ~5 loads | Every full workflow | Low | Medium |
| 7 | G | Pause-recipe.md format-only | ~2KB saved on load | When skill reads the reference | Low | Low |
| 8 | D | `--then-start N` for explicit phase transitions | ~0.4s per boundary | 4-5 per workflow | Low (must include validate logic) | Low |
| 9 | A1 | Phase 6 pre-push checks could parallelize with PR-description rendering | <1s | Once per workflow | Low | Low |
| 10 | — | `update_state.mjs` --data deep-merge limitation (one level) | N/A | Edge case | Low | Diagnostic only |

## Design choices (confirmed)

| ID | Decision | Choice |
|----|----------|--------|
| DC1 | Phase 5 parallel review on red checks | **A1** — present both findings; single redo cycle handles both |
| DC2 | Pre-declared `--quick`: title source | **B3** — implementor does title-only Jira MCP call before init |
| DC3 | Pre-declared `--quick`: `triage_data` source | **B5** — quick-skill lazily fetches in Q1.2 when needed |
| DC4 | Pre-declared `--full`: skip triage or just popup? | **B6** — only skips popup; keeps `triage_data` seed for phase 1 |
| DC5 | `_workflow-core/SKILL.md` script table location | **H1+H2** — move detail to `references/required-scripts.md`, leave a pointer |

## Edit list (Items A-H)

See [`workflow-v2 latency audit-030ac23c.plan.md`](../../../C:/Users/BCI%20ASIA/.cursor/plans/workflow-v2%20latency%20audit-030ac23c.plan.md) for the full plan.

| Item | Files |
|------|-------|
| A | `skills/reviewer-skill/SKILL.md` (5.2-5.6 restructure) |
| B | `agents/implementor.md` (section 2 add flag handling), `skills/quick-skill/SKILL.md` (Q1.2 lazy fetch) |
| C | `agents/ticket-fetcher.md` (steps 3-6 fan-out wording) |
| D | `skills/_workflow-core/scripts/update_state.mjs` (add `--then`, `--then-start`), `skills/_workflow-core/SKILL.md` (document new flags) |
| F | `skills/planner-skill/SKILL.md` (2.1), `skills/developer-skill/SKILL.md` (3.5+4.1), `skills/quick-skill/SKILL.md` (Q1.6) |
| E | All non-run-logger agent + SKILL.md frontmatter descriptions |
| G | `skills/_workflow-core/references/pause-recipe.md` (shrink to format spec) |
| H | `skills/_workflow-core/SKILL.md` (trim), `skills/_workflow-core/references/required-scripts.md` (new) |

## Validation suite — see Appendix

The test plan is captured below as a regression appendix. Run after each edit batch.

---

# Appendix — Validation Test Suite

## Fixture setup

Group T1 tests need a disposable git repo. Use a workspace-local fixture:

```bash
mkdir -p tmp-fixture && cd tmp-fixture && git init -q && cd ..
export TEST_BUNDLE=plugins/workflow-v2/skills
```

All T1 commands assume `cwd = tmp-fixture`.

## Group T1 — State machine (scripted, deterministic)

Run after Item D + F edits.

### T1.1 — Init full mode + validate phase 1

```bash
node ../$TEST_BUNDLE/_workflow-core/scripts/init_workflow.mjs TEST-1 --title "t" --mode full
node ../$TEST_BUNDLE/_workflow-core/scripts/validate_phase.mjs 1
# expect: exit 0, "Phase 1 may proceed"
```

### T1.2 — Init quick mode + validate phase 4

```bash
node ../$TEST_BUNDLE/_workflow-core/scripts/init_workflow.mjs TEST-2 --title "t" --mode quick
touch .claude/workflow/TEST-2/tests-written.md
node ../$TEST_BUNDLE/_workflow-core/scripts/update_state.mjs 3 in_progress
node ../$TEST_BUNDLE/_workflow-core/scripts/update_state.mjs 3 complete
node ../$TEST_BUNDLE/_workflow-core/scripts/update_state.mjs 3 approved
node ../$TEST_BUNDLE/_workflow-core/scripts/validate_phase.mjs 4
# expect: exit 0
```

### T1.3 — `--then` chain equivalence (Item D)

```bash
# Baseline
node init_workflow.mjs TEST-3A --title t --mode full
node update_state.mjs 1 in_progress
node update_state.mjs 1 complete
node update_state.mjs 1 approved
cat .claude/workflow/TEST-3A/state.json \
  | jq 'del(.created_at,.updated_at,.ticket,.phases[].started_at,.phases[].completed_at,.phases[].approved_at)' \
  > a.json

# Chained
node init_workflow.mjs TEST-3B --title t --mode full
node update_state.mjs 1 in_progress --then complete --then approved
cat .claude/workflow/TEST-3B/state.json \
  | jq 'del(.created_at,.updated_at,.ticket,.phases[].started_at,.phases[].completed_at,.phases[].approved_at)' \
  > b.json

diff a.json b.json
# expect: empty
```

### T1.4 — `--then-start N` honors validate (Item D)

```bash
node init_workflow.mjs TEST-4 --title t --mode full
node update_state.mjs 1 complete --then-start 2
# expect: nonzero exit; phase 2 status remains 'pending'
node read_state.mjs --field phases.2_plan.status --ticket TEST-4
# expect output: pending
```

### T1.5 — `--then` chain atomic on failure (Item D)

```bash
node init_workflow.mjs TEST-5 --title t --mode full
# in_progress -> approved is invalid (must go via complete)
node update_state.mjs 1 in_progress --then approved
# expect: nonzero exit; phase 1 remains 'pending'
node read_state.mjs --field phases.1_context.status --ticket TEST-5
# expect output: pending
```

### T1.6 — Redo cascade still works after chained transitions

```bash
node init_workflow.mjs TEST-6 --title t --mode full
node update_state.mjs 1 in_progress --then complete --then approved
node update_state.mjs 1 in_progress --redo
node read_state.mjs --field phases.1_context.status --ticket TEST-6
# expect: in_progress
node read_state.mjs --field phases.1_context.redo_at --ticket TEST-6
# expect: a timestamp
```

## Group T2 — Triage flag behavior (model-judged)

Run after Item B edits. Requires a real Jira ticket key the team uses.

### T2.1 — `/implementor TEST-Q --quick` (DC2: B3, DC3: B5)

- Implementor must NOT dispatch the ticket-fetcher subagent at triage.
- Implementor SHOULD make one direct Jira MCP call to fetch `summary` only (~1-2s).
- AskUserQuestion popup MUST NOT appear.
- `init_workflow.mjs --mode quick --title "<summary>"` runs.
- `state.triage_data` is `null` or empty in state.json.
- Quick-skill Q1.2 detects empty `triage_data` and fetches description+ACs lazily.

### T2.2 — `/implementor TEST-F --full` (DC4: B6)

- Triage subagent still runs (so phase 1 has its seed).
- AskUserQuestion popup MUST NOT appear.
- Implementor displays the triage summary as a one-line status, then auto-inits with `--mode full`.

### T2.3 — `/implementor TEST-O` (no flag — regression)

- Triage subagent runs.
- Popup shows with quick/full options + heuristic recommendation.
- Behavior identical to pre-edit baseline.

### T2.4 — `/implementor TEST-X --unknown-flag`

- Unknown flag is ignored; behavior reverts to T2.3.

## Group T3 — Phase 5 parallel review (model-judged)

Run after Item A edits.

### T3.1 — Both checks green (DC1: A1)

- `diff-reviewer` Task dispatch and `run_checks.mjs` shell call appear in a SINGLE message (parallel tool calls).
- Total wall-clock ≈ max(diff-reviewer, run_checks), not the sum.
- Review summary integrates both outputs.

### T3.2 — `run_checks` red, diff-reviewer clean (DC1: A1)

- Both still issued in parallel.
- Review summary surfaces test failures as 🔴 PLUS diff-reviewer findings.
- Developer-kickback offer bundles both issue sets.

### T3.3 — Diff-reviewer error or empty output

- `run_checks` results still presented.
- Missing diff-reviewer output surfaced to user (not silently dropped).
- Gate 4 cannot be auto-approved until user acknowledges the missing review.

## Group T4 — Ticket-fetcher parallel fan-out (model-judged)

Run after Item C edits.

### T4.1 — Multi-link ticket (DESIGN + BE + QA)

- After step 2 (completeness detection), all linked-ticket fetches issued in a SINGLE message.
- Figma pass-1 metadata calls parallel.
- Figma pass-2 detail calls parallel.
- Total ticket-fetcher wall-clock significantly lower vs sequential baseline.

### T4.2 — Self-contained main ticket

Description includes Figma URL + API contract + test cases inline.

- Step 2 detects all three skips; step 3 issues zero linked-ticket fetches.
- Only Figma frame fetches happen (parallel).
- Equivalent or faster vs baseline.

### T4.3 — FE-only ticket (no links)

- Step 3 detects no linked tickets; no fan-out.
- Wall-clock at floor (main fetch only).

## Group T5 — Frontmatter trim (mixed)

Run after Item E edits.

### T5.1 — Auto-discovery (model-judged)

For each trimmed agent/skill, invoke a probe prompt and confirm Claude still suggests it:

| Probe | Expected surface |
|-------|------------------|
| "Fetch ticket FE-XXX" | ticket-fetcher |
| "Review this diff against main" | diff-reviewer |
| "Push this branch with a commit message" | push-skill |
| "Audit the ACs against the diff" | reviewer-skill |
| "Explore the codebase for ..." | codebase-explorer |
| "Plan implementation for ticket FE-XXX" | planner-skill |
| "Quick fix for label change FE-XXX" | quick-skill |
| "Implement /implementor FE-XXX" | implementor |

Failure: any probe stops surfacing. Mitigation: restore the dropped trigger phrase until it does.

### T5.2 — Description length cap (scripted)

```bash
grep -hE "^description:" plugins/workflow-v2/agents/codebase-explorer.md \
  plugins/workflow-v2/agents/diff-reviewer.md \
  plugins/workflow-v2/agents/implementor.md \
  plugins/workflow-v2/agents/ticket-fetcher.md \
  plugins/workflow-v2/skills/*/SKILL.md \
  | awk '{ print length($0)-13, $0 }' | sort -rn | head -10
# expect: every line's char count ≤ 350 (run-logger excluded from the file list)
```

## Group T6 — End-to-end smoke (model-judged)

Run after ALL edits land, before bumping to v2.3.0-beta.1.

### T6.1 — Quick path

`/implementor <real-label-change-ticket> --quick`

Record:
- Total wall-clock from invocation to "Pushed".
- Token consumption (session indicator).
- Number of subagent dispatches (expect: 0 at triage, 0-1 in quick-skill codebase peek, 0 in push-skill).

**Target: ≥25% wall-clock reduction vs pre-edit baseline.**

### T6.2 — Full path

`/implementor <real-feature-ticket> --full`

Record same metrics. **Target: ≥35% wall-clock reduction.**

### T6.3 — Baseline comparison

```
| Metric                       | Pre-edit | Post-edit | Delta |
|------------------------------|---------:|----------:|------:|
| Quick wall-clock             |          |           |       |
| Full wall-clock              |          |           |       |
| Quick tokens                 |          |           |       |
| Full tokens                  |          |           |       |
| Subagent dispatches (full)   |          |           |       |
```

## Acceptance criteria

- All T1 tests pass deterministically.
- T2-T5 model-judged tests show expected behavior on at least one real-ticket pass.
- T6 shows ≥25% (quick) and ≥35% (full) wall-clock reduction.
- `node --check` clean on all changed `.mjs`.
- All manifests JSON-parse clean.
- No stale references to old paths/flags.

---

*Audit generated: 2026-05-18. Baseline plugin version: 2.2.0-beta.1.*
