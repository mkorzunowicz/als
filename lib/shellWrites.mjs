// lib/shellWrites.mjs
//
// The files a shell line changes: `sed -i`, redirects, `tee`, `cp`, `mv`, and the node scripts it runs (`node -e`, a
// heredoc, a script file from outside the project). Rules on files see these the way they see the Edit and Write
// tools. It reads the line without running it and names only paths the line settles: a value from a command, a glob or
// an argument is left out, so a rule can miss an edit but never refuses a call over a file it doesn't change.

import path from "node:path";

import { scriptWrites } from "./scriptWrites.mjs";

/** @typedef {{ file: string, how: "edit" | "write" }} Change */
/**
 * A word of the line: text, variables (`split` outside quotes, where a value with spaces is several words), and parts
 * only the shell can know (null).
 * @typedef {Array<string | { v: string, split?: boolean } | null>} Word
 */
/** @typedef {{ op: string, file: Word, body?: string }} Redirect */
/** @typedef {{ words: Word[], redirects: Redirect[], end: string }} Command */

const MAX_VALUES = 50;
const MAX_NESTED = 2;

/** The index of the `"` closing the one at `i`. */
function endOfQuote(s, i) {
  for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++;
  return i;
}

/** The index after a `$(…)`, `(…)` or `{…}` opening at `i`, over quotes. */
function skipBrackets(s, i) {
  const close = s[i] === "{" ? "}" : ")";
  const open = s[i];
  let depth = 0;
  for (; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "'") i = Math.max(i, s.indexOf("'", i + 1));
    else if (s[i] === '"') i = endOfQuote(s, i);
    else if (s[i] === open) depth++;
    else if (s[i] === close && !--depth) return i + 1;
  }
  return s.length;
}

/** The line as simple commands, each with its words and redirects. @returns {Command[]} */
function commandsOf(s) {
  /** @type {Command[]} */
  const out = [];
  /** @type {Command} */
  let cmd = { words: [], redirects: [], end: "" };
  /** @type {Word | null} */
  let word = null;
  /** @type {Redirect | null} */
  let redirect = null;
  /** @type {Array<{ redirect: Redirect, tabs: boolean }>} */
  let heredocs = [];
  let i = 0;

  const add = (part) => {
    word ??= [];
    if (typeof part === "string" && typeof word.at(-1) === "string") word[word.length - 1] += part;
    else word.push(part);
  };
  const endWord = () => {
    if (!word) return;
    if (redirect) redirect.file = word;
    else cmd.words.push(word);
    word = redirect = null;
  };
  const endCommand = (end) => {
    endWord();
    redirect = null;
    if (cmd.words.length || cmd.redirects.length || "()".includes(end)) out.push({ ...cmd, end });
    cmd = { words: [], redirects: [], end: "" };
  };
  /** A `$` at `i`: a variable, or something only the shell can know. */
  const dollar = (split) => {
    const name = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/.exec(s.slice(i, i + 80));
    if (name) {
      add({ v: name[1] ?? name[2], split });
      i += name[0].length;
    } else if (s[i + 1] === "(" || s[i + 1] === "{") {
      add(null);
      i = skipBrackets(s, i + 1);
    } else if (/[\w@*#?$!-]/.test(s[i + 1] ?? "")) {
      add(null);
      i += 2;
    } else {
      add("$");
      i++;
    }
  };

  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      if (s[i + 1] !== "\n") add(s[i + 1] ?? "");
      i += 2;
    } else if (c === "'" || (c === "$" && s[i + 1] === "'")) {
      const from = i + (c === "$" ? 2 : 1);
      let end = from;
      while (end < s.length && s[end] !== "'") end += c === "$" && s[end] === "\\" ? 2 : 1;
      add(c === "$" ? s.slice(from, end).replace(/\\n/g, "\n").replace(/\\(.)/gs, "$1") : s.slice(from, end));
      i = end + 1;
    } else if (c === '"') {
      add("");
      for (i++; i < s.length && s[i] !== '"'; ) {
        if (s[i] === "\\" && '"\\$`\n'.includes(s[i + 1])) {
          if (s[i + 1] !== "\n") add(s[i + 1]);
          i += 2;
        } else if (s[i] === "$") dollar(false);
        else if (s[i] === "`") {
          add(null);
          i = s.indexOf("`", i + 1) + 1 || s.length;
        } else add(s[i++]);
      }
      i++;
    } else if (c === "$") dollar(true);
    else if (c === "`") {
      add(null);
      i = s.indexOf("`", i + 1) + 1 || s.length;
    } else if (c === "#" && !word) {
      while (i < s.length && s[i] !== "\n") i++;
    } else if ((c === "<" || c === ">") && s[i + 1] === "(") {
      add(null);
      i = skipBrackets(s, i + 1);
    } else if (c === "<" || c === ">" || (c === "&" && s[i + 1] === ">")) {
      const op = /^(?:&>>?|<<<|<<-?|<>|<&|<|>>|>&|>\||>)/.exec(s.slice(i, i + 3))[0];
      // `2>`: the digit belongs to the redirect.
      if (word?.length === 1 && /^\d$/.test(String(word[0]))) word = null;
      endWord();
      i += op.length;
      redirect = { op, file: [] };
      cmd.redirects.push(redirect);
      if (op === "<<" || op === "<<-") heredocs.push({ redirect, tabs: op === "<<-" });
    } else if (c === "\n") {
      endCommand("\n");
      i++;
      for (const h of heredocs) {
        const stop = String(h.redirect.file[0] ?? "");
        const lines = [];
        while (i < s.length) {
          const end = s.indexOf("\n", i) < 0 ? s.length : s.indexOf("\n", i);
          const line = s.slice(i, end);
          i = end + 1;
          if ((h.tabs ? line.replace(/^\t+/, "") : line) === stop) break;
          lines.push(line);
        }
        h.redirect.body = lines.join("\n");
      }
      heredocs = [];
    } else if (c === "(" && s[i + 1] === "(" && !word) {
      i = skipBrackets(s, i);
    } else if (";&|()".includes(c)) {
      const op = /^(?:&&|\|\||;;|\|&|.)/s.exec(s.slice(i, i + 2))[0];
      endCommand(op);
      i += op.length;
    } else if (/\s/.test(c)) {
      endWord();
      i++;
      // A test, not a command: its `>` compares.
      if (cmd.words.length === 1 && cmd.words[0][0] === "[[") {
        const close = s.indexOf("]]", i);
        i = close < 0 ? s.length : close + 2;
        cmd.words.push([null]);
      }
    } else {
      // A glob or a brace list names files only the shell can list.
      add("*?".includes(c) || (c === "{" && /^\{[^{}\s]*,/.test(s.slice(i))) || (c === "~" && !word) ? null : c);
      i++;
    }
  }
  endCommand("");
  return out;
}

const LEADING = new Set(["do", "then", "else", "elif", "if", "while", "until", "!", "{", "time", "nohup", "command", "exec", "env"]);
const NODES = new Set(["node", "tsx", "bun"]);
const SHELLS = new Set(["bash", "sh", "zsh"]);

/**
 * The files a shell line changes, in the order it names them. A file counts as an `edit` when it is changed in place
 * or added to, and as a `write` when its whole content is replaced or new.
 * @param {string} command
 * @param {{ dir: string, readScript?: (file: string) => string | null }} opts `dir`: the folder the shell is in;
 *   `readScript`: the text of a script the line runs but does not contain, or null to leave it unread
 * @returns {Change[]} absolute paths
 */
export function shellWrites(command, { dir, readScript = () => null }, nested = 0) {
  if (!/>|\b(?:sed|perl|tee|cp|mv|node|tsx|bun|bash|sh|zsh)\b/.test(command)) return [];
  /** @type {Map<string, "edit" | "write">} */
  const changes = new Map();
  /** Files this line wrote itself, in case it runs them. @type {Map<string, string>} */
  const written = new Map();
  /** @type {Map<string, string[]>} */
  const vars = new Map();
  /** The folder now, null once a `cd` went somewhere unknown. @type {string | null} */
  let cwd = dir;
  const outer = [];

  /** Every text a word can be; [] when the shell alone knows. */
  const values = (word) => {
    let texts = [""];
    for (const part of word ?? []) {
      const known = part === null ? [] : typeof part === "string" ? [part] : (vars.get(part.v) ?? []);
      const more = part && typeof part !== "string" && part.split && word.length === 1 ? known.flatMap((v) => v.split(/\s+/).filter(Boolean)) : known;
      texts = texts.flatMap((t) => more.map((m) => t + m)).slice(0, MAX_VALUES);
    }
    return texts;
  };
  const text = (word) => (word?.length ? (values(word)[0] ?? null) : null);
  const at = (file) => (path.isAbsolute(file) ? path.normalize(file) : cwd === null ? null : path.join(cwd, file));
  const change = (files, how) => {
    for (const file of files) {
      const full = file && at(file);
      if (full) changes.set(full, how);
    }
  };
  const runs = (code) => {
    for (const { file, how } of scriptWrites(code)) change([file], how);
  };

  for (const { words: all, redirects, end } of commandsOf(command)) {
    let words = all;
    if (text(words[0]) === "for" && text(words[2]) === "in") {
      const items = words.slice(3).map(values);
      vars.set(text(words[1]) ?? "", items.some((v) => !v.length) ? [] : items.flat().slice(0, MAX_VALUES));
      continue;
    }
    while (words.length && LEADING.has(text(words[0]) ?? "")) words = words.slice(1);
    if (text(words[0]) === "timeout") words = words.slice(2);
    if (text(words[0]) === "npx") words = words.slice(words.findIndex((w, i) => i > 0 && !(text(w) ?? "").startsWith("-")));
    if (["export", "local", "const"].includes(text(words[0]) ?? "")) words = words.slice(1);
    for (let name; words.length && (name = /^([A-Za-z_]\w*)=/.exec(typeof words[0][0] === "string" ? words[0][0] : "")); words = words.slice(1)) {
      vars.set(name[1], values([/** @type {string} */ (words[0][0]).slice(name[0].length), ...words[0].slice(1)]));
    }

    const name = path.basename(text(words[0]) ?? "");
    const args = words.slice(1);
    const flags = args.map((w) => text(w) ?? "");
    const files = (skip = 0) => args.filter((_, i) => !flags[i].startsWith("-")).slice(skip).flatMap(values);
    const heredoc = redirects.find((r) => r.body !== undefined)?.body;

    if (name === "cd") {
      const to = args.length === 1 && values(args[0]).length === 1 ? text(args[0]) : null;
      cwd = to === null || to === "-" ? null : at(to);
    } else if (name === "sed" && flags.some((f) => /^(-[a-zA-Z]*i|--in-place)/.test(f))) {
      const named = flags.map((f, i) => /^(-[a-zA-Z]*[ef]|--expression|--file)$/.test(flags[i - 1] ?? ""));
      const scripted = named.includes(true) || flags.some((f) => /^--(expression|file)=/.test(f));
      change(args.filter((_, i) => !flags[i].startsWith("-") && !named[i]).slice(scripted ? 0 : 1).flatMap(values), "edit");
    } else if (name === "perl" && flags.some((f) => /^-[a-z0-9]*i/.test(f))) {
      const code = flags.findIndex((f) => /^-[a-z0-9.]*e$/i.test(f)) + 1;
      if (code) change(args.filter((_, i) => i > code && !flags[i].startsWith("-")).flatMap(values), "edit");
    } else if (name === "tee") {
      change(files(), flags.includes("-a") ? "edit" : "write");
      if (heredoc !== undefined) for (const f of files()) if (at(f)) written.set(at(f), heredoc);
    } else if (name === "cp" || name === "mv") {
      const named = files();
      const to = named.pop();
      if (to && named.length) change(to.endsWith("/") || named.length > 1 ? named.map((f) => path.join(to, path.basename(f))) : [to], "write");
    } else if (NODES.has(name)) {
      const code = flags.findIndex((f) => /^(-e|-p|-pe|--eval|--print)$/.test(f)) + 1;
      const script = flags.find((f) => !f.startsWith("-"));
      if (code) runs(text(args[code]) ?? "");
      else if (heredoc !== undefined && (!script || flags.includes("-"))) runs(heredoc);
      else if (script && at(script)) runs(written.get(at(script)) ?? readScript(at(script)) ?? "");
    } else if (SHELLS.has(name) && nested < MAX_NESTED && cwd !== null) {
      const code = flags.findIndex((f) => /^-[a-z]*c$/.test(f)) + 1;
      const inner = code ? text(args[code]) : (heredoc ?? null);
      if (inner) for (const { file, how } of shellWrites(inner, { dir: cwd, readScript }, nested + 1)) changes.set(file, how);
    }

    for (const r of redirects) {
      if (r.op.startsWith("<") || (r.op === ">&" && /^(\d|-)$/.test(text(r.file) ?? ""))) continue;
      const how = r.op.endsWith(">>") ? "edit" : "write";
      change(values(r.file), how);
      if (name === "cat" && heredoc !== undefined && at(text(r.file) ?? "")) written.set(at(text(r.file) ?? ""), (how === "edit" ? (written.get(at(text(r.file) ?? "")) ?? "") : "") + heredoc);
    }
    if (end === "(") outer.push(cwd);
    else if (end === ")" && outer.length) cwd = outer.pop() ?? null;
  }
  return [...changes].map(([file, how]) => ({ file, how }));
}
