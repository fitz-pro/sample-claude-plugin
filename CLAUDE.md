# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Purpose

This is the **Frontend TNLM Claude Code plugin marketplace** — a distribution repo for Claude Code skills and agents tailored to the Frontend TNLM team's workflow. It is not a frontend application; there is no package.json, build pipeline, or deployable artifact. The repo contains documentation, Python scripts, and markdown-based agent/skill templates.

## Repository Structure

```
.claude-plugin/marketplace.json   ← central plugin catalog (master manifest)
.claude/skills/marketplace/       ← pre-installed skill for browsing plugins
plugins/<name>/
  .claude-plugin/plugin.json      ← per-plugin manifest
  agents/                         ← markdown agent files
  skills/                         ← skill directories (each with SKILL.md)
  README.md
```

## Browsing Plugins

The marketplace skill is pre-installed. Use it to explore available plugins:

```
/marketplace list
/marketplace list --tag testing
/marketplace list --category workflow
/marketplace info <plugin-name>
```

## Available Plugins

| Plugin | Category | Key Commands | External Requirements |
|--------|----------|--------------|-----------------------|
| **workflow** | workflow | `/planner`, `/developer`, `/reviewer` | Python 3.9+, Atlassian Rovo MCP, Figma MCP |
| **workflow-v2** (beta) | workflow | `/implementor` | Node.js 20+, Atlassian Rovo MCP, Figma MCP |
| **fe-workflow** | workflow | `/implementor` | Node.js 20+, Atlassian Rovo MCP, Figma MCP |
| **automation-dict** | testing | `/automation-dict update\|check\|diagnose` | Python 3.9+ |
| **tnlm-font-icon** | tooling | `/new-lm-icon` | Python 3.9+, fonttools, Figma MCP |
| **add-tnlm-font-icon** | tooling | `/add-tnlm-font-icon` | Node.js, Figma MCP |
| **code-review** | tooling | `/code-review` | `curl`, `$BITBUCKET_TOKEN`, Bitbucket Cloud repo |

## Plugin Architecture

### marketplace.json

The root `.claude-plugin/marketplace.json` is the authoritative catalog. Each entry includes:

```json
{
  "name": "plugin-name",
  "version": "1.0.0",
  "description": "...",
  "category": "workflow|testing|tooling",
  "tags": ["tag1", "tag2"],
  "agents": [{ "name": "agent-name", "install": "path/in/target/.claude/agents/" }],
  "skills": [{ "name": "skill-name", "install": "path/in/target/.claude/skills/" }]
}
```

### Per-plugin manifest (`plugin.json`)

Minimal manifest under `plugins/<name>/.claude-plugin/plugin.json`. References agents and skills relative to the plugin directory.

## Adding a New Plugin

1. Create `plugins/<name>/` with the structure above
2. Write agents in `agents/*.md` and skills in `skills/<skill-name>/SKILL.md`
3. Add an entry to `.claude-plugin/marketplace.json`
4. Validate: `/plugin validate .`
5. Open a PR describing the problem the plugin solves and its requirements

## workflow Plugin — State Machine

The `workflow` plugin runs a 6-phase TDD pipeline with human approval gates:

| Phase | Role | Produces |
|-------|------|----------|
| 1 | Planner | `context.md` (Jira + Figma context) |
| 2 | Planner | `plan.md` (file-level implementation plan) |
| 3 | Developer | Failing tests (red) → `tests-written.md` |
| 4 | Developer | Implementation (green) |
| 5 | Reviewer | `ac-check.md` (diff audit) |
| 6 | Reviewer | `pr-description.md` + push |

State is persisted to `.claude/workflow/<TICKET-KEY>/state.json` in the **target project** (not this repo). Python scripts under `plugins/workflow/scripts/` manage state transitions.

**The target project must have a `CLAUDE.md`** documenting its stack, Jira prefix, and component patterns — the planner agent reads it.

## workflow-v2 — beta track

`workflow-v2` is the staging plugin for the next-generation single-orchestrator design. **Install instead of `workflow`, not alongside** — both plugins register the same agent names (`implementor`, `ticket-fetcher`, etc.) and the same target-project workspace path (`.claude/workflow/<KEY>/state.json`), and would conflict if active simultaneously.

Key differences from v1:
- One entry point: `/implementor <TICKET-KEY>` (replaces `/planner`, `/developer`, `/reviewer`)
- Triage step at workflow init asks "quick path or full path?" with a heuristic recommendation
- Quick path skips planner + reviewer audit for trivial tickets (one gate, ~5-10k tokens)
- Full path keeps the original 5-gate TDD pipeline
- Structured open-questions schema: choice-type blockers resolved via popup; freeform blockers still use `[BLOCKER]` markers
- State machine adds `mode` ("quick"/"full"), `triage_data` (cached main-ticket fetch), and `skipped` phase status (for pre-skipped phases in quick mode)
- **Push split into `push-skill`** (v2.2): phase 6 (assemble push report + execute push) lives in its own skill, shared by full mode (after reviewer) and quick mode (after quick-skill). Reviewer-skill now owns phase 5 only. `run_checks.mjs` moved to `_workflow-core/scripts/`.

Status: pending follow-up fixes identified in the audit (no medium tier, no QA loop, no PR auto-create, missing `issue_type` in triage payload, `current_phase = 6` sentinel). **Use for testing on non-critical tickets only.**

When promoted: workflow-v2 becomes workflow; old workflow is removed.

## fe-workflow — promoted from workflow-v2

`fe-workflow` is the worked-up, current line of the v2 design (the `workflow-v2` entry above is kept as the original beta snapshot). **Install only one of `workflow` / `workflow-v2` / `fe-workflow` at a time** — they share skill/agent names and the same target-project workspace path (`.claude/workflow/<KEY>/state.json`) and would conflict if active simultaneously.

Architecture (differs from the workflow-v2 beta):
- **`/implementor` is a slash command** (in `commands/`), not a subagent, so it runs in the main conversation and each approval gate pauses for the user's next message.
- **Per-phase worker subagents** (`planner-worker`/`developer-worker`/`reviewer-worker`/`quick-worker` on Sonnet, `push-worker` on Haiku): each does its heavy work (fetch/draft/edit/diff-review) in a disposable context and returns only a ~4-line gate summary, so the main conversation stays lean. **No Opus.** Workers can't spawn subagents, so gathering is inline (the old `ticket-fetcher`/`codebase-explorer`/`diff-reviewer` agents are now procedure references under `_workflow-core/references/`).
- **Full path = 3 user gates** (plan, implementation, push); the review step runs automatically and only stops on 🔴 blockers; manual verification is a pre-push recommendation. Quick path = 1 work gate + push.
- **Path resolution** via `${CLAUDE_PLUGIN_ROOT}/skills` (the command resolves it and passes the absolute path to each worker — env var isn't guaranteed inside subagents).
- **No temp files:** triage data is piped into `state.triage_data` via `cache_triage.mjs` (stdin heredoc); the planner pipes its payload into `fill_context.mjs` on stdin — neither leaves a `*-triage.json` / `*-full-context.json` behind.
- **Test cadence:** the full suite (`run_checks.mjs`) runs once at the review gate; dev phases use scoped `vitest run`; the pre-push guard uses `run_checks.mjs --scope`.
- **Known gap:** planner choice-blocker open questions currently fall through to `[BLOCKER]` in `context.md` (the worker can't run `AskUserQuestion`); resolve by editing the file.

## Private Repo Setup

This repo is hosted on a private GitHub instance. For auto-update commands to work, authenticate with the `gh` CLI (`gh auth login`) or set a token:

```bash
export GITHUB_TOKEN=<your-personal-access-token-or-fine-grained-token>
```

Remote: `https://github.com/fitz-pro/sample-claude-plugin.git`

> Note: the **code-review** plugin is the exception — it operates on the client's Bitbucket Cloud repository and still uses `$BITBUCKET_TOKEN`. See `plugins/code-review/README.md`.
