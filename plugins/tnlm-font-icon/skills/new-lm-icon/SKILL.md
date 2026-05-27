---
name: new-lm-icon
description: Add a new icon glyph to the TNLM font icon set (TNLMIcon, IconTypes). Converts a Figma stroke SVG into a filled font glyph, inserts it into the IcoMoon-format icon.svg, regenerates the binary TTF/WOFF font files, and wires up the matching SCSS rule and TypeScript IconTypes union entry. Use when a Figma icon needs to be added as a native <TNLMIcon icon="..." /> glyph, when a feature references an icon name that doesn't yet exist in IconTypes, or when a design spec names an icon token absent from global.d.ts.
---

# Add a New Icon to the TNLM Font Icon Set

Procedure for adding a font glyph to the TNLM icon set. Five files touched, two binary files regenerated, one TypeScript type extended.

All logic lives in a single script: `scripts/add_icon.py` with three subcommands (`next-unicode`, `preview`, `apply`).

## When to use

- Designer provides a Figma node/link with an icon not yet in `IconTypes`
- A feature needs `<TNLMIcon icon="my-new-icon" />` and the icon name doesn't exist
- A design spec names an icon token (e.g. `sort-az`) absent from `global.d.ts`

## Font system facts (do not change these)

| Property | Value |
|---|---|
| Format | IcoMoon SVG font → TTF → WOFF |
| Em square | 1024 units |
| Ascent | 960 |
| Descent | 64 (stored as `-64` in font-face) |
| Scale from 16×16 viewBox | ×60 (fits icon in ascent area) |
| Y-axis | **Up** in font space — flip with `font_y = 960 − svg_y × 60` |
| X-axis | `font_x = svg_x × 60` |
| Stroke half-width (1.5px stroke) | `r = 1.5 × 60 / 2 = 45` units |
| CLI tools | `npx svg2ttf` · `npx ttf2woff` (both installed) |

These constants live in the constants block at the top of `add_icon.py`. Don't redefine them inline; don't change them without coordinating font regeneration.

## Step 0 — Get the Figma SVG

1. Use the Figma MCP `get_design_context` tool on the icon node.
2. If it returns an `<img>` (rasterised), use `get_screenshot` then `WebFetch` the asset URL — it returns raw SVG.
3. From the SVG, extract:
   - `viewBox` (usually `0 0 16 16`)
   - `stroke-width` (usually `1.5`)
   - The `d=` path data and what kinds of segments it contains (horizontal lines, vertical lines, 45° diagonals, curves)

## Step 1 — Find the next unicode code point

```bash
python <bundle>/new-lm-icon/scripts/add_icon.py next-unicode
```

Output: `Last code: e9d7  →  Next: e9d8`

Use the next code point. Never reuse or skip.

## Step 2 — Plan the path primitives

Figma exports stroke SVGs. Font glyphs must be **filled** paths. The script provides four primitive types:

| Type | Spec | Renders |
|---|---|---|
| `h` | `{"type":"h","x1":2,"x2":14,"y":8}` | Horizontal line → filled rectangle |
| `v` | `{"type":"v","x":8,"y1":2,"y2":14}` | Vertical line (y1 = top, y2 = bottom) → filled rectangle |
| `diag` | `{"type":"diag","x1":2,"y1":2,"x2":14,"y2":14}` | Diagonal line → filled parallelogram |
| `raw` | `{"type":"raw","d":"M120,435 L840,435 ..."}` | Hand-written font-space path (curves, complex shapes) |

Coordinates use the Figma SVG coordinate system (16×16 viewBox). The script handles the y-flip and scaling.

> **Round caps vs flat caps:** at 16px rendered size, the difference is ~0.75px — visually imperceptible. Use the line primitives (flat caps) unless the icon is used at large display sizes; for those, hand-author a `raw` path with arcs.

For complex icons, save the primitive list to a JSON file (e.g. `/tmp/glyph-spec.json`) and pass `--paths-file` instead of inline `--paths`.

## Step 3 — Preview before applying

```bash
python <bundle>/new-lm-icon/scripts/add_icon.py preview \
  --paths '[
    {"type": "h", "x1": 2, "x2": 14, "y": 8},
    {"type": "v", "x": 8, "y1": 2, "y2": 14}
  ]'
```

Output is the glyph `d=` string. Inspect for sanity (numbers in expected ranges, no NaN, structure looks right). Skip preview only for trivial icons.

## Step 4 — Apply

```bash
# From primitives:
python <bundle>/new-lm-icon/scripts/add_icon.py apply \
  --name plus-thin \
  --unicode e9d8 \
  --paths '[{"type":"h","x1":2,"x2":14,"y":8},{"type":"v","x":8,"y1":2,"y2":14}]'

# From a paths file (preferred for complex icons):
python <bundle>/new-lm-icon/scripts/add_icon.py apply \
  --name complex-shape \
  --unicode e9d9 \
  --paths-file /tmp/glyph-spec.json

# From a hand-written d= (use for curves):
python <bundle>/new-lm-icon/scripts/add_icon.py apply \
  --name curve-icon \
  --unicode e9da \
  --d "M120,435 C200,500 ... Z"
```

What `apply` does, in order:
1. Inserts `<glyph>` into `src/styles/tnlm-font/icon.svg`
2. Runs `npx svg2ttf icon.svg icon.ttf`
3. Runs `npx ttf2woff icon.ttf icon.woff`
4. Appends `&.<name>:before { content: "\<unicode>" }` to `src/styles/_tnlm-font.scss`
5. Appends `| "<name>"` to the `IconTypes` union in `src/global.d.ts`

The script refuses to run when structural assumptions don't hold (e.g. `icon.svg` doesn't end with `</font></defs></svg>`, `IconTypes` has no existing pipe entries, the icon name is already used). When it refuses, the file structure has likely changed — investigate before forcing.

## Step 5 — Quality gate

```bash
pnpm run lint        # must pass (0 errors in modified files)
pnpm run typecheck   # must pass
```

Then start `pnpm dev:us` (or `pnpm dev`) and visually verify `<TNLMIcon icon="my-icon-name" />` renders correctly.

## Files touched every time

1. `src/styles/tnlm-font/icon.svg` — glyph definition
2. `src/styles/tnlm-font/icon.ttf` — regenerated binary
3. `src/styles/tnlm-font/icon.woff` — regenerated binary
4. `src/styles/_tnlm-font.scss` — CSS `&.<name>:before { content }` rule
5. `src/global.d.ts` — `IconTypes` union type entry

> `icon.eot` (IE legacy) is **not** regenerated. It is not used in modern browsers.

## Integration with the v3 workflow

This skill is invoked **inside** the developer agent's phase 4 (implementation) when a planned file change involves adding a font icon. The planner should reference this skill in `plan.md` when AC analysis reveals a new icon is needed; the developer then invokes it as a sub-procedure rather than rolling the conversion from scratch.

This skill does NOT have its own gates or state-machine integration — it's a capability, not a phase.
