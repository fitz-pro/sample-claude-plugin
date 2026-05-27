#!/usr/bin/env python3
"""
generate_pr_description.py — Build pr-description.md from accumulated state.

Usage:
  python generate_pr_description.py [--ticket FE-1234] [--jira-base-url URL]

Pulls from:
  - state.json (title, files_changed, tests_added, branch, etc.)
  - context.md (description, ACs)
  - ac-check.md (AC verification)
  - followups.md (if exists)

Claude can edit the resulting file before the developer pastes it — this script
just produces a strong starting point so Claude doesn't compose from scratch.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"))
from _helpers import read_state, resolve_ticket, workspace_path, ok  # noqa: E402


def extract_section(md: str, header: str) -> str:
    m = re.search(rf"^{re.escape(header)}\s*\n", md, re.MULTILINE)
    if not m:
        return ""
    rest = md[m.end():]
    next_match = re.search(r"^#{1,3}\s", rest, re.MULTILINE)
    return rest[: next_match.start()] if next_match else rest


def extract_bulleted_items(body: str) -> list[str]:
    items = []
    for line in body.splitlines():
        m = re.match(r"^\s*[-*]\s+(.*)$", line)
        if m and m.group(1).strip() and not m.group(1).startswith("_("):
            items.append(m.group(1).strip())
    return items


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    parser.add_argument("--jira-base-url", default="", help="e.g. https://yourorg.atlassian.net/browse/")
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    state = read_state(ticket)
    ws = workspace_path(ticket)

    context = (ws / "context.md").read_text() if (ws / "context.md").exists() else ""
    ac_check = (ws / "ac-check.md").read_text() if (ws / "ac-check.md").exists() else ""
    followups = (ws / "followups.md").read_text() if (ws / "followups.md").exists() else ""

    title = state.get("title", "")
    description = extract_section(context, "### Description").strip() or "_(see ticket)_"
    acs = extract_bulleted_items(extract_section(context, "### Acceptance criteria"))
    files_changed = state.get("data", {}).get("files_changed", [])
    tests_added = state.get("data", {}).get("tests_added", 0)

    jira_link = (
        f"[{ticket}]({args.jira_base_url}{ticket})"
        if args.jira_base_url
        else f"Ticket: {ticket}"
    )

    what = description.split("\n\n")[0] if description else "_(see ticket)_"

    how = "\n".join(f"- {f}" for f in files_changed) or "- _(see commit)_"
    ac_checklist = "\n".join(f"- [x] {ac}" for ac in acs) or "- _(see ticket)_"

    followups_section = followups.strip() if followups.strip() else "_(none)_"

    template_path = Path(__file__).parent.parent / "templates" / "pr-description.md.template"
    template = template_path.read_text()

    rendered = (
        template
        .replace("{{TICKET_KEY}}", ticket)
        .replace("{{TITLE}}", title)
        .replace("{{JIRA_LINK}}", jira_link)
        .replace("{{WHAT_PARAGRAPH}}", what)
        .replace("{{WHY_PARAGRAPH}}", "_(fill in the user/business value this delivers)_")
        .replace("{{HOW_BULLETS}}", how)
        .replace("{{AC_CHECKLIST}}", ac_checklist)
        .replace("{{TESTS_ADDED}}", str(tests_added))
        .replace("{{REVIEWER_NOTES}}", "_(any tricky bits, parked followups, areas needing extra eyes)_")
        .replace("{{FOLLOWUPS}}", followups_section)
    )

    out = ws / "pr-description.md"
    out.write_text(rendered)
    ok(f"Wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
