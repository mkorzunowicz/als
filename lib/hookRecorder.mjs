// lib/hookRecorder.mjs
//
// The recorder for plain Claude Code: each hook payload (stdin JSON from
// UserPromptSubmit, PostToolUse, PostToolUseFailure, Stop) becomes the event
// lines `facts.mjs` reads, appended to `<project>/.agent/als/events/<session>.jsonl`
// in the main checkout, also for a session in a worktree.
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

import { callFact, checkOf } from "./calls.mjs";
import { inMainCheckout } from "./projectPath.mjs";

export const ALS_VERSION = 1;
const ENGINE = "claude-code";

/** The text a call printed or failed with, for the check digest only. */
function outputOf(p) {
  if (typeof p.error === "string") return p.error;
  const r = p.tool_response;
  if (typeof r === "string") return r;
  return [r?.stdout, r?.stderr].filter((s) => typeof s === "string").join("\n");
}

/** Where a shell call started. The payload comes after it, so its cwd is where the line's own `cd` left the shell: then it's unknown. */
const startOf = (p) => (/\b(cd|pushd|popd)\b/.test(p.tool_input?.command ?? "") ? null : p.cwd);

function toolLines(p, projectDir) {
  const id = p.tool_use_id ?? null;
  const call = callFact(p.tool_name, p.tool_input ?? {}, projectDir, 0, { cwd: startOf(p), openScripts: true });
  const { ts, ...fact } = call;
  const tool = { kind: "tool", id, ...fact };
  const failed = p.hook_event_name === "PostToolUseFailure" || p.tool_response?.interrupted === true;
  const exit = failed ? /Exit code (\d+)/.exec(String(p.error ?? ""))?.[1] : null;
  const exitCode = fact.cmd ? (failed ? (exit ? Number(exit) : null) : 0) : undefined;
  const check = checkOf(call, outputOf(p), !failed);
  const result = {
    kind: "tool.result",
    id,
    ok: !failed,
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(check ? { check } : {}),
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
    const dir = inMainCheckout(path.join(opts.projectDir, ".agent/als/events"));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${path.basename(lines[0].logId)}.jsonl`);
    fs.appendFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  } catch {
    // Bad input or an unwritable project: skip this one.
  }
}
