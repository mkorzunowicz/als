/**
 * The Claude Code recorder (als/lib/hookRecorder, `als record`): a hook payload
 * on stdin becomes the same event lines the analysis reads, so a session run in
 * plain Claude Code shows on the knowledge map like any other.
 *
 * The rule under test: only facts are kept (a command's verb, a project path,
 * how a check went), never arguments, output or prompts; and what the payload
 * does not say is left out, not guessed.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { linesFor } from "../lib/hookRecorder.mjs";
import { readSessions } from "../lib/facts.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const project = "/work/app";
const base = { session_id: "s1", cwd: project, transcript_path: "/tmp/t.jsonl" };

describe("linesFor", () => {
  it("a shell command keeps its verb and class, and a passing check its counts", () => {
    const lines = linesFor(
      {
        ...base,
        hook_event_name: "PostToolUse",
        tool_name: "Bash",
        tool_use_id: "t1",
        tool_input: { command: "GH_TOKEN=ghp_abcdefabcdefabcdefabcdef npm test -- --grep secret" },
        tool_response: { stdout: "Tests: 12 passed, 12 total\n", stderr: "", interrupted: false },
      },
      { projectDir: project, now: () => 5 },
    );
    assert.deepEqual(lines, [
      { v: 1, ts: 5, logId: "s1", engine: "claude-code", model: null, kind: "tool", id: "t1", tool: "Bash", cmd: { class: "test", head: "npm test", piped: false } },
      { v: 1, ts: 5, logId: "s1", engine: "claude-code", model: null, kind: "tool.result", id: "t1", ok: true, exitCode: 0, check: { pass: true, failed: 0, passed: 12 } },
    ]);
    assert.doesNotMatch(JSON.stringify(lines), /ghp_|secret|grep/);
  });

  it("a failed call is not ok, with the exit code its error names and the check it failed", () => {
    const [, result] = linesFor(
      {
        ...base,
        hook_event_name: "PostToolUseFailure",
        tool_name: "Bash",
        tool_use_id: "t2",
        tool_input: { command: "npx tsc --noEmit" },
        error: "Exit code 2\nsrc/a.ts(3,1): error TS2322: Type 'x' is not assignable.\nFound 1 error in src/a.ts:3\n",
      },
      { projectDir: project, now: () => 6 },
    );
    assert.equal(result.ok, false);
    assert.equal(result.exitCode, 2);
    assert.equal(result.check.pass, false);
  });

  it("keeps a file as its path inside the project, a skill by name, and output of a non-check never", () => {
    const edit = linesFor({ ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "e", tool_input: { file_path: `${project}/src/main/ipc.ts`, old_string: "a", new_string: "b" }, tool_response: {} }, { projectDir: project, now: () => 1 });
    assert.equal(edit[0].file, "src/main/ipc.ts");
    assert.equal(edit[1].ok, true);
    assert.equal(edit[1].exitCode, undefined);
    const outside = linesFor({ ...base, hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "r", tool_input: { file_path: "/etc/hosts" }, tool_response: {} }, { projectDir: project, now: () => 1 });
    assert.equal(outside[0].file, "<outside>");
    const skill = linesFor({ ...base, hook_event_name: "PostToolUse", tool_name: "Skill", tool_use_id: "k", tool_input: { skill: "tdd" }, tool_response: {} }, { projectDir: project, now: () => 1 });
    assert.equal(skill[0].skill, "tdd");
    const cat = linesFor({ ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "c", tool_input: { command: "cat old.log" }, tool_response: { stdout: "Tests: 1 failed, 1 total" } }, { projectDir: project, now: () => 1 });
    assert.equal(cat[1].check, undefined);
  });

  it("a prompt is kept as its length, the end of a turn as a marker, anything else not at all", () => {
    assert.deepEqual(linesFor({ ...base, hook_event_name: "UserPromptSubmit", prompt: "secret plan" }, { projectDir: project, now: () => 1 }).map((l) => [l.kind, l.promptChars]), [["turn.started", 11]]);
    assert.deepEqual(linesFor({ ...base, hook_event_name: "Stop" }, { projectDir: project, now: () => 1 }).map((l) => l.kind), ["turn.completed"]);
    assert.deepEqual(linesFor({ ...base, hook_event_name: "Notification", message: "x" }, { projectDir: project, now: () => 1 }), []);
  });
});

describe("`als record`", () => {
  it("appends to the session's file under the project, which readSessions then reads with outcomes", () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "als-r-"));
    const run = (payload) =>
      execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), "record"], {
        input: JSON.stringify({ session_id: "s9", cwd: projectDir, ...payload }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
      });
    run({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "e1", tool_input: { file_path: `${projectDir}/src/a.ts` }, tool_response: {} });
    run({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "b1", tool_input: { command: "npm test" }, tool_response: { stdout: "# pass 3\n# fail 1\n" } });
    run({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "b2", cwd: path.join(projectDir, "src"), tool_input: { command: "sed -i 's/a/b/' a.ts; echo x > new.ts" }, tool_response: {} });
    // The payload comes after the call, so its cwd is where the line's own cd ended up.
    run({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "b3", cwd: path.join(projectDir, "src"), tool_input: { command: "cd src && sed -i 's/a/b/' a.ts" }, tool_response: {} });
    run({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "b4", cwd: path.join(projectDir, "src"), tool_input: { command: `cd ${projectDir}/src && sed -i 's/a/b/' a.ts` }, tool_response: {} });
    const [s] = readSessions({ projectDir });
    assert.equal(s.facts[3].edits, undefined, "a start it can't know is left out");
    assert.deepEqual(s.facts[4].edits, ["src/a.ts"]);
    assert.deepEqual([s.facts[2].edits, s.facts[2].writes], [["src/a.ts"], ["src/new.ts"]], "files changed through the shell");
    assert.equal(s.id, "s9");
    assert.deepEqual(s.outcome.checks, { runs: 1, failed: 1, last: "fail" });
  });

  it("never fails the hook: bad input exits 0 and writes nothing", () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "als-r-"));
    execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), "record"], { input: "not json", env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir } });
    assert.equal(fs.existsSync(path.join(projectDir, ".agent/als")), false);
  });
});

describe("`als session`", () => {
  it("prints the latest session as a numbered timeline with its outcome, for the retro to read", () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "als-s-"));
    const run = (id, payload) =>
      execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), "record"], {
        input: JSON.stringify({ session_id: id, cwd: projectDir, ...payload }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
      });
    run("old", { hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "r", tool_input: { file_path: "README.md" }, tool_response: {} });
    run("new", { hook_event_name: "PostToolUse", tool_name: "Skill", tool_use_id: "k", tool_input: { skill: "tdd" }, tool_response: {} });
    run("new", { hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "e", tool_input: { file_path: "src/a.ts" }, tool_response: {} });
    run("new", { hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_use_id: "b", tool_input: { command: "npm test" }, error: "Exit code 1\n# pass 3\n# fail 1\n" });
    run("new", { hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "s", tool_input: { command: "sed -i s/a/b/ src/a.ts" }, tool_response: {} });
    const out = execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), "session", "--project", projectDir], { encoding: "utf8" });
    assert.match(out, /session new/);
    assert.match(out, /1\s+Skill\s+tdd/);
    assert.match(out, /2\s+Edit\s+src\/a\.ts/);
    assert.match(out, /3\s+Bash\s+npm test\s+failed.*1 failed/);
    assert.match(out, /checks: 1 run, 1 failed/);
    assert.match(out, /4\s+Bash\s+sed\s+changes src\/a\.ts/);
    assert.doesNotMatch(out, /README/);
    const old = execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), "session", "old", "--project", projectDir], { encoding: "utf8" });
    assert.match(old, /Read\s+README\.md/);
  });
});
