// lib/gate.mjs
//
// A rule acting at the moment it applies. Before each tool call (Claude Code's
// PreToolUse hook), the call is matched against the catalog's active rules
// whose level is above prose:
//
//   enforced  the call is refused until the rule is satisfied.
//   jit       the call is refused once per session, with the reason, so the
//             agent reads it at the right moment; a retry goes through.
//
// A rule is broken by this call when its check says so: `before` needs a match
// earlier in the session, `not` refuses a call that matches, `never` refuses
// the situation itself. `alsoInSession` can only be judged after the session,
// so it stays with the map. A rule's `instead` is what the refusal tells the
// agent to do rather than the call it made.

import { matcher } from "./knowledge.mjs";

/** Text ending in one full stop, unless it already ends in . ! or ? */
const sentence = (text) => {
  const t = String(text).trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/**
 * @param {{ catalog: any, facts: import("./facts.mjs").Fact[], pending: import("./facts.mjs").Fact, nudged: Set<string> }} s
 * @returns {{ rule: string, level: "jit" | "enforced", reason: string } | null}
 */
export function gateDecision({ catalog, facts, pending, nudged }) {
  const situations = new Map((catalog?.situations ?? []).map((x) => [x.id, x]));
  for (const r of catalog?.rules ?? []) {
    if (r.status !== "active" || (r.level !== "jit" && r.level !== "enforced") || !r.check) continue;
    const when = situations.get(r.situation)?.when;
    if (!when || !matcher(when)(pending)) continue;
    const c = r.check;
    const broken = "before" in c ? !facts.some(matcher(c.before)) : "not" in c ? matcher(c.not)(pending) : "never" in c;
    if (!broken) continue;
    if (r.level === "jit" && nudged.has(r.id)) continue;
    // Say what to do: something missing comes first; a call that is itself the breach goes another way.
    const todo =
      "before" in c
        ? ` Do this first: ${r.target}, then retry.`
        : r.instead
          ? ` Instead: ${sentence(r.instead)}`
          : " This call breaks it: do it another way.";
    const reason =
      r.level === "enforced"
        ? `${r.title} (rule ${r.id}, enforced).${todo}`
        : `${r.title} (rule ${r.id}, a reminder at the moment it applies).${todo} If it truly does not apply here, retry and it goes through.`;
    return { rule: r.id, level: r.level, reason };
  }
  return null;
}
