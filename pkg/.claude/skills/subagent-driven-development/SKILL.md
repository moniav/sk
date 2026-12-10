---
name: subagent-driven-development
description: Implements a task with one fresh subagent per subtask, then one spec and quality review of the finished work. Use when a task has five or more subtasks, when context should stay clean, or when the user asks for subagent mode.
---

# Subagent-Driven Development

> Dispatch a fresh subagent per subtask, then review the finished work once.

This skill is opt-in. `/sk:dev` offers it for a long task whose subtasks share little context. Each subtask gets a fresh agent with clean context, preventing drift in long sessions.

## Dispatch Pattern

For each subtask pair ([TEST] + [DEV]):

### 1. Prepare Context Package

Assemble for the implementer:
- Subtask spec (description, file paths, expected outcome)
- Relevant acceptance criteria
- Code style and testing conventions from `docs/conventions/`
- For brownfield: full existing files, related tests, 2-3 pattern examples
- Dev Notes entries that touch this subtask's files: failed attempts and learnings from earlier subtasks

### 2. Dispatch Implementer

Agent types below are the names SK registers. When SK is installed as a plugin they carry the `sk:` prefix (for example `sk:implementer`).

Use the Agent tool to dispatch the `implementer` agent. The implementer reports:
- **DONE** — Complete, all checks pass
- **DONE_WITH_CONCERNS** — Complete but flagging issues
- **NEEDS_CONTEXT** — Missing info, orchestrator provides and re-dispatches
- **BLOCKED** — Requires human decision

### 3. Check Off and Continue

On DONE or DONE_WITH_CONCERNS, check off the subtask and go to the next. After a re-dispatch or a concern, append one line to the task's Dev Notes: what was learned, so the next implementer gets it. A report with no status line → re-dispatch once asking for it; never infer the status from the prose.

Review a single subtask on its own, with the stages below, only when a late finding would be expensive: a migration, auth, or a change that later subtasks build on. Say which subtask and why.

### 4. Review the Finished Work Once

When every subtask is done, review the task's whole diff against its acceptance criteria. One review at the end sees how the pieces fit, which a review per subtask cannot, and costs a fraction of it.

**Stage 1 — Spec Compliance:** Dispatch the `spec-reviewer` agent with the task's *What*, its acceptance criteria and the changed files. → PASS, FAIL, or CANNOT_VERIFY (the requirement depends on code the diff does not show).

**Stage 2 — Code Quality** (only if Stage 1 passes): Dispatch the `quality-reviewer` agent. Checks conventions, test quality, simplicity → Critical / Important / Suggestions.

**Stage 3 — Architecture** (conditional): when the task spans modules or adds a new dependency between them, also dispatch the `architecture-reviewer` agent → FITS / CONCERNS / REDESIGN.

### 5. Handle Results

- Both pass → continue to the DEV exit gate
- Spec fails → send the specific findings to an implementer for the subtask they belong to, then review again (max 2 retries)
- Spec cannot verify → read the code it names yourself and decide; if it still depends on a run, record the criterion as untested
- Quality has Critical → fix and re-review, at most 2 rounds; then stop and follow the `escalation-rules` skill
- Quality has only Suggestions → note them, proceed

## Model Selection

Do not pass `model` at dispatch: each agent's definition sets it.
The two exceptions are in the `escalation-rules` skill: one tier up after repeated failure, and `haiku` for the subtasks of an XS or S task.

## Rules

- One implementer at a time here: subtasks share a working tree. For parallel work on subtasks whose files do not overlap, the user runs `/sk:orchestrate` (worktree isolation)
- **Never pre-judge a review.** A reviewer's prompt carries the spec, the files and the conventions, never a verdict: no "do not flag", "at most Minor", "the plan chose this" or "this is intentional"
- Fresh context per implementer: no accumulated conversation, only the task file and its Dev Notes
- Orchestrator owns the task file, not subagents

## Brownfield Principle

A brownfield subagent must match existing patterns, not ideal patterns. If the codebase uses callbacks, don't introduce promises. Match what exists unless the task explicitly says to migrate.

The review-integrity rules (no pre-judged reviews, CANNOT_VERIFY, a capped fix loop) are adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT).
