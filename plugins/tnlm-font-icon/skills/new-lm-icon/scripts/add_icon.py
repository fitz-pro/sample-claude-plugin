#!/usr/bin/env python3
"""
add_icon.py — Add a glyph to the TNLM font icon set.

Subcommands:
  next-unicode   Print the next available unicode hex code point
  preview        Render glyph d= string from path primitives (no file changes)
  apply          Insert glyph, regenerate TTF/WOFF, update SCSS + global.d.ts

Usage:
  python add_icon.py next-unicode

  python add_icon.py preview --paths '[
    {"type": "h", "x1": 2, "x2": 14, "y": 8},
    {"type": "v", "x": 8, "y1": 2, "y2": 14}
  ]'

  python add_icon.py apply --name plus-thin --unicode e9d8 \\
    --paths '[{"type":"h","x1":2,"x2":14,"y":8},{"type":"v","x":8,"y1":2,"y2":14}]'

  python add_icon.py apply --name custom --unicode e9d9 --d "M120,435 L840,435 ..."

  python add_icon.py apply --name complex --unicode e9da --paths-file ./specs.json
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

# =============================================================================
# Font system facts — DO NOT CHANGE without coordinating font regeneration.
# These mirror the constants table in SKILL.md.
# =============================================================================
EM_SQUARE = 1024
ASCENT = 960
DESCENT = 64                 # stored as -64 in the font-face declaration
SVG_VIEWBOX_SIZE = 16        # Figma exports 16x16 viewBox by default
SCALE = 60                   # multiplier from SVG units to font units
STROKE_WIDTH_PX = 1.5        # Figma stroke width
STROKE_HALF_WIDTH = STROKE_WIDTH_PX * SCALE / 2  # = 45 font units


# =============================================================================
# Coordinate transforms (SVG → font space)
# Y-axis flips: font_y = ASCENT - svg_y * SCALE
# =============================================================================
def fx(svg_x: float) -> float:
    return svg_x * SCALE


def fy(svg_y: float) -> float:
    return ASCENT - svg_y * SCALE


def _round1(n: float) -> str:
    """Round to 1 decimal place; trim trailing .0 for cleaner output."""
    r = round(n, 1)
    return str(int(r)) if r == int(r) else f"{r:g}"


# =============================================================================
# Path primitives — convert stroke segments to filled outlines
# =============================================================================
def h_line(x1: float, x2: float, y: float, r: float = STROKE_HALF_WIDTH) -> str:
    """Horizontal line in SVG → filled rectangle in font space."""
    fx1, fx2, fy_ = fx(x1), fx(x2), fy(y)
    return (
        f"M{_round1(fx1)},{_round1(fy_ - r)} "
        f"L{_round1(fx2)},{_round1(fy_ - r)} "
        f"L{_round1(fx2)},{_round1(fy_ + r)} "
        f"L{_round1(fx1)},{_round1(fy_ + r)} Z"
    )


def v_line(x: float, y1: float, y2: float, r: float = STROKE_HALF_WIDTH) -> str:
    """Vertical line in SVG (y1 = top/smaller, y2 = bottom/larger)
    → filled rectangle in font space."""
    fx_, fy1, fy2 = fx(x), fy(y1), fy(y2)
    # In font space, fy2 is below fy1 (smaller value), so swap for path order
    return (
        f"M{_round1(fx_ - r)},{_round1(fy2)} "
        f"L{_round1(fx_ - r)},{_round1(fy1)} "
        f"L{_round1(fx_ + r)},{_round1(fy1)} "
        f"L{_round1(fx_ + r)},{_round1(fy2)} Z"
    )


def diag_line(x1: float, y1: float, x2: float, y2: float, r: float = STROKE_HALF_WIDTH) -> str:
    """Diagonal line in SVG → filled parallelogram in font space."""
    import math
    fx1, fy1, fx2, fy2 = fx(x1), fy(y1), fx(x2), fy(y2)
    dx, dy = fx2 - fx1, fy2 - fy1
    length = math.sqrt(dx * dx + dy * dy)
    if length == 0:
        raise ValueError(f"Diagonal line has zero length: ({x1},{y1}) → ({x2},{y2})")
    ux, uy = dx / length, dy / length
    # Perpendicular (CCW rotation of unit vector)
    ox, oy = -uy * r, ux * r
    return (
        f"M{_round1(fx1 + ox)},{_round1(fy1 + oy)} "
        f"L{_round1(fx2 + ox)},{_round1(fy2 + oy)} "
        f"L{_round1(fx2 - ox)},{_round1(fy2 - oy)} "
        f"L{_round1(fx1 - ox)},{_round1(fy1 - oy)} Z"
    )


def primitives_to_d(primitives: list[dict]) -> str:
    """Convert a list of primitive specs into a combined glyph d= string.

    Each primitive is a dict with a 'type' key:
      {"type": "h",    "x1": 2, "x2": 14, "y": 8}
      {"type": "v",    "x": 8,  "y1": 2,  "y2": 14}
      {"type": "diag", "x1": 2, "y1": 2,  "x2": 14, "y2": 14}
      {"type": "raw",  "d": "M... Z"}     # pass-through for hand-written paths
    """
    parts = []
    for i, prim in enumerate(primitives):
        kind = prim.get("type")
        try:
            if kind == "h":
                parts.append(h_line(prim["x1"], prim["x2"], prim["y"]))
            elif kind == "v":
                parts.append(v_line(prim["x"], prim["y1"], prim["y2"]))
            elif kind == "diag":
                parts.append(diag_line(prim["x1"], prim["y1"], prim["x2"], prim["y2"]))
            elif kind == "raw":
                parts.append(prim["d"].strip())
            else:
                fail(f"ERROR: primitive {i} has unknown type {kind!r}. "
                     f"Valid: h, v, diag, raw.")
        except KeyError as e:
            fail(f"ERROR: primitive {i} (type {kind!r}) missing key: {e}")
    return " ".join(parts)


# =============================================================================
# Repo / file helpers
# =============================================================================
def find_repo_root(start: Path | None = None) -> Path:
    current = (start or Path.cwd()).resolve()
    for parent in [current, *current.parents]:
        if (parent / ".git").exists():
            return parent
    fail("ERROR: not inside a git repo. Run from somewhere under your project root.")


def fail(msg: str, code: int = 1) -> None:
    print(msg, file=sys.stderr)
    sys.exit(code)


def font_paths(repo: Path) -> dict[str, Path]:
    return {
        "icon_svg": repo / "src" / "styles" / "tnlm-font" / "icon.svg",
        "icon_ttf": repo / "src" / "styles" / "tnlm-font" / "icon.ttf",
        "icon_woff": repo / "src" / "styles" / "tnlm-font" / "icon.woff",
        "scss": repo / "src" / "styles" / "_tnlm-font.scss",
        "global_dts": repo / "src" / "global.d.ts",
    }


def assert_files_exist(paths: dict[str, Path]) -> None:
    missing = [k for k, p in paths.items() if not p.exists() and k != "icon_ttf" and k != "icon_woff"]
    if missing:
        fail(
            "ERROR: required files missing — is this the right repo?\n"
            + "\n".join(f"  - {paths[k]}" for k in missing)
        )


# =============================================================================
# Subcommand: next-unicode
# =============================================================================
def cmd_next_unicode(args) -> int:
    repo = find_repo_root()
    paths = font_paths(repo)
    assert_files_exist(paths)

    svg_text = paths["icon_svg"].read_text(encoding="utf-8")
    matches = re.findall(r'unicode="&#x([0-9a-fA-F]+);', svg_text)
    if not matches:
        fail(
            f"ERROR: no <glyph unicode=...> entries found in {paths['icon_svg']}. "
            "Has the file structure changed?"
        )

    code_points = [int(m, 16) for m in matches]
    last = max(code_points)
    nxt = last + 1
    print(f"Last code: {last:x}  →  Next: {nxt:x}")
    print(f"\n  Pass to apply:  --unicode {nxt:x}")
    return 0


# =============================================================================
# Subcommand: preview
# =============================================================================
def _load_paths(args) -> list[dict]:
    if args.paths and args.paths_file:
        fail("ERROR: pass either --paths or --paths-file, not both.")
    if args.paths:
        try:
            return json.loads(args.paths)
        except json.JSONDecodeError as e:
            fail(f"ERROR: --paths must be valid JSON. {e}")
    if args.paths_file:
        try:
            return json.loads(Path(args.paths_file).read_text(encoding="utf-8"))
        except FileNotFoundError:
            fail(f"ERROR: paths file not found: {args.paths_file}")
        except json.JSONDecodeError as e:
            fail(f"ERROR: paths file is not valid JSON. {e}")
    return []


def cmd_preview(args) -> int:
    primitives = _load_paths(args)
    if not primitives:
        fail("ERROR: no primitives provided. Pass --paths or --paths-file.")
    if not isinstance(primitives, list):
        fail("ERROR: primitives must be a JSON array.")
    d = primitives_to_d(primitives)
    print(d)
    return 0


# =============================================================================
# Subcommand: apply
# =============================================================================
def insert_glyph(svg_path: Path, name: str, unicode_hex: str, glyph_d: str) -> None:
    svg = svg_path.read_text(encoding="utf-8")
    closing = "</font></defs></svg>"
    if closing not in svg:
        fail(
            f"ERROR: closing tag {closing!r} not found in {svg_path}. "
            "Unexpected file structure — investigate before re-running."
        )
    # Refuse if a glyph with this name or unicode already exists
    if f'glyph-name="{name}"' in svg:
        fail(f"ERROR: a glyph named {name!r} already exists in icon.svg.")
    if f'unicode="&#x{unicode_hex};"' in svg:
        fail(f"ERROR: unicode &#x{unicode_hex}; is already used in icon.svg.")

    new_glyph = f'<glyph unicode="&#x{unicode_hex};" glyph-name="{name}" d="{glyph_d}" />'
    svg = svg.replace(closing, new_glyph + "\n" + closing)
    svg_path.write_text(svg, encoding="utf-8")


def regenerate_fonts(font_dir: Path) -> None:
    print(f"  Running: npx svg2ttf icon.svg icon.ttf  (in {font_dir})")
    r = subprocess.run(
        ["npx", "svg2ttf", "icon.svg", "icon.ttf"],
        cwd=font_dir, capture_output=True, text=True,
    )
    if r.returncode != 0:
        fail(f"ERROR: svg2ttf failed:\n{r.stdout}\n{r.stderr}")

    print(f"  Running: npx ttf2woff icon.ttf icon.woff")
    r = subprocess.run(
        ["npx", "ttf2woff", "icon.ttf", "icon.woff"],
        cwd=font_dir, capture_output=True, text=True,
    )
    if r.returncode != 0:
        fail(f"ERROR: ttf2woff failed:\n{r.stdout}\n{r.stderr}")


def update_scss(scss_path: Path, name: str, unicode_hex: str) -> None:
    scss = scss_path.read_text(encoding="utf-8")
    if f"&.{name}:before" in scss:
        fail(f"ERROR: SCSS already has a rule for &.{name}:before — refusing to duplicate.")

    last_idx = scss.rfind(":before {")
    if last_idx == -1:
        fail(
            f"ERROR: no :before rules found in {scss_path}. "
            "Is this the right SCSS file?"
        )
    closing_brace_pattern = "\n  }"
    closing_idx = scss.find(closing_brace_pattern, last_idx)
    if closing_idx == -1:
        fail(
            f"ERROR: could not find closing brace for the last :before rule in {scss_path}. "
            "Has the SCSS formatting changed?"
        )
    insert_at = closing_idx + len(closing_brace_pattern)
    new_rule = f"\n  &.{name}:before {{\n    content: \"\\{unicode_hex}\";\n  }}"
    scss = scss[:insert_at] + new_rule + scss[insert_at:]
    scss_path.write_text(scss, encoding="utf-8")


def update_global_dts(dts_path: Path, name: str) -> None:
    """Append `| "<name>"` to the IconTypes union, preserving the trailing
    semicolon (or lack thereof) on the last entry.

    Handles two common formats:
      type IconTypes =          type IconTypes =
          | "check"                 | "check"
          | "cross";                | "cross"
                                  ;
    """
    dts = dts_path.read_text(encoding="utf-8")
    if f'| "{name}"' in dts:
        fail(f"ERROR: global.d.ts already contains | \"{name}\" — refusing to duplicate.")

    # Find the last existing pipe entry. The line containing it might end with
    # a semicolon (closing the union); if so, we need to move the semicolon to
    # come AFTER our new entry, not between the entries.
    last_pipe = dts.rfind('| "')
    if last_pipe == -1:
        fail(
            f"ERROR: no pipe entries (| \"...\") found in {dts_path}. "
            "Is IconTypes union missing or formatted differently?"
        )

    # Locate end of the last pipe entry's line (the closing quote position + maybe ;)
    line_end = dts.find("\n", last_pipe)
    if line_end == -1:
        # No trailing newline — file ends on the last pipe line
        line_end = len(dts)

    last_line = dts[last_pipe:line_end]
    # Detect whether the last entry has a trailing semicolon
    # e.g.  | "cross";  vs  | "cross"
    has_semicolon = last_line.rstrip().endswith(";")

    if has_semicolon:
        # Strip the semicolon from the existing last line, then append new line + semicolon
        # Find the closing quote, then any whitespace, then ;
        m = re.match(r'(\| "[a-z0-9-]+")\s*;', last_line)
        if not m:
            fail(
                f"ERROR: last pipe entry has unexpected format: {last_line!r}\n"
                "Expected `| \"name\";`. Investigate before re-running."
            )
        # Replace the line with: same entry without semicolon
        new_last_line = m.group(1)
        # Get the indentation of the last pipe line
        line_start = dts.rfind("\n", 0, last_pipe) + 1
        indent = dts[line_start:last_pipe]
        # Build replacement: original entry (no ;) + newline + new entry + ;
        replacement = f"{new_last_line}\n{indent}| \"{name}\";"
        dts = dts[:last_pipe] + replacement + dts[line_end:]
    else:
        # No semicolon — just insert a new line after the last pipe line
        line_start = dts.rfind("\n", 0, last_pipe) + 1
        indent = dts[line_start:last_pipe]
        insertion = f"{indent}| \"{name}\"\n"
        dts = dts[:line_end + 1] + insertion + dts[line_end + 1:]

    dts_path.write_text(dts, encoding="utf-8")



def cmd_apply(args) -> int:
    name = args.name.strip()
    unicode_hex = args.unicode.strip().lower()

    # Validate inputs
    if not re.fullmatch(r"[a-z0-9-]+", name):
        fail(f"ERROR: --name must be kebab-case (a-z, 0-9, hyphens). Got: {name!r}")
    if not re.fullmatch(r"[0-9a-f]+", unicode_hex):
        fail(f"ERROR: --unicode must be lowercase hex. Got: {args.unicode!r}")

    # Resolve glyph d=
    if args.d and (args.paths or args.paths_file):
        fail("ERROR: pass either --d OR --paths/--paths-file, not both.")
    if args.d:
        glyph_d = args.d.strip()
        if not glyph_d:
            fail("ERROR: --d is empty.")
    else:
        primitives = _load_paths(args)
        if not primitives:
            fail("ERROR: no glyph data. Pass --d, --paths, or --paths-file.")
        if not isinstance(primitives, list):
            fail("ERROR: primitives must be a JSON array.")
        glyph_d = primitives_to_d(primitives)

    repo = find_repo_root()
    paths = font_paths(repo)
    assert_files_exist(paths)

    print(f"Adding icon: name={name}, unicode=&#x{unicode_hex};")
    print(f"Glyph d=: {glyph_d[:80]}{'...' if len(glyph_d) > 80 else ''}")

    # 1. Insert <glyph> into icon.svg
    print("\nStep 1/4: Inserting glyph into icon.svg")
    insert_glyph(paths["icon_svg"], name, unicode_hex, glyph_d)

    # 2. Regenerate TTF + WOFF
    print("\nStep 2/4: Regenerating TTF and WOFF")
    regenerate_fonts(paths["icon_svg"].parent)

    # 3. Append SCSS rule
    print("\nStep 3/4: Appending SCSS rule to _tnlm-font.scss")
    update_scss(paths["scss"], name, unicode_hex)

    # 4. Extend IconTypes union in global.d.ts
    print("\nStep 4/4: Extending IconTypes union in global.d.ts")
    update_global_dts(paths["global_dts"], name)

    print(f"\n✓ Icon {name!r} added at \\u{unicode_hex}")
    print(f"  Run quality gate:  pnpm run lint && pnpm run typecheck")
    print(f"  Visually verify:   <TNLMIcon icon=\"{name}\" />")
    return 0


# =============================================================================
# Main / argparse
# =============================================================================
def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    # next-unicode
    sub.add_parser("next-unicode", help="Print the next available unicode hex code point")

    # preview
    p_preview = sub.add_parser("preview", help="Render glyph d= from path primitives (no file changes)")
    p_preview.add_argument("--paths", help="JSON array of primitives (inline)")
    p_preview.add_argument("--paths-file", help="Path to JSON file of primitives")

    # apply
    p_apply = sub.add_parser("apply", help="Insert glyph, regenerate fonts, update SCSS + global.d.ts")
    p_apply.add_argument("--name", required=True, help="Icon name in kebab-case (e.g. sort-az)")
    p_apply.add_argument("--unicode", required=True, help="Unicode hex code point from `next-unicode` (e.g. e9d8)")
    p_apply.add_argument("--d", help="Hand-written glyph path data (e.g. for curves)")
    p_apply.add_argument("--paths", help="JSON array of primitives (inline)")
    p_apply.add_argument("--paths-file", help="Path to JSON file of primitives")

    args = parser.parse_args()

    if args.cmd == "next-unicode":
        return cmd_next_unicode(args)
    if args.cmd == "preview":
        return cmd_preview(args)
    if args.cmd == "apply":
        return cmd_apply(args)
    parser.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
