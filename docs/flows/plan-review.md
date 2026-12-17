# Flow: Plan review

**Last updated:** 2026-12-17
**Lifecycle:** current
**Source:** `pkg/.claude/commands/sk/plan.md` (Step 5 and Step 6), `pkg/.claude/agents/plan-reviewer.md`, `pkg/.claude/skills/guest-seat/SKILL.md`
**Type:** Flowchart
**Format:** Mermaid

## Overview

What happens between "the plan is written" and "the task is ready for DEV" when the work is high-stakes.
A reviewer agent attacks the plan, the planner answers every finding, and the reviewer reads the revised plan again, up to three rounds.

**Persona:** developer planning a task with `/sk:plan` · **Trigger:** Step 5 of `/sk:plan` on architecture, backend, data-model, migration or multi-file work · **Preconditions:** the plan section of the task file is written · **End state:** a PASS on the plan as it stands, or the open findings in Open Questions for the user

## Diagram

```mermaid
flowchart TD
    P([Plan written]) --> HS{High-stakes work?}
    HS -->|no| SELF["Self-review against the four failure classes<br/>recorded as self-reviewed"]
    HS -->|yes| D{Reviewer agent<br/>dispatched?}
    D -->|no| SELF
    D -->|yes| REV["plan-reviewer<br/>reads the code, checks four failure classes,<br/>reports verdict, findings, coverage"]
    REV --> V{Verdict}
    V -->|PASS| GATE
    V -->|FAIL| DISP["Disposition for every finding<br/>accepted: plan changed everywhere the old decision stood<br/>rejected: reason with evidence"]
    DISP --> CAP{Round 3 done?}
    CAP -->|no| REV
    CAP -->|yes| OQ["Open findings into Open Questions<br/>reviewer's position and the planner's"]
    OQ --> USER([User decides])
    SELF --> GATE["PLAN exit gate 10/10"]
    GATE --> READY([status: ready, phase: dev])

    style P fill:#2d6a4f,color:#fff
    style HS fill:#264653,color:#fff
    style D fill:#264653,color:#fff
    style V fill:#264653,color:#fff
    style CAP fill:#264653,color:#fff
    style REV fill:#e9c46a,color:#000
    style OQ fill:#e76f51,color:#fff
    style READY fill:#2a9d8f,color:#fff
```

A plan edited after a PASS goes back to the reviewer before the gate; that edge is left out here to keep the chart readable. The README shows the whole loop as a picture: `assets/plan-review-loop.png` (source `assets/src/plan-review-loop.svg`).

## Steps

| # | User does | System does |
|---|-----------|-------------|
| 1 | Runs `/sk:plan` | Writes criteria, subtasks and technical decisions |
| 2 | Nothing | For high-stakes work, dispatches `plan-reviewer` (and `architecture-reviewer` for epic-level plans), or reviews the plan itself and records `self-reviewed` |
| 3 | Nothing | The reviewer opens the files the plan names and returns PASS or FAIL, its findings with a recommended answer each, and what it could and could not check |
| 4 | Nothing | On FAIL, the planner writes a disposition for every finding in Phase Analysis: accepted with the change, or rejected with the reason |
| 5 | Nothing | The same reviewer reads the revised plan with its earlier findings and the dispositions; it confirms accepted changes and weighs rejections |
| 6 | Answers the Open Questions, if any | After round 3 without a PASS, each open finding is listed with both positions |
| 7 | Confirms the plan | Exit gate; the task moves to `ready` |

## Error Paths

| Case | At step | Behaviour | Requirement |
|------|---------|-----------|-------------|
| Reviewer finds nothing | 3 | PASS with coverage listed. Zero findings is a valid result | Never invent a finding |
| Planner accepts everything without checking | 4 | Not allowed: every acceptance names the plan change, every rejection its evidence | Findings are advice the planner arbitrates |
| Still FAIL after round 3 | 6 | Reviewing stops; findings go to the user. A FAIL is never recorded as a pass | Round cap |
| Plan edited after a PASS | 7 | The verdict is stale; the reviewer is dispatched again before the gate | A PASS covers the plan as reviewed |
| The user asks for Codex or Gemini to review the plan | 2 | One read-only guest round through the `guest-seat` skill; its findings get dispositions like the reviewer agent's, labelled with the tool and model | Only on the user's ask |
| No reviewer was dispatched | 2 | The loop does not apply; the pass is recorded as `self-reviewed` | Self-review is not independent |

## Related Docs

- [Add a second AI to your reviews](../user-guides/add-a-second-ai.md): setting up a guest plan review
- [Council deliberation](./council-deliberation.md)
- [Idea to epics](./idea-to-epics.md): what comes before `/sk:plan`
