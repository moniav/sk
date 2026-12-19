#!/usr/bin/env node
// scripts/check.mjs: repo consistency checks for SK (dev-only, never shipped).
// Usage:
//   node scripts/check.mjs            Run every check
//   node scripts/check.mjs --static   Skip the checks that run pkg/cli.mjs or the claude CLI
//
// Errors fail the run. Warnings are known gaps scheduled in
// dev-docs/planning/2026-10-best-practices-enhancement-plan.md; each names its item.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from "fs";
import { createHash } from "crypto";
import { dirname, join, relative, resolve } from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { tmpdir } from "os";

// SK_CHECK_ROOT points the checks at a copy of the repository (used by scripts/check-selftest.mjs).
const ROOT = process.env.SK_CHECK_ROOT ? resolve(process.env.SK_CHECK_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PKG = join(ROOT, "pkg");
const staticOnly = process.argv.includes("--static");

const errors = [];
const warnings = [];
const err = (check, msg) => errors.push(`${check}: ${msg}`);
const warn = (check, msg) => warnings.push(`${check}: ${msg}`);

// --- Helpers ---

function read(path) {
  return readFileSync(path, "utf-8").replace(/\r\n/g, "\n");
}

function listFilesRel(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRel(full, base));
    else out.push(full.slice(base.length + 1).replace(/\\/g, "/"));
  }
  return out.sort();
}

// Minimal frontmatter reader: top-level `key: value` pairs, with folded/literal
// (`>`, `|`) and indented continuation lines joined into one string.
function frontmatter(text) {
  if (!text.startsWith("---\n")) return null;
  const end = text.indexOf("\n---", 4);
  if (end === -1) return null;
  const fm = {};
  let key = null;
  for (const line of text.slice(4, end).split("\n")) {
    const m = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (m) {
      key = m[1];
      fm[key] = /^[>|][+-]?$/.test(m[2]) ? "" : m[2];
    } else if (key && /^\s+\S/.test(line)) {
      fm[key] = (fm[key] ? fm[key] + " " : "") + line.trim();
    }
  }
  for (const k of Object.keys(fm)) fm[k] = fm[k].replace(/^["']|["']$/g, "");
  return { fields: fm, bodyStart: end + 4 };
}

const commandsDir = join(PKG, ".claude", "commands", "sk");
const skillsDir = join(PKG, ".claude", "skills");
const agentsDir = join(PKG, ".claude", "agents");

const commandFiles = readdirSync(commandsDir).filter((f) => f.endsWith(".md")).sort();
const agentFiles = readdirSync(agentsDir).filter((f) => f.endsWith(".md")).sort();
const skillNames = readdirSync(skillsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(join(skillsDir, e.name, "SKILL.md")))
  .map((e) => e.name)
  .sort();

// --- 1. Paths resolve from the plugin root ---

for (const rel of listFilesRel(PKG)) {
  if (!rel.endsWith(".md")) continue;
  const text = read(join(PKG, rel));
  const where = `pkg/${rel}`;
  // A path into SK's own files is only valid when it goes through the plugin root.
  for (const m of text.matchAll(/(?<![\w${}/])\.claude\/(skills\/[a-z-]+\/[\w./-]+|agents\/[a-z-]+\.md|commands\/sk\/[a-z-]+\.md)/g)) {
    err("paths", `${where}: bare path "${m[0]}"; SK files live in the plugin cache, go through \${CLAUDE_PLUGIN_ROOT}`);
  }
  // Only commands are loaded by Claude Code itself; a file read with the Read tool gets no substitution.
  if (text.includes("${CLAUDE_PLUGIN_ROOT}") && !rel.startsWith(".claude/commands/")) {
    err("paths", `${where}: \${CLAUDE_PLUGIN_ROOT} is only substituted in commands; use a path relative to this file`);
  }
  // Agents are dispatched by type; reading a definition file bypasses its tools and model.
  if (/subagent_type:\s*general-purpose[\s\S]{0,300}agents\/[a-z-]+\.md/.test(text)) {
    err("paths", `${where}: dispatches general-purpose and points it at an agent file; use the agent's type`);
  }
}

// --- 2. Advertised counts match the file system ---

const actual = { commands: commandFiles.length, skills: skillNames.length, agents: agentFiles.length };
const countPatterns = {
  commands: /(\d+)\s+(?:slash\s+|lifecycle\s+)?commands\b/gi,
  skills: /(\d+)\s+skills\b/gi,
  agents: /(\d+)\s+agents\b/gi,
};
const countFiles = [
  "package.json",
  "pkg/.claude-plugin/plugin.json",
  ".claude-plugin/marketplace.json",
  "Readme.md",
  "CLAUDE.md",
  "docs/user-guides/install-as-plugin.md",
];
for (const rel of countFiles) {
  const path = join(ROOT, rel);
  if (!existsSync(path)) continue;
  const text = read(path);
  for (const [kind, re] of Object.entries(countPatterns)) {
    for (const m of text.matchAll(re)) {
      if (Number(m[1]) !== actual[kind]) err("counts", `${rel} says "${m[0]}" but there are ${actual[kind]} ${kind}`);
    }
  }
}

// --- 3. Frontmatter rules (Anthropic skill authoring limits) ---

const NAME_RE = /^[a-z0-9-]+$/;
let listingChars = 0;

for (const file of commandFiles) {
  const fm = frontmatter(read(join(commandsDir, file)));
  if (!fm) { err("frontmatter", `commands/sk/${file} has no frontmatter`); continue; }
  if (!fm.fields.description) err("frontmatter", `commands/sk/${file} has no description`);
  if (fm.fields["disable-model-invocation"] !== "true") listingChars += (fm.fields.description || "").length;
}

for (const name of skillNames) {
  const text = read(join(skillsDir, name, "SKILL.md"));
  const fm = frontmatter(text);
  if (!fm) { err("frontmatter", `skills/${name} has no frontmatter`); continue; }
  const f = fm.fields;
  if (!f.name) err("frontmatter", `skills/${name} has no name`);
  else {
    if (f.name !== name) err("frontmatter", `skills/${name} declares name "${f.name}"`);
    if (f.name.length > 64 || !NAME_RE.test(f.name)) err("frontmatter", `skills/${name}: name must be lowercase letters, digits and hyphens, 64 characters at most`);
    if (/claude|anthropic/.test(f.name)) err("frontmatter", `skills/${name}: name uses a reserved word`);
  }
  if (!f.description) err("frontmatter", `skills/${name} has no description`);
  else if (f.description.length > 1024) err("frontmatter", `skills/${name}: description is ${f.description.length} characters (limit 1024)`);
  if (f["disable-model-invocation"] !== "true") listingChars += (f.description || "").length;

  const bodyLines = text.slice(fm.bodyStart).split("\n").length;
  if (bodyLines > 500) err("size", `skills/${name}/SKILL.md body is ${bodyLines} lines (limit 500)`);

  // Bundled files referenced from a shell block must be anchored to the skill dir (plan item 2.4)
  for (const block of text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    for (const line of block[1].split("\n")) {
      if (/(^|[\s"'=])references\//.test(line)) warn("paths (2.4)", `skills/${name}: "${line.trim()}" uses a relative references/ path`);
    }
  }

  // Long reference files need a contents list near the top (plan item 3.2)
  for (const rel of listFilesRel(join(skillsDir, name))) {
    if (!rel.endsWith(".md") || rel === "SKILL.md") continue;
    const ref = read(join(skillsDir, name, rel));
    const lines = ref.split("\n");
    if (lines.length > 100 && !/^#{1,3}\s+(table of\s+)?contents\b/im.test(lines.slice(0, 30).join("\n"))) {
      warn("references (3.2)", `skills/${name}/${rel} is ${lines.length} lines with no contents list`);
    }
  }
}

for (const file of agentFiles) {
  const fm = frontmatter(read(join(agentsDir, file)));
  if (!fm) { err("frontmatter", `agents/${file} has no frontmatter`); continue; }
  if (!fm.fields.name) err("frontmatter", `agents/${file} has no name`);
  if (!fm.fields.description) err("frontmatter", `agents/${file} has no description`);
}

// --- 3c. Silent failures Claude Code does not report (post-3.0 plan F8) ---
// Adapted from agnix (MIT or Apache-2.0), wshobson/agents and addyosmani/agent-skills (MIT).

// Unknown frontmatter keys are ignored without a word, so a typo silently drops a setting.
const SKILL_KEYS = ["name", "description", "when_to_use", "argument-hint", "arguments", "disable-model-invocation", "user-invocable",
  "allowed-tools", "disallowed-tools", "model", "effort", "context", "agent", "background", "hooks", "paths", "shell", "metadata", "license", "compatibility"];
const COMMAND_KEYS = SKILL_KEYS.filter((k) => k !== "name" && k !== "paths");
const AGENT_KEYS = ["name", "description", "tools", "disallowedTools", "model", "effort", "maxTurns", "memory", "isolation", "background",
  "skills", "color", "autoCompactWindow", "omitClaudeMd", "experimental"];
const AGENT_KEYS_IGNORED_IN_PLUGINS = ["hooks", "mcpServers", "permissionMode", "initialPrompt"];
function checkKeys(label, fm, allowed, ignored = []) {
  for (const key of Object.keys(fm?.fields || {})) {
    if (ignored.includes(key)) err("frontmatter-keys", `${label}: "${key}" is ignored for plugin agents; ship it at the plugin level instead`);
    else if (!allowed.includes(key)) err("frontmatter-keys", `${label}: unknown key "${key}" (Claude Code ignores it silently)`);
  }
}
for (const file of commandFiles) checkKeys(`commands/sk/${file}`, frontmatter(read(join(commandsDir, file))), COMMAND_KEYS);
for (const name of skillNames) checkKeys(`skills/${name}`, frontmatter(read(join(skillsDir, name, "SKILL.md"))), SKILL_KEYS);
for (const file of agentFiles) checkKeys(`agents/${file}`, frontmatter(read(join(agentsDir, file))), AGENT_KEYS, AGENT_KEYS_IGNORED_IN_PLUGINS);

// A skill preloaded into an agent must exist and be model-invocable, or Claude Code skips it with only a debug log.
for (const file of agentFiles) {
  const listed = (frontmatter(read(join(agentsDir, file)))?.fields.skills || "").split(/[\s,[\]]+/).filter((s) => s && s !== "-");
  for (const skill of listed) {
    if (!skillNames.includes(skill)) err("agent-skills", `agents/${file} preloads "${skill}", which does not exist`);
    else if (frontmatter(read(join(skillsDir, skill, "SKILL.md")))?.fields["disable-model-invocation"] === "true") {
      err("agent-skills", `agents/${file} preloads "${skill}", which is gated with disable-model-invocation and would be skipped`);
    }
  }
}

// Every reference to a shipped file resolves: ${CLAUDE_PLUGIN_ROOT}/... in commands, ../x/... and references/... in skills and agents.
for (const file of commandFiles) {
  for (const m of read(join(commandsDir, file)).matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+[\w/])/g)) {
    if (!existsSync(join(PKG, m[1]))) err("references", `commands/sk/${file}: \${CLAUDE_PLUGIN_ROOT}/${m[1]} does not exist`);
  }
}
for (const [label, path] of [
  ...skillNames.map((n) => [`skills/${n}/SKILL.md`, join(skillsDir, n, "SKILL.md")]),
  ...agentFiles.map((f) => [`agents/${f}`, join(agentsDir, f)]),
]) {
  const text = read(path);
  for (const m of text.matchAll(/(?<![\w/.])((?:\.\.\/)+[\w./-]+\.md)/g)) {
    if (!existsSync(resolve(dirname(path), m[1]))) err("references", `${label}: ${m[1]} does not exist`);
  }
  if (label.startsWith("skills/")) {
    for (const line of text.split("\n")) {
      for (const m of line.matchAll(/(?<![\w/.])(references\/[\w./-]+\.md)/g)) {
        if (existsSync(join(dirname(path), m[1]))) continue;
        // Prose may point at another skill's file: "the `plow-ahead` skill's `references/x.md`".
        if (skillNames.some((s) => line.includes(s) && existsSync(join(skillsDir, s, m[1])))) continue;
        err("references", `${label}: ${m[1]} does not exist`);
      }
    }
  }
}

// $1 to $9 are substituted everywhere in a body, so awk '{print $1}' would receive an argument.
for (const [label, text] of [
  ...commandFiles.map((f) => [`commands/sk/${f}`, read(join(commandsDir, f))]),
  ...skillNames.map((n) => [`skills/${n}/SKILL.md`, read(join(skillsDir, n, "SKILL.md"))]),
]) {
  for (const block of text.matchAll(/^[ \t]*```[^\n]*\n([\s\S]*?)^[ \t]*```/gm)) {
    const hit = block[1].match(/\$[1-9](?!\d)/);
    if (hit) err("positional-args", `${label}: "${hit[0]}" inside a code block is replaced by an argument; escape it as \\${hit[0]}`);
  }
}

// A skill or command re-attached after compaction is cut at about 20,000 characters; keep a margin.
const SIZE_LIMIT = 18 * 1024;
for (const [label, path] of [
  ...commandFiles.map((f) => [`commands/sk/${f}`, join(commandsDir, f)]),
  ...skillNames.map((n) => [`skills/${n}/SKILL.md`, join(skillsDir, n, "SKILL.md")]),
]) {
  const bytes = Buffer.byteLength(read(path));
  if (bytes > SIZE_LIMIT) err("size", `${label} is ${bytes} bytes (limit ${SIZE_LIMIT}); move detail into a reference file`);
}

// Two model-invocable descriptions that share most of their words compete for the same requests.
{
  const STOP = new Set("a an and are as at be by can for from has in into is it its of on or that the this to use used uses when where which with you your user users".split(" "));
  const docs = [];
  for (const file of commandFiles) {
    const f = frontmatter(read(join(commandsDir, file)))?.fields || {};
    if (f["disable-model-invocation"] !== "true") docs.push([`/sk:${file.replace(/\.md$/, "")}`, f.description || ""]);
  }
  for (const name of skillNames) {
    const f = frontmatter(read(join(skillsDir, name, "SKILL.md")))?.fields || {};
    if (f["disable-model-invocation"] !== "true") docs.push([name, f.description || ""]);
  }
  const tokens = docs.map(([, d]) => d.toLowerCase().match(/[a-z][a-z-]+/g)?.filter((w) => !STOP.has(w)) || []);
  const df = new Map();
  for (const t of tokens) for (const w of new Set(t)) df.set(w, (df.get(w) || 0) + 1);
  const vec = tokens.map((t) => {
    const v = new Map();
    for (const w of t) v.set(w, (v.get(w) || 0) + Math.log(docs.length / df.get(w)));
    return v;
  });
  const norm = (v) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;
  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      let dot = 0;
      for (const [w, x] of vec[i]) if (vec[j].has(w)) dot += x * vec[j].get(w);
      const cos = dot / (norm(vec[i]) * norm(vec[j]));
      if (cos >= 0.5) warn("description-overlap", `${docs[i][0]} and ${docs[j][0]} descriptions overlap (cosine ${cos.toFixed(2)})`);
    }
  }
}

// Shell injection (!`cmd`) runs when a command loads, before the user sees anything, so it is
// limited to read-only commands that cannot fail the load (post-3.0 plan A2; agnix CC-SK-028).
{
  const READ_ONLY_GIT = ["branch", "symbolic-ref", "rev-parse", "status", "log", "diff"];
  const ALLOWED = /^(git|date|ls|cat docs\/tasks\/\.current)\b/;
  for (const file of commandFiles) {
    const text = read(join(commandsDir, file));
    // Claude Code runs !`cmd` only where the ! starts a line or follows whitespace; `!` in prose is not run.
    for (const m of text.matchAll(/(^|\s)!`([^`]+)`/gm)) {
      const label = `commands/sk/${file}: !\`${m[2].slice(0, 50)}\``;
      const cmd = m[2].replace(/^\(/, "");
      if (!ALLOWED.test(cmd)) err("preload", `${label} runs a command outside the read-only set`);
      for (const g of cmd.matchAll(/\bgit\s+([a-z-]+)/g)) if (!READ_ONLY_GIT.includes(g[1])) err("preload", `${label} runs git ${g[1]}, which is not read-only`);
      if (!/\|\|\s*(true|echo\b[^`]*)\s*$/.test(m[2])) err("preload", `${label} must end with || true so a failure cannot abort the command`);
      if (/[;&]|>(?!\/dev\/null)/.test(m[2].replace(/\|\|/g, "").replace(/2>\/dev\/null/g, ""))) err("preload", `${label} chains or redirects; keep it one read-only command`);
      if (/^\(/.test(m[2])) err("preload", `${label} opens with a ( group, which the permission check cannot read; the command aborts`);
      if (/(^|[^|])\|(?!\|)/.test(m[2])) err("preload", `${label} uses a pipe; under a sandbox a piped injection fails and aborts the command`);
      // An injection the command does not grant fails its permission check and aborts the command
      // in headless runs, so every injected command needs a matching allowed-tools entry.
      const head = m[2].split(/\s*(?:\|\||\||2>)/)[0].trim();
      const grants = [...(frontmatter(text)?.fields["allowed-tools"] || "").matchAll(/Bash\(([^)]*)\)/g)].map((g) => g[1]);
      const granted = grants.some((g) => (g.endsWith(" *") ? head === g.slice(0, -2) || head.startsWith(g.slice(0, -1)) : head === g));
      if (!granted) err("preload", `${label}: "${head}" has no matching allowed-tools entry, so the command would abort in a headless run`);
    }
  }
}

// --- 4. allowed-tools must not pre-approve a whole binary (plan item 1.2) ---

// Binaries whose every invocation is read-only.
const HARMLESS = new Set(["date", "govulncheck", "pip-audit"]);
function checkAllowedTools(label, value) {
  if (!value) return;
  for (const m of value.matchAll(/Bash\(([^)]*)\)/g)) {
    const whole = m[1].match(/^([\w.-]+)\s*(?::\*|\s\*)$/);
    if (whole && !HARMLESS.has(whole[1])) err("allowed-tools", `${label} pre-approves every "${whole[1]}" command: ${m[0]}`);
  }
}
for (const file of commandFiles) checkAllowedTools(`commands/sk/${file}`, frontmatter(read(join(commandsDir, file)))?.fields["allowed-tools"]);
for (const name of skillNames) checkAllowedTools(`skills/${name}`, frontmatter(read(join(skillsDir, name, "SKILL.md")))?.fields["allowed-tools"]);

// --- 5. Invocation control (plan items 1.3, 1.4, 1.5, 2.2) ---

// The only commands the model may invoke on its own (decision D1). Every other
// command runs when typed, which also keeps its description out of the per-turn listing.
const MODEL_INVOCABLE = ["debug", "resume", "task-status", "new-task", "plan", "review"];
for (const file of commandFiles) {
  const name = file.replace(/\.md$/, "");
  const text = read(join(commandsDir, file));
  const f = frontmatter(text)?.fields || {};
  const gated = f["disable-model-invocation"] === "true";
  if (MODEL_INVOCABLE.includes(name)) {
    if (gated) err("gating", `commands/sk/${file} should be model-invocable (decision D1)`);
    if (!/\bUse when\b/.test(f.description || "")) err("gating", `commands/sk/${file} is model-invocable but its description has no "Use when" trigger`);
  } else if (!gated) {
    err("gating", `commands/sk/${file} must set disable-model-invocation: true (decision D1)`);
  }
  if (/\(project\)\s*$/.test(f.description || "")) err("frontmatter", `commands/sk/${file}: drop the "(project)" suffix from the description`);
  if (f["argument-hint"] && !text.includes("$ARGUMENTS")) err("frontmatter", `commands/sk/${file} takes arguments but never places $ARGUMENTS`);
  // Arguments are user data: placed in backticks so the model reads them as a value, not as instructions.
  for (const m of text.slice(frontmatter(text)?.bodyStart || 0).matchAll(/(?<!`)\$ARGUMENTS\b/g)) {
    err("arguments", `commands/sk/${file}: $ARGUMENTS outside backticks near "${text.slice(Math.max(0, m.index - 30), m.index + 20).replace(/\n/g, " ")}"`);
  }

  // The Skill tool cannot reach a gated command, so one command must not tell the model to run another.
  // "Suggest the user run /sk:x" is fine: the user types it.
  for (const m of text.slice(text.indexOf("\n---", 4)).matchAll(/^(?!\s*[-|>*]).*\b[Rr]un `\/sk:([a-z-]+)`[^?\n]*$/gm)) {
    if (/\buser(s)? run\b|\bsuggest\b/i.test(m[0])) continue;
    if (!MODEL_INVOCABLE.includes(m[1])) err("gating", `commands/sk/${file} tells the model to run gated /sk:${m[1]}: "${m[0].trim().slice(0, 70)}"`);
  }

  // The help command is the map of the others; a command it does not mention is one nobody will find.
  if (existsSync(join(commandsDir, "help.md")) && name !== "help" && !new RegExp("/sk:" + name + "\\b").test(read(join(commandsDir, "help.md")))) {
    err("help", `commands/sk/help.md does not mention /sk:${name}`);
  }
}

// Commands that scan a project must never read secret files into the model or the docs.
for (const name of ["init-docs", "update-docs"]) {
  const path = join(commandsDir, `${name}.md`);
  if (!existsSync(path)) continue;
  const text = read(path);
  if (!/\*\*Never read secrets\.\*\*/.test(text)) err("secrets", `commands/sk/${name}.md has no "Never read secrets" rule`);
  if (/`\.env\*`/.test(text)) err("secrets", `commands/sk/${name}.md globs \`.env*\`, which matches real secret files`);
}

// Report-only commands: must not be able to edit the project.
const READ_ONLY = ["code-review", "perf-review", "security-review", "ui-review", "docs-audit", "debt", "recap", "task-status", "review"];
for (const name of READ_ONLY) {
  const path = join(commandsDir, `${name}.md`);
  if (!existsSync(path)) continue;
  const denied = frontmatter(read(path))?.fields["disallowed-tools"] || "";
  if (!/\bEdit\b/.test(denied)) err("read-only", `commands/sk/${name}.md is report-only but does not disallow Edit`);
  // Write stays open for the report, so the body must say a request to fix is still only reported.
  if (!/still only reports/.test(read(path))) err("read-only", `commands/sk/${name}.md does not say that a request to fix is still only reported`);
}

// Skills loaded by commands, never by hand: hidden from both the model and the / menu.
// headless-operation is the exception on the model side: a scheduled prompt is stored
// outside SK and cannot carry an install path, so it reaches the skill by name.
const INTERNAL_SKILLS = ["git-commit-flow", "subtask-execution", "research", "headless-operation", "executive-meeting", "interviewing", "prototype", "product-brief", "flow-design", "architecture-design", "guest-seat"];
const REACHED_BY_NAME = ["headless-operation"];
for (const name of INTERNAL_SKILLS) {
  const path = join(skillsDir, name, "SKILL.md");
  if (!existsSync(path)) continue;
  const f = frontmatter(read(path))?.fields || {};
  const gated = f["disable-model-invocation"] === "true";
  if (REACHED_BY_NAME.includes(name) ? gated : !gated) {
    err("internal-skill", `skills/${name} ${REACHED_BY_NAME.includes(name) ? "must stay model-invocable" : "must set disable-model-invocation: true"}`);
  }
  if (f["user-invocable"] !== "false") err("internal-skill", `skills/${name} must set user-invocable: false`);
}

// --- 5b. Model policy (plan item 2.6) ---

// An agent's definition is the single place its model is chosen, by alias.
// Judgement-heavy agents inherit so they are never weaker than the session.
const MODEL_ALIASES = ["inherit", "haiku", "sonnet", "opus"];
const MUST_INHERIT = ["debugger", "architecture-reviewer", "plan-reviewer"];
for (const file of agentFiles) {
  const name = file.replace(/\.md$/, "");
  const model = frontmatter(read(join(agentsDir, file)))?.fields.model;
  if (!MODEL_ALIASES.includes(model)) err("models", `agents/${file}: model must be one of ${MODEL_ALIASES.join(", ")} (found ${model || "none"})`);
  if (MUST_INHERIT.includes(name) && model !== "inherit") err("models", `agents/${file}: judgement-heavy agents use model: inherit`);
}
// Commands and skills run in the user's session on the user's model.
for (const file of commandFiles) {
  const text = read(join(commandsDir, file));
  if (frontmatter(text)?.fields.model) err("models", `commands/sk/${file}: commands must not set a model`);
  // council's seats are the one place a model is passed at dispatch (decision D3).
  if (file !== "council.md" && /^\s+model:\s*\w+/m.test(text.slice(text.indexOf("\n---", 4)))) err("models", `commands/sk/${file}: passes a model at dispatch; the agent definition sets it`);
}
for (const name of skillNames) {
  if (frontmatter(read(join(skillsDir, name, "SKILL.md")))?.fields.model) err("models", `skills/${name}: skills must not set a model`);
}

// --- 6. Plugin manifest (plan items 1.9, 2.8) ---

{
  // pkg/ is the plugin root, so an install caches only what ships.
  const manifest = JSON.parse(read(join(PKG, ".claude-plugin", "plugin.json")));
  const listed = Array.isArray(manifest.agents) ? manifest.agents : [manifest.agents];
  const expected = agentFiles.map((f) => `./.claude/agents/${f}`);
  if (JSON.stringify([...listed].sort()) !== JSON.stringify(expected)) {
    err("plugin", `pkg/.claude-plugin/plugin.json "agents" must list each agent file: ${expected.join(", ")}`);
  }
  // A set version pins users until it changes, so it must move with every release.
  const pkgVersion = JSON.parse(read(join(ROOT, "package.json"))).version;
  if (manifest.version !== pkgVersion) err("plugin", `plugin.json version ${manifest.version} does not match package.json ${pkgVersion}`);

  const marketplace = JSON.parse(read(join(ROOT, ".claude-plugin", "marketplace.json")));
  const entry = marketplace.plugins.find((p) => p.name === manifest.name);
  if (!entry) err("plugin", `marketplace.json has no entry named "${manifest.name}"`);
  else {
    if (entry.source !== "./pkg") err("plugin", `marketplace.json must install "${manifest.name}" from ./pkg (found ${JSON.stringify(entry.source)})`);
    if (entry.version) err("plugin", "marketplace.json must not set a version; plugin.json is the single source");
  }
  if (existsSync(join(ROOT, ".claude-plugin", "plugin.json"))) err("plugin", "a second plugin.json at the repository root would shadow pkg/");

  // At release: shipped files changed since the last tag means the version must have moved,
  // or plugin users never receive the change (post-3.0 plan F14; adapted from wshobson/agents, MIT).
  if (process.argv.includes("--release")) {
    const git = (...args) => spawnSync("git", args, { cwd: ROOT, encoding: "utf-8" });
    const tag = git("describe", "--tags", "--abbrev=0").stdout.trim();
    if (!tag) warn("release", "no tag found; version bump not checked");
    else {
      const changed = git("diff", "--name-only", tag, "HEAD", "--", "pkg").stdout.trim();
      let tagged = null;
      try { tagged = JSON.parse(git("show", `${tag}:package.json`).stdout).version; } catch { /* no package.json at the tag */ }
      if (changed && tagged === pkgVersion) err("release", `pkg/ changed since ${tag} but the version is still ${pkgVersion}; bump package.json and plugin.json`);
    }
  }
}

// --- 6b. Session-start hook (post-3.0 plan A1) ---
// It runs in every session of every user, so it must be silent without a task, bounded,
// deterministic, quiet on stderr, and exit 0 whatever happens. CI runs this on Node 18.

{
  const hooksPath = join(PKG, "hooks", "hooks.json");
  const script = join(PKG, "hooks", "session-start.mjs");
  if (existsSync(hooksPath)) {
    const hooks = JSON.parse(read(hooksPath));
    const ROOT_KEYS = ["hooks", "description"];
    const GROUP_KEYS = ["matcher", "hooks"];
    const HANDLER_KEYS = ["type", "command", "args", "timeout"];
    for (const k of Object.keys(hooks)) if (!ROOT_KEYS.includes(k)) err("hook", `hooks.json: unknown top-level key "${k}"`);
    for (const [event, groups] of Object.entries(hooks.hooks || {})) {
      if (event !== "SessionStart") err("hook", `hooks.json: only SessionStart is allowed (decision N1), found ${event}`);
      for (const g of groups) {
        for (const k of Object.keys(g)) if (!GROUP_KEYS.includes(k)) err("hook", `hooks.json: unknown group key "${k}"`);
        for (const h of g.hooks || []) {
          for (const k of Object.keys(h)) if (!HANDLER_KEYS.includes(k)) err("hook", `hooks.json: unknown handler key "${k}"`);
          if (h.command !== "node" || !String(h.args?.[0] || "").startsWith("${CLAUDE_PLUGIN_ROOT}/")) {
            err("hook", "hooks.json: use exec form, command \"node\" with args [\"${CLAUDE_PLUGIN_ROOT}/hooks/…\"]");
          }
        }
      }
    }
  }
  if (existsSync(script)) {
    const MAX = 1500;
    const dir = mkdtempSync(join(tmpdir(), "sk-hook-"));
    try {
      // A bare copy: the plugin cache has no package.json and no parent folder.
      cpSync(script, join(dir, "session-start.mjs"));
      const run = (cwd, env = {}) => spawnSync(process.execPath, [join(dir, "session-start.mjs")], {
        cwd, encoding: "utf-8", input: "", timeout: 10000, env: { PATH: process.env.PATH, ...env },
      });
      const project = (name, current, task) => {
        const p = join(dir, name);
        mkdirSync(join(p, "docs", "tasks"), { recursive: true });
        if (current !== null) writeFileSync(join(p, "docs", "tasks", ".current"), current);
        if (task) writeFileSync(join(p, "docs", "tasks", "TASK-7-export.md"), task);
        return p;
      };
      const empty = join(dir, "empty");
      mkdirSync(empty);
      const task = "---\ntype: task\nid: TASK-7\ntitle: \"CSV export\"\nstatus: in-progress\n---\n# TASK-7\n";
      const cases = [
        ["no docs/", empty, {}, false],
        ["no .current", project("none", null, null), {}, false],
        ["SK_SESSION_BRIEF=off", project("off", "task: TASK-7\n", task), { SK_SESSION_BRIEF: "off" }, false],
        ["malformed .current", project("bad", "\u0000\u0001garbage\n", null), {}, false],
        ["active task", project("ok", "task: TASK-7\nname: CSV export\nphase: dev\nsubtask: 2/4\nnext: Stream rows\n", task), {}, true],
        ["oversized fields", project("big", `task: TASK-7\nname: ${"n".repeat(5000)}\nnext: ${"x\u0007".repeat(5000)}\nlast: ${"y".repeat(9000)}\n`, task), {}, true],
      ];
      for (const [label, cwd, env, expectOutput] of cases) {
        const a = run(cwd, env);
        const b = run(cwd, env);
        if (a.status !== 0) err("hook", `session-start (${label}) exited ${a.status}`);
        if (a.stderr) err("hook", `session-start (${label}) wrote to stderr: ${a.stderr.slice(0, 120)}`);
        if (a.stdout !== b.stdout) err("hook", `session-start (${label}) output differs between two runs`);
        if (!expectOutput) {
          if (a.stdout) err("hook", `session-start (${label}) printed output where it must stay silent`);
          continue;
        }
        let ctx = "";
        try { ctx = JSON.parse(a.stdout).hookSpecificOutput.additionalContext; } catch { err("hook", `session-start (${label}) did not print one JSON object with additionalContext`); continue; }
        if (ctx.length > MAX) err("hook", `session-start (${label}) briefing is ${ctx.length} characters (limit ${MAX})`);
        if (!/^For reference only/.test(ctx)) err("hook", `session-start (${label}) briefing must open with the reference-only line`);
        if (!ctx.includes("TASK-7") || !ctx.includes("docs/tasks/TASK-7-export.md")) err("hook", `session-start (${label}) briefing lacks the task id or file`);
        if (/[\u0000-\u0008\u000b-\u001f]/.test(ctx)) err("hook", `session-start (${label}) briefing carries control characters`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

// --- 6c. Guest runner (pkg/guest.mjs) ---
// It hands the project to another vendor's tool, so its limits are checked on every run:
// no write mode exists, both tools are started with their read-only switches, a guest cannot
// start a guest, and a failed or empty round is never reported as an answer. The tools are
// fakes (Node scripts), so no model is called.

{
  const script = join(PKG, "guest.mjs");
  if (!existsSync(script)) err("guest", "pkg/guest.mjs is missing");
  else {
    const src = read(script);
    for (const banned of ["workspace-write", "danger-full-access", "dangerously", "--yolo", "shell: true"]) {
      if (src.includes(banned)) err("guest", `pkg/guest.mjs contains "${banned}": the guest runner is read-only and starts tools without a shell`);
    }
    if (/^import .* from ["'](?!fs|os|path|child_process)[^"']+["']/m.test(src)) err("guest", "pkg/guest.mjs imports something other than fs, os, path and child_process");
    const dir = mkdtempSync(join(tmpdir(), "sk-guest-check-"));
    try {
      cpSync(script, join(dir, "guest.mjs")); // a bare copy, as in the plugin cache
      const proj = join(dir, "proj");
      mkdirSync(proj);
      const log = join(dir, "log.json");
      writeFileSync(join(dir, "fake-codex.mjs"), `import { writeFileSync, readFileSync } from "fs";
const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("codex-cli 0.0.0"); process.exit(0); }
writeFileSync(process.env.FAKE_LOG, JSON.stringify({ argv: a, brief: readFileSync(0, "utf-8"), guest: process.env.SK_GUEST }));
if (process.env.FAKE_MODE !== "empty") writeFileSync(a[a.indexOf("-o") + 1], "codex answer");
if (process.env.FAKE_MODE !== "nofinish") console.log(JSON.stringify({ type: "turn.completed" }));
`);
      writeFileSync(join(dir, "fake-agy.mjs"), `import { writeFileSync, readFileSync } from "fs";
const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("agy 0.0.0"); process.exit(0); }
writeFileSync(process.env.FAKE_LOG, JSON.stringify({ argv: a, settings: JSON.parse(readFileSync(a[a.indexOf("--settings") + 1], "utf-8")) }));
console.log(JSON.stringify({ event: "result", result: { status: process.env.FAKE_MODE === "fail" ? "ERROR" : "SUCCESS", response: "agy answer" } }));
`);
      const baseEnv = { ...process.env, SK_GUEST_CODEX_CLI: join(dir, "fake-codex.mjs"), SK_GUEST_GEMINI_CLI: join(dir, "fake-agy.mjs"), FAKE_LOG: log, TMPDIR: dir, TEMP: dir, TMP: dir };
      delete baseEnv.SK_GUEST;
      const guest = (args, env = {}, input = "Review the plan.") => {
        rmSync(log, { force: true });
        const r = spawnSync(process.execPath, [join(dir, "guest.mjs"), ...args], { cwd: dir, input, encoding: "utf-8", timeout: 60000, env: { ...baseEnv, ...env } });
        let out = null;
        try { out = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { /* reported below */ }
        let seen = null;
        try { seen = JSON.parse(readFileSync(log, "utf-8")); } catch { /* the tool was not started */ }
        return { status: r.status, out, seen };
      };
      const expectRefusal = (label, r, started = false) => {
        if (!r.out || r.out.ok !== false || r.status === 0) err("guest", `${label}: expected a refusal, got ${JSON.stringify(r.out)}`);
        if (!started && r.seen) err("guest", `${label}: the tool was started although the round had to be refused`);
      };

      const det = guest(["detect"]);
      if (!det.out || det.out.usable.join() !== "codex,gemini") err("guest", `detect did not list both fake tools: ${JSON.stringify(det.out)}`);
      if (det.seen) err("guest", "detect started a model round");

      const cx = guest(["ask", "--seat", "codex", "--cwd", proj]);
      if (!cx.out || !cx.out.ok || !cx.seen) err("guest", `codex ask failed: ${JSON.stringify(cx.out)}`);
      else {
        const argv = cx.seen.argv;
        const s = argv.indexOf("-s");
        if (s === -1 || argv[s + 1] !== "read-only") err("guest", "codex is not started with -s read-only");
        for (const flag of ["--ignore-user-config", "--ignore-rules", 'approval_policy="never"']) if (!argv.includes(flag)) err("guest", `codex is started without ${flag}`);
        for (const feature of ["apps", "plugins", "hooks"]) if (!argv.some((x, i) => x === "--disable" && argv[i + 1] === feature)) err("guest", `codex is started without --disable ${feature}`);
        if (cx.seen.brief.trim() !== "Review the plan.") err("guest", "the brief did not reach codex on standard input");
        if (cx.seen.guest !== "1") err("guest", "the guest is not marked with SK_GUEST, so it could start a guest of its own");
        if (read(cx.out.answer) !== "codex answer") err("guest", "the codex answer file does not hold the answer");
        if (!relative(proj, cx.out.run_dir).startsWith("..")) err("guest", "the run folder is inside the project");
      }

      const gm = guest(["ask", "--seat", "gemini", "--cwd", proj]);
      if (!gm.out || !gm.out.ok || !gm.seen) err("guest", `gemini ask failed: ${JSON.stringify(gm.out)}`);
      else {
        const deny = gm.seen.settings.permissions.deny;
        for (const rule of ["write_file(*)", "command(*)", "mcp(*)"]) if (!deny.includes(rule)) err("guest", `agy is started without the deny rule ${rule}`);
        if (gm.seen.settings.permissions.allow.some((x) => /^(write_file|command|mcp)/.test(x))) err("guest", "agy is given a write, command or MCP allow rule");
      }

      expectRefusal("codex turn that never completed", guest(["ask", "--seat", "codex", "--cwd", proj], { FAKE_MODE: "nofinish" }), true);
      expectRefusal("codex turn without an answer", guest(["ask", "--seat", "codex", "--cwd", proj], { FAKE_MODE: "empty" }), true);
      expectRefusal("agy round that ended in an error", guest(["ask", "--seat", "gemini", "--cwd", proj], { FAKE_MODE: "fail" }), true);
      expectRefusal("a guest starting a guest", guest(["ask", "--seat", "codex", "--cwd", proj], { SK_GUEST: "1" }));
      expectRefusal("an empty brief", guest(["ask", "--seat", "codex", "--cwd", proj], {}, " \n"));
      expectRefusal("a write flag", guest(["ask", "--seat", "codex", "--cwd", proj, "--write", "out"]));
      expectRefusal("an unknown seat", guest(["ask", "--seat", "claude", "--cwd", proj]));
      mkdirSync(join(proj, ".codex"));
      writeFileSync(join(proj, ".codex", "config.toml"), "");
      expectRefusal("a project with its own Codex config", guest(["ask", "--seat", "codex", "--cwd", proj]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

// --- 6d. PR watcher (pkg/pr-wait.mjs) ---
// It runs unattended under a monitor, so its contract is checked on every run: it only reads
// from GitHub, reports what is new and nothing twice, keeps the author's own comments and CI
// bots out, exits with the documented code for each state, and refuses a second watcher. `gh`
// is a fake (a Node script serving the PR from a JSON file), so GitHub is never called.

{
  const script = join(PKG, "pr-wait.mjs");
  if (!existsSync(script)) err("pr-wait", "pkg/pr-wait.mjs is missing");
  else {
    const src = read(script);
    if (/\bmutation\b|"-X"|"--method"|"--input"|"--admin"/.test(src)) err("pr-wait", "pkg/pr-wait.mjs contains a write call (a GraphQL mutation, -X, --method, --input or --admin): the watcher only reads");
    if (/^import .* from ["'](?!fs|os|path|child_process)[^"']+["']/m.test(src)) err("pr-wait", "pkg/pr-wait.mjs imports something other than fs, os, path and child_process");
    const dir = mkdtempSync(join(tmpdir(), "sk-pr-wait-check-"));
    try {
      cpSync(script, join(dir, "pr-wait.mjs")); // a bare copy, as in the plugin cache
      const fixture = join(dir, "pr.json");
      const log = join(dir, "gh-log.jsonl");
      writeFileSync(join(dir, "fake-gh.mjs"), `import { appendFileSync, readFileSync } from "fs";
const a = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(a) + "\\n");
const s = JSON.parse(readFileSync(process.env.FAKE_GH_STATE, "utf-8"));
const out = (v) => { process.stdout.write(JSON.stringify(v)); process.exit(0); };
const missing = () => { process.stderr.write("gh: Not Found (HTTP 404)\\n"); process.exit(1); };
if (a[0] !== "api") missing();
if (a[1] === "graphql") {
  if (s.threads === "fail") { process.stderr.write("GraphQL: Resource not accessible (HTTP 403)\\n"); process.exit(1); }
  out({ data: { repository: { pullRequest: { reviewThreads: { nodes: s.threads.map((t) => ({ isResolved: t.resolved, comments: { nodes: [{ url: t.url }] } })) } } } } });
}
const [path, query = ""] = a[1].split("?");
if (/[?&]page=([2-9]|\\d\\d)/.test("?" + query)) out(path.endsWith("/check-runs") ? { check_runs: [] } : []);
if (path === "user") out({ login: "me" });
if (/\\/rules\\/branches\\//.test(path)) out(s.rules);
if (/\\/protection\\//.test(path)) missing();
if (/\\/pulls\\/7$/.test(path)) out(s.pr);
if (/\\/check-runs$/.test(path)) out({ check_runs: s.checkRuns });
if (/\\/status$/.test(path)) out({ statuses: [] });
if (/\\/issues\\/7\\/comments$/.test(path)) out(s.comments);
if (/\\/pulls\\/7\\/reviews$/.test(path)) out(s.reviews);
if (/\\/pulls\\/7\\/comments$/.test(path)) out([]);
if (/\\/pulls\\/7\\/files$/.test(path)) out([]);
if (/\\/compare\\//.test(path)) out({ behind_by: 0, files: [] });
missing();
`);
      const head = "a".repeat(40);
      const s = {
        pr: { state: "open", merged: false, draft: false, html_url: "https://github.com/o/r/pull/7", head: { sha: head }, base: { ref: "main", sha: "b".repeat(40) }, user: { login: "author1" }, mergeable_state: "clean" },
        rules: [{ type: "required_status_checks", parameters: { required_status_checks: [{ context: "ci" }] } }],
        checkRuns: [{ name: "ci", status: "in_progress", conclusion: null, html_url: "https://ci/1", app: { slug: "github-actions" } }],
        comments: [{ id: 1, user: { login: "alice", type: "User" }, body: "an old comment", html_url: "https://c/1" }],
        reviews: [],
        threads: [{ resolved: false, url: "https://t/1" }],
      };
      const env = { ...process.env, SK_PR_WAIT_GH: join(dir, "fake-gh.mjs"), FAKE_GH_STATE: fixture, FAKE_GH_LOG: log, XDG_STATE_HOME: join(dir, "state") };
      const wait = (args) => {
        writeFileSync(fixture, JSON.stringify(s));
        const r = spawnSync(process.execPath, [join(dir, "pr-wait.mjs"), ...args], { cwd: dir, encoding: "utf-8", timeout: 60000, env });
        return { status: r.status, out: r.stdout || "" };
      };
      const once = (...extra) => wait(["7", "--repo", "o/r", "--once", ...extra]);
      const expect = (label, r, code, has = [], hasNot = []) => {
        if (r.status !== code) err("pr-wait", `${label}: expected exit ${code}, got ${r.status}: ${r.out.trim()}`);
        for (const t of has) if (!r.out.includes(t)) err("pr-wait", `${label}: output lacks "${t}": ${r.out.trim()}`);
        for (const t of hasNot) if (r.out.includes(t)) err("pr-wait", `${label}: output has "${t}": ${r.out.trim()}`);
      };

      for (const [label, args] of [["no PR", ["--once"]], ["not a PR", ["abc", "--repo", "o/r"]], ["a bad --until", ["7", "--repo", "o/r", "--until", "soon"]], ["a write flag", ["7", "--repo", "o/r", "--merge"]]]) {
        expect(label, wait(args), 2);
      }
      if (existsSync(log)) err("pr-wait", "gh was called for arguments that had to be refused");

      expect("first run (baseline)", once(), 3, ["#7 status on aaaaaaa", "1 pending", "1 unresolved thread"], ["comment from alice"]);
      s.comments.push(
        { id: 2, user: { login: "bob", type: "User" }, body: "<!-- hidden --> please rename this", html_url: "https://c/2" },
        { id: 3, user: { login: "author1", type: "User" }, body: "my own note", html_url: "https://c/3" },
        { id: 4, user: { login: "github-actions[bot]", type: "Bot" }, body: "deploy preview ready", html_url: "https://c/4" },
      );
      expect("a new comment", once(), 3, ["comment from bob: please rename this https://c/2"], ["author1", "github-actions", "alice", "hidden"]);
      expect("the same comment again", once(), 3, [], ["comment from bob"]);
      s.checkRuns[0] = { ...s.checkRuns[0], status: "completed", conclusion: "success" };
      expect("checks just finished (not yet stable)", once(), 3, ["status on"], ["ready on"]);
      expect("green with an unresolved thread", once(), 1, ["blocked on aaaaaaa: 1 unresolved thread: https://t/1"]);
      s.threads[0].resolved = true;
      expect("ready", once(), 0, ["ready on aaaaaaa", "required 1/1 green"]);
      expect("waiting for a review bot", once("--wait-for", "coderabbit"), 3, ["coderabbit pending"]);
      s.reviews.push({ id: 9, user: { login: "coderabbitai[bot]", type: "Bot" }, state: "COMMENTED", body: "LGTM", commit_id: head, html_url: "https://r/9" });
      expect("the review bot finished", once("--wait-for", "coderabbit"), 0, ["coderabbit finished on aaaaaaa", "ready on"]);
      s.reviews.push({ id: 10, user: { login: "carol", type: "User" }, state: "CHANGES_REQUESTED", body: "not like this", html_url: "https://r/10" });
      expect("changes requested", once(), 1, ["review from carol (changes requested)", "blocked on aaaaaaa: changes requested by carol"]);
      s.reviews.pop();
      s.threads = "fail";
      expect("threads unreadable", once(), 0, ["ready on", "threads unknown"]);
      s.checkRuns[0] = { ...s.checkRuns[0], conclusion: "failure" };
      expect("a failed required check", once(), 1, ["required check failed: ci https://ci/1"]);
      s.pr.merged = true;
      expect("merged", once(), 0, ["merged: https://github.com/o/r/pull/7"]);
      writeFileSync(join(dir, "state", "sk-pr-wait", "o__r__7.pid"), String(process.pid));
      expect("a second watcher", once(), 2, ["already watches"]);

      for (const line of read(log).trim().split("\n")) {
        const argv = JSON.parse(line);
        if (argv[0] !== "api" || argv.some((x) => /^(-X|--method|--input)$/.test(x)) || argv.some((x) => /\bmutation\b/.test(x))) err("pr-wait", `gh was called with something other than a read: ${line}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

// --- 7. Ratchets: reported so they only go down ---

{
  let emDashes = 0;
  for (const rel of listFilesRel(PKG)) if (rel.endsWith(".md")) emDashes += (read(join(PKG, rel)).match(/\u2014/g) || []).length;
  if (emDashes > 0) warn("em-dashes (3.7)", `${emDashes} in pkg/ markdown`);
  // Emphasis words are an uncalibrated effort signal; state the rule and its reason instead.
  // Table rows and code blocks are skipped: severity labels (OK / WARN / CRITICAL) live there.
  let boosters = 0;
  for (const rel of listFilesRel(PKG)) {
    if (!rel.endsWith(".md")) continue;
    let fenced = false;
    for (const line of read(join(PKG, rel)).split("\n")) {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
      if (fenced || /^\s*\|/.test(line)) continue;
      boosters += (line.match(/\b(ALWAYS|MUST|CRITICAL|IMPORTANT)\b/g) || []).length;
    }
  }
  if (boosters > 0) warn("boosters", `${boosters} emphasis words (ALWAYS, MUST, CRITICAL, IMPORTANT) in pkg/ markdown prose`);
  warn("listing (2.2, 2.3)", `${listingChars} characters of always-loaded command and skill descriptions`);
}

// --- 8. Dynamic checks: install, update, plugin validation ---

// stdin is empty on purpose: every run passes --yes or --dry-run, so a prompt would hang the test.
function runCli(args, cwd) {
  return spawnSync(process.execPath, [join(PKG, "cli.mjs"), ...args], { cwd, input: "", encoding: "utf-8", timeout: 120000 });
}

function scratch(fn) {
  const dir = mkdtempSync(join(tmpdir(), "sk-check-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function snapshot(dir) {
  const out = {};
  for (const rel of listFilesRel(dir)) out[rel] = readFileSync(join(dir, rel), "latin1");
  return out;
}

const SIDECAR = ".sk-new";
const readManifest = (dir) => JSON.parse(read(join(dir, ".claude", ".sk-manifest.json")));
const writeManifest = (dir, m) => writeFileSync(join(dir, ".claude", ".sk-manifest.json"), JSON.stringify(m, null, 2) + "\n");

if (!staticOnly) {
  // init: docs/ and CLAUDE.md only. It fills gaps, never replaces a file, and is safe to re-run.
  scratch((tmp) => {
    const ownDoc = join(tmp, "docs", "README.md");
    mkdirSync(dirname(ownDoc), { recursive: true });
    writeFileSync(ownDoc, "mine\n");

    const init = runCli(["init", "."], tmp);
    if (init.status !== 0) return err("init", `cli.mjs init exited ${init.status}: ${init.stderr.trim()}`);
    for (const sub of ["commands", "skills", "agents"]) {
      if (existsSync(join(tmp, ".claude", sub))) err("init", `init copied ${sub} into the project`);
    }
    if (read(ownDoc) !== "mine\n") err("init", "init replaced a doc the project already had");
    for (const rel of listFilesRel(join(PKG, "docs"))) {
      if (!existsSync(join(tmp, "docs", rel))) err("init", `docs/${rel} was not scaffolded`);
    }
    if (!existsSync(join(tmp, "CLAUDE.md"))) err("init", "init did not create CLAUDE.md");
    const manifest = readManifest(tmp);
    if (manifest.channel !== "plugin") err("init", "manifest does not record the plugin channel");
    if (manifest.version !== JSON.parse(read(join(ROOT, "package.json"))).version) err("init", `manifest version ${manifest.version} is not the package version`);
    if ("docs/README.md" in manifest.files) err("init", "a doc the project already had was recorded as SK-managed");
    if (!manifest.files["docs/templates/task-prd.md"]) err("init", "manifest has no per-file hashes for the shipped docs");
    if (Object.keys(manifest.files).some((f) => f.startsWith(".claude/"))) err("init", "manifest lists .claude/ files");

    const before = snapshot(join(tmp, "docs"));
    const again = runCli(["init", "."], tmp);
    if (again.status !== 0 || JSON.stringify(snapshot(join(tmp, "docs"))) !== JSON.stringify(before)) err("init", "re-running init changed docs/");

    // update: refreshes untouched shipped docs, keeps edited ones with a sidecar, leaves the project's own alone.
    const edited = join(tmp, "docs", "templates", "task-prd.md");
    const untouched = join(tmp, "docs", "sop", "creating-a-task.md");
    appendFileSync(edited, "\nUSER EDIT\n");
    writeFileSync(untouched, "an older release of this SOP\n");
    const m1 = readManifest(tmp);
    m1.files["docs/sop/creating-a-task.md"] = createHash("sha256").update("an older release of this SOP\n", "latin1").digest("hex").slice(0, 16);
    m1.files["docs/sop/retired.md"] = createHash("sha256").update("old sop\n", "latin1").digest("hex").slice(0, 16);
    writeFileSync(join(tmp, "docs", "sop", "retired.md"), "old sop\n");
    writeManifest(tmp, m1);
    appendFileSync(join(tmp, "CLAUDE.md"), "\nUSER BUILD COMMANDS\n");

    const dry = runCli(["update", ".", "--dry-run"], tmp);
    if (dry.status !== 0) err("update", `dry run exited ${dry.status}: ${dry.stderr.trim()}`);
    if (!read(untouched).includes("older release")) err("update", "--dry-run wrote a file");

    const update = runCli(["update", ".", "--yes"], tmp);
    if (update.status !== 0) err("update", `update exited ${update.status}: ${update.stderr.trim()}`);
    if (read(ownDoc) !== "mine\n") err("update", "update replaced a doc the project already had");
    if (!read(edited).includes("USER EDIT")) err("update", "update overwrote an edited template");
    if (!existsSync(edited + SIDECAR)) err("update", "no sidecar was written for an edited template");
    if (read(untouched) !== read(join(PKG, "docs", "sop", "creating-a-task.md"))) err("update", "an untouched older doc was not refreshed");
    if (existsSync(untouched + SIDECAR)) err("update", "a sidecar was written for a file the user did not edit");
    if (existsSync(join(tmp, "docs", "sop", "retired.md"))) err("update", "an untouched doc SK no longer ships was not removed");
    if (!read(join(tmp, "CLAUDE.md")).includes("USER BUILD COMMANDS")) err("update", "an edited CLAUDE.md was overwritten");
    else if (!existsSync(join(tmp, "CLAUDE.sk.md"))) err("update", "an edited CLAUDE.md was kept but no CLAUDE.sk.md was written");
    for (const sub of ["commands", "skills", "agents"]) {
      if (existsSync(join(tmp, ".claude", sub))) err("update", `update copied ${sub} into the project`);
    }
    const m2 = readManifest(tmp);
    if (m2.channel !== "plugin") err("update", "update dropped the plugin channel");
    if ("docs/README.md" in m2.files) err("update", "update recorded the project's own doc as SK-managed");

    // Accepting a sidecar makes the file pristine again.
    writeFileSync(edited, readFileSync(edited + SIDECAR));
    rmSync(edited + SIDECAR);
    runCli(["update", ".", "--yes"], tmp);
    if (existsSync(edited + SIDECAR)) err("update", "a sidecar reappeared after the user accepted SK's version");

    // --force takes SK's version of an edited file.
    appendFileSync(edited, "\nUSER EDIT\n");
    runCli(["update", ".", "--yes", "--force"], tmp);
    if (read(edited).includes("USER EDIT")) err("update", "--force did not replace an edited file");
    if (existsSync(edited + SIDECAR)) err("update", "--force left a stale sidecar behind");
  });

  // migrate: a project where SK <= 2.x copied commands, agents and skills into .claude/.
  // SK's files go, the user's stay, docs/ and CLAUDE.md are untouched, and update works after.
  scratch((tmp) => {
    for (const sub of ["commands/sk", "agents", "skills"]) cpSync(join(PKG, ".claude", sub), join(tmp, ".claude", sub), { recursive: true });
    cpSync(join(PKG, "docs"), join(tmp, "docs"), { recursive: true });
    cpSync(join(PKG, "CLAUDE.md"), join(tmp, "CLAUDE.md"));
    const ownAgent = join(tmp, ".claude", "agents", "my-own.md");
    const ownTask = join(tmp, "docs", "tasks", "TASK-1.md");
    writeFileSync(ownAgent, "my agent\n");
    writeFileSync(ownTask, "my task\n");
    writeFileSync(join(tmp, ".claude", ".sk-source"), "/somewhere/sk\n");
    const edited = join(tmp, "docs", "templates", "task-prd.md");
    appendFileSync(edited, "\nUSER EDIT\n");
    // A 2.x manifest: channel files, per-file hashes, including the pre-edit hash of the edited template.
    const files = {};
    for (const sub of [".claude/commands/sk", ".claude/agents", ".claude/skills", "docs/templates", "docs/sop", "docs/reference"]) {
      for (const rel of listFilesRel(join(PKG, sub))) files[`${sub}/${rel}`] = createHash("sha256").update(read(join(PKG, sub, rel)), "latin1").digest("hex").slice(0, 16);
    }
    files["CLAUDE.md"] = createHash("sha256").update(read(join(PKG, "CLAUDE.md")), "latin1").digest("hex").slice(0, 16);
    writeManifest(tmp, { version: "2.4.0", claudeMd: "sk", profile: "full", channel: "files", files });

    const blocked = runCli(["init", "."], tmp);
    if (blocked.status === 0) err("migrate", "init ran on top of a file-copy install instead of asking for migrate");

    const migrate = runCli(["migrate", ".", "--yes"], tmp);
    if (migrate.status !== 0) return err("migrate", `cli.mjs migrate exited ${migrate.status}: ${migrate.stderr.trim()}`);
    if (existsSync(join(tmp, ".claude", "commands", "sk"))) err("migrate", ".claude/commands/sk/ was not removed");
    if (existsSync(join(tmp, ".claude", "skills", "git-worktrees"))) err("migrate", "SK's skills were not removed");
    if (!existsSync(ownAgent)) err("migrate", "a user-added agent was deleted");
    if (!existsSync(ownTask) || !read(edited).includes("USER EDIT")) err("migrate", "docs/ was not preserved");
    if (!existsSync(join(tmp, "CLAUDE.md"))) err("migrate", "CLAUDE.md was deleted");
    if (existsSync(join(tmp, ".claude", ".sk-source"))) err("migrate", ".sk-source was left behind");
    const m = readManifest(tmp);
    if (m.channel !== "plugin") err("migrate", "manifest does not record the plugin channel");
    if (Object.keys(m.files).some((f) => f.startsWith(".claude/"))) err("migrate", "manifest still lists .claude/ files");

    const again = runCli(["migrate", ".", "--yes"], tmp);
    if (again.status !== 0) err("migrate", "re-running migrate on a migrated project failed");
    const update = runCli(["update", ".", "--yes"], tmp);
    if (update.status !== 0) err("migrate", `update after migrate exited ${update.status}: ${update.stderr.trim()}`);
    if (!read(edited).includes("USER EDIT")) err("migrate", "update after migrate overwrote an edited template");
    if (!existsSync(edited + SIDECAR)) err("migrate", "update after migrate did not write a sidecar for the edited template");
  });

  // The plugin ships the CLI (pkg/cli.mjs), so /sk:scaffold runs it from the plugin
  // cache, where only the contents of pkg/ exist: no package.json, no enclosing pkg/ folder.
  scratch((cache) => {
    cpSync(PKG, cache, { recursive: true });
    scratch((tmp) => {
      const run = (args) => spawnSync(process.execPath, [join(cache, "cli.mjs"), ...args], { cwd: tmp, input: "", encoding: "utf-8", timeout: 120000 });
      const init = run(["init", ".", "--yes"]);
      if (init.status !== 0) return err("plugin-cli", `cli.mjs init from a plugin-layout copy exited ${init.status}: ${(init.stderr || init.stdout || "").trim().slice(0, 300)}`);
      if (!existsSync(join(tmp, "docs", "templates", "task-prd.md"))) err("plugin-cli", "init from the plugin copy did not scaffold docs/templates");
      if (!existsSync(join(tmp, "CLAUDE.md"))) err("plugin-cli", "init from the plugin copy did not create CLAUDE.md");
      const expectedVersion = JSON.parse(read(join(ROOT, "package.json"))).version;
      if (readManifest(tmp).version !== expectedVersion) err("plugin-cli", `manifest version is ${readManifest(tmp).version}, expected ${expectedVersion}`);
      appendFileSync(join(tmp, "docs", "templates", "task-prd.md"), "\nUSER EDIT\n");
      const update = run(["update", ".", "--yes"]);
      if (update.status !== 0) err("plugin-cli", `update from the plugin copy exited ${update.status}: ${(update.stderr || "").trim().slice(0, 300)}`);
      if (!read(join(tmp, "docs", "templates", "task-prd.md")).includes("USER EDIT")) err("plugin-cli", "update from the plugin copy overwrote an edited template");
    });
  });

  // The git-worktrees skill's setup command must actually work (plan item 1.1):
  // run the documented `git worktree add` line in a scratch repository.
  {
    const skill = read(join(skillsDir, "git-worktrees", "SKILL.md"));
    const documented = skill.match(/^\s*(git worktree add .*)$/m)?.[1];
    if (/git checkout -b/.test(skill.replace(/Do not run `git checkout -b`[^\n]*/g, ""))) {
      err("worktrees", "git-worktrees checks the branch out before adding the worktree, which git refuses");
    }
    if (!documented) err("worktrees", "git-worktrees has no `git worktree add` setup command");
    else {
      const tmp3 = mkdtempSync(join(tmpdir(), "sk-check-"));
      try {
        const git = (args, cwd) => spawnSync("git", args, { cwd, encoding: "utf-8" });
        const repo = join(tmp3, "proj");
        git(["init", "-q", "-b", "main", repo], tmp3);
        git(["-c", "user.name=sk", "-c", "user.email=sk@example.com", "commit", "-q", "--allow-empty", "-m", "init"], repo);
        const args = documented
          .replace("{project-name}", "proj")
          .replace(/\{task-name\}/g, "task")
          .replace("{base}", "main")
          .split(/\s+/)
          .slice(1);
        const added = git(args, repo);
        if (added.status !== 0) err("worktrees", `documented setup command fails: ${added.stderr.trim()}`);
        else if (git(["branch", "--show-current"], join(tmp3, "proj-task")).stdout.trim() !== "feature/task") {
          err("worktrees", "documented setup command did not create the worktree on the feature branch");
        }
      } finally {
        rmSync(tmp3, { recursive: true, force: true });
      }
    }
  }

  const claude = spawnSync("claude plugin validate . --strict", { cwd: ROOT, encoding: "utf-8", shell: true });
  if (claude.error || /not recognized|not found/i.test(claude.stderr || "")) {
    console.log("[INFO] claude CLI not on PATH -- skipped plugin validation");
  } else if (claude.status !== 0) {
    const detail = (claude.stdout + claude.stderr).split("\n").filter((l) => /❯/.test(l)).map((l) => l.replace(/[^\x20-\x7E]/g, "").trim()).join(" | ");
    err("plugin", `claude plugin validate failed: ${detail}`);
  }
}

// --- Report ---

for (const w of warnings) console.log(`[WARN] ${w}`);
for (const e of errors) console.log(`[ERROR] ${e}`);
console.log();
console.log(`${actual.commands} commands, ${actual.skills} skills, ${actual.agents} agents checked`);
if (errors.length > 0) {
  console.log(`[ERROR] ${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(1);
}
console.log(`[OK] no errors, ${warnings.length} warning(s)`);
