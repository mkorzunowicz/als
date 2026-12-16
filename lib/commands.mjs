// lib/commands.mjs
//
// A shell command reduced to what the analysis keeps: its verb (arguments and
// anything secret-looking dropped), what kind of work it is, and whether its
// exit status went through a pipe. Shared by the recorder and the chat-log
// reader, so both name the same command the same way.

import path from "node:path";

const SECRETISH = /^(ghp_|gho_|ghs_|github_pat_|glpat-|sk-|xox[abp]-|AKIA)|[A-Za-z0-9_-]{25,}/;
const SAFE_TOKEN = /^[\w:@./+-]+$/;

/** A head word, or "?" when it could carry something private. */
export const safe = (word) => (word && SAFE_TOKEN.test(word) && !SECRETISH.test(word) ? word : "?");

/** The first segment of a shell line that does something: not `cd`, not an env assignment. */
function firstCommand(command) {
  for (const segment of String(command).split(/&&|\|\||;|\||\n/)) {
    const words = segment.trim().split(/\s+/).filter(Boolean);
    while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift();
    if (!words.length || words[0] === "cd") continue;
    return words;
  }
  return [];
}

const RUNNERS = new Set(["npm", "pnpm", "yarn", "bun"]);

/** CLIs run through npx whose verb is their first argument (`npx expo install`). */
const VERB_SECOND = new Set(["expo", "eas", "electron-forge", "prisma"]);

/** The command's verb, as many words as name it: "npm run green", "git commit", "npx vitest". */
function headOf(words) {
  const [cmd, ...rest] = words;
  if (!cmd) return [];
  const args = rest.filter((w) => !w.startsWith("-"));
  if (RUNNERS.has(cmd)) return rest[0] === "run" ? [cmd, "run", args[1]] : [cmd, args[0]];
  // als is one verb however it is started (npx, node, the bin), so a rule on
  // filing a lesson sees every form.
  if (cmd === "npx" && args[0] === "als") return ["als", args[1]];
  if (cmd === "node" && /(^|\/)als(\.mjs)?$/.test(args[0] ?? "")) return ["als", args[1]];
  if (path.basename(cmd) === "als") return ["als", args[0]];
  if (cmd === "npx") return VERB_SECOND.has(args[0]) ? [cmd, args[0], args[1]] : [cmd, args[0]];
  if (cmd === "node") return rest[0]?.startsWith("--") ? [cmd, rest[0]] : [cmd];
  if (cmd === "gh") return [cmd, args[0]];
  if (cmd === "git") {
    // `git -C <dir> commit`: the directory is not the verb.
    const i = rest[0] === "-C" ? 2 : 0;
    return [cmd, rest[i]];
  }
  return [path.basename(cmd)];
}

/** @type {Array<[string, RegExp]>} */
const CLASSES = [
  ["git", /^git\b|\brun git$/],
  ["install", /\b(install|ci|add)$/],
  ["typecheck", /\b(tsc|typecheck[\w:-]*)$/],
  ["lint", /\b(eslint|lint[\w:-]*|prettier)$/],
  ["test", /\b(test[\w:-]*|vitest|jest|--test|maestro|playwright)$/],
  ["check", /\b(green|verify|check[\w:-]*)$/],
  ["build", /\b(build[\w:-]*|export|make|package)$/],
  ["deploy", /\b(deploy[\w:-]*|publish)$/],
];

/**
 * Whether the line's exit status is a filter's: a single `|` outside quotes, and
 * no `pipefail`. Then a failing `npm test | tail` reads as a success.
 */
function isPiped(command) {
  const bare = String(command).replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "");
  return /(^|[^|])\|(?!\|)/.test(bare) && !/\bpipefail\b/.test(bare);
}

/**
 * A shell command as facts: its verb (secrets and arguments dropped), what
 * kind of work it is, and whether its status went through a pipe.
 * @returns {{ class: string, head: string, piped: boolean }}
 */
export function commandFacts(command) {
  const head = headOf(firstCommand(command)).filter(Boolean).map(safe).join(" ");
  const cls = CLASSES.find(([, re]) => re.test(head))?.[0] ?? "other";
  return { class: cls, head, piped: isPiped(command) };
}


/** Commands that print the files they are given. `sed` only with -n, which prints rather than edits. */
const READERS = new Set(["cat", "head", "tail", "less", "more", "nl", "bat", "sed"]);

/** Options that take the next word as their value: `head -n 40`, `sed -e 5p` (for sed, -n is a bare flag). */
const VALUED = { sed: new Set(["-e"]), other: new Set(["-n", "-c"]) };

/**
 * The files a shell line reads by printing them (`cat x`, `sed -n 1,80p x`, `head -n 40 x`), as the paths it
 * names, resolved against any `cd` before them. Agents read docs this way as often as with the Read tool.
 * @returns {string[]}
 */
export function shellReads(command) {
  const reads = [];
  let dir = "";
  for (const segment of String(command).split(/&&|\|\||;|\||\n/)) {
    const words = segment.trim().split(/\s+/).filter(Boolean);
    while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift();
    const [cmd, ...rest] = words;
    if (cmd === "cd") {
      dir = rest[0] && !rest[0].startsWith("-") ? path.posix.join(dir, rest[0]) : dir;
      continue;
    }
    if (!READERS.has(cmd) || rest.some((w) => /[<>]/.test(w))) continue;
    if (cmd === "sed" && !rest.includes("-n")) continue;
    let script = cmd === "sed" && !rest.includes("-e");
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i];
      if ((cmd === "sed" ? VALUED.sed : VALUED.other).has(w)) i++;
      else if (w.startsWith("-")) continue;
      else if (script) script = false;
      else if (SAFE_TOKEN.test(w)) reads.push(path.isAbsolute(w) ? w : path.posix.join(dir, w));
    }
  }
  return reads.slice(0, 10);
}

/** Command classes whose output is a check's. */
export const CHECK_CLASSES = new Set(["test", "typecheck", "lint", "check"]);
