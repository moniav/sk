#!/usr/bin/env node
// pr-wait.mjs: watch one GitHub pull request and print one line per real event.
//
//   node pr-wait.mjs <pr> [--repo owner/name] [--until green|ready|any-change] [--interval 30]
//                    [--wait-for <reviewer>]... [--once]
//
// <pr> is a PR number or a PR URL. Without --repo, the repository comes from the URL or from
// the `origin` remote of the current folder. Stdout carries only events, one line each, so a
// monitor wakes the agent once per real event; progress goes to stderr.
//
// --until
//   green       the gating checks passed on the current head: the base branch's required
//               checks, or every check when none are required (or they cannot be read)
//   ready       green, every --wait-for reviewer finished on the head, and nothing blocks a
//               merge: no unresolved thread, no outstanding "changes requested", not a draft,
//               not BEHIND (default)
//   any-change  stop after the first poll that prints an event
// --wait-for    a review bot or person (part of a login or a check name, e.g. coderabbit) that
//               must finish on the current head before the PR counts as ready; repeatable
// --once        poll once, print any events and one `status` line, and exit
//
// Exit codes
//   0  the --until condition is met, or the PR merged
//   1  it cannot be met without action: a gating check failed, the branch conflicts with its
//      base, the PR closed, `ready` is blocked, or GitHub stayed unreachable
//   2  bad arguments, an unknown PR, or another pr-wait already watches this PR
//   3  --once only: nothing to act on yet, keep waiting
//
// The first run for a PR records what already exists and reports only what comes after, so
// handle the current state (the `status` line of a --once run) before watching. State lives in
// $XDG_STATE_HOME/sk-pr-wait (default ~/.local/state/sk-pr-wait), so a restarted watcher reports
// what arrived while none ran. The script only reads: it never comments, pushes or merges.
//
// Node.js 18 or later, no dependencies, runs from a bare copy of this file. Needs an
// authenticated GitHub CLI (`gh`); SK_PR_WAIT_GH names another program to call instead.
// Adapted from the pr-wait script in t3dotgg/tstack (MIT), https://github.com/t3dotgg/tstack,
// rewritten for Node on GitHub's REST API, with its vendor-specific review bots made generic.

import { spawnSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const STATUS_BOTS = ["github-actions", "vercel", "netlify", "railway", "cloudflare"];
const STALE_STATE_MS = 6 * 3600 * 1000;
const MAX_FAILED_POLLS = 10;
const MAX_PAGES = 10;
const TRANSIENT = /HTTP (5\d\d|429)|rate limit|timed? ?out|connection (reset|refused)|EOF|temporar|could not resolve host|TLS handshake/i;
const RANK = { fail: 4, cancel: 3, pending: 2, pass: 1, skipping: 0 };
const FAILED = new Set(["fail", "cancel"]);

const log = (msg) => process.stderr.write(`pr-wait: ${msg}\n`);
// Fatal messages go to stdout so a monitor shows the agent why the watcher stopped.
const fail = (msg, code = 2) => {
  process.stdout.write(`pr-wait: ${msg}\n`);
  process.exit(code);
};
const sleep = (seconds) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);

// --- gh -------------------------------------------------------------------------------------

class GhError extends Error {
  constructor(message, transient) {
    super(message);
    this.transient = transient;
  }
}

const GH = (() => {
  const p = process.env.SK_PR_WAIT_GH;
  if (!p) return ["gh"];
  return /\.(mjs|cjs|js)$/i.test(p) ? [process.execPath, p] : [p];
})();

function gh(args) {
  let delay = 2;
  for (let attempt = 0; ; attempt++) {
    const r = spawnSync(GH[0], [...GH.slice(1), ...args], { encoding: "utf-8", shell: false, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (r.error) throw new GhError(`could not start gh: ${r.error.message}`, false);
    if (r.status === 0) return r.stdout;
    const lines = (r.stderr || "").trim().split(/\r?\n/);
    const message = lines[lines.length - 1] || `gh exited ${r.status}`;
    const transient = TRANSIENT.test(r.stderr || "");
    if (!transient || attempt >= 2) throw new GhError(message, transient);
    log(`gh ${args.slice(0, 2).join(" ")}: ${message}; retry in ${delay}s`);
    sleep(delay);
    delay *= 2;
  }
}

const api = (path) => JSON.parse(gh(["api", path]));

// A REST list, page by page (`--paginate` can stop after the first page through some proxies).
function pages(path, key) {
  const out = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const items = key ? body[key] || [] : body;
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

// --- Text -----------------------------------------------------------------------------------

const plain = (body) => (body || "").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
function snippet(body, limit = 100) {
  const text = plain(body).replace(/\s+/g, " ").trim();
  return text.length <= limit ? text : text.slice(0, limit - 3) + "...";
}
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// --- Arguments ------------------------------------------------------------------------------

function parseArgs(argv) {
  const a = { until: "ready", interval: 30, waitFor: [], once: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) fail(`${flag} needs a value`);
      return argv[++i];
    };
    if (flag === "--repo") a.repo = value();
    else if (flag === "--until") a.until = value();
    else if (flag === "--interval") a.interval = Number(value());
    else if (flag === "--wait-for") a.waitFor.push(value().toLowerCase());
    else if (flag === "--once") a.once = true;
    else if (flag === "-h" || flag === "--help") {
      process.stdout.write("usage: pr-wait.mjs <pr> [--repo owner/name] [--until green|ready|any-change] [--interval 30] [--wait-for <reviewer>]... [--once]\n");
      process.exit(0);
    } else if (flag.startsWith("-")) fail(`unknown argument ${flag}; this script only reads and takes --repo, --until, --interval, --wait-for, --once`);
    else rest.push(flag);
  }
  if (!["green", "ready", "any-change"].includes(a.until)) fail(`--until is green, ready or any-change, not '${a.until}'`);
  if (!Number.isFinite(a.interval) || a.interval < 10 || a.interval > 3600) fail("--interval is in seconds, between 10 and 3600");
  if (rest.length !== 1 || !rest[0].trim()) fail("give exactly one PR number or PR URL. Did a variable expand to nothing?");
  const raw = rest[0].trim();
  const url = /^https?:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)(?:[/?#]\S*)?$/.exec(raw);
  const num = /^#?(\d+)$/.exec(raw);
  if (url) {
    a.repo = a.repo || url[1];
    a.pr = Number(url[2]);
  } else if (num) a.pr = Number(num[1]);
  else fail(`'${raw}' is not a PR number or PR URL`);
  if (a.pr <= 0) fail(`'${raw}' is not a valid PR number`);
  if (!a.repo) {
    const r = spawnSync("git", ["remote", "get-url", "origin"], { encoding: "utf-8", shell: false, windowsHide: true });
    const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec((r.stdout || "").trim());
    if (!m) fail("no --repo given and the origin remote of this folder is not on github.com");
    a.repo = m[1];
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(a.repo)) fail(`'${a.repo}' is not owner/name`);
  return a;
}

// --- State and lock -------------------------------------------------------------------------

const stateDir = () => join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "sk-pr-wait");

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

// One watcher per PR. A pid file stands in for a lock: a live pid in it means another watcher.
function lock(base) {
  const file = `${base}.pid`;
  const pid = Number((existsSync(file) && readFileSync(file, "utf-8").trim()) || 0);
  if (pid && pid !== process.pid && alive(pid)) {
    fail(`pid ${pid} already watches this PR, so this watcher exits to avoid duplicate events. If no events reach you from it, stop that process and start again.`);
  }
  writeFileSync(file, String(process.pid));
  process.on("exit", () => {
    try {
      if (readFileSync(file, "utf-8").trim() === String(process.pid)) rmSync(file, { force: true });
    } catch {}
  });
}

function loadState(file) {
  try {
    if (Date.now() - statSync(file).mtimeMs > STALE_STATE_MS) return null; // an old session: start fresh
    return JSON.parse(readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

// --- The watcher ----------------------------------------------------------------------------

class Watcher {
  constructor(a) {
    Object.assign(this, a);
    mkdirSync(stateDir(), { recursive: true });
    const base = join(stateDir(), `${a.repo.replace("/", "__")}__${a.pr}`);
    lock(base);
    this.file = `${base}.json`;
    const state = loadState(this.file);
    this.baseline = state === null; // first run for this PR: record what exists, report nothing
    this.state = state || { reported: [], base_sha: null, merge_state: null, snapshot: null };
    this.reported = new Set(this.state.reported);
    this.printed = new Set();
    this.required = undefined;
    this.viewer = undefined;
    this.threadsWarned = false;
  }

  save() {
    this.state.reported = [...this.reported].sort();
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }

  say(line) {
    if (this.printed.has(line)) return;
    this.printed.add(line);
    process.stdout.write(`#${this.pr} ${line}\n`);
  }

  emit(key, line) {
    if (this.reported.has(key)) return;
    this.reported.add(key);
    if (!this.baseline) {
      this.events++;
      this.say(line);
    }
  }

  finish(code, lines = []) {
    for (const line of lines) this.say(line);
    this.save();
    process.exit(code);
  }

  waitMatch(text) {
    const t = (text || "").toLowerCase();
    return this.waitFor.find((w) => t.includes(w)) || null;
  }

  // Required check names on the base branch, from rulesets and classic branch protection.
  // Knowing them up front means a required check that has not started counts as pending.
  // null: they could not be read (protection often needs admin rights), so every check gates.
  requiredChecks(base) {
    const names = new Set();
    let known = true;
    const branch = encodeURIComponent(base);
    const sources = [
      [`repos/${this.repo}/rules/branches/${branch}`, (b) => b.filter((r) => r.type === "required_status_checks").flatMap((r) => (r.parameters?.required_status_checks || []).map((c) => c.context))],
      [`repos/${this.repo}/branches/${branch}/protection/required_status_checks`, (b) => [...(b.contexts || []), ...(b.checks || []).map((c) => c.context)]],
    ];
    for (const [path, pick] of sources) {
      try {
        for (const name of pick(api(path))) names.add(name);
      } catch (e) {
        if (!/HTTP 404/.test(e.message)) {
          known = false;
          log(`could not read required checks from ${path}: ${e.message}`);
        }
      }
    }
    return names.size || known ? names : null;
  }

  fetchChecks(head) {
    const checks = new Map();
    const put = (name, row) => {
      const cur = checks.get(name);
      if (!cur || RANK[row.bucket] > RANK[cur.bucket]) checks.set(name, row);
    };
    for (const run of pages(`repos/${this.repo}/commits/${head}/check-runs`, "check_runs")) {
      let bucket = "fail";
      if (run.status !== "completed") bucket = "pending";
      else if (run.conclusion === "success" || run.conclusion === "neutral") bucket = "pass";
      else if (run.conclusion === "skipped") bucket = "skipping";
      else if (run.conclusion === "cancelled") bucket = "cancel";
      put(run.name, { bucket, link: run.html_url || "", app: run.app?.slug || "" });
    }
    for (const s of api(`repos/${this.repo}/commits/${head}/status`).statuses || []) {
      const bucket = s.state === "success" ? "pass" : s.state === "pending" ? "pending" : "fail";
      put(s.context, { bucket, link: s.target_url || "", app: "" });
    }
    return checks;
  }

  // Unresolved review threads: GraphQL only, so null when GraphQL is unavailable.
  unresolvedThreads() {
    const [owner, name] = this.repo.split("/");
    const query = "query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100) { nodes { isResolved comments(first: 1) { nodes { url } } } } } } }";
    try {
      const body = JSON.parse(gh(["api", "graphql", "-f", `query=${query}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${this.pr}`]));
      return body.data.repository.pullRequest.reviewThreads.nodes.filter((t) => !t.isResolved).map((t) => t.comments.nodes[0]?.url || "(thread)");
    } catch (e) {
      if (!this.threadsWarned) log(`could not read review threads (${e.message}); check them by hand`);
      this.threadsWarned = true;
      return null;
    }
  }

  baseOverlap(oldSha, newSha) {
    try {
      const mine = new Set(pages(`repos/${this.repo}/pulls/${this.pr}/files`).map((f) => f.filename));
      const moved = (api(`repos/${this.repo}/compare/${oldSha}...${newSha}`).files || []).map((f) => f.filename);
      return [...new Set(moved.filter((f) => mine.has(f)))].sort();
    } catch (e) {
      log(`could not compare base commits: ${e.message}`);
      return [];
    }
  }

  behind(base, baseSha, head) {
    try {
      const n = api(`repos/${this.repo}/compare/${baseSha}...${head}`).behind_by;
      return Number.isInteger(n) ? `; ${plural(n, "commit")} behind ${base}` : "";
    } catch {
      return "";
    }
  }

  poll() {
    this.events = 0;
    let pr;
    try {
      pr = api(`repos/${this.repo}/pulls/${this.pr}`);
    } catch (e) {
      if (/HTTP 404/.test(e.message)) fail(`cannot read ${this.repo}#${this.pr}: ${e.message}`);
      throw e;
    }
    if (pr.merged) this.finish(0, [`merged: ${pr.html_url}`]);
    if (pr.state === "closed") this.finish(1, [`closed without merging: ${pr.html_url}`]);

    const head = pr.head.sha;
    const short = head.slice(0, 7);
    const base = pr.base.ref;
    if (this.viewer === undefined) {
      try { this.viewer = api("user").login; } catch { this.viewer = null; }
    }
    if (this.required === undefined) {
      this.required = this.requiredChecks(base);
      const gate = this.required === null ? "unknown, so every check gates" : [...this.required].sort().join(", ") || "none set, so every check gates";
      log(`watching ${this.repo}#${this.pr} until ${this.until}; required checks: ${gate}`);
    }
    const mine = new Set([pr.user?.login, this.viewer].filter(Boolean));
    const checks = this.fetchChecks(head);
    const comments = pages(`repos/${this.repo}/issues/${this.pr}/comments`);
    const reviews = pages(`repos/${this.repo}/pulls/${this.pr}/reviews`);
    const lineComments = pages(`repos/${this.repo}/pulls/${this.pr}/comments`);
    const unresolved = this.unresolvedThreads();

    // Gating checks: the required ones, or every check except a --wait-for reviewer's own.
    const watched = new Map([...checks].filter(([name, c]) => !this.waitMatch(name) && !this.waitMatch(c.app)));
    const requiredSet = this.required && this.required.size ? this.required : null;
    const gate = requiredSet || new Set(watched.keys());
    const label = requiredSet ? "required check" : "check";
    const bucket = (name) => checks.get(name)?.bucket || "pending";
    const failLines = [];
    for (const name of [...gate].sort()) {
      if (!FAILED.has(bucket(name))) continue;
      const link = checks.get(name).link;
      failLines.push(`${label} failed: ${name} ${link}`.trim());
      this.emit(`fail:${head}:${name}:${link}`, failLines[failLines.length - 1]);
    }
    const gateDone = [...gate].every((n) => bucket(n) !== "pending");
    const allDone = gateDone && [...watched.values()].every((c) => c.bucket !== "pending");
    // Checks appear a few seconds after a push. Two identical polls of one head guard against
    // calling a half-registered set of checks finished.
    const snap = JSON.stringify([...watched].map(([n, c]) => [n, c.bucket]).sort());
    const stable = this.state.snapshot?.head === head && this.state.snapshot.checks === snap;
    this.state.snapshot = { head, checks: snap };
    const green = gateDone && stable && failLines.length === 0;

    // People and bots talking. Edits are never events; CI and deploy bots speak through checks.
    const statusBot = (u) => u?.type === "Bot" && STATUS_BOTS.some((b) => (u.login || "").toLowerCase().includes(b));
    for (const c of comments) {
      if (mine.has(c.user?.login) || statusBot(c.user)) continue;
      this.emit(`c:${c.id}`, `comment from ${c.user?.login || "ghost"}: ${snippet(c.body)} ${c.html_url}`);
    }
    const latest = new Map(); // the latest deciding review per reviewer
    for (const r of reviews) {
      const who = r.user?.login || "ghost";
      if (mine.has(who)) continue;
      if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) latest.set(who, r.state);
      if (r.state === "APPROVED" || r.state === "CHANGES_REQUESTED" || (r.body || "").trim()) {
        this.emit(`r:${r.id}`, `review from ${who} (${r.state.toLowerCase().replace("_", " ")}): ${snippet(r.body)} ${r.html_url}`);
      }
    }
    const changesRequested = [...latest].filter(([, s]) => s === "CHANGES_REQUESTED").map(([w]) => w).sort();
    for (const c of lineComments) {
      const who = c.user?.login || "ghost";
      if (mine.has(who)) continue;
      const where = c.line ? `${c.path}:${c.line}` : c.path;
      this.emit(`rc:${c.id}`, `${c.in_reply_to_id ? "thread reply" : "new thread"} from ${who} on ${where}: ${snippet(c.body)} ${c.html_url}`);
    }

    // --wait-for reviewers on the current head: a review of the head commit, finished checks of
    // their own, or a summary comment that names the head.
    const waitStatus = [];
    let allReviewed = true;
    for (const w of this.waitFor) {
      const own = [...checks].filter(([n, c]) => this.waitMatch(n) === w || this.waitMatch(c.app) === w).map(([, c]) => c);
      const reviewed = reviews.some((r) => this.waitMatch(r.user?.login) === w && r.commit_id === head);
      const named = comments.some((c) => this.waitMatch(c.user?.login) === w && (c.body || "").includes(short));
      const done = own.length ? own.every((c) => c.bucket !== "pending") : reviewed || named;
      if (!done) allReviewed = false;
      waitStatus.push(`${w} ${done ? "done" : "pending"}`);
      if (done) this.emit(`wait:${w}:${head}`, `${w} finished on ${short}`);
    }

    // Base branch and merge state.
    const baseSha = pr.base.sha;
    const oldBase = this.state.base_sha;
    if (baseSha && oldBase && baseSha !== oldBase && !this.baseline) {
      const touched = this.baseOverlap(oldBase, baseSha);
      if (touched.length) {
        const more = touched.length > 5 ? ` and ${touched.length - 5} more` : "";
        this.emit(`base:${baseSha}`, `${base} moved to ${baseSha.slice(0, 7)} and touches files in this PR: ${touched.slice(0, 5).join(", ")}${more}`);
      }
    }
    if (baseSha) this.state.base_sha = baseSha;
    const mergeState = (pr.mergeable_state || "unknown").toLowerCase();
    const dirtyLine = `merge state is DIRTY: the branch conflicts with ${base}, rebase it`;
    const behindLine = `merge state is BEHIND: update the branch from ${base} before merging`;
    if (mergeState !== "unknown") {
      if ((mergeState === "behind" || mergeState === "dirty") && this.state.merge_state !== mergeState) {
        this.emit(`merge:${mergeState}:${head}:${baseSha}`, mergeState === "dirty" ? dirtyLine : behindLine);
      }
      this.state.merge_state = mergeState;
    }

    // One summary, reused by the checks, green, ready and status lines.
    const counts = {};
    for (const c of watched.values()) counts[c.bucket] = (counts[c.bucket] || 0) + 1;
    const failedNames = [...watched].filter(([, c]) => FAILED.has(c.bucket)).map(([n]) => n).sort();
    const parts = [
      watched.size ? Object.keys(counts).sort().map((b) => `${counts[b]} ${b}`).join(", ") + (failedNames.length ? ` (${failedNames.join(", ")})` : "") : "no checks",
      requiredSet ? `required ${[...requiredSet].filter((n) => ["pass", "skipping"].includes(bucket(n))).length}/${requiredSet.size} green` : this.required === null ? "required checks unknown" : "",
      waitStatus.join(", "),
      unresolved === null ? "threads unknown" : plural(unresolved.length, "unresolved thread"),
      changesRequested.length ? `changes requested by ${changesRequested.join(", ")}` : "",
      `merge state ${mergeState}`,
      pr.draft ? "draft" : "",
    ];
    const summary = parts.filter(Boolean).join("; ");

    if (this.until !== "any-change") {
      if (mergeState === "dirty") this.finish(1, [dirtyLine]);
      if (failLines.length) this.finish(1, failLines);
      if (green && this.until === "green") {
        this.reported.add(`checks:${head}`);
        this.finish(0, [`green on ${short}: ${summary}${this.behind(base, baseSha, head)}`]);
      }
      if (green && allReviewed && this.until === "ready") {
        const blockers = [];
        if (unresolved?.length) blockers.push(`${plural(unresolved.length, "unresolved thread")}: ${unresolved.join(" ")}`);
        if (changesRequested.length) blockers.push(`changes requested by ${changesRequested.join(", ")}`);
        if (pr.draft) blockers.push("the PR is a draft");
        if (mergeState === "behind") blockers.push(`the branch is behind ${base}`);
        if (blockers.length) this.finish(1, [`blocked on ${short}: ${blockers.join("; ")}`]);
        this.reported.add(`checks:${head}`);
        this.finish(0, [`ready on ${short}: ${summary}${this.behind(base, baseSha, head)}`]);
      }
    }
    if (allDone && stable) this.emit(`checks:${head}`, `checks finished on ${short}: ${summary}`);
    if (this.until === "any-change" && this.events) this.finish(0);
    return `status on ${short}: ${summary}`;
  }

  run() {
    let failures = 0;
    for (;;) {
      let status = null;
      try {
        status = this.poll();
        failures = 0;
      } catch (e) {
        if (!(e instanceof GhError)) throw e;
        if (!e.transient || this.once) this.finish(1, [`pr-wait stopped: ${e.message}`]);
        failures++;
        log(`poll failed (${failures}/${MAX_FAILED_POLLS}): ${e.message}`);
        if (failures >= MAX_FAILED_POLLS) this.finish(1, [`pr-wait stopped: GitHub unreachable for ${failures} polls: ${e.message}`]);
      }
      if (status !== null) {
        if (this.baseline) log(`baseline recorded for ${this.repo}#${this.pr}; reporting only new events from now on`);
        this.baseline = false;
        this.save();
        if (this.once) this.finish(3, [status]);
      }
      sleep(this.interval);
    }
  }
}

new Watcher(parseArgs(process.argv.slice(2))).run();
