/**
 * The hooks that make rules act at the moment they apply (bin/als gate, stop):
 * a rule's `level` in the catalog decides. `enforced` refuses the call until
 * the rule is satisfied; `jit` refuses it once, with the reason, then lets the
 * agent decide; `prose` is only measured. What the session already did is read
 * from Claude Code's own transcript, so this works wherever Claude Code runs.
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
import { buildKnowledge } from "../lib/knowledge.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ALS = path.join(here, "../bin/als.mjs");

const catalog = {
  version: 1,
  situations: [
    { id: "edit-source", label: "Edit source", when: { tools: ["Edit", "Write"], file: "^src/.*\\.ts$" } },
    { id: "open-pr", label: "Open a PR", when: { cmd: "^gh pr$" } },
    { id: "read-secrets", label: "Read secrets", when: { tools: ["Read"], file: "\\.env$" } },
    { id: "edit-docs", label: "Edit docs", when: { tools: ["Edit"], file: "^docs/.*\\.md$" } },
    { id: "start-issue", label: "Start an issue", when: { tools: ["mcp__app__handoff"], issue: true } },
  ],
  rules: [
    { id: "tdd-first", kind: "skill", level: "enforced", status: "active", title: "Load tdd before writing source", situation: "edit-source", target: ".claude/skills/tdd/SKILL.md", check: { before: { skill: "tdd" } } },
    { id: "review-first", kind: "skill", level: "jit", status: "active", title: "Run code-review before a PR", situation: "open-pr", target: ".claude/skills/code-review/SKILL.md", check: { before: { skill: "code-review" } } },
    { id: "no-secrets", kind: "tripwire", level: "enforced", status: "active", title: "Leave secret files unread", situation: "read-secrets", target: "AGENTS.md", check: { never: true } },
    { id: "read-guide", kind: "guide", level: "enforced", status: "active", title: "Read the writing guide before editing docs", situation: "edit-docs", target: "docs/guide.md", check: { before: { tools: ["Read"], file: "^docs/guide\\.md$" } } },
    { id: "start-issue-skill", kind: "skill", level: "enforced", status: "active", title: "Load start-issue before a handoff for an issue", situation: "start-issue", target: ".claude/skills/start-issue/SKILL.md", check: { before: { skill: "start-issue" } } },
    { id: "prose-only", kind: "skill", level: "prose", status: "active", title: "Only measured", situation: "edit-source", target: "x", check: { before: { skill: "nope" } } },
  ],
};

/** A project with the catalog and a Claude Code transcript of these tool calls. */
function project(calls) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-g-"));
  fs.mkdirSync(path.join(dir, "docs/agents"), { recursive: true });
  fs.writeFileSync(path.join(dir, "docs/agents/rules.json"), JSON.stringify(catalog));
  const transcript = path.join(dir, "t.jsonl");
  const lines = calls.flatMap(([name, input, result = { is_error: false, content: "" }], i) => [
    { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: `u${i}`, name, input }] } },
    { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `u${i}`, ...result }] } },
  ]);
  fs.writeFileSync(transcript, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return { dir, transcript };
}

function hook(command, p, payload) {
  const out = execFileSync(process.execPath, [ALS, command], {
    input: JSON.stringify({ session_id: "s1", cwd: p.dir, transcript_path: p.transcript, ...payload }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: p.dir },
    encoding: "utf8",
  });
  return out.trim() ? JSON.parse(out) : null;
}

const pre = (tool_name, tool_input) => ({ hook_event_name: "PreToolUse", tool_name, tool_input });
const denied = (out) => out?.hookSpecificOutput?.permissionDecision === "deny";

describe("als gate", () => {
  it("an enforced rule refuses the call until it is satisfied, and says what to do", () => {
    const fresh = project([]);
    const out = hook("gate", fresh, pre("Edit", { file_path: `${fresh.dir}/src/a.ts` }));
    assert.ok(denied(out));
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /Load tdd before writing source.*tdd-first.*first: \.claude\/skills\/tdd\/SKILL\.md/s);
    const secret = hook("gate", fresh, pre("Read", { file_path: `${fresh.dir}/.env` }));
    assert.match(secret.hookSpecificOutput.permissionDecisionReason, /This call breaks it/);
    // Still refused the second time: enforced means enforced.
    assert.ok(denied(hook("gate", fresh, pre("Edit", { file_path: `${fresh.dir}/src/a.ts` }))));
    const loaded = project([["Skill", { skill: "tdd" }]]);
    assert.equal(hook("gate", loaded, pre("Edit", { file_path: `${loaded.dir}/src/a.ts` })), null);
  });

  it("a jit rule refuses once with its reminder, then lets the retry through", () => {
    const p = project([["Bash", { command: "git push" }]]);
    const first = hook("gate", p, pre("Bash", { command: "gh pr create --fill" }));
    assert.ok(denied(first));
    assert.match(first.hookSpecificOutput.permissionDecisionReason, /reminder.*retry/s);
    assert.equal(hook("gate", p, pre("Bash", { command: "gh pr create --fill" })), null);
  });

  it("a never rule refuses the situation itself; prose rules and other calls pass", () => {
    const p = project([]);
    assert.ok(denied(hook("gate", p, pre("Read", { file_path: `${p.dir}/.env` }))));
    assert.equal(hook("gate", p, pre("Read", { file_path: `${p.dir}/src/a.ts` })), null);
    assert.equal(hook("gate", p, pre("Bash", { command: "ls" })), null);
  });

  // "Start an issue" begins in the user's words, which are never recorded. The
  // handoff that follows says it is for an issue by carrying one; the fact
  // keeps only that it did, so a handoff for other work is not the situation.
  it("a call that names an issue can be its own situation", () => {
    const p = project([]);
    const handoff = (input) => hook("gate", p, pre("mcp__app__handoff", input));
    assert.equal(handoff({ task: "tidy the docs" }), null);
    assert.ok(denied(handoff({ task: "build it", issue: { number: 66, title: "Push", url: "u" } })));
    const loaded = project([["Skill", { skill: "start-issue" }]]);
    assert.equal(hook("gate", loaded, pre("mcp__app__handoff", { issue: { number: 66 } })), null);
    assert.deepEqual(callFact("mcp__app__handoff", { issue: { number: 66, title: "secret plan" } }, "/p"), { ts: 0, tool: "mcp__app__handoff", issue: true });
  });

  it("a doc read with cat satisfies a rule that asks for reading it first", () => {
    const fresh = project([]);
    assert.ok(denied(hook("gate", fresh, pre("Edit", { file_path: `${fresh.dir}/docs/a.md` }))));
    const p = project([["Bash", { command: "sed -n 1,40p docs/guide.md" }]]);
    assert.equal(hook("gate", p, pre("Edit", { file_path: `${p.dir}/docs/a.md` })), null);
  });

  // An engine without a Skill tool (Antigravity) loads a skill by opening its file.
  it("a skill read from its SKILL.md counts as loaded; another file or another skill's does not", () => {
    const edit = (...calls) => {
      const p = project(calls);
      return hook("gate", p, pre("Edit", { file_path: `${p.dir}/src/a.ts` }));
    };
    assert.equal(edit(["Read", { file_path: ".claude/skills/tdd/SKILL.md" }]), null);
    assert.equal(edit(["Bash", { command: "cat .claude/skills/tdd/SKILL.md" }]), null);
    assert.ok(denied(edit(["Read", { file_path: ".claude/skills/tdd/tests.md" }])));
    assert.ok(denied(edit(["Read", { file_path: ".claude/skills/not-tdd/SKILL.md" }])));
    assert.ok(denied(edit(["Read", { file_path: ".claude/skills/tdd/SKILL.md" }, { is_error: true, content: "no such file" }])));
    assert.ok(denied(edit(["Edit", { file_path: ".claude/skills/tdd/SKILL.md" }])), "editing a skill is not loading it");
  });

  it("with no catalog or a broken payload it stays silent", () => {
    const p = project([]);
    fs.rmSync(path.join(p.dir, "docs"), { recursive: true });
    assert.equal(hook("gate", p, pre("Edit", { file_path: `${p.dir}/src/a.ts` })), null);
    const out = execFileSync(process.execPath, [ALS, "gate"], { input: "nope", encoding: "utf8" });
    assert.equal(out, "");
  });
});

describe("als stop", () => {
  const stop = (extra = {}) => ({ hook_event_name: "Stop", stop_hook_active: false, ...extra });
  const failing = ["Bash", { command: "npm test" }, { is_error: true, content: "# pass 3\n# fail 1\n" }];
  const passing = ["Bash", { command: "npm test" }, { is_error: false, content: "# pass 4\n# fail 0\n" }];

  it("holds the stop once after a check failed and was fixed, asking for the retro", () => {
    const p = project([failing, passing]);
    const out = hook("stop", p, stop());
    assert.equal(out.decision, "block");
    assert.match(out.reason, /retro/);
    assert.equal(hook("stop", p, stop()), null);
  });

  it("holds it for rework on a committed file too, but not once the retro ran or for a clean session", () => {
    const edit = ["Edit", { file_path: "src/a.ts" }];
    const rework = project([edit, ["Bash", { command: "git commit -m x" }], edit]);
    assert.equal(hook("stop", rework, stop())?.decision, "block");
    assert.equal(hook("stop", project([failing, passing, ["Skill", { skill: "retro" }]]), stop()), null);
    assert.equal(hook("stop", project([failing, passing, ["Read", { file_path: ".claude/skills/retro/SKILL.md" }]]), stop()), null);
    assert.equal(hook("stop", project([passing]), stop()), null);
    assert.equal(hook("stop", project([failing, passing]), stop({ stop_hook_active: true })), null);
  });
});

describe("the starter catalog", () => {
  it("is valid and gates the moments the kit promises", () => {
    const template = JSON.parse(fs.readFileSync(path.join(here, "../template/rules.json"), "utf8"));
    buildKnowledge(template, []);
    const ruleFor = (name, input) => gateDecision({ catalog: template, facts: [], pending: callFact(name, input, "/p"), nudged: new Set() })?.rule;
    assert.equal(ruleFor("Edit", { file_path: "/p/src/main/ipc.ts" }), "test-first");
    assert.equal(ruleFor("Edit", { file_path: "/p/src/main/ipc.test.ts" }), undefined);
    assert.equal(ruleFor("Bash", { command: "gh pr create --fill" }), "review-before-pr");
    assert.equal(ruleFor("Write", { file_path: "/p/.claude/skills/x/SKILL.md" }), "write-for-agents");
    assert.equal(ruleFor("Bash", { command: "npx als plus x --note y" }), "retro-before-filing");
    assert.equal(ruleFor("Bash", { command: "node node_modules/als/bin/als.mjs propose x" }), "retro-before-filing");
    assert.equal(ruleFor("Bash", { command: "npx als knowledge" }), undefined);
    assert.equal(ruleFor("Bash", { command: "npm test | tail -5" }), "unpiped-checks");
    assert.equal(ruleFor("Read", { file_path: "/p/.env" }), "no-secret-reads");
  });
});

describe("als try", () => {
  it("says which rule would stop a call, as if nothing had happened in the session yet", () => {
    const p = project([]);
    const t = (...args) => execFileSync(process.execPath, [ALS, "try", ...args, "--project", p.dir], { encoding: "utf8" });
    assert.match(t("Edit", "src/a.ts"), /tdd-first.*enforced.*Load tdd before writing source/s);
    assert.match(t("Bash", "gh pr create --fill"), /review-first.*jit/s);
    assert.match(t("Bash", "ls -la"), /passes/);
  });
});

describe("skills the user starts", () => {
  it("a /retro typed by the user counts as the retro having run", () => {
    const p = project([["Bash", { command: "npm test" }, { is_error: true, content: "# pass 1\n# fail 1\n" }], ["Bash", { command: "npm test" }, { content: "# pass 2\n# fail 0\n" }]]);
    fs.appendFileSync(p.transcript, JSON.stringify({ type: "user", message: { role: "user", content: "<command-message>retro</command-message>\n<command-name>/retro</command-name>" } }) + "\n");
    assert.equal(hook("stop", p, { hook_event_name: "Stop", stop_hook_active: false }), null);
  });
});

describe("a file changed through the shell", () => {
  const ran = (p, command, cwd = p.dir) =>
    hook("gate", p, { ...pre("Bash", { command }), cwd })?.hookSpecificOutput.permissionDecisionReason ?? null;

  it("meets the same rule as the Edit tool", () => {
    const p = project([]);
    assert.match(ran(p, "sed -i 's/a/b/' src/x.ts"), /tdd-first/);
    assert.match(ran(p, "node -e 'fs.writeFileSync(\"src/x.ts\", \"\")'"), /tdd-first/);
    assert.equal(ran(p, "grep -n a src/x.ts"), null);
    assert.equal(ran(project([["Skill", { skill: "tdd" }]]), "sed -i 's/a/b/' src/x.ts"), null);
  });
  it("counts as the earlier edit a rule asks for", () => {
    const p = project([["Bash", { command: "sed -i 's/a/b/' CHANGELOG.md" }]]);
    const rules = { situations: [{ id: "release", label: "Release", when: { cmd: "^npm run release$" } }], rules: [{ id: "changelog-first", kind: "tripwire", level: "enforced", status: "active", title: "Write the changelog first", situation: "release", target: "CHANGELOG.md", check: { before: { tools: ["Edit"], file: "^CHANGELOG\\.md$" } } }] };
    fs.writeFileSync(path.join(p.dir, "docs/agents/rules.json"), JSON.stringify(rules));
    assert.equal(ran(p, "npm run release"), null);
    fs.writeFileSync(p.transcript, "");
    assert.match(ran(p, "npm run release"), /changelog-first/);
  });
  it("starts from the folder the call runs in, and opens a script left outside the project", () => {
    const p = project([]);
    fs.mkdirSync(path.join(p.dir, "src"));
    assert.match(ran(p, "sed -i 's/a/b/' x.ts", path.join(p.dir, "src")), /tdd-first/);
    const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "als-s-")), "e.mjs");
    fs.writeFileSync(script, 'fs.writeFileSync("src/x.ts", "")');
    assert.match(ran(p, `node ${script}`), /tdd-first/);
  });
});
