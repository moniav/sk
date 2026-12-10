---
name: stay-within-limits
description: Keeps long or parallel agent runs from exhausting the usage limit mid-task, by planning against the limits the session shows, sizing waves of subagents to the work, and writing a resume prompt when a real limit is near. Use when fanning out many subagents or starting a run that will last hours.
---

# Stay Within Limits — Budget Governance

> Bounded waves. Check between waves. Pause with a clean resume prompt before you run out — not after.

## When This Applies

Long autonomous runs and parallel fan-out (especially `/sk:orchestrate`) can burn through a usage window and die mid-task — losing context and leaving work half-done with no clean handoff. This skill keeps long runs survivable and restartable.

## The Rules

1. **Plan against real limits.** Use the context, time and usage figures the session shows. If none is shown, do the work: stopping on a guessed limit leaves work undone that there was room to finish.
2. **Size waves by the work.** Run in parallel the subtasks whose files do not overlap, up to the cap the command gives. Read each wave's results before starting the next, so a failure is caught while it is cheap.
3. **Write a self-contained resume prompt when a real limit is near or the run is interrupted** (format below), not as a routine ending. Leave room to write it; don't get cut off mid-edit.

## Resume Prompt Format

Write a prompt a fresh session can act on with zero prior context:

```markdown
## Resume: {task/epic}
**Completed:** {waves/subtasks done, with evidence}
**In flight / interrupted:** {anything partial — and how to verify its state}
**Remaining plan:** {ordered list of what's left}
**Resume command:** {e.g. /sk:orchestrate <task> — continue from wave N}
```

Save it to the task file's Progress Log or `docs/tasks/.current` so it survives the session boundary.

## Relationship to Other Skills

- Pairs with **subagent-driven-development** (which defines the per-subtask pattern) — this skill bounds how many run at once.
- Pairs with **escalation-rules** — if a wave keeps failing, escalate rather than burning budget on retries.
