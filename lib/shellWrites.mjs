// lib/shellWrites.mjs
//
// The files a shell line changes: `sed -i`, redirects, `tee`, `cp`, `mv`, and the node scripts it runs (`node -e`, a
// heredoc, a script file from outside the project). Rules on files see these the way they see the Edit and Write
// tools. It reads the line without running it and names only paths the line settles: a value from a command, a glob or
// a branch is left out, so a rule can miss an edit but doesn't refuse a call over a file it leaves alone.

import path from "node:path";

import { scriptWrites } from "./scriptWrites.mjs";

/** @typedef {{ file: string, how: "edit" | "write" }} Change */
/**
 * A word of the line: text, variables (`split` outside quotes, where a value with spaces is several words), and parts
 * only the shell can know (null).
 * @typedef {Array<string | { v: string, split: boolean } | null>} Word
 */
/** @typedef {{ op: string, file: Word, body?: string, plain?: boolean }} Redirect `plain`: a quoted heredoc, whose `$` stay as they are */
/** @typedef {{ words: Word[], redirects: Redirect[] }} Command */
/** @typedef {Command | string} Token a command, or what stands between two: `;` `&&` `|` `(` … */

/** The gate reads a line while its call waits. Past this, what is settled so far stands. */
const MAX_MS = 250;
const MAX_ITEMS = 200;
const MAX_CHANGES = 300;
/** Longer than any path. */
const MAX_TEXT = 1000;
/** Of a script or a heredoc with its variables filled in. */
const MAX_FILLED = 200_000;
const MAX_NESTED = 40;
const MAX_CALLS = 4;
/** Stands in a script or a heredoc for a part only the shell knows. No path has one. */
const UNKNOWN = "\0";

class TooLong extends Error {}

/** A function to call through every loop, which throws once the time is up. */
function timer() {
  const until = performance.now() + MAX_MS;
  let calls = 0;
  return () => {
    if ((++calls & 255) === 0 && performance.now() > until) throw new TooLong();
  };
}

/** The index of the `"` closing the one at `i`, over any `$(…)` inside. */
function endOfQuote(s, i, nested) {
  for (i++; i < s.length && s[i] !== '"'; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "$" && s[i + 1] === "(") i = skipBrackets(s, i + 1, nested + 1) - 1;
  }
  return i;
}

/** The index after the heredoc bodies that start on the line after `i`. */
function skipHeredocs(s, i, stops) {
  i++;
  for (const stop of stops) {
    while (i < s.length) {
      const end = s.indexOf("\n", i) < 0 ? s.length : s.indexOf("\n", i);
      const line = s.slice(i, end).trim();
      i = end + 1;
      if (line === stop) break;
    }
  }
  return i;
}

/** The index after a `$(…)`, `(…)` or `${…}` opening at `i`, over quotes and heredocs. */
function skipBrackets(s, i, nested = 0) {
  if (nested > MAX_NESTED) throw new TooLong();
  const open = s[i];
  const close = open === "{" ? "}" : ")";
  let depth = 0;
  let stops = [];
  for (; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "#" && open === "(" && /[\s(]/.test(s[i - 1] ?? "")) {
      const end = s.indexOf("\n", i);
      i = end < 0 ? s.length : end - 1;
    } else if (s[i] === "'") i = Math.max(i, s.indexOf("'", i + 1));
    else if (s[i] === '"') i = endOfQuote(s, i, nested);
    else if (s[i] === "<" && s[i + 1] === "<" && s[i + 2] !== "<" && open === "(") {
      const word = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(s.slice(i, i + 80));
      if (word) stops.push(word[2]);
      i += word ? word[0].length - 1 : 1;
    } else if (s[i] === "\n" && stops.length) {
      i = skipHeredocs(s, i, stops) - 1;
      stops = [];
    } else if (s[i] === open) depth++;
    else if (s[i] === close && !--depth) return i + 1;
  }
  return s.length;
}

/** The line cut into commands and what stands between them. @returns {Token[]} */
function commandsOf(s, tick) {
  /** @type {Token[]} */
  const out = [];
  /** @type {Command} */
  let cmd = { words: [], redirects: [] };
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
    if (cmd.words.length || cmd.redirects.length) out.push(cmd);
    if (end) out.push(end);
    cmd = { words: [], redirects: [] };
  };
  /** A `$` at `i`: a variable, or something only the shell can know. */
  const dollar = (split) => {
    const name = /^\$(?:([A-Za-z_]\w*|\d)|\{(\w+)\})/.exec(s.slice(i, i + 80));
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
  const backtick = () => {
    add(null);
    const end = s.indexOf("`", i + 1);
    i = end < 0 ? s.length : end + 1;
  };

  while (i < s.length) {
    tick();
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
        tick();
        if (s[i] === "\\" && '"\\$`\n'.includes(s[i + 1])) {
          if (s[i + 1] !== "\n") add(s[i + 1]);
          i += 2;
        } else if (s[i] === "$") dollar(false);
        else if (s[i] === "`") backtick();
        else add(s[i++]);
      }
      i++;
    } else if (c === "$") dollar(true);
    else if (c === "`") backtick();
    else if (c === "#" && !word) {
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
      redirect = { op, file: [], plain: /^\s*['"\\]/.test(s.slice(i, i + 20)) };
      cmd.redirects.push(redirect);
      if (op === "<<" || op === "<<-") heredocs.push({ redirect, tabs: op === "<<-" });
    } else if (c === "\n") {
      endCommand("\n");
      i++;
      for (const h of heredocs) {
        const stop = String(h.redirect.file[0] ?? "");
        const lines = [];
        while (i < s.length) {
          tick();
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
    } else if (c === "(" && String(word?.at(-1) ?? "").endsWith("=")) {
      // An array's items are not a command.
      add(null);
      i = skipBrackets(s, i);
    } else if (";&|()".includes(c)) {
      const op = /^(?:&&|\|\||;;|\|&|.)/s.exec(s.slice(i, i + 2))[0];
      endCommand(op);
      i += op.length;
    } else if (/\s/.test(c)) {
      endWord();
      i++;
      // A test, not a command: its `>` compares.
      if (cmd.words.at(-1)?.[0] === "[[") {
        const close = s.indexOf("]]", i);
        i = close < 0 ? s.length : close + 2;
        cmd.words.push([null]);
      }
    } else {
      // A glob or a brace list names files only the shell can list.
      add("*?".includes(c) || (c === "{" && /^\{[^{}\s]*(?:,|\.\.)/.test(s.slice(i, i + 200))) || (c === "~" && (!word || /[=:]$/.test(String(word.at(-1))))) ? null : c);
      i++;
    }
  }
  endCommand("");
  return out;
}

/**
 * What the shell runs: a command, or a compound one with its parts. A `Chain` is what `&&` and `||` join; each of its
 * links is a pipeline.
 * @typedef {{ kind: "cmd" | "group" | "sub" | "if" | "loop" | "for" | "case" | "fn", words: Word[], redirects: Redirect[], parts: Chain[][], name?: string, body?: Node }} Node
 * @typedef {{ links: Array<{ op: string, pipe: Node[] }>, background: boolean }} Chain
 */

/** The commands as the shell groups them. Unclosed groups end with the line. @param {Token[]} tokens @returns {Chain[]} */
function parse(tokens, tick) {
  let p = 0;
  let depth = 0;
  const op = (...ops) => typeof tokens[p] === "string" && ops.includes(/** @type {string} */ (tokens[p]));
  const skip = (...ops) => {
    while (op(...ops)) p++;
  };
  /** The plain word the next command starts with. */
  const next = () => {
    const token = tokens[p];
    const word = typeof token === "object" ? token.words[0] : undefined;
    return word?.length === 1 && typeof word[0] === "string" ? word[0] : "";
  };
  /** Take that word off, when it is one of these; what follows it is then the next command. */
  const take = (...words) => {
    tick();
    if (!next() || !words.includes(next())) return "";
    const { words: all, redirects } = /** @type {Command} */ (tokens[p]);
    if (all.length > 1 || redirects.length) tokens[p] = { words: all.slice(1), redirects };
    else p++;
    return /** @type {string} */ (all[0][0]);
  };
  /** @returns {Command} */
  const command = () => (typeof tokens[p] === "object" ? /** @type {Command} */ (tokens[p++]) : { words: [], redirects: [] });
  /** @returns {Node} */
  const node = (kind, parts, more = {}) => {
    // `done > file`: what is left of the closing word.
    const rest = tokens[p];
    const redirects = kind !== "cmd" && typeof rest === "object" && !rest.words.length ? command().redirects : [];
    return { kind, words: [], redirects, parts, ...more };
  };

  /** @returns {Chain[]} up to one of `stops`, or a `)` or `;;` */
  function list(...stops) {
    if (++depth > MAX_NESTED) throw new TooLong();
    const out = [];
    for (skip(";", "\n", "&"); p < tokens.length && !op(")", ";;") && !stops.includes(next()); skip(";", "\n", "&")) {
      const from = tokens[p];
      const at = p;
      out.push(chain());
      if (p === at && tokens[p] === from) p++;
    }
    depth--;
    return out;
  }
  /** @returns {Chain} */
  function chain() {
    const links = [{ op: "", pipe: pipe() }];
    while (op("&&", "||")) {
      const joint = /** @type {string} */ (tokens[p++]);
      skip("\n");
      links.push({ op: joint, pipe: pipe() });
    }
    return { links, background: op("&") };
  }
  function pipe() {
    const out = [one()];
    while (op("|", "|&")) {
      p++;
      skip("\n");
      out.push(one());
    }
    return out;
  }
  /** @returns {Node} */
  function one() {
    tick();
    while (take("!", "time"));
    if (take("if")) {
      const parts = [list("then", "fi")];
      while (take("then", "elif", "else")) parts.push(list("then", "elif", "else", "fi"));
      take("fi");
      return node("if", parts);
    }
    if (take("while", "until")) {
      const test = list("do", "done");
      take("do");
      const body = list("done");
      take("done");
      return node("loop", [test, body]);
    }
    if (take("for", "select")) {
      const { words } = command();
      skip(";", "\n");
      take("do");
      const body = list("done");
      take("done");
      return node("for", [body], { words });
    }
    if (take("case")) {
      command();
      const arms = [];
      while (p < tokens.length && !take("esac")) {
        while (p < tokens.length && !op(")") && next() !== "esac") p++;
        if (!op(")")) continue;
        p++;
        arms.push(list("esac"));
        skip(";;");
        skip("\n");
      }
      return node("case", arms);
    }
    if (take("{")) {
      const body = list("}");
      take("}");
      return node("group", [body]);
    }
    if (op("(")) {
      p++;
      const body = list();
      skip(")");
      return node("sub", [body]);
    }
    const called = take("function") ? next() : tokens[p + 1] === "(" && tokens[p + 2] === ")" ? next() : "";
    if (called) {
      take(called);
      skip("(", ")", "\n");
      if (++depth > MAX_NESTED) throw new TooLong();
      const body = one();
      depth--;
      return node("fn", [], { name: called, body });
    }
    return node("cmd", [], command());
  }

  const out = [];
  // A closing word with nothing open is skipped.
  for (; p < tokens.length; p++) out.push(...list());
  return out;
}

/** Words that come before a command without changing what it does to files. */
const LEADING = new Set(["nohup", "command", "builtin", "exec", "env", "sudo"]);
/** Commands run for their answer, so what follows their `&&` may not happen. */
const TESTS = new Set(["[", "[[", "test", "grep", "false"]);
const DECLARES = new Set(["export", "local", "declare", "typeset", "readonly"]);
/** Past these, the rest of a list does not run. */
const STOPS = new Set(["exit", "return", "break", "continue"]);
/** The names of a function's arguments: `$1` … */
const ARGUMENTS = Array.from({ length: 9 }, (_, i) => String(i + 1));
/** Commands that give the variables they name a value the line doesn't show. */
const SETS = new Set(["read", "unset", "mapfile", "readarray", "printf", "getopts"]);
const NODES = new Set(["node", "tsx", "bun"]);
const NODE_VALUED = /^(-r|--require|--import|--loader|--experimental-loader|-C|--conditions|--env-file|--tsconfig)$/;
const SHELLS = new Set(["bash", "sh", "zsh"]);

/**
 * The files a shell line changes, in the order it names them. A file counts as an `edit` when it is changed in place
 * or added to, and as a `write` when its whole content is replaced or new.
 * @param {string} command
 * @param {{ dir: string | null, readScript?: (file: string) => string | null, isFolder?: (file: string) => boolean }} opts `dir`: the folder the shell is
 *   in, null when unknown (then only paths after a `cd` to a full path are settled); `readScript`: the text of a
 *   script the line runs but does not contain, or null to leave it unread;
 *   `isFolder`: whether a path is a folder now
 * @returns {{ changes: Change[], dir: string | null }} absolute paths, and the folder the line leaves the shell in
 */
export function shellWrites(command, { dir, readScript = () => null, isFolder = () => false }) {
  if (!/>|\b(?:sed|perl|tee|cp|mv|node|tsx|bun|bash|sh|zsh|cd|pushd|popd)\b/.test(command)) return { changes: [], dir };
  const tick = timer();
  /** @type {Map<string, "edit" | "write">} */
  const changes = new Map();
  /** Files this line wrote itself, in case it runs them; null when their text is unknown. @type {Map<string, string | null>} */
  const written = new Map();
  /** Folders this line made. @type {Set<string>} */
  const made = new Set();
  /** @type {string | null} */
  let end = null;
  try {
    end = readLine(command, dir, 0);
  } catch (err) {
    if (!(err instanceof TooLong)) throw err;
  }
  return { changes: [...changes].map(([file, how]) => ({ file, how })), dir: end };

  /** Read one shell's worth of commands, starting in `start`; the folder it ends in. */
  function readLine(line, start, nested) {
    /** The folder (null once a `cd` went somewhere unknown) and the variables (null or absent when unknown). @type {{ cwd: string | null, vars: Map<string, string | null> }} */
    let state = { cwd: start, vars: new Map() };
    /** @type {Map<string, Node>} */
    const functions = new Map();
    /** The variables `local` to each call under way, with their value outside it. @type {Array<Map<string, string | null>>} */
    const locals = [];

    const copy = (from) => {
      for (const _ of from.vars) tick();
      return { cwd: from.cwd, vars: new Map(from.vars) };
    };
    /** What holds when either of two may have happened. */
    const either = (a, b) => {
      const vars = new Map();
      for (const [name, value] of a.vars) {
        tick();
        vars.set(name, b.vars.get(name) === value ? value : null);
      }
      return { cwd: a.cwd === b.cwd ? a.cwd : null, vars };
    };
    const same = (a, b) => a.cwd === b.cwd && a.vars.size === b.vars.size && [...a.vars].every(([name, value]) => b.vars.get(name) === value);

    /** The one text a word stands for, null when the shell alone knows, or with `gap` in place of the parts it knows. */
    const text = (word, gap = null) => {
      if (!word?.length) return null;
      let out = "";
      for (const part of word) {
        tick();
        const value = typeof part === "string" ? part : part === null ? null : part.v === "PWD" ? state.cwd : (state.vars.get(part.v) ?? null);
        if (value === null && gap === null) return null;
        out += value ?? gap;
        if (out.length > MAX_FILLED) throw new TooLong();
      }
      return out;
    };
    /** Every word a word becomes: a bare variable splits at its spaces. @returns {Array<string | null>} */
    const split = (word) => {
      const value = text(word);
      const part = word.length === 1 ? word[0] : null;
      return value !== null && part && typeof part !== "string" && part.split ? value.split(/\s+/).filter(Boolean) : [value];
    };
    const at = (file) => (path.isAbsolute(file) ? path.normalize(file) : state.cwd === null ? null : path.join(state.cwd, file));
    const change = (files, how) => {
      for (const file of files) {
        tick();
        const full = file && file.length <= MAX_TEXT && !file.includes(UNKNOWN) ? at(file) : null;
        if (!full) continue;
        if (changes.size >= MAX_CHANGES) throw new TooLong();
        changes.set(full, how);
        written.set(full, null);
      }
    };
    const set = (name, value) => state.vars.set(name, value !== null && value.length <= MAX_TEXT ? value : null);
    /** A `NAME=value` word: its name and value. */
    const assignment = (word) => {
      const name = /^([A-Za-z_]\w*)(\+?)=/.exec(typeof word?.[0] === "string" ? word[0] : "");
      return name ? { name: name[1], value: name[2] ? null : text([/** @type {string} */ (word[0]).slice(name[0].length), ...word.slice(1)]) } : null;
    };
    /** A heredoc's text, with its variables filled in unless its end word was quoted. */
    const bodyOf = (redirects) => {
      const r = redirects.find((x) => x.body !== undefined);
      if (!r || r.plain) return r?.body;
      const body = r.body ?? "";
      let out = "";
      for (let i = 0; i < body.length; i++) {
        tick();
        if (out.length > MAX_FILLED) throw new TooLong();
        const name = body[i] === "$" ? /^\$(?:([A-Za-z_]\w*|\d)|\{(\w+)\})/.exec(body.slice(i, i + 80)) : null;
        if (body[i] === "\\" && "$`\\".includes(body[i + 1])) out += body[++i];
        else if (name) {
          out += state.vars.get(name[1] ?? name[2]) ?? UNKNOWN;
          i += name[0].length - 1;
        } else if (body[i] === "$" && /[({]/.test(body[i + 1] ?? "")) {
          out += UNKNOWN;
          i = skipBrackets(body, i + 1) - 1;
        } else out += body[i];
      }
      return out;
    };
    const runScript = (code) => {
      let found = [];
      try {
        found = scriptWrites(code, tick);
      } catch (err) {
        if (err instanceof TooLong) throw err; // else a script too odd to follow
      }
      for (const { file, how } of found) change([file], how);
    };
    const runShell = (code) => {
      if (code && nested < MAX_CALLS) readLine(code, state.cwd, nested + 1);
    };

    runList(parse(commandsOf(line, tick), tick));
    return state.cwd;

    /** @param {Chain[]} list */
    function runList(list) {
      for (const { links, background } of list) {
        tick();
        const plain = links.length === 1 && !background;
        const before = plain ? state : copy(state);
        for (const { op, pipe } of links) {
          const left = state;
          if (op === "||") state = copy(before);
          runPipe(pipe);
          // `cd a || exit`: past it, the left side held.
          if (op === "||") state = same(state, before) ? left : either(left, state);
        }
        const tested = links.some(({ pipe }, i) => links[i + 1]?.op === "&&" && TESTS.has(text(pipe.at(-1)?.words[0]) ?? ""));
        if (background) state = before;
        else if (tested) state = either(state, before);
        if (plain && links[0].pipe.length === 1 && STOPS.has(text(links[0].pipe[0].words[0]) ?? "")) return;
      }
    }
    /** @param {Node[]} pipe */
    function runPipe(pipe) {
      if (pipe.length === 1) return runNode(pipe[0]);
      for (const node of pipe) alone(() => runNode(node));
    }
    /** Run something in a shell of its own: what it sets ends with it. */
    function alone(run) {
      const before = state;
      state = copy(state);
      run();
      state = before;
    }
    /** Run parts of which any one, or none, may happen. */
    function maybe(runs) {
      const before = state;
      let after = before;
      for (const run of runs) {
        state = copy(before);
        run();
        after = either(state, after);
      }
      state = after;
    }

    /** @param {Node} node */
    function runNode(node) {
      tick();
      const [first, ...rest] = node.parts;
      if (node.kind === "cmd") return runOne(node.words, node.redirects);
      if (node.kind === "fn") return void functions.set(node.name ?? "", /** @type {Node} */ (node.body));
      runRedirects(node.redirects);
      if (node.kind === "group") runList(first);
      else if (node.kind === "sub") alone(() => runList(first));
      else if (node.kind === "case") maybe(node.parts.map((arm) => () => runList(arm)));
      else if (node.kind === "for") {
        const name = text(node.words[0]) ?? "";
        const items = text(node.words[1]) === "in" ? node.words.slice(2).flatMap(split).slice(0, MAX_ITEMS) : [null];
        maybe([
          () => {
            for (const item of items) {
              set(name, item);
              runList(first);
            }
          },
        ]);
        set(name, null);
      } else {
        runList(first);
        maybe(rest.map((part) => () => runList(part)));
      }
    }

    /** @param {Word[]} words @param {Redirect[]} redirects */
    function runOne(words, redirects) {
      const lead = [];
      const bare = words;
      for (;;) {
        const word = text(words[0]) ?? "";
        const set = assignment(words[0]);
        if (set) lead.push(set);
        else if (word === "timeout" || word === "npx") {
          const past = words.findIndex((w, i) => i > 0 && !(text(w) ?? "").startsWith("-"));
          words = past < 0 ? [] : words.slice(past);
          if (word === "npx") continue;
        } else if (!LEADING.has(word)) break;
        words = words.slice(1);
      }
      // Before a command they last for that command only.
      if (!words.length && lead.length === bare.length) for (const a of lead) set(a.name, a.value);

      const name = path.basename(text(words[0]) ?? "");
      const args = words.slice(1);
      const heredoc = bodyOf(redirects);
      const known = (list) => list.flatMap(split).filter((v) => v !== null);

      runRedirects(redirects);
      const called = functions.get(name);
      if (called) {
        if (locals.length < MAX_CALLS) {
          const given = args.map((word) => text(word));
          locals.push(new Map(ARGUMENTS.map((n) => [n, state.vars.get(n) ?? null])));
          ARGUMENTS.forEach((n, i) => set(n, given[i] ?? null));
          runNode(called);
          for (const [local, value] of locals.pop() ?? []) set(local, value);
        }
      } else if (DECLARES.has(name)) {
        for (const word of args) {
          const a = assignment(word) ?? { name: text(word) ?? "", value: null };
          const own = locals.at(-1);
          if (name !== "export" && name !== "readonly" && own && !own.has(a.name)) own.set(a.name, state.vars.get(a.name) ?? null);
          if (assignment(word) || name === "local") set(a.name, a.value);
        }
      } else if (SETS.has(name)) {
        const names = name === "printf" ? (text(args[0]) === "-v" ? [args[1]] : []) : args;
        for (const n of known(names)) if (/^[A-Za-z_]\w*$/.test(n)) set(n, null);
      } else if (name === "shift" || name === "set") for (const n of ARGUMENTS) set(n, null);
      else if (name === "mkdir") for (const f of known(options(args).rest)) made.add(at(f) ?? "");
      else if (name === "source" || name === "." || name === "eval") state.vars.clear();
      else if (name === "popd") state.cwd = null;
      else if (name === "cd" || name === "pushd") {
        const to = args.filter((w) => !/^-./.test(text(w) ?? ""));
        const folder = to.length === 1 ? text(to[0]) : null;
        state.cwd = folder === null || folder === "-" ? null : at(folder);
      } else if (name === "sed") {
        const { flags, rest } = options(args, /^(-[^-i]*[ef]|--expression|--file)$/);
        const scripted = flags.some((f) => /^(-[^-i]*[ef]|--expression|--file)/.test(f));
        if (flags.some((f) => /^(-[^-ef]*i|--in-place)/.test(f))) change(known(rest.slice(scripted ? 0 : 1)), "edit");
      } else if (name === "perl") {
        const { flags, rest } = options(args, /^-(?![MI])\w*[eE]$/);
        if (flags.some((f) => /^-(?![MI])[0-9a-hj-zA-Z]*i/.test(f)) && flags.some((f) => /^-(?![MI])\w*[eE]$/.test(f))) change(known(rest), "edit");
      } else if (name === "tee") {
        const { flags, rest } = options(args);
        const more = flags.includes("-a") || flags.includes("--append");
        change(known(rest), more ? "edit" : "write");
        if (heredoc !== undefined && !more) for (const f of known(rest)) keep(f, heredoc);
      } else if (name === "cp" || name === "mv") {
        const { flags, given, rest } = options(args, /^(-t|--target-directory|-S|--suffix)$/);
        const into = given.get("-t") ?? given.get("--target-directory");
        const from = into ? rest : rest.slice(0, -1);
        const to = text(into ?? rest.at(-1));
        if (to && from.length) {
          // A copied tree may have made the folder itself, so only a file's target is looked up.
          const files = name === "cp" ? !flags.some((f) => /^(-[^-]*[rRa]|--recursive|--archive)/.test(f)) : known(from).every((f) => path.extname(f));
          const folder = into || from.length > 1 || /(^|\/)\.{0,2}$/.test(to) || (files && (made.has(at(to) ?? "") || isFolder(at(to) ?? "")));
          change(folder ? known(from).map((f) => path.join(to, path.basename(f))) : [to], "write");
        }
      } else if (NODES.has(name)) {
        const { flag, value, script } = target(args, /^(-e|-p|-pe|--eval|--print|-c|--check)$/, NODE_VALUED);
        if (flag && !/^(-c|--check)$/.test(flag)) runScript(text(value, UNKNOWN) ?? "");
        else if (!flag && (script === null || script === "-" || script === "/dev/stdin")) runScript(heredoc ?? "");
        else if (!flag && script) runScript(scriptText(script));
      } else if (SHELLS.has(name)) {
        const { flag, value, script } = target(args, /^-[a-z]*[cn][a-z]*$/, /^[-+]o$/);
        if (flag?.endsWith("c")) runShell(text(value));
        else if (!flag) runShell(script === null || script === "-" || script === "/dev/stdin" ? heredoc : scriptText(script));
      }
      if (name === "cat" && heredoc !== undefined) for (const r of redirects) if (/^(>|>\|)$/.test(r.op)) keep(text(r.file), heredoc);
    }

    /** @param {Redirect[]} redirects */
    function runRedirects(redirects) {
      for (const r of redirects) {
        const to = text(r.file) ?? "";
        if (r.op.startsWith("<") || (r.op === ">&" && /^(\d+|-)$/.test(to))) continue;
        change([to], r.op.endsWith(">>") ? "edit" : "write");
      }
    }

    /** Remember the text a line gave a file. */
    function keep(file, body) {
      const full = file && at(file);
      if (full) written.set(full, body);
    }
    function scriptText(file) {
      const full = at(file);
      if (!full) return "";
      return (written.has(full) ? written.get(full) : readScript(full)) ?? "";
    }
    /** A command's options and the rest of its words. `given`: the word after each option that takes one. */
    function options(args, valued = /^$/) {
      const flags = [];
      const rest = [];
      const given = new Map();
      for (let i = 0; i < args.length; i++) {
        const word = text(args[i]) ?? "";
        if (word === "--") return { flags, given, rest: [...rest, ...args.slice(i + 1)] };
        if (!/^-./.test(word)) rest.push(args[i]);
        else {
          const [flag, value] = word.startsWith("--") ? word.split(/=(.*)/s) : [word];
          flags.push(flag);
          if (value !== undefined) given.set(flag, [value]);
          else if (valued.test(word)) given.set(flag, args[++i]);
        }
      }
      return { flags, given, rest };
    }
    /** What an interpreter runs: the first option among `ends` with the word after it, or a script file, or neither. */
    function target(args, ends, valued) {
      for (let i = 0; i < args.length; i++) {
        const word = text(args[i]);
        if (word === null || word === "-" || !word.startsWith("-")) return { script: word ?? "" };
        const [flag, value] = word.split(/=(.*)/s);
        if (ends.test(flag)) return { flag, value: value === undefined ? args[i + 1] : [value], script: null };
        if (valued.test(word)) i++;
      }
      return { script: null };
    }
  }
}
