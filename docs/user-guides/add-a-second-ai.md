# Add a second AI to your reviews

**Last updated:** 2026-12-17
**Lifecycle:** current
**Audience:** Developers and founders who also have a Codex or Gemini subscription and want an outside view on plans, decisions and code

## What you'll accomplish

A model from another family (OpenAI Codex or Google Gemini) reviews your SK plan, council report or diff, read-only, and you record what you did with each finding.

## Why a second family

SK needs nothing but Claude Code. `/sk:council` seats its personas on three Claude models and `plan-reviewer` runs on your session's model.
Different mandates and a fresh context catch a lot, but every seat was trained the same way, so they can share a blind spot.
A model from another family misses different things.

SK does not call other vendors' tools itself. The setup below uses [Council](https://github.com/chaseai-yt/council) (MIT), a separate Claude Code plugin that does, and that enforces read-only with each tool's own switches.
The Council details here follow its documentation as of 2026-12-17; check its README if a command has changed.

## Before you start

- SK installed, and a task planned with `/sk:plan` or a report from `/sk:council`
- Python 3.10 or later on your PATH (Council's scripts use only the standard library)
- At least one other command-line tool installed **and signed in** with your own account:
  - **Codex:** the `codex` CLI
  - **Gemini:** Google Antigravity, the `agy` CLI
- The second tool bills its own subscription or quota. SK and Claude Code do not pay for it.

## Steps

1. **Check the other tool works by itself:** open a terminal and run `codex --version` (or `agy --version`), then start it once and confirm you are signed in.
   - *What you'll see:* a version number, and a session that answers. A tool that is installed but signed out is the most common cause of a failed setup.
2. **Install Council beside SK:** in Claude Code, run the two commands below. The plugin keeps its older name.

   ```text
   /plugin marketplace add chaseai-yt/council
   /plugin install claudex-loop@claudex-loop
   ```

   - *What you'll see:* `/claudex-loop:council` in the command list, next to the `/sk:` commands. The two plugins do not share files or settings.
3. **Let it find your tools:** ask for a second opinion on anything small, for example "get a second opinion from Codex on the README intro, read-only".
   - *What you'll see:* the first time it has to pick a reviewer, Council tells you it will send each available tool a small test prompt (this uses a little quota and no project material), then saves what answered in `~/.council/config.json`. If you name the tool, it calls that one directly.
4. **Review an SK plan:** after `/sk:plan`, before `/sk:dev`, ask:

   ```text
   council this plan, mode=review, plan=docs/tasks/TASK-12-checkout-retries.md, log=docs/reviews/plan/TASK-12-council.md
   ```

   - *What you'll see:* a verdict (`APPROVED`, `REVISE` or `BLOCKED`), findings with evidence, and what the reviewer covered. `mode=review` starts from your existing plan and skips Council's own planning. Without `log=`, the log lands in `PLAN-REVIEW-LOG.md` at the repository root.
5. **Record what you did with each finding:** in the task file's Phase Analysis, give every finding a disposition, the same way as for `plan-reviewer`: accepted (and the plan change) or rejected (and the reason).
   - *What you'll see:* a plan you can defend. If you change a subtask, a decision or a criterion, the earlier verdict no longer covers the plan: review it again.
6. **Use it at the other two points where an outside view pays:**
   - *A council decision:* "get a second opinion from Gemini on docs/decisions/council-2026-12-17-auth-strategy.md, read-only". Ask it to check the report's Claims Checked table, not to vote.
   - *Finished code, before `/sk:finish`:* "have Codex review the diff against main, read-only". The model that wrote the code should not be the only one that grades it.

## What stays the same

- **SK's flow does not change.** `/sk:plan`, `/sk:council`, `/sk:review` and `/sk:finish` work as before; the second AI is an extra read at three points, not a step SK waits for.
- **The guest advises, you decide.** Its findings are claims until they are checked against the files. Nothing is settled by counting models.
- **A read round cannot change your project.** Council runs reviews with writing off and with your connectors and MCP servers off. Building with a guest (Council's "hand-off" and "loop" levels) is a different mode with its own approvals; SK's `/sk:dev` remains the way to build.

## Troubleshooting

| If you see… | It means… | Do this |
|-------------|-----------|---------|
| "No CLI answers" or a sign-in error | The other tool is installed but not signed in, or the plan lapsed | Open that tool by itself, sign in, then ask Council to run its check again |
| The reply says the guest is "a fresh copy" or `same_family` | Only Claude Code answered, so the guest is another Claude session | It is a second look, not an outside view. Install and sign in to `codex` or `agy` |
| Codex refuses to start in this project | The project has its own `.codex/config.toml`, which Council will not run a read-only guest under | Ask for Gemini instead, or review from a checkout without that file |
| `python` not found, or a syntax error in Council's scripts | Python is missing or older than 3.10 | Install Python 3.10+ and reopen Claude Code |
| The review log appears in the repository root | `log=` was not given | Pass `log=docs/reviews/plan/<name>.md`, or move the file |
| The reviewer approved, then you edited the plan | Council ties an approval to the exact plan text | Review again; the same rule holds for `plan-reviewer` |
| It costs more than expected | Every round is a session on the other subscription | Keep to one guest and name it; ask for a second only for decisions that are expensive to undo |

## Related guides

- [Run multiple agents on one project](./run-multiple-agents.md)
- [Install SK as a Claude Code plugin](./install-as-plugin.md)
- Flows: [Plan review](../flows/plan-review.md), [Council deliberation](../flows/council-deliberation.md)
