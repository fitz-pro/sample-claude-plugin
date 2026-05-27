#!/usr/bin/env python3
"""
check_failure_modes.py — Verify Vitest failures are "right reason" failures.

Usage:
  python check_failure_modes.py <test-file> [<test-file> ...]

Runs vitest on the given files (JSON reporter) and classifies each failure:

  RIGHT_REASON  — implementation missing (component/function/hook not exported,
                  expected element absent, assertion on real DOM not yet rendered)
  WRONG_REASON  — broken import, bad mock, type error, syntax error,
                  setup failure (config/jest-dom/path-alias problems)

Exit codes:
  0 — every failure is a right-reason failure (or no failures)
  2 — at least one wrong-reason failure detected
  3 — vitest itself crashed before running tests
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

WRONG_REASON_PATTERNS = [
    (r"Cannot find module", "broken import"),
    (r"Failed to resolve import", "broken import"),
    (r"Cannot find name '\w+'", "missing identifier (likely import or type)"),
    (r"is not a function", "mock or import returns wrong shape"),
    (r"is not defined", "missing import or declaration"),
    (r"SyntaxError", "syntax error"),
    (r"TypeError: .* is not a constructor", "wrong import / mock"),
    (r"ReferenceError", "undefined reference"),
    (r"Transform failed", "config or compile error"),
    (r"PluginError", "config or compile error"),
    (r"jest-dom .* not.*extend", "test setup not loading jest-dom"),
]

RIGHT_REASON_PATTERNS = [
    r"Unable to find an? .*element",                # RTL: element missing
    r"Unable to find role",                         # RTL: role query failed
    r"Unable to find a label",                      # RTL: label query failed
    r"received .* but expected",                    # plain assertion mismatch
    r"expected .* to (?:equal|be|contain|match)",   # vitest assertion
    r"Expected .* to have been called",             # spy assertion
    r"Test was not implemented",
    r"received undefined",                          # behavior-not-implemented
]


def classify(message: str) -> tuple[str, str]:
    for pat, reason in WRONG_REASON_PATTERNS:
        if re.search(pat, message, re.IGNORECASE):
            return "WRONG_REASON", reason
    for pat in RIGHT_REASON_PATTERNS:
        if re.search(pat, message, re.IGNORECASE):
            return "RIGHT_REASON", "expected behavior not yet implemented"
    return "AMBIGUOUS", "unclassified — manual review needed"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("files", nargs="+")
    args = parser.parse_args()

    cmd = ["npx", "vitest", "run", "--reporter=json", *args.files]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    except FileNotFoundError:
        print("ERROR: npx not found. Make sure Node.js is installed.", file=sys.stderr)
        return 3
    except subprocess.TimeoutExpired:
        print("ERROR: vitest timed out after 180s.", file=sys.stderr)
        return 3

    # Parse JSON output (vitest writes JSON to stdout when --reporter=json)
    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError:
        # vitest may have crashed before outputting
        print("ERROR: could not parse vitest JSON output.", file=sys.stderr)
        print("--- vitest stdout ---", file=sys.stderr)
        print(result.stdout, file=sys.stderr)
        print("--- vitest stderr ---", file=sys.stderr)
        print(result.stderr, file=sys.stderr)
        return 3

    right, wrong, ambiguous = [], [], []
    for test_result in payload.get("testResults", []):
        for assertion in test_result.get("assertionResults", []):
            if assertion.get("status") != "failed":
                continue
            messages = " ".join(assertion.get("failureMessages", []))
            verdict, reason = classify(messages)
            entry = {
                "test": assertion.get("fullName") or assertion.get("title"),
                "file": test_result.get("name"),
                "reason": reason,
            }
            if verdict == "RIGHT_REASON":
                right.append(entry)
            elif verdict == "WRONG_REASON":
                wrong.append(entry)
            else:
                ambiguous.append(entry)

    print("\n=== Failure Mode Report ===")
    print(f"Right-reason failures: {len(right)} (good — implementation missing)")
    for r in right:
        print(f"  ✅ {r['test']} — {r['reason']}")
    if wrong:
        print(f"\nWrong-reason failures: {len(wrong)} (BAD — fix the test)")
        for w in wrong:
            print(f"  ❌ {w['test']} — {w['reason']}")
    if ambiguous:
        print(f"\nAmbiguous: {len(ambiguous)} (review manually)")
        for a in ambiguous:
            print(f"  ⚠️  {a['test']} — {a['reason']}")

    if wrong:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
