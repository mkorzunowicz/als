// lib/history.mjs
//
// When each rule changed, read from git, so the map can split a rule's
// sessions into before and after a change and say whether it helped.
//
// A change is what alters how a rule acts, in one of three kinds:
//   added   the rule entered the catalog (tracking began; nothing changed for the agent)
//   rule    its status, level, check, situation or target changed
//   target  the file it points to was edited, while it pointed there
// Votes and acceptedAt are evidence, not changes. Target edits count only for
// a target that is one file of its own: a folder (`.changeset`) or a file
// several rules share (AGENTS.md) changes for reasons unrelated to the rule.
// Merge commits are skipped (their branch's commits carry the change), and
// renames are followed. Outside a git repo there is no history: an empty map.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** @typedef {{ ts: number, sha: string, kind: "added" | "rule" | "target", what: string }} Change */

function git(projectDir, args) {
  return execFileSync("git", ["-C", projectDir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
}

/** Each commit touching `rel` (renames followed, merges skipped), oldest first, with the path it had there. */
function commitsOf(projectDir, rel) {
  return git(projectDir, ["log", "--follow", "--no-merges", "--name-only", "--format=%x00%h%x09%ct%x09%s", "--", rel])
    .split("\0")
    .filter((block) => block.trim())
    .map((block) => {
      const [head, ...paths] = block.split("\n").filter(Boolean);
      const [sha, ct, ...subject] = head.split("\t");
      return { sha, ts: Number(ct) * 1000, subject: subject.join("\t"), path: paths.at(-1) ?? rel };
    })
    // --follow ignores --reverse, so newest-first is turned around here.
    .reverse();
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What changed in one rule between two catalog versions, as short phrases. */
function ruleDiff(before, after, sitsBefore, sitsAfter) {
  const out = [];
  for (const key of ["status", "level", "target"]) {
    if (before[key] !== after[key]) out.push(`${key} ${before[key]} → ${after[key]}`);
  }
  if (!same(before.check, after.check)) out.push("check changed");
  if (before.situation !== after.situation || !same(sitsBefore.get(before.situation)?.when, sitsAfter.get(after.situation)?.when)) {
    out.push("situation changed");
  }
  return out;
}

/** Whether edits to a target say something about this rule alone. */
function ownFile(projectDir, target, latest) {
  const sharers = latest.filter((r) => r.target === target).length;
  try {
    return sharers === 1 && fs.statSync(path.join(projectDir, target)).isFile();
  } catch {
    return false;
  }
}

/**
 * Every rule's changes, oldest first, keyed by rule id.
 * @param {string} projectDir
 * @param {string} catalogPath the catalog, relative to projectDir
 * @returns {Map<string, Change[]>}
 */
export function ruleChanges(projectDir, catalogPath) {
  /** @type {Map<string, Change[]>} */
  const changes = new Map();
  const add = (id, change) => changes.set(id, [...(changes.get(id) ?? []), change]);
  let commits;
  try {
    commits = commitsOf(projectDir, catalogPath);
  } catch {
    return changes;
  }
  let prev = { rules: new Map(), situations: new Map() };
  /** rule id → the targets it pointed at, each from when to when */
  const periods = new Map();
  for (const c of commits) {
    let catalog;
    try {
      catalog = JSON.parse(git(projectDir, ["show", `${c.sha}:${c.path}`]));
    } catch {
      continue; // a broken catalog in history changes nothing we can read
    }
    const situations = new Map((catalog.situations ?? []).map((s) => [s.id, s]));
    for (const r of catalog.rules ?? []) {
      const before = prev.rules.get(r.id);
      if (!before) add(r.id, { ts: c.ts, sha: c.sha, kind: "added", what: "added" });
      else {
        const what = ruleDiff(before, r, prev.situations, situations);
        if (what.length) add(r.id, { ts: c.ts, sha: c.sha, kind: "rule", what: what.join(", ") });
      }
      const list = periods.get(r.id) ?? [];
      if (list.at(-1)?.target !== r.target) {
        if (list.length) list.at(-1).to = c.ts;
        list.push({ target: r.target, from: c.ts, to: Infinity });
      }
      periods.set(r.id, list);
    }
    prev = { rules: new Map((catalog.rules ?? []).map((r) => [r.id, r])), situations };
  }
  const latest = [...prev.rules.values()];
  const edits = new Map(); // target → its commits, read once
  for (const [id, list] of periods) {
    for (const p of list) {
      if (!p.target || !ownFile(projectDir, p.target, latest)) continue;
      if (!edits.has(p.target)) {
        try {
          edits.set(p.target, commitsOf(projectDir, p.target));
        } catch {
          edits.set(p.target, []);
        }
      }
      const own = changes.get(id) ?? [];
      for (const e of edits.get(p.target)) {
        if (e.ts <= p.from || e.ts > p.to || own.some((x) => x.sha === e.sha)) continue;
        add(id, { ts: e.ts, sha: e.sha, kind: "target", what: `${p.target} edited: ${e.subject}` });
      }
    }
  }
  for (const list of changes.values()) list.sort((a, b) => a.ts - b.ts);
  return changes;
}
