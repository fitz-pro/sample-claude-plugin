#!/usr/bin/env python3
"""
update_dict.py — Maintain public/automation-dict.json from data-testid usage.

Subcommands:
  update     Generate/overwrite public/automation-dict.json from a fresh scan
  check      Compare scan vs existing dict; exit 1 if drift detected (CI mode)
  diagnose   Show stats: testids found, modules, components, unresolvable cases

Usage:
  python update_dict.py update
  python update_dict.py check
  python update_dict.py diagnose

Module inference (Interpretation A + tweak):
  src/features/<module>/...         → module = <module>
  src/pages/<module>/...            → module = <module>
  src/components/<module>/...       → module = <module>     (folder-grouped)
  src/components/<file>.tsx         → module = "components" (flat)
  Files where the immediate child of a kind dir is "components"|"shared"|"utils"
  fall through to the next segment.

Override:  // @automation-module: <name>  near top of file (first 30 lines).

Component name = filename stem (e.g. LoginForm.tsx → "LoginForm").

Static testid extraction:
  - String literals:       data-testid="my-id"
  - Template prefixes:     data-testid={`item-${id}`}    captured as "item-*"
  - Anything else (constant refs, computed values) → unresolvable.txt log.

Output is sorted alphabetically at every level for stable diffs.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Iterable

# =============================================================================
# Configuration
# =============================================================================
KIND_DIRS = ("features", "pages", "components")
FALLTHROUGH_NAMES = ("components", "shared", "utils", "common", "lib", "hooks")
SCAN_EXTENSIONS = (".tsx", ".jsx", ".ts", ".js")
EXCLUDE_DIRS = {"node_modules", ".git", "dist", "build", "coverage", ".next", ".turbo", "out"}
EXCLUDE_FILE_SUFFIXES = (".test.tsx", ".test.ts", ".test.jsx", ".test.js",
                         ".spec.tsx", ".spec.ts", ".spec.jsx", ".spec.js",
                         ".stories.tsx", ".stories.ts", ".stories.jsx", ".stories.js",
                         ".d.ts")

DICT_PATH_REL = Path("public") / "automation-dict.json"
SCAN_ROOT_REL = Path("src")
LOG_PATH_REL = Path("public") / ".automation-dict-unresolvable.txt"


# Names treated as testid-equivalent. Adding a name here makes it captured the
# same way as `data-testid`. Common in component libraries that expose testability
# as a custom prop forwarded to the underlying DOM element.
TESTID_PROP_NAMES = ("data-testid", "dataTestId")


# =============================================================================
# Regex patterns for extraction
#
# We only pattern-match — no AST. Three cases handled:
#
#   1. data-testid="foo"           or   data-testid='foo'        (literal)
#   2. data-testid={`foo-${...}`}  → static prefix is "foo-*"    (template)
#   3. dataTestId="foo"            (custom prop, same as #1)
#
# Anything else (constant refs, conditional expressions, function calls)
# is logged and skipped — UNLESS the value is a bare identifier reference that
# matches one of the file's component parameters (forwarding pattern).
# =============================================================================
def _build_alt_pattern() -> str:
    """Build a regex alternation from TESTID_PROP_NAMES, escaping each."""
    return "(?:" + "|".join(re.escape(n) for n in TESTID_PROP_NAMES) + ")"


_TESTID_ALT = _build_alt_pattern()
RE_TESTID_LITERAL = re.compile(rf'''{_TESTID_ALT}\s*=\s*["']([^"']+)["']''')
RE_TESTID_TEMPLATE = re.compile(rf'''{_TESTID_ALT}\s*=\s*\{{\s*`([^`]*)`\s*\}}''')
# Catches anything that LOOKS like a testid attribute but didn't match above
# — used for the unresolvable log.
RE_TESTID_ANY = re.compile(rf'{_TESTID_ALT}\s*=')
# A bare identifier reference: data-testid={varName}  or  dataTestId={varName}
RE_TESTID_IDENT_REF = re.compile(rf'{_TESTID_ALT}\s*=\s*\{{\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\}}')

# Function/component param names that come through destructured props.
# Matches things like:
#   function Button({ dataTestId, onClick }: Props) {
#   const Button = ({ dataTestId }: Props) => {
#   function Button(props: { dataTestId?: string })
# Approximate — designed for the common case. Captures parameter identifiers.
RE_DESTRUCTURED_PARAMS = re.compile(
    r'''(?:function\s+\w+|=>|\w+\s*=\s*\(?\s*)\(?\s*\{\s*([^}]+)\}'''
)

RE_MODULE_OVERRIDE = re.compile(r'//\s*@automation-module\s*:\s*(\S+)')


# =============================================================================
# Helpers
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


def iter_source_files(scan_root: Path) -> Iterable[Path]:
    if not scan_root.exists():
        fail(f"ERROR: scan root does not exist: {scan_root}")
    for path in scan_root.rglob("*"):
        if not path.is_file():
            continue
        if path.suffix not in SCAN_EXTENSIONS:
            continue
        if any(part in EXCLUDE_DIRS for part in path.parts):
            continue
        if any(path.name.endswith(suffix) for suffix in EXCLUDE_FILE_SUFFIXES):
            continue
        yield path


def infer_module(path: Path, scan_root: Path) -> str:
    """Apply Interpretation A with fallthrough tweak.

    Walks the path segments under scan_root. If the first segment is a known
    "kind" directory (features/pages/components), use the next segment as the
    module — unless that segment is in FALLTHROUGH_NAMES, in which case keep
    walking to the next non-fallthrough segment. Files directly under
    src/components/ (no intermediate folder) get module "components".
    """
    try:
        rel = path.relative_to(scan_root)
    except ValueError:
        return "shared"

    segments = list(rel.parts[:-1])  # drop filename
    if not segments:
        return "shared"

    if segments[0] not in KIND_DIRS:
        # File is directly under src/<something>/ that isn't features/pages/components.
        # Use that something as the module.
        return segments[0]

    kind = segments[0]
    rest = segments[1:]

    if not rest:
        # File directly under src/features/, src/pages/, or src/components/.
        # That's flat-style; use the kind as module.
        return kind

    # Walk past fallthrough names
    for seg in rest:
        if seg not in FALLTHROUGH_NAMES:
            return seg

    # Everything was fallthrough — fall back to kind
    return kind


def read_module_override(text: str) -> str | None:
    """Look for // @automation-module: foo within the first 30 lines."""
    head = "\n".join(text.splitlines()[:30])
    m = RE_MODULE_OVERRIDE.search(head)
    return m.group(1).strip() if m else None


def collect_destructured_params(text: str) -> set[str]:
    """Find identifiers that appear as destructured function/component params.

    Used to detect the forwarding pattern:
        function Button({ dataTestId, ... }) {
          return <button data-testid={dataTestId} />;   // not unresolvable
        }
    Approximate — pattern-matched, no AST. Designed for common React component
    shapes. Over-collection is harmless (we only use this set to suppress
    unresolvable-log noise, never to add to the dict).
    """
    params: set[str] = set()
    for m in RE_DESTRUCTURED_PARAMS.finditer(text):
        body = m.group(1)
        # Each entry can look like:  name  |  name: Type  |  name = default  |  ...rest
        # Strip type annotations and defaults; collect identifiers.
        for part in body.split(","):
            part = part.strip()
            if not part or part.startswith("..."):
                continue
            # Take everything before : or =
            for delim in (":", "="):
                if delim in part:
                    part = part.split(delim, 1)[0].strip()
            # Now `part` should be an identifier (or 'name: rename' which we already split)
            if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", part):
                params.add(part)
    return params


def extract_testids(text: str) -> tuple[list[str], list[str]]:
    """Return (resolved_testids, unresolvable_snippets).

    resolved: list of testid string values (from literal or template-prefix forms).
    unresolvable: list of testid attribute snippets we couldn't resolve, EXCLUDING
                  bare-identifier references whose name matches a destructured
                  component parameter (the forwarding pattern is healthy code,
                  not a coverage gap).
    """
    resolved = []
    unresolvable = []

    # 1. Static literals: data-testid="foo" or dataTestId="foo"
    for m in RE_TESTID_LITERAL.finditer(text):
        resolved.append(m.group(1))

    # 2. Template literals: data-testid={`foo-${id}`} or dataTestId={`foo-${id}`}
    for m in RE_TESTID_TEMPLATE.finditer(text):
        tpl = m.group(1)
        if "${" in tpl:
            prefix = tpl.split("${", 1)[0]
            if prefix:
                resolved.append(prefix + "*")
            else:
                unresolvable.append(f"{TESTID_PROP_NAMES[0]}={{`{tpl}`}} (no static prefix)")
        else:
            # Plain template with no interpolation — same as a literal
            resolved.append(tpl)

    # 3. Anything else that matches the testid keyword is unresolvable —
    #    EXCEPT bare-identifier references that are a destructured param
    #    (forwarding pattern: <button data-testid={dataTestId} />).
    matched_spans = set()
    for m in RE_TESTID_LITERAL.finditer(text):
        matched_spans.add(m.start())
    for m in RE_TESTID_TEMPLATE.finditer(text):
        matched_spans.add(m.start())

    # Build the suppression set: identifiers that are destructured params
    # AND look testid-y (we won't suppress, say, `onClick` that happens to be
    # in the same prop list — only props whose name is itself a testid prop name).
    destructured_params = collect_destructured_params(text)
    forward_param_names = {p for p in destructured_params if p in TESTID_PROP_NAMES or
                           p.lower().replace("-", "").replace("_", "") in
                           {n.lower().replace("-", "").replace("_", "") for n in TESTID_PROP_NAMES}}

    # Map identifier-ref spans to the identifier name
    ident_ref_at: dict[int, str] = {}
    for m in RE_TESTID_IDENT_REF.finditer(text):
        ident_ref_at[m.start()] = m.group(1)

    for m in RE_TESTID_ANY.finditer(text):
        if m.start() in matched_spans:
            continue

        # Forwarding-pattern check: is the value a bare identifier matching a
        # destructured param of this file?
        if m.start() in ident_ref_at:
            ident = ident_ref_at[m.start()]
            if ident in forward_param_names:
                # Suppress — this is a forwarding component, not a coverage gap
                continue

        # Otherwise, log as unresolvable
        end = min(len(text), m.start() + 80)
        snippet = text[m.start():end].splitlines()[0]
        unresolvable.append(snippet.strip())

    return resolved, unresolvable


def derive_component_name(path: Path) -> str:
    """LoginForm.tsx → 'LoginForm'. index.tsx → parent dir name."""
    stem = path.stem
    if stem.lower() == "index":
        return path.parent.name
    return stem


# =============================================================================
# Core scan
# =============================================================================
def scan(repo_root: Path) -> tuple[dict, list[tuple[Path, str]]]:
    """Return (entries_dict, unresolvable_log).

    entries_dict shape: { module: { component: { suffix_or_label: testid_value } } }
    Inside the innermost dict, key = a derived label, value = the testid string.
    The label is the testid itself unless it collides with another in the same
    component, in which case we keep the testid as the value but disambiguate
    the key by appending a counter.

    NOTE: per requested format:
      { module: { component: testid }, ... }
    However a component can produce multiple testids. To preserve all of them
    without losing data we keep an inner map { label: testid }. If a component
    has only ONE testid, the dict flattens it to just the string at write time.
    """
    scan_root = repo_root / SCAN_ROOT_REL
    entries: dict[str, dict[str, dict[str, str]]] = {}
    unresolvable_log: list[tuple[Path, str]] = []

    for src_path in iter_source_files(scan_root):
        try:
            text = src_path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue

        # Quick skip if none of the testid prop names appear in the file.
        # IMPORTANT: must check ALL names in TESTID_PROP_NAMES, not just
        # "data-testid" — otherwise files using only the custom prop form
        # (e.g. <Button dataTestId="..." />) are silently skipped.
        if not any(name in text for name in TESTID_PROP_NAMES):
            continue

        # Resolve module: comment override > path inference
        override = read_module_override(text)
        module = override if override else infer_module(src_path, scan_root)

        component = derive_component_name(src_path)

        resolved, unresolvable = extract_testids(text)
        for snippet in unresolvable:
            unresolvable_log.append((src_path.relative_to(repo_root), snippet))

        if not resolved:
            continue

        comp_map = entries.setdefault(module, {}).setdefault(component, {})
        for testid in resolved:
            # Use the testid itself as the label
            label = testid
            counter = 2
            while label in comp_map and comp_map[label] != testid:
                # Different testid colliding on same label — disambiguate
                label = f"{testid}#{counter}"
                counter += 1
            comp_map[label] = testid

    return entries, unresolvable_log


def render_entries(raw: dict) -> dict:
    """Sort and flatten single-testid components.

    Input shape: { module: { component: { label: testid } } }
    Output shape per requested format:
      { module: { component: testid_or_dict } }
    where the inner value is a string if the component has exactly one testid,
    otherwise a dict { label: testid }.
    """
    out: dict = {}
    for module in sorted(raw.keys()):
        out[module] = {}
        comps = raw[module]
        for comp in sorted(comps.keys()):
            tids = comps[comp]
            unique_values = set(tids.values())
            if len(unique_values) == 1 and len(tids) == 1:
                # Single testid: flatten to a plain string
                out[module][comp] = next(iter(tids.values()))
            else:
                # Multiple testids: keep as sorted dict
                out[module][comp] = {k: tids[k] for k in sorted(tids.keys())}
    return out


def render_log(unresolvable: list[tuple[Path, str]]) -> str:
    if not unresolvable:
        return "No unresolvable data-testid usages found.\n"
    lines = [
        "# Unresolvable data-testid usages",
        "#",
        "# These could not be statically extracted (constant refs, computed values, etc).",
        "# Listed for visibility — review periodically to confirm coverage is acceptable.",
        "#",
        "",
    ]
    by_file: dict[Path, list[str]] = {}
    for path, snippet in unresolvable:
        by_file.setdefault(path, []).append(snippet)
    for path in sorted(by_file.keys()):
        lines.append(str(path))
        for s in by_file[path]:
            lines.append(f"  {s}")
        lines.append("")
    return "\n".join(lines)


# =============================================================================
# Subcommands
# =============================================================================
def cmd_update(args) -> int:
    repo = find_repo_root()
    raw, unresolvable = scan(repo)
    entries = render_entries(raw)

    dict_path = repo / DICT_PATH_REL
    log_path = repo / LOG_PATH_REL
    dict_path.parent.mkdir(parents=True, exist_ok=True)

    dict_path.write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8")
    log_path.write_text(render_log(unresolvable), encoding="utf-8")

    n_modules = len(entries)
    n_components = sum(len(v) for v in entries.values())
    n_testids = sum(
        1 if isinstance(c, str) else len(c)
        for v in entries.values() for c in v.values()
    )

    print(f"✓ Wrote {dict_path.relative_to(repo)}")
    print(f"  Modules: {n_modules}, Components: {n_components}, Testids: {n_testids}")
    if unresolvable:
        print(f"  Unresolvable: {len(unresolvable)} (see {log_path.relative_to(repo)})")
    return 0


def cmd_check(args) -> int:
    repo = find_repo_root()
    raw, _ = scan(repo)
    fresh = render_entries(raw)
    fresh_text = json.dumps(fresh, indent=2) + "\n"

    dict_path = repo / DICT_PATH_REL
    if not dict_path.exists():
        print(f"DRIFT: {dict_path.relative_to(repo)} does not exist.", file=sys.stderr)
        print("  Run: python update_dict.py update", file=sys.stderr)
        return 1

    existing_text = dict_path.read_text(encoding="utf-8")
    if existing_text.strip() == fresh_text.strip():
        print(f"✓ {dict_path.relative_to(repo)} is in sync with source.")
        return 0

    # Drift — show summary, not full diff (keep output small for reviewer agent)
    existing_obj = json.loads(existing_text) if existing_text.strip() else {}
    fresh_modules = set(fresh.keys())
    existing_modules = set(existing_obj.keys()) if isinstance(existing_obj, dict) else set()

    added_mods = fresh_modules - existing_modules
    removed_mods = existing_modules - fresh_modules
    changed_mods = {m for m in fresh_modules & existing_modules if fresh.get(m) != existing_obj.get(m)}

    print(f"DRIFT: {dict_path.relative_to(repo)} is out of sync with source.", file=sys.stderr)
    if added_mods:
        print(f"  Modules added:   {sorted(added_mods)}", file=sys.stderr)
    if removed_mods:
        print(f"  Modules removed: {sorted(removed_mods)}", file=sys.stderr)
    if changed_mods:
        print(f"  Modules changed: {sorted(changed_mods)}", file=sys.stderr)
    print("  Run: python update_dict.py update", file=sys.stderr)
    return 1


def cmd_diagnose(args) -> int:
    repo = find_repo_root()
    raw, unresolvable = scan(repo)
    entries = render_entries(raw)

    print(f"Repo: {repo}")
    print(f"Scan root: {SCAN_ROOT_REL}")
    print(f"Dict would be written to: {DICT_PATH_REL}")
    print()

    n_modules = len(entries)
    n_components = sum(len(v) for v in entries.values())
    n_testids = sum(
        1 if isinstance(c, str) else len(c)
        for v in entries.values() for c in v.values()
    )

    print(f"Modules: {n_modules}")
    print(f"Components: {n_components}")
    print(f"Testids resolved: {n_testids}")
    print(f"Unresolvable: {len(unresolvable)}")
    print()

    if entries:
        print("Module breakdown:")
        for module in sorted(entries.keys()):
            comps = entries[module]
            tid_count = sum(1 if isinstance(c, str) else len(c) for c in comps.values())
            print(f"  {module}: {len(comps)} components, {tid_count} testids")

    if unresolvable:
        print()
        print(f"Top 10 unresolvable cases (full list at {LOG_PATH_REL}):")
        for path, snippet in unresolvable[:10]:
            print(f"  {path}: {snippet[:60]}")

    return 0


# =============================================================================
# Main
# =============================================================================
def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("update", help="Generate/overwrite public/automation-dict.json")
    sub.add_parser("check", help="Compare scan vs dict; exit 1 if drift")
    sub.add_parser("diagnose", help="Show stats: modules, components, unresolvable")

    args = parser.parse_args()
    if args.cmd == "update":
        return cmd_update(args)
    if args.cmd == "check":
        return cmd_check(args)
    if args.cmd == "diagnose":
        return cmd_diagnose(args)
    parser.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
