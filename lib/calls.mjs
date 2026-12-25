// lib/calls.mjs
//
// One tool call as the facts kept about it, shared by every reader of Claude
// Code's calls (the hook recorder, the transcript reader): the tool, a
// command's verb, a file's path inside the project, a skill's name, and how a
// check went, read from the runner's own summary.

import fs from "node:fs";

import { digestOutput } from "./checkDigest.mjs";
import { CHECK_CLASSES, commandFacts, safe, shellReads } from "./commands.mjs";
import { projectPath } from "./projectPath.mjs";
import { shellWrites } from "./shellWrites.mjs";

/** @typedef {import("./facts.mjs").Fact} Fact */

/** The project files a shell line reads (shellReads), as project paths; files outside the project are left out. */
export function readsFact(command, projectDir) {
  return shellReads(command)
    .map((f) => projectPath(f, projectDir))
    .filter((f) => f && f !== "<outside>");
}

const MAX_SCRIPT_BYTES = 100_000;

/** A script's text, when it lies outside the project: one written to be run once. The project's own scripts are its tools. */
function throwawayScript(file, projectDir) {
  try {
    if (projectPath(file, projectDir) !== "<outside>") return null;
    // A pipe or a device has no size, and reading it may never end.
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_SCRIPT_BYTES) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

const isFolder = (file) => !!fs.statSync(file, { throwIfNoEntry: false })?.isDirectory();

/**
 * The project files a shell line changes (shellWrites), as the facts kept about them: `edits` in place, `writes` whole.
 * @param {string} command @param {string} projectDir
 * @param {{ cwd?: string | null, openScripts?: boolean }} [opts] `cwd`: where the shell is: the project when left out, null when unknown. `openScripts`: also
 *   read a script it runs from outside the project; only while the call is happening, since the file changes later.
 * @returns {{ edits?: string[], writes?: string[] }}
 */
export function changesFact(command, projectDir, opts) {
  return readShell(command, projectDir, opts).changes;
}

/** What a line changes, and the folder it leaves the shell in. @param {string} command @param {string} projectDir @param {{ cwd?: string | null, openScripts?: boolean }} [opts] */
function readShell(command, projectDir, { cwd, openScripts = false } = {}) {
  /** @type {ReturnType<typeof shellWrites>} */
  let found = { changes: [], dir: null };
  try {
    found = shellWrites(command, {
      dir: cwd === undefined ? projectDir : cwd,
      ...(openScripts ? { readScript: (f) => throwawayScript(f, projectDir), isFolder } : {}),
    });
  } catch {
    // A line too odd to read must not cost the call its other rules.
  }
  const files = found.changes.map((c) => ({ how: c.how, file: projectPath(c.file, projectDir) })).filter((c) => c.file && c.file !== "<outside>");
  const of = (how) => [...new Set(files.filter((c) => c.how === how).map((c) => c.file))];
  const [edits, writes] = [of("edit"), of("write")];
  return { changes: { ...(edits.length ? { edits } : {}), ...(writes.length ? { writes } : {}) }, dir: found.dir };
}

/**
 * The changes of one shell call after another, for a recorder that isn't told the shell's folder. Claude's shell keeps
 * a `cd` for the next call, unless the call failed or the folder is outside the project's.
 * @param {string} projectDir where the shell starts
 */
export function followShell(projectDir) {
  /** @type {string | null} */
  let cwd = projectDir;
  /** @type {string | null} */
  let before = cwd;
  return {
    /** @param {string} command @returns {Pick<Fact, "edits" | "writes">} */
    changes(command) {
      const { changes, dir } = readShell(command, projectDir, { cwd });
      before = cwd;
      cwd = dir === null || dir === projectDir || dir.startsWith(`${projectDir}/`) ? dir : projectDir;
      return changes;
    },
    /** The last call failed, so the shell stayed where it was. */
    failed() {
      cwd = before;
    },
  };
}

/**
 * A tool call before its result.
 * @param {string} name @param {any} input @param {string} projectDir @param {number} ts
 * @param {{ cwd?: string | null, openScripts?: boolean, changes?: boolean }} [opts] as in changesFact; `changes: false` leaves
 *   out the files a shell line changes, for a reader that won't look at them
 * @returns {Fact}
 */
export function callFact(name, input = {}, projectDir, ts = 0, opts) {
  const file = projectPath(input.file_path ?? input.notebook_path ?? input.path, projectDir);
  const shell = name === "Bash" && typeof input.command === "string";
  const reads = shell ? readsFact(input.command, projectDir) : [];
  return {
    ts,
    tool: String(name),
    ...(shell ? { cmd: commandFacts(input.command) } : {}),
    ...(reads.length ? { reads } : {}),
    ...(shell && opts?.changes !== false ? changesFact(input.command, projectDir, opts) : {}),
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
