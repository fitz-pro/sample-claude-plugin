# Skill: Add a New Icon to the TNLM Font Icon Set

Use this skill whenever a Figma icon needs to be added as a native `TNLMIcon` glyph. It converts a Figma stroke SVG into a filled font glyph, inserts it into the IcoMoon font, regenerates the binary font files, and wires up the TypeScript type + CSS rule.

---

## When to use

- Designer provides a Figma node/link with an icon not yet in `IconTypes`
- A new feature needs a `<TNLMIcon icon="my-new-icon" />` that doesn't exist yet
- Figma design spec names an icon token (e.g. `sort-az`) that is absent from `global.d.ts`

---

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

---

## Step 0 — Get the Figma SVG

1. Use `mcp__plugin_figma_figma__get_design_context` on the icon node.
2. The MCP may return an `<img>` (rasterised). If so, use `mcp__plugin_figma_figma__get_screenshot` then `WebFetch` the asset URL — it returns the raw SVG.
3. Extract the `d=` path data and note:
   - `viewBox` (usually `0 0 16 16`)
   - `stroke-width` (usually `1.5`)
   - Path types: horizontal lines, vertical lines, 45° diagonals, curves

---

## Step 1 — Find the next available Unicode code point

Run this in the project root to find the last used code point:

```bash
node -e "
const fs = require('fs');
const svg = fs.readFileSync('src/styles/tnlm-font/icon.svg', 'utf8');
const matches = [...svg.matchAll(/unicode=\"&#x([0-9a-f]+);/g)].map(m => parseInt(m[1], 16));
const last = Math.max(...matches);
console.log('Last code:', last.toString(16), '→ Next:', (last + 1).toString(16));
"
```

Use the **next** code point for the new icon. Never reuse or skip.

---

## Step 2 — Convert stroke paths to filled outlines

Figma exports stroke SVGs. Font glyphs must be **filled** paths. Use these formulas:

### Coordinate transform helper (run once at top of script)
```js
const SCALE = 60, ASCENT = 960, r = 45; // for 1.5px stroke in 16×16 viewBox
const fx = x => x * SCALE;
const fy = y => ASCENT - y * SCALE;
```

### Horizontal line `M x1 y H x2` → filled rectangle
```js
function hLine(x1, x2, y) {
  const [FX1, FX2, FY] = [fx(x1), fx(x2), fy(y)];
  return `M${FX1},${FY-r} L${FX2},${FY-r} L${FX2},${FY+r} L${FX1},${FY+r} Z`;
}
```

### Vertical line `M x y1 V y2` → filled rectangle
```js
function vLine(x, y1, y2) {
  // y1 = top in SVG (smaller number), y2 = bottom
  const [FX, FY1, FY2] = [fx(x), fy(y1), fy(y2)];
  return `M${FX-r},${FY2} L${FX-r},${FY1} L${FX+r},${FY1} L${FX+r},${FY2} Z`;
}
```

### Diagonal line `M x1 y1 L x2 y2` → filled parallelogram
```js
function diagLine(x1, y1, x2, y2) {
  const [FX1, FY1, FX2, FY2] = [fx(x1), fy(y1), fx(x2), fy(y2)];
  const dx = FX2-FX1, dy = FY2-FY1;
  const len = Math.sqrt(dx*dx+dy*dy);
  const ux = dx/len, uy = dy/len;
  // Perpendicular (CCW rotation of unit vector)
  const ox = (-uy)*r, oy = ux*r;
  const p = (x,y) => `${Math.round(x*10)/10},${Math.round(y*10)/10}`;
  return `M${p(FX1+ox,FY1+oy)} L${p(FX2+ox,FY2+oy)} L${p(FX2-ox,FY2-oy)} L${p(FX1-ox,FY1-oy)} Z`;
}
```

> **Round caps vs flat caps**: at 16px rendered size, the difference is ~0.75px — visually imperceptible. Use flat caps (rectangles) unless the icon is used at large display sizes.

### Combining paths
Join all sub-paths with a space — font renderers support multi-contour glyphs:
```js
const glyphD = [hLine(...), vLine(...), diagLine(...)].join(' ');
```

---

## Step 3 — Insert glyph and regenerate font files

> **Run via heredoc — do NOT write to a `.js` or `.cjs` file in `.claude/tmp/`.** This project has `"type": "module"` in `package.json`, so a `.js` file fails with `require is not defined in ES module scope` and Claude ends up writing both `.js` (failed) and `.cjs` (retry), polluting `.claude/tmp/<TICKET>/`. Pipe the script straight to `node --input-type=commonjs` instead — zero files left behind.

```bash
node --input-type=commonjs <<'NODE_SCRIPT'
const fs = require('fs'), { execSync } = require('child_process');
const BASE = process.cwd(); // run this script from the project root
const FONT_DIR = BASE + '/src/styles/tnlm-font';

const ICON_NAME  = 'my-icon-name';              // kebab-case, e.g. "sort-az"
const UNICODE_HEX = 'REPLACE_WITH_STEP1_OUTPUT'; // e.g. 'e9d8' — never hardcode
const glyphD = '...';                // from Step 2

// 3a. Insert glyph into icon.svg
const svgPath = FONT_DIR + '/icon.svg';
let svg = fs.readFileSync(svgPath, 'utf8');
if (!svg.includes('</font></defs></svg>')) throw new Error('icon.svg closing tag not found — unexpected file structure');
const newGlyph = `<glyph unicode="&#x${UNICODE_HEX};" glyph-name="${ICON_NAME}" d="${glyphD}" />`;
svg = svg.replace('</font></defs></svg>', newGlyph + '\n</font></defs></svg>');
fs.writeFileSync(svgPath, svg, 'utf8');

// 3b. Regenerate TTF and WOFF
process.chdir(FONT_DIR);
execSync('npx svg2ttf icon.svg icon.ttf', { stdio: 'inherit' });
execSync('npx ttf2woff icon.ttf icon.woff', { stdio: 'inherit' });

// 3c. Add CSS rule to _tnlm-font.scss (append after the last :before rule)
const scssPath = BASE + '/src/styles/_tnlm-font.scss';
let scss = fs.readFileSync(scssPath, 'utf8');
const newRule = `  &.${ICON_NAME}:before {\n    content: "\\${UNICODE_HEX}";\n  }`;
const lastIdx = scss.lastIndexOf(':before {');
if (lastIdx === -1) throw new Error('No :before rules found in SCSS — is this the right file?');
const closingBrace = scss.indexOf('\n  }', lastIdx) + '\n  }'.length;
scss = scss.slice(0, closingBrace) + '\n' + newRule + scss.slice(closingBrace);
fs.writeFileSync(scssPath, scss, 'utf8');

// 3d. Add to IconTypes in global.d.ts (append after the last pipe entry)
const dtsPath = BASE + '/src/global.d.ts';
let dts = fs.readFileSync(dtsPath, 'utf8');
const lastPipe = dts.lastIndexOf('| "');
if (lastPipe === -1) throw new Error('No pipe entries found in global.d.ts — is IconTypes missing?');
const lineEnd = dts.indexOf('\n', lastPipe);
dts = dts.slice(0, lineEnd + 1) + `    | "${ICON_NAME}"\n` + dts.slice(lineEnd + 1);
fs.writeFileSync(dtsPath, dts, 'utf8');

console.log(`Icon "${ICON_NAME}" added at \\u${UNICODE_HEX} ✓`);
NODE_SCRIPT
```

---

## Step 4 — Quality gate

```bash
pnpm run lint        # must pass (0 errors in modified files)
pnpm run typecheck   # must pass
```

Then start `pnpm dev:us` (or `pnpm dev`) and visually verify `<TNLMIcon icon="my-icon-name" />` renders correctly.

---

## Files touched every time

1. `src/styles/tnlm-font/icon.svg` — glyph definition
2. `src/styles/tnlm-font/icon.ttf` — regenerated binary
3. `src/styles/tnlm-font/icon.woff` — regenerated binary
4. `src/styles/_tnlm-font.scss` — CSS `.icon-name:before { content }` rule
5. `src/global.d.ts` — `IconTypes` union type entry

> `icon.eot` (IE legacy) is **not** regenerated. It is not used in modern browsers.
