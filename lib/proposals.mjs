// server/als/proposals.mjs
//
// The agent's side of the knowledge map's Inbox. After a session that went
// wrong (a failing check, rework, a correction from the user), the agent reads
// the live rules (`reviewList`) and either +1s the one that already covers what
// happened (`plusRule`) or proposes a new one (`proposeRule`).
//
// Each finding is one vote: a time, an optional session id and a short note.
// Votes are what make a proposal worth a person's look, so a second rule for a
// situation and target that already have one is refused and pointed at the rule
// to +1. An agent only ever writes `proposed` rules with no check; a person
// accepts them (knowledge.mjs `setRuleStatus`) and writes the check.

import fs from "node:fs";

import { addRule, addSituation, addVote } from "./catalogText.mjs";
import { KINDS, LEVELS } from "./knowledge.mjs";

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** "Running overlay tests" → "running-overlay-tests". */
const kebab = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * The retro skill's categories, plus a rule on the map that was skipped. A
 * finding names one, so filing it means having sorted it the retro's way.
 */
export const CATEGORIES = ["navigation", "checks", "standards", "agents-md", "tool-economy", "no-op", "information-access", "skipped-rule"];
const NOTE_MAX = 500;

/** @param {{ note: string, category?: string, session?: string, now?: number }} v */
function voteOf({ note, category, session, now }) {
  if (!CATEGORIES.includes(category ?? "")) {
    throw new Error(`a category is required, one of ${CATEGORIES.join(", ")}: sort the finding with the retro skill first`);
  }
  const text = String(note ?? "").trim();
  if (!text) throw new Error("a note is required: one or two sentences on what happened");
  if (text.length > NOTE_MAX) throw new Error(`the note is over ${NOTE_MAX} characters; keep it to what happened`);
  return { ts: now ?? Date.now(), ...(session ? { session: String(session) } : {}), category, note: text };
}

const rejected = (id) => `rule ${id} was rejected before; tell the user what happened instead of filing it again`;

/**
 * Add a proposed rule whose first vote is the finding.
 * @param {string} file the catalog (docs/agents/rules.json)
 * @param {{ id: string, kind: string, level: string, never?: boolean, instead?: string, whyProse?: string, title: string, situation: string, situationLabel?: string, target: string, note: string, category: string, session?: string, now?: number }} p
 */
export function proposeRule(file, p) {
  if (!ID.test(p.id ?? "")) throw new Error(`id must be kebab-case, like read-ui-pitfalls (got ${p.id})`);
  // A new situation named only by its label gets its id from it.
  if (!p.situation?.trim() && p.situationLabel?.trim()) p = { ...p, situation: kebab(p.situationLabel) };
  if (!p.situation?.trim()) throw new Error("a situation is required: --situation <id> from `als rules`, or --situation-label to add a new one");
  if (!KINDS.includes(p.kind)) throw new Error(`kind must be one of ${KINDS.join(", ")}`);
  if (!p.title?.trim()) throw new Error("a title is required");
  if (!p.target?.trim()) throw new Error("a target is required: the doc, skill or file the rule points to");
  const vote = voteOf(p);
  if (!LEVELS.includes(p.level)) throw new Error(`level must be one of ${LEVELS.join(", ")}: where the fix should live`);
  // The retro's rule: a mistake a check could catch gets the check, not a sentence.
  if (p.category === "checks" && p.level === "prose" && !p.whyProse?.trim()) {
    throw new Error("a finding a check could catch is filed as jit or enforced; filed as prose it needs --why-prose saying why no check can see it");
  }
  // A prohibition is filed as a guardrail: refused at the gate, with what to do instead.
  if (p.never && !p.instead?.trim()) throw new Error("a guardrail (--never) needs --instead: what the agent should do rather than the forbidden call");
  const text = fs.readFileSync(file, "utf8");
  const catalog = JSON.parse(text);
  catalog.situations ??= [];
  catalog.rules ??= [];
  let next = text;
  const same = catalog.rules.find((r) => r.id === p.id);
  if (same) throw new Error(same.status === "retired" ? rejected(p.id) : `rule ${p.id} exists (${same.status}); +1 it with \`als plus ${p.id}\``);
  const covering = catalog.rules.find((r) => r.status !== "retired" && r.situation === p.situation && r.target === p.target);
  if (covering) throw new Error(`rule ${covering.id} already covers ${p.situation} → ${p.target}; +1 it with \`als plus ${covering.id}\``);
  if (!catalog.situations.some((s) => s.id === p.situation)) {
    if (!p.situationLabel?.trim()) {
      throw new Error(`unknown situation ${p.situation}; use one of ${catalog.situations.map((s) => s.id).join(", ")}, or add --situation-label to make a new one`);
    }
    if (!ID.test(p.situation)) throw new Error(`situation id must be kebab-case (got ${p.situation})`);
    next = addSituation(next, { id: p.situation, label: p.situationLabel.trim(), when: null });
  }
  next = addRule(next, {
    id: p.id,
    kind: p.kind,
    level: p.level,
    status: "proposed",
    title: p.title.trim(),
    situation: p.situation,
    target: p.target.trim(),
    source: "Proposed by an agent",
    evidence: vote.note,
    ...(p.whyProse?.trim() ? { whyProse: p.whyProse.trim() } : {}),
    ...(p.instead?.trim() ? { instead: p.instead.trim() } : {}),
    check: p.never ? { never: true } : null,
    votes: [vote],
  });
  fs.writeFileSync(file, next);
}

/**
 * +1 a proposed or active rule: the same thing happened again. Once per session.
 * @param {string} file
 * @param {string} id
 * @param {{ note: string, category: string, session?: string, now?: number }} v
 */
export function plusRule(file, id, v) {
  const vote = voteOf(v);
  const text = fs.readFileSync(file, "utf8");
  const catalog = JSON.parse(text);
  const rule = catalog.rules?.find((r) => r.id === id);
  if (!rule) throw new Error(`no rule ${id}; \`als rules\` lists them`);
  if (rule.status === "retired") throw new Error(rejected(id));
  if (vote.session && (rule.votes ?? []).some((x) => x.session === vote.session)) throw new Error(`rule ${id} already has a +1 from session ${vote.session}`);
  fs.writeFileSync(file, addVote(text, id, vote));
}

/** The live rules as plain lines, for the agent to check before proposing. */
export function reviewList(catalog) {
  const live = (catalog.rules ?? []).filter((r) => r.status !== "retired");
  const width = Math.max(4, ...live.map((r) => r.id.length));
  const sitWidth = Math.max(9, ...live.map((r) => r.situation.length));
  const lines = live.map((r) => {
    const votes = r.votes?.length ? `  +1 ×${r.votes.length}` : "";
    return `${r.id.padEnd(width)}  ${r.status.padEnd(8)}  ${r.situation.padEnd(sitWidth)}  ${r.title} → ${r.target}${votes}`;
  });
  const situations = (catalog.situations ?? []).map((s) => `${s.id}: ${s.label}`).join("; ");
  return `${lines.join("\n")}\n\nSituations: ${situations}\n`;
}
