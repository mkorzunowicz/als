// lib/timelineText.mjs
//
// One rule over time as plain text (`als timeline <rule>`), for a person in a
// terminal and for the retro skill: its changes from git, sessions per week,
// and before against after the latest change. The same numbers as the card.

import { day, of } from "./format.mjs";
import { MIN_SIDE } from "./knowledge.mjs";

/** @param {any} r a rule from buildKnowledge */
export function timelineText(r) {
  const t = r.timeline;
  const lines = [`${r.id}: ${r.title} (${r.level}, ${r.status})`];
  if (!r.measured) return `${lines[0]}\nnot measured: the facts can't see its situation\n`;
  lines.push("", "changes:");
  if (t.changes.length) for (const c of t.changes) lines.push(`  ${day(c.ts)}  ${c.what}  (${c.sha})`);
  else lines.push("  none recorded in git");
  lines.push("", "weeks (followed / broken):");
  if (t.weeks.length) for (const w of t.weeks) lines.push(`  ${day(w.start)}  ${w.followed} / ${w.broken}`);
  else lines.push("  it never came up");
  const sp = t.split;
  if (sp) {
    lines.push("");
    if (!sp.enough) lines.push(`too few sessions to compare: ${sp.before.cameUp} before, ${sp.after.cameUp} after (${MIN_SIDE} each needed)`);
    else lines.push(
      `followed: ${of(sp.before.followed, sp.before.cameUp)} before → ${of(sp.after.followed, sp.after.cameUp)} after (split ${day(sp.at)})`,
      `checks passed at the end: ${of(sp.before.lastPass, sp.before.checked)} → ${of(sp.after.lastPass, sp.after.checked)}`,
      `reworked a committed file: ${of(sp.before.reworked, sp.before.cameUp)} → ${of(sp.after.reworked, sp.after.cameUp)}`,
    );
  }
  return `${lines.join("\n")}\n`;
}
