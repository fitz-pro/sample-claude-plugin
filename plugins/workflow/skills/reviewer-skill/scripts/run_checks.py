#!/usr/bin/env python3
"""
run_checks.py — Run test/lint/typecheck and report status.

Usage:
  python run_checks.py [--ticket FE-1234]

Detects which scripts the project defines in package.json and runs whatever's
present from this list, in order:
  - vitest (always tries `npx vitest run`)
  - npm run type-check  (or "typecheck", or "check-types", or "tsc:check")
  - npm run lint        (or "eslint")

Returns 0 only if everything that ran passed.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "_workflow-core" / "scripts"))
from _helpers import find_repo_root  # noqa: E402


TYPECHECK_CANDIDATES = ["type-check", "typecheck", "check-types", "tsc", "tsc:check"]
LINT_CANDIDATES = ["lint", "eslint"]


def find_script(scripts: dict, candidates: list[str]) -> str | None:
    for c in candidates:
        if c in scripts:
            return c
    return None


def run(label: str, cmd: list[str], cwd: Path) -> tuple[bool, str]:
    print(f"\n=== {label} ===")
    print("$ " + " ".join(cmd))
    result = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    out = result.stdout + result.stderr
    print(out[-3000:] if len(out) > 3000 else out)
    passed = result.returncode == 0
    print(f"--- {label}: {'✅ PASS' if passed else '❌ FAIL'} ---")
    return passed, label


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticket")
    parser.add_argument("--skip-tests", action="store_true")
    parser.add_argument("--skip-lint", action="store_true")
    parser.add_argument("--skip-types", action="store_true")
    args = parser.parse_args()

    repo = find_repo_root()
    pkg_path = repo / "package.json"
    if not pkg_path.exists():
        print("ERROR: no package.json at repo root.", file=sys.stderr)
        return 1

    pkg = json.loads(pkg_path.read_text())
    scripts = pkg.get("scripts", {})

    results: list[tuple[bool, str]] = []

    if not args.skip_tests:
        results.append(run("Tests (vitest)", ["npx", "vitest", "run"], repo))

    if not args.skip_types:
        type_script = find_script(scripts, TYPECHECK_CANDIDATES)
        if type_script:
            results.append(run(f"Types (npm run {type_script})", ["npm", "run", type_script], repo))
        else:
            print("\n=== Types ===")
            print("(no type-check script in package.json — skipping)")

    if not args.skip_lint:
        lint_script = find_script(scripts, LINT_CANDIDATES)
        if lint_script:
            results.append(run(f"Lint (npm run {lint_script})", ["npm", "run", lint_script], repo))
        else:
            print("\n=== Lint ===")
            print("(no lint script in package.json — skipping)")

    print("\n=== Summary ===")
    all_passed = True
    for passed, label in results:
        print(f"  {'✅' if passed else '❌'} {label}")
        all_passed = all_passed and passed

    return 0 if all_passed else 2


if __name__ == "__main__":
    sys.exit(main())
