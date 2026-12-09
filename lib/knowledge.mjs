// server/als/knowledge.mjs
//
// The rules the agents were given (a project's rule catalog, e.g.
// `docs/agents/rules.json`) measured against what sessions did (./facts.mjs):
// for each rule, how often its situation came up and whether it was followed.
//
// A catalog has `situations` (what the agent is doing, as a matcher over facts)
// and `rules` (a tripwire, guide or skill attached to one situation, with the
// check that says it was followed). The matcher and check language is small on
// purpose; docs/als.md has it in full.
//
// A number is shown only when the facts back it: a situation with no matcher is
// "unmeasured", one that never came up is "idle", and neither counts as followed.

import fs from "node:fs";

import { setStatus } from "./catalogText.mjs";

/** @typedef {import("./facts.mjs").Fact} Fact */
/** @typedef {import("./facts.mjs").Session} Session */
/**
 * @typedef {{ tools?: string[], file?: string, cmd?: string, class?: string[], piped?: boolean, skill?: string, any?: When[] }} When
 * Every field given must match; `any` matches when one of its matchers does.
 */
/**
 * @typedef {{ before: When } | { not: When } | { alsoInSession: When[] } | { never: true }} Check
 * before: something matching came earlier in the session than the situation's first occurrence.
 * not: no occurrence of the situation itself matches.
 * alsoInSession: every matcher matches somewhere in the session.
 * never: the situation coming up is the breach.
 */

export const RULE_STATUSES = ["proposed", "active", "retired"];
export const KINDS = ["tripwire", "guide", "skill"];
export const LEVELS = ["prose", "jit", "enforced"];

/** @param {When} when @returns {(f: Fact) => boolean} */
export function matcher(when) {
  const file = when.file ? new RegExp(when.file) : null;
  const cmd = when.cmd ? new RegExp(when.cmd) : null;
  const any = when.any?.map(matcher);
  return (f) =>
    (!when.tools || when.tools.includes(f.tool)) &&
    (!file || (typeof f.file === "string" && file.test(f.file))) &&
    (!cmd || (!!f.cmd && cmd.test(f.cmd.head))) &&
    (!when.class || (!!f.cmd && when.class.includes(f.cmd.class))) &&
    (when.piped === undefined || (!!f.cmd && f.cmd.piped === when.piped)) &&
    (!when.skill || f.skill === when.skill) &&
    (!any || any.some((m) => m(f)));
}

/**
 * One session against one rule.
 * @returns {{ came: boolean, broken: boolean, occurrences: number, brokenOccurrences: number }}
 */
function judge(session, isSituation, check) {
  const facts = session.facts;
  const at = facts.map((f, i) => (isSituation(f) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return { came: false, broken: false, occurrences: 0, brokenOccurrences: 0 };
  let brokenAt = [];
  if ("before" in check) {
    const m = matcher(check.before);
    brokenAt = at.filter((i) => !facts.slice(0, i).some(m));
  } else if ("not" in check) {
    const m = matcher(check.not);
    brokenAt = at.filter((i) => m(facts[i]));
  } else if ("alsoInSession" in check) {
    const missing = check.alsoInSession.map(matcher).some((m) => !facts.some(m));
    brokenAt = missing ? at : [];
  } else if ("never" in check) {
    brokenAt = at;
  }
  return { came: true, broken: brokenAt.length > 0, occurrences: at.length, brokenOccurrences: brokenAt.length };
}

/**
 * How a group of sessions went: how many ran a check, how many of those ended
 * on a passing one, and how many reworked a committed file or reverted.
 * @typedef {{ sessions: number, checked: number, lastPass: number, reworked: number, reverted: number }} Group
 */
const emptyGroup = () => ({ sessions: 0, checked: 0, lastPass: 0, reworked: 0, reverted: 0 });

/** @param {Group} g @param {Session} s */
function addTo(g, s) {
  const o = s.outcome;
  g.sessions += 1;
  if (o?.checks?.last) {
    g.checked += 1;
    if (o.checks.last === "pass") g.lastPass += 1;
  }
  if (o?.rework > 0) g.reworked += 1;
  if (o?.reverts > 0) g.reverted += 1;
}

/** "ok" at 90% followed and up, "warn" from 60%, else "err". */
function healthOf(measured, cameUp, followed) {
  if (!measured) return "unmeasured";
  if (!cameUp) return "idle";
  const rate = followed / cameUp;
  return rate >= 0.9 ? "ok" : rate >= 0.6 ? "warn" : "err";
}

function validate(catalog) {
  const situations = new Map((catalog?.situations ?? []).map((s) => [s.id, s]));
  for (const r of catalog?.rules ?? []) {
    if (!situations.has(r.situation)) throw new Error(`rule ${r.id}: unknown situation ${r.situation}`);
    if (!KINDS.includes(r.kind)) throw new Error(`rule ${r.id}: kind must be one of ${KINDS.join(", ")}`);
    if (!LEVELS.includes(r.level)) throw new Error(`rule ${r.id}: level must be one of ${LEVELS.join(", ")}`);
    if (!RULE_STATUSES.includes(r.status)) throw new Error(`rule ${r.id}: status must be one of ${RULE_STATUSES.join(", ")}`);
  }
  return situations;
}

/**
 * @param {{ situations: Array<{ id: string, label: string, when: When | null }>, rules: any[] }} catalog
 * @param {Session[]} sessions
 */
export function buildKnowledge(catalog, sessions) {
  const situations = validate(catalog);
  const measure = (r) => {
    const when = situations.get(r.situation).when;
    const measured = !!when && !!r.check;
    let cameUp = 0, broken = 0, occurrences = 0, brokenOccurrences = 0;
    const outcomes = measured ? { followed: emptyGroup(), broken: emptyGroup() } : null;
    if (measured) {
      const isSituation = matcher(when);
      for (const s of sessions) {
        const v = judge(s, isSituation, r.check);
        if (v.came) addTo(v.broken ? outcomes.broken : outcomes.followed, s);
        cameUp += v.came ? 1 : 0;
        broken += v.broken ? 1 : 0;
        occurrences += v.occurrences;
        brokenOccurrences += v.brokenOccurrences;
      }
    }
    const followed = cameUp - broken;
    return { ...r, measured, cameUp, followed, broken, occurrences, brokenOccurrences, outcomes, health: healthOf(measured, cameUp, followed) };
  };
  const live = catalog.rules.filter((r) => r.status !== "retired").map(measure);
  const rules = live.filter((r) => r.status === "active");
  const used = new Set(rules.map((r) => r.situation));
  return {
    sessions: sessions.length,
    from: sessions[0]?.startedAt ?? null,
    sources: { als: sessions.filter((s) => s.source === "als").length, chat: sessions.filter((s) => s.source === "chat").length },
    situations: [...situations.values()]
      .filter((s) => used.has(s.id))
      .map((s) => ({ id: s.id, label: s.label, measured: !!s.when })),
    targets: [...new Set(rules.map((r) => r.target))],
    rules,
    // Most-reported first: that is the order a person should read them in.
    inbox: live.filter((r) => r.status === "proposed").sort((a, b) => (b.votes?.length ?? 0) - (a.votes?.length ?? 0)),
  };
}

/**
 * Move one rule to `status` in the catalog file, touching nothing else but
 * the time it was accepted. This is
 * how a person accepts (`active`), rejects or retires (`retired`) a rule.
 */
export function setRuleStatus(file, id, status) {
  if (!RULE_STATUSES.includes(status)) throw new Error(`status must be one of ${RULE_STATUSES.join(", ")}`);
  const text = fs.readFileSync(file, "utf8");
  const catalog = JSON.parse(text);
  const rule = catalog.rules?.find((r) => r.id === id);
  if (!rule) throw new Error(`no rule ${id} in ${file}`);
  // Agents +1 an active rule when it was broken again; the page counts those since this.
  fs.writeFileSync(file, setStatus(text, id, status, status === "active" ? { acceptedAt: Date.now() } : {}));
}
