// lib/checkStatus.mjs
//
// A check piped into a filter ends with the filter's status, so a failing
// `npm test | tail` reads as a success. This turns such a line into one that
// ends with the check's own status and prints the same:
//
//   npm test | tail -5        npm test | tail -5; (exit ${PIPESTATUS[0]})
//   npm test | head -5        npm test | { head -5; cat >/dev/null; }; (exit …)
//
// Not `pipefail`: a `grep` that finds nothing would fail a passing check, and
// so would `head`, which leaves early and breaks the check's own output. Hence
// the `cat`, which reads on after a filter has had enough. In a shell without
// PIPESTATUS (zsh) the ending changes nothing.
//
// It reads only plain lines, and answers null for any it cannot be sure about:
// a line left as it was is no worse than before.

import { CHECK_CLASSES, commandFacts } from "./commands.mjs";

/** The one filter seen to read to the end as it stands, and the commonest; every other gets the `cat`. */
const READS_ALL = /^\s*tail(\s+(-n\s*)?-?[1-9]\d*)?\s*$/;

/** A check that waits for changes never ends its output. */
const WATCHES = /watch|\s-w\b/i;

/**
 * `parts`: its piped commands, as written; `joined`: what ties it to the one before ("&&", "||" or "").
 * @typedef {{ parts: string[], joined: string }} Statement
 */

/**
 * A line's statements, their parts as written; null when it has syntax this does not follow (groups, substitutions,
 * heredocs, comments, background jobs, an open quote).
 * @param {string} line
 * @returns {Statement[] | null}
 */
function statementsOf(line) {
  /** @type {Statement[]} */
  const statements = [{ parts: [], joined: "" }];
  let start = 0;
  let quote = "";
  const endPart = (end) => {
    statements.at(-1).parts.push(line.slice(start, end));
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const two = line.slice(i, i + 2);
    if (quote === "'") {
      if (c === "'") quote = "";
      continue;
    }
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "`" || two === "$(") return null;
    if (quote) {
      if (c === '"') quote = "";
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if ("(){}".includes(c) || two === "<<" || two === "|&" || two === ">|") return null;
    else if (c === "#" && /\s/.test(line[i - 1] ?? " ")) return null;
    else if (two === "&&" || two === "||" || c === ";" || c === "\n") {
      endPart(i);
      const chained = two === "&&" || two === "||";
      statements.push({ parts: [], joined: chained ? two : "" });
      if (chained) i++;
      start = i + 1;
    } else if (c === "|") {
      endPart(i);
      start = i + 1;
    } else if (c === "&" && line[i - 1] !== ">" && line[i + 1] !== ">") return null;
  }
  if (quote) return null;
  endPart(line.length);
  return statements;
}

/**
 * Whether the last statement's status is the check's even when a command before it in the chain stops the line:
 * then PIPESTATUS is that command's, so it must be a single one, and no `||` may skip the check.
 * @param {Statement[]} statements
 */
function statusIsOurs(statements) {
  if (statements.at(-1).joined === "||") return false;
  for (let i = statements.length - 1; statements[i].joined; i--) {
    const { parts } = statements[i - 1];
    if (parts.length !== 1 || /^\s*(!|$)/.test(parts[0])) return false;
  }
  return true;
}

/**
 * The same line, ending with the status of the check it pipes into filters;
 * null when there is nothing to change or the line is not a plain one.
 * @param {string} command
 */
export function keepCheckStatus(command) {
  const line = String(command).replace(/[\s;]+$/, "");
  if (line.endsWith("\\") || !commandFacts(line).piped) return null;
  const statements = statementsOf(line);
  if (!statements || !statusIsOurs(statements)) return null;
  // A pipe or a chain with nothing after it goes on past a line break.
  if (statements.some(({ parts, joined }) => (joined || parts.length > 1) && parts.some((p) => !p.trim()))) return null;
  const { parts } = statements.at(-1);
  const [check, ...filters] = parts;
  if (!filters.length || !CHECK_CLASSES.has(commandFacts(check).class)) return null;
  if (WATCHES.test(check.replace(/--watch\w*=false/g, ""))) return null;
  const before = line.slice(0, line.length - parts.join("|").length);
  const kept = filters.map((f) => (READS_ALL.test(f) ? f : ` {${/^\s/.test(f) ? "" : " "}${f}; cat >/dev/null; } `));
  return `${before}${[check, ...kept].join("|").trimEnd()}; (exit \${PIPESTATUS[0]})`;
}
