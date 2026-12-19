# Guest Review Loop

A guest reviews the change, you fix what holds up, and the guest checks again, until it approves or the rounds run out. Use the guest seat's steps (detect, offer, run, read, check) for every round; this file adds the brief, the budget and how rounds follow each other. It is only for a command that may edit files.

Adapted from the `sol-loop` skill in [t3dotgg/tstack](https://github.com/t3dotgg/tstack) (MIT).

## Budget

- **Up to 3 rounds;** up to 5 when the change touches authentication, permissions, secrets, data loss, payments or concurrency, or when the user asks for more.
- **Stop early** when a round has only nits, or when your edits since the last round only touched docs, comments, formatting or removed a redundant test.
- **Hitting the limit is not approval.** Report the split instead (see Finish).

## Before round 1

1. Keep unrelated changes out: read `git status --short`. If uncommitted work you did not make overlaps the change, stop and ask.
2. Find the base: `git merge-base HEAD origin/<base>` after `git fetch origin`, or `HEAD` when only uncommitted work is under review.
3. Run the project's checks and note the results, including what fails already.
4. Record the size: `git diff --shortstat <base>`.

## The brief

Round 1 sends this, filled in. For `gemini`, which has no shell, paste the diff and the list of untracked files into it.

```
Review only. Do not edit, commit, push, comment anywhere or start subagents.
Project: <absolute path>
Base: <sha> (see the change with `git diff <base>`, plus untracked files from `git status --short`)
Intent: <one or two sentences, close to the user's words>
Out of scope: <what this change does not try to do>
Checks: <commands and results; say what was already failing>

Read the surrounding code. Find real bugs, broken callers and mismatches with the intent.
Skip style unless it hides a bug. Favour the smallest change.
Flag code, guards or tests the change does not need, and say whether to delete, trim or fold them.
Ask for a test only when you can name the realistic regression it would catch and why the existing checks miss it.

Severity: blocker (the intent is broken), should (a real bug that callers will hit), nit (everything else).
Reply in this format and no other:
VERDICT: APPROVE or CHANGES
G1 [blocker|should|nit] <file>:<line> <issue>. Fix: <suggestion>
```

## Handle each finding

Check every finding and its severity against the code yourself, as the guest seat's step 6 says. A rare edge case, another code path, or a bare "add a test" is a nit whatever its label.

- **Holds:** make the smallest fix (delete or narrow code before adding a helper, cache or option) and prove it with the check that shows it. Keep a new permanent test only if it meets the project's testing bar.
- **Wrong:** write the evidence that shows it (`file:line`, a test, command output).
- **Nit or out of scope:** decline in one line and list it as a follow-up.

Then run the checks again and `git diff --shortstat <base>`. **If the change has grown meaningfully since round 1** (new files, new options, or clearly more lines than the fixes needed), stop and ask the user before going on.

## Later rounds

Run another round only when a blocker or `should` is still open, or behaviour code changed after the last round. A guest keeps no memory between rounds, so send the round 1 brief again with:

```
Round <n>. Earlier findings and what happened to them:
G1 fixed: <one line>  |  G2 disputed: <evidence>  |  G3 declined as nit
Changed since round <n-1>: `git diff <sha of the last round>` (or the pasted diff)
Check only the open findings and the changed code. Mark each earlier ID as
"resolved" or "still open: <reason>", then list any new finding with the next free ID.
```

Before each round, record a snapshot so the next diff is exact: `git stash create` prints a commit of the working tree without changing anything (no output means nothing is uncommitted: use `HEAD`). It leaves out untracked files, so list new ones by name. Do not commit or push during the loop unless the calling command says so.

## Finish

- **Approved:** no blocker or `should` is open on the current diff.
- **Stuck, or out of rounds:** give each side in two or three lines for every open finding and let the user decide.

Report: rounds run, the tool and model the runner reported, the size before and after (`--shortstat`), what changed, what was disputed or declined, and whether anything was pushed. When the change goes into a PR, its Notes say `Reviewed by <tool> (<model>): <N> rounds, <approved | open findings left to the user>`.
