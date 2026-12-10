---
name: headless-operation
description: Rules for running an SK command with no human present, covering policy-gated decisions, written reports and escalation by artifact. Use when a prompt says the run is headless, scheduled, unattended or in CI.
user-invocable: false
---

# Headless Operation

How to run an SK command when no human is watching (scheduled routine, CI job,
autonomous session). The interactive versions of commands ask questions at gates —
headless runs must not.

## 1. Never Ask — Resolve or Escalate

Every point where a command says "ask the user":
- **Covered by `docs/conventions/delegation-policy.md`** → take the permitted action
  and log it (which policy row, what was decided).
- **Not covered, or policy says Ask/Never** → escalate by artifact (below), skip that
  step, and continue with whatever remains in-policy. Never wait for input.

If no delegation policy exists, run in **report-only mode**: analyze and write
findings, change nothing.

## 2. Escalate by Artifact

- A pending decision blocking a task → set the task `status: blocked` with a one-line
  "needs: {decision}" note on the board.
- A finding needing human judgment → include it in the run report under
  **Needs human review**, ranked first.

## 3. Output Is Files, Not Conversation

Write a dated report to the right home — `docs/reviews/{area}/YYYY-MM-DD-*.md` for
analyzers, `docs/operations/` for operational runs. End with the quantified one-line
tally. Conversation output may never be read; the report is the deliverable.

## 4. Hard Limits (regardless of policy)

Never deploy, publish, spend, delete data, force-push, or modify CI/permissions/the
policy file in a headless run. These require an interactive human confirmation even
if a policy row is (mis)edited to allow them.

## 5. Provenance & Budget

- Stamp every report and Progress Log entry with the run date and trigger
  (e.g. `routine: nightly-docs-audit`).
- Every policy-covered decision gets one row in `docs/decisions/decision-log.md`, in the
  format in `${CLAUDE_SKILL_DIR}/../plow-ahead/references/decision-trail.md` (the
  `plow-ahead` skill's `references/decision-trail.md`): date, decision, why, evidence,
  result, who. If the log does not exist, use the task's Progress Log.
- Before the run ends, audit the trail as that file describes, and end the report with
  its **Attention** list.
- Follow `stay-within-limits` — plan against the limits the run shows; leave a resume
  note when one is near rather than exhausting the budget mid-task.

## 6. On Failure

Follow `error-recovery` (diagnose before retrying). If unrecoverable, write a short
failure report (what ran, what broke, exact error) to `docs/operations/` and exit
cleanly — a silent dead routine is worse than a failed one.

A problem with the environment rather than the task (a missing credential, a tool that
returns nothing, a promised file that is absent) also gets one dated line in
`docs/operations/environment-issues.md` (create it if missing), so such problems
accumulate across runs where the user and the next run both see them.
