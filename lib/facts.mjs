// server/als/facts.mjs
//
// What each session did, as the facts the analysis reads, from two sources:
// the recorder's files (`.agent/als/events/<id>.jsonl`, with outcomes) and,
// for the sessions it never saw, the chat logs (`.agent/sessions/<id>.jsonl`),
// which name every tool call but not how it ended.
//
// The chat logs hold full commands and paths; they are reduced here to the same
// facts the recorder keeps (a command's verb, a project-relative path), so
// nothing read from them carries a prompt, an argument or output onward.

import fs from "node:fs";
import path from "node:path";

import { commandFacts, safe, shellReads } from "./commands.mjs";

/** @typedef {{ pass: boolean, failed: number | null, passed: number | null }} CheckOutcome */
/** @typedef {{ input: number | null, output: number | null, cacheRead: number | null, cacheWrite: number | null }} TokenUse */
/** @typedef {{ ts: number, tool: string, cmd?: { class: string, head: string, piped: boolean }, file?: string, skill?: string, issue?: boolean, reads?: string[], ok?: boolean | null, check?: CheckOutcome }} Fact */
/**
 * How a session went. `checks`, `tokens` and `costUsd` come only from the
 * recorder, so they are null for a session read from its chat log; `rework`
 * and `reverts` are read from the tool calls, which both sources have.
 * @typedef {{
 *   checks: { runs: number, failed: number, last: "pass" | "fail" | null } | null,
 *   tokens: TokenUse | null,
 *   costUsd: number | null,
 *   rework: number,
 *   reverts: number,
 * }} Outcome
 */
/** @typedef {{ id: string, engine: string | null, startedAt: number, source: "als" | "chat", facts: Fact[], outcome: Outcome }} Session */

/** Tool names whose `target` is a shell line, across engines. */
const SHELL_TOOLS = new Set(["Bash", "Run", "shell", "bash"]);
/** Tool names whose `target` is a file path. */
const FILE_TOOLS = new Set(["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"]);
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
/** Tools that commit. */
const COMMIT_TOOLS = new Set(["mcp__app__commit", "mcp__app__publish"]);
// `npm run git` is the project's wrapper, whose verb is not kept; it is used
// for commits and pushes, and a push after an edit is rare enough to count.
const COMMIT_CMD = /^(git commit|npm run git)$/;
const REVERT_CMD = /^git (revert|restore|reset)$/;

/**
 * Rework: files edited again after a commit in the same session, each counted
 * once. Reverts: `git revert`, `restore` or `reset` runs.
 * @param {Fact[]} facts
 */
export function reworkOf(facts) {
  const committed = new Set();
  const pending = new Set();
  const reworked = new Set();
  let reverts = 0;
  for (const f of facts) {
    if (COMMIT_TOOLS.has(f.tool) || (f.cmd && COMMIT_CMD.test(f.cmd.head))) {
      for (const file of pending) committed.add(file);
      pending.clear();
    } else if (f.cmd && REVERT_CMD.test(f.cmd.head)) {
      reverts += 1;
    } else if (EDIT_TOOLS.has(f.tool) && f.file && f.file !== "<outside>") {
      if (committed.has(f.file)) reworked.add(f.file);
      pending.add(f.file);
    }
  }
  return { rework: reworked.size, reverts };
}

/** A sum over the values that are numbers, or null when none are. */
function sumOf(values) {
  const numbers = values.filter((n) => typeof n === "number");
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : null;
}

/**
 * A path inside the project with `/` separators, with a chat's worktree prefix
 * dropped so every chat's edits line up, or "<outside>".
 */
export function projectPath(file, projectDir) {
  if (typeof file !== "string" || !file) return undefined;
  const rel = path.isAbsolute(file) ? path.relative(projectDir, file) : file;
  if (rel.startsWith("..") || path.isAbsolute(rel)) return "<outside>";
  return rel.split(path.sep).join("/").replace(/^\.agent\/worktrees\/[^/]+\//, "");
}

function readLines(file) {
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A half-written last line from a run still going.
    }
  }
  return out;
}

const jsonlIds = (dir) => {
  try {
    return fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((n) => n.slice(0, -".jsonl".length));
  } catch {
    return [];
  }
};

/** @returns {Session} */
function fromRecorder(id, rows, projectDir) {
  /** @type {Fact[]} */
  const facts = [];
  const byId = new Map();
  for (const r of rows) {
    if (r.kind === "tool") {
      const fact = {
        ts: r.ts,
        tool: r.tool,
        ...(r.cmd ? { cmd: { piped: false, ...r.cmd } } : {}),
        ...(r.file ? { file: projectPath(r.file, projectDir) } : {}),
        ...(r.skill ? { skill: r.skill } : {}),
        ...(r.issue ? { issue: true } : {}),
        ...(Array.isArray(r.reads) && r.reads.length ? { reads: r.reads.map((p) => projectPath(p, projectDir)) } : {}),
      };
      facts.push(fact);
      if (r.id) byId.set(r.id, fact);
    } else if (r.kind === "tool.result" && byId.has(r.id)) {
      byId.get(r.id).ok = r.ok;
      if (r.check) byId.get(r.id).check = r.check;
    }
  }
  const checks = facts.filter((f) => f.check).map((f) => f.check);
  const turns = rows.filter((r) => r.kind === "turn.completed");
  const tokens = turns.map((r) => r.tokens).filter(Boolean);
  const tokenSum = (key) => sumOf(tokens.map((t) => t[key]));
  /** @type {Outcome} */
  const outcome = {
    checks: {
      runs: checks.length,
      failed: checks.filter((c) => !c.pass).length,
      last: checks.length ? (checks.at(-1).pass ? "pass" : "fail") : null,
    },
    tokens: tokens.length
      ? { input: tokenSum("input"), output: tokenSum("output"), cacheRead: tokenSum("cacheRead"), cacheWrite: tokenSum("cacheWrite") }
      : null,
    costUsd: sumOf(turns.map((r) => r.costUsd)),
    ...reworkOf(facts),
  };
  return { id, engine: rows.find((r) => r.engine)?.engine ?? null, startedAt: rows[0]?.ts ?? 0, source: "als", facts, outcome };
}

/** @returns {Session} */
function fromChatLog(id, rows, projectDir) {
  /** @type {Fact[]} */
  const facts = [];
  for (const r of rows) {
    if (r.type !== "tool" || typeof r.name !== "string") continue;
    const fact = { ts: r.ts, tool: r.name };
    if (SHELL_TOOLS.has(r.name) && r.target) {
      fact.cmd = commandFacts(r.target);
      const reads = shellReads(r.target).map((p) => projectPath(p, projectDir)).filter((p) => p && p !== "<outside>");
      if (reads.length) fact.reads = reads;
    }
    if (FILE_TOOLS.has(r.name) && r.target) fact.file = projectPath(r.target, projectDir);
    // The overlay names a Skill call in its target (older logs left it empty).
    if (r.name === "Skill" && r.target) fact.skill = safe(r.target);
    facts.push(fact);
  }
  /** @type {Outcome} */
  const outcome = { checks: null, tokens: null, costUsd: null, ...reworkOf(facts) };
  return { id, engine: null, startedAt: rows.find((r) => r.ts)?.ts ?? 0, source: "chat", facts, outcome };
}

/** One line per refusal of the gate: a refused call never runs, so neither recorder sees it. */
export const REFUSALS = ".agent/als/refusals.jsonl";

/**
 * The gate's refusals since `sinceMs` (lib/hooks.mjs writes them): a refused
 * call never ran, so this is the only record of it.
 * @param {{ projectDir: string, sinceMs?: number }} opts
 * @returns {Array<{ ts: number, session: string, rule: string, level: string }>}
 */
export function readRefusals({ projectDir, sinceMs = 0 }) {
  const file = path.join(projectDir, REFUSALS);
  if (!fs.existsSync(file)) return [];
  return readLines(file).filter((r) => typeof r.rule === "string" && r.ts >= sinceMs);
}

/**
 * Every session of the project since `sinceMs`, oldest first. A session the
 * recorder saw is read from its file; the chat log only fills the rest.
 * @param {{ projectDir: string, sinceMs?: number }} opts
 * @returns {Session[]}
 */
export function readSessions({ projectDir, sinceMs = 0 }) {
  const alsDir = path.join(projectDir, ".agent/als/events");
  const chatDir = path.join(projectDir, ".agent/sessions");
  const recorded = new Set(jsonlIds(alsDir));
  const sessions = [
    ...[...recorded].map((id) => fromRecorder(id, readLines(path.join(alsDir, `${id}.jsonl`)), projectDir)),
    ...jsonlIds(chatDir)
      .filter((id) => !recorded.has(id))
      .map((id) => fromChatLog(id, readLines(path.join(chatDir, `${id}.jsonl`)), projectDir)),
  ];
  return sessions.filter((s) => s.facts.length && s.startedAt >= sinceMs).sort((a, b) => a.startedAt - b.startedAt);
}
