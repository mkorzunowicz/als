/**
 * Guardrails (lib/gate, lib/hooks, the map): a "never" written as prose only
 * counts breaches and primes the act it forbids. As a guardrail the gate
 * refuses the call, says what to do `instead`, and logs the refusal, so the
 * map can show how often agents headed the wrong way: a number that falls as
 * the positive guidance gets better.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { callFact } from "../lib/calls.mjs";
import { gateDecision } from "../lib/gate.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ALS = path.join(here, "../bin/als.mjs");

const catalog = {
  version: 1,
  situations: [
    { id: "edit-version", label: "Edit a version file", when: { tools: ["Edit", "Write"], file: "^package\\.json$" } },
    { id: "run-check", label: "Run a check", when: { class: ["test"] } },
  ],
  rules: [
    { id: "versions-by-release", kind: "tripwire", level: "enforced", status: "active", title: "Versions move only in the release PR", situation: "edit-version", target: ".changeset", check: { never: true }, instead: "add a .changeset file; the release PR bumps the version" },
    { id: "unpiped", kind: "tripwire", level: "jit", status: "active", title: "Run checks unpiped", situation: "run-check", target: "AGENTS.md", check: { not: { piped: true } } },
  ],
};

const decide = (name, input) => gateDecision({ catalog, facts: [], pending: callFact(name, input, "/p"), nudged: new Set() });

describe("the refusal says what to do instead", () => {
  it("uses the rule's `instead`, and a generic line only when it has none", () => {
    assert.match(decide("Edit", { file_path: "/p/package.json" }).reason, /Instead: add a \.changeset file; the release PR bumps the version\./);
    assert.match(decide("Bash", { command: "npm test | tail" }).reason, /This call breaks it: do it another way/);
  });
});

describe("refusals are logged", () => {
  it("the gate hook writes one line per refusal, and none for a call it lets through", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-r-"));
    fs.mkdirSync(path.join(dir, "docs/agents"), { recursive: true });
    fs.writeFileSync(path.join(dir, "docs/agents/rules.json"), JSON.stringify(catalog));
    const transcript = path.join(dir, "t.jsonl");
    fs.writeFileSync(transcript, "");
    const gate = (tool_name, tool_input) =>
      execFileSync(process.execPath, [ALS, "gate"], {
        input: JSON.stringify({ session_id: "s1", cwd: dir, transcript_path: transcript, hook_event_name: "PreToolUse", tool_name, tool_input }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        encoding: "utf8",
      });
    gate("Edit", { file_path: `${dir}/package.json` });
    gate("Bash", { command: "npm test | tail" });
    gate("Bash", { command: "npm test | tail" }); // jit: the retry goes through, nothing logged
    gate("Bash", { command: "ls" });
    const lines = fs.readFileSync(path.join(dir, ".agent/als/refusals.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => [l.session, l.rule, l.level]), [
      ["s1", "versions-by-release", "enforced"],
      ["s1", "unpiped", "jit"],
    ]);
    assert.equal(typeof lines[0].ts, "number");
  });
});

describe("guardrails on the map", async () => {
  const { buildKnowledge } = await import("../lib/knowledge.mjs");
  const { readRefusals } = await import("../lib/facts.mjs");
  const refusals = [
    { ts: 5, session: "a", rule: "versions-by-release", level: "enforced" },
    { ts: 6, session: "a", rule: "versions-by-release", level: "enforced" },
    { ts: 7, session: "b", rule: "versions-by-release", level: "enforced" },
    { ts: 8, session: "b", rule: "unpiped", level: "jit" },
  ];

  it("a never rule is a guardrail: refusals counted, ok while nothing got through, err once something did", () => {
    const k = buildKnowledge(catalog, [], { refusals });
    const g = k.rules.find((r) => r.id === "versions-by-release");
    assert.equal(g.guardrail, true);
    assert.deepEqual(g.refusals, { count: 3, sessions: 2 });
    assert.equal(g.health, "ok");
    const breached = buildKnowledge(catalog, [{ id: "x", startedAt: 1, source: "als", facts: [{ tool: "Edit", file: "package.json" }], outcome: { checks: null, tokens: null, costUsd: null, rework: 0, reverts: 0 } }], { refusals });
    assert.equal(breached.rules.find((r) => r.id === "versions-by-release").health, "err");
    const jit = k.rules.find((r) => r.id === "unpiped");
    assert.equal(jit.guardrail, false);
    assert.deepEqual(jit.refusals, { count: 1, sessions: 1 });
  });

  it("readRefusals reads the log since a time, skipping a half-written line", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-r-"));
    fs.mkdirSync(path.join(dir, ".agent/als"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".agent/als/refusals.jsonl"), refusals.map((r) => JSON.stringify(r)).join("\n") + '\n{"ts": 9, "sess');
    assert.deepEqual(readRefusals({ projectDir: dir, sinceMs: 6 }).map((r) => r.ts), [6, 7, 8]);
    assert.deepEqual(readRefusals({ projectDir: fs.mkdtempSync(path.join(os.tmpdir(), "als-r-")) }), []);
  });
});

describe("guardrails on the page", async () => {
  const { buildKnowledge } = await import("../lib/knowledge.mjs");
  const { renderKnowledgePage } = await import("../lib/knowledgePage.mjs");
  const refusals = [1, 2, 3].map((ts) => ({ ts, session: `s${ts % 2}`, rule: "versions-by-release", level: "enforced" }));

  it("shows refusals and what got through, and the instead, rather than a follow rate", () => {
    const html = renderKnowledgePage(buildKnowledge(catalog, [], { refusals }), { project: "p", generatedAt: 0 });
    assert.match(html, /Guardrail: refused 3 times in 2 sessions; got through 0 times\./);
    assert.match(html, /Instead: add a \.changeset file; the release PR bumps the version/);
    assert.match(html, /data-testid="als-rules-row-versions-by-release"[^]*?<span class="chip ok">3 refused<\/span>/);
  });
});

describe("filing a prohibition", async () => {
  const { proposeRule } = await import("../lib/proposals.mjs");
  const file = () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "als-p-")), "rules.json");
    fs.writeFileSync(f, JSON.stringify(catalog, null, 2) + "\n");
    return f;
  };
  const base = { id: "no-lockfile-edits", kind: "tripwire", level: "enforced", category: "checks", situation: "edit-version", target: "package-lock.json", title: "The lockfile changes only through npm", note: "Hand-edited the lockfile; CI failed." };

  it("a guardrail is filed with what to do instead, so its refusal can say it", () => {
    assert.throws(() => proposeRule(file(), { ...base, never: true }), /--instead/);
    const f = file();
    proposeRule(f, { ...base, never: true, instead: "run npm install with the version you need" });
    const r = JSON.parse(fs.readFileSync(f, "utf8")).rules.find((x) => x.id === base.id);
    assert.deepEqual([r.check, r.instead], [{ never: true }, "run npm install with the version you need"]);
  });
});

describe("guardrails hold when something else fails", () => {
  it("still refuses when the refusal log can't be written", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-r-"));
    fs.mkdirSync(path.join(dir, "docs/agents"), { recursive: true });
    fs.writeFileSync(path.join(dir, "docs/agents/rules.json"), JSON.stringify(catalog));
    fs.writeFileSync(path.join(dir, ".agent"), "a file where the folder should be");
    const out = execFileSync(process.execPath, [ALS, "gate"], {
      input: JSON.stringify({ session_id: "s1", cwd: dir, transcript_path: path.join(dir, "none"), hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: `${dir}/package.json` } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
      encoding: "utf8",
    });
    assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
  });

  it("ends the instead sentence once, whatever punctuation it came with", () => {
    const with_ = (instead) => gateDecision({ catalog: { ...catalog, rules: [{ ...catalog.rules[0], instead }] }, facts: [], pending: callFact("Edit", { file_path: "/p/package.json" }, "/p"), nudged: new Set() }).reason;
    assert.match(with_("ask first! "), /Instead: ask first!$/);
    assert.match(with_("ask first."), /Instead: ask first\.$/);
    assert.match(with_("ask first"), /Instead: ask first\.$/);
  });

  it("a call that was refused or denied is no breach", async () => {
    const { buildKnowledge } = await import("../lib/knowledge.mjs");
    const s = { id: "x", startedAt: 1, source: "als", facts: [{ tool: "Edit", file: "package.json", ok: false }], outcome: { checks: null, tokens: null, costUsd: null, rework: 0, reverts: 0 } };
    assert.equal(buildKnowledge(catalog, [s]).rules.find((r) => r.id === "versions-by-release").health, "ok");
  });

  it("--never needs no value, and a guardrail without --instead is refused", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "als-p-")), "rules.json");
    fs.writeFileSync(f, JSON.stringify(catalog, null, 2) + "\n");
    const als = (...args) => execFileSync(process.execPath, [ALS, ...args, "--rules", f], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const args = ["propose", "no-lock", "--kind", "tripwire", "--level", "enforced", "--category", "checks", "--situation", "edit-version", "--target", "package-lock.json", "--title", "Lockfile via npm", "--note", "edited by hand"];
    assert.throws(() => als(...args, "--never"), /--instead/);
    als(...args, "--never", "--instead", "run npm install");
    assert.deepEqual(JSON.parse(fs.readFileSync(f, "utf8")).rules.find((r) => r.id === "no-lock").check, { never: true });
  });
});
