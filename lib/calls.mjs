// lib/calls.mjs
//
// One tool call as the facts kept about it, shared by every reader of Claude
// Code's calls (the hook recorder, the transcript reader): the tool, a
// command's verb, a file's path inside the project, a skill's name, and how a
// check went, read from the runner's own summary.

import path from "node:path";

import { digestOutput } from "./checkDigest.mjs";
import { CHECK_CLASSES, commandFacts, safe, shellReads } from "./commands.mjs";

/** @typedef {import("./facts.mjs").Fact} Fact */

/** A path inside the project with `/` separators, as catalog patterns are written, or "<outside>". */
export function fileFact(file, projectDir) {
  if (typeof file !== "string" || !file) return undefined;
  const rel = path.relative(projectDir, path.resolve(projectDir, file));
  return rel.startsWith("..") || path.isAbsolute(rel) ? "<outside>" : rel.split(path.sep).join("/");
}

/** The project files a shell line reads (shellReads), as project paths; files outside the project are left out. */
export function readsFact(command, projectDir) {
  return shellReads(command)
    .map((f) => fileFact(f, projectDir))
    .filter((f) => f && f !== "<outside>");
}

/**
 * A tool call before its result.
 * @returns {Fact}
 */
export function callFact(name, input = {}, projectDir, ts = 0) {
  const file = fileFact(input.file_path ?? input.notebook_path ?? input.path, projectDir);
  const shell = name === "Bash" && typeof input.command === "string";
  const reads = shell ? readsFact(input.command, projectDir) : [];
  return {
    ts,
    tool: String(name),
    ...(shell ? { cmd: commandFacts(input.command) } : {}),
    ...(reads.length ? { reads } : {}),
    ...(file ? { file } : {}),
    ...(name === "Skill" && typeof input.skill === "string" ? { skill: safe(input.skill) } : {}),
    // That the call is for an issue (a handoff filed under one), never which.
    ...(input.issue != null && input.issue !== false ? { issue: true } : {}),
  };
}

/**
 * How a check call went, from what it printed, or null when it is no check or
 * the output carries no runner summary. A failed call never passes.
 * @param {Fact} fact @param {string} output @param {boolean} ok
 */
export function checkOf(fact, output, ok) {
  if (!fact.cmd || !CHECK_CLASSES.has(fact.cmd.class)) return null;
  const digest = digestOutput(output);
  return digest ? { pass: digest.failed === 0 && ok, failed: digest.failed, passed: digest.passed } : null;
}
