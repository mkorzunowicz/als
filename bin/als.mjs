#!/usr/bin/env node
// The Agent Learning System's command line (docs/als.md in the als repo).
//
//   als knowledge [--project <dir>] [--rules <file>] [--days <n>]
//       Measures the rule catalog against the project's sessions and writes
//       .agent/reports/als-knowledge.html (the Map · Inbox · Rules page).
//   als accept <rule id> [--project <dir>] [--rules <file>]
//   als reject <rule id> ...
//       A person's decision on a proposed rule: accept makes it active, reject
//       retires it. Only the rule's status changes in the catalog file.
//   als record
//       A Claude Code hook: reads the hook's JSON on stdin and appends the
//       session's facts under .agent/als/events/. Always exits 0.
//   als gate
//       A Claude Code PreToolUse hook: refuses a call that breaks a jit or
//       enforced rule in the catalog (lib/gate.mjs). Silent otherwise.
//   als stop
//       A Claude Code Stop hook: holds the stop once, asking for the retro
//       skill, after a fixed failing check, rework or a revert (lib/stop.mjs).
//   als timeline <rule id> [--days <n>]
//       The rule over time: its changes from git, sessions per week, and
//       before against after the latest change. The map's cards show the same.
//   als try <Tool> <path or command>
//       A dry run of the gate for one call, at the start of a session: which
//       rule would stop it, or "passes" (and what a changed command runs as). How adoption proves its wiring.
//   als session [<id>]
//       One session (the latest by default) as a numbered timeline with its
//       outcome: what the retro skill reads.
//   als rules
//       The live rules and situations, for an agent to read before it files
//       a finding.
//   als propose <rule id> --kind <tripwire|guide|skill> --level <prose|jit|enforced>
//       --category <retro category> [--why-prose <text>] --situation <id>
//       [--never --instead <text>]   (a guardrail: the situation itself is refused)
//       [--situation-label <label>] --target <path> --title <text> --note <text>
//       [--session <id>]
//       An agent's new finding, as a proposed rule in the Inbox. Refused when a
//       live rule already covers the situation and target: +1 that one instead.
//   als plus <rule id> --category <retro category> --note <text> [--session <id>]
//       The same thing happened again: one more vote on a proposed or active rule.
//
// --project defaults to the current directory, --rules to
// docs/agents/rules.json inside it, --days to 30 (0 = every session), --out to
// .agent/reports/als-knowledge.html inside the project.

import fs from "node:fs";
import path from "node:path";

import { callFact } from "../lib/calls.mjs";
import { readRefusals, readSessions } from "../lib/facts.mjs";
import { DAY } from "../lib/format.mjs";
import { gateDecision } from "../lib/gate.mjs";
import { ruleChanges } from "../lib/history.mjs";
import { recordHook } from "../lib/hookRecorder.mjs";
import { CATALOG, checkStatusAnswer, runGate, runStop } from "../lib/hooks.mjs";
import { buildKnowledge, setRuleStatus } from "../lib/knowledge.mjs";
import { renderKnowledgePage } from "../lib/knowledgePage.mjs";
import { plusRule, proposeRule, reviewList } from "../lib/proposals.mjs";
import { sessionText } from "../lib/sessionText.mjs";
import { timelineText } from "../lib/timelineText.mjs";


function parse(argv) {
  const [command, ...rest] = argv;
  const opts = { command, args: [], flags: {}, project: process.cwd(), rules: null, out: null, days: 30 };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--project") opts.project = path.resolve(rest[++i]);
    else if (a === "--rules") opts.rules = path.resolve(rest[++i]);
    else if (a === "--out") opts.out = path.resolve(rest[++i]);
    else if (a === "--days") opts.days = Number(rest[++i]);
    // --never is a switch; every other option of propose and plus takes a value.
    else if (a === "--never") opts.flags.never = "true";
    else if (a.startsWith("--") && (command === "propose" || command === "plus")) opts.flags[a.slice(2)] = rest[++i];
    else opts.args.push(a);
  }
  opts.rules ??= path.join(opts.project, CATALOG);
  return opts;
}

/** A hook's payload and its project, or null when stdin is no JSON. */
function hookInput() {
  try {
    const payload = JSON.parse(fs.readFileSync(0, "utf8"));
    return { payload, projectDir: process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd() };
  } catch {
    return null;
  }
}

/** Run a hook and print its answer; a broken hook says nothing, so the session goes on. */
function hook(run) {
  try {
    const input = hookInput();
    const out = input && run(input.payload, input.projectDir);
    if (out) process.stdout.write(JSON.stringify(out));
  } catch {
    // Nothing printed: the call or the stop goes ahead.
  }
}

/** The catalog measured against the project's sessions, with each rule's changes from git. */
function loadKnowledge(opts) {
  const catalog = JSON.parse(fs.readFileSync(opts.rules, "utf8"));
  const sinceMs = opts.days > 0 ? Date.now() - opts.days * DAY : 0;
  const changes = ruleChanges(opts.project, path.relative(opts.project, opts.rules));
  const refusals = readRefusals({ projectDir: opts.project, sinceMs });
  return buildKnowledge(catalog, readSessions({ projectDir: opts.project, sinceMs }), { changes, refusals });
}

function main() {
  if (process.argv[2] === "stop") return hook(runStop);
  if (process.argv[2] === "gate") return hook(runGate);
  if (process.argv[2] === "record") {
    const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    recordHook(fs.readFileSync(0, "utf8"), { projectDir });
    return;
  }
  const opts = parse(process.argv.slice(2));
  if (opts.command === "knowledge") {
    const k = loadKnowledge(opts);
    const out = opts.out ?? path.join(opts.project, ".agent/reports/als-knowledge.html");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, renderKnowledgePage(k, { project: path.basename(opts.project), generatedAt: Date.now() }));
    console.log(`${out}: ${k.rules.length} rules, ${k.inbox.length} proposed, ${k.sessions} sessions`);
    return;
  }
  if (opts.command === "accept" || opts.command === "reject") {
    const id = opts.args[0];
    if (!id) throw new Error(`usage: als ${opts.command} <rule id>`);
    setRuleStatus(opts.rules, id, opts.command === "accept" ? "active" : "retired");
    console.log(`${id}: ${opts.command === "accept" ? "active" : "retired"} in ${path.relative(process.cwd(), opts.rules) || opts.rules}`);
    return;
  }
  if (opts.command === "timeline") {
    const id = opts.args[0];
    if (!id) throw new Error("usage: als timeline <rule id>");
    const k = loadKnowledge(opts);
    const rule = [...k.rules, ...k.inbox].find((r) => r.id === id);
    if (!rule) throw new Error(`no live rule ${id}; \`als rules\` lists them`);
    process.stdout.write(timelineText(rule));
    return;
  }
  if (opts.command === "try") {
    const [tool, ...rest] = opts.args;
    if (!tool || !rest.length) throw new Error("usage: als try <Tool> <path or command>");
    const arg = rest.join(" ");
    const input = tool === "Bash" ? { command: arg } : tool === "Skill" ? { skill: arg } : { file_path: path.resolve(opts.project, arg) };
    const catalog = JSON.parse(fs.readFileSync(opts.rules, "utf8"));
    const d = gateDecision({ catalog, facts: [], pending: callFact(tool, input, opts.project), nudged: new Set() });
    const changed = checkStatusAnswer({ tool_name: tool, tool_input: input }, catalog)?.hookSpecificOutput.updatedInput.command;
    console.log(d ? `${d.rule} (${d.level}): ${d.reason}` : `${tool} ${arg}: passes${changed ? `; runs as: ${changed}` : ""}`);
    return;
  }
  if (opts.command === "session") {
    const sessions = readSessions({ projectDir: opts.project });
    const s = opts.args[0] ? sessions.find((x) => x.id === opts.args[0]) : sessions.at(-1);
    if (!s) throw new Error(opts.args[0] ? `no session ${opts.args[0]}` : "no sessions recorded yet");
    process.stdout.write(sessionText(s));
    return;
  }
  if (opts.command === "rules") {
    process.stdout.write(reviewList(JSON.parse(fs.readFileSync(opts.rules, "utf8"))));
    return;
  }
  if (opts.command === "propose") {
    const f = opts.flags;
    proposeRule(opts.rules, { id: opts.args[0], kind: f.kind, level: f.level, never: f.never === "true", instead: f.instead, whyProse: f["why-prose"], category: f.category, title: f.title, situation: f.situation, situationLabel: f["situation-label"], target: f.target, note: f.note, session: f.session });
    console.log(`${opts.args[0]}: proposed; it is in the Inbox for a person to accept`);
    return;
  }
  if (opts.command === "plus") {
    plusRule(opts.rules, opts.args[0], { note: opts.flags.note, category: opts.flags.category, session: opts.flags.session });
    console.log(`${opts.args[0]}: +1`);
    return;
  }
  throw new Error("usage: als knowledge [--days <n>] [--out <file>] | accept <id> | reject <id> | record | gate | stop | timeline <id> [--days <n>] | try <Tool> <arg> | session [<id>] | rules | propose <id> ... | plus <id> --note <text>  [--project <dir>] [--rules <file>]");
}

try {
  main();
} catch (err) {
  console.error(err?.message ?? err);
  process.exit(1);
}
