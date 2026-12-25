// lib/hooks.mjs
//
// The Claude Code hooks that act during a session, as functions from a hook
// payload to the hook's answer (null: say nothing). `bin/als.mjs` only reads
// stdin and prints. Both read the session from Claude Code's transcript and
// the rules from `docs/agents/rules.json`; per-session state (which jit rules
// already nudged, whether the retro was asked) lives under .agent/als/hooks/,
// and each refusal is logged to .agent/als/refusals.jsonl for the map; both in
// the main checkout, so a worktree chat's outlive its worktree. The rules are
// the session's own checkout's: a branch can carry a changed catalog.

import fs from "node:fs";
import path from "node:path";

import { callFact } from "./calls.mjs";
import { keepCheckStatus } from "./checkStatus.mjs";
import { REFUSALS } from "./facts.mjs";
import { gateDecision } from "./gate.mjs";
import { inMainCheckout } from "./projectPath.mjs";
import { retroReason } from "./stop.mjs";
import { transcriptFacts } from "./transcript.mjs";

export const CATALOG = "docs/agents/rules.json";
export { REFUSALS } from "./facts.mjs";

function readCatalog(projectDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, CATALOG), "utf8"));
  } catch {
    return null;
  }
}

function sessionState(projectDir, session) {
  const file = inMainCheckout(path.join(projectDir, ".agent/als/hooks", `${path.basename(String(session))}.json`));
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // First hook of the session.
  }
  return {
    state,
    save() {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(state));
    },
  };
}

/**
 * The call changed so a piped check keeps its status, when the catalog asks for it. It carries no decision: an
 * "allow" here would run the command without the permission prompt it is due.
 */
export function checkStatusAnswer(payload, catalog) {
  if (catalog.keepCheckStatus !== true || payload.tool_name !== "Bash") return null;
  const command = keepCheckStatus(payload.tool_input?.command ?? "");
  return command ? { hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { ...payload.tool_input, command } } } : null;
}

/** Whether a rule asks for an earlier edit. Few do, and reading every past command for its edits would slow each call of a long chat. */
const asksForEdits = (catalog) => (catalog.rules ?? []).some((r) => r.check?.before && takesEdits(r.check.before));
const takesEdits = (when) => (when.tools ? when.tools.some((t) => /^(Edit|MultiEdit|Write)$/.test(t)) : !!when.file) || !!when.any?.some(takesEdits);

/** PreToolUse: refuse a call that breaks a jit or enforced rule; let the rest through, a piped check with its status kept. */
export function runGate(payload, projectDir) {
  if (!payload?.session_id) return null;
  const catalog = readCatalog(projectDir);
  if (!catalog) return null;
  const s = sessionState(projectDir, payload.session_id);
  const nudged = new Set(s.state.nudged ?? []);
  const decision = gateDecision({
    catalog,
    facts: transcriptFacts(payload.transcript_path, projectDir, { changes: asksForEdits(catalog) }),
    pending: callFact(payload.tool_name, payload.tool_input, projectDir, 0, { cwd: payload.cwd, openScripts: true }),
    nudged,
  });
  if (!decision) return checkStatusAnswer(payload, catalog);
  // Bookkeeping that fails must not lose the refusal: a guardrail holds even
  // when .agent/ can't be written.
  try {
    if (decision.level === "jit") {
      s.state.nudged = [...nudged, decision.rule];
      s.save();
    }
    const log = inMainCheckout(path.join(projectDir, REFUSALS));
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, `${JSON.stringify({ ts: Date.now(), session: String(payload.session_id), rule: decision.rule, level: decision.level })}\n`);
  } catch {
    // The refusal below still goes out.
  }
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: decision.reason } };
}

/** Stop: hold the finish once when the session has a lesson and no retro. */
export function runStop(payload, projectDir) {
  if (!payload?.session_id || payload.stop_hook_active) return null;
  const s = sessionState(projectDir, payload.session_id);
  if (s.state.retroAsked) return null;
  const reason = retroReason(transcriptFacts(payload.transcript_path, projectDir, { changes: false }));
  if (!reason) return null;
  s.state.retroAsked = true;
  s.save();
  return { decision: "block", reason };
}
