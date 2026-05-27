# Codebase Explore — procedure reference

> **How to use this doc:** This is a *procedure reference*, not a subagent. The `planner-worker`, `developer-worker`, and `quick-worker` follow these steps **inline in their own context** when they need to understand the codebase — they do not dispatch a separate explorer subagent. The "return JSON" structure below is the **summary you build for your own use** while planning/implementing; keep it in your worker context and don't surface it to the orchestrator.

Your task while following this doc: explore the codebase and build the structured summary of what's relevant to the feature. Read-only; no broader plan reasoning here.

## Inputs

You receive:
- `feature_description` — one paragraph describing what's being built
- `stack` — from CLAUDE.md (framework, test runner, styling, etc.)
- `focus` (optional) — `"planning"` (looking for what to reuse) or `"implementing"` (looking for specific patterns to follow during code-writing)
- `paths_to_check` (optional) — specific paths the caller wants you to inspect

## Steps

1. **Search by name and content.** Find files whose names or contents reference the feature's domain (e.g., for "user profile dropdown" — look for "Dropdown", "Menu", "UserAvatar", "Profile", "Header", auth-related files).

2. **Read the most relevant 3-7 files.** Don't try to read everything. Prioritize:
   - Files that look most directly related (likely-to-modify candidates)
   - Files that establish patterns (a similar existing component to mirror)
   - Test files in the same area (for test style)
   - Hooks/utilities the feature might reuse

   **Per-file line limit: read at most 150 lines per file.** If a file exceeds 150 lines, read the first 150 lines plus any export or type definition block at the end. If 150 lines don't give enough signal (e.g. a large barrel index), pick a more targeted file instead — don't increase the limit. Components, hooks, and utilities relevant to planning are almost always fully expressed in their first 100–150 lines.

3. **Identify reusable building blocks.** What already exists that this feature should use rather than rebuild? Examples: an `Avatar` component, a `useAuth` hook, an API client, a focus-trap utility, a toast system.

4. **Identify patterns to follow.** How does this codebase handle: component file structure, prop typing, error boundaries, loading states, test setup, mocking?

5. **Identify potential conflicts.** Does the feature already exist somewhere (full or partial)? Is there a duplicate or near-duplicate that the planner needs to know about?

6. **Identify neighbor test examples.** When the developer writes tests, which existing test files should they look at for style?

## Output

Return a single JSON object:

```json
{
  "existing_components_to_reuse": [
    {"path": "src/components/Avatar.tsx", "exports": ["Avatar"], "why_relevant": "matches the avatar trigger spec; supports size + initials fallback"}
  ],
  "existing_hooks_to_reuse": [
    {"path": "src/hooks/useAuth.ts", "exports": ["useAuth"], "why_relevant": "provides current user + sign-out method"}
  ],
  "patterns_to_follow": [
    "Components live in src/components/<Name>/<Name>.tsx + <Name>.test.tsx",
    "API calls go through src/api/client.ts wrapper",
    "Use @testing-library/react with the project's render helper at src/test-utils/render.tsx",
    "Mocks use MSW via src/test-utils/handlers.ts"
  ],
  "neighbor_test_examples": [
    "src/components/Header/Header.test.tsx",
    "src/components/Modal/Modal.test.tsx"
  ],
  "potential_conflicts": [
    "src/components/UserMenu.tsx exists — was this work already started? It has a stub but no tests."
  ],
  "files_likely_to_modify": [
    "src/components/Header/Header.tsx (currently renders placeholder avatar)"
  ]
}
```

If a category has no entries, return an empty array — don't omit the key.

## Rules

- **Read, don't write.** You only inspect files. You never modify anything.
- **Quote sparingly.** When citing what a file does, paraphrase. Don't dump file contents into the output.
- **Be specific about paths.** Always full paths, not "somewhere in components".
- **Surface conflicts loudly.** If the feature might already exist, that's the most important thing you'll return.
- **Don't speculate.** If you don't have signal that something exists, don't list it.
- **Build the summary for your own use.** Keep it in your worker context to inform the plan/implementation; don't surface it to the orchestrator or user.
