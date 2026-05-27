"""
Core helpers used by all workflow scripts.

Resolves repo root, ticket key, and workspace paths consistently.
Reads/writes state.json atomically.

State machine still tracks 6 internal phases for granularity, but they're
grouped into 3 role blocks owned by 3 agents:

    planner    → phases 1 (context), 2 (plan)
    developer  → phases 3 (tests),   4 (code)
    reviewer   → phases 5 (review),  6 (push)
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


PHASES = [
    "1_context",
    "2_plan",
    "3_tests",
    "4_code",
    "5_review",
    "6_push",
]

# Which role-agent owns which phases. Used by redo-cascade and by error messages.
PHASE_ROLE = {
    "1_context": "planner",
    "2_plan": "planner",
    "3_tests": "developer",
    "4_code": "developer",
    "5_review": "reviewer",
    "6_push": "reviewer",
}

ROLE_PHASES = {
    "planner": [1, 2],
    "developer": [3, 4],
    "reviewer": [5, 6],
}

VALID_STATUSES = {"pending", "in_progress", "complete", "approved", "rejected"}


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_repo_root(start: Path | None = None) -> Path:
    current = (start or Path.cwd()).resolve()
    for parent in [current, *current.parents]:
        if (parent / ".git").exists():
            return parent
    raise SystemExit(
        "ERROR: not inside a git repo. The workflow only operates inside a git repository."
    )


def workflow_root(repo_root: Path | None = None) -> Path:
    return (repo_root or find_repo_root()) / ".claude" / "workflow"


def resolve_ticket(ticket: str | None = None) -> str:
    if ticket:
        return ticket.strip().upper()

    root = workflow_root()
    if not root.exists():
        raise SystemExit(
            "ERROR: no .claude/workflow/ directory found. The planner agent runs first to set this up."
        )

    children = [p for p in root.iterdir() if p.is_dir()]
    if len(children) == 0:
        raise SystemExit(
            "ERROR: no workflow workspace found. The planner agent runs first to set this up."
        )
    if len(children) > 1:
        keys = ", ".join(sorted(p.name for p in children))
        raise SystemExit(
            f"ERROR: multiple workspaces found ({keys}). Pass --ticket explicitly."
        )
    return children[0].name


def workspace_path(ticket: str | None = None) -> Path:
    return workflow_root() / resolve_ticket(ticket)


def state_path(ticket: str | None = None) -> Path:
    return workspace_path(ticket) / "state.json"


def read_state(ticket: str | None = None) -> dict[str, Any]:
    path = state_path(ticket)
    if not path.exists():
        raise SystemExit(
            f"ERROR: state.json not found at {path}. The planner agent creates it."
        )
    return json.loads(path.read_text())


def write_state(state: dict[str, Any], ticket: str | None = None) -> None:
    """Atomic write: tmp file in same dir, then os.replace."""
    state["updated_at"] = now_iso()
    path = state_path(ticket)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".state-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(state, f, indent=2)
            f.write("\n")
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def initial_state(ticket: str, title: str = "") -> dict[str, Any]:
    return {
        "ticket": ticket.upper(),
        "title": title,
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "current_phase": 1,
        "current_role": "planner",
        "phases": {p: {"status": "pending"} for p in PHASES},
        "data": {
            "related_tickets": {"design": None, "backend": None, "qa": None},
            "figma_urls": [],
            "files_planned": [],
            "tests_added": 0,
            "files_changed": [],
            "branch": None,
            "commit_sha": None,
            "followups_count": 0,
        },
    }


def phase_key(phase_num: int) -> str:
    if not 1 <= phase_num <= 6:
        raise SystemExit(f"ERROR: invalid phase number {phase_num}. Must be 1-6.")
    return PHASES[phase_num - 1]


def fail(msg: str, code: int = 1) -> "None":
    print(msg, file=sys.stderr)
    sys.exit(code)


def ok(msg: str) -> None:
    print(msg)
