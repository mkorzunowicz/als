/**
 * The agent's side of the Inbox (server/als/proposals, bin/als): after a session
 * that went wrong, an agent either +1s a rule that already covers it or proposes
 * a new one. It never writes an active rule, and it can't file the same finding
 * twice: a second proposal for the same situation and target is refused and
 * pointed at the rule to +1.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { plusRule, proposeRule, reviewList } from "../lib/proposals.mjs";
import { buildKnowledge, setRuleStatus } from "../lib/knowledge.mjs";
import { renderKnowledgePage } from "../lib/knowledgePage.mjs";
import { setStatus } from "../lib/catalogText.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

const catalog = {
  version: 1,
  situations: [{ id: "edit-tsx", label: "Edit a .tsx", when: { tools: ["Edit"], file: "\\.tsx$" } }],
  rules: [
    { id: "read-pitfalls", kind: "skill", level: "prose", status: "active", title: "Load ui-pitfalls before a .tsx edit", situation: "edit-tsx", target: ".claude/skills/ui-pitfalls/SKILL.md", check: { before: { skill: "ui-pitfalls" } } },
    { id: "old", kind: "tripwire", level: "prose", status: "retired", title: "Rejected once", situation: "edit-tsx", target: "x", check: null },
  ],
};

function catalogFile() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "als-p-")), "rules.json");
  fs.writeFileSync(file, JSON.stringify(catalog, null, 2) + "\n");
  return file;
}
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const proposal = {
  id: "keyboard-safe-area",
  kind: "guide",
  title: "Wrap forms in KeyboardAvoidingView",
  situation: "edit-tsx",
  target: "docs/agents/ui-patterns.md",
  note: "The submit button hid under the keyboard; fixed after a second commit.",
  category: "standards",
  level: "prose",
};

describe("proposeRule", () => {
  it("adds a proposed rule with the finding as its first vote, and nothing else changes", () => {
    const file = catalogFile();
    proposeRule(file, { ...proposal, session: "s1", now: 7 });
    const after = read(file);
    const r = after.rules.find((x) => x.id === "keyboard-safe-area");
    assert.equal(r.status, "proposed");
    assert.equal(r.level, "prose");
    assert.equal(r.check, null);
    assert.equal(r.evidence, proposal.note);
    assert.deepEqual(r.votes, [{ ts: 7, session: "s1", category: "standards", note: proposal.note }]);
    assert.deepEqual(after.rules.slice(0, 2), catalog.rules);
  });

  it("refuses a second rule for the same situation and target, naming the one to +1", () => {
    const file = catalogFile();
    proposeRule(file, proposal);
    assert.throws(() => proposeRule(file, { ...proposal, id: "kav-again" }), /keyboard-safe-area.*als plus/s);
    assert.throws(() => proposeRule(file, { ...proposal, id: "read-pitfalls" }), /exists/);
  });

  it("says a rejected rule was rejected instead of filing it again", () => {
    assert.throws(() => proposeRule(catalogFile(), { ...proposal, id: "old" }), /rejected/);
  });

  it("needs a known situation, or a label to add a new one that stays unmeasured", () => {
    const file = catalogFile();
    assert.throws(() => proposeRule(file, { ...proposal, situation: "deploy" }), /edit-tsx/);
    proposeRule(file, { ...proposal, situation: "deploy", situationLabel: "Deploy to dev" });
    assert.deepEqual(read(file).situations.at(-1), { id: "deploy", label: "Deploy to dev", when: null });
  });

  // A label alone used to write `"id": undefined` into the catalog text and
  // fail on its own JSON, an error that named neither flag.
  it("makes a new situation's id from its label when only the label is given", () => {
    const file = catalogFile();
    proposeRule(file, { ...proposal, situation: undefined, situationLabel: "Running overlay tests" });
    const after = read(file);
    assert.deepEqual(after.situations.at(-1), { id: "running-overlay-tests", label: "Running overlay tests", when: null });
    assert.equal(after.rules.at(-1).situation, "running-overlay-tests");
  });

  it("asks for a situation when neither an id nor a label is given", () => {
    const file = catalogFile();
    assert.throws(() => proposeRule(file, { ...proposal, situation: undefined }), /a situation is required/);
  });

  it("rejects a missing note, a bad kind or a bad id", () => {
    const file = catalogFile();
    assert.throws(() => proposeRule(file, { ...proposal, note: " " }), /note/);
    assert.throws(() => proposeRule(file, { ...proposal, kind: "wish" }), /kind/);
    assert.throws(() => proposeRule(file, { ...proposal, id: "Bad Id" }), /id/);
  });
});

describe("plusRule", () => {
  it("adds a vote to a proposed or an active rule, once per session", () => {
    const file = catalogFile();
    proposeRule(file, { ...proposal, session: "s1", now: 1 });
    plusRule(file, "keyboard-safe-area", { category: "skipped-rule", note: "Again on the login form.", session: "s2", now: 2 });
    plusRule(file, "read-pitfalls", { category: "skipped-rule", note: "Skipped the skill, reworked a modal.", now: 3 });
    const after = read(file);
    assert.deepEqual(after.rules.find((r) => r.id === "keyboard-safe-area").votes.map((v) => v.session), ["s1", "s2"]);
    assert.equal(after.rules.find((r) => r.id === "read-pitfalls").votes.length, 1);
    assert.throws(() => plusRule(file, "keyboard-safe-area", { category: "skipped-rule", note: "x", session: "s2" }), /already/);
  });

  it("refuses a rejected or a missing rule", () => {
    const file = catalogFile();
    assert.throws(() => plusRule(file, "old", { category: "skipped-rule", note: "x" }), /rejected/);
    assert.throws(() => plusRule(file, "nope", { category: "skipped-rule", note: "x" }), /no rule nope/);
  });
});

describe("what the agent reads first, and what the person sees", () => {
  it("reviewList shows every live rule with its votes, and leaves rejected ones out", () => {
    const file = catalogFile();
    proposeRule(file, proposal);
    const text = reviewList(read(file));
    assert.match(text, /read-pitfalls\s+active\s+edit-tsx/);
    assert.match(text, /keyboard-safe-area\s+proposed\s+edit-tsx.*\+1/);
    assert.doesNotMatch(text, /\bold\b/);
  });

  it("the Inbox card shows how many sessions hit it and their notes; an active rule shows reports since", () => {
    const file = catalogFile();
    proposeRule(file, { ...proposal, session: "s1" });
    plusRule(file, "keyboard-safe-area", { category: "skipped-rule", note: "Again on <login>.", session: "s2" });
    plusRule(file, "read-pitfalls", { category: "skipped-rule", note: "Reworked a modal." });
    const html = renderKnowledgePage(buildKnowledge(read(file), []), { project: "p", generatedAt: 0 });
    assert.match(html, /Reported in 2 sessions/);
    assert.match(html, /Again on &lt;login&gt;\./);
    assert.match(html, /Agents reported it 1 time since/);
  });

  it("`als propose`, `als plus` and `als rules` work from the command line", () => {
    const file = catalogFile();
    const als = (...args) => execFileSync(process.execPath, [path.join(here, "../bin/als.mjs"), ...args, "--rules", file], { encoding: "utf8" });
    als("propose", "keyboard-safe-area", "--kind", "guide", "--situation", "edit-tsx", "--target", "docs/agents/ui-patterns.md", "--title", proposal.title, "--note", proposal.note, "--category", "standards", "--level", "prose");
    als("plus", "keyboard-safe-area", "--category", "skipped-rule", "--note", "Again.");
    assert.equal(read(file).rules.find((r) => r.id === "keyboard-safe-area").votes.length, 2);
    assert.match(als("rules"), /keyboard-safe-area/);
  });
});

describe("the catalog keeps its own layout", () => {
  // Hand-written catalogs are compact (a situation per line, several keys per
  // line). A vote that reformats the whole file buries itself in the diff.
  const compact = `{
  "version": 1,
  "situations": [
    { "id": "edit-tsx", "label": "Edit a .tsx", "when": { "tools": ["Edit"], "file": "\\\\.tsx$" } }
  ],
  "rules": [
    {
      "id": "read-pitfalls", "kind": "skill", "level": "prose", "status": "proposed",
      "title": "Load ui-pitfalls before a .tsx edit",
      "situation": "edit-tsx", "target": ".claude/skills/ui-pitfalls/SKILL.md",
      "check": { "before": { "skill": "ui-pitfalls" } }
    }
  ]
}
`;
  const changedLines = (before, after) => before.split("\n").filter((l) => !after.split("\n").includes(l));

  it("propose, plus and accept each change only the lines they must", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "als-l-")), "rules.json");
    fs.writeFileSync(file, compact);
    proposeRule(file, { ...proposal, situation: "deploy", situationLabel: "Deploy" });
    const afterPropose = fs.readFileSync(file, "utf8");
    // Only the lines that gain a trailing comma may differ.
    assert.ok(changedLines(compact, afterPropose).length <= 2, changedLines(compact, afterPropose).join("\n"));
    plusRule(file, "read-pitfalls", { category: "skipped-rule", note: "Skipped again." });
    plusRule(file, "read-pitfalls", { category: "skipped-rule", note: "And again." });
    const afterPlus = fs.readFileSync(file, "utf8");
    assert.ok(changedLines(afterPropose, afterPlus).length <= 1, changedLines(afterPropose, afterPlus).join("\n"));
    setRuleStatus(file, "read-pitfalls", "active");
    assert.deepEqual(changedLines(afterPlus, fs.readFileSync(file, "utf8")), [`      "id": "read-pitfalls", "kind": "skill", "level": "prose", "status": "proposed",`]);
    const r = read(file).rules.find((x) => x.id === "read-pitfalls");
    assert.equal(r.status, "active");
    assert.equal(r.votes.length, 2);
    assert.equal(typeof r.acceptedAt, "number");
  });
});

describe("filing goes through the retro's thinking", () => {
  it("needs a retro category and a level, and a mechanical miss filed as prose needs a reason", () => {
    const file = catalogFile();
    assert.throws(() => proposeRule(file, { ...proposal, category: undefined }), /category.*retro/s);
    assert.throws(() => plusRule(file, "read-pitfalls", { note: "x" }), /category.*retro/s);
    assert.throws(() => proposeRule(file, { ...proposal, level: "always" }), /level/);
    assert.throws(() => proposeRule(file, { ...proposal, category: "checks", level: "prose" }), /check.*--why-prose/s);
    proposeRule(file, { ...proposal, category: "checks", level: "prose", whyProse: "No lint rule can see a hidden keyboard." });
    const r = read(file).rules.find((x) => x.id === proposal.id);
    assert.equal(r.level, "prose");
    assert.deepEqual([r.votes[0].category, r.whyProse], ["checks", "No lint rule can see a hidden keyboard."]);
    proposeRule(file, { ...proposal, id: "kav-check", target: "eslint.config.js", category: "checks", level: "enforced" });
    assert.equal(read(file).rules.find((x) => x.id === "kav-check").level, "enforced");
  });
});

describe("catalog writes keep what they are given", () => {
  it("a note with quotes and colons is stored as written, and accepting leaves the caller's object alone", () => {
    const file = catalogFile();
    const note = `said "x": y, {"a":"b"} and that's it`;
    proposeRule(file, { ...proposal, note });
    plusRule(file, proposal.id, { category: "skipped-rule", note });
    assert.deepEqual(read(file).rules.find((r) => r.id === proposal.id).votes.map((v) => v.note), [note, note]);
    const extra = { acceptedAt: 5 };
    setStatus(fs.readFileSync(file, "utf8"), proposal.id, "active", extra);
    assert.deepEqual(extra, { acceptedAt: 5 });
  });
});
