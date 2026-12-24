/**
 * Rules hold in every checkout of the project. Chats work in git worktrees,
 * and a project can hold a second repo (a library checked out inside it) with
 * worktrees of its own, at any path. Whichever checkout a call touches, and
 * whichever one the session runs in, it is the same project file; and what the
 * hooks log lands in the main checkout, where the map reads it and where it
 * outlives the worktree.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, it } from "node:test";

import { readRefusals, readSessions } from "../lib/facts.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ALS = path.join(here, "../bin/als.mjs");

const catalog = {
  version: 1,
  situations: [
    { id: "edit-backlog", label: "Edit the backlog", when: { tools: ["Write"], file: "^backlog/" } },
    { id: "edit-version", label: "Edit the library's version", when: { tools: ["Write"], file: "^packages/lib/package\\.json$" } },
    { id: "edit-source", label: "Edit source", when: { tools: ["Write"], file: "^src/" } },
  ],
  rules: [
    { id: "no-backlog", kind: "tripwire", level: "enforced", status: "active", title: "Backlog is issues", situation: "edit-backlog", target: "AGENTS.md", check: { never: true } },
    { id: "no-version", kind: "tripwire", level: "enforced", status: "active", title: "Versions are the release's", situation: "edit-version", target: "AGENTS.md", check: { never: true } },
    { id: "read-guide", kind: "guide", level: "enforced", status: "active", title: "Read the guide", situation: "edit-source", target: "docs/guide.md", check: { before: { tools: ["Read"], file: "^docs/guide\\.md$" } } },
  ],
};

const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** main: the project; chat: its worktree; lib: the library inside main; libChat: the library's worktree, elsewhere. */
let main, chat, lib, libChat;

before(() => {
  main = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "als-wt-")));
  chat = path.join(main, ".claude/worktrees/c1");
  lib = path.join(main, "packages/lib");
  libChat = path.join(main, ".agent/worktrees/c2/overlay");
  write(path.join(main, "docs/agents/rules.json"), JSON.stringify(catalog));
  write(path.join(main, ".gitignore"), "/packages\n/.agent\n/.claude\n");
  write(path.join(lib, "package.json"), "{}");
  for (const [repo, tree] of [[main, chat], [lib, libChat]]) {
    git(repo, "init", "-q");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "x");
    git(repo, "worktree", "add", "-q", "-b", "chat", tree);
  }
});

let session = 0;
/** The rule that refuses this Write in a new session running in `cwd`, or null. */
function refusedBy(cwd, file, reads = []) {
  const id = `s${++session}`;
  const transcript = path.join(main, ".agent", `${id}.jsonl`);
  write(transcript, reads.map((f) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "r", name: "Read", input: { file_path: f } }] } })).join("\n"));
  const out = execFileSync(process.execPath, [ALS, "gate"], {
    input: JSON.stringify({ session_id: id, cwd, transcript_path: transcript, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: file } }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    encoding: "utf8",
  });
  return out ? /\(rule ([\w-]+)/.exec(JSON.parse(out).hookSpecificOutput.permissionDecisionReason)[1] : null;
}

describe("the gate in worktrees", () => {
  it("sees a worktree's file from the main checkout, and the main checkout's from a worktree", () => {
    for (const from of [main, chat])
      for (const to of [main, chat]) assert.equal(refusedBy(from, path.join(to, "backlog/x.md")), "no-backlog", `${from} -> ${to}`);
  });

  it("sees a nested repo's file in its worktree, wherever that worktree sits", () => {
    for (const from of [main, chat])
      for (const to of [lib, libChat]) assert.equal(refusedBy(from, path.join(to, "package.json")), "no-version", `${from} -> ${to}`);
  });

  it("takes a guide read in one checkout as read in all of them", () => {
    assert.equal(refusedBy(chat, path.join(chat, "src/a.ts")), "read-guide");
    assert.equal(refusedBy(chat, path.join(chat, "src/a.ts"), [path.join(main, "docs/guide.md")]), null);
  });

  it("sees a nested repo inside a worktree when that repo is a clone or a link, not a worktree itself", () => {
    const nested = path.join(chat, "packages/lib");
    fs.mkdirSync(path.dirname(nested), { recursive: true });
    fs.symlinkSync(lib, nested);
    for (const from of [main, chat]) assert.equal(refusedBy(from, path.join(nested, "package.json")), "no-version", `link from ${from}`);
    fs.unlinkSync(nested);
    fs.mkdirSync(nested);
    git(nested, "init", "-q");
    for (const from of [main, chat]) assert.equal(refusedBy(from, path.join(nested, "package.json")), "no-version", `clone from ${from}`);
  });

  it("holds when the project is opened through a symlink", () => {
    const link = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "als-link-")), "app");
    fs.symlinkSync(main, link);
    for (const file of ["backlog/x.md", ".claude/worktrees/c1/backlog/x.md"]) assert.equal(refusedBy(link, path.join(link, file)), "no-backlog", file);
    assert.equal(refusedBy(link, path.join(main, "backlog/x.md")), "no-backlog");
  });

  it("follows a worktree whose pointer is a relative path", () => {
    const pointer = path.join(chat, ".git");
    const absolute = fs.readFileSync(pointer, "utf8");
    fs.writeFileSync(pointer, `gitdir: ${path.relative(chat, absolute.replace(/^gitdir:\s*/, "").trim())}\n`);
    assert.equal(refusedBy(main, path.join(chat, "backlog/x.md")), "no-backlog");
    fs.writeFileSync(pointer, absolute);
  });

  it("keeps files outside the project outside", () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "als-other-"));
    assert.equal(refusedBy(chat, path.join(other, "backlog/x.md")), null);
  });
});

describe("als try", () => {
  it("answers for a worktree path that does not exist, as the gate would", () => {
    const out = execFileSync(process.execPath, [ALS, "try", "Write", ".agent/worktrees/gone/backlog/x.md", "--project", main], { encoding: "utf8" });
    assert.match(out, /no-backlog/);
  });
});

describe("what the map reads", () => {
  it("has a worktree chat's refusals and sessions in the main checkout, from either one", () => {
    const since = Date.now();
    refusedBy(chat, path.join(chat, "backlog/y.md"));
    execFileSync(process.execPath, [ALS, "record"], {
      input: JSON.stringify({ session_id: "rec", cwd: chat, hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "t", tool_input: { file_path: path.join(libChat, "a.ts") } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: chat },
    });
    assert.equal(fs.existsSync(path.join(chat, ".agent/als")), false);
    for (const projectDir of [main, chat]) {
      assert.deepEqual(readRefusals({ projectDir, sinceMs: since }).map((r) => r.rule), ["no-backlog"]);
      assert.equal(readSessions({ projectDir }).find((s) => s.id === "rec")?.facts[0].file, "packages/lib/a.ts");
    }
  });
});
