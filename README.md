# Claude Code Plugin Marketplace

A Claude Code plugin marketplace for the **Frontend TNLM team** — browse and install skills and agent bundles into your projects.

## What is this?

This repo is a Claude Code plugin marketplace maintained by the Frontend TNLM team. Each plugin is a collection of skill and agent markdown files that extend what Claude can do in your project. Claude Code installs plugins natively — no scripts, no build tools, no package manager.

## Install

Add this marketplace to Claude Code once:

```bash
/plugin marketplace add https://github.com/<owner>/<repo>.git
```

Then install any plugin:

```bash
/plugin install workflow@sirius-fe-tnlm
/plugin install automation-dict@sirius-fe-tnlm
```

Update all plugins at any time:

```bash
/plugin marketplace update sirius-fe-tnlm
```

## Available Plugins

| Name | Version | Category | Tags | Description |
|------|---------|----------|------|-------------|
| [workflow](plugins/workflow/) | 1.0.0 | workflow | workflow, tdd, jira, figma | Planner/developer/reviewer TDD pipeline with Jira + Figma. 6-phase state machine, human approval gates. |
| [workflow-v2](plugins/workflow-v2/) | 2.0.0-beta.1 | workflow | workflow, tdd, jira, figma, beta | **Beta** — single `/implementor` orchestrator with triage step (quick/full path). Install instead of workflow, not alongside. |
| [fe-workflow](plugins/fe-workflow/) | 1.0.0 | workflow | workflow, tdd, jira, figma, frontend | Single `/implementor` command + per-phase worker subagents (Sonnet/Haiku). Full path = 3 gates (plan/implementation/push); review non-gating unless blockers. Promoted from workflow-v2 — install only one workflow plugin at a time. |
| [automation-dict](plugins/automation-dict/) | 1.0.0 | testing | testing, automation, react, testid | Maintains `public/automation-dict.json` — a registry of every data-testid in a React codebase. |
| [tnlm-font-icon](plugins/tnlm-font-icon/) | 1.0.0 | tooling | icons, figma, font, icomoon | Converts Figma stroke SVGs to filled IcoMoon TTF/WOFF font glyphs for the TNLM icon set. |
| [add-tnlm-font-icon](plugins/add-tnlm-font-icon/) | 1.0.0 | tooling | icons, figma, font, node | Standalone guide for adding TNLM font icons using an inline Node.js script approach. |
| [code-review](plugins/code-review/) | 1.0.0 | tooling | code-review, bitbucket, pr, review | Multi-agent code review of a Bitbucket PR. Auto-detects workspace/repo from git remote; `--comment` posts inline comments via the Bitbucket REST API. |

## Auto-install for your team

Add this to your project's `.claude/settings.json` so team members are prompted to install the marketplace automatically when they open the project:

```json
{
  "extraKnownMarketplaces": {
    "sirius-fe-tnlm": {
      "source": {
        "source": "url",
        "url": "https://github.com/<owner>/<repo>.git"
      }
    }
  }
}
```

To enable specific plugins by default:

```json
{
  "enabledPlugins": {
    "workflow@sirius-fe-tnlm": true
  }
}
```

## How Plugins Work

Each plugin lives in `plugins/<name>/` and follows the Claude Code plugin structure:

```
plugins/<name>/
  .claude-plugin/
    plugin.json     ← manifest: name, description, version
  agents/           ← agent markdown files (optional)
  skills/           ← skill directories, each with a SKILL.md (optional)
  README.md         ← human-readable description and usage
```

The marketplace catalog is at `.claude-plugin/marketplace.json` in this repo root. It lists every plugin with its source path, tags, agents, and skills.

## Browse plugins from Claude

If you have this repo cloned and open in Claude Code, the `/marketplace` skill lets you browse:

```
/marketplace list
/marketplace list --tag figma
/marketplace list --category testing
/marketplace info workflow
```

## Contributing a Plugin

1. Create `plugins/<your-plugin-name>/` with the structure above.
2. Add `plugins/<your-plugin-name>/.claude-plugin/plugin.json` (name, description, version).
3. Add an entry to `.claude-plugin/marketplace.json`.
4. Open a PR — include what problem the plugin solves and any MCP server or Python requirements.

**`plugin.json` (minimal):**

```json
{
  "name": "my-plugin",
  "description": "One-line description.",
  "version": "1.0.0"
}
```

**`.claude-plugin/marketplace.json` entry:**

```json
{
  "name": "my-plugin",
  "source": "./plugins/my-plugin",
  "description": "One-line description.",
  "version": "1.0.0",
  "author": { "name": "your-name" },
  "license": "MIT",
  "category": "tooling",
  "tags": ["tag1", "tag2"],
  "skills": ["./skills/my-skill"],
  "agents": [],
  "commands": []
}
```

## Private repo auto-updates

Since this is a private GitHub repo, background auto-updates require auth in your environment. Either run `gh auth login` (and `gh auth setup-git`), or export a token:

```bash
export GITHUB_TOKEN=<your-personal-access-token-or-fine-grained-token>
```

Add this to your shell config (`.bashrc`, `.zshrc`) so Claude Code can pull updates at startup without prompting.

## Validate

```bash
/plugin validate .
```

## License

MIT
