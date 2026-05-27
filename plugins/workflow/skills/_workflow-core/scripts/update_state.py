#!/usr/bin/env python3
"""
update_state.py — Update state.json atomically. Supports redo with cascade.

Usage:
  python update_state.py <phase-num> <status> [--ticket FE-1234] [--data JSON] [--redo]

Examples:
  python update_state.py 1 in_progress
  python update_state.py 1 complete --data '{"figma_urls":["https://..."]}'
  python update_state.py 1 approved
  python update_state.py 2 in_progress --redo    ← redo phase 2; cascade-invalidates 3-6 if approved

Status transitions enforced (without --redo):
  pending      → in_progress
  in_progress  → complete | rejected
  complete     → approved | rejected
  rejected     → in_progress

With --redo (only valid when going approved → in_progress):
  - target phase moves approved → in_progress
  - all downstream approved phases are demoted to 'rejected' with reason
  - downstream agents will need to re-run when triggered
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _helpers import (  # noqa: E402
    PHASES,
    PHASE_ROLE,
    VALID_STATUSES,
    now_iso,
    phase_key,
    read_state,
    resolve_ticket,
    write_state,
    fail,
    ok,
)


VALID_TRANSITIONS = {
    "pending": {"in_progress"},
    "in_progress": {"complete", "rejected"},
    "complete": {"approved", "rejected"},
    "approved": set(),  # only --redo can move out of approved
    "rejected": {"in_progress"},
}


def deep_merge(base: dict, overlay: dict) -> dict:
    for k, v in overlay.items():
        if k in base and isinstance(base[k], dict) and isinstance(v, dict):
            base[k].update(v)
        else:
            base[k] = v
    return base


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", type=int, choices=range(1, 7))
    parser.add_argument("status", choices=sorted(VALID_STATUSES))
    parser.add_argument("--ticket")
    parser.add_argument("--data", help="JSON object to merge into state.data")
    parser.add_argument(
        "--redo",
        action="store_true",
        help="Confirm redo of an already-approved phase (cascades invalidation).",
    )
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    state = read_state(ticket)
    pk = phase_key(args.phase)
    current = state["phases"].get(pk, {}).get("status", "pending")

    # Redo path: approved → in_progress, cascade downstream
    if args.redo:
        if current != "approved":
            fail(
                f"ERROR: --redo only valid when target phase is 'approved'. "
                f"Phase {args.phase} is currently '{current}'."
            )
        if args.status != "in_progress":
            fail(
                f"ERROR: --redo only valid with status 'in_progress'. "
                f"Got {args.status!r}."
            )

        # Demote target
        state["phases"][pk]["status"] = "in_progress"
        state["phases"][pk]["started_at"] = now_iso()
        state["phases"][pk]["redo_at"] = now_iso()

        # Cascade: any downstream approved phase becomes rejected
        cascaded = []
        for i in range(args.phase + 1, 7):
            dk = phase_key(i)
            if state["phases"].get(dk, {}).get("status") == "approved":
                state["phases"][dk]["status"] = "rejected"
                state["phases"][dk]["rejected_at"] = now_iso()
                state["phases"][dk]["rejected_reason"] = f"cascade: phase {args.phase} ({pk}) redone"
                cascaded.append(f"{i} ({dk}, owned by {PHASE_ROLE[dk]})")

        # Update current_phase pointer
        state["current_phase"] = args.phase
        state["current_role"] = PHASE_ROLE[pk]

        # Optional data merge
        if args.data:
            try:
                overlay = json.loads(args.data)
            except json.JSONDecodeError as e:
                fail(f"ERROR: --data must be valid JSON. {e}")
            deep_merge(state["data"], overlay)

        write_state(state, ticket)
        ok(f"Redo: phase {args.phase} ({pk}) → in_progress. Role: {PHASE_ROLE[pk]}.")
        if cascaded:
            ok("Cascade-invalidated:")
            for c in cascaded:
                ok(f"  - phase {c}")
        else:
            ok("No downstream phases to cascade (none were approved).")
        return 0

    # Normal path: validate transition
    allowed = VALID_TRANSITIONS.get(current, set())
    if args.status not in allowed and args.status != current:
        # Special hint for the redo case
        if current == "approved":
            fail(
                f"ERROR: phase {args.phase} is 'approved'; cannot transition to {args.status!r} normally.\n"
                f"  To redo this phase, pass --redo with status 'in_progress'."
            )
        fail(
            f"ERROR: invalid transition for phase {args.phase}: "
            f"{current!r} → {args.status!r}. Allowed: {sorted(allowed)}."
        )

    # Apply update
    phase_obj = state["phases"].setdefault(pk, {"status": "pending"})
    phase_obj["status"] = args.status
    if args.status == "in_progress":
        phase_obj["started_at"] = now_iso()
    elif args.status == "complete":
        phase_obj["completed_at"] = now_iso()
    elif args.status == "approved":
        phase_obj["approved_at"] = now_iso()
    elif args.status == "rejected":
        phase_obj["rejected_at"] = now_iso()

    # Update current_phase + current_role pointers
    next_pending = None
    for i, p in enumerate(PHASES, start=1):
        if state["phases"].get(p, {}).get("status") != "approved":
            next_pending = i
            break
    state["current_phase"] = next_pending if next_pending else 6
    state["current_role"] = PHASE_ROLE[phase_key(state["current_phase"])]

    # Merge data
    if args.data:
        try:
            overlay = json.loads(args.data)
        except json.JSONDecodeError as e:
            fail(f"ERROR: --data must be valid JSON. {e}")
        if not isinstance(overlay, dict):
            fail("ERROR: --data must be a JSON object.")
        deep_merge(state["data"], overlay)

    write_state(state, ticket)
    ok(
        f"Updated phase {args.phase} ({pk}) → {args.status}. "
        f"current_phase={state['current_phase']}, role={state['current_role']}."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
