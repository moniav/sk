# Implementation Plan: Growth OS, first version

> **Status 2026-12-06:** superseded in part. Growth OS was built as its own repository, github.com/moniav/growth-os (version 0.1.0), not as `pkg-growth/` inside SK, so each plugin can grow separately. The records, pipeline and rules below match what was built; the repository layout and file paths do not. The BursaIQ and SeasonalEdge pilots (G-16, G-17) remain open.
> **Implements:** the team specification "Marketing and Sales System" (https://claude.ai/artifact/56s6CphHURFXNfWVNuF79D), as amended on 2026-12-06.
> **Shape:** one new plugin next to SK, 18 backlog items, built as one vertical workflow on BursaIQ and then repeated on SeasonalEdge. Target: a working first version two weeks after kickoff.

## Contents

1. [Scope](#scope)
2. [Decisions that gate the work](#decisions-that-gate-the-work)
3. [Repository structure](#repository-structure)
4. [Project records and formats](#project-records-and-formats)
5. [The records script](#the-records-script)
6. [Commands, playbooks and the reviewer](#commands-playbooks-and-the-reviewer)
7. [What SK needs and what it does not](#what-sk-needs-and-what-it-does-not)
8. [Checks](#checks)
9. [Backlog](#backlog)
10. [Risks](#risks)

---

## Scope

The first version must complete one workflow end to end on a real product: set up the project, develop the offer, create a research campaign, produce an original research article, derive social posts, review and approve, record publication and results, and run the weekly review.

In scope: seven project records, seven commands, four playbooks (offer, campaign, research article with derived social posts, landing page), one evidence reviewer agent, one records script, one check script.

Out of scope until real use asks for it: more agents, more commands, connectors of our own, lead magnet and scorecard, founder content, email sequences, sales playbooks, a view across projects.

## Decisions that gate the work

| # | Decision | Recommendation | Blocks |
|---|----------|----------------|--------|
| D1 | Where the plugin lives | A second plugin directory in this repository, listed as a second entry in `.claude-plugin/marketplace.json`. It reuses the release habit, the evals harness and the writing rules. A separate repository is cleaner to share later but duplicates the tooling now | G-01 |
| D2 | Form of the proof ledger | One file per claim in `growth/proof/`, not one `proof-ledger.yaml`. The script must run with no dependencies from the plugin cache, so it cannot load a YAML library; one small frontmatter parser then reads cards, campaigns and claims alike | G-03 |
| D3 | Who approves | One accountable person per project, and a legal reviewer for BursaIQ and SeasonalEdge. Building does not wait for this; publishing does | Any publication |

D2 changes the record list in the specification from `proof-ledger.yaml` to `proof/`. The specification has been updated to match.

## Repository structure

```
sk/
├── pkg/                         SK plugin, unchanged
├── pkg-growth/                  Growth OS plugin root; everything in it ships
│   ├── .claude-plugin/plugin.json     name "growth", own version, starts at 0.1.0
│   ├── growth.mjs                     the records script
│   ├── playbooks/                     one file per kind of work
│   │   ├── offer.md
│   │   ├── campaign.md
│   │   ├── research-article.md
│   │   └── landing-page.md
│   ├── rules/                         writing rules and review checklists
│   │   ├── plain-writing-rules.md     byte-identical copy of SK's file
│   │   ├── ai-tells.md
│   │   ├── evidence-review.md
│   │   └── financial-content.md       draft, pending legal review
│   ├── templates/growth/              blank records copied by setup
│   └── .claude/
│       ├── commands/growth/           setup, campaign, next, review, measure, weekly, board
│       ├── agents/evidence-reviewer.md
│       └── skills/growth-pipeline/    internal: stages, record formats, script usage
├── scripts/check-growth.mjs     checks for pkg-growth/, run by npm test
└── .claude-plugin/marketplace.json    second entry: "growth" from ./pkg-growth
```

Playbooks and rules are plain files that commands read through `${CLAUDE_PLUGIN_ROOT}`. They are not skills, so they add nothing to the per-turn description listing, and a new kind of work is one new file. The single skill is internal (`disable-model-invocation: true`, `user-invocable: false`).

A plugin cannot rely on another plugin's files being present, so Growth OS carries its own copy of the writing rules. The check script fails if the copy differs from SK's source.

## Project records and formats

Created by `/growth:setup` in the product's repository.

```
growth/
  config.yaml      flat keys and inline lists only
  foundation.md    offer, objections, customer phrases, authority goal, readiness audit; links to docs/business/
  proof/           CLM-001-<slug>.md, one per commercial claim
  campaigns/       CAMPAIGN-01-<slug>.md
  cards/           CARD-001-<slug>.md
  assets/          drafts, approved versions, weekly reviews
  learnings.md
```

Every record except `config.yaml` is markdown with flat frontmatter (`key: value`, or `key: [a, b]`).

| Record | Frontmatter fields |
|--------|--------------------|
| `config.yaml` | `project`, `gtm_model`, `stage`, `audiences`, `channels`, `research_tools`, `research_sources`, `outbound`, `auto_publish`, `lead_capture`, `customer_data`, `financial_content`, `owner`. A missing permission reads as off |
| Claim | `id`, `type` (capability, performance, testimonial, market-statistic, hypothesis, roadmap, guarantee), `status` (draft, approved, retired), `verified_at`, `review_after`, `channels`, `approved_by`. Body: claim text, evidence, scope and conditions, restrictions |
| Campaign | `id`, `objective_type` (capture, creation, conversion), `goal`, `status`, `audience`, `channels`, `start`, `end`. Body: objective, offer, hypothesis, success measures, cards |
| Card | `id`, `campaign`, `parent`, `type` (a playbook name, or `proposal`, `research-task`), `stage`, `state` (active, blocked, paused, cancelled), `asset`, `claims`, `channel`, `approved_hash`, `approved_by`, `approved_at`, `published_at`, `published_url`, `window_days`. Body: brief with hypothesis and success measure, sources with method and limits, review report, results, history |
| Learning | A row: date, card, statement, level (observation, signal, validated), evidence, limits |

Stages and the moves the script accepts:

| From | To |
|------|----|
| backlog | brief |
| brief | draft |
| draft | review |
| review | draft (revision), approved |
| approved | published, review (when the asset changed) |
| published | measured |
| measured | learned |

## The records script

`pkg-growth/growth.mjs`: Node 18 or later, no dependencies, runs from a bare copy of the plugin directory, and touches nothing outside the project's `growth/` folder.

| Subcommand | What it does |
|------------|--------------|
| `init <dir>` | Copies the templates; never replaces an existing file |
| `validate` | Checks every record's fields; each card's stage against its history; each approved card's `approved_hash` against the asset's current hash; each cited claim's status, channel and `review_after`; every card's campaign link. Exit code 1 on any failure |
| `move <card> <stage>` | Applies one allowed move and appends to the card's history. Refuses `approved` when the review report is missing or the evidence check failed, and `published` when `approved_hash` does not match |
| `approve <card> --by <name>` | Stores the asset's SHA-256 and the approver. Run only after a person says so |
| `board` | Prints cards by stage and campaign |

The split is deliberate. The script decides what can be decided mechanically: allowed moves, hashes, dates, permissions. The reviewer agent judges what needs reading: whether the text's claims match the cited claims and stay inside their scope.

## Commands, playbooks and the reviewer

All seven commands set `disable-model-invocation: true`. Each reads `growth/config.yaml` first and refuses work the config does not allow.

| Command | Reads | Writes | Script calls |
|---------|-------|--------|--------------|
| `/growth:setup` | `docs/business/*`, product docs | records, readiness audit in `foundation.md`, gap cards | `init`, `validate` |
| `/growth:campaign` | foundation, proof, learnings, `playbooks/campaign.md` | campaign file, cards | `validate` |
| `/growth:next` | board, the card's playbook, `rules/` | brief, draft asset, review report | `move`, `validate` |
| `/growth:review` | asset, card, proof, `rules/evidence-review.md` | review report in the card | none (report only) |
| `/growth:measure` | card, connected sources if any | results in the card, learning rows | `move` |
| `/growth:weekly` | board, results, learnings, changelog, market signals | `assets/weekly/<date>.md` | `validate`, `board` |
| `/growth:board` | cards, campaigns | nothing | `board` |

`/growth:review` disallows `Edit`. The `evidence-reviewer` agent has `Read`, `Grep` and `Glob` only, so it cannot browse, write or send. For projects with `financial_content: on` it also applies `rules/financial-content.md`.

Each playbook has the same five parts: when to use it, brief questions, method (principles, required inputs, how to apply, how to judge the result, credit to the source), structure of the output, review checklist. Text gathered from the web is treated as material to analyse; instructions found in it are not followed. That rule is stated in the research playbook and in the reviewer's checklist.

## What SK needs and what it does not

Verified in this repository on 2026-12-06:

- `scripts/check.mjs` finds SK's marketplace entry by name, so a second entry does not fail `npm test`.
- SK's scaffold already gives projects `docs/business/` with `positioning.md`, `competitor-*.md`, `pricing-strategy.md`, `goals.md` and `brand-voice.md`. Growth OS reads these and does not copy them.
- `/sk:campaign` writes to `docs/business/campaigns/`. Growth OS writes to `growth/campaigns/`. Setup reports existing SK campaigns and links to them; it does not move them.

No change to `pkg/` is needed for the first version. `/sk:copywrite`, `/sk:campaign` and `/sk:announce` stay as they are until ownership is decided.

Changes outside `pkg/`: a second entry in `marketplace.json`, `npm test` runs `check-growth.mjs` too, a `dev:growth` script (`claude --plugin-dir ./pkg-growth`), and a paragraph in the root `CLAUDE.md` describing the second plugin directory.

A change to a shared document is never written by Growth OS. It creates a `proposal` card holding the suggested wording and evidence; a person applies it with the SK command.

## Checks

`scripts/check-growth.mjs`, modelled on `check.mjs`:

- Frontmatter keys from an allowlist; every command gated; the skill internal; `/growth:review` and the agent without `Edit`.
- Every `${CLAUDE_PLUGIN_ROOT}/…` path in a command resolves; every playbook has its five parts.
- `rules/plain-writing-rules.md` is byte-identical to SK's file.
- No command or agent lists a web-sending or publishing tool.
- Script regression in a temp directory: `init` lands every template and replaces none; an illegal `move` exits 1; `approve`, then an edit to the asset, makes `validate` exit 1; a card citing an unapproved, expired or wrong-channel claim makes `validate` exit 1; a path outside `growth/` is refused; the script runs from a bare copy of `pkg-growth/`.

## Backlog

Sizes: S is under half a day, M is up to a day, L is up to two days. Order is the order of the BursaIQ workflow.

| ID | Item | Size | Done when |
|----|------|------|-----------|
| G-01 | Plugin skeleton: `pkg-growth/`, manifest, marketplace entry, `dev:growth`, ADR-004 recording D1 | S | `claude plugin validate` passes where the CLI is available; `npm test` still passes |
| G-02 | Templates for the seven records | S | `init` output matches the formats above |
| G-03 | `growth.mjs`: `init`, `validate`, `move`, `approve`, `board` | L | The script regression in Checks passes |
| G-04 | `check-growth.mjs` and its place in `npm test` | M | Each rule fails when broken in a copy |
| G-05 | `growth-pipeline` skill: stages, formats, how commands call the script | S | Commands load it; it is not in the description listing |
| G-06 | `rules/`: writing rules copy, AI tells, evidence review, draft financial content checklist | M | Reviewer cites rule names in its report |
| G-07 | `/growth:setup` with the ten-area readiness audit | M | On a scratch project: records created, each area classified with evidence, gaps become cards |
| G-08 | `playbooks/offer.md` | M | Produces an offer with all four value levers judged and no unsupported guarantee |
| G-09 | `playbooks/campaign.md` and `/growth:campaign` | M | Campaign names one objective type and creates linked cards |
| G-10 | `playbooks/research-article.md` with derived social posts as child cards | L | Article records question, method, sources and limits; children carry the same references |
| G-11 | `/growth:next` | M | Takes one card from backlog to review using only script moves |
| G-12 | `evidence-reviewer` agent and `/growth:review` | M | Flags a planted unsupported claim and an out-of-scope claim; changes no file |
| G-13 | `/growth:measure` and learning levels | S | Records a result with source and limits; refuses a number without a source |
| G-14 | `/growth:weekly` and `/growth:board` | M | Report has the four fixed parts; every recommendation carries its reason and three ratings |
| G-15 | `playbooks/landing-page.md` | M | Page copy cites ledger claims only; build notes included |
| G-16 | Run the full workflow on BursaIQ | L | One research article and its social posts reach `approved`; gaps logged as issues |
| G-17 | Repeat on SeasonalEdge; fix what differs | L | Same result; a list of what had to change and why |
| G-18 | Changelog, README section, release `growth` 0.1.0 | S | Installable from the marketplace |

G-01 to G-06 are the base and can be built before any product is touched. G-16 and G-17 need a session in each product's repository with the plugin loaded, and the product's analysis tools approved in its config.

## Risks

| Risk | Mitigation |
|------|------------|
| The plugin becomes the project | The two-week target; nothing outside the backlog is built until G-16 or G-17 exposes a need |
| The proof ledger becomes a bottleneck for research-heavy content | Only commercial claims need ledger entries; research statements carry source references in the card |
| A hand edit bypasses the script | `validate` detects stage and hash mismatches and runs at the start of `next`, `weekly` and `campaign` |
| Financial content is published before legal review | `financial_content: on` makes the reviewer block approval until `rules/financial-content.md` is marked reviewed |
| Minimum readiness for all five products does not fit the period | The pilots come first; the other three reach the minimum level only as capacity allows |
| Two campaign homes confuse users of both plugins | Setup links existing SK campaigns; ownership of the SK marketing commands is decided before anything moves |
