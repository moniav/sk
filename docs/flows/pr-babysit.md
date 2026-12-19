# Flow: PR babysit

**Last updated:** 2026-12-19
**Lifecycle:** current
**Source:** `pkg/.claude/commands/sk/babysit.md`, `pkg/pr-wait.mjs`, `pkg/.claude/commands/sk/implement.md` (Step 6)
**Type:** Flowchart
**Format:** Mermaid

## Overview

What happens between "the PR is open" and "ready for you to merge".
SK handles what is already on the PR, then a read-only watcher wakes it once per real event, and it fixes, answers or rebases until the PR is ready or something needs the user.

**Persona:** developer with an open PR · **Trigger:** `/sk:babysit [pr]`, or `/sk:implement ... babysit` · **Preconditions:** an open PR, an authenticated `gh`, Node.js 18 or later · **End state:** ready for the user to merge (merged only with `merge`), or one question to the user with the blocker

## Diagram

```mermaid
flowchart TD
    S([PR open]) --> FIND["Find the PR, its branch<br/>and its task by PR number"]
    FIND --> ONCE["pr-wait.mjs --once<br/>status: checks, reviewers, threads, merge state"]
    ONCE --> CUR["Handle what is already there"]
    CUR --> W["Watch: pr-wait.mjs under a monitor<br/>one wake per real event"]
    W --> EV{Event}
    EV -->|check failed| CI{Real break<br/>or flake?}
    CI -->|flake| RERUN["Re-run the failed jobs once"]
    CI -->|real| FIX
    EV -->|finding from a bot| VER{Holds against<br/>the code?}
    VER -->|yes| FIX["Smallest fix, proven<br/>commit, one push per round"]
    VER -->|no| REPLY["Reply with evidence<br/>resolve once it posts"]
    EV -->|a person comments| USER
    EV -->|base moved or BEHIND| REB["Rebase, range-diff, checks<br/>force-push with lease: user's yes first"]
    EV -->|nothing to do| W
    FIX --> GROW{PR grew<br/>meaningfully?}
    GROW -->|yes| USER([Stop the watcher<br/>ask the user])
    GROW -->|no| W
    RERUN --> W
    REPLY --> W
    REB --> W
    EV -->|ready on sha| RD{merge in the<br/>arguments?}
    RD -->|no| READY([Ready for you to merge])
    RD -->|yes| MERGE([Merge the usual way<br/>never --admin])
    EV -->|blocked or closed| USER

    style S fill:#2d6a4f,color:#fff
    style EV fill:#264653,color:#fff
    style CI fill:#264653,color:#fff
    style VER fill:#264653,color:#fff
    style GROW fill:#264653,color:#fff
    style RD fill:#264653,color:#fff
    style W fill:#e9c46a,color:#000
    style USER fill:#e76f51,color:#fff
    style READY fill:#2a9d8f,color:#fff
    style MERGE fill:#2a9d8f,color:#fff
```

The README shows the whole ship path as a picture: `assets/ship-to-ready.png` (source `assets/src/ship-to-ready.svg`).

## Steps

| # | User does | System does |
|---|-----------|-------------|
| 1 | Runs `/sk:babysit` (optionally `--wait-for coderabbit`, `merge`) | Finds the PR from the arguments or the branch, and the task whose Progress Log names it |
| 2 | Nothing | `pr-wait.mjs --once` prints the current state; failing checks and open threads are handled first |
| 3 | Nothing | Starts one watcher (`--until ready`) under the monitor and ends its turn; a background shell with `--until any-change` where there is no monitor |
| 4 | Nothing | Each wake: a failed check, a comment or review, a thread reply, a named bot finishing, the base touching this PR's files, BEHIND or DIRTY |
| 5 | Approves a force-push or a reply to a person, when asked | Fixes, answers, re-runs or rebases by the rules in the command |
| 6 | Merges, or reads the blocker | `ready on <sha>`: checks green, bots done, no unresolved thread, no changes requested, not a draft or behind; logs the state in the task |

## Error Paths

| Case | At step | Behaviour | Requirement |
|------|---------|-----------|-------------|
| No PR for the branch | 1 | Suggests `/sk:pr` and stops | Babysit starts from an open PR |
| A second watcher on the same PR | 3 | `pr-wait.mjs` exits 2 naming the pid of the first | One watcher per PR |
| A check fails twice | 4 | Counts as real; never an empty commit, a skipped test or a weakened check | Fix the cause |
| A bot finding is wrong | 5 | Reply with `file:line` or output, then resolve the thread | Verify before changing code |
| A person asks for a different direction | 5 | Brought to the user with a recommendation; no argument on their behalf | The user speaks for themselves |
| Review threads unreadable (no GraphQL) | 6 | `threads unknown`; read them by hand before calling it ready | Ready means checked |
| GitHub unreachable for 10 polls | 4 | The watcher exits 1; SK reports it | No silent stall |
| Headless run | 6 | Never merges unless the run's prompt says `merge` | Merging is the user's call |

## Related Docs

- [Guest review loop](./guest-review-loop.md): the optional outside review before the PR
- [Idea to epics](./idea-to-epics.md): where the work comes from
