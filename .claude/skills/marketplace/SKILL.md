---
name: marketplace
description: Browse Claude Code plugins from this marketplace repo. Subcommands: list, info.
---

# Marketplace Skill

This skill is a browser for the plugins in this repo. It reads `.claude-plugin/marketplace.json` at the repo root — the official Claude Code marketplace catalog.

**To install plugins**, use native Claude Code commands (not this skill):
```
/plugin marketplace add https://bitbucket.org/<workspace>/<repo>.git
/plugin install <plugin-name>@sirius-fe-tnlm
```

---

## Subcommands

### `/marketplace list [--tag <tag>] [--category <category>]`

1. Read `.claude-plugin/marketplace.json` from the repo root.
2. Print a formatted markdown table with columns: **Name**, **Version**, **Category**, **Tags**, **Description**.
3. If `--tag <tag>` is given, show only plugins where `tags` contains that value.
4. If `--category <category>` is given, show only plugins where `category` equals that value.

Example output:

```
| Name                | Version | Category | Tags                          | Description                                     |
|---------------------|---------|----------|-------------------------------|-------------------------------------------------|
| workflow            | 1.0.0          | workflow | workflow, tdd, jira, figma    | Planner/developer/reviewer TDD pipeline…        |
| workflow-v2         | 2.0.0-beta.1   | workflow | workflow, tdd, jira, figma    | BETA — single /implementor orchestrator…        |
| fe-workflow         | 1.0.0          | workflow | workflow, tdd, jira, figma    | Single /implementor command + per-phase workers… |
| automation-dict     | 1.0.0          | testing  | testing, automation, react    | Maintains public/automation-dict.json…          |
| tnlm-font-icon      | 1.0.0   | tooling  | icons, figma, font, icomoon   | Converts Figma stroke SVGs to font glyphs…      |
| add-tnlm-font-icon  | 1.0.0   | tooling  | icons, figma, font, node      | Standalone guide for adding TNLM font icons…    |
```

---

### `/marketplace info <plugin-name>`

1. Read `.claude-plugin/marketplace.json` and find the plugin entry by name.
2. Read `plugins/<plugin-name>/.claude-plugin/plugin.json`.
3. Read `plugins/<plugin-name>/README.md` if it exists.
4. Print all fields in a readable format:
   - Name, version, category, description
   - Tags, author, license
   - What gets installed: agents, skills, commands (from the marketplace entry)
   - Full README content if available

---

## Notes

- This skill is self-hosting: it ships pre-installed in this repo's own `.claude/skills/marketplace/SKILL.md`.
- Read-only — all operations use the Read tool only.
- Plugin manifests are at `plugins/<name>/.claude-plugin/plugin.json` (minimal: name, description, version).
- Full plugin metadata (agents, skills, tags, etc.) lives in `.claude-plugin/marketplace.json`.
- `run-logger.md` is a team-only agent registered in the marketplace. It contains hardcoded Confluence IDs specific to the TNLM team — it works because this is a private team repo.
- The `workflow`, `workflow-v2`, and `fe-workflow` plugins are mutually exclusive — they share skill/agent names and the same `.claude/workflow/<KEY>` workspace path; install only one.
