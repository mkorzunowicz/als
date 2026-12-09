/**
 * When a rule changed (lib/history, the timeline in lib/knowledge, the card,
 * `als timeline`): a change is read from git, so the map can split the
 * sessions before and after it and say whether the change helped.
 *
 * A change is what alters how a rule acts: added, accepted or retired, a new
 * level, check, situation or target, or an edit to the file it points to.
 * Votes are not changes; they are evidence.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { ruleChanges } from "../lib/history.mjs";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 2); // a Monday

/** A git repo whose commits carry the given dates. */
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-h-"));
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  git("init", "-q");
  const commit = (ts, message, files) => {
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
      git("add", rel);
    }
    const date = new Date(ts).toISOString();
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", message], {
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
  };
  return { dir, commit };
}

const catalogWith = (rule, extra = {}) =>
  JSON.stringify({ version: 1, situations: [{ id: "edit-tsx", label: "Edit a .tsx", when: { tools: ["Edit"], file: "\\.tsx$" } }], rules: [{ id: "pitfalls", kind: "guide", level: "prose", status: "active", title: "Read pitfalls", situation: "edit-tsx", target: "docs/pitfalls.md", check: { before: { tools: ["Read"], file: "pitfalls" } }, ...rule }], ...extra }, null, 2);

describe("ruleChanges", () => {
  it("dates each change to a rule or its target, and ignores votes and unrelated rules", () => {
    const r = repo();
    r.commit(T0, "add the rule", { "docs/agents/rules.json": catalogWith({}), "docs/pitfalls.md": "v1" });
    r.commit(T0 + 2 * DAY, "a vote", { "docs/agents/rules.json": catalogWith({ votes: [{ ts: 1, note: "again" }] }) });
    r.commit(T0 + 5 * DAY, "rewrite the pitfalls", { "docs/pitfalls.md": "v2" });
    r.commit(T0 + 9 * DAY, "gate it", { "docs/agents/rules.json": catalogWith({ level: "jit", votes: [{ ts: 1, note: "again" }] }) });
    r.commit(T0 + 10 * DAY, "unrelated", { "README.md": "x" });
    const changes = ruleChanges(r.dir, "docs/agents/rules.json").get("pitfalls");
    assert.deepEqual(
      changes.map((c) => [Math.round((c.ts - T0) / DAY), c.kind, c.what]),
      [
        [0, "added", "added"],
        [5, "target", "docs/pitfalls.md edited: rewrite the pitfalls"],
        [9, "rule", "level prose → jit"],
      ],
    );
    assert.match(changes[2].sha, /^[0-9a-f]{7,}$/);
  });

  it("follows a rule to its new target, and a renamed catalog, without re-adding anything", () => {
    const r = repo();
    r.commit(T0, "add", { "docs/agents/rules.json": catalogWith({}), "docs/pitfalls.md": "v1", "docs/new.md": "n1" });
    r.commit(T0 + 2 * DAY, "move the target", { "docs/agents/rules.json": catalogWith({ target: "docs/new.md" }) });
    r.commit(T0 + 3 * DAY, "old doc edited after the move", { "docs/pitfalls.md": "v2" });
    r.commit(T0 + 4 * DAY, "new doc edited", { "docs/new.md": "n2" });
    execFileSync("git", ["-C", r.dir, "mv", "docs/agents/rules.json", "docs/agents/catalog.json"]);
    r.commit(T0 + 6 * DAY, "rename the catalog", {});
    const changes = ruleChanges(r.dir, "docs/agents/catalog.json").get("pitfalls");
    assert.deepEqual(changes.map((c) => [Math.round((c.ts - T0) / DAY), c.what]), [
      [0, "added"],
      [2, "target docs/pitfalls.md → docs/new.md"],
      [4, "docs/new.md edited: new doc edited"],
    ]);
  });

  it("counts edits only to a target that is one file of its own: not a folder, not a file several rules share", () => {
    const r = repo();
    const two = JSON.stringify({ version: 1, situations: [{ id: "s", label: "s", when: null }], rules: [
      { id: "a", kind: "tripwire", level: "prose", status: "active", title: "A", situation: "s", target: "AGENTS.md", check: null },
      { id: "b", kind: "tripwire", level: "prose", status: "active", title: "B", situation: "s", target: "AGENTS.md", check: null },
      { id: "c", kind: "tripwire", level: "prose", status: "active", title: "C", situation: "s", target: ".changeset", check: null },
    ] });
    r.commit(T0, "add", { "docs/agents/rules.json": two, "AGENTS.md": "x", ".changeset/one.md": "1" });
    r.commit(T0 + DAY, "agents edit", { "AGENTS.md": "y" });
    r.commit(T0 + 2 * DAY, "a changeset", { ".changeset/two.md": "2" });
    const changes = ruleChanges(r.dir, "docs/agents/rules.json");
    for (const id of ["a", "b", "c"]) assert.deepEqual(changes.get(id).map((c) => c.what), ["added"]);
  });

  it("is empty outside a git repo", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-h-"));
    assert.equal(ruleChanges(dir, "docs/agents/rules.json").size, 0);
  });
});

describe("a rule's timeline", async () => {
  const { buildKnowledge } = await import("../lib/knowledge.mjs");
  const catalog = JSON.parse(catalogWith({}));
  const read = { tool: "Read", file: "docs/pitfalls.md" };
  const edit = { tool: "Edit", file: "app/x.tsx" };
  const went = (last) => ({ checks: { runs: 1, failed: last === "pass" ? 0 : 1, last }, tokens: null, costUsd: null, rework: last === "pass" ? 0 : 1, reverts: 0 });
  const session = (day, followed) => ({ id: `d${day}`, startedAt: T0 + day * DAY, source: "als", facts: followed ? [read, edit] : [edit], outcome: went(followed ? "pass" : "fail") });
  // Before the change on day 10: 1 of 5 followed. After: 4 of 5.
  const sessions = [session(0, true), session(1, false), session(3, false), session(7, false), session(8, false), session(11, true), session(12, true), session(15, false), session(16, true), session(18, true)];
  const changes = new Map([["pitfalls", [{ ts: T0 + 10 * DAY, sha: "abc1234", kind: "rule", what: "level prose → jit" }]]]);

  it("splits the sessions at the latest change and counts each side the same way as the whole", () => {
    const t = buildKnowledge(catalog, sessions, { changes }).rules[0].timeline;
    assert.deepEqual(t.changes, changes.get("pitfalls"));
    assert.equal(t.split.at, T0 + 10 * DAY);
    assert.deepEqual([t.split.before.cameUp, t.split.before.followed, t.split.after.cameUp, t.split.after.followed], [5, 1, 5, 4]);
    assert.deepEqual([t.split.before.reworked, t.split.after.reworked], [4, 1]);
    assert.equal(t.split.enough, true);
  });

  it("buckets sessions by week (Monday, UTC), keeping empty weeks so a gap shows", () => {
    const t = buildKnowledge(catalog, sessions, { changes }).rules[0].timeline;
    assert.deepEqual(t.weeks.map((w) => [Math.round((w.start - T0) / DAY), w.followed, w.broken]), [
      [0, 1, 2],
      [7, 2, 2],
      [14, 2, 1],
    ]);
  });

  it("does not split at the rule being added: that is when tracking began, not a change to how it acts", () => {
    const added = new Map([["pitfalls", [{ ts: T0 + 10 * DAY, sha: "a", kind: "added", what: "added" }]]]);
    assert.equal(buildKnowledge(catalog, sessions, { changes: added }).rules[0].timeline.split, null);
  });

  it("leaves out a session whose start time can't be real instead of spanning decades of weeks", () => {
    const odd = [...sessions, { ...sessions[0], id: "secs", startedAt: 1_700_000_000 }];
    assert.equal(buildKnowledge(catalog, odd, { changes }).rules[0].timeline.weeks.length, 3);
  });

  it("says when there are too few sessions on a side, and has no split without a change", () => {
    const few = buildKnowledge(catalog, sessions.slice(0, 7), { changes }).rules[0].timeline;
    assert.equal(few.split.enough, false);
    assert.equal(buildKnowledge(catalog, sessions).rules[0].timeline.split, null);
  });
});

describe("the timeline on the card", async () => {
  const { buildKnowledge } = await import("../lib/knowledge.mjs");
  const { renderKnowledgePage } = await import("../lib/knowledgePage.mjs");
  const catalog = JSON.parse(catalogWith({}));
  const s = (day, followed) => ({ id: `d${day}`, startedAt: T0 + day * DAY, source: "chat", facts: followed ? [{ tool: "Read", file: "docs/pitfalls.md" }, { tool: "Edit", file: "a.tsx" }] : [{ tool: "Edit", file: "a.tsx" }], outcome: { checks: null, tokens: null, costUsd: null, rework: 0, reverts: 0 } });
  const sessions = [s(0, true), s(1, false), s(3, false), s(7, false), s(8, false), s(11, true), s(12, true), s(15, false), s(16, true), s(18, true)];
  const changes = new Map([["pitfalls", [{ ts: T0 + 10 * DAY, sha: "abc1234", kind: "rule", what: "level prose → jit <b>" }]]]);

  it("lists the changes, compares before and after, and draws the weeks with the change marked", () => {
    const html = renderKnowledgePage(buildKnowledge(catalog, sessions, { changes }), { project: "p", generatedAt: 0 });
    assert.match(html, /data-testid="als-timeline-pitfalls"/);
    assert.match(html, /level prose → jit &lt;b&gt;/);
    assert.match(html, /Followed<\/td><td>1 of 5<\/td><td>4 of 5/);
    assert.match(html, /<svg[^>]*class="weeks"/);
    assert.match(html, /class="mark"/);
  });

  it("says too few sessions instead of comparing, and no changes when git has none", async () => {
    const few = renderKnowledgePage(buildKnowledge(catalog, sessions.slice(0, 7), { changes }), { project: "p", generatedAt: 0 });
    assert.match(few, /Too few sessions to compare: 5 before, 2 after \(5 each needed\)/);
    assert.doesNotMatch(few, /<th>Before/);
    // The terminal says the same and shows no numbers either.
    const { timelineText } = await import("../lib/timelineText.mjs");
    const text = timelineText(buildKnowledge(catalog, sessions.slice(0, 7), { changes }).rules[0]);
    assert.match(text, /too few sessions to compare: 5 before, 2 after \(5 each needed\)/);
    assert.doesNotMatch(text, /followed:/);
    const none = renderKnowledgePage(buildKnowledge(catalog, sessions), { project: "p", generatedAt: 0 });
    assert.match(none, /No change recorded in git/);
  });
});

describe("`als timeline` and `als knowledge`", () => {
  it("read the project's git history and its sessions together", async () => {
    const { fileURLToPath } = await import("node:url");
    const ALS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../bin/als.mjs");
    const r = repo();
    r.commit(T0, "add the rule", { "docs/agents/rules.json": catalogWith({}), "docs/pitfalls.md": "v1" });
    r.commit(T0 + 10 * DAY, "gate it", { "docs/agents/rules.json": catalogWith({ level: "jit" }) });
    const events = path.join(r.dir, ".agent/als/events");
    fs.mkdirSync(events, { recursive: true });
    const line = (id, ts, tool, file) => JSON.stringify({ v: 1, ts, logId: id, kind: "tool", id: `${id}-${tool}`, tool, file });
    [1, 2, 3, 4, 5, 11, 12, 13, 14, 15].forEach((d) => {
      const ts = T0 + d * DAY;
      const followed = d > 10 || d === 1;
      fs.writeFileSync(path.join(events, `s${d}.jsonl`), [followed ? line(`s${d}`, ts, "Read", "docs/pitfalls.md") : null, line(`s${d}`, ts + 1, "Edit", "app/a.tsx")].filter(Boolean).join("\n") + "\n");
    });
    const out = execFileSync(process.execPath, [ALS, "timeline", "pitfalls", "--project", r.dir, "--days", "0"], { encoding: "utf8" });
    assert.match(out, /2026-11-12 {2}level prose → jit/);
    assert.match(out, /followed: 1 of 5 before → 5 of 5 after/);
    execFileSync(process.execPath, [ALS, "knowledge", "--project", r.dir, "--days", "0"]);
    assert.match(fs.readFileSync(path.join(r.dir, ".agent/reports/als-knowledge.html"), "utf8"), /level prose → jit/);
  });
});
