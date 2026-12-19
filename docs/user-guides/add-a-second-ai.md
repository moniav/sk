# Add a second AI to your reviews

**Last updated:** 2026-12-19
**Lifecycle:** current
**Audience:** Developers and founders who also have a Codex or Gemini subscription and want an outside view on decisions and plans

## What you'll accomplish

A model from another family (OpenAI Codex or Google Gemini) takes a seat in `/sk:council`, reviews your `/sk:plan`, or reviews your change in rounds before `/sk:finish` commits it, read-only, using a tool you already have. No other plugin is needed.

## Why a second family

SK needs nothing but Claude Code. `/sk:council` seats its personas on three Claude models and `plan-reviewer` runs on your session's model.
Different mandates and a fresh context catch a lot, but every seat was trained the same way, so they can share a blind spot.
A model from another family misses different things.

## Before you start

- SK 3.4.0 or later, and Node.js 18 or later (the same requirement as `/sk:scaffold`)
- One other command-line tool installed **and signed in** with your own account:
  - **Codex:** the `codex` CLI
  - **Gemini:** Google Antigravity, the `agy` CLI
- The guest's round is billed to your subscription or quota with that vendor, not to Claude.
- The guest can read every file in the project folder, untracked files included, and what it reads goes to that vendor. If the folder holds anything that must not leave your machine, do not add a guest there.

## Steps

1. **Check the other tool works by itself:** in a terminal, run `codex --version` (or `agy --version`), then start the tool once and confirm you are signed in.
   - *What you'll see:* a version number, and a session that answers. SK cannot check your sign-in without spending quota, so it finds out on the first real round.
2. **Add a guest seat to a council:** run `/sk:council` with your question as usual.
   - *What you'll see:* when SK finds `codex` or `agy`, the composition question also offers a guest seat and says which tool it would call, what it can read and whose quota pays. Say yes or no. With yes, the guest writes its own position in Round 0, the personas judge it by letter without knowing it is the guest, and the report shows its tool and model.
3. **Ask for a guest plan review:** when you run `/sk:plan`, say so in your own words, for example "have Codex review the plan too".
   - *What you'll see:* after the plan is written, the guest reviews the task file against the code. Each of its findings appears in Phase Analysis with a disposition (accepted, or rejected with a reason) and the guest's tool and model. `/sk:plan` does not offer a guest by itself; it runs one only when you ask.
4. **Run a review loop before shipping:** run `/sk:finish codex` (or `/sk:finish gemini`).
   - *What you'll see:* after SK's own review, the guest reviews the change and answers with a verdict and findings marked blocker, should or nit. Claude checks each finding against the code, fixes what holds up and gives evidence against what does not, then the guest checks the fixes. Up to 3 rounds (5 for security-sensitive changes), stopping early when only nits are left. If the fixes start growing the change, or the guest still disagrees at the end, SK stops and asks you. Nothing is committed until the loop ends, and the PR's Notes say how many rounds ran and how it ended.
5. **Read what was checked:** the reply names the model the tool reported, where the guest and the Claude seats agree and differ, and which of the guest's claims held up against the files.
   - *What you'll see:* a path to the guest's full answer. It sits in a temp folder outside your project and is not kept, so copy anything you want to keep.

## What the guest can and cannot do

| | Codex (`codex`) | Gemini (`agy`) |
|---|---|---|
| Read the project | Yes | Yes, files it is pointed to |
| Search, list folders, read git history | Yes, through a read-only shell | No: it has no shell, so SK lists the files and pastes any diff |
| Write or edit files | No: read-only sandbox | No: denied by rule |
| Run commands that change anything | No | No: all commands denied |
| Your connectors and MCP servers | Off | Off |
| Your saved settings, rules, plugins and hooks | Ignored for the round | Slash commands off; Antigravity has no switch for plugin hooks |
| Web search | Yes | Yes |

SK sets these limits with each tool's own switches when it starts the tool; it does not rely on asking the guest to behave. There is no way to give a guest write access through SK.

The switches follow what the tools accepted as of codex-cli 0.169.0 and agy 1.5.20. SK's tests run the guest runner against stand-in tools, not the real ones, so they have not been tried against the real tools in this release. If a newer version of a tool renames a switch, expect the round to fail with that tool's own error.

## Troubleshooting

| If you see… | It means… | Do this |
|-------------|-----------|---------|
| No guest is offered in `/sk:council` | Neither `codex` nor `agy` is on your PATH | Install one, open a new terminal, start Claude Code again |
| "exited with code…" or a sign-in message from the tool | The tool is installed but signed out, or the plan lapsed | Open that tool by itself, sign in, ask again |
| "this project has its own Codex config" | The project has a `.codex/config.toml`, which could start servers SK cannot switch off | Use Gemini for this project |
| "is a .cmd shim" (Windows) | The tool was installed as a `.cmd` wrapper, which SK will not start with a prompt as an argument | Set `SK_GUEST_CODEX_CLI` or `SK_GUEST_GEMINI_CLI` to the tool's `.exe` or `.js` entry point |
| "timed out after 540 seconds" | The round was stopped | Ask again with a narrower question, or fewer files to read |
| The council went on without the guest | The guest round failed; SK never puts another model in its place | Fix the cause above and use "Dig deeper", or re-run |
| An unknown flag error from `codex` or `agy` | A newer version of the tool changed a switch | The round did not run. Report it to SK with the tool's version |

## Related guides

- [Install SK as a Claude Code plugin](./install-as-plugin.md)
- [Run multiple agents on one project](./run-multiple-agents.md)
- Flows: [Council deliberation](../flows/council-deliberation.md), [Plan review](../flows/plan-review.md)
