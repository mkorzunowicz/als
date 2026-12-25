// lib/transcript.mjs
//
// A Claude Code session's facts, read from its own transcript (the hook
// payload's `transcript_path`): every tool call so far, reduced to what the
// analysis keeps. The hooks that act during a session (gate, stop) read this
// rather than the recorder's file, so they work wherever Claude Code runs,
// including under the tsyk overlay, which records sessions under its own ids.
// A subagent's calls (sidechain lines) are its own session and are skipped.

import fs from "node:fs";

import { callFact, checkOf } from "./calls.mjs";
import { safe } from "./commands.mjs";

/** @typedef {import("./facts.mjs").Fact} Fact */

const textOf = (content) =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("\n") : "";

/**
 * Every tool call in the transcript, in order, with `ok` and a check's outcome
 * where the result says. An unreadable transcript is an empty session.
 * @param {string} file @param {string} projectDir
 * @param {{ changes?: boolean }} [opts] as in callFact
 * @returns {Fact[]}
 */
export function transcriptFacts(file, projectDir, { changes = true } = {}) {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  /** @type {Fact[]} */
  const facts = [];
  const byId = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.isSidechain) continue;
    const ts = Date.parse(row.timestamp ?? "") || 0;
    // A skill the user started (`/retro`) is a prompt, not a tool call.
    const typed = row.type === "user" ? /<command-name>\/?([\w:-]+)<\/command-name>/.exec(textOf(row.message?.content)) : null;
    if (typed) facts.push({ ts, tool: "Skill", skill: safe(typed[1].split(":").pop()) });
    if (!Array.isArray(row.message?.content)) continue;
    for (const part of row.message.content) {
      if (part?.type === "tool_use") {
        const fact = callFact(part.name, part.input, projectDir, ts, { cwd: row.cwd, changes });
        facts.push(fact);
        byId.set(part.id, fact);
      } else if (part?.type === "tool_result" && byId.has(part.tool_use_id)) {
        const fact = byId.get(part.tool_use_id);
        fact.ok = part.is_error !== true;
        const check = checkOf(fact, textOf(part.content), fact.ok);
        if (check) fact.check = check;
      }
    }
  }
  return facts;
}
