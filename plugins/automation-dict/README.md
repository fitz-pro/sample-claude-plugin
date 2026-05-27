# automation-dict

Maintains `public/automation-dict.json` — a structured registry of every `data-testid` attribute in a React codebase. Used by QA automation engineers to discover stable element selectors without reading source code.

## What it does

- **update** — scans `src/` for all `data-testid` occurrences and regenerates `public/automation-dict.json`
- **check** — diffs the current scan against the committed dict; exits non-zero if stale (useful in CI)
- **diagnose** — prints stats: total testids, files covered, duplicate detection

## Requirements

- Python 3.9+
- Project must use `data-testid` attributes on React elements
- Default scan root: `src/` — configure in `scripts/update_dict.py` if different

## Installed files

**Skills** (in `.claude/skills/`):
- `automation-dict/` — SKILL.md + `scripts/update_dict.py`

## Usage

```
/automation-dict update
/automation-dict check
/automation-dict diagnose
```
