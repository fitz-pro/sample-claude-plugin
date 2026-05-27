---
name: automation-dict
description: Maintain public/automation-dict.json — a registry of every data-testid in the codebase, grouped by module/feature and component. Use when the user asks to update, regenerate, or check the automation dict; when the user wants to see what data-testids exist; when adding new test IDs to the codebase and wanting to register them; or when checking whether the dict is in sync with the source. Three subcommands: update (regenerate), check (CI-style diff), diagnose (stats).
---

# Automation Dict

Maintains `public/automation-dict.json` from the codebase. The script does all the work — Claude only invokes it.

All logic is in a single script: `scripts/update_dict.py` with three subcommands.

## When to use

- The user asks to update / regenerate / refresh the automation dict
- The user wants to know which `data-testid`s exist in the codebase
- New `data-testid`s have been added to source and need to be registered
- CI or a teammate wants to verify the dict is in sync with source
- Reviewer phase 5 (workflow integration — see below)

## What the dict looks like

```json
{
  "auth": {
    "LoginForm": {
      "login-email-input": "login-email-input",
      "login-submit": "login-submit"
    },
    "SignupForm": "signup-submit"
  },
  "Dashboard": {
    "Widget": "dashboard-widget"
  }
}
```

When a component has exactly one testid, the value is a plain string (cleaner). When it has multiple, the value is a `{ label: testid }` map. Sorting is alphabetical at every level for stable diffs.

## Module inference rules

The script uses **Interpretation A with fallthrough**:

| Source path | Module name |
|---|---|
| `src/features/auth/LoginForm.tsx` | `auth` |
| `src/features/auth/components/Field.tsx` | `auth` (skips fallthrough `components`) |
| `src/pages/Dashboard/Dashboard.tsx` | `Dashboard` |
| `src/pages/Dashboard/components/Widget.tsx` | `Dashboard` (skips fallthrough) |
| `src/components/Button/Button.tsx` | `Button` (folder-grouped) |
| `src/components/Button.tsx` | `components` (flat fallback) |
| `src/utils/helpers.tsx` | `utils` |

**Override:** add `// @automation-module: foo` near the top of the file (first 30 lines). The script honors this over path inference. Use sparingly — the path-based default works for most files.

## Static extraction — what's covered

| Pattern | Captured? |
|---|---|
| `data-testid="my-id"` | ✅ as `"my-id"` |
| `data-testid='my-id'` | ✅ as `"my-id"` |
| `data-testid={`item-${id}`}` | ✅ as `"item-*"` (static prefix) |
| `dataTestId="login-submit"` | ✅ as `"login-submit"` (custom prop) |
| `dataTestId={`item-${id}`}` | ✅ as `"item-*"` (custom prop, template) |
| `data-testid={dataTestId}` (forwarding inside a component) | ✅ silently suppressed (not a gap) |
| `data-testid={`${prefix}-foo`}` | ❌ logged (no static prefix) |
| `data-testid={TEST_IDS.login.submit}` | ❌ logged (constant ref) |
| `data-testid={isFoo ? "a" : "b"}` | ❌ logged (conditional) |

### Custom prop support

Many component libraries expose testability via a custom prop that forwards to the underlying DOM element:

```tsx
// Button.tsx — definition
function Button({ dataTestId, ...rest }: Props) {
  return <button data-testid={dataTestId} {...rest} />;
}

// LoginForm.tsx — usage
<Button dataTestId="login-submit" onClick={handleSubmit}>Sign in</Button>
```

The script captures `dataTestId="login-submit"` at the call site and attributes it to the **caller's component** (`auth/LoginForm` here, not `components/Button`). The dict reflects where testids are *used*, not where the forwarding component is defined.

The Button definition's `data-testid={dataTestId}` is a forwarding expression — it would normally count as unresolvable, but the script detects when the bare identifier matches a destructured component parameter and **silently suppresses** the log entry. This keeps the unresolvable log focused on real coverage gaps, not healthy patterns.

**Adding more prop names:** if your codebase uses other conventions (`testId`, `qaId`, etc.), add them to the `TESTID_PROP_NAMES` tuple at the top of `update_dict.py`. The default is `("data-testid", "dataTestId")`. Adding more names extends both the call-site capture and the forwarding-pattern detection automatically.

Unresolved cases go to `public/.automation-dict-unresolvable.txt` for visibility. Coverage is typically ~90% on a normal codebase with the standard prop conventions. If your codebase relies heavily on constants like `TEST_IDS.foo.bar`, this skill will undercount — review the log periodically.

## Subcommands

### `update` — regenerate the dict from a fresh scan

```bash
python <bundle>/automation-dict/scripts/update_dict.py update
```

- Scans `src/**` for source files (`.tsx`, `.ts`, `.jsx`, `.js`)
- Skips test files, stories, type definitions, common excluded dirs
- **Overwrites** `public/automation-dict.json`
- Updates the unresolvable log
- Prints a one-line summary (modules / components / testids count)

The dict is a *generated* file. Hand-edits get clobbered on the next run — that's the intended behavior. The source code is the source of truth.

### `check` — compare without writing (CI-friendly)

```bash
python <bundle>/automation-dict/scripts/update_dict.py check
```

- Exits 0 if the dict matches what a fresh scan would produce
- Exits 1 if there's drift, with a summary of which modules changed
- Does not write any files

Good for CI guards or for the reviewer agent's phase 5 sanity check.

### `diagnose` — show stats

```bash
python <bundle>/automation-dict/scripts/update_dict.py diagnose
```

Lists the module breakdown, total testid count, and the top 10 unresolvable cases. Useful for understanding coverage on a new codebase before running `update`.

## Workflow integration

The reviewer agent (phase 5) runs `update_dict.py check` after `run_checks.py` passes. If the dict is out of sync:

- Severity: 🟡 **recommended** (non-blocking)
- Message in findings: "automation-dict.json is out of sync with source. Run `update_dict.py update` and commit."

The user can choose to:
1. Park as a followup
2. Update the dict immediately and re-review
3. Send back to developer to update + commit

Out-of-sync alone doesn't block the push. But it does show up clearly in the review summary, so it tends to get fixed.

## What this skill does NOT do

- **No phases or gates.** It's a capability, not a workflow stage.
- **No state.json integration.** Doesn't touch `.claude/workflow/`.
- **No git operations.** The dict is regenerated; the user (or the workflow) commits it normally.
- **No AST parsing.** Pattern-matching on regex. Pragmatic for ~90% coverage; not a substitute for a TypeScript compiler if you need 100%.
- **No history tracking.** When a testid moves from one module to another, the dict just shows the new location. Git tracks the history.

## Configuration knobs (in the script, not flags)

If your repo's structure is different, edit these at the top of `update_dict.py`:

- `KIND_DIRS` — currently `("features", "pages", "components")`
- `FALLTHROUGH_NAMES` — currently `("components", "shared", "utils", "common", "lib", "hooks")`
- `SCAN_EXTENSIONS` — file types to scan
- `EXCLUDE_DIRS` — directories to skip during scan
- `EXCLUDE_FILE_SUFFIXES` — file types within scanned dirs to skip (tests, stories, .d.ts)
- `DICT_PATH_REL` — currently `public/automation-dict.json`
- `SCAN_ROOT_REL` — currently `src`

These are kept as constants rather than flags because they should rarely change and shouldn't be argued about per-invocation.
