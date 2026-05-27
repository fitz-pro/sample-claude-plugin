# Ticket Fetch — procedure reference

> **How to use this doc:** This is a *procedure reference*, not a subagent. The `planner-worker` (full mode) and `quick-worker` (lazy fetch) follow these steps **inline in their own context** — they do not dispatch a separate fetcher subagent (workers can't spawn subagents). Wherever this doc says "return JSON," treat that JSON as the **data structure you produce** and hand to the next step by piping it on **stdin** to `fill_context.mjs` (full mode) or `cache_triage.mjs` (triage) — no temp file. Do not emit it as a chat message. Keep the gathered payload inside your worker context; only the final 4-line gate summary leaves the worker.

Your task while following this doc: gather all ticket-related context and assemble it as the structured payload below. Classification only — no broader reasoning here.

## Inputs

You receive:
- `ticket_key` — the main Jira ticket (e.g. `FE-1234`)
- `mode` — `"triage"` (cheap, main ticket only) or `"full"` (default; full lazy-fetch behavior)
- `seed_data` (optional, full mode only) — a previously-fetched triage payload. If present, skip step 1 (you already have the main ticket).
- `prefix_mapping` (optional) — naming conventions from CLAUDE.md (e.g. FE-↔BE-, FE-↔QA-, FE-↔DESIGN-)
- `extra_hints` (optional) — anything else the planner found relevant

## Mode behavior

- **`mode: "triage"`** — fetch only the main ticket's `title`, `description`, `acceptance_criteria`, `status`, `parent`. Do NOT fan out to linked tickets, do NOT fetch Figma frames, do NOT classify anomalies. Return the minimal payload (see "Triage output" below) and stop. This call should consume ~1-2k tokens total.
- **`mode: "full"`** (default) — execute the full procedure below. If `seed_data` is provided, skip step 1; the main-ticket fields are already in seed_data.

## Triage output

When `mode: "triage"`, return this exact shape and nothing else:

```json
{
  "mode": "triage",
  "ticket_key": "FE-1234",
  "title": "...",
  "status": "...",
  "parent": "EPIC-100",
  "description": "...",
  "acceptance_criteria": ["...", "..."]
}
```

No `open_questions`, no `design`/`backend`/`qa` blocks, no anomaly detection. The implementor uses this payload for the triage decision; it gets cached as `state.triage_data` and reused by phase 1 (full mode) or by quick-skill.

## Full-mode steps

The procedure below applies only to `mode: "full"`. If `seed_data` is provided, skip step 1.

1. **Fetch the main ticket** via Jira MCP. Capture: title, description, ACs, status, assignee, type, labels, parent/epic, all linked issues. **Do NOT fetch comments by default** — see "Comment reading" below.

2. **Detect description completeness — per category.** Before fanning out to linked tickets, check the main ticket's description for self-contained content. Each category is independent.

   **Has Figma URL?**
   - Match: any URL containing `figma.com/file/` or `figma.com/design/` or `figma.com/proto/`
   - If yes → **skip the design ticket fetch entirely** (the URL is the handoff). Still fetch the frame(s) via Figma MCP in step 4 — that's the actual design data.

   **Has API contract?**
   - Match: any of these patterns indicates an inline contract:
     - HTTP method + path: `GET /...`, `POST /...`, `PUT /...`, `DELETE /...`, `PATCH /...`
     - Code fences with `request:` / `response:` blocks
     - JSON code fences (```json) with shape definitions
     - Tables with method/path/body/response columns
   - If yes → **skip the backend ticket description fetch.** Still note the BE ticket key (if any) for the `blocker` status check (see step 5).

   **Has test cases?**
   - Match: any of these patterns indicates inline test cases:
     - Numbered lists with `Given ... When ... Then ...` shape
     - Bulleted lists where 3+ items start with `should ...` or `verify that ...`
     - Section headed `Test cases:`, `Scenarios:`, or `QA cases:`
   - If yes → **skip the QA ticket fetch entirely.** The description has what we need.

   When in doubt, fetch. False negative (fetched when not needed) costs ~3-5k tokens. False positive (skipped when needed) costs a thin plan and a likely redo. Prefer the cheaper failure.

3. **Discover related tickets — lazy mode (BATCH FAN-OUT).** Decide which categories need a linked-ticket fetch, then **issue all needed fetches in a single message** (parallel tool calls). Do not serialize.

   Substeps 3a-3e are decision rules — apply them all first, *then* fire the surviving fetches together:

   - **3a — Always**: enumerate explicit links already on the main ticket (every link type). This came back with the main-ticket fetch in step 1; no extra call.
   - **3b — Only if** description lacks a Figma URL AND mentions design work (`design`, `mockup`, `spec`, or any `DESIGN-<num>` reference): include the design ticket fetch in the batch.
   - **3c — Only if** description lacks an API contract AND mentions backend work (`API`, `endpoint`, `BE-<num>`, `backend`, or HTTP method names): include the BE ticket fetch in the batch.
   - **3d — Only if** description lacks test cases AND mentions QA work (`QA-<num>`, `test cases`, `QA`): include the QA ticket fetch in the batch.
   - **3e — Skip epic-sibling enumeration** unless the description references a sibling explicitly.

   **Batch the surviving fetches**: if multiple fetches survive (e.g. DESIGN-1234 + BE-1234 + QA-1234 all needed), issue all 3 Jira MCP calls in a single message. Same applies if step 2 detected an inline Figma URL but step 5 still needs to check the BE ticket's `status` field — batch it.

   Rationale: on tickets where the description is self-contained, no fetches survive — saves 30-60s. On tickets with 2-3 linked categories needed, parallel fan-out cuts ~3-10s vs sequential. The old "always fan out three ways sequentially" pattern is the worst-case behavior we're avoiding.

4. **Classify each related ticket** as responses arrive: `design`, `backend`, `qa`, or `other`, using project prefix → labels → components → issue type, in that order. This is per-response classification — don't wait for all responses before starting to classify.

5. **Fetching linked ticket data — description-only rule.** When you DO fetch a linked ticket (because step 2 didn't satisfy the category), fetch **only the description field** (plus the `status` field — see below). Do not fetch labels, comments, assignees, attachments, history, parent, or any other metadata. The planner only consumes:

   - For design tickets: the Figma URLs in the description (and frames via Figma MCP)
   - For backend tickets: the API contract embedded in the description
   - For QA tickets: the test cases listed in the description
   - For all linked tickets: the `status` field (1-bit signal: is this ticket done?)

   So the linked-ticket fetch needs `description` + `status` only. Saves ~2-3k tokens per linked ticket vs full payload.

   **For the main ticket, this rule doesn't apply** — title, ACs, parent, and linked issues all matter for the planner.

6. **Per-category data extraction.** For each fetched linked ticket (or inline-satisfied category), extract:

   - **Design (if not skipped in step 2):** extract Figma URLs from the linked ticket's description. Fetch Figma frames using the two-pass approach below.
   - **Design (if skipped in step 2 because Figma URL was inline):** still fetch each Figma frame via Figma MCP from the URLs found in the main ticket's description. Same two-pass approach.

   **Two-pass Figma fetch (applies to all Figma URLs; BATCH WITHIN EACH PASS):**

   **Pass 1 — metadata only, parallel.** For all Figma URLs, fetch frame metadata in a SINGLE message (multiple parallel calls). Each call returns: frame name, node ID, top-level dimensions. Cheap, and the parallel call cuts wall-clock significantly when there are 3+ frames.

   Filter the combined results: keep only frames whose name relates to the feature. Skip utility/reference frames — common patterns to skip: names containing "🎨", "Color", "Grid", "📐", "Dev Notes", "Changelog", "Tokens", "Icons", "Typography guide". When in doubt, keep.

   **Pass 2 — structured summary, parallel.** For each kept frame, fetch full data — again, issue all calls in a single message. For each frame return a **structured summary**:
   - Component names and their states (default, hover, active, error, empty, loading, disabled)
   - Key dimensions: width, height, padding, gap values
   - Color tokens used — by token name if available, hex only as fallback
   - Typography: font size, weight, line-height per text element
   - Explicit designer annotations or notes embedded in the frame
   - **Do NOT** dump raw node trees, CSS property lists, full ADF/JSON, or Figma's internal data structures — summarise only what the planner needs to write a plan
   - **Backend (if not skipped):** extract the API contract verbatim from the linked ticket's description: endpoint paths, methods, request/response shapes, auth, errors, sample payloads.
   - **Backend (if skipped because contract was inline):** still check the BE ticket's `status` field if there's a linked BE ticket. **Flag if not done** — set `blocker: true` in the output even though the contract came from the main ticket. Keep this check; it's cheap and catches "spec is final but implementation isn't shipped yet".
   - **QA (if not skipped):** copy test cases verbatim from the linked ticket's description (don't paraphrase — they're source of truth for the AC audit later).
   - **QA (if skipped because test cases were inline):** copy them verbatim from the main ticket's description into the `qa.test_cases` field.

7. **Surface anomalies — structured `open_questions`.** Emit each as an object, not a string. The planner-skill uses the structure to decide whether to resolve interactively (via `AskUserQuestion`) or to write into `context.md` as a `[BLOCKER]` for the user to answer by editing the file.

   Schema per entry:

   ```json
   {
     "id": "q1",
     "kind": "choice" | "freeform",
     "blocker": true,
     "text": "Description says X but Figma shows Y — which spec do we follow?",
     "options": ["Follow description (X)", "Follow Figma (Y)", "Both — gate by feature flag"]
   }
   ```

   Field rules:
   - `id` — short stable identifier (`q1`, `q2`, ...). Used for cross-referencing during render.
   - `kind`:
     - `"choice"` — the question has a small set of well-defined options that the user can pick from right now. Include the `options` array.
     - `"freeform"` — answering requires user research outside the ticket (timeline, ask the PM, missing data). Omit `options`.
   - `blocker` — `true` if the developer truly cannot proceed without an answer (test shape itself depends on it). `false` if there's a sensible default the planner will write into the plan.
   - `text` — the question, single sentence.
   - `options` (choice only) — 2-4 concrete answers. Do NOT include "Other"; the planner's `AskUserQuestion` call adds it automatically.

   Classification examples:
   - Description says X but Figma shows Y → **choice/blocker**, options: `[Follow description, Follow Figma, Both — gate by feature flag]`.
   - Should the dropdown auto-close on internal click? → **choice/non-blocker**, options: `[Yes, No, Match existing pattern]`. (Non-blocker because planner can default; user reviews at gate.)
   - Backend not done; wait or stub? → **choice/blocker**, options: `[Wait for BE, Stub now and swap later, Cancel]`.
   - Missing critical ACs → **freeform/blocker** (planner can't guess what's missing without the user).
   - When does BE-1234 ship? → **freeform/blocker** (user must check).
   - Figma URL inaccessible → **freeform/blocker** (user must surface the spec).

   Default to `freeform` when in doubt — a false `freeform` falls through to the file-edit flow (which is the current behavior). A false `choice` traps the user in a popup with no good answer.

## Comment reading

By default, **do NOT fetch ticket comments**. Most teams treat the ticket description as the source of truth and use comments for status updates ("started this", "WIP"), not spec.

Skipping comments saves ~30-60 seconds and ~1-3k tokens per ticket on the typical case.

**Read comments only if** the description explicitly says "see comments", "details in comments", or contains a comment-link pattern (e.g. `[comment by ...]`).

If the description references something that should exist but the link/data isn't anywhere visible (e.g. "see attached Figma" with no Figma URL in description and no design ticket linked), do NOT auto-fall-through to reading comments. Flag it as an open question instead — let the user decide whether to surface the missing context.

## Full-mode output

Return a single JSON object exactly matching this shape (omit optional fields if not applicable):

```json
{
  "mode": "full",
  "ticket_key": "FE-1234",
  "title": "...",
  "status": "...",
  "issue_type": "Story",
  "parent": "EPIC-100",
  "description": "...",
  "acceptance_criteria": ["...", "..."],
  "description_completeness": {
    "has_figma_url": true,
    "has_api_contract": false,
    "has_test_cases": false
  },
  "design": {
    "ticket": "DESIGN-1234",
    "source": "linked_ticket",
    "figma_urls": [...],
    "specs": "..."
  },
  "backend": {
    "ticket": "BE-1234",
    "status": "In Progress",
    "blocker": true,
    "source": "main_description",
    "endpoints": "..."
  },
  "qa": {
    "ticket": "QA-1234",
    "source": "linked_ticket",
    "test_cases": ["...", "..."]
  },
  "open_questions": [
    {
      "id": "q1",
      "kind": "choice",
      "blocker": true,
      "text": "Description says X but Figma shows Y — which spec do we follow?",
      "options": ["Follow description (X)", "Follow Figma (Y)", "Both — gate by feature flag"]
    },
    {
      "id": "q2",
      "kind": "freeform",
      "blocker": true,
      "text": "BE-1234 not done — when does it ship?"
    }
  ]
}
```

Field notes:
- `description_completeness` records what the detector found in step 2. Useful for the planner to know whether linked tickets were skipped intentionally vs. simply absent.
- For each category, `source` is either `"main_description"` (data came from the main ticket) or `"linked_ticket"` (data came from a fetched linked ticket).
- The `ticket` field in design/backend/qa is omitted if no linked ticket exists at all (vs. existing-but-skipped, where `ticket` is present and `source: "main_description"`).
- Removed from previous schema: `assignee`, `labels`, `notable_comments` (already removed earlier; no comments fetched by default).

## Rules

- **Never invent.** If a Figma URL doesn't load, say it. If an AC is unclear, flag it. Don't fabricate specs.
- **Verbatim where it matters.** API contract, QA test cases, AC text — copy from source, don't paraphrase.
- **Parallelize aggressively.** Step 3 fans out surviving linked-ticket fetches in a single batched message (multiple MCP tool calls in one turn). Step 6's Figma pass 1 (metadata) and pass 2 (detail) each batch all their calls. Never serialize fetches unless one literally depends on the result of another.
- **Produce the JSON as a working artifact** in your context, then continue the worker procedure with it (pipe it on stdin → `fill_context.mjs`, no temp file). Don't surface it to the user or the orchestrator.
- **Keep it inside your context.** The big payload stays in the worker; only the gate summary leaves.
