# fe-workflow (beta)

A single-entry TDD feature development pipeline for Claude Code. The `/implementor` slash command runs in the main conversation, reads `state.json`, and dispatches a **per-phase worker subagent** at each phase. A triage step at workflow start picks between the quick path (one gate) and the full path (three gates: plan, implementation, push — review runs between the last two and only stops on blockers).

> **Two deliberate architecture choices (don't undo them):**
> 1. The orchestrator is a **command**, not a subagent — each gate ends the turn and waits for your next message, and only the main conversation loop can take that follow-up turn. A subagent would run straight through the gates without pausing.
> 2. The phase work runs in **worker subagents** (`planner-worker`/`developer-worker`/`reviewer-worker`/`quick-worker` on Sonnet, `push-worker` on Haiku). Each does its heavy work (Jira/Figma fetch, codebase reads, drafting, edits, diff review, scoped tests) in its **own disposable context** and returns only a ~4-line gate summary. The orchestrator holds gate summaries and file paths — never full tickets/plans/diffs. This (plus running off Opus) is what keeps cost and time down.

> ⚠️ **BETA — staging plugin for the next-generation workflow design.** Install **instead of** `workflow`, not alongside (both register the same agent names and target-project workspace path). Pending follow-up fixes from the audit (no medium tier, no QA loop, no PR auto-create, missing `issue_type` in triage payload). Use for testing on non-critical tickets only. Once verified, will be promoted to `workflow` and this plugin will be removed.

## What it does

On `/implementor FE-1234`:

1. **Triage** (new workflows only) — a minimal **direct** Jira fetch (no worker) shows you the ticket title + ACs and asks: quick path or full path? A light heuristic proposes a default based on description length, AC count, and keyword matches.
2. **Dispatch** — based on `state.json`, dispatch the matching worker subagent (via Task):
   - Full path: `planner-worker` → `developer-worker` (×2: tests, then code) → `reviewer-worker` → `push-worker`
   - Quick path: `quick-worker` → `push-worker`
3. **Gate** — each worker writes its artifacts to disk and returns a standard ~4-line gate summary. The implementor relays it, ends its turn, and waits for `Approved` on your next message. (Gate 3 is the push gate: `push-worker` only assembles the report; the implementor presents it and runs the push itself on "push it".)
4. **Approve / redo** — `update_state.mjs` advances or rolls back. Redo cascades downstream — and re-runs in a fresh disposable worker, so iteration doesn't bloat your conversation.

### Full path — 6 internal phases / **3 user gates**

The 6 internal phases give the state machine granularity, but the user stops at only **3 gates**: plan, implementation, push. The red/tests phase is an internal self-check (no stop), and review runs automatically unless it finds blockers.

| Phase | Worker | Gate? | Output |
|-------|--------|-------|--------|
| 1 | planner-worker | — | Fetch Jira + linked tickets + Figma + API contracts; resolve choice-blockers → `context.md` |
| 2 | planner-worker | **Gate 1 — plan** | File-level implementation plan → `plan.md` |
| 3 | developer-worker | — (internal) | Write failing tests (red), verify they fail for the right reason → `tests-written.md` |
| 4 | developer-worker | **Gate 2 — implementation** | Implement to green (tests + code are one gate) |
| 5 | reviewer-worker | non-gating unless 🔴 | Run the single full check, review diff, audit ACs, classify findings → `ac-check.md`, `manual-checklist.md` |
| 6 | push-worker (+ orchestrator) | **Gate 3 — push** | Worker assembles `push-report.md` + `pr-description.md`; orchestrator gates on "push it" and runs the push |

After Gate 2 is approved, `reviewer-worker` runs automatically: a **clean** review flows straight to push prep (no stop); a review with 🔴 **blocking** findings stops and offers a kickback to the developer. Run `manual-checklist.md` in the browser before confirming the push.

### Quick path — 2 gates

| Phase | Worker | Output |
|-------|--------|--------|
| 3+4 (combined) | quick-worker | Make the change directly. Run scoped checks (test + types + lint on touched files). |
| 6 | push-worker | Assemble lean push report (mode-aware: omits AC/manual rows) → `push-report.md`, `pr-description.md` |

Phases 1, 2, 5 are pre-marked `skipped` at init. The state machine treats `skipped` as equivalent to `approved` for prereq checks, so quick-worker can advance directly to phase 6.

State is persisted to `.claude/workflow/<TICKET-KEY>/state.json`. Each gate requires human approval before the next phase starts. Phases can be redone; downstream phases are invalidated on redo.

## Open-question resolution (full path)

When the inline ticket fetch surfaces anomalies (conflicting specs, wait-or-stub decisions, etc.), planner-worker classifies them:

- **Choice/blocker** — resolved interactively via `AskUserQuestion` at the end of phase 1, before drafting plan.md. Up to 4 questions per popup.
- **Choice/non-blocker** — planner writes a default into context.md; user can override at Gate 1.
- **Freeform/blocker** — written to context.md under "Outstanding blockers" with `[BLOCKER]` prefix. Developer-skill hard-stops at phase 3 start until the user edits the file to remove the marker.

## Requirements

- Node.js 20+ (uses native ESM and `node:util.parseArgs`)
- MCP servers: **Atlassian Rovo** (Jira + Confluence) and **Figma**
- Your project's `CLAUDE.md` should document: stack conventions, Jira project prefix, component patterns

## Cost & performance

**Run this workflow in a Sonnet session.** The pipeline is mechanical and heavily guard-railed (TDD red/green, templates, AC audit, reference bars) — Opus's extra reasoning doesn't earn its 3–5× premium here, and the full-mode run accumulates a large context across phases. The `/implementor` command pins `model: sonnet`, but gate-resume turns (after you type *Approved*) run in your **session** model, so switch the session to Sonnet (`/model sonnet`) before a run.

The full test suite (`run_checks.mjs`: full vitest + type-check + lint) runs **once**, at the review gate. Developer phases use scoped `vitest run <paths>`; the pre-push guard uses `run_checks.mjs --scope <changed-paths>`. Don't add full-suite runs elsewhere — it doubles the slowest step.

## Installed files

**Command** (in `.claude/commands/`):
- `implementor.md` — single entry point (`/implementor`); runs in the main conversation, does triage, dispatches workers, and owns the gates

**Worker agents** (in `.claude/agents/`) — each runs one phase in a disposable context and returns only a gate summary:
- `planner-worker.md` (Sonnet) — phases 1-2: fetches ticket/Figma/linked context inline, explores codebase inline, writes `context.md` + `plan.md`
- `developer-worker.md` (Sonnet) — phases 3-4: failing tests (red), then implementation (green); scoped tests only
- `reviewer-worker.md` (Sonnet) — phase 5: single full check + inline diff review + AC audit + manual checklist
- `quick-worker.md` (Sonnet) — quick-path phases 3+4 combined
- `push-worker.md` (Haiku) — phase 6 (both modes): **assembles** the push report + PR description and returns "push ready" (the orchestrator owns the "push it" gate, scoped pre-push guard, and the push)

**Skills** (in `.claude/skills/`) — the workers read these as their step-by-step procedures:
- `_workflow-core/` — shared state machine, path conventions, gate logic, mode handling, `run_checks.mjs`; plus the inline-gather procedure references (`ticket-fetch.md`, `codebase-explore.md`, `diff-review.md`)
- `planner-skill/` — planner phase procedures + templating scripts
- `developer-skill/` — developer phase procedures + test-failure validation
- `reviewer-skill/` — **phase 5** — checks, AC audit, manual checklist, findings classification (🔴/🟡/⚪)
- `push-skill/` — **phase 6 for both modes** — git inspect, assemble `push-report.md` + `pr-description.md`, gated push. Reads `state.mode` to render full or lean output
- `quick-skill/` — quick-path phases 3+4 (combined work gate). Hands phase 6 off to `push-worker`

## Usage

```
/implementor TNLM-1234
```

On a new workflow, you'll be asked to pick **quick** or **full**. On resume, the implementor reads `state.json` and continues from where you left off — no triage re-prompt.

If you want to force a path on a new workflow without going through the triage popup, you can run `init_workflow.mjs` manually before invoking the implementor — but the triage step costs ~1-2k tokens and gives you a sanity-check on the ticket, so it's recommended for first-time invocations.
