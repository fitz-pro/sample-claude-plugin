# code-review

Multi-agent code review of a Bitbucket Cloud pull request.

## Usage

```
/code-review <PR-NUMBER>
/code-review <PR-NUMBER> --comment
```

- `<PR-NUMBER>` is the Bitbucket PR ID. The workspace and repo slug are auto-detected from `git remote get-url origin`, so run the command from inside a checkout of the repo the PR targets.
- **A summary comment is always posted to the PR**, listing what was reviewed (source commit, files, checks performed) and the result. This is the audit trail showing Claude looked at the PR.
- `--comment` additionally posts **inline per-issue comments** when issues are found. Each inline comment begins with a `Reviewing <path>:<lines>` header and quotes the offending code snippet before the explanation, so the comment stands on its own.
- Without `--comment`, you still get the summary comment plus a terminal listing of issues; nothing is posted inline.

## Requirements

- `$BITBUCKET_TOKEN` exported in the environment, set to a full `username:app_password` string (Bitbucket Cloud app password format). Required scopes: `Pull requests: Read`, `Repositories: Read`, plus `Pull requests: Write` if you plan to use `--comment`. Create one at https://bitbucket.org/account/settings/app-passwords/.
- `curl` available on `PATH` (bundled with Windows 10+ and macOS).
- The current working directory must be a git checkout whose `origin` points at `bitbucket.org`.

### Setting `BITBUCKET_TOKEN`

The value is **your Bitbucket username** (find it at https://bitbucket.org/account/settings/ under "Username") joined by a colon to the app password — e.g. `fitzgerald:ATBBxxxxxxxxxxxxxxxxxxxx`. Bitbucket only shows the app password once at creation time; copy it immediately.

#### Windows

Run once in any PowerShell window, then close and reopen all terminals:

```powershell
[Environment]::SetEnvironmentVariable("BITBUCKET_TOKEN", "yourusername:ATBB...", "User")
```

Or via Settings → search "environment variables" → **Edit environment variables for your account** → add `BITBUCKET_TOKEN` under User variables.

Verify in a fresh shell: `$env:BITBUCKET_TOKEN`.

#### macOS / Linux

Add to your shell rc file — `~/.zshrc` for zsh (macOS default since Catalina), `~/.bashrc` for bash:

```bash
export BITBUCKET_TOKEN="yourusername:ATBB..."
```

Reload with `source ~/.zshrc` (or open a new terminal). Verify: `echo $BITBUCKET_TOKEN`.

For better hygiene on macOS, store the password in Keychain and hydrate the env var on demand:

```bash
# one-time, stores in login keychain
security add-generic-password -s "bitbucket-app-password" -a "yourusername" -w "ATBB..."

# in ~/.zshrc — pulls at shell start
export BITBUCKET_TOKEN="yourusername:$(security find-generic-password -s 'bitbucket-app-password' -a 'yourusername' -w)"
```

#### Sanity check

From any git checkout pointing at a Bitbucket repo:

```bash
curl -u "$BITBUCKET_TOKEN" "https://api.bitbucket.org/2.0/repositories/<workspace>/<repo>"
```

JSON response with repo metadata → ready. `{"type":"error",...}` → wrong username, wrong password, or missing scopes.

## How it works

The command orchestrates several subagents:

1. **Triage (haiku)** — skip closed, draft, or already-reviewed PRs.
2. **CLAUDE.md harvester (haiku)** — collects every relevant CLAUDE.md path.
3. **Summary (sonnet)** — reads the diff and produces a change summary.
4. **Four reviewers in parallel** — two CLAUDE.md compliance (sonnet), one bug/logic (opus), one security (opus). Each walks an explicit sub-category checklist so coverage is consistent run-to-run.
5. **Validation pass** — every flagged issue is re-checked by an independent subagent before it can become a comment.
6. **Inline comments (optional)** — only with `--comment`; uses Bitbucket inline-comment API.
7. **Summary comment (always last)** — status table posted to the PR with one row per check (CLAUDE.md compliance, bug/logic, security), the sub-categories actually applied, and a result cell per row.

The summary comment uses a status table with explicit sub-categories per check, so reviewers can confirm coverage without re-reading the diff. Posting order is inline-first, summary-last — the summary's "see inline" cells point upward to comments that already exist above it.

### Sub-category coverage

| Check | Sub-categories walked |
|---|---|
| CLAUDE.md compliance | stack & tooling, architecture & file layout, naming, type safety, test conventions, forbidden artifacts (`console.log`, `debugger`, `.only`), accessibility (when applicable), domain / project-specific patterns |
| Bug / logic errors | syntax, type errors, unreachable code, missing returns, off-by-one / boundary |
| Security | secrets / credentials in source, XSS / unsafe HTML, unvalidated input, PII in logs |

Sub-categories that don't apply to a given diff (e.g., a11y on a non-UI PR) are omitted from the table for that run.

The reviewers are tuned for high-signal output. Style nits, lint findings, and "potential issues that depend on inputs" are discarded.

## Notes

- Bitbucket does not support GitHub-style committable suggestion blocks. Code-fix suggestions are rendered as plain fenced code blocks and must be applied manually.
- Code links in comments use the Bitbucket format `https://bitbucket.org/<workspace>/<repo>/src/<sha>/<path>#lines-<start>:<end>`.
- Bitbucket Server / Data Center is not supported — only Bitbucket Cloud (`api.bitbucket.org/2.0`).
