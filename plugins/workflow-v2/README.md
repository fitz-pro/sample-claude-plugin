# workflow-v2 (beta)

A single-entry TDD feature development pipeline for Claude Code. One orchestrator agent (`implementor`) reads `state.json` and dispatches the appropriate role-skill at each phase. A triage step at workflow start picks between the quick path (one gate, ~5-10k tokens) and the full path (five gates with TDD + review, ~35-60k tokens).

> ⚠️ **BETA — staging plugin for the next-generation workflow design.** Install **instead of** `workflow`, not alongside (both register the same agent names and target-project workspace path). Pending follow-up fixes from the audit (no medium tier, no QA loop, no PR auto-create, missing `issue_type` in triage payload). Use for testing on non-critical tickets only. Once verified, will be promoted to `workflow` and this plugin will be removed.

## What it does

On `/implementor FE-1234`:

1. **Triage** (new workflows only) — a minimal Jira fetch shows you the ticket title + ACs and asks: quick path or full path? A light heuristic proposes a default based on description length, AC count, and keyword matches.
2. **Dispatch** — based on `state.json`, dispatch the right skill:
   - Full path: planner-skill → developer-skill → reviewer-skill → push-skill
   - Quick path: quick-skill → push-skill
3. **Gate** — each skill prints a standard gate summary and stops. Implementor relays the gate and waits for `Approved`.
4. **Approve / redo** — `update_state.mjs` advances or rolls back. Redo cascades downstream.

### Full path — 6 internal phases / 5 gates

| Phase | Skill | Output |
|-------|-------|--------|
| 1 | planner-skill | Fetch Jira ticket + linked tickets, Figma specs, API contracts; resolve choice-blocker open questions interactively → `context.md` |
| 2 | planner-skill | Produce file-level implementation plan → `plan.md` |
| 3 | developer-skill | Write failing tests (red), verify they fail for the right reason → `tests-written.md` |
| 4 | developer-skill | Implement code to make tests pass (green) |
| 5 | reviewer-skill | Run checks, audit ACs, classify findings (🔴 / 🟡 / ⚪) → `ac-check.md`, `manual-checklist.md` |
| 6 | push-skill | Assemble push report, execute push on approval → `push-report.md`, `pr-description.md` |

### Quick path — 2 gates

| Phase | Skill | Output |
|-------|-------|--------|
| 3+4 (combined) | quick-skill | Make the change directly. Run scoped checks (test + types + lint on touched files). |
| 6 | push-skill | Assemble lean push report (mode-aware: omits AC/manual rows) → `push-report.md`, `pr-description.md` |

Phases 1, 2, 5 are pre-marked `skipped` at init. The state machine treats `skipped` as equivalent to `approved` for prereq checks, so quick-skill can advance directly to phase 6.

State is persisted to `.claude/workflow/<TICKET-KEY>/state.json`. Each gate requires human approval before the next phase starts. Phases can be redone; downstream phases are invalidated on redo.

## Open-question resolution (full path)

When ticket-fetcher surfaces anomalies (conflicting specs, wait-or-stub decisions, etc.), planner-skill classifies them:

- **Choice/blocker** — resolved interactively via `AskUserQuestion` at the end of phase 1, before drafting plan.md. Up to 4 questions per popup.
- **Choice/non-blocker** — planner writes a default into context.md; user can override at Gate 1.
- **Freeform/blocker** — written to context.md under "Outstanding blockers" with `[BLOCKER]` prefix. Developer-skill hard-stops at phase 3 start until the user edits the file to remove the marker.

## Requirements

- Node.js 20+ (uses native ESM and `node:util.parseArgs`)
- MCP servers: **Atlassian Rovo** (Jira + Confluence) and **Figma**
- Your project's `CLAUDE.md` should document: stack conventions, Jira project prefix, component patterns

## Installed files

**Agents** (in `.claude/agents/`):
- `implementor.md` — single entry point; runs triage and dispatches skills
- `ticket-fetcher.md` — subagent for lazy Jira/Figma fetching (supports `mode: "triage"` for the implementor's triage call)
- `codebase-explorer.md` — subagent for finding reusable patterns
- `diff-reviewer.md` — subagent for isolated diff analysis
- `run-logger.md` — logs execution metadata to the team Confluence page (project-specific; unrelated to the workflow itself)

**Skills** (in `.claude/skills/`):
- `_workflow-core/` — shared state machine, path conventions, gate logic, mode handling, `run_checks.mjs` (test/type/lint runner used by reviewer phase 5 and push-skill phase 6)
- `planner-skill/` — full-path planner phase procedures + templating scripts
- `developer-skill/` — full-path developer phase procedures + test-failure validation
- `reviewer-skill/` — full-path **phase 5 only** — automated checks, AC audit, manual checklist, findings classification (🔴/🟡/⚪)
- `push-skill/` — **phase 6 for both modes** — git inspect, assemble `push-report.md` + `pr-description.md`, gated push execution. Reads `state.mode` to render full or lean output
- `quick-skill/` — quick-path phases 3+4 (combined work gate). Hands phase 6 off to `push-skill`

## Usage

```
/implementor TNLM-1234
```

On a new workflow, you'll be asked to pick **quick** or **full**. On resume, the implementor reads `state.json` and continues from where you left off — no triage re-prompt.

If you want to force a path on a new workflow without going through the triage popup, you can run `init_workflow.mjs` manually before invoking the implementor — but the triage step costs ~1-2k tokens and gives you a sanity-check on the ticket, so it's recommended for first-time invocations.

The `run-logger` agent (logs to Confluence) is project-specific and is NOT used by the workflow itself. Add it manually if your team uses it.
