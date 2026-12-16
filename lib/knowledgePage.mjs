// server/als/knowledgePage.mjs
//
// The knowledge map as one self-contained HTML page (no network, no storage),
// opened in a browser, or in a phone viewer. Three tabs:
//   Map    situation → rule → the doc or skill it points to; line width is how
//          often the situation came up, colour whether the rule was followed.
//   Inbox  proposed rules with their evidence, waiting for a person.
//   Rules  every active rule by level (Enforced, Just-in-time, Prose).
// The viewer's sandbox runs scripts but grants nothing else, so accepting a
// proposal is a sentence to the agent (`bin/als.mjs accept <id>`), not a button
// that writes.

import { day, of, times, WEEK } from "./format.mjs";
import { MIN_SIDE } from "./knowledge.mjs";

/** @typedef {ReturnType<typeof import("./knowledge.mjs").buildKnowledge>} Knowledge */

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const KIND = { tripwire: "Tripwire", guide: "Guide", skill: "Skill" };
const LEVEL = { prose: "Prose", jit: "Just-in-time", enforced: "Enforced" };
const HEALTH_ORDER = ["err", "warn", "idle", "ok", "unmeasured"];
const STROKE = { ok: "s-ok", warn: "s-warn", err: "s-err", idle: "s-none", unmeasured: "s-none" };

const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const pct = (r) => (r.cameUp ? Math.round((100 * r.followed) / r.cameUp) : 0);
const baseName = (p) => String(p).replace(/\/$/, "").split("/").pop() || String(p);

/** The rule's number for its node: a rate, "never", or "not measured". */
function short(r) {
  if (r.health === "unmeasured") return r.used ? `used in ${r.used}` : "not measured";
  if (r.guardrail) return r.broken ? `${r.broken} got through` : `${r.refusals.count} refused`;
  if (r.health === "idle") return "never";
  return `${pct(r)}%`;
}

function bar(r) {
  if (!r.cameUp) return `<div class="bar"></div>`;
  return `<div class="bar"><i class="f" style="width:${pct(r)}%"></i><i class="b" style="width:${100 - pct(r)}%"></i></div>`;
}

function numbers(r, sessions) {
  if (r.health === "unmeasured") {
    const use = r.used === null ? "" : ` Its target was loaded in ${r.used} of ${sessions} sessions.`;
    return `Not measured: the recorded facts can't see this situation yet.${use}`;
  }
  if (r.guardrail) {
    const { count, sessions: inSessions } = r.refusals;
    return `Guardrail: refused ${times(count)} in ${inSessions} ${inSessions === 1 ? "session" : "sessions"}; got through ${times(r.broken)}.`;
  }
  if (r.health === "idle") return `Never came up in ${sessions} sessions.`;
  return `Came up in ${r.cameUp} sessions (${r.occurrences} times) · followed in ${r.followed} · broken in ${r.broken}`;
}

/** Rows worst first, so the map opens on what needs attention. */
const ordered = (rules) =>
  [...rules].sort((a, b) => HEALTH_ORDER.indexOf(a.health) - HEALTH_ORDER.indexOf(b.health) || b.cameUp - a.cameUp);

const ROW = 52;
const TOP = 26;
const COL = { sit: [4, 100], rule: [118, 108], tgt: [240, 96] };

function edge(x1, y1, x2, y2, cls, width) {
  const mx = (x1 + x2) / 2;
  return `<path class="${cls}" stroke-width="${width}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
}

/** @param {Knowledge} k */
function mapSvg(k, rows) {
  const max = Math.max(1, ...rows.map((r) => r.cameUp));
  const mid = (i) => TOP + i * ROW + 18;
  const sitRow = new Map();
  const tgtRow = new Map();
  rows.forEach((r, i) => {
    if (!sitRow.has(r.situation)) sitRow.set(r.situation, i);
    if (!tgtRow.has(r.target)) tgtRow.set(r.target, i);
  });
  const label = new Map(k.situations.map((s) => [s.id, s.label]));
  const [sx, sw] = COL.sit, [rx, rw] = COL.rule, [tx, tw] = COL.tgt;
  const edges = rows.flatMap((r, i) => [
    edge(sx + sw, mid(sitRow.get(r.situation)), rx, mid(i), `e ${STROKE[r.health]}`, (1 + (5 * r.cameUp) / max).toFixed(1)),
    edge(rx + rw, mid(i), tx, mid(tgtRow.get(r.target)), "e-dash", 1),
  ]);
  const sits = [...sitRow].map(
    ([id, i]) =>
      `<rect class="n-sit" x="${sx}" y="${mid(i) - 18}" width="${sw}" height="36" rx="18"/>` +
      `<text class="t" x="${sx + sw / 2}" y="${mid(i) + 4}" text-anchor="middle">${esc(clip(label.get(id), 17))}</text>`,
  );
  const tgts = [...tgtRow].map(
    ([t, i]) =>
      `<rect class="n-tgt" x="${tx}" y="${mid(i) - 18}" width="${tw}" height="36" rx="6"/>` +
      `<text class="t" x="${tx + tw / 2}" y="${mid(i) + 4}" text-anchor="middle">${esc(clip(baseName(t), 16))}</text>`,
  );
  const nodes = rows.map(
    (r, i) =>
      `<g class="rule" data-rule="${esc(r.id)}" data-testid="als-map-rule-${esc(r.id)}" tabindex="0" role="button" aria-label="${esc(r.title)}">` +
      `<rect class="ring" x="${rx - 3}" y="${mid(i) - 21}" width="${rw + 6}" height="42" rx="9"/>` +
      `<rect class="n-rule ${STROKE[r.health]}" x="${rx}" y="${mid(i) - 18}" width="${rw}" height="36" rx="6"/>` +
      `<text class="t" x="${rx + rw / 2}" y="${mid(i) - 2}" text-anchor="middle">${esc(clip(r.short ?? r.title, 17))}</text>` +
      `<text class="t2" x="${rx + rw / 2}" y="${mid(i) + 12}" text-anchor="middle">${KIND[r.kind]} · ${esc(short(r))}</text></g>`,
  );
  const h = TOP + rows.length * ROW;
  return (
    `<svg class="knowledge-map" viewBox="0 0 340 ${h}" width="100%" role="img" aria-label="Situations, the rules attached to them, and the docs or skills they point to">` +
    `<text class="colhead" x="${sx}" y="12">SITUATION</text><text class="colhead" x="${rx}" y="12">RULE</text><text class="colhead" x="${tx}" y="12">POINTS TO</text>` +
    edges.join("") +
    sits.join("") +
    tgts.join("") +
    nodes.join("") +
    `</svg>`
  );
}

/**
 * Followed against broken sessions: did the work end on a passing check, and
 * did it need redoing. Only shown once the rule has come up.
 */
function outcomesTable(r) {
  if (!r.outcomes || !r.cameUp) return "";
  const { followed: f, broken: b } = r.outcomes;
  const row = (label, a, c) => `<tr><td>${label}</td><td>${a}</td><td>${c}</td></tr>`;
  return (
    `<table class="out" data-testid="als-outcomes-${esc(r.id)}"><tr><th></th><th>Followed</th><th>Broken</th></tr>` +
    row("Sessions", f.sessions, b.sessions) +
    row("Checks passed at the end", of(f.lastPass, f.checked), of(b.lastPass, b.checked)) +
    row("Reworked a committed file", of(f.reworked, f.sessions), of(b.reworked, b.sessions)) +
    row("Reverted", of(f.reverted, f.sessions), of(b.reverted, b.sessions)) +
    `</table>` +
    (f.checked + b.checked ? "" : `<div class="meta">No check results yet: only sessions the recorder saw have them.</div>`)
  );
}

/** The latest notes agents left, newest first. */
function voteNotes(votes, n = 3) {
  return `<ul class="votes">${votes.slice(-n).reverse().map((v) => `<li>${esc(v.note)}</li>`).join("")}</ul>`;
}

/** +1s on an active rule since it was accepted: it was broken again, and an agent noticed. */
function reportsSince(r) {
  const since = (r.votes ?? []).filter((v) => !r.acceptedAt || v.ts > r.acceptedAt);
  if (!since.length) return "";
  return `<div class="meta">Agents reported it ${times(since.length)} since it was accepted:</div>${voteNotes(since)}`;
}


/** Sessions per week, followed under broken, with a line where the rule changed. */
function weeksSvg(t) {
  if (!t.weeks.length) return "";
  const w = 300, h = 44, gap = 2;
  const max = Math.max(1, ...t.weeks.map((x) => x.followed + x.broken));
  const bw = w / t.weeks.length;
  const x0 = t.weeks[0].start;
  const bars = t.weeks
    .map((wk, i) => {
      const fh = (h * wk.followed) / max, bh = (h * wk.broken) / max, x = (i * bw + gap / 2).toFixed(1), width = Math.max(1, bw - gap).toFixed(1);
      return `<rect class="wf" x="${x}" y="${(h - fh - bh).toFixed(1)}" width="${width}" height="${fh.toFixed(1)}"/><rect class="wb" x="${x}" y="${(h - bh).toFixed(1)}" width="${width}" height="${bh.toFixed(1)}"/>`;
    })
    .join("");
  const marks = t.changes
    .filter((c) => c.ts >= x0 && c.ts < x0 + t.weeks.length * WEEK)
    .map((c) => `<line class="mark" x1="${((bw * (c.ts - x0)) / WEEK).toFixed(1)}" x2="${((bw * (c.ts - x0)) / WEEK).toFixed(1)}" y1="0" y2="${h}"><title>${esc(day(c.ts))} ${esc(c.what)}</title></line>`)
    .join("");
  return `<svg class="weeks" viewBox="0 0 ${w} ${h + 12}" width="100%" role="img" aria-label="Sessions per week, followed and broken, with changes marked">${bars}${marks}<text class="t2" x="0" y="${h + 11}">${esc(day(x0))}</text><text class="t2" x="${w}" y="${h + 11}" text-anchor="end">weekly</text></svg>`;
}

/** The rule over time: its changes from git, the weeks, and before against after the latest change. */
function timelineSection(r) {
  const t = r.timeline;
  if (!r.measured) return "";
  const changes = t.changes.length
    ? `<ul class="changes">${t.changes.map((c) => `<li><b>${esc(day(c.ts))}</b> ${esc(c.what)} <code>${esc(c.sha)}</code></li>`).join("")}</ul>`
    : `<div class="meta">No change recorded in git for this rule or the file it points to.</div>`;
  let compare = "";
  const sp = t.split;
  if (sp && !sp.enough) {
    compare = `<div class="meta">Too few sessions to compare: ${sp.before.cameUp} before, ${sp.after.cameUp} after (${MIN_SIDE} each needed).</div>`;
  } else if (sp) {
    const row = (label, a, b) => `<tr><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
    compare =
      `<table class="out"><tr><th></th><th>Before ${esc(day(sp.at))}</th><th>After</th></tr>` +
      row("Followed", of(sp.before.followed, sp.before.cameUp), of(sp.after.followed, sp.after.cameUp)) +
      row("Checks passed at the end", of(sp.before.lastPass, sp.before.checked), of(sp.after.lastPass, sp.after.checked)) +
      row("Reworked a committed file", of(sp.before.reworked, sp.before.cameUp), of(sp.after.reworked, sp.after.cameUp)) +
      `</table>`;
  }
  return `<div class="timeline" data-testid="als-timeline-${esc(r.id)}"><h4>Over time</h4>${weeksSvg(t)}${changes}${compare}</div>`;
}

function levelStrip(level) {
  return `<div class="lvl">${Object.entries(LEVEL)
    .map(([k, v]) => `<span${k === level ? ' class="on"' : ""}>${v}</span>`)
    .join("")}</div>`;
}

/** The card for one rule; the map swaps these in on tap. */
function ruleCard(r, k) {
  return (
    `<div class="card detail" data-card="${esc(r.id)}" hidden>` +
    `<h3>${esc(r.title)}</h3>` +
    `<div class="meta">${KIND[r.kind]} · ${LEVEL[r.level]}${r.source ? ` · ${esc(r.source)}` : ""}</div>` +
    bar(r) +
    `<div class="meta">${esc(numbers(r, k.sessions))}</div>` +
    outcomesTable(r) +
    timelineSection(r) +
    reportsSince(r) +
    (r.instead ? `<div class="meta">Instead: ${esc(r.instead)}</div>` : "") +
    (r.followedMeans ? `<div class="meta">Followed means: ${esc(r.followedMeans)}</div>` : "") +
    `<div class="meta">Points to <code>${esc(r.target)}</code></div>` +
    levelStrip(r.level) +
    `</div>`
  );
}

function inboxCard(r, k) {
  const would = r.measured
    ? r.occurrences
      ? `Its situation came up ${r.occurrences} times in ${r.cameUp} sessions; the rule would have been broken ${r.brokenOccurrences} times.`
      : `Its situation hasn't come up in ${k.sessions} sessions.`
    : "Not measurable from the recorded facts yet.";
  return (
    `<div class="card" data-testid="als-inbox-${esc(r.id)}">` +
    `<div class="meta">${KIND[r.kind]} · proposed</div><h3>${esc(r.title)}</h3>` +
    (r.votes?.length
      ? `<dl class="aar"><dt>Reported in ${r.votes.length} ${r.votes.length === 1 ? "session" : "sessions"}</dt><dd>${voteNotes(r.votes)}</dd>`
      : r.evidence
        ? `<dl class="aar"><dt>Evidence</dt><dd>${esc(r.evidence)}</dd>`
        : `<dl class="aar">`) +
    `<dt>Measured now</dt><dd>${esc(would)}</dd>` +
    (r.followedMeans ? `<dt>How we'll know it works</dt><dd>${esc(r.followedMeans)}</dd>` : "") +
    `</dl>${bar(r)}` +
    `<div class="say">To accept, tell the agent <b>accept rule ${esc(r.id)}</b>. It runs<br><code>npx als accept ${esc(r.id)}</code><br>(<code>reject</code> retires it).</div>` +
    `</div>`
  );
}

function rulesList(rules) {
  return ["enforced", "jit", "prose"]
    .map((level) => {
      const group = ordered(rules.filter((r) => r.level === level));
      if (!group.length) return "";
      return (
        `<h4>${LEVEL[level]} · ${group.length}</h4><div class="card">` +
        group
          .map(
            (r) =>
              `<div class="row" data-rule="${esc(r.id)}" data-testid="als-rules-row-${esc(r.id)}" tabindex="0" role="button">` +
              `<span>${esc(r.title)}</span><span class="chip ${r.health === "idle" || r.health === "unmeasured" ? "" : r.health}">${esc(short(r))}</span></div>`,
          )
          .join("") +
        `</div>`
      );
    })
    .join("");
}

/**
 * @param {Knowledge} k
 * @param {{ project: string, generatedAt: number }} opts
 */
export function renderKnowledgePage(k, { project, generatedAt }) {
  const rows = ordered(k.rules);
  const since = k.from ? new Date(k.from).toISOString().slice(0, 10) : null;
  const sub = `${esc(project)} · ${k.sessions} sessions${since ? ` since ${since}` : ""}`;
  const inboxBadge = k.inbox.length ? `<span class="n">${k.inbox.length}</span>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Knowledge · ${esc(project)}</title>
<style>
:root { --sheet:#0e0e10; --surface:#1c1c1e; --raised:#2c2c2e; --hair:#3a3a3c; --text:#e5e5ea; --text-2:#8e8e93; --text-3:#6e6e73; --accent:#0a84ff; --ok:#32d74b; --err:#ff6b6b; --warn:#ffd479; }
@media (prefers-color-scheme: light) { :root { --sheet:#efeff1; --surface:#e1e1e3; --raised:#d1d1d3; --hair:#c3c3c5; --text:#17171c; --text-2:#6c6c71; --text-3:#8c8c91; --accent:#0a60b8; --ok:#166f23; --err:#c20a0a; --warn:#7e5807; } }
* { box-sizing:border-box; }
body { margin:0; background:var(--sheet); color:var(--text); font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif; }
main { max-width:720px; margin:0 auto; padding:12px 12px 32px; }
.title { font-size:17px; font-weight:700; display:flex; justify-content:space-between; align-items:baseline; gap:8px; flex-wrap:wrap; }
.title small { font-size:12px; font-weight:500; color:var(--text-2); }
.tabs { display:flex; gap:4px; background:var(--surface); border-radius:9px; padding:3px; margin:8px 0 12px; }
.tabs button { flex:1; min-height:36px; font:inherit; font-size:13px; border:0; border-radius:7px; background:transparent; color:var(--text-2); }
.tabs button[aria-selected="true"] { background:var(--raised); color:var(--text); font-weight:600; }
.tabs .n { display:inline-block; min-width:16px; padding:0 4px; margin-left:3px; border-radius:8px; background:var(--accent); color:#fff; font-size:11px; font-weight:700; }
.card { background:var(--surface); border-radius:12px; padding:12px; margin-bottom:10px; }
.card h3 { font-size:14px; margin:0 0 4px; }
h4 { font-size:12px; color:var(--text-2); margin:14px 4px 6px; font-weight:600; text-transform:uppercase; letter-spacing:.03em; }
.meta { font-size:12px; color:var(--text-2); margin-top:2px; }
code { font-size:11.5px; overflow-wrap:anywhere; }
.row { display:flex; justify-content:space-between; align-items:center; gap:8px; min-height:36px; font-size:13px; cursor:pointer; }
.row + .row { border-top:1px solid var(--hair); }
.chip { font-size:11px; font-weight:600; border-radius:6px; padding:2px 6px; border:1px solid var(--hair); color:var(--text-2); white-space:nowrap; }
.chip.err { color:var(--err); border-color:var(--err); } .chip.ok { color:var(--ok); border-color:var(--ok); } .chip.warn { color:var(--warn); border-color:var(--warn); }
.bar { display:flex; height:8px; border-radius:4px; overflow:hidden; background:var(--raised); margin:6px 0 4px; }
.bar i { display:block; height:100%; } .f { background:var(--ok); } .b { background:var(--err); }
.lvl { display:flex; gap:4px; margin-top:8px; }
.lvl span { flex:1; text-align:center; font-size:11px; padding:3px 0; border-radius:5px; background:var(--raised); color:var(--text-3); }
.lvl span.on { background:var(--accent); color:#fff; font-weight:600; }
.aar dt { font-size:11.5px; font-weight:700; color:var(--text-2); margin-top:6px; } .aar dd { margin:1px 0 0; font-size:13px; } .aar { margin:4px 0; }
.out { width:100%; border-collapse:collapse; font-size:12px; margin:8px 0 2px; } .out th { font-weight:600; color:var(--text-2); text-align:right; padding:2px 4px; } .out td { padding:3px 4px; border-top:1px solid var(--hair); text-align:right; } .out td:first-child { text-align:left; color:var(--text-2); }
.weeks { margin:6px 0 2px; } .wf { fill:var(--ok); } .wb { fill:var(--err); } .mark { stroke:var(--accent); stroke-width:2; stroke-dasharray:3 2; }
.changes { margin:4px 0; padding-left:18px; font-size:12.5px; } .timeline h4 { margin:12px 0 4px; }
.votes { margin:2px 0 0; padding-left:18px; font-size:13px; } .votes li + li { margin-top:2px; }
.say { font-size:12.5px; color:var(--text-2); margin-top:8px; } .say b { color:var(--text); }
.empty { color:var(--text-2); font-size:13px; padding:12px 4px; }
.legend { display:flex; flex-wrap:wrap; gap:4px 12px; font-size:11.5px; color:var(--text-2); margin:6px 2px 0; }
.sw { display:inline-block; width:9px; height:9px; border-radius:3px; margin-right:4px; vertical-align:-1px; }
.foot { font-size:11.5px; color:var(--text-3); margin:14px 4px 0; }
svg text { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif; }
.n-sit { fill:var(--raised); stroke:var(--hair); } .n-rule { fill:var(--surface); stroke-width:2; } .n-tgt { fill:var(--sheet); stroke:var(--hair); stroke-dasharray:3 3; }
.t { fill:var(--text); font-size:11px; } .t2 { fill:var(--text-2); font-size:10.5px; } .colhead { fill:var(--text-3); font-size:10.5px; font-weight:600; }
.s-ok { stroke:var(--ok); } .s-err { stroke:var(--err); } .s-warn { stroke:var(--warn); } .s-none { stroke:var(--text-3); }
.e { fill:none; } .e-dash { fill:none; stroke:var(--text-3); stroke-dasharray:3 3; }
.rule { cursor:pointer; } .ring { fill:none; stroke:var(--accent); stroke-width:2; visibility:hidden; } .rule.sel .ring { visibility:visible; }
.rule:focus { outline:none; } .rule:focus .ring { visibility:visible; }
[hidden] { display:none !important; }
</style>
</head>
<body>
<main>
<div class="title">Knowledge <small>${sub}</small></div>
<div class="tabs" role="tablist">
<button type="button" role="tab" data-tab="map" data-testid="als-tab-map" aria-selected="true">Map</button>
<button type="button" role="tab" data-tab="inbox" data-testid="als-tab-inbox" aria-selected="false">Inbox${inboxBadge}</button>
<button type="button" role="tab" data-tab="rules" data-testid="als-tab-rules" aria-selected="false">Rules</button>
</div>
<section data-panel="map">
${rows.length ? rows.map((r) => ruleCard(r, k)).join("") + mapSvg(k, rows) : `<p class="empty">No active rules in the catalog.</p>`}
<div class="legend"><span><span class="sw f"></span>followed</span><span><span class="sw b"></span>broken</span><span><span class="sw" style="background:var(--text-3)"></span>never came up or not measured</span><span>line width: how often it came up</span></div>
</section>
<section data-panel="inbox" hidden>
${k.inbox.length ? k.inbox.map((r) => inboxCard(r, k)).join("") : `<p class="empty">Nothing waiting. New findings show up here as proposed rules.</p>`}
</section>
<section data-panel="rules" hidden>
${rulesList(k.rules)}
</section>
<p class="foot">${k.sources.als} sessions from the recorder (with outcomes), ${k.sources.chat} from chat logs (tool names only). Generated ${esc(new Date(generatedAt).toISOString().slice(0, 16).replace("T", " "))} UTC by <code>bin/als.mjs knowledge</code>.</p>
</main>
<script>
(function () {
  var tabs = document.querySelectorAll("[data-tab]");
  function show(tab) {
    tabs.forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === tab)); });
    document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.dataset.panel !== tab; });
  }
  function select(id) {
    document.querySelectorAll("[data-card]").forEach(function (c) { c.hidden = c.dataset.card !== id; });
    document.querySelectorAll("g.rule").forEach(function (g) { g.classList.toggle("sel", g.dataset.rule === id); });
  }
  tabs.forEach(function (b) { b.addEventListener("click", function () { show(b.dataset.tab); }); });
  document.querySelectorAll("[data-rule]").forEach(function (el) {
    function go() { show("map"); select(el.dataset.rule); window.scrollTo(0, 0); }
    el.addEventListener("click", go);
    el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  });
  var first = document.querySelector("g.rule");
  if (first) select(first.dataset.rule);
})();
</script>
</body>
</html>
`;
}
