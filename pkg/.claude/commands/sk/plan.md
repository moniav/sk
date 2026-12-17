---
description: "Complete the PLAN phase for a task: analyze, break it into subtasks, define acceptance criteria. Use when a task exists and needs planning before implementation, or the user asks to plan a task."
argument-hint: "[TASK-N (optional — defaults to .current)]"
---

# Plan Task

Complete the [PLAN] phase for a task, taking it from `backlog`/`planning` to `ready`.

**Arguments:** `$ARGUMENTS`
If they already answer a question this command would ask, use them and skip that question. If empty, use the defaults below and ask only for what cannot be inferred.

Copy the steps below into your todo list before starting. A step you decide not to do stays on the list as "skip: <reason>".

**Rules (hold through every step):**
- **Make no source edits during PLAN. Stay read-only until the user approves the direction.** If the session supports plan mode, use it for this phase: the harness then enforces read-only and provides the approval gate natively.
- Do not exit PLAN with an unanswered open question, an unconfirmed assumption, or a known decision left implicit.

## Step 1: Read Context

**Read first:**
1. `docs/system/project-context.md` — Dense project summary (if it exists)
2. `docs/conventions/code-style.md` — To reference in subtasks
3. `docs/conventions/file-structure.md` — To identify correct file locations
4. `docs/system/tech-stack.md` — Available tools and frameworks
5. `docs/system/database-schema.md` — Current data model
6. `docs/architecture/README.md` — System design constraints

**Skip files that are empty or contain only template placeholders.** Don't waste context on unfilled templates.

## Step 2: Identify the Task

Ask the user which task to plan, or:
- List tasks with status `backlog` or `planning` from `docs/tasks/README.md`
- Scan `docs/tasks/TASK-*.md` files and read their YAML frontmatter to find tasks with `phase: plan`

## Step 3: Deep Codebase Analysis

Work through 3a to 3d for this task. The analysis is done when you can name, as real paths: every file that will change, the existing feature whose pattern you will follow, and the tests that cover the area (or `none`).

### 3a. Map the Feature Area

**Past work first.** Grep `areas:` and `title:` across `docs/tasks/` (including `docs/tasks/examples/`) for the modules and terms this task touches. Read the header and *What* of each match, then read the two or three closest finished ones (`status: done`) in full: their plan, Dev Notes and Progress Log. Cite each one you use in **Technical Decisions** (`TASK-N: what it settled or what went wrong`). A past task's claim about the code (a path, a table, a helper) is checked against the code before it is used; where they disagree, the code wins and the conflict goes into Assumptions. No match: say `Past work: none found`.

```
- Grep for related terms in the codebase
- Find existing similar patterns/features
- Identify all files that will need changes
- Note any shared utilities or components that could be reused
```

### 3b. Understand Current State
```
- Read the current implementation of related features
- Check the database schema for relevant tables
- Review API endpoints that interact with this area
- Examine test coverage in this area
```

### 3b². Targeted Research (only if needed)

If the task involves a library, API, or pattern that's unfamiliar or absent from the
codebase, offer targeted research before committing to an approach — follow
`${CLAUDE_PLUGIN_ROOT}/.claude/skills/research/SKILL.md` (Quick tier; check `docs/research/` for prior
findings first). Record what changed the plan in **Technical Decisions**, with sources.

### 3c. Identify Technical Approach
```
- What patterns does the codebase already use for similar features?
- What libraries/tools are already available?
- Are there architectural constraints (check docs/decisions/)?
- What's the simplest approach that meets the acceptance criteria?
```

### 3d. Surface Assumptions and Ambiguity

Before proceeding to the plan, explicitly list what you're assuming and flag what's unclear:

1. **List assumptions** — Write down everything you believe to be true but haven't verified
2. **Flag ambiguity** — Identify requirements that could be interpreted multiple ways
3. **Present interpretations** — For each ambiguity, state the possible interpretations and your recommendation
4. **Confirm with user**, following `${CLAUDE_PLUGIN_ROOT}/.claude/skills/interviewing/SKILL.md`: look up every assumption that is a fact (read the code or the docs) and mark it Confirmed yourself; put only the real decisions to the user, in rounds, each with your recommended answer. Do not exit PLAN while any row's Status is still Assumed or Ambiguous

```markdown
### Assumptions & Clarifications

| # | Assumption / Ambiguity | Status | Resolution |
|---|----------------------|--------|------------|
| 1 | Email uniqueness is enforced at DB level | Verified -- unique constraint on users.email | -- |
| 2 | "Handle errors" means validation errors only | Ambiguous -- could include auth errors | Ask user |
| 3 | No rate limiting needed for this endpoint | Assumed -- not in AC | Confirm |
```

## Step 4: Complete the PLAN Section

Update the task file with:

### Acceptance Criteria Refinement
Ensure each criterion is:
- **Testable**: Has a clear yes/no verification method
- **Specific**: References exact behavior, not vague quality
- **Independent**: Can be verified without other criteria
- **Valuable**: Failing this criterion means the task isn't done

Bad: "The feature works well"
Good: "POST `/api/users` returns `201` with `{id, email, name}` — no password hash in response"

### Affected Areas Table
Fill with **exact paths** verified by scanning the codebase:

```markdown
| Area | Change Type | Files |
|------|-----------|-------|
| Database | New table | `path/to/schema`, `migrations/NNN_desc.sql` |
| API | New endpoint | `path/to/routes` |
| Service | New service | `path/to/services` |
| UI | New component | `path/to/components` |
| Tests | New tests | `tests/path/to/test_file` |
| Docs | Update | `docs/system/database-schema.md` |
```

### Subtask Breakdown
Apply the S complexity rule. For each subtask:
1. Tag it: `[DEV]`, `[TEST]`, or `[DOCS]`
2. Include the exact file path
3. Describe what to implement (not just "build the thing")
4. Order by dependency (top-to-bottom execution)

### Edge cases for a UI or flow task

If the task adds or changes a user-facing flow, read `${CLAUDE_PLUGIN_ROOT}/.claude/skills/flow-design/SKILL.md` and run its attack table over the flow's steps (and the worst-case data list it points to). Each decided behaviour becomes an acceptance criterion; each undecided one goes into Open Questions with a recommended answer.

### Implied inputs for any other task

For a task with no user-facing flow, list up to five inputs or failure modes the requirement implies but no criterion names: an empty or missing value, the largest allowed value, a duplicate, a dependency that fails or times out, a concurrent call. Each one becomes an acceptance criterion with a `[TEST]` subtask, or an Open Question with a recommended answer. Implementers all ship the same crash on an input the spec implied and never named (adapted from [obra/superpowers](https://github.com/obra/superpowers), MIT).

### Resolve Open Questions
- List every uncertainty
- Research each one (check codebase, docs, conventions)
- Record the answer in the Open Questions table (columns: question, recommended answer, status Open / Verified / Decided, answer) and the assumptions in Phase Analysis > Assumptions & Clarifications
- **No unresolved questions at PLAN exit gate**

### Write Phase Analysis
Record scan results and technical decisions in the task's "Phase Analysis" section:
- **Codebase Scan Results**: Patterns found, affected files, reusable utilities
- **Technical Decisions**: Approach chosen and why

## Step 5: Adversarial Self-Review (high-stakes plans)

Before validating, attack your own plan. The read-only rule at the top still applies.

For high-stakes work — architecture, backend, data-model, migration, or multi-file changes — dispatch the **plan-reviewer** agent (`sk:plan-reviewer` when SK is installed as a plugin), or run the pass yourself. For architecturally significant or epic-level plans, also dispatch the **architecture-reviewer** agent to pressure-test the design (boundaries, coupling, data flow, scalability) before DEV. Check the plan against four failure classes:

1. **Hard-to-reverse decisions made implicitly (or not at all)** — wire format, public IDs, data-model shape, auth, ownership. These are expensive to undo once data or callers depend on them. Surface each one explicitly instead of letting it leak in during DEV.
2. **Steps not anchored in real files or symbols** — every subtask must name actual files/functions verified in the codebase, not invented ones.
3. **A menu of options where the plan should commit to one** — pick a direction and justify it; don't defer the decision into DEV.
4. **Obvious missing decisions** — error handling, edge cases, rollout/migration order.

**Only if you dispatched a reviewer agent** (skip this block otherwise, and note `self-reviewed` in Phase Analysis): its findings are advice you arbitrate, over at most 3 rounds.

1. Give every finding a disposition in Phase Analysis: **accepted** (with the plan change) or **rejected** (with the reason and evidence). Accepting every finding defeats the review as surely as ignoring them all.
2. When an accepted finding replaces a decision, change every subtask and criterion that still states the old one.
3. Dispatch the same reviewer again with the revised plan, its findings and your dispositions. Stop at PASS.
4. Still FAIL after round 3: each open finding goes into Open Questions with the reviewer's position and yours. Never record a FAIL as a pass.

A PASS covers the plan as reviewed: if a subtask, decision or criterion changes afterwards, dispatch the reviewer again before the exit gate.

**Only if the user asked for another AI or model family to review the plan** (Codex, Gemini): follow `${CLAUDE_PLUGIN_ROOT}/.claude/skills/guest-seat/SKILL.md`; the runner is `node "${CLAUDE_PLUGIN_ROOT}/guest.mjs"`. The brief asks for a review of the task file against the code. Each finding gets a disposition like a reviewer agent's, labelled with the guest's tool and model.

Route every unresolved judgment call into the Open Questions table **with a recommended answer** — never silently assume. Do not exit PLAN with a known decision left implicit.

For each hard-to-reverse decision, apply the three-gate ADR test in `${CLAUDE_PLUGIN_ROOT}/.claude/skills/architecture-design/SKILL.md` (section 5): when all three hold, write the ADR now and link it from Technical Decisions; otherwise the decision stays in the task file.

Done when each of the four failure classes has a written finding or `none found`; and, if a reviewer agent was dispatched, its last verdict is quoted with the round it came from, every finding has a disposition, and the plan has not changed since that verdict.

## Step 6: Validate Plan

Run the PLAN exit gate checklist:

```markdown
- [ ] Problem statement in the task file says what changes and why
- [ ] Every acceptance criterion is testable (yes/no answer possible)
- [ ] Every subtask is S complexity (single concern, 1-2 files)
- [ ] Every subtask has an exact file path (existing paths confirmed with Glob, new files marked new)
- [ ] No subtask depends on one listed after it
- [ ] Open Questions table has an answer in every row
- [ ] Affected Areas table has a Docs row naming each doc to update, or `none`
- [ ] Technical Decisions names the existing file or pattern the approach follows, and the past tasks used (or `Past work: none found`)
- [ ] Approach is the simplest that satisfies acceptance criteria: every subtask traces to a criterion (no speculative features)
- [ ] Adversarial self-review done: each of the four failure classes has a written finding or `none found`, every hard-to-reverse decision is listed in Technical Decisions or Open Questions (and, only if a reviewer agent was dispatched, its last verdict is on the plan as it now stands)
```

State the count (`PLAN gate: N/10`). Do not go to Step 7 with a box unchecked: fix it, or stop and tell the user which box and why.

## Step 7: Update Status

1. Update YAML frontmatter: set `phase: dev`, `status: ready`, `complexity`, `delivers` (the PRD FR ids, if any), `areas` (the modules or directories from the Affected Areas table), update `updated` date
2. Update `docs/tasks/README.md` — move from Planning to "ready for dev"
3. Write `docs/tasks/.current` pointing at this task (`phase: dev`, `subtask: 0/{total}` — format in `docs/tasks/README.md`) so `/sk:resume` sees the freshly planned work
4. Add entry to task's Progress Log:

```markdown
| Date | Phase | Note |
|------|-------|------|
| YYYY-MM-DD | PLAN | Plan complete — N subtasks, complexity M. Ready for dev. |
```

## Step 8: Present to User

Show:
- Acceptance criteria (final)
- Subtask list with complexity ratings
- Key technical decisions made during planning
- Assumptions confirmed with user
- Alternatives considered and rejected
- Any risks identified

Ask: **"Plan is complete. Ready to start DEV? I'll execute subtasks top-to-bottom."**

**Reply:** the final acceptance criteria, the ordered subtask list with file paths, key technical decisions and rejected alternatives, assumptions the user confirmed, risks, the gate count, and the question whether to start DEV.
