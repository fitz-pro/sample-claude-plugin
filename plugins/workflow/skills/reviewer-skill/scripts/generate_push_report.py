#!/usr/bin/env python3
"""
generate_push_report.py — Assemble push-report.md for human approval.

Usage:
  python generate_push_report.py [--ticket KEY] [--branch-pattern PATTERN] [--base BRANCH]

Steps:
  1. Compute branch name from ticket title + key (slugified)
  2. Get list of changed files from `git diff --name-only <base>`
  3. Get diff stats
  4. Draft a commit message from state.json + plan.md
  5. Run sanity checks (working tree, base up-to-date, hooks)
  6. Fill the template

Branch pattern placeholders:
  {key}   — ticket key (uppercase)
  {slug}  — slugified title (max 5 words, lowercase, hyphenated)
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"))
from _helpers import find_repo_root, read_state, resolve_ticket, workspace_path, fail, ok  # noqa: E402


def slugify(text: str, max_words: int = 5) -> str:
    text = text.lower()
    text = re.sub(r"[^a-z0-9\s-]", "", text)
    words = text.split()[:max_words]
    return re.sub(r"-+", "-", "-".join(words)).strip("-") or "change"


def run(cmd: list[str], cwd: Path) -> tuple[int, str]:
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    return r.returncode, (r.stdout + r.stderr).strip()


def detect_base_branch(repo: Path, override: str | None) -> str:
    if override:
        return override
    # Try common defaults
    for candidate in ["main", "master", "develop"]:
        rc, _ = run(["git", "rev-parse", "--verify", candidate], repo)
        if rc == 0:
            return candidate
    # Fall back to upstream
    rc, out = run(["git", "rev-parse", "--abbrev-ref", "@{u}"], repo)
    if rc == 0 and out:
        return out
    return "main"  # last-ditch default


def commit_type_for_files(files: list[str]) -> str:
    """Heuristic: pick conventional-commits type from changed files."""
    if any(f.endswith((".test.tsx", ".test.ts", ".spec.tsx", ".spec.ts")) and not any(
        not f2.endswith((".test.tsx", ".test.ts", ".spec.tsx", ".spec.ts")) for f2 in files
    ) for f in files):
        return "test"
    if any("fix" in f.lower() or "bug" in f.lower() for f in files):
        return "fix"
    return "feat"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    parser.add_argument("--branch-pattern", default="feature/{slug}-{key}")
    parser.add_argument("--base", help="Base branch (default: auto-detect main/master)")
    args = parser.parse_args()

    ticket = resolve_ticket(args.ticket)
    repo = find_repo_root()
    state = read_state(ticket)
    title = state.get("title", "")
    if not title:
        fail("ERROR: state.json has no title. Set it via update_state.py --data.")

    # Branch name
    slug = slugify(title)
    branch = args.branch_pattern.format(key=ticket, slug=slug)
    if not re.fullmatch(r"[A-Za-z0-9._/\-]+", branch):
        fail(f"ERROR: generated branch name has invalid characters: {branch!r}")

    # Base branch + diff
    base = detect_base_branch(repo, args.base)
    rc, files_out = run(["git", "diff", "--name-only", base], repo)
    if rc != 0:
        # Maybe nothing committed yet; use staged + unstaged + untracked
        rc, files_out = run(["git", "status", "--porcelain"], repo)
        files = [line[3:] for line in files_out.splitlines() if line.strip()]
    else:
        files = [f for f in files_out.splitlines() if f.strip()]

    if not files:
        fail("ERROR: no changed files detected. Did the developer phase complete?")

    # Stats
    rc, stat_out = run(["git", "diff", "--shortstat", base], repo)
    lines_added, lines_removed = "?", "?"
    m = re.search(r"(\d+) insertion", stat_out)
    if m:
        lines_added = m.group(1)
    m = re.search(r"(\d+) deletion", stat_out)
    if m:
        lines_removed = m.group(1)

    # Commit message
    commit_type = commit_type_for_files(files)
    summary = title if len(title) < 60 else title[:57] + "..."
    commit_message = (
        f"{commit_type}: {summary} [{ticket}]\n\n"
        f"<short body — what changed and why>\n\n"
        f"Refs: {ticket}"
    )

    # Sanity checks
    rc, branch_out = run(["git", "branch", "--show-current"], repo)
    on_base = branch_out.strip() == base

    rc, status_out = run(["git", "status", "--porcelain"], repo)
    untracked_unrelated = []
    for line in status_out.splitlines():
        if not line.strip():
            continue
        path = line[3:]
        if path not in files:
            untracked_unrelated.append(path)

    # Compose checks table
    working_tree_check = "✅ clean" if not untracked_unrelated else f"⚠️ {len(untracked_unrelated)} unrelated file(s)"

    rc, _ = run(["git", "fetch", base, "--quiet"], repo)
    rc, behind_out = run(["git", "rev-list", "--count", f"{base}..@{{upstream}}"], repo)
    base_up_to_date = "✅ yes" if rc != 0 or behind_out.strip() == "0" else f"⚠️ {behind_out.strip()} commits behind"

    hooks_dir = repo / ".git" / "hooks"
    has_pre_commit = (hooks_dir / "pre-commit").exists() and not (hooks_dir / "pre-commit").is_symlink()
    hooks_ok = "✅ none active" if not has_pre_commit else "⚠️ pre-commit hook present (will run on commit)"

    checks = state.get("data", {}).get("checks_passing", {})
    checks_green = "✅ tests, types, lint" if all(checks.values()) and checks else "⚠️ re-run before push"

    ac_audit_complete = "✅" if (workspace_path(ticket) / "ac-check.md").exists() else "❌ missing"
    manual_confirmed = "✅ user confirmed" if state["phases"]["5_review"]["status"] == "approved" else "❌ not yet"

    # Heads-up notes
    heads_up = []
    if untracked_unrelated:
        heads_up.append(
            f"- Working tree has {len(untracked_unrelated)} unrelated file(s) — they will NOT be committed: "
            + ", ".join(untracked_unrelated[:5])
            + ("..." if len(untracked_unrelated) > 5 else "")
        )
    if not on_base:
        heads_up.append(f"- Currently on branch `{branch_out.strip()}`, not `{base}`. Branch creation will start from current HEAD.")
    if has_pre_commit:
        heads_up.append("- A pre-commit hook will run when committing. If it fails, the push will abort.")
    if not heads_up:
        heads_up.append("_(none — looks clean)_")

    # File list
    file_list = "\n".join(f"- `{f}`" for f in files)

    # Render template
    template_path = Path(__file__).parent.parent / "templates" / "push-report.md.template"
    template = template_path.read_text()

    rendered = (
        template
        .replace("{{TICKET_KEY}}", ticket)
        .replace("{{BRANCH_NAME}}", branch)
        .replace("{{FILE_COUNT}}", str(len(files)))
        .replace("{{FILE_LIST}}", file_list)
        .replace("{{LINES_ADDED}}", lines_added)
        .replace("{{LINES_REMOVED}}", lines_removed)
        .replace("{{COMMIT_MESSAGE}}", commit_message)
        .replace("{{WORKING_TREE_CHECK}}", working_tree_check)
        .replace("{{BASE_UP_TO_DATE}}", base_up_to_date)
        .replace("{{HOOKS_OK}}", hooks_ok)
        .replace("{{CHECKS_GREEN}}", checks_green)
        .replace("{{AC_AUDIT_COMPLETE}}", ac_audit_complete)
        .replace("{{MANUAL_CONFIRMED}}", manual_confirmed)
        .replace("{{HEADS_UP_NOTES}}", "\n".join(heads_up))
    )

    out_path = workspace_path(ticket) / "push-report.md"
    out_path.write_text(rendered)
    ok(f"Wrote {out_path}")
    ok(f"  Branch: {branch}")
    ok(f"  Files:  {len(files)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
