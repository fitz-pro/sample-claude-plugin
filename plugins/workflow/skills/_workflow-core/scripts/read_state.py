#!/usr/bin/env python3
"""
read_state.py — Read state.json (whole or one field).

Usage:
  python read_state.py [--ticket FE-1234] [--field PATH]

--field uses dot.notation: e.g. --field current_phase
                                --field current_role
                                --field phases.2_plan.status
                                --field data.related_tickets.design

Output is JSON for objects/arrays, raw value for scalars.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _helpers import read_state, resolve_ticket, fail  # noqa: E402


def lookup(state: dict, dotted: str):
    cur = state
    for part in dotted.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            fail(f"ERROR: field {dotted!r} not found in state.")
    return cur


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    parser.add_argument("--field")
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    state = read_state(ticket)

    if args.field:
        val = lookup(state, args.field)
        if isinstance(val, (dict, list)):
            print(json.dumps(val, indent=2))
        else:
            print(val)
    else:
        print(json.dumps(state, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
