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
import { DAY, WEEK } from "./format.mjs";

/** @typedef {import("./facts.mjs").Fact} Fact */
/** @typedef {import("./facts.mjs").Session} Session */
/**
 * @typedef {{ tools?: string[], file?: string, cmd?: string, class?: string[], piped?: boolean, skill?: string, issue?: boolean, any?: When[] }} When
 * Every field given must match; `any` matches when one of its matchers does.
 */
/**
 * @typedef {{ before: When } | { not: When } | { alsoInSession: When[] } | { never: true }} Check
 * before: something matching came earlier in the session than the situation's first call that went through.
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
  // A shell line that changes files is an Edit of those it changes in place and a Write of those it writes whole.
  const takes = (...tools) => (when.tools ? tools.some((t) => when.tools?.includes(t)) : !!file);
  const changedBy = (f) => [...(takes("Edit", "MultiEdit") ? (f.edits ?? []) : []), ...(takes("Write") ? (f.writes ?? []) : [])];
  const shellChange = (f) => !!f.cmd && changedBy(f).some((p) => !file || file.test(p));
  // A doc printed through the shell (`cat`, `sed -n`) is a Read of it, for a matcher that asks for one.
  const shellRead = (f) => f.tool === "Bash" && !!f.reads?.length && !!when.tools?.includes("Read");
  // A skill is loaded by the Skill tool, or by opening its file, which is all some engines can do.
  const loadsSkill = (f, name) =>
    f.skill === name || (f.ok !== false && ((f.tool === "Read" ? [f.file] : f.tool === "Bash" ? f.reads : null) ?? []).some((r) => `/${r}`.endsWith(`/skills/${name}/SKILL.md`)));
  return (f) =>
    (!when.tools || when.tools.includes(f.tool) || shellRead(f) || shellChange(f)) &&
    (!file || shellChange(f) || (typeof f.file === "string" && file.test(f.file)) || (shellRead(f) && f.reads.some((r) => file.test(r)))) &&
    (!cmd || (!!f.cmd && cmd.test(f.cmd.head))) &&
    (!when.class || (!!f.cmd && when.class.includes(f.cmd.class))) &&
    (when.piped === undefined || (!!f.cmd && f.cmd.piped === when.piped)) &&
    (!when.skill || loadsSkill(f, when.skill)) &&
    (when.issue === undefined || !!f.issue === when.issue) &&
    (!any || any.some((m) => m(f)));
}

/** Files every session starts with: reading one says nothing about a rule. */
const ALWAYS_LOADED = /^(AGENTS|CLAUDE)\.md$/;

/**
 * Whether a fact loaded a rule's target: the skill it names (a Skill call, or
 * a read inside its folder), or a read of the file or of anything inside the
 * folder. Null when there is nothing to count.
 * @param {string} target @returns {((f: Fact) => boolean) | null}
 */
function loads(target) {
  const t = String(target ?? "").replace(/\/$/, "");
  if (!t || ALWAYS_LOADED.test(t)) return null;
  const skill = /(?:^|\/)skills\/([^/]+)/.exec(t)?.[1];
  const dir = skill ? t.slice(0, t.indexOf(`skills/${skill}`) + `skills/${skill}`.length) : t;
  const inside = (p) => p === dir || p.startsWith(`${dir}/`);
  const read = (f) => (f.tool === "Read" && typeof f.file === "string" && inside(f.file)) || (f.tool === "Bash" && !!f.reads?.some(inside));
  return skill ? (f) => f.skill === skill || read(f) : read;
}

/** The gate logs a refusal within moments of the call the recorder saw; the two carry different session ids. */
const REFUSED_WITHIN_MS = 5000;

/**
 * One session against one rule, given that rule's refusals.
 * @returns {{ came: boolean, broken: boolean, occurrences: number, brokenOccurrences: number }}
 */
function judge(session, isSituation, check, refusals) {
  const facts = session.facts;
  // A `before` rule is judged on calls that went through: the one the gate refused, to have the guide read, is no breach.
  // A failed command may have run all the same, so only the refusal log takes it out; under the other checks that
  // holds for one that changed files, since those stay changed whatever failed after.
  const refused = (f) => refusals.some((r) => Math.abs(r.ts - f.ts) < REFUSED_WITHIN_MS);
  const wentThrough = (f) => f.ok !== false || (!!f.cmd && ("before" in check || !!(f.edits ?? f.writes)) && !refused(f));
  const at = facts.map((f, i) => (isSituation(f) && (!("before" in check) || wentThrough(f)) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return { came: false, broken: false, occurrences: 0, brokenOccurrences: 0 };
  let brokenAt = [];
  if ("before" in check) {
    const m = matcher(check.before);
    brokenAt = at.filter((i) => !facts.slice(0, i).some(m));
  } else if ("not" in check) {
    const m = matcher(check.not);
    // A call that was refused or denied did not happen: no breach.
    brokenAt = at.filter((i) => m(facts[i]) && wentThrough(facts[i]));
  } else if ("alsoInSession" in check) {
    const missing = check.alsoInSession.map(matcher).some((m) => !facts.some(m));
    brokenAt = missing ? at : [];
  } else if ("never" in check) {
    brokenAt = at.filter((i) => wentThrough(facts[i]));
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

/** A side of a before/after split needs this many sessions before it says anything. */
export const MIN_SIDE = 5;

/** Before this, a start time is a unit mistake (seconds), not a session. */
const EARLIEST = Date.UTC(2000, 0, 1);

/** The Monday (UTC) starting the week of `ts`. */
function weekOf(ts) {
  const d = new Date(ts);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
}

/**
 * A rule over time, from the sessions where it came up (each with whether it
 * was broken): its changes, per-week counts with empty weeks kept, and the
 * sessions split at the latest change.
 * @param {Array<{ session: Session, broken: boolean }>} all
 * @param {import("./history.mjs").Change[]} changes
 */
function timelineOf(all, changes) {
  // A session with no believable start time can't be placed: it counts in the totals only.
  const seen = all.filter((x) => x.session.startedAt > EARLIEST && x.session.startedAt < Date.now() + DAY);
  const weeks = [];
  if (seen.length) {
    const starts = seen.map((x) => weekOf(x.session.startedAt));
    for (let w = Math.min(...starts); w <= Math.max(...starts); w += WEEK) weeks.push({ start: w, followed: 0, broken: 0 });
    seen.forEach((x, i) => weeks[(starts[i] - weeks[0].start) / WEEK][x.broken ? "broken" : "followed"] += 1);
  }
  // Split at the latest change to how the rule acts; being added is when tracking began.
  const at = changes.filter((c) => c.kind !== "added").at(-1)?.ts;
  let split = null;
  if (at != null) {
    const side = (list) => {
      const g = emptyGroup();
      for (const x of list) addTo(g, x.session);
      return { cameUp: list.length, followed: list.filter((x) => !x.broken).length, ...g };
    };
    const before = side(seen.filter((x) => x.session.startedAt < at));
    const after = side(seen.filter((x) => x.session.startedAt >= at));
    split = { at, before, after, enough: before.cameUp >= MIN_SIDE && after.cameUp >= MIN_SIDE };
  }
  return { changes, weeks, split };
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
export function buildKnowledge(catalog, sessions, { changes = new Map(), refusals = [] } = {}) {
  const situations = validate(catalog);
  const measure = (r) => {
    const when = situations.get(r.situation).when;
    const measured = !!when && !!r.check;
    const mine = refusals.filter((x) => x.rule === r.id);
    let cameUp = 0, broken = 0, occurrences = 0, brokenOccurrences = 0;
    const outcomes = measured ? { followed: emptyGroup(), broken: emptyGroup() } : null;
    const seen = [];
    if (measured) {
      const isSituation = matcher(when);
      for (const s of sessions) {
        const v = judge(s, isSituation, r.check, mine);
        if (v.came) {
          addTo(v.broken ? outcomes.broken : outcomes.followed, s);
          seen.push({ session: s, broken: v.broken });
        }
        cameUp += v.came ? 1 : 0;
        broken += v.broken ? 1 : 0;
        occurrences += v.occurrences;
        brokenOccurrences += v.brokenOccurrences;
      }
    }
    const followed = cameUp - broken;
    // Sessions that loaded the target, whether or not the situation can be seen.
    const loaded = loads(r.target);
    const used = loaded ? sessions.filter((s) => s.facts.some(loaded)).length : null;
    // A guardrail (a `never` check) has no follow rate: the situation coming up is
    // the breach. It is measured by refusals (agents stopped at the gate) and
    // breaches (what got through), and is ok while nothing got through.
    const guardrail = !!r.check && "never" in r.check;
    const health = guardrail && measured ? (broken ? "err" : "ok") : healthOf(measured, cameUp, followed);
    return { ...r, measured, cameUp, followed, broken, occurrences, brokenOccurrences, used, outcomes, timeline: timelineOf(seen, changes.get(r.id) ?? []), guardrail, refusals: { count: mine.length, sessions: new Set(mine.map((x) => x.session)).size }, health };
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
