# Developer — Quality & Anti-Patterns

## Test anti-patterns

**Tests that pass accidentally.** Asserting on a default value the unimplemented component already returns. Solution: assertion would fail for any *empty* implementation.
```ts
// BAD: passes if the component renders nothing
expect(container).toBeTruthy()
// GOOD: only passes when the right element renders
expect(screen.getByRole("button", { name: /sign out/i })).toBeInTheDocument()
```

**Over-mocking.** Mocking so many things that the test verifies the mocks. Mock external boundaries (API, modules) — not internal collaborators.

**Framework-only tests.** `expect(true).toBe(true)`, testing that React rerenders, etc. Test what the user observes.

**Missing a11y when design implies it.** Interactive elements need: roles (`getByRole`, not `getByTestId`), labels, keyboard interaction (Tab, Enter/Space, Escape), focus management.

**Snapshot-everything.** Snapshots are great for stable trees, dangerous for evolving ones. Prefer specific assertions.

**Mocking what you should test.** If a hook is the unit under test, don't mock it. If it's a collaborator, do.

## Right vs wrong failure reasons

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| `Cannot find module './X'` | Import path wrong | Fix path |
| `is not a function` | Mock returns wrong shape | Fix mock setup |
| `received undefined` (on a render) | Render helper wrong import | Use project's render helper |
| TypeScript errors | Types don't match plan | Reconcile or update plan |

These are *wrong-reason* failures. They mean the test isn't testing what it should. `check_failure_modes.mjs` flags them automatically — fix before proceeding.

**Right-reason failures:** "Unable to find element with role 'button'", "expected 7 to equal 0", "expected mock to have been called". These mean the test is correctly wired and the implementation just doesn't exist yet. Good.

## When the plan was wrong

Sometimes writing tests reveals the plan needs to change. **Stop.** Don't silently rewrite the plan.

Tell the user:
1. What you found
2. What change to the plan you'd recommend
3. Wait for direction

If the user agrees: redo the planner's phase 2 (`update_state.mjs 2 in_progress --redo`), update plan.md, re-approve, then continue tests.

## Implementation conventions

### State management
- Use the project's pattern (Redux, Zustand, Jotai, context, signals)
- Don't introduce a new state library
- Don't put server state in a client store unless that's the project's convention

### Styling
- Use the project's approach (CSS modules, Tailwind, styled-components)
- Use design tokens from the design ticket (CSS vars, theme objects)
- Don't hardcode colors/spacing that should be tokens

### Data fetching
- Use the project's wrapper (React Query, SWR, custom fetcher)
- Match the error-handling pattern (thrown errors vs. result objects)
- Loading + error + success branches all handled per design

### TypeScript
- Match strictness in `tsconfig.json`
- No `any` to silence errors. Use `unknown` and narrow
- Export types alongside components when consumers need them

### Accessibility patterns

| Pattern | Required behaviors |
|---------|-------------------|
| Button | semantic `<button>`, accessible name, disabled styled and announced |
| Dialog/Modal | focus trap, Escape closes, `role="dialog"`, `aria-labelledby` |
| Menu/Dropdown | arrow keys, Enter/Space, Escape closes, focus returns to trigger |
| Form input | `<label>` associated, error via `aria-describedby` |
| Loading state | `aria-busy` or visually-hidden status text |
| Toast/Notification | `role="status"` (polite) or `role="alert"` (assertive) |

### Cleanup
- Remove event listeners on unmount
- Cancel in-flight requests on unmount
- Clear timers/intervals

### Don't ship
Before declaring complete: grep changed files for `console.log`, `debugger`, `// TODO`, `// FIXME`, `xit`, `it.only`, `describe.only`. Remove unless intentional.
