# workflow

A complete end-to-end TDD feature development pipeline for Claude Code. Three role-based agents (planner, developer, reviewer) work through a six-phase state machine with human approval gates at each transition.

## What it does

| Phase | Role | Output |
|-------|------|--------|
| 1 | Planner | Fetch Jira ticket + linked tickets, Figma specs, API contracts → `context.md` |
| 2 | Planner | Produce file-level implementation plan with open questions resolved → `plan.md` |
| 3 | Developer | Write failing tests (red phase), verify they fail for the right reason |
| 4 | Developer | Implement code to make tests pass (green phase) |
| 5 | Reviewer | Run checks, audit acceptance criteria, classify findings (🔴 blocking / 🟡 recommended / ⚪ followup) |
| 6 | Reviewer | Assemble push report, create PR description, execute git operations |

State is persisted to `.claude/workflow/<TICKET-KEY>/state.json`. Each phase produces an artifact and requires human approval before the next phase starts. Phases can be redone; downstream phases are invalidated on redo.

## Requirements

- Python 3.9+
- MCP servers: **Atlassian Rovo** (Jira + Confluence) and **Figma**
- Your project's `CLAUDE.md` should document: stack conventions, Jira project prefix, component patterns

## Installed files

**Agents** (in `.claude/agents/`):
- `planner.md` — context gathering + plan creation
- `developer.md` — TDD implementation (red → green)
- `reviewer.md` — diff audit + push report
- `codebase-explorer.md` — subagent for finding reusable patterns
- `ticket-fetcher.md` — subagent for lazy-loading Jira/Figma context
- `diff-reviewer.md` — subagent for isolated diff analysis
- `run-logger.md` — logs execution metadata to the team Confluence page and prompts human hallucination verification

**Skills** (in `.claude/skills/`):
- `_workflow-core/` — shared state machine, path conventions, gate logic
- `planner-skill/` — planner phase procedures + templating scripts
- `developer-skill/` — developer phase procedures + test validation scripts
- `reviewer-skill/` — reviewer phase procedures + PR generation scripts

## Usage

```
/planner TNLM-1234
/developer TNLM-1234
/reviewer TNLM-1234
```

The `run-logger` agent (logs to Confluence) is project-specific and is NOT included in this plugin. Add it manually if your team uses it.
