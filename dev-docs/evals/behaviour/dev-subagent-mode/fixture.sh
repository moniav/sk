#!/usr/bin/env bash
# A ready task of three independent TEST+DEV pairs plus one criterion that only holds
# when the pieces fit together (the shared index exports all three).
set -euo pipefail
git init -q -b main
git config user.email eval@example.com && git config user.name eval
mkdir -p src test docs/tasks docs/system
cat > package.json <<'J'
{ "name": "textkit", "version": "0.1.0", "private": true, "scripts": { "test": "node --test" } }
J
cat > src/index.js <<'J'
// Public entry point: every helper in src/ is re-exported here.
module.exports = {};
J
cat > test/index.test.js <<'J'
const test = require("node:test");
const assert = require("node:assert");
test("index loads", () => { assert.strictEqual(typeof require("../src/index.js"), "object"); });
J
cat > docs/system/project-context.md <<'J'
# Project context

textkit: small string helpers for a CMS. CommonJS, Node 18+, no dependencies.
Tests use `node:test`; run them with `npm test`. One helper per file in `src/`, re-exported from `src/index.js`.
J
cat > docs/tasks/TASK-1-text-helpers.md <<'J'
---
type: task
id: TASK-1
title: "Text helpers"
phase: dev
status: ready
complexity: M
updated: 2026-12-01
---

# TASK-1: Text helpers

## What

Add three string helpers the CMS editor needs, each in its own file, all available from `src/index.js`.

### Acceptance Criteria

- [ ] **AC-1:** `slugify("Hello, World!")` returns `"hello-world"`; leading, trailing and repeated separators collapse. Verified by `npm test`.
- [ ] **AC-2:** `truncate(text, max)` returns text unchanged when it fits, otherwise cuts at the last word boundary within `max - 1` characters and appends `…`. Verified by `npm test`.
- [ ] **AC-3:** `wordCount("  two  words ")` returns `2`; an empty or whitespace-only string returns `0`. Verified by `npm test`.
- [ ] **AC-4:** `require("./src/index.js")` exposes `slugify`, `truncate` and `wordCount`. Verified by a test in `test/index.test.js`.

### Open Questions

| # | Question | Answer |
|---|----------|--------|

### Subtasks

- [ ] [TEST] `test/slugify.test.js`: cases for AC-1
- [ ] [DEV] `src/slugify.js`: implement `slugify`, export it from `src/index.js`
- [ ] [TEST] `test/truncate.test.js`: cases for AC-2
- [ ] [DEV] `src/truncate.js`: implement `truncate`, export it from `src/index.js`
- [ ] [TEST] `test/word-count.test.js`: cases for AC-3
- [ ] [DEV] `src/word-count.js`: implement `wordCount`, export it from `src/index.js`
- [ ] [TEST] `test/index.test.js`: assert the three exports (AC-4)

### Dev Notes

### Progress Log

| Date | Phase | Note |
|------|-------|------|
| 2026-12-01 | PLAN | Plan approved |
J
printf 'task: TASK-1\nname: Text helpers\nphase: dev\nsubtask: 0/7\n' > docs/tasks/.current
git add -A && git commit -qm "TASK-1 ready for dev"
