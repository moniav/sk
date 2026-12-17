# Flow: Council deliberation

**Last updated:** 2026-12-17
**Lifecycle:** current
**Source:** `pkg/.claude/commands/sk/council.md`, `pkg/.claude/skills/guest-seat/SKILL.md`, `pkg/guest.mjs`, `pkg/docs/templates/council-report.md`
**Type:** Flowchart
**Format:** Mermaid

## Overview

How `/sk:council` turns one question into a decision report.
Personas with opposed mandates take positions on their own, challenge each other without knowing who holds which position, and the orchestrator checks their claims against the real files before it writes the recommendation.

**Persona:** founder or tech lead facing a decision that is expensive to undo · **Trigger:** `/sk:council <question>` · **Preconditions:** `docs/system/project-context.md` filled in · **End state:** a report in `docs/decisions/council-{date}-{topic}.md` and one of five follow-ups chosen

## Diagram

```mermaid
flowchart TD
    Q([Question]) --> F["Frame<br/>restate in one sentence, size the council"]
    F --> OK{User confirms question,<br/>seats, models, cost?}
    OK -->|no| F
    OK -->|yes| RS{Research first?}
    RS -->|yes| R["One research subagent<br/>neutral fact sheet, same for every seat"]
    RS -->|no| R0
    R --> R0["Round 0: independent positions<br/>one subagent per persona, each on its own model,<br/>no seat sees another"]
    OK -.->|"guest accepted"| G["Guest seat (optional)<br/>Codex or Gemini, read-only,<br/>Round 0 only, no persona"]
    G -.-> SUM
    R0 --> SUM["Summarize and letter the positions<br/>Position A, B, C: the key stays with the orchestrator"]
    SUM --> R1["Round 1: challenge<br/>each seat tests every other position,<br/>AGREE or DISAGREE with what it checked"]
    R1 --> CV{Majority on one<br/>recommendation?}
    CV -->|no| R2["Round 2: final rebuttal<br/>only the seats still split"]
    CV -->|yes| CC
    R2 --> CC["Claim check<br/>every file, line, flag and number:<br/>held, wrong, could not check"]
    CC --> SY["Synthesis by the orchestrator<br/>recommendation rests on claims that held"]
    SY --> REP[("docs/decisions/<br/>council-date-topic.md")]
    REP --> FU{Follow-up}
    FU --> A1[Accept]
    FU --> A2[Accept as ADR]
    FU --> A3["Dig deeper<br/>within the 3-round cap"]
    FU --> A4[Reframe and re-run]
    FU --> A5["Override<br/>recorded with the reason"]

    style Q fill:#2d6a4f,color:#fff
    style OK fill:#264653,color:#fff
    style RS fill:#264653,color:#fff
    style CV fill:#264653,color:#fff
    style FU fill:#264653,color:#fff
    style CC fill:#e9c46a,color:#000
    style G fill:#f4f1ea,color:#000
    style REP fill:#2a9d8f,color:#fff
```

A picture of the same rounds, with what changed, is in the README: `assets/council-rounds.png` (source `assets/src/council-rounds.svg`).

## Steps

| # | User does | System does |
|---|-----------|-------------|
| 1 | Asks the question | Reads project context, stack, architecture and past decisions; restates the question in one sentence |
| 2 | Confirms the question, the seats, their models and the token estimate; says yes or no to a guest seat if one is offered | Looks for the `codex` and `agy` tools (no model is started). Nothing is dispatched before this yes |
| 3 | Says whether to research first | Optional: one research subagent writes a fact sheet every seat receives |
| 4 | Waits | Round 0: every persona writes its position alone. Seats that agree here, on different models, are the strongest signal |
| 5 | Waits | Positions are compressed and lettered. Round 1: each seat judges the other positions by letter, with no persona or model name, and says what it checked |
| 6 | Waits | Round 2 only if there is no majority, and only for the seats still split |
| 7 | Waits | Claim check: the orchestrator checks every checkable claim itself and marks it held, wrong or could not check |
| 8 | Reads the recommendation, the agreement map, the claims that failed, every dissent | Report saved from `docs/templates/council-report.md` |
| 9 | Picks Accept, Accept as ADR, Dig deeper, Reframe or Override | Records the choice; an ADR goes to `docs/decisions/` |

## Error Paths

| Case | At step | Behaviour | Requirement |
|------|---------|-----------|-------------|
| Every seat agrees | 5 | Valid result. The map shows all A; an agreement with nothing checked counts for nothing | No manufactured positions |
| No majority after Round 2 | 6 | Reported as a split decision, as it is; no fourth round | Maximum 3 rounds |
| A key argument rests on a wrong claim | 7 | The argument is dropped from Key Arguments and named in the report | A claim is not a fact until checked |
| A claim cannot be checked | 7 | Marked "could not check"; the argument is labelled as resting on it | Same |
| All seats put on one model | 2 | Allowed; the report says the agreement map shows mandates only | Seats run on different models |
| The guest round fails (signed out, timeout, refused project) | 4 | Reported with the tool's own error; the council goes on without it and no Claude seat takes its place | Never swap silently |
| The input is two or more complete plans | 1 | Plan-Arbiter Mode: plans compared as Plan A, Plan B without authorship; one spine chosen, ideas grafted | Never average plans |

## Related Docs

- [Add a second AI to your reviews](../user-guides/add-a-second-ai.md): setting up the guest seat
- [Plan review](./plan-review.md)
- [Council report template](../templates/council-report.md)
