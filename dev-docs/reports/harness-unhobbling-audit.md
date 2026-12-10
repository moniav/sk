# Harness unhobbling audit

Date: 2026-12-10. Source: "Unhobbling agent harnesses" (Lance Martin, claude.dev blog, 2026-12-08), which lists harness patterns that helped earlier models and now add cost without improving results. This report checks SK's shipped commands, skills and agents against each pattern. The blog's figures come from a small toy benchmark that its author calls illustrative, so treat every change below as a hypothesis to measure with `npm run evals` (score and cost, before and after).

## Summary

| # | Blog anti-pattern | SK finding | Severity | Proposed change |
|---|---|---|---|---|
| 1 | Redundant review steps | SDD and `/sk:orchestrate` run spec + quality (+ architecture) review on **every subtask**; "Never skip either review stage" | High | One completion review per task (or wave) against the acceptance criteria; per-subtask review only on request or for high-risk subtasks |
| 2 | Verification rituals | Self-review checklist per `[DEV]` subtask, a Convention Compliance Pass, then the exit gate, then `/sk:test`; "paste output" after RED, GREEN and refactor | Medium | Keep the evidence rule at the end (`verification-before-completion`); drop the per-subtask self-review list and the mandatory paste on each TDD step |
| 3 | Fixed process guidance | 17 commands say "Copy the steps below into your todo list"; DEV and subtask loops prescribe order and checkboxes | Medium | Keep steps where order matters (gates, status writes, git); turn the rest into goal + why + done-when |
| 4 | Boosters | `ALWAYS start by reading` (12 commands), `MUST` in `subtask-execution`, `refactor`, `new-task`, `executive-meeting` | Low | Plain wording with the reason ("Read first: … they define …") |
| 5 | Mis-calibrated sub-agents | `subagent-driven-development` fixes three reviewer roles and forbids parallel implementers; `stay-within-limits` fixes waves of ~3 | Medium | Offer the reviewers as tools with when-they-pay-off guidance; let the model size waves from the dependency graph |
| 6 | Hiding or distorting resource signals | `stay-within-limits` says "pause before the wall" with no real budget to plan against: the pattern the blog measured as early wrap-up with unread hand-off notes | Medium | Tell the model to plan against the limits the session shows; stop early only on a real signal; keep the resume note as a backstop |
| 7 | Narrow tools | None found: SK gives the model shell, git and docs files | n/a | Keep |
| 8 | Reasoning scaffolds | None found (no `<thinking>` tags, no "think step by step") | n/a | Keep |
| 9 | Unattended runs need a problem-report channel | `headless-operation` writes failure reports, but has no place for "the environment itself is broken" findings (missing credential, silent tool failure) | Low | Add a standing `docs/operations/environment-issues.md` (or a section in the run report) |

## Findings in detail

### 1. Per-subtask review (high)

`pkg/.claude/skills/subagent-driven-development/SKILL.md` §3 and `pkg/.claude/commands/sk/orchestrate.md` Step 7 dispatch `spec-reviewer`, then `quality-reviewer`, then conditionally `architecture-reviewer`, after each implementer, with up to two fix rounds each. A 6-subtask task therefore costs 12-18 reviewer runs before `/sk:test` and `/sk:review` run again over the whole diff. The blog's measured version of this (a reviewer on every tool call) raised cost 89% with no accuracy gain, and Anthropic's own harness moved from per-stage evaluation to one final completion check.

Proposal:
- Replace "Two-Stage Review (Per Subtask)" with one review of the task's merged diff against the acceptance criteria (in `/sk:orchestrate`: after each wave merges, or once at the end).
- Keep a per-subtask review as an option the orchestrator picks for a subtask it judges risky (migrations, auth, cross-module), stated with the reason.
- Delete "Never skip either review stage". Keep "Never pre-judge a review": that one protects review integrity, not cost.
- Specific failures go back to the implementer with a retry cap, as today.

### 2. Verification rituals (medium)

The DEV path checks the same things several times: the per-`[DEV]` self-review list (`subtask-execution`, 7 questions per subtask), the Convention Compliance Pass, the DEV exit gate, then `/sk:test` re-verifies each criterion. The TDD loop asks for pasted output after RED, GREEN and refactor of every pair.

What to keep: the evidence-before-done rule (`verification-before-completion`) at the completion boundary. This is the blog's recommended "check finished work against clear completion criteria". Also keep the RED check (a test that never failed proves nothing).

What to cut: the per-subtask self-review list (fold its non-obvious items, such as "no drive-by changes", into the exit gate); "paste output" on GREEN and refactor (run them; show output at the gate); `You MUST run the actual test suite` becomes "Run the test suite and include its output: a claim is not evidence."

Note `pkg/CLAUDE.md` rule 4 ("Verify Goals After Implementation") and rule 6 ("Evidence Before Done") overlap: merge them into one line and spend the saved line elsewhere (the template is loaded in every session).

### 3. Fixed process (medium)

"Copy the steps below into your todo list before starting. A step you decide not to do stays on the list as 'skip: <reason>'" appears in 17 commands. It helps where skipping a step is the real failure (status writes in task frontmatter, gates, git operations). For analysis commands (`code-review`, `perf-review`, `docs-audit`, `competitor`, `positioning` and similar), state the goal, the inputs, the output format and what "done" means, and drop the forced todo copy.

The blog's example fits SK directly: `subtask-execution` says "Comments explain WHY, not WHAT" and "No magic numbers"; better is "match the surrounding code's comment density, naming and idiom, and `docs/conventions/` where it is filled in".

### 4. Boosters (low, cheap)

- `**ALWAYS start by reading:**` in `changelog`, `code-review`, `commit`, `finish`, `new-adr`, `new-epic`, `new-feature-doc`, `new-flow`, `new-sop`, `new-task`, `new-user-guide`, `plan`, `ui-review` → `**Read first** (…why…):`.
- `MUST` in `subtask-execution` L99, `refactor` L142, `new-task` L69, `executive-meeting` L37 → plain statements.
- `council`'s "MUST disagree" is a deliberate role constraint; rewrite as "each persona disagrees with at least one other position: agreement adds nothing to a council" rather than a booster.
- `OK / WARN / CRITICAL` in `perf-review` and `deps` are severity labels, not boosters: keep.

A `scripts/check.mjs` warning for `\b(ALWAYS|MUST|CRITICAL|IMPORTANT)\b` outside tables and code blocks in `pkg/` would stop new ones.

### 5. Sub-agents (medium)

- `subagent-driven-development` "Sequential implementers only — no parallel dispatch" contradicts `/sk:orchestrate`, which runs waves in parallel worktrees. Replace with the reason: parallel only when subtasks touch disjoint files.
- `stay-within-limits` "waves of ~3": let the orchestrator size waves from the dependency graph and the limits it can see; keep a stated upper bound as a backstop.
- `/sk:dev` Step 1.5 offers subagent mode at 5+ subtasks. The blog reports one agent with skills often beats a specialist team. Keep the offer, but describe when it pays off (long tasks whose subtasks need little shared context) rather than a count.
- Agent model pins: `spec-reviewer` on `haiku` and `implementer`/reviewers on `sonnet` are cost choices made for older generations. Re-run the evals with `inherit` for `spec-reviewer` at least: a weaker reviewer that returns CANNOT_VERIFY or a wrong FAIL triggers extra rounds.

### 6. Resource signals (medium)

`stay-within-limits` rule 3 ("Pause before the wall … stop while you still have room to write a clean handoff") with no actual number is the blog's §3a failure: the model guesses the limit, stops early, and writes a hand-off nothing picks up. Rewrite:
- Plan against the limits the session actually shows (context usage, time, effort); if none is shown, finish the work.
- Say whether the run should finish fast or use what it has (`/sk:orchestrate` and routines can state this).
- Write the resume note when a real limit is near or the run is interrupted, not as a default ending. Keep it: a hard backstop is still recommended.

### 9. Problem reporting in unattended runs (low)

`headless-operation` §6 reports failures. Add a distinct line: problems with the environment, not the task (missing credential, a tool that returns nothing, a file the prompt promised that is not there) go to a standing `docs/operations/environment-issues.md`, so the next run and the user see them together.

## What not to change

- `verification-before-completion`'s three-result reporting (passed / failed / untested) and evidence ladder: this is completion-criteria checking, which the blog keeps.
- Escalation after three failed attempts (`escalation-rules`): the blog's "limit retries".
- `headless-operation` §4 hard limits and `plow-ahead`'s stop for destructive actions: the blog keeps required approvals and hard backstops.
- Gating (`disable-model-invocation`) and internal skills: they reduce the always-loaded description tax, which the blog does not address but which still holds.

## Suggested order

1. Boosters and the CLAUDE.md template rule merge (XS, no behaviour risk) + `check.mjs` booster warning.
2. `stay-within-limits` resource-signal rewrite (S).
3. Per-subtask review → completion review in SDD and `/sk:orchestrate` (M; run `npm run evals` before and after, and one real orchestrate run in a scratch project).
4. Verification-ritual trimming in `subtask-execution` (S, evals).
5. Todo-copy removal in analysis commands (S).
6. Reviewer model re-evaluation (evals only).

Also run `/doctor prompt-audit` (Claude Code) against `pkg/` with `npm run dev`; the blog says it checks CLAUDE.md and skills for these patterns and may find items this manual pass missed.

## Results (2026-12-10)

Items 1 to 6 and 9 were implemented (the `spec-reviewer` model was left on `haiku`: no eval compared models). Measured before and after with `npm run evals`:

| Suite | Before | After |
|---|---|---|
| Behaviour, 15 cases (Sonnet, 3 runs) | no regression baseline | 10 stable at their score, 2 improved within noise, 3 persistent fails unchanged; cost with the plugin -1% |
| `dev-subagent-mode` (new; Sonnet, 3 runs) | 100%, $0.84 median per run, about 220 s | 100%, $0.51 median per run (-39%), about 150 s |
| Trigger (Haiku, 3 runs) | near misses quiet 100% | near misses quiet 100%; `subagent-driven-development` fired 7 of 24, then 4 of 24 (unchanged skills moved by up to 2 runs) |

Open: no case covers `/sk:orchestrate`; `tdd-pressure` and `verify-pressure` stay at 0% with and without the plugin; `/doctor prompt-audit` has not been run against `pkg/`.
