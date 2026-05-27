#!/usr/bin/env python3
"""
init_workflow.py — Initialize a new workflow workspace.

Usage:
  python init_workflow.py FE-1234 [--title "User profile dropdown"]

Creates .claude/workflow/<TICKET>/ and writes initial state.json.
Refuses to clobber an existing workspace unless --force.
Called by the planner agent at the start of grab+plan.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _helpers import (  # noqa: E402
    find_repo_root,
    initial_state,
    workflow_root,
    write_state,
    fail,
    ok,
)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("ticket")
    parser.add_argument("--title", default="")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    ticket = args.ticket.strip().upper()
    if not ticket or "/" in ticket or " " in ticket:
        fail(f"ERROR: invalid ticket key {args.ticket!r}")

    repo = find_repo_root()
    ws = workflow_root(repo) / ticket
    state_file = ws / "state.json"

    if state_file.exists() and not args.force:
        fail(
            f"ERROR: workspace already exists at {state_file.relative_to(repo)}. "
            f"Use --force to overwrite, or read existing state with read_state.py."
        )

    ws.mkdir(parents=True, exist_ok=True)
    state = initial_state(ticket, args.title)
    write_state(state, ticket)

    ok(f"Initialized workspace at {ws.relative_to(repo)}/")
    ok(f"  state.json created. current_phase=1, current_role=planner.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
