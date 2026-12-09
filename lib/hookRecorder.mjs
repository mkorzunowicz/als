// lib/hookRecorder.mjs
//
// The recorder for plain Claude Code: each hook payload (stdin JSON from
// UserPromptSubmit, PostToolUse, PostToolUseFailure, Stop) becomes the event
// lines `facts.mjs` reads, appended to `<project>/.agent/als/events/<session>.jsonl`.
// The tsyk overlay writes the same lines from its own engine events.
//
// It keeps a command's verb and class, a file's path inside the project, a
// skill's name, whether a call failed, and a check's counts read from the
// runner's own summary. Never arguments, output or prompts (a prompt only as
// its length). What a payload does not say is left out, not guessed: a
// successful shell call is exit 0 because Claude Code reports a non-zero exit
// as a failure; a file edit has no exit code at all.

import fs from "node:fs";
import path from "node:path";

import { digestOutput } from "./checkDigest.mjs";
import { CHECK_CLASSES, commandFacts, safe } from "./commands.mjs";

export const ALS_VERSION = 1;
const ENGINE = "claude-code";
const SHELL_TOOLS = new Set(["Bash"]);

/** A path inside the project, or "<outside>". */
function fileFact(file, projectDir) {
  if (typeof file !== "string" || !file) return undefined;
  const rel = path.relative(projectDir, path.resolve(projectDir, file));
  return rel.startsWith("..") || path.isAbsolute(rel) ? "<outside>" : rel;
}

/** The text a call printed or failed with, for the check digest only. */
function outputOf(p) {
  if (typeof p.error === "string") return p.error;
  const r = p.tool_response;
  if (typeof r === "string") return r;
  return [r?.stdout, r?.stderr].filter((s) => typeof s === "string").join("\n");
}

function toolLines(p, projectDir) {
  const input = p.tool_input ?? {};
  const id = p.tool_use_id ?? null;
  const command = SHELL_TOOLS.has(p.tool_name) && typeof input.command === "string" ? input.command : null;
  const cmd = command ? commandFacts(command) : null;
  const file = fileFact(input.file_path ?? input.notebook_path ?? input.path, projectDir);
  const tool = {
    kind: "tool",
    id,
    tool: String(p.tool_name),
    ...(cmd ? { cmd } : {}),
    ...(file ? { file } : {}),
    ...(p.tool_name === "Skill" && typeof input.skill === "string" ? { skill: safe(input.skill) } : {}),
  };
  const failed = p.hook_event_name === "PostToolUseFailure" || p.tool_response?.interrupted === true;
  const exit = failed ? /Exit code (\d+)/.exec(String(p.error ?? ""))?.[1] : null;
  const exitCode = command ? (failed ? (exit ? Number(exit) : null) : 0) : undefined;
  const digest = cmd && CHECK_CLASSES.has(cmd.class) ? digestOutput(outputOf(p)) : null;
  const result = {
    kind: "tool.result",
    id,
    ok: !failed,
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(digest ? { check: { pass: digest.failed === 0 && !failed, failed: digest.failed, passed: digest.passed } } : {}),
  };
  return [tool, result];
}

/**
 * The event lines one hook payload stands for (none for a hook it does not use).
 * @param {any} p the hook's stdin JSON
 * @param {{ projectDir: string, now?: () => number }} opts
 */
export function linesFor(p, { projectDir, now = Date.now }) {
  if (!p || typeof p.session_id !== "string") return [];
  let facts;
  switch (p.hook_event_name) {
    case "UserPromptSubmit":
      facts = [{ kind: "turn.started", promptChars: typeof p.prompt === "string" ? p.prompt.length : null }];
      break;
    case "PostToolUse":
    case "PostToolUseFailure":
      facts = toolLines(p, projectDir);
      break;
    case "Stop":
      facts = [{ kind: "turn.completed" }];
      break;
    default:
      facts = [];
  }
  const ts = now();
  return facts.map((f) => ({ v: ALS_VERSION, ts, logId: p.session_id, engine: ENGINE, model: null, ...f }));
}

/**
 * Append one payload's lines under the project. Never throws: a recorder that
 * breaks the session it records is worse than a gap.
 * @param {string} stdin
 * @param {{ projectDir: string, now?: () => number }} opts
 */
export function recordHook(stdin, opts) {
  try {
    const lines = linesFor(JSON.parse(stdin), opts);
    if (!lines.length) return;
    const dir = path.join(opts.projectDir, ".agent/als/events");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${path.basename(lines[0].logId)}.jsonl`);
    fs.appendFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  } catch {
    // Bad input or an unwritable project: skip this one.
  }
}
