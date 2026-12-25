// lib/sessionText.mjs
//
// One session as plain text for the retro skill: a header with its outcome,
// then each tool call on a numbered line (the verb or path, and how it went).
// Facts only, as the recorder keeps them, so it is short enough to read whole.

/** At most this many calls are listed, the latest; a retro needs the end of a long session most. */
const LAST = 300;

/** @param {import("./facts.mjs").Session} s */
export function sessionText(s) {
  const last = LAST;
  const o = s.outcome;
  const when = s.startedAt ? new Date(s.startedAt).toISOString().slice(0, 16).replace("T", " ") : "?";
  const head = [
    `session ${s.id} · ${s.engine ?? s.source} · ${when} UTC · ${s.facts.length} calls`,
    o.checks ? `checks: ${o.checks.runs} run, ${o.checks.failed} failed, last ${o.checks.last ?? "none"}` : "checks: not recorded",
    `rework: ${o.rework} files · reverts: ${o.reverts}${o.costUsd != null ? ` · cost $${o.costUsd.toFixed(2)}` : ""}`,
  ];
  const width = String(s.facts.length).length;
  const lines = s.facts.map((f, i) => {
    const what = f.skill ?? f.cmd?.head ?? f.file ?? "";
    const how =
      f.ok === false ? "failed" : f.cmd?.piped ? "piped" : "";
    const changed = [...(f.edits ?? []), ...(f.writes ?? [])];
    const check = f.check ? `check ${f.check.pass ? "pass" : "fail"}${f.check.failed != null ? `, ${f.check.failed} failed` : ""}` : "";
    return `${String(i + 1).padStart(width)}  ${f.tool.padEnd(6)}  ${what}${changed.length ? `  changes ${changed.join(", ")}` : ""}${how ? `  ${how}` : ""}${check ? `  ${check}` : ""}`;
  });
  const shown = lines.length > last ? [`… ${lines.length - last} earlier calls`, ...lines.slice(-last)] : lines;
  return `${head.join("\n")}\n\n${shown.join("\n")}\n`;
}
