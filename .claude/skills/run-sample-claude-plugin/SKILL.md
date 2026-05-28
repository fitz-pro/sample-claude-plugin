---
name: run-sample-claude-plugin
description: Run, validate, and smoke-test the sirius-fe-tnlm Claude Code plugin marketplace. Use when asked to run, validate, check, build, or CI-test this repo, the marketplace catalog, or a plugin — confirms marketplace.json and every plugin it lists resolve to real files on disk, and that bundled helper scripts parse.
---

# Run: sample-claude-plugin (sirius-fe-tnlm marketplace)

This repo is a **Claude Code plugin marketplace**, not an app — no server, GUI,
or build artifact. "Running" it means proving the catalog holds together:
`.claude-plugin/marketplace.json` parses, and every plugin it lists resolves to
real files on disk (its `plugin.json` and every referenced agent / skill /
command path). That's the build/CI gate this repo otherwise has none of.

The driver is [.claude/skills/run-sample-claude-plugin/driver.mjs](driver.mjs).
All paths below are relative to the repo root (the dir with
`.claude-plugin/marketplace.json`).

## Prerequisites

- Node.js (tested on v25; any modern Node works — uses only `node:` builtins).
- Python 3 — only for `--scripts`, which compiles the bundled `.py` helpers.

No `npm install`: there is no `package.json` and the driver has zero deps.

## Run (agent path)

From the repo root:

```bash
node .claude/skills/run-sample-claude-plugin/driver.mjs
```

Expected on a healthy catalog (exit 0):

```
marketplace: sirius-fe-tnlm
root:        /Users/.../sample-claude-plugin
plugins:     7 checked

✓ catalog is consistent (0 warning(s))
```

Any broken reference prints a `✖` line and exits **1** — e.g. a plugin whose
`agents`/`skills`/`commands` path doesn't exist, a missing or malformed
`plugin.json`, or invalid `marketplace.json`.

### Flags

```bash
# Validate one plugin only
node .claude/skills/run-sample-claude-plugin/driver.mjs --plugin workflow

# Also flag on-disk .md files not referenced by the catalog (warnings)
node .claude/skills/run-sample-claude-plugin/driver.mjs --orphans

# Also syntax-check every bundled .mjs (node --check) and .py (py_compile)
node .claude/skills/run-sample-claude-plugin/driver.mjs --scripts

# Machine-readable summary
node .claude/skills/run-sample-claude-plugin/driver.mjs --json
```

Flags combine, e.g. `--orphans --scripts`. Use `--scripts` as the
closest thing to "compile the whole repo" — it covers 25 `.mjs` + 14 `.py`.

## Working on a plugin's helper scripts (direct invocation)

The `workflow` / `workflow-v2` / `fe-workflow` plugins ship `.mjs`/`.py`
helpers (`read_state`, `init_workflow`, `run_checks`, …). They are **not**
standalone-runnable from this repo — they expect a `.claude/workflow/<KEY>/`
workspace in a *target project*. Run without one and they print
`ERROR: no .claude/workflow/ directory found` (and exit 0). To prove such a
script merely parses after editing it, use the syntax gate:

```bash
node --check plugins/fe-workflow/skills/_workflow-core/scripts/read_state.mjs
python3 -m py_compile plugins/workflow/skills/_workflow-core/scripts/read_state.py
```

(`driver.mjs --scripts` does both across the whole tree.)

## Run (human path)

Inside Claude Code, `/plugin validate .` is the native equivalent, and
`/marketplace list` / `/marketplace info <name>` browse the catalog. These are
Claude Code commands — they don't run from a plain shell, which is exactly why
`driver.mjs` exists.

## Gotchas

- **The helper scripts swallow their own failure**: `read_state.mjs` and
  friends print `ERROR: …` but **exit 0** when no workspace is present. Don't
  trust their exit code as a smoke signal — use `node --check` / `--scripts`.
- **`--orphans` flags `AUDIT.md` files** (`plugins/fe-workflow/AUDIT.md`,
  `plugins/workflow-v2/AUDIT.md`). These are intentional design notes, not
  catalog entries — expected warnings, not errors.
- **Marketplace paths are relative to the plugin's `source` dir**, not the repo
  root (e.g. `"./agents/foo.md"` under `plugins/workflow/`). The driver resolves
  them this way; hand-checking from the repo root will mislead you.
- **Catalog vs. README drift**: `marketplace.json` lists **7** plugins
  (includes `code-review`); README/CLAUDE.md tables list 6. The driver is the
  source of truth for what's actually wired up.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Could not find .claude-plugin/marketplace.json above CWD` (exit 2) | You're outside the repo. `cd` to the marketplace root and re-run. |
| `✖ <plugin>: <kind> path not found → ...` | The catalog references a file that doesn't exist. Either add the file or fix the path in `.claude-plugin/marketplace.json`. |
| `✖ <plugin>: missing .claude-plugin/plugin.json` | Add the per-plugin manifest (`name`, `description`, `version`). |
| `✖ marketplace.json is not valid JSON` | Fix the JSON (trailing comma, unquoted key). |
| `✖ no plugin named "X" in the catalog` | Typo in `--plugin X`; check names with the no-flag run. |
