---
allowed-tools: Bash(curl:*), Bash(git remote:*), Bash(git rev-parse:*), Bash(git config:*), Bash(jq:*)
description: Code review a Bitbucket pull request
---

Provide a code review for the given Bitbucket pull request.

**Agent assumptions (applies to all agents and subagents):**
- All tools are functional and will work without error. Do not test tools or make exploratory calls. Make sure this is clear to every subagent that is launched.
- Only call a tool if it is required to complete the task. Every tool call should have a clear purpose.

To do this, follow these steps precisely:

0. Determine the Bitbucket `workspace` and `repo` slug from the current git remote, and confirm credentials are available:

   ```bash
   git remote get-url origin
   ```

   Parse the output. Both forms must be supported:
   - `https://bitbucket.org/<workspace>/<repo>.git`
   - `git@bitbucket.org:<workspace>/<repo>.git`

   Strip any trailing `.git`. Confirm `$BITBUCKET_TOKEN` is set in the environment. If it is not, stop and tell the user to export it (see the repo `CLAUDE.md` for setup instructions). `$BITBUCKET_TOKEN` must hold a full `username:app_password` string (Bitbucket Cloud app password form). Pass it to curl as `curl -u "$BITBUCKET_TOKEN"` for every Bitbucket API call below — do NOT prefix with a colon.

   The Bitbucket Cloud REST API base is `https://api.bitbucket.org/2.0`. The PR endpoint is `/repositories/{workspace}/{repo}/pullrequests/{id}`.

1. Launch a haiku agent to check if any of the following are true:
   - The pull request is closed (state is not `OPEN`)
   - The pull request is a draft (`draft: true` on the PR object)
   - The pull request does not need code review (e.g. automated PR, trivial change that is obviously correct)
   - Claude has already commented on this PR (fetch comments via `GET /repositories/{workspace}/{repo}/pullrequests/{id}/comments?pagelen=100` and look for any comment whose `user.display_name` or `user.nickname` matches "claude")

   If any condition is true, stop and do not proceed.

Note: Still review Claude generated PR's.

2. Launch a haiku agent to return a list of file paths (not their contents) for all relevant CLAUDE.md files including:
   - The root CLAUDE.md file, if it exists
   - Any CLAUDE.md files in directories containing files modified by the pull request

3. Launch a sonnet agent to view the pull request and return a summary of the changes. Fetch the diff via `GET /repositories/{workspace}/{repo}/pullrequests/{id}/diff` and the PR metadata (title, description, source/destination branches, source commit hash) via `GET /repositories/{workspace}/{repo}/pullrequests/{id}`.

4. Launch 4 agents in parallel to independently review the changes. Each agent walks an explicit sub-category checklist scoped to its concern. Each returned issue must include:
   - A description of the issue
   - A `category` tag — one of: `CLAUDE.md adherence`, `bug`, `security`
   - A `subcategory` tag — must be one of the sub-categories listed under that agent below (or `other` for CLAUDE.md violations that don't fit a bucket but clearly break a quoted rule)
   - The applicable file path and line number(s)
   - For CLAUDE.md violations: the exact quoted rule and the path to the CLAUDE.md file containing it

   Track each agent's coverage: when an agent finishes, it must also return the list of sub-categories it actually applied (i.e., which were relevant given the files in the diff). This list feeds the status table in step 10.

   **Agents 1 + 2: CLAUDE.md compliance sonnet agents (parallel)**

   Audit changes for CLAUDE.md compliance. When evaluating compliance for a file, only consider CLAUDE.md files that share a file path with the file or its parents.

   Each compliance agent walks this 8-bucket checklist against the applicable CLAUDE.md content:
   1. **Stack & tooling rules** — required/forbidden libraries, frameworks, test runners, package managers
   2. **Architecture & file layout** — file placement, allowed import directions, where components/hooks/utilities live
   3. **Naming conventions** — file, component, hook, export, variable naming patterns
   4. **Type safety rules** — `any` bans, cast restrictions (`as unknown as X`), explicit return-type requirements
   5. **Test conventions** — test file location, mocking patterns, `.only`/`.skip` bans, coverage rules
   6. **Forbidden artifacts** — `console.log`, `debugger`, commented-out code, stray TODOs without ticket references
   7. **Accessibility rules** — only if the target CLAUDE.md prescribes a11y (semantic HTML, labels, keyboard nav)
   8. **Domain / project-specific patterns** — Jira ticket prefix, component category structure, env-var naming, project-specific terminology

   Agents 1 and 2 run the same checklist independently — disagreement between them in step 5 helps surface false positives. Rules that clearly violate the CLAUDE.md but don't fit any of the 8 buckets are still flagged with `subcategory: other`. Skip buckets that don't apply to the diff (e.g., a11y rules when no UI code is touched) — report them as "not applicable" rather than "passed."

   **Agent 3: Opus bug / logic agent (diff-only)**

   Scan for obvious bugs. Focus only on the diff itself without reading extra context. Flag only significant bugs; ignore nitpicks. Sub-categories to walk through:
   - **Syntax errors** — code that will fail to parse
   - **Type errors** — clear type mismatches, missing imports, unresolved references
   - **Unreachable code** — dead branches, code after unconditional return/throw
   - **Missing returns** — non-void functions with a control path that returns nothing
   - **Off-by-one / boundary errors** — clear loop or index miscounts

   **Agent 4: Opus security agent (scoped to changed code)**

   Look for security problems in the introduced code only. Sub-categories to walk through:
   - **Secrets / credentials** — hardcoded API keys, passwords, tokens, private URLs in source
   - **XSS / unsafe HTML** — `dangerouslySetInnerHTML`, raw `innerHTML`, unsanitized markdown rendering
   - **Unvalidated input** — user input flowing into queries, fetch URLs, file paths, eval/dynamic require
   - **PII in logs** — emails, names, IDs, tokens being logged to console or telemetry

   **CRITICAL: We only want HIGH SIGNAL issues.** Flag issues where:
   - The code will fail to compile or parse (syntax errors, type errors, missing imports, unresolved references)
   - The code will definitely produce wrong results regardless of inputs (clear logic errors)
   - Clear, unambiguous CLAUDE.md violations where you can quote the exact rule being broken
   - A concrete security exposure (not a theoretical one)

   Do NOT flag:
   - Code style or quality concerns
   - Potential issues that depend on specific inputs or state
   - Subjective suggestions or improvements

   If you are not certain an issue is real, do not flag it. False positives erode trust and waste reviewer time.

   In addition to the above, each subagent should be told the PR title and description. This will help provide context regarding the author's intent.

5. For each issue found in the previous step by agents 3 and 4, launch parallel subagents to validate the issue. These subagents should get the PR title and description along with a description of the issue. The agent's job is to review the issue to validate that the stated issue is truly an issue with high confidence. For example, if an issue such as "variable is not defined" was flagged, the subagent's job would be to validate that is actually true in the code. Another example would be CLAUDE.md issues. The agent should validate that the CLAUDE.md rule that was violated is scoped for this file and is actually violated. Use Opus subagents for bugs and logic issues, and sonnet agents for CLAUDE.md violations.

6. Filter out any issues that were not validated in step 5. This step will give us our list of high signal issues for our review.

7. Output a summary of the review findings to the **terminal** (do NOT post anything to the PR yet — posting happens in steps 9 and 10):
   - If issues were found, list each issue with a brief description, grouped by category (CLAUDE.md adherence / bug / security) and sub-category.
   - If no issues were found, state: "No issues found. Checked CLAUDE.md compliance (8 categories), bugs/logic, and security."

   After the terminal output:
   - If `--comment` was NOT provided, skip step 8 and step 9 and go straight to step 10 (post summary).
   - If `--comment` was provided and NO issues were found, skip step 8 and step 9 and go straight to step 10.
   - If `--comment` was provided and issues were found, continue to step 8.

8. Create a list of all comments that you plan on leaving. This is only for you to make sure you are comfortable with the comments. Do not post this list anywhere.

9. Post inline comments for each issue using the Bitbucket inline comment API. For each comment, POST to `/repositories/{workspace}/{repo}/pullrequests/{id}/comments` with this payload shape:

   ```json
   {
     "content": { "raw": "<markdown body — see required structure below>" },
     "inline": { "path": "<file path relative to repo root>", "to": <line number on the destination side> }
   }
   ```

   The `inline.to` field is the line number on the PR's destination (added) side. Use the `from` field instead if you are commenting on a removed/context line.

   **Required structure for the comment body** — every inline comment must lead with a header line that names exactly what is being reviewed, then quote the offending code, then explain the issue:

   ```markdown
   **Reviewing** `<path>:<start>-<end>` — <issue type: bug | logic | security | CLAUDE.md violation>

   ```<language>
   <1–3 lines of the actual code being flagged, copied verbatim from the diff>
   ```

   <Issue description in 1–3 sentences. For CLAUDE.md violations, quote the exact rule and link to the CLAUDE.md file.>

   **Suggested fix:** <fix description, or a fenced code block if it is short and self-contained>
   ```

   The header line and code snippet are non-negotiable — they make the comment self-contained even when Bitbucket's inline context collapses on mobile or in email notifications.

   Example curl invocation:

   ```bash
   curl -X POST -u "$BITBUCKET_TOKEN" \
     -H "Content-Type: application/json" \
     -d @comment.json \
     "https://api.bitbucket.org/2.0/repositories/{workspace}/{repo}/pullrequests/{id}/comments"
   ```

   For each comment:
   - Include the **Reviewing** header line and code snippet as shown above
   - For small, self-contained fixes, include a fenced code block showing the proposed code (Bitbucket does not support GitHub-style committable suggestion blocks — the reviewer must apply the fix manually)
   - For larger fixes (6+ lines, structural changes, or changes spanning multiple locations), describe the issue and suggested fix without a code block
   - Never include a code-block "fix" UNLESS the proposed code fully resolves the issue. If follow-up steps are required, describe them in prose instead.

   **IMPORTANT: Only post ONE comment per unique issue. Do not post duplicate comments.**

10. **Always** post the summary comment to the PR last (after any inline comments from step 9). This is the audit trail showing Claude reviewed the PR, what was checked, and what was found. The summary uses a status table so reviewers can see coverage per sub-category at a glance.

    Build the body using data gathered earlier:
    - Source commit short sha (first 7 chars of the commit hash from the PR metadata in step 3)
    - The list of files touched by the PR (collected from the diff in step 3)
    - For each of the three checks, the sub-categories the agents actually applied (from the coverage list each agent returned in step 4 — skip sub-categories that were "not applicable")
    - For each check, a result cell:
      - All-pass: `✅ 0 issues`
      - Issues found AND `--comment` was provided: `❌ N issues (see inline)` — these reference the inline comments posted in step 9, which appear above the summary in the PR thread
      - Issues found AND `--comment` was NOT provided: `❌ N issues (re-run with \`--comment\` to post inline)`

    Body template:

    ```markdown
    ## Code review

    **Source commit:** `<short-sha>`

    **Files reviewed (N):**
    - <path>
    - ...

    **Checks performed:**

    | Check | Sub-categories | Result |
    |---|---|---|
    | CLAUDE.md compliance | stack, architecture, naming, type safety, test conventions, forbidden artifacts, a11y, domain | <result cell> |
    | Bug / logic errors | syntax, type errors, unreachable code, missing returns, off-by-one | <result cell> |
    | Security | secrets, XSS, unvalidated input, PII in logs | <result cell> |

    **Result:** <overall verdict — "No issues found." or "N issues found across <list of checks>.">
    ```

    The sub-categories cell should list only the buckets the agent actually applied. Buckets reported as "not applicable" by the agent (e.g., `a11y` on a non-UI PR, `secrets` on a docs-only PR) must be omitted from the cell — the table reflects actual coverage, not the full menu.

    Post it with:

    ```bash
    curl -X POST -u "$BITBUCKET_TOKEN" \
      -H "Content-Type: application/json" \
      -d @summary.json \
      "https://api.bitbucket.org/2.0/repositories/{workspace}/{repo}/pullrequests/{id}/comments"
    ```

    Where `summary.json` contains `{"content":{"raw":"<the markdown above, escaped>"}}`.

Use this list when evaluating issues in Steps 4 and 5 (these are false positives, do NOT flag):

- Pre-existing issues
- Something that appears to be a bug but is actually correct
- Pedantic nitpicks that a senior engineer would not flag
- Issues that a linter will catch (do not run the linter to verify)
- General code quality concerns (e.g., lack of test coverage, general security issues) unless explicitly required in CLAUDE.md
- Issues mentioned in CLAUDE.md but explicitly silenced in the code (e.g., via a lint ignore comment)

Notes:

- Use `curl` with `$BITBUCKET_TOKEN` to interact with the Bitbucket Cloud REST API v2.0. Do not use web fetch.
- Create a todo list before starting.
- You must cite and link each issue in inline comments (e.g., if referring to a CLAUDE.md, include a link to it).
- The summary comment in **step 10 is always posted last** — it is the audit trail showing Claude reviewed the PR. Posting order is intentional: inline comments (step 9) go up first so the summary's "see inline" cells reference comments that already exist above it in the PR thread. The `--comment` flag only gates the inline issue comments in step 9; step 10 runs on every invocation.
- When linking to code in inline comments, follow the following format precisely, otherwise the Markdown preview won't render correctly: `https://bitbucket.org/lmreborn/sirius_fe_tnlm/src/c21d3c10bc8e898b7ac1a2d745bdc9bc4e423afe/package.json#lines-10:15`
  - Requires full git sha
  - You must provide the full sha. Commands like `https://bitbucket.org/{workspace}/{repo}/src/$(git rev-parse HEAD)/foo/bar` will not work, since your comment will be directly rendered in Markdown.
  - Workspace and repo slug must match the repo you're code reviewing
  - `#lines-` (not `#L`) is the Bitbucket anchor format
  - Line range format is `lines-<start>:<end>` (colon-separated, not hyphen)
  - Provide at least 1 line of context before and after, centered on the line you are commenting about (eg. if you are commenting about lines 5-6, you should link to `lines-4:7`)
