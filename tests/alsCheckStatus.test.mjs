/**
 * A check piped into a filter reports the filter's status, so a failing
 * `npm test | tail` reads as a success. With `"keepCheckStatus": true` in the
 * catalog the gate hook changes the call to end with the check's own status.
 * Run in a real bash, because the shell's behaviour is the point.
 */

import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { keepCheckStatus } from "../lib/checkStatus.mjs";

const ALS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../bin/als.mjs");

/** A folder whose `check:pass` and `check:fail` print a lot, like a test runner; it fails if its reader leaves early. */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-cs-"));
fs.mkdirSync(path.join(dir, "bin"));
fs.writeFileSync(path.join(dir, "notes.txt"), "a note\n");
fs.writeFileSync(
  path.join(dir, "bin/npm"),
  `#!/bin/sh\nseq -f 'line %.0f' 40000 || exit 1\n[ "$2" != check:fail ] || exit 3\n`,
  { mode: 0o755 },
);
const shell = { cwd: dir, encoding: /** @type {const} */ ("utf8"), env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}` } };
const bash = (command) => spawnSync("bash", ["-c", command], shell);
const bashAsync = (command) =>
  new Promise((resolve) => {
    const child = execFile("bash", ["-c", command], { ...shell, maxBuffer: 1 << 24 }, (_err, stdout) => resolve({ status: child.exitCode, stdout }));
    child.stdin.end();
  });

describe("keepCheckStatus", () => {
  it("makes a piped check end with the check's status, printing the same", async () => {
    const filters = ["tail -3", "head -3", "grep 'line 7' | head -2", "grep nothing-like-it", 'grep -E "a|line 1" | sort | uniq | wc -l', "tee out.txt | tail -1",
      // Filters that stop early, or never read what they are piped.
      "grep -q line", "grep -m1 line", "sed 3q", "sed '3!q'", "awk 'NR>3{exit}'", "tail -n 0", "tail -1 notes.txt", "cat notes.txt", "wc -l < notes.txt", "node -e 'console.log(1)'", "grep 7\\ | tail -1"];
    const cases = filters.flatMap((f) => [["check:pass", 0], ["check:fail", 3]].map(([name, status]) => ({ command: `npm run ${name} 2>&1 | ${f}`, status })));
    await Promise.all(
      cases.map(async ({ command, status }) => {
        const kept = keepCheckStatus(command);
        assert.ok(kept, command);
        const [run, plain] = await Promise.all([bashAsync(kept), bashAsync(command)]);
        assert.equal(run.status, status, kept);
        assert.equal(run.stdout, plain.stdout, kept);
      }),
    );
  });

  it("keeps what comes before the check, a failed cd included", () => {
    assert.equal(bash(keepCheckStatus("cd bin && npm run check:fail | tail -1")).status, 3);
    assert.equal(bash(keepCheckStatus("cd nowhere && npm run check:pass | tail -1")).status, 1);
    assert.equal(bash(keepCheckStatus("true || cd nowhere && npm run check:fail | tail -1")).status, 3);
    assert.equal(bash(keepCheckStatus("echo a | grep b; npm run check:pass --watchAll=false | tail -1")).status, 0);
    assert.equal(bash(keepCheckStatus("echo hi; A=1 npm run check:pass | tail -1;\n")).status, 0);
  });

  it("leaves alone a line that needs no change, and every line it cannot be sure about", () => {
    for (const command of [
      "npm test",
      "npm test || true",
      "npm test > out.txt 2>&1",
      "ls | head",
      "echo 'npm test | tail'",
      "set -o pipefail; npm test | tail",
      "npm test | tail; echo done",
      "npm test | tail; exit ${PIPESTATUS[0]}",
      "npm test | tail &",
      "npm test |& tail",
      "npm test | tail -1 \\\n",
      "npm test | grep 9\\;",
      "yes |\nnpm test | tail",
      "npm test |\ntail",
      "cd x &&\nnpm test | tail",
      // The check may not run, and the status would be another command's.
      "true || npm test | tail",
      "! true && npm test | tail",
      "echo a | grep b && npm test | tail",
      "echo a | grep b && cd x && npm test | tail",
      // A watcher never ends its output.
      "npx vitest --watch | head",
      "npx tsc -w | head",
      "npm run test:watch | head",
      "(npm test | tail)",
      'echo "$(npm test | tail)"',
      "for f in a b; do npm test | tail; done",
      "npm test <<EOF | tail\nx\nEOF",
      "npm test | tail # last lines",
      "npm test | 'tail",
      "npm test |",
      "",
    ])
      assert.equal(keepCheckStatus(command), null, command);
  });
});

describe("als gate with keepCheckStatus", () => {
  const catalog = {
    version: 1,
    situations: [{ id: "check", label: "Run a check", when: { class: ["check"] } }],
    rules: [{ id: "no-checks", kind: "tripwire", level: "jit", status: "active", title: "Think first", situation: "check", target: "AGENTS.md", check: { never: true } }],
  };
  const gate = (extra, tool_input) => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "als-csg-"));
    fs.mkdirSync(path.join(project, "docs/agents"), { recursive: true });
    fs.writeFileSync(path.join(project, "docs/agents/rules.json"), JSON.stringify({ ...catalog, ...extra }));
    const run = () => {
      const out = execFileSync(process.execPath, [ALS, "gate"], {
        input: JSON.stringify({ session_id: "s", cwd: project, transcript_path: "", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: project },
        encoding: "utf8",
      });
      return out ? JSON.parse(out).hookSpecificOutput : null;
    };
    return run;
  };

  it("changes the command and keeps the rest of the call, without approving it", () => {
    const run = gate({ keepCheckStatus: true, rules: [] }, { command: "npm test | tail -5", timeout: 9 });
    const { updatedInput, ...rest } = run();
    assert.deepEqual(updatedInput, { command: keepCheckStatus("npm test | tail -5"), timeout: 9 });
    assert.deepEqual(rest, { hookEventName: "PreToolUse" }, "a decision here would skip the permission prompt");
  });

  it("shows the changed command in als try", () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "als-cst-"));
    fs.mkdirSync(path.join(project, "docs/agents"), { recursive: true });
    fs.writeFileSync(path.join(project, "docs/agents/rules.json"), JSON.stringify({ ...catalog, rules: [], keepCheckStatus: true }));
    const out = execFileSync(process.execPath, [ALS, "try", "Bash", "npm test | tail -5", "--project", project], { encoding: "utf8" });
    assert.ok(out.includes(`runs as: ${keepCheckStatus("npm test | tail -5")}`), out);
  });

  it("does nothing until the catalog asks, and a refusal comes first", () => {
    assert.equal(gate({ rules: [] }, { command: "npm test | tail -5" })(), null);
    const run = gate({ keepCheckStatus: true }, { command: "npm run green | tail -5" });
    assert.equal(run().permissionDecision, "deny");
    assert.ok(run().updatedInput, "the retry of a jit rule is changed like any other call");
  });
});
