#!/usr/bin/env python3
"""
validate_phase.py — Hard gate. Refuses to run a phase if its prerequisites aren't met.

Usage:
  python validate_phase.py <phase-num> [--ticket FE-1234]

Exit codes:
  0 — phase may proceed
  1 — generic error (bad input, missing repo, etc.)
  2 — earlier phases not approved (gate refuses)
  3 — required artifacts missing on disk (gate refuses)
  4 — target phase is already approved (redo confirmation needed)

Rules:
  - Phase 1 may always proceed (it creates the workspace).
  - Phase N (N>1) requires all phases 1..N-1 to be 'approved' AND artifacts on disk.
  - If target phase is already 'approved', exits 4 with redo guidance.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _helpers import (  # noqa: E402
    PHASE_ROLE,
    find_repo_root,
    phase_key,
    read_state,
    resolve_ticket,
    workspace_path,
    fail,
    ok,
)

REQUIRED_ARTIFACTS = {
    1: [],
    2: ["context.md"],
    3: ["context.md", "plan.md"],
    4: ["context.md", "plan.md", "tests-written.md"],
    5: ["context.md", "plan.md", "tests-written.md"],
    6: ["context.md", "plan.md", "ac-check.md", "manual-checklist.md"],
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", type=int, choices=range(1, 7))
    parser.add_argument("--ticket")
    args = parser.parse_args()

    if args.phase == 1:
        # Special case: phase 1 may always start, but if state already exists
        # and phase 1 is approved, that's still a redo.
        try:
            state = read_state(args.ticket)
            if state["phases"].get("1_context", {}).get("status") == "approved":
                role = PHASE_ROLE["1_context"]
                print(
                    f"WARNING: phase 1 (context) is already 'approved' for this ticket.\n"
                    f"  Owned by: {role} agent\n"
                    f"  Re-running will overwrite context.md and invalidate downstream phases.\n"
                    f"  To redo: pass --redo to update_state.py when starting.\n"
                    f"  To inspect: read .claude/workflow/<TICKET>/state.json or context.md.",
                    file=sys.stderr,
                )
                return 4
        except SystemExit:
            pass  # No state yet — fresh start, fine.
        ok("Phase 1 may proceed (no prerequisites).")
        return 0

    ticket = resolve_ticket(args.ticket)
    state = read_state(ticket)
    ws = workspace_path(ticket)
    repo = find_repo_root()

    # Already approved? Warn (exit 4).
    target_status = state["phases"].get(phase_key(args.phase), {}).get("status")
    if target_status == "approved":
        role = PHASE_ROLE[phase_key(args.phase)]
        downstream_approved = []
        for i in range(args.phase + 1, 7):
            if state["phases"].get(phase_key(i), {}).get("status") == "approved":
                downstream_approved.append(f"{i} ({phase_key(i)})")

        msg_lines = [
            f"WARNING: phase {args.phase} ({phase_key(args.phase)}) is already 'approved'.",
            f"  Owned by: {role} agent",
            f"  Re-running will overwrite its artifacts.",
        ]
        if downstream_approved:
            msg_lines.append(
                f"  Downstream approved phases will be invalidated: {', '.join(downstream_approved)}"
            )
        msg_lines.append(
            f"  To redo: run `update_state.py {args.phase} in_progress --redo` to confirm."
        )
        print("\n".join(msg_lines), file=sys.stderr)
        return 4

    # Earlier phases all approved?
    blockers = []
    for i in range(1, args.phase):
        k = phase_key(i)
        st = state["phases"].get(k, {}).get("status", "pending")
        if st != "approved":
            blockers.append(f"  - phase {i} ({k}) is '{st}', must be 'approved' (owned by {PHASE_ROLE[k]})")

    if blockers:
        msg = (
            f"ERROR: cannot start phase {args.phase}. Earlier phases not approved:\n"
            + "\n".join(blockers)
            + "\n\nFix: complete and approve the listed phases first."
        )
        print(msg, file=sys.stderr)
        sys.exit(2)

    # Required artifacts on disk?
    missing = []
    for fname in REQUIRED_ARTIFACTS.get(args.phase, []):
        if not (ws / fname).exists():
            missing.append(f"  - {(ws / fname).relative_to(repo)}")

    if missing:
        msg = (
            f"ERROR: cannot start phase {args.phase}. Required artifacts missing:\n"
            + "\n".join(missing)
            + "\n\nFix: re-run the producing phase."
        )
        print(msg, file=sys.stderr)
        sys.exit(3)

    ok(f"Phase {args.phase} may proceed. Ticket: {ticket}, role: {PHASE_ROLE[phase_key(args.phase)]}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
