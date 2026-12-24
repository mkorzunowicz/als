// lib/stop.mjs
//
// When a session should end with a retro. The Stop hook holds the agent's
// stop once, asking for the `retro` skill, when the session shows a lesson in
// its own facts: a check that failed and was later fixed, a committed file
// edited again (rework), or a revert. A session that already ran the retro,
// or went cleanly, ends as usual.

import { reworkOf } from "./facts.mjs";
import { matcher } from "./knowledge.mjs";

/**
 * Why this session needs a retro, or null.
 * @param {import("./facts.mjs").Fact[]} facts
 */
export function retroReason(facts) {
  if (facts.some(matcher({ skill: "retro" }))) return null;
  const checks = facts.filter((f) => f.check).map((f) => f.check.pass);
  const fixed = checks.some((pass, i) => !pass && checks.slice(i + 1).includes(true));
  const { rework, reverts } = reworkOf(facts);
  const seen = [
    fixed ? "a check failed and was fixed" : null,
    rework ? `${rework} committed ${rework === 1 ? "file was" : "files were"} edited again` : null,
    reverts ? "something was reverted" : null,
  ].filter(Boolean);
  if (!seen.length) return null;
  return `Before you finish: in this session ${seen.join(", ")}. Load the retro skill and file what would have prevented it (als plus or als propose), then finish. If there is no lesson, say so in one line and finish.`;
}
