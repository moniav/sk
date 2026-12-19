---
description: Finish feature work — review, commit, push, PR, update task board
argument-hint: "[TASK-N (optional, defaults to .current)] [codex | gemini: outside review loop]"
disable-model-invocation: true
---

# Finish — Ship Completed Work

Chain code review + commit + push + PR + task board update into one flow.

**Arguments:** `$ARGUMENTS`
If they already answer a question this command would ask, use them and skip that question. If empty, use the defaults below and ask only for what cannot be inferred.

Copy the steps below into your todo list before starting. A step you decide not to do stays on the list as "skip: <reason>".

**Use when:** Feature work is done (all tests pass, all ACs verified), ready to ship.
**Use `/sk:commit` instead when:** You just want the git part without review or task board updates.

## Step 1: Read Context

**Read first:**
1. `${CLAUDE_PLUGIN_ROOT}/.claude/skills/verification-before-completion/SKILL.md` — Evidence requirements
2. `docs/system/project-context.md` — Dense project summary (if it exists)
3. `docs/conventions/git-workflow.md` — Commit and PR conventions

**Skip files that are empty or contain only template placeholders.**

## Step 2: Identify What to Finish

If this isn't a git repository or has no commits yet, skip the git-based steps and note that in the output — don't error out.

1. Check current branch: `git branch --show-current`
2. Find the associated task file:
   - Search `docs/tasks/TASK-*.md` for tasks with `status: done` or `status: testing`
   - If no task file: this is XS/S work, skip task board steps
3. Verify readiness:
   - Every acceptance criterion in the task file has a recorded result in its Verification section
   - The project's test command, run now, reports zero failures (paste the command and its output)
   - If either fails: suggest the user run `/sk:test` first

## Step 3: Final Code Review

Apply the analysis in `${CLAUDE_PLUGIN_ROOT}/.claude/commands/sk/code-review.md` to the branch diff (read the file; it cannot be invoked as a command from here):

1. Determine the base branch: detect the default branch with `git symbolic-ref --short refs/remotes/origin/HEAD` (fall back to `main`, then `master`)
2. Get the diff: `git diff {base}...HEAD`
3. Read in full every file listed by `git diff --name-only {base}...HEAD`
4. Analyze across all 5 categories (correctness, conventions, performance, maintainability, testing)
5. Present each finding with its `file:line` and severity, then the tally line and verdict (APPROVE, REQUEST CHANGES or NEEDS DISCUSSION)

**If Critical issues found:** Fix them, re-run the tests, and return to Step 3. Do not commit while a Critical finding is open.
**If only Warnings/Suggestions:** Note them, proceed (user can decide to fix or defer).
**If APPROVE:** Continue.

While fixing findings, compare `git diff --shortstat {base}` with its size before the review: if the fixes have grown the change meaningfully, stop and ask the user before going on.

Optionally save review: ask **"Save review report to `docs/reviews/code/`?"**

**Outside review (optional).** Only if the user asked for another AI or model family to review the change (Codex, Gemini; in the arguments or the conversation): follow `${CLAUDE_PLUGIN_ROOT}/.claude/skills/guest-seat/SKILL.md`, the runner is `node "${CLAUDE_PLUGIN_ROOT}/guest.mjs"`, and run the loop in `${CLAUDE_PLUGIN_ROOT}/.claude/skills/guest-seat/references/review-loop.md` after your own review is settled. Commit nothing until the loop ends. An open blocker or `should` at the end goes to the user before Step 4, and the result goes in the PR's Notes.

## Step 4: Commit and Ship

Follow `${CLAUDE_PLUGIN_ROOT}/.claude/skills/git-commit-flow/SKILL.md` end-to-end: assess working tree →
stage → conventional commit → push (optional) → PR (optional).

Done when `git log -1 --oneline` shows the new commit and `git status --short` is empty, or every remaining entry is one you deliberately left out and can name.

## Step 5: Update Task Board

If a task file was identified in Step 2:

1. Update task YAML frontmatter: `phase: done`, `status: done`, update `updated` date, clear `claimed_by`/`claimed_at`
2. Update `docs/tasks/README.md`: move task to "Recently Completed"
3. Add final Progress Log entry:

```markdown
| YYYY-MM-DD | DONE | Shipped via {commit hash / PR #N} |
```

4. Delete `docs/tasks/.current` if it exists (work is shipped)
5. If task is part of an epic: update epic progress count. When that was the epic's last task, run the requirement coverage gate below for the epic, then set the epic `status: done`.
6. If the epic has `prd:` and every epic in that PRD's Delivery table is done: run the requirement coverage gate for the whole PRD, then the contract merge below, then set the PRD `status: delivered` and merge any glossary terms the PRD settled into `docs/system/glossary.md`. From now on `docs/flows/`, the feature docs' contracts and the glossary are the current truth; the PRD is the record of what was decided.

**Requirement coverage gate.** Before an epic is set done or a PRD delivered, build this table from the PRD's requirements, each task's `delivers:` field, and each task's Verification table:

| Requirement | Priority | Delivered by | Criteria result |
|-------------|----------|--------------|-----------------|
| FR-3 | Must | TASK-12 (done) | passed |

A **Must** requirement that no done task delivers, or whose delivering task has a failed or untested criterion, blocks the status change. List each one and why, leave the epic or PRD status as it is, and suggest the user run `/sk:prd PRD-N amend` (to change the requirement) or a follow-up task (to build or prove it). Should and Could requirements that are not covered are listed but do not block. Show the table in the Step 7 summary.

**Contract merge.** First confirm every MODIFIED and REMOVED target exists (the flow file, or the contract row by ID); a missing one stops the delivery before anything is merged (see below). Then apply each flow and FR by its Change tag (an untagged one, from a PRD written before tags, is ADDED to the flow's own file or to the feature doc the epic names):

| Tag | Flow (`docs/flows/`) | FR (the named feature doc's *Behaviour contract*) |
|-----|----------------------|----------------------------------------------------|
| ADDED | New file named after the flow: diagram plus the edge-case table; index it in `docs/flows/README.md` | New row `PRD-N/FR-n` with requirement, acceptance and `Delivered by: PRD-N, TASK-…`; a missing doc is created from `docs/templates/feature-doc.md` and indexed in `docs/features/README.md` |
| MODIFIED | Apply the change to the named file; keep what the PRD did not change | Replace the named row's requirement and acceptance; keep its ID; add `PRD-N` to Delivered by |
| REMOVED | Set the named file's `Lifecycle: deprecated` with a line naming the PRD | Delete the named row |

Then check the result against the PRD, file by file: every ADDED flow file and row exists with the PRD's text; every MODIFIED row reads as the PRD says; every REMOVED row is gone and every REMOVED flow is deprecated; no `ADDED`, `MODIFIED` or `REMOVED` tag was copied into a doc. Show it as `Contract merge: N added · N modified · N removed · checked N/N`. A missing target, or a check that still fails after one fix, stops the delivery: leave the PRD status as it is, list each mismatch, and suggest the user run `/sk:prd PRD-N amend`.

Done when the task frontmatter reads `status: done`, the task appears under "Recently Completed" in `docs/tasks/README.md`, and `docs/tasks/.current` no longer exists.

## Step 6: Clean Up (if applicable)

If working in a git worktree, follow the Cleanup steps in `${CLAUDE_PLUGIN_ROOT}/.claude/skills/git-worktrees/SKILL.md`
(skip removal when the harness created the worktree; use `git branch -D` only after
confirming a squash- or rebase-merged PR is merged).

## Step 7: Summary

Present to user:
- Commit: {hash} {message}
- Branch: {pushed to remote?}
- PR: {URL if created}
- Task: {updated to done, or "no task file"}
- Delivery: {coverage gate and contract merge results, when an epic or PRD closed}
- Review: {verdict summary}
- Follow-up: {deferred warnings/suggestions, if any}
- Next: when a PR was opened, suggest the user run `/sk:babysit` to see it through CI and review

**Reply:** the commit hash and message, the branch and whether it was pushed, the PR URL if one was created, the task board change, the review verdict, and anything left undone.
