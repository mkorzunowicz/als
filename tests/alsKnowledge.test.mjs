/**
 * The knowledge map (server/als/facts, knowledge, knowledgePage, bin/als): which
 * rules the agents were given, whether each one's situation came up, and whether
 * it was followed or broken, read from what sessions actually did.
 *
 * The rule under test: a number is only shown when the facts can back it. A rule
 * whose situation the facts cannot see is "unmeasured", one that never came up is
 * "idle"; neither is counted as followed.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { commandFacts, shellReads } from "../lib/commands.mjs";
import { callFact } from "../lib/calls.mjs";
import { readSessions } from "../lib/facts.mjs";
import { buildKnowledge, setRuleStatus } from "../lib/knowledge.mjs";
import { renderKnowledgePage } from "../lib/knowledgePage.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "als-k-"));
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

describe("commandFacts piped", () => {
  it("marks a command whose status is a filter's, and only that", () => {
    assert.equal(commandFacts("npm test 2>&1 | tail -20").piped, true);
    assert.equal(commandFacts("npm test").piped, false);
    assert.equal(commandFacts("npm test || echo failed").piped, false);
    assert.equal(commandFacts(`grep -E "a|b" file`).piped, false);
    assert.equal(commandFacts("set -o pipefail; npm test | tail").piped, false);
  });
  it("keeps the subcommand of tools whose verb is two words", () => {
    // als is one verb however it is started, so a rule on filing a lesson sees every form.
    assert.equal(commandFacts("npx als propose x --note y").head, "als propose");
    assert.equal(commandFacts("node node_modules/als/bin/als.mjs plus x").head, "als plus");
    assert.equal(commandFacts("als plus x").head, "als plus");
    assert.equal(commandFacts("gh pr create --fill").head, "gh pr");
    assert.equal(commandFacts("npx vitest run").head, "npx vitest");
    // CLIs whose verb is their first argument keep it, so its class is right.
    assert.deepEqual(commandFacts("npx expo install x"), { class: "install", head: "npx expo install", piped: false });
    assert.equal(commandFacts("npx electron-forge make").class, "build");
  });
});

// Agents often read a doc with `cat` or `sed -n` instead of the Read tool. Those reads were invisible, so
// a "read X first" rule counted as broken in sessions that followed it (4 of 20 read-design breaks).
describe("shellReads", () => {
  it("takes the files a reading command prints, and nothing else", () => {
    assert.deepEqual(shellReads("cat docs/agents/design.md"), ["docs/agents/design.md"]);
    assert.deepEqual(shellReads("sed -n 1,80p docs/a.md"), ["docs/a.md"]);
    assert.deepEqual(shellReads("sed -n -e 5p docs/a.md"), ["docs/a.md"]);
    assert.deepEqual(shellReads("head -n 40 a.md b.md | grep x"), ["a.md", "b.md"]);
    assert.deepEqual(shellReads("tail -50 log.txt"), ["log.txt"]);
    assert.deepEqual(shellReads("cd docs && cat agents/design.md"), ["docs/agents/design.md"]);
    assert.deepEqual(shellReads("nl -ba src/x.ts; less README.md"), ["src/x.ts", "README.md"]);
  });
  it("is empty for commands that do not print a file", () => {
    assert.deepEqual(shellReads("sed -i s/a/b/ x.md"), [], "an in-place edit is no read");
    assert.deepEqual(shellReads("npm test"), []);
    assert.deepEqual(shellReads("echo hi > a.md"), []);
    assert.deepEqual(shellReads("cat <<EOF > a.md"), []);
    assert.deepEqual(shellReads("cat"), []);
  });
  it("becomes the call's reads, project paths only", () => {
    assert.deepEqual(callFact("Bash", { command: "cat /p/docs/a.md /etc/passwd" }, "/p").reads, ["docs/a.md"]);
    assert.equal(callFact("Bash", { command: "ls" }, "/p").reads, undefined);
  });
});

describe("readSessions", () => {
  it("reads chat logs as facts: worktree paths made relative, commands reduced to their verb", () => {
    const projectDir = tmp();
    fs.mkdirSync(path.join(projectDir, ".agent/sessions"), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, ".agent/sessions/s1.jsonl"),
      jsonl([
        { seq: 1, ts: 1000, type: "user", text: "secret prompt" },
        { seq: 2, ts: 1001, type: "tool", name: "Read", target: `${projectDir}/.agent/worktrees/abc/docs/agents/ui-pitfalls.md` },
        { seq: 3, ts: 1002, type: "tool", name: "Edit", target: `${projectDir}/.agent/worktrees/abc/app/index.tsx` },
        { seq: 4, ts: 1003, type: "tool", name: "Bash", target: "GH_TOKEN=ghp_abcdefabcdefabcdefabcdef git push origin main" },
        { seq: 5, ts: 1004, type: "tool", name: "Read", target: "/etc/passwd" },
      ]),
    );
    const [s] = readSessions({ projectDir });
    assert.equal(s.id, "s1");
    assert.deepEqual(
      s.facts.map((f) => [f.tool, f.file ?? f.cmd?.head]),
      [
        ["Read", "docs/agents/ui-pitfalls.md"],
        ["Edit", "app/index.tsx"],
        ["Bash", "git push"],
        ["Read", "<outside>"],
      ],
    );
    assert.doesNotMatch(JSON.stringify(s), /ghp_|secret prompt|origin/);
  });

  // The overlay's chat log names a Skill call in its target; before, it was empty, so every "load skill X
  // first" rule counted as broken in every chat-log session.
  it("reads a chat log's Skill call as the skill it names", () => {
    const projectDir = tmp();
    fs.mkdirSync(path.join(projectDir, ".agent/sessions"), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, ".agent/sessions/s1.jsonl"),
      jsonl([
        { ts: 1000, type: "tool", name: "Skill", target: "code-review" },
        { ts: 1001, type: "tool", name: "Skill", target: "" },
        { ts: 1002, type: "tool", name: "Skill", target: "ghp_abcdefabcdefabcdefabcdef" },
      ]),
    );
    assert.deepEqual(readSessions({ projectDir })[0].facts.map((f) => f.skill), ["code-review", undefined, "?"]);
  });

  it("prefers the recorder's file over the chat log for the same session, and drops old sessions", () => {
    const projectDir = tmp();
    fs.mkdirSync(path.join(projectDir, ".agent/sessions"), { recursive: true });
    fs.mkdirSync(path.join(projectDir, ".agent/als/events"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, ".agent/sessions/s1.jsonl"), jsonl([{ ts: 5000, type: "tool", name: "Bash", target: "ls" }]));
    fs.writeFileSync(path.join(projectDir, ".agent/sessions/old.jsonl"), jsonl([{ ts: 10, type: "tool", name: "Bash", target: "ls" }]));
    fs.writeFileSync(
      path.join(projectDir, ".agent/als/events/s1.jsonl"),
      jsonl([
        { v: 1, ts: 5000, logId: "s1", engine: "codex", kind: "tool", id: "t1", tool: "Bash", cmd: { class: "test", head: "npm test", piped: false } },
        { v: 1, ts: 5001, logId: "s1", engine: "codex", kind: "tool.result", id: "t1", ok: false, exitCode: 1 },
      ]),
    );
    const sessions = readSessions({ projectDir, sinceMs: 1000 });
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].engine, "codex");
    assert.deepEqual(sessions[0].facts.map((f) => [f.cmd.head, f.ok]), [["npm test", false]]);
  });
});

describe("session outcomes", () => {
  it("adds up checks, tokens and cost from the recorder, and finds rework and reverts", () => {
    const projectDir = tmp();
    fs.mkdirSync(path.join(projectDir, ".agent/als/events"), { recursive: true });
    const tool = (ts, id, tool, extra = {}) => ({ v: 1, ts, logId: "s1", kind: "tool", id, tool, ...extra });
    const result = (ts, id, extra = {}) => ({ v: 1, ts, logId: "s1", kind: "tool.result", id, ok: true, exitCode: 0, ...extra });
    const git = (head) => ({ cmd: { class: "git", head, piped: false } });
    fs.writeFileSync(
      path.join(projectDir, ".agent/als/events/s1.jsonl"),
      jsonl([
        tool(1, "e1", "Edit", { file: "src/a.ts" }),
        tool(2, "e2", "Edit", { file: "src/b.ts" }),
        tool(3, "c1", "Bash", { cmd: { class: "test", head: "npm test", piped: true } }),
        result(4, "c1", { check: { pass: false, failed: 2, passed: 10 } }),
        tool(5, "g1", "Bash", git("npm run git")),
        // Edited again after the commit: rework. b.ts was not touched again.
        tool(6, "e3", "Edit", { file: "src/a.ts" }),
        tool(7, "e4", "Edit", { file: "src/a.ts" }),
        tool(8, "r1", "Bash", git("git revert")),
        tool(9, "v1", "mcp__app__verify"),
        result(10, "v1", { check: { pass: true, failed: 0, passed: 12 } }),
        { v: 1, ts: 11, logId: "s1", kind: "turn.completed", costUsd: 0.25, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } },
        { v: 1, ts: 12, logId: "s1", kind: "turn.completed", costUsd: 0.5, tokens: { input: 10, output: 20, cacheRead: null, cacheWrite: 40 } },
      ]),
    );
    const [s] = readSessions({ projectDir });
    assert.deepEqual(s.outcome, {
      checks: { runs: 2, failed: 1, last: "pass" },
      tokens: { input: 11, output: 22, cacheRead: 3, cacheWrite: 44 },
      costUsd: 0.75,
      rework: 1,
      reverts: 1,
    });
  });

  it("a chat log still shows rework and reverts, and says nothing about what it cannot see", () => {
    const projectDir = tmp();
    fs.mkdirSync(path.join(projectDir, ".agent/sessions"), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, ".agent/sessions/c1.jsonl"),
      jsonl([
        { ts: 1, type: "tool", name: "Write", target: "src/a.ts" },
        { ts: 2, type: "tool", name: "mcp__app__commit" },
        { ts: 3, type: "tool", name: "Edit", target: "src/a.ts" },
      ]),
    );
    const [s] = readSessions({ projectDir });
    assert.deepEqual(s.outcome, { checks: null, tokens: null, costUsd: null, rework: 1, reverts: 0 });
  });
});

const catalog = {
  version: 1,
  situations: [
    { id: "edit-tsx", label: "Edit a .tsx", when: { tools: ["Edit", "Write"], file: "\\.tsx$" } },
    { id: "commit", label: "Commit or push", when: { any: [{ cmd: "^(git (commit|push)|npm run git)$" }, { tools: ["mcp__app__commit"] }] } },
    { id: "edit-i18n", label: "Edit translations", when: { tools: ["Edit"], file: "^i18n/translations\\.ts$" } },
    { id: "run-check", label: "Run a check", when: { class: ["test", "check"] } },
    { id: "sdk-bump", label: "Expo SDK upgrade", when: null },
  ],
  rules: [
    { id: "read-pitfalls", kind: "guide", title: "Read ui-pitfalls before a .tsx edit", short: "Read pitfalls", level: "prose", status: "active", situation: "edit-tsx", target: "docs/agents/ui-pitfalls.md", check: { before: { tools: ["Read"], file: "ui-pitfalls\\.md$" } } },
    { id: "git-wrapper", kind: "tripwire", title: "Git writes through npm run git", short: "npm run git", level: "prose", status: "active", situation: "commit", target: "scripts/git", check: { not: { cmd: "^git (commit|push)$" } } },
    { id: "i18n-four", kind: "tripwire", title: "All four languages", short: "4 languages", level: "enforced", status: "active", situation: "edit-i18n", target: "i18n/", check: { alsoInSession: [{ tools: ["Edit"], file: "translations\\.de\\.json$" }, { tools: ["Edit"], file: "translations\\.uk\\.json$" }] } },
    { id: "no-pipe", kind: "tripwire", title: "Read a check's status without a pipe", short: "No piped checks", level: "prose", status: "proposed", situation: "run-check", target: "AGENTS.md", check: { not: { piped: true } }, evidence: "73% of checks were piped" },
    { id: "expo-upgrade", kind: "skill", title: "Load expo-upgrade", short: "expo-upgrade", level: "prose", status: "active", situation: "sdk-bump", target: ".claude/skills/expo-upgrade/SKILL.md", check: null },
    { id: "old-rule", kind: "tripwire", title: "Retired", short: "Retired", level: "prose", status: "retired", situation: "commit", target: "x", check: { never: true } },
  ],
};

const f = (tool, extra = {}) => ({ tool, ...extra });
const went = (last, rework = 0, reverts = 0) => ({ checks: { runs: 1, failed: last === "fail" ? 1 : 0, last }, tokens: null, costUsd: null, rework, reverts });
const sessions = [
  { id: "a", outcome: went("pass"), facts: [f("Read", { file: "docs/agents/ui-pitfalls.md" }), f("Edit", { file: "app/x.tsx" }), f("Bash", { cmd: { class: "git", head: "npm run git", piped: false } })] },
  { id: "b", outcome: went("fail", 2, 1), facts: [f("Edit", { file: "app/y.tsx" }), f("Read", { file: "docs/agents/ui-pitfalls.md" }), f("Bash", { cmd: { class: "git", head: "git commit", piped: false } })] },
  { id: "c", facts: [f("Edit", { file: "i18n/translations.ts" }), f("Edit", { file: "i18n/translations.de.json" }), f("Bash", { cmd: { class: "test", head: "npm test", piped: true } }), f("Bash", { cmd: { class: "check", head: "npm run green", piped: false } })] },
];

describe("buildKnowledge", () => {
  const k = buildKnowledge(catalog, sessions);
  const rule = (id) => k.rules.find((r) => r.id === id);

  it("a guide is followed only when its doc was read before the situation first came up", () => {
    assert.deepEqual(pick(rule("read-pitfalls")), { cameUp: 2, followed: 1, broken: 1, health: "err" });
  });
  it("a call the gate refused is not the breach: the guide read before the retry counts", () => {
    const refused = f("Edit", { file: "app/x.tsx", ok: false });
    const read = f("Read", { file: "docs/agents/ui-pitfalls.md", ok: true });
    const edit = f("Edit", { file: "app/x.tsx", ok: true });
    const judged = (...facts) => pick(buildKnowledge(catalog, [{ id: "s", facts }]).rules.find((r) => r.id === "read-pitfalls"));
    assert.deepEqual(judged(refused, read, edit), { cameUp: 1, followed: 1, broken: 0, health: "ok" });
    assert.deepEqual(judged(refused, edit), { cameUp: 1, followed: 0, broken: 1, health: "err" });
    assert.deepEqual(judged(refused), { cameUp: 0, followed: 0, broken: 0, health: "idle" });
  });
  it("a command that ran and failed is judged; one the gate refused is not", () => {
    const deploys = { situations: [{ id: "deploy", label: "Deploy", when: { cmd: "^npm run deploy$" } }], rules: [{ id: "read-deploying", kind: "guide", title: "Read deploying.md", level: "jit", status: "active", situation: "deploy", target: "docs/deploying.md", check: { before: { tools: ["Read"], file: "deploying\\.md$" } } }] };
    const failed = f("Bash", { ts: 1_000_000, cmd: { class: "other", head: "npm run deploy", piped: false }, ok: false });
    const read = f("Read", { ts: 1_010_000, file: "docs/deploying.md", ok: true });
    const again = { ...failed, ts: 1_020_000, ok: true };
    const judged = (refusals) => pick(buildKnowledge(deploys, [{ id: "s", facts: [failed, read, again] }], { refusals }).rules[0]);
    assert.deepEqual(judged([]), { cameUp: 1, followed: 0, broken: 1, health: "err" });
    assert.deepEqual(judged([{ ts: 1_000_200, session: "other-id", rule: "read-deploying", level: "jit" }]), { cameUp: 1, followed: 1, broken: 0, health: "ok" });
    assert.deepEqual(judged([{ ts: 1_000_200, session: "other-id", rule: "another-rule", level: "jit" }]), { cameUp: 1, followed: 0, broken: 1, health: "err" });
  });
  it("a tripwire's `not` breaks the session where a forbidden command ran", () => {
    assert.deepEqual(pick(rule("git-wrapper")), { cameUp: 2, followed: 1, broken: 1, health: "err" });
  });
  it("alsoInSession needs every companion edit", () => {
    assert.deepEqual(pick(rule("i18n-four")), { cameUp: 1, followed: 0, broken: 1, health: "err" });
  });
  it("counts occurrences too, so a proposal shows its evidence from the same facts", () => {
    const proposal = k.inbox.find((r) => r.id === "no-pipe");
    assert.equal(proposal.occurrences, 2);
    assert.equal(proposal.brokenOccurrences, 1);
  });
  it("a situation the facts cannot see is unmeasured; one that never came up is idle", () => {
    assert.equal(rule("expo-upgrade").health, "unmeasured");
    assert.equal(buildKnowledge(catalog, []).rules.find((r) => r.id === "read-pitfalls").health, "idle");
  });
  // A rule whose situation the facts can't see still shows whether its target
  // is in use at all: before this, a skill loaded in a dozen sessions read
  // "not measured", no different from one nobody had opened.
  it("counts the sessions that loaded a rule's target, measured or not", () => {
    const withUse = [
      ...sessions,
      { id: "d", facts: [f("Skill", { skill: "expo-upgrade" })] },
      { id: "e", facts: [f("Read", { file: ".claude/skills/expo-upgrade/SKILL.md" }), f("Skill", { skill: "expo-upgrade" })] },
      { id: "g", facts: [f("Read", { file: "i18n/context.json" })] },
    ];
    const k2 = buildKnowledge(catalog, withUse);
    const used = (id) => k2.rules.find((r) => r.id === id).used;
    assert.equal(used("expo-upgrade"), 2, "a Skill call or a read of the skill's file, once per session");
    assert.equal(used("read-pitfalls"), 2, "a read of the doc itself");
    assert.equal(used("i18n-four"), 1, "a read of anything inside a folder target");
    assert.equal(used("git-wrapper"), 0);
    assert.equal(k2.inbox.find((r) => r.id === "no-pipe").used, null, "AGENTS.md is always loaded: nothing to count");
  });
  it("counts a doc read through the shell as reading it, for the check and the used count", () => {
    const viaShell = [{ id: "s", facts: [f("Bash", { cmd: { class: "other", head: "cat", piped: false }, reads: ["docs/agents/ui-pitfalls.md"] }), f("Edit", { file: "app/z.tsx" })] }];
    const r = buildKnowledge(catalog, viaShell).rules.find((x) => x.id === "read-pitfalls");
    assert.deepEqual(pick(r), { cameUp: 1, followed: 1, broken: 0, health: "ok" });
    assert.equal(r.used, 1);
    const edits = buildKnowledge(catalog, [{ id: "e", facts: [f("Bash", { cmd: { class: "other", head: "cat", piped: false }, reads: ["app/z.tsx"] })] }]);
    assert.equal(edits.rules.find((x) => x.id === "read-pitfalls").cameUp, 0, "a shell read is no Edit");
  });
  it("a file changed through the shell is an edit of it: in place for Edit, whole for Write", () => {
    const shell = (extra) => f("Bash", { cmd: { class: "other", head: "node", piped: false }, ...extra });
    const cameUp = (fact, when) => buildKnowledge({ ...catalog, situations: [{ id: "edit-tsx", label: "x", when }, ...catalog.situations.slice(1)] }, [{ id: "s", facts: [fact] }]).rules.find((r) => r.id === "read-pitfalls").cameUp;
    const both = { tools: ["Edit", "Write"], file: "\\.tsx$" };
    assert.equal(cameUp(shell({ edits: ["README.md", "app/x.tsx"] }), both), 1);
    assert.equal(cameUp(shell({ writes: ["app/x.tsx"] }), both), 1);
    assert.equal(cameUp(shell({ edits: ["README.md"] }), both), 0);
    assert.equal(cameUp(shell({ edits: ["app/x.tsx"] }), { ...both, tools: ["Write"] }), 0, "an edit makes no new file");
    assert.equal(cameUp(shell({ reads: ["app/x.tsx"] }), both), 0);
    assert.equal(cameUp(shell({ edits: ["app/x.tsx"] }), { file: "\\.tsx$" }), 1, "a matcher on the file alone");
    const never = { ...catalog, rules: [{ ...catalog.rules[0], check: { never: true } }] };
    const breaches = (fact) => buildKnowledge(never, [{ id: "s", facts: [fact] }]).rules[0].broken;
    assert.equal(breaches(shell({ edits: ["app/x.tsx"], ok: false })), 1, "the edit happened, whatever failed after it");
    assert.equal(breaches(f("Edit", { file: "app/x.tsx", ok: false })), 0);
  });
  it("leaves retired rules out of the map and keeps proposals apart for the inbox", () => {
    assert.equal(rule("old-rule"), undefined);
    assert.deepEqual(k.inbox.map((r) => r.id), ["no-pipe"]);
    assert.ok(!k.rules.some((r) => r.status === "proposed"));
  });
  it("lists each situation and target once, however many rules share it", () => {
    assert.equal(k.situations.filter((s) => s.id === "commit").length, 1);
    assert.equal(k.sessions, 3);
  });
  it("splits sessions by followed or broken and says how each group went", () => {
    assert.deepEqual(rule("read-pitfalls").outcomes, {
      followed: { sessions: 1, checked: 1, lastPass: 1, reworked: 0, reverted: 0 },
      broken: { sessions: 1, checked: 1, lastPass: 0, reworked: 1, reverted: 1 },
    });
    // A session with no outcome (an old chat log) is counted, but never as checked.
    assert.deepEqual(rule("i18n-four").outcomes.broken, { sessions: 1, checked: 0, lastPass: 0, reworked: 0, reverted: 0 });
    assert.equal(rule("expo-upgrade").outcomes, null);
  });
  it("rejects a rule that names an unknown situation", () => {
    assert.throws(() => buildKnowledge({ ...catalog, rules: [{ ...catalog.rules[0], situation: "nope" }] }, []), /nope/);
  });
});

function pick(r) {
  return { cameUp: r.cameUp, followed: r.followed, broken: r.broken, health: r.health };
}

describe("renderKnowledgePage", () => {
  it("draws the map, the inbox and the rule list, escaping catalog text", () => {
    const evil = { ...catalog, rules: catalog.rules.map((r) => (r.id === "git-wrapper" ? { ...r, title: "<script>alert(1)</script>" } : r)) };
    const html = renderKnowledgePage(buildKnowledge(evil, sessions), { project: "tsyk", generatedAt: 0 });
    assert.match(html, /<svg[^>]*knowledge-map/);
    assert.match(html, /data-rule="read-pitfalls"/);
    assert.match(html, /Inbox/);
    assert.match(html, /accept no-pipe/);
    assert.match(html, /data-testid="als-outcomes-read-pitfalls"/);
    assert.match(html, /Checks passed at the end<\/td><td>1 of 1<\/td><td>0 of 1/);
    assert.doesNotMatch(html, /<script>alert/);
  });

  it("shows an unmeasured rule's use instead of a blank", () => {
    const used = [...sessions, { id: "d", facts: [f("Skill", { skill: "expo-upgrade" })] }];
    const html = renderKnowledgePage(buildKnowledge(catalog, used), { project: "tsyk", generatedAt: 0 });
    assert.match(html, /used in 1/);
    assert.match(html, /Not measured: .*? Its target was loaded in 1 of 4 sessions\./);
  });
});

describe("setRuleStatus and the als command", () => {
  it("accepting a proposal makes it active in the catalog file, and nothing else changes", () => {
    const dir = tmp();
    const file = path.join(dir, "rules.json");
    fs.writeFileSync(file, JSON.stringify(catalog, null, 2) + "\n");
    setRuleStatus(file, "no-pipe", "active");
    const after = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(after.rules.find((r) => r.id === "no-pipe").status, "active");
    assert.deepEqual({ ...after, rules: after.rules.filter((r) => r.id !== "no-pipe") }, { ...catalog, rules: catalog.rules.filter((r) => r.id !== "no-pipe") });
    assert.throws(() => setRuleStatus(file, "missing", "active"), /missing/);
  });

  it("`als knowledge` writes the page into the project's reports", () => {
    const projectDir = tmp();
    fs.mkdirSync(path.join(projectDir, "docs/agents"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, "docs/agents/rules.json"), JSON.stringify(catalog));
    const out = execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), "knowledge", "--project", projectDir], { encoding: "utf8" });
    assert.match(out, /als-knowledge\.html/);
    assert.match(fs.readFileSync(path.join(projectDir, ".agent/reports/als-knowledge.html"), "utf8"), /knowledge-map/);
  });
});
