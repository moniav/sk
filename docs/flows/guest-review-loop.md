# Flow: Guest review loop

**Last updated:** 2026-12-19
**Lifecycle:** current
**Source:** `pkg/.claude/skills/guest-seat/references/review-loop.md`, `pkg/.claude/skills/guest-seat/SKILL.md`, `pkg/.claude/commands/sk/finish.md` (Step 3), `pkg/.claude/commands/sk/implement.md` (Step 6)
**Type:** Flowchart
**Format:** Mermaid

## Overview

What happens between "SK's own review is settled" and "commit" when the user asks another model family to review the change.
The guest reviews read-only, Claude checks and fixes, and the guest checks the fixes, until it approves or the rounds run out.

**Persona:** developer shipping a risky change · **Trigger:** `/sk:finish codex` or `/sk:finish gemini` (or `/sk:implement ... ship codex`) · **Preconditions:** the TEST gate passed, `codex` or `agy` installed and signed in, the user's yes to the guest · **End state:** approved, or every open finding put to the user with both sides; nothing committed until then

## Diagram

```mermaid
flowchart TD
    S([Own review settled]) --> DET{Guest tool<br/>usable?}
    DET -->|no| NOG["Say which tool is missing<br/>carry on without a guest"]
    DET -->|yes| PRE["Before round 1<br/>base SHA, checks run, size by --shortstat"]
    PRE --> BRIEF["Brief: intent, out of scope, checks<br/>reply as VERDICT + G1 [blocker|should|nit] file:line"]
    BRIEF --> RUN["Guest round, read-only<br/>node guest.mjs ask"]
    RUN --> OK{Round<br/>succeeded?}
    OK -->|no| FAIL["Report the tool's error<br/>no silent swap to another model"]
    OK -->|yes| CHK["Check every finding against the code<br/>holds: smallest fix, proven<br/>wrong: evidence · nit: decline, follow-up"]
    CHK --> GROW{Change grew<br/>meaningfully?}
    GROW -->|yes| ASK([Stop and ask the user])
    GROW -->|no| OPEN{Blocker or should<br/>still open?}
    OPEN -->|no| APP["Approved"]
    OPEN -->|yes| CAP{Round limit?<br/>3, or 5 for risky areas}
    CAP -->|no| NEXT["Next round: open findings<br/>and the diff since the last snapshot only"]
    NEXT --> RUN
    CAP -->|yes| SPLIT["Each open finding with both sides<br/>the limit is not approval"]
    SPLIT --> ASK
    APP --> COMMIT([Commit and PR<br/>Notes: tool, model, rounds, result])
    NOG --> COMMIT

    style S fill:#2d6a4f,color:#fff
    style DET fill:#264653,color:#fff
    style OK fill:#264653,color:#fff
    style GROW fill:#264653,color:#fff
    style OPEN fill:#264653,color:#fff
    style CAP fill:#264653,color:#fff
    style RUN fill:#e9c46a,color:#000
    style FAIL fill:#e76f51,color:#fff
    style SPLIT fill:#e76f51,color:#fff
    style COMMIT fill:#2a9d8f,color:#fff
```

The README shows the loop inside the whole ship path: `assets/ship-to-ready.png` (source `assets/src/ship-to-ready.svg`).

## Steps

| # | User does | System does |
|---|-----------|-------------|
| 1 | Runs `/sk:finish codex` | SK's own review runs and its Critical findings are fixed first |
| 2 | Says yes to the guest, if asked | `guest.mjs detect` finds the tool; the offer says what the guest can read and who pays |
| 3 | Nothing | Records the base, runs the checks, notes the size, and sends the brief |
| 4 | Nothing | The guest replies with a verdict and severity-tagged findings at a file and line |
| 5 | Nothing | Claude checks each finding: fixes what holds, answers what is wrong with evidence, declines nits |
| 6 | Nothing | Another round only while a blocker or `should` is open: the guest sees the open IDs and the changed code |
| 7 | Decides the open findings, if any | Approved, or each open finding with both sides; then commit, push and PR |

## Error Paths

| Case | At step | Behaviour | Requirement |
|------|---------|-----------|-------------|
| No `codex` or `agy` | 2 | One line naming the missing tool; `/sk:finish` goes on without a guest | A guest is optional |
| Guest signed out, timed out or failed | 4 | The tool's error is reported; no Claude subagent or other seat takes the round | Never swap silently |
| Only nits in a round | 5 | The loop stops early | Do not chase nits |
| A bare "add a test" | 5 | Treated as a nit unless it names the regression and why existing checks miss it | Tests must earn their place |
| Fixes grow the change | 5 | Stop and ask before another round | Review must not grow the PR |
| Round limit with findings open | 7 | Both sides per finding go to the user; the limit is not approval | No false approval |
| Headless or scheduled run | 2 | No guest unless the run's prompt names one | Only with the user's yes |

## Related Docs

- [Add a second AI to your reviews](../user-guides/add-a-second-ai.md): setting up `codex` or `agy`
- [PR babysit](./pr-babysit.md): what happens after the PR opens
- [Plan review](./plan-review.md): the same pattern for plans
