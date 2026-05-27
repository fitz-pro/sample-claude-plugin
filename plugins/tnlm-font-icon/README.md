# tnlm-font-icon

Adds new glyphs to the TNLM IcoMoon font icon set. Takes a Figma stroke SVG, converts it to a filled path suitable for font embedding, inserts it into `icon.svg`, and regenerates the binary `TTF` and `WOFF` files.

## What it does

1. Reads the SVG from Figma via the Figma MCP server
2. Converts stroke paths to filled outlines (font glyphs must be filled)
3. Assigns the next available Unicode code point in the private use area
4. Inserts the glyph into the IcoMoon `icon.svg` project file
5. Regenerates `icon.ttf` and `icon.woff` using `fonttools`
6. Updates the icon type registry (`IconTypes`) in the codebase

## Requirements

- Python 3.9+
- `fonttools` Python package: `pip install fonttools`
- MCP server: **Figma**
- Project must use the IcoMoon font format (`icon.svg`, `icon.ttf`, `icon.woff`)

## Installed files

**Skills** (in `.claude/skills/`):
- `new-lm-icon/` — SKILL.md + `scripts/add_icon.py`

## Usage

```
/new-lm-icon
```

Invoke and follow the prompts — you'll be asked for the Figma frame URL of the icon.
