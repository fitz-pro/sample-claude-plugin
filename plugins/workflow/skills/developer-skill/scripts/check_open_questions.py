#!/usr/bin/env python3
"""
check_open_questions.py — Block developer phase 3 if unresolved [BLOCKER] markers exist.

Usage:
  python check_open_questions.py [--ticket FE-1234]

Scans context.md and plan.md for the convention `[BLOCKER]` (case-insensitive),
which the planner uses to mark open questions that MUST be answered before
the developer can proceed.

Exit codes:
  0 — clean, no blockers found
  1 — blockers found; prints them with file:line refs and the user-facing message

Convention (documented in planner-skill/references/plan-quality.md):
  - Untagged open questions = planner provided a working default; safe to proceed
  - [BLOCKER] prefix         = unresolved; needs an answer before developer starts
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"))
from _helpers import find_repo_root, resolve_ticket, workspace_path, fail  # noqa: E402


MARKER_RE = re.compile(r"\[BLOCKER\]", re.IGNORECASE)


def scan(path: Path) -> list[tuple[int, str]]:
    """Return [(line_number, line_text)] for every line containing [BLOCKER]."""
    if not path.exists():
        return []
    hits = []
    for i, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if MARKER_RE.search(line):
            hits.append((i, line.rstrip()))
    return hits


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    repo = find_repo_root()
    ws = workspace_path(ticket)

    files_to_scan = [ws / "context.md", ws / "plan.md"]
    all_hits: list[tuple[Path, int, str]] = []
    for f in files_to_scan:
        for line_no, line in scan(f):
            all_hits.append((f, line_no, line))

    if not all_hits:
        # Clean — silent success. Phase 3 may proceed.
        return 0

    # Found unresolved blockers — print them and exit with the user-facing message.
    print("ERROR: unresolved [BLOCKER] markers found in workflow artifacts:", file=sys.stderr)
    print("", file=sys.stderr)
    for f, line_no, line in all_hits:
        rel = f.relative_to(repo)
        print(f"  {rel}:{line_no}", file=sys.stderr)
        print(f"    {line.strip()}", file=sys.stderr)
    print("", file=sys.stderr)
    print("Answer the question on the plan before proceed.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
