#!/usr/bin/env python3
"""
generate_ac_table.py — Build a starter AC audit table.

Usage:
  python generate_ac_table.py [--ticket FE-1234]

Reads context.md to extract ACs and QA test cases (verbatim), then writes
a starter ac-check.md from the template. Claude fills in "Where satisfied"
and the Status column manually after the file is generated.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"))
from _helpers import resolve_ticket, workspace_path, fail, ok  # noqa: E402


def extract_section(md: str, header: str) -> str:
    """Return the body of the section under `header` (## or ###), up to the next same-or-higher header."""
    m = re.search(rf"^{re.escape(header)}\s*\n", md, re.MULTILINE)
    if not m:
        return ""
    start = m.end()
    rest = md[start:]
    # Find next header at same level or higher (one or two #)
    next_match = re.search(r"^#{1,3}\s", rest, re.MULTILINE)
    if next_match:
        return rest[: next_match.start()]
    return rest


def extract_bulleted_items(section_body: str) -> list[str]:
    items = []
    for line in section_body.splitlines():
        m = re.match(r"^\s*[-*]\s+(.*)$", line)
        if m and m.group(1).strip() and not m.group(1).startswith("_("):
            items.append(m.group(1).strip())
    return items


def extract_numbered_items(section_body: str) -> list[str]:
    items = []
    for line in section_body.splitlines():
        m = re.match(r"^\s*\d+\.\s+(.*)$", line)
        if m and m.group(1).strip():
            items.append(m.group(1).strip())
    return items


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    ws = workspace_path(ticket)
    context = (ws / "context.md").read_text()

    acs = extract_bulleted_items(extract_section(context, "### Acceptance criteria"))
    qa = extract_numbered_items(extract_section(context, "## QA test cases"))

    template_path = Path(__file__).parent.parent / "templates" / "ac-check.md.template"
    template = template_path.read_text()

    ac_rows = "\n".join(
        f"| {i+1} | {ac} | _(fill in)_ | _(✅/⚠️/❌)_ |"
        for i, ac in enumerate(acs)
    ) or "| - | _(none found)_ | - | - |"

    qa_rows = "\n".join(
        f"| {i+1} | {q} | _(fill in)_ | |"
        for i, q in enumerate(qa)
    ) or "| - | _(none found)_ | - | - |"

    rendered = (
        template
        .replace("{{TICKET_KEY}}", ticket)
        .replace("{{AC_ROWS}}", ac_rows)
        .replace("{{QA_ROWS}}", qa_rows)
        .replace("{{AC_COVERED}}", "_(fill in)_")
        .replace("{{AC_TOTAL}}", str(len(acs)))
        .replace("{{TEST_COUNT}}", "_(fill in)_")
        .replace("{{QA_AUTO}}", "_(fill in)_")
        .replace("{{QA_MANUAL}}", "_(fill in)_")
        .replace("{{QA_SKIPPED}}", "_(fill in)_")
        .replace("{{OPEN_ISSUES}}", "_(none, or list here)_")
    )

    out = ws / "ac-check.md"
    out.write_text(rendered)
    ok(f"Wrote {out}")
    ok(f"  ACs found: {len(acs)}, QA cases found: {len(qa)}")
    ok("  Now fill in 'Where satisfied' and 'Coverage' columns.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
