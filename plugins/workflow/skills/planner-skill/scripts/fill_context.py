#!/usr/bin/env python3
"""
fill_context.py — Render context.md from structured Jira/Figma data.

Claude calls this AFTER fetching from Jira/Figma MCPs. Pass a single JSON file
with the normalized data; this script fills the template and writes context.md.

Usage:
  python fill_context.py --ticket FE-1234 --data path/to/jira-data.json

Why a script: deterministic templating with placeholder safety beats Claude
re-typing the same structure each time.

Input JSON shape (all fields optional except ticket_key, title):
{
  "ticket_key": "FE-1234",
  "title": "...",
  "status": "...",
  "issue_type": "Story",
  "parent": "EPIC-100",
  "description": "...",
  "acceptance_criteria": ["...", "..."],
  "stack": "...",
  "conventions": ["..."],
  "design": {
    "ticket": "DESIGN-1234",
    "source": "linked_ticket",
    "figma_urls": ["..."],
    "specs": "..."
  },
  "backend": {
    "ticket": "BE-1234",
    "status": "In Progress",
    "blocker": false,
    "endpoints": "..."
  },
  "qa": {
    "ticket": "QA-1234",
    "test_cases": ["...", "..."]
  },
  "open_questions": ["..."]
}
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"))
from _helpers import resolve_ticket, workspace_path, fail, ok  # noqa: E402


def bullets(items, indent=""):
    if not items:
        return f"{indent}_(none)_"
    return "\n".join(f"{indent}- {item}" for item in items)


def numbered(items):
    if not items:
        return "_(none)_"
    return "\n".join(f"{i+1}. {item}" for i, item in enumerate(items))


def render(data: dict, template: str) -> str:
    design = data.get("design") or {}
    backend = data.get("backend") or {}
    qa = data.get("qa") or {}

    replacements = {
        "TICKET_KEY": data.get("ticket_key", ""),
        "TICKET_TITLE": data.get("title", ""),
        "DESCRIPTION": data.get("description", "_(no description)_"),
        "ACCEPTANCE_CRITERIA_BULLETS": bullets(data.get("acceptance_criteria", [])),
        "DESIGN_TICKET": design.get("ticket", "none"),
        "FIGMA_URLS_BULLETS": bullets(design.get("figma_urls", [])),
        "DESIGN_SPECS": design.get("specs", "_(no design ticket)_"),
        "BACKEND_TICKET": backend.get("ticket", "none"),
        "BACKEND_BLOCKER": "⚠️ YES" if backend.get("blocker") else "no",
        "API_ENDPOINTS": backend.get("endpoints", "_(no backend ticket)_"),
        "QA_TICKET": qa.get("ticket", "none"),
        "QA_TEST_CASES_VERBATIM": numbered(qa.get("test_cases", [])),
        "OPEN_QUESTIONS_BULLETS": bullets(data.get("open_questions", [])),
    }

    out = template
    for key, val in replacements.items():
        out = out.replace(f"{{{{{key}}}}}", str(val))
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    parser.add_argument("--data", required=True, help="Path to JSON data file")
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    data_path = Path(args.data)
    if not data_path.exists():
        fail(f"ERROR: data file not found: {data_path}")

    data = json.loads(data_path.read_text())
    if not data.get("ticket_key"):
        data["ticket_key"] = ticket

    template_path = Path(__file__).parent.parent / "templates" / "context.md.template"
    template = template_path.read_text()

    rendered = render(data, template)
    out_path = workspace_path(ticket) / "context.md"
    out_path.write_text(rendered)

    ok(f"Wrote {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
