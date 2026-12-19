# Flow Diagrams

> Visual diagrams for SK processes, in Mermaid so they render on GitHub and in most Markdown viewers.

**Last updated:** 2026-12-19
**Lifecycle:** current

## Diagram Index

| Flow | Type | Description |
|------|------|-------------|
| [Idea to epics](./idea-to-epics.md) | Flowchart (Mermaid) | `/sk:brainstorm` → `/sk:prd` (brief, flows, requirements, architecture, delivery) → epics → `/sk:kickoff` or `/sk:plan`; which command owns each step |
| [Plan review](./plan-review.md) | Flowchart (Mermaid) | `/sk:plan` Step 5: `plan-reviewer` verdict, a disposition per finding, re-review up to 3 rounds, open findings to the user |
| [Guest review loop](./guest-review-loop.md) | Flowchart (Mermaid) | `/sk:finish codex\|gemini`: a read-only guest reviews, Claude checks and fixes, the guest re-checks; up to 3 rounds (5 for risky areas), open findings to the user |
| [PR babysit](./pr-babysit.md) | Flowchart (Mermaid) | `/sk:babysit`: current state first, then one wake per event from `pr-wait.mjs`; fix, answer, re-run or rebase until ready |
| [Council deliberation](./council-deliberation.md) | Flowchart (Mermaid) | `/sk:council`: independent positions, lettered challenge round, claim check, report and follow-ups |
| [Install and update](./install-and-update.md) | Flowchart (Mermaid) | Plugin install, `/sk:scaffold` init / update / migrate, and the per-doc update decision |

## Architecture Diagrams

See [Architecture](../architecture/README.md) for the system overview.

The README diagrams are sources in `assets/src/`, rendered to PNG in `assets/`: Mermaid for how it works, getting started, task lifecycle, task hierarchy and command map; hand-written SVG for review cadence, orchestrate wave, council rounds, plan review loop and ship to ready.

## Archived

The SK 2.x flows (two install channels, per-file update of copied commands) and the v1.6 SVG install flow are in [`_archive/`](../_archive/README.md).

> Create new flow diagrams with `/sk:new-flow`, using the [flow template](../templates/flow-diagram.md).
