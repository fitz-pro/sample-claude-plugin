# add-tnlm-font-icon

A standalone, script-free guide for adding icons to the TNLM font icon set. Uses an inline Node.js approach rather than the Python `fonttools` pipeline. Simpler to set up; less automation.

## When to use this vs tnlm-font-icon

| | add-tnlm-font-icon | tnlm-font-icon |
|--|--|--|
| Python required | No | Yes (3.9+) |
| fonttools required | No | Yes |
| TTF/WOFF regeneration | Manual | Automated |
| Complexity | Lower | Higher |

Use this plugin for occasional icon additions where you don't mind running the IcoMoon web app manually. Use `tnlm-font-icon` for a fully automated pipeline.

## Requirements

- MCP server: **Figma**
- Node.js (for the inline script step)

## Installed files

**Skills** (in `.claude/skills/`):
- `add-tnlm-font-icon.md` — standalone step-by-step guide

## Usage

```
/add-tnlm-font-icon
```
