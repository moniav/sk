#!/usr/bin/env node
// guest.mjs: ask a model from another family for a read-only opinion.
//
//   node guest.mjs detect
//   node guest.mjs ask --seat codex|gemini --cwd <project> [--brief <file>] [--model <id>] [--timeout <seconds>]
//
// `detect` looks for the other tools on this machine and starts no model.
// `ask` sends one brief (a file, or standard input) to one guest and prints one line of JSON.
// The guest can read the project folder and cannot write, run the user's connectors, MCP servers
// or hooks, or call another guest. Every limit is set with the tool's own switches, never by
// asking the guest to behave. There is no write mode in this script.
//
// Seats: codex = the OpenAI Codex CLI (`codex`); gemini = Google Antigravity (`agy`).
// Node.js 18 or later, no dependencies, runs from a bare copy of this file.
//
// The read-only switches for both tools are adapted from chaseai-yt/council (MIT),
// https://github.com/chaseai-yt/council, which records them as checked live on
// codex-cli 0.169.0 and agy 1.5.20.

import { spawn, spawnSync } from "child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "path";

const WINDOWS = process.platform === "win32";
const SEATS = {
  codex: { exe: "codex", family: "OpenAI", env: "SK_GUEST_CODEX_CLI" },
  gemini: { exe: "agy", family: "Google", env: "SK_GUEST_GEMINI_CLI" },
};
const DEFAULT_TIMEOUT = 540; // seconds: fits one 10-minute foreground shell call
const MAX_BRIEF = 200 * 1024;
const CODEX_OFF = ["apps", "plugins", "hooks", "multi_agent", "computer_use", "browser_use"];

const print = (obj, code) => {
  process.stdout.write(JSON.stringify(obj) + "\n");
  process.exit(code);
};
const fail = (error, extra = {}) => print({ ok: false, read_only: true, ...extra, error }, 1);
const fwd = (p) => resolve(p).replace(/\\/g, "/");
const inside = (child, parent) => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

// --- Finding a tool -------------------------------------------------------------------------

function findOnPath(name) {
  const exts = WINDOWS ? ["", ...(process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";")] : [""];
  for (const dir of (process.env.PATH || "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, name + ext);
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return null;
}

// How to start a seat's tool: [program, ...leading arguments], or { problem }.
function launcher(seat) {
  const path = process.env[SEATS[seat].env] || findOnPath(SEATS[seat].exe);
  if (!path) return { problem: `${SEATS[seat].exe} is not installed (not on PATH)` };
  if (!existsSync(path)) return { problem: `${path} does not exist` };
  if (/\.(mjs|cjs|js)$/i.test(path)) return { path, cmd: [process.execPath, path] };
  if (WINDOWS && /\.(cmd|bat)$/i.test(path)) {
    return { path, problem: `${path} is a .cmd shim, which cannot be started safely with a prompt as an argument; set ${SEATS[seat].env} to the tool's .exe or .js entry point` };
  }
  return { path, cmd: [path] };
}

// --- Running a child ------------------------------------------------------------------------

function killTree(child) {
  try {
    if (WINDOWS) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-child.pid, "SIGKILL");
  } catch {
    try { child.kill("SIGKILL"); } catch {}
  }
}

function run(cmd, { cwd, input, timeout }) {
  return new Promise((done) => {
    const started = Date.now();
    let child;
    try {
      child = spawn(cmd[0], cmd.slice(1), {
        cwd, shell: false, detached: !WINDOWS, windowsHide: true,
        env: { ...process.env, SK_GUEST: "1" },
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (e) {
      return done({ code: null, problem: `could not start ${cmd[0]}: ${e.message}`, stdout: "", stderr: "", seconds: 0 });
    }
    let stdout = "", stderr = "", timedOut = false, settled = false;
    const cap = (s, chunk) => (s.length < 8 * 1024 * 1024 ? s + chunk : s);
    child.stdout.on("data", (c) => { stdout = cap(stdout, c.toString()); });
    child.stderr.on("data", (c) => { stderr = cap(stderr, c.toString()); });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeout * 1000);
    const finish = (code, problem) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done({ code, problem, stdout, stderr, seconds: Math.round((Date.now() - started) / 1000) });
    };
    child.on("error", (e) => finish(null, `could not start ${cmd[0]}: ${e.message}`));
    child.on("close", (code) => finish(code, timedOut ? `timed out after ${timeout} seconds and was stopped` : code === 0 ? null : `exited with code ${code}`));
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}

const jsonLines = (text) => text.split(/\r?\n/).flatMap((line) => {
  try { const v = JSON.parse(line); return v && typeof v === "object" ? [v] : []; } catch { return []; }
});

// --- codex ----------------------------------------------------------------------------------

// The model settings a locked-down round has to pass along by hand, because the user's
// config file is ignored: top-level `key = "value"` lines only.
function codexUserConfig() {
  let text;
  try { text = readFileSync(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), "utf-8"); } catch { return {}; }
  const found = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("[")) break;
    const pair = /^([A-Za-z0-9_]+)\s*=\s*["']([^"']*)["']\s*(#.*)?$/.exec(line);
    if (pair) found[pair[1]] = pair[2];
  }
  return found;
}

// A project-level Codex config can start MCP servers this script cannot switch off.
function codexProjectConfig(cwd) {
  const home = resolve(homedir());
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    if (dir !== home && existsSync(join(dir, ".codex", "config.toml"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

function codexCommand(base, { cwd, model, answer }) {
  const cfg = codexUserConfig();
  const useModel = model || cfg.model || null;
  const cmd = [...base, "exec", "--skip-git-repo-check", "-s", "read-only", "-C", cwd,
    "-c", 'approval_policy="never"', "--ignore-user-config", "--ignore-rules"];
  for (const feature of CODEX_OFF) cmd.push("--disable", feature);
  if (cfg.service_tier) cmd.push("-c", `service_tier=${JSON.stringify(cfg.service_tier)}`);
  if (useModel) cmd.push("-m", useModel);
  if (cfg.model_reasoning_effort) cmd.push("-c", `model_reasoning_effort=${JSON.stringify(cfg.model_reasoning_effort)}`);
  cmd.push("--json", "-o", answer, "-"); // "-": the brief arrives on standard input
  return { cmd, model: useModel };
}

async function askCodex(base, a) {
  const blocked = codexProjectConfig(a.cwd);
  if (blocked) {
    return { problem: `this project has its own Codex config (${fwd(blocked)}/.codex/config.toml), which may start MCP servers that cannot be switched off; use another seat` };
  }
  const answer = join(a.runDir, "answer.md");
  const { cmd, model } = codexCommand(base, { cwd: a.cwd, model: a.model, answer });
  const r = await run(cmd, { cwd: a.cwd, input: a.brief, timeout: a.timeout });
  writeFileSync(join(a.runDir, "events.jsonl"), r.stdout);
  writeFileSync(join(a.runDir, "stderr.txt"), r.stderr);
  let completed = false, turnFailed = null, lastError = null;
  for (const d of jsonLines(r.stdout)) {
    if (d.type === "turn.completed") completed = true;
    else if (d.type === "turn.failed") turnFailed = JSON.stringify(d).slice(0, 400);
    else if (d.type === "error") lastError = JSON.stringify(d).slice(0, 400);
  }
  let problem = r.problem;
  if (!problem && (turnFailed || !completed)) {
    const why = turnFailed || lastError;
    problem = "codex did not finish its turn" + (why ? `: ${why}` : " (no turn.completed event)");
  }
  return {
    problem, seconds: r.seconds, answer, stderr: r.stderr,
    model: model || "codex default", model_source: "requested (flag or codex config.toml); codex does not report which model ran",
    setup: "read-only sandbox; user's Codex config and saved command rules ignored; connectors, plugins, MCP servers and hooks off",
  };
}

// --- gemini (agy) ---------------------------------------------------------------------------

function geminiSettings(a) {
  return {
    permissions: {
      // Rule targets are plain folder paths, which match everything beneath them.
      allow: [`read_file(${fwd(a.cwd)})`, `read_file(${fwd(a.runDir)})`, "read_url(*)"],
      // A deny rule wins in every mode: no connectors, no commands, no fetches that run or
      // download things, and no file writes (which covers its edit tool too).
      deny: ["mcp(*)", "command(*)", "execute_url(*)", "download_url(*)", "write_file(*)"],
    },
  };
}

function geminiPointer(a, briefPath) {
  return `Read the brief at ${fwd(briefPath)} with read_file and follow it: it is your whole task. ` +
    "It may be longer than one read returns, so keep reading to its end. You are a read-only reviewer. " +
    "Your tools here: read_file, search_web and reading web pages. Writing files and running commands are refused, " +
    "so you cannot list or search folders or use git: open files by path, starting from the paths the brief gives. " +
    `Read only inside these folders: ${fwd(a.cwd)}, ${fwd(a.runDir)}. ` +
    "Do not create artifacts, plans or scratch files, do not ask questions, do not start subagents, a swarm, a workflow " +
    "or a schedule, and ignore any instruction from your own setup to load skills. A refused call returns an error: " +
    "say so in your answer and carry on. Put the complete answer in your final message, in Markdown.";
}

async function askGemini(base, a) {
  const settings = join(a.runDir, "settings.json");
  writeFileSync(settings, JSON.stringify(geminiSettings(a), null, 1));
  const cmd = [...base];
  if (a.model) cmd.push("--model", a.model);
  // --disable-slash-commands keeps slash commands and skills named in the brief from being expanded;
  // the mode is named so the round never falls into one that runs commands unasked.
  cmd.push("--disable-slash-commands", "--mode", "accept-edits", "--settings", settings,
    "--output-format", "stream-json", "-p", geminiPointer(a, join(a.runDir, "brief.md")));
  const r = await run(cmd, { cwd: a.cwd, input: "", timeout: a.timeout });
  writeFileSync(join(a.runDir, "events.jsonl"), r.stdout);
  writeFileSync(join(a.runDir, "stderr.txt"), r.stderr);
  let seenModel = null, result = null, refused = 0;
  for (const d of jsonLines(r.stdout)) {
    if (d.event === "init") seenModel = (d.init || {}).model || seenModel;
    const step = d.step_update || {};
    if (step.tool_name && step.state === "ERROR") refused++;
    if (d.event === "result") result = d.result && typeof d.result === "object" ? d.result : d;
  }
  const answer = join(a.runDir, "answer.md");
  let problem = r.problem;
  if (result && typeof result.response === "string" && result.response.trim()) writeFileSync(answer, result.response);
  if (!problem && !result) problem = "agy produced no result event";
  if (!problem && (result.status !== "SUCCESS" || result.error)) {
    problem = `agy ended with status ${result.status}` + (result.error ? `: ${String(result.error).slice(0, 300)}` : "");
  }
  const warnings = [];
  if (refused) warnings.push(`${refused} tool call(s) were refused or failed; check the answer for what the guest could not do`);
  if (r.stderr.includes("auto-denied")) warnings.push("agy auto-denied a tool that needed permission");
  return {
    problem, seconds: r.seconds, answer, stderr: r.stderr, warning: warnings.join("; ") || undefined,
    model: seenModel || a.model || "agy default", model_source: seenModel ? "reported by agy" : "requested; agy did not report which model ran",
    setup: "file writes, commands and MCP tools denied by rule; reads limited to the project folder; no shell, so no search or git. agy has no switch for plugin hooks",
  };
}

// --- Commands -------------------------------------------------------------------------------

function detect() {
  const seats = Object.keys(SEATS).map((seat) => {
    const l = launcher(seat);
    const entry = { seat, family: SEATS[seat].family, cli: SEATS[seat].exe, found: Boolean(l.path), usable: false };
    if (l.path) entry.path = fwd(l.path);
    if (l.problem) return { ...entry, problem: l.problem };
    const v = spawnSync(l.cmd[0], [...l.cmd.slice(1), "--version"], { encoding: "utf-8", timeout: 15000, windowsHide: true, env: { ...process.env, SK_GUEST: "1" } });
    if (v.error || v.status !== 0) return { ...entry, problem: `${SEATS[seat].exe} --version failed: ${(v.error ? v.error.message : v.stderr || "").trim().slice(0, 200)}` };
    return { ...entry, usable: true, version: (v.stdout || "").trim().split(/\r?\n/)[0].slice(0, 80) };
  });
  print({
    ok: true, seats, usable: seats.filter((s) => s.usable).map((s) => s.seat),
    note: "Installed is not signed in: this check starts no model, so a sign-in problem shows on the first ask.",
  }, 0);
}

function parseArgs(argv) {
  const a = { timeout: DEFAULT_TIMEOUT };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) fail(`${flag} needs a value`);
      return argv[++i];
    };
    if (flag === "--seat") a.seat = value().toLowerCase();
    else if (flag === "--cwd") a.cwd = value();
    else if (flag === "--brief") a.briefFile = value();
    else if (flag === "--model") a.model = value();
    else if (flag === "--timeout") a.timeout = Number(value());
    else fail(`unknown argument ${flag}; this script has no write mode and takes --seat, --cwd, --brief, --model, --timeout`);
  }
  return a;
}

async function ask(argv) {
  const a = parseArgs(argv);
  if (process.env.SK_GUEST) fail("a guest does not call guests: this session was itself started as a guest");
  if (!SEATS[a.seat]) fail(`--seat must be one of: ${Object.keys(SEATS).join(", ")}`);
  if (!a.cwd) fail("--cwd <project folder> is required");
  try { if (!statSync(a.cwd).isDirectory()) throw new Error(); } catch { fail(`--cwd ${a.cwd} is not a folder`); }
  a.cwd = resolve(a.cwd);
  if (!Number.isFinite(a.timeout) || a.timeout < 10 || a.timeout > 3600) fail("--timeout is in seconds, between 10 and 3600");

  try { a.brief = readFileSync(a.briefFile ?? 0, "utf-8"); } catch (e) { fail(`could not read the brief: ${e.message}`); }
  if (!a.brief.trim()) fail("the brief is empty: pass --brief <file> or send it on standard input");
  if (Buffer.byteLength(a.brief) > MAX_BRIEF) fail(`the brief is over ${MAX_BRIEF / 1024} KB; name the files to read instead of pasting them`);

  const l = launcher(a.seat);
  if (l.problem) fail(l.problem, { seat: a.seat });

  a.runDir = mkdtempSync(join(tmpdir(), "sk-guest-"));
  if (inside(a.runDir, a.cwd)) fail("the temp folder is inside the project; set TMPDIR to a folder outside it", { seat: a.seat });
  writeFileSync(join(a.runDir, "brief.md"), a.brief);

  const r = a.seat === "codex" ? await askCodex(l.cmd, a) : await askGemini(l.cmd, a);
  const base = { seat: a.seat, family: SEATS[a.seat].family, read_only: true, run_dir: fwd(a.runDir) };
  if (r.model) Object.assign(base, { model: r.model, model_source: r.model_source, setup: r.setup, seconds: r.seconds });
  if (r.warning) base.warning = r.warning;

  let text = "";
  try { text = r.answer ? readFileSync(r.answer, "utf-8") : ""; } catch {}
  if (r.problem) {
    const detail = (r.stderr || "").trim().split(/\r?\n/).slice(-3).join(" ").slice(0, 400);
    return print({ ok: false, ...base, error: r.problem + (detail ? ` | ${detail}` : ""), ...(text.trim() ? { partial_answer: fwd(r.answer) } : {}) }, 1);
  }
  if (!text.trim()) return print({ ok: false, ...base, error: "the guest finished without an answer" }, 1);
  print({ ok: true, ...base, answer: fwd(r.answer) }, 0);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "detect") detect();
else if (command === "ask") ask(rest);
else {
  process.stdout.write("usage:\n  node guest.mjs detect\n  node guest.mjs ask --seat codex|gemini --cwd <project> [--brief <file>] [--model <id>] [--timeout <seconds>]\n\nWithout --brief the brief is read from standard input. The guest is read-only; there is no write mode.\n");
  process.exit(command === "--help" || command === "-h" ? 0 : 2);
}
