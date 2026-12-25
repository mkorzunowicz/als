// lib/scriptWrites.mjs
//
// The files a throwaway node script changes, read from its text without running it. It knows the shapes agents write
// edits in: a path written out or held in a variable, a helper called once per file, a loop over a list. It follows
// values, not control flow, and leaves out any path it can't settle, because a wrong one would refuse honest work.
// Used by shellWrites.mjs only.

import path from "node:path";

/** Where a write goes: the argument that names the file. The short names count only as a method (`fs.cp`). */
const SINKS = /(?:\b(writeFile|appendFile|copyFile)(?:Sync)?|\b(createWriteStream)|\.\s*(cp|rename)|\b(cp|rename)Sync)\s*\(/g;
const SECOND = new Set(["copyFile", "cp", "rename"]);
const READS = /\breadFile(?:Sync)?\s*\(/g;
// The gate reads a script while its call waits, so the work is bounded: past a limit, what is left stays unsettled.
const MAX_CONTEXTS = 300;
const MAX_DEPTH = 8;
const MAX_STEPS = 20_000;
/** Longer than any path, or the expression for one: it is a file's content. */
const MAX_PATH = 1000;

const PAIRS = { "(": ")", "[": "]", "{": "}" };

/** The code with the insides of strings, templates, regexes and comments blanked, so what is left is structure. Same length. */
function maskOf(code) {
  const out = code.split("");
  const blank = (from, to) => {
    for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  };
  let last = ""; // the last character that was code, which tells a regex from a division
  let word = "";
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    const from = i;
    if (c === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i++;
      blank(from, i);
      i--;
    } else if (c === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      i = end < 0 ? code.length : end + 1;
      blank(from, i + 1);
    } else if (c === '"' || c === "'" || c === "`") {
      i = endOfString(code, i);
      blank(from + 1, i);
      last = c;
      word = "";
    } else if (c === "/" && (!last || "(,=:[!&|?{};><+-*%~^".includes(last) || /^(return|typeof|case|of|in)$/.test(word))) {
      let inClass = false;
      for (i++; i < code.length && code[i] !== "\n" && (inClass || code[i] !== "/"); i++) {
        if (code[i] === "\\") i++;
        else if (code[i] === "[") inClass = true;
        else if (code[i] === "]") inClass = false;
      }
      blank(from, i + 1);
      out[from] = "0"; // a value stood here
      last = "0";
      word = "";
    } else if (!/\s/.test(c)) {
      word = /[\w$]/.test(c) ? (/[\w$]/.test(code[i - 1] ?? "") ? word + c : c) : "";
      last = c;
    }
  }
  return out.join("");
}

/** The index of the quote that ends the string opening at `i`, over any `${}` in a template. */
function endOfString(code, i) {
  const quote = code[i];
  for (i++; i < code.length && code[i] !== quote; i++) {
    if (code[i] === "\\") i++;
    else if (quote === "`" && code[i] === "$" && code[i + 1] === "{") {
      let depth = 1;
      for (i += 2; i < code.length && depth; i++) {
        if ("\"'`".includes(code[i])) i = endOfString(code, i);
        else if (code[i] === "{") depth++;
        else if (code[i] === "}") depth--;
      }
      i--;
    }
  }
  return i;
}

/** The index of the bracket closing the one at `open` (or the end). */
function closeOf(mask, open) {
  const stack = [];
  for (let i = open; i < mask.length; i++) {
    if (PAIRS[mask[i]]) stack.push(PAIRS[mask[i]]);
    else if (mask[i] === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return mask.length;
}

/** @typedef {[number, number]} Range */

/** The range without the space around it. @returns {Range} */
function trim(mask, [a, b]) {
  while (a < b && /\s/.test(mask[a])) a++;
  while (b > a && /\s/.test(mask[b - 1])) b--;
  return [a, b];
}

/** A range cut at each `sep` that is outside brackets. @returns {Range[]} */
function splitAt(mask, [a, b], sep) {
  const out = [];
  let from = a;
  for (let i = a; i < b; i++) {
    if (PAIRS[mask[i]]) i = closeOf(mask, i);
    else if (mask[i] === sep) {
      out.push(trim(mask, [from, i]));
      from = i + 1;
    }
  }
  out.push(trim(mask, [from, b]));
  return out.filter(([x, y]) => y > x);
}

const listIn = (mask, open) => splitAt(mask, [open + 1, closeOf(mask, open)], ",");

/** Where the expression starting at `from` ends: a `;`, a `,`, a closing bracket, or a line that ends a statement. */
function endOfExpression(mask, from) {
  for (let i = from; i < mask.length; i++) {
    const c = mask[i];
    if (PAIRS[c]) i = closeOf(mask, i);
    else if (";,)]}".includes(c)) return i;
    else if (c === "\n" && /[\w$"'`)\]}]\s*$/.test(mask.slice(from, i)) && !/^\s*[.+?:&|]/.test(mask.slice(i, i + 80))) return i;
  }
  return mask.length;
}

/** The body after `at`: a block, or one expression or statement. @returns {Range} */
function bodyFrom(mask, at) {
  const open = at + (/^\s*/.exec(mask.slice(at))?.[0].length ?? 0);
  return mask[open] === "{" ? [open, closeOf(mask, open) + 1] : [open, endOfExpression(mask, open)];
}

/**
 * What gives names their values for a stretch of code: a named function (once per call) or a loop (once per item).
 * @typedef {{ body: Range, at: number, params: Range[], name?: string, items?: Range }} Binder
 */

/** @returns {Binder[]} */
function bindersOf(mask) {
  const out = [];
  const add = (re, make) => {
    for (const m of mask.matchAll(re)) {
      const b = make(m, m.index + m[0].length);
      if (b) out.push(b);
    }
  };
  const params = (open) => (mask[open] === "(" ? listIn(mask, open) : null);
  // function name(a, b) { … }
  add(/\bfunction\s+([\w$]+)\s*(?=\()/g, (m, open) => ({ name: m[1], at: m.index, params: params(open), body: bodyFrom(mask, closeOf(mask, open) + 1) }));
  // name = (a, b) => …, name = a => …, name = function (a) { … }
  add(/([\w$]+)\s*=\s*(?:async\s+)?(?:function\s*)?(?=\()/g, (m, open) => {
    const after = closeOf(mask, open) + 1;
    const arrow = /^\s*=>/.exec(mask.slice(after, after + 20));
    if (!arrow && !/function\s*$/.test(m[0])) return null;
    return { name: m[1], at: m.index, params: params(open), body: bodyFrom(mask, after + (arrow?.[0].length ?? 0)) };
  });
  add(/([\w$]+)\s*=\s*(?:async\s+)?([\w$]+)\s*=>/g, (m, after) => {
    const at = m.index + m[0].lastIndexOf(m[2], m[0].length - 3);
    return { name: m[1], at: m.index, params: [[at, at + m[2].length]], body: bodyFrom(mask, after) };
  });
  // for (const f of list) …
  add(/\bfor\s*(?:await\s*)?(?=\()/g, (m, open) => {
    const close = closeOf(mask, open);
    const head = /^\(\s*(?:const|let|var)\s+/.exec(mask.slice(open, close));
    const of = /\sof\s|\bof(?=[["'`])|(?<=[\]}])of\b/.exec(mask.slice(open, close));
    if (!head || !of) return null;
    return { at: m.index, params: [trim(mask, [open + head[0].length, open + of.index])], items: trim(mask, [open + of.index + of[0].length, close]), body: bodyFrom(mask, close + 1) };
  });
  // list.forEach((f) => …), and map
  add(/\.\s*(?:forEach|map)\s*\(\s*(?:async\s+)?(?=\(|[\w$]+\s*=>)/g, (m, open) => {
    const single = /^[\w$]+/.exec(mask.slice(open));
    const after = single ? open + single[0].length : closeOf(mask, open) + 1;
    const arrow = /^\s*=>/.exec(mask.slice(after, after + 20));
    const items = listBefore(mask, m.index);
    if (!arrow || !items) return null;
    return { at: items[0], params: single ? [[open, after]] : params(open).slice(0, 1), items, body: bodyFrom(mask, after + arrow[0].length) };
  });
  return out;
}

/** The array or name that ends just before `end`. @returns {Range | null} */
function listBefore(mask, end) {
  const [, b] = trim(mask, [0, end]);
  if (mask[b - 1] !== "]") {
    const name = /(?:^|[^\w$.)\]])([\w$]+)$/.exec(mask.slice(Math.max(0, b - 80), b));
    return name ? [b - name[1].length, b] : null;
  }
  let depth = 0;
  for (let i = b - 1; i >= 0; i--) {
    if (mask[i] === "]") depth++;
    else if (mask[i] === "[" && !--depth) return /[\w$)\]]\s*$/.test(mask.slice(Math.max(0, i - 3), i)) ? null : [i, b];
  }
  return null;
}

const product = (lists, join) => lists.reduce((acc, list) => acc.flatMap((a) => list.map((b) => join(a, b))).slice(0, MAX_CONTEXTS), [""]);

/**
 * The files the script changes: `edit` when it also reads the file or appends to it, else `write`.
 * @param {string} code
 * @returns {Array<{ file: string, how: "edit" | "write" }>}
 */
export function scriptWrites(code) {
  if (!/writeFile|appendFile|copyFile|createWriteStream|\bcp|rename/.test(code)) return [];
  const mask = maskOf(code);
  const binders = bindersOf(mask);
  let steps = 0;
  const inside = (pos, [a, b]) => pos >= a && pos < b;
  /** The innermost binder around a place. */
  const around = (pos) => binders.filter((b) => inside(pos, b.body)).sort((x, y) => x.body[1] - x.body[0] - (y.body[1] - y.body[0]))[0] ?? null;

  const assigned = new Map();
  for (const m of mask.matchAll(/(^|[^\w$.])([A-Za-z_$][\w$]*)\s*=(?![=>])/g)) {
    const from = m.index + m[0].length;
    const at = m.index + m[1].length;
    const list = assigned.get(m[2]) ?? [];
    list.push({ at, value: trim(mask, [from, endOfExpression(mask, from)]) });
    assigned.set(m[2], list);
  }

  /** The assignments of a name nearest around a place: its own function's or loop's, else those further out. */
  function assignmentsFor(name, pos) {
    const all = assigned.get(name);
    if (!all) return [];
    for (let b = around(pos); ; b = b && around(b.at)) {
      const here = all.filter((x) => around(x.at) === b);
      if (here.length || !b) return here;
    }
  }

  /** @typedef {Map<string, { range: Range, ctx: Ctx } | null>} Ctx names bound by the functions and loops around a place */

  /** Every string an expression can be, or [] when it can't be settled. @param {Range} range @param {Ctx} ctx @returns {string[]} */
  function valuesOf(range, ctx, depth = 0) {
    const [a, b] = trim(mask, range);
    if (a >= b || b - a > MAX_PATH || depth > MAX_DEPTH || ++steps > MAX_STEPS) return [];
    const parts = splitAt(mask, [a, b], "+");
    if (parts.length > 1) return joined(parts.map((p) => valuesOf(p, ctx, depth + 1)), (x, y) => x + y);
    const first = mask[a];
    if ("\"'`".includes(first)) {
      if (endOfString(code, a) !== b - 1) return [];
      const text = code.slice(a + 1, b - 1);
      return first === "`" ? templateValues(text, a, ctx, depth) : [unescaped(text)];
    }
    if (first === "(" && closeOf(mask, a) === b - 1) return valuesOf([a + 1, b - 1], ctx, depth + 1);
    const text = mask.slice(a, b);
    if (/^[\w$]+$/.test(text)) return nameValues(text, a, ctx, depth);
    const join = /^(?:path\s*\.\s*(?:posix\s*\.\s*)?)?(?:join|resolve)\s*(?=\()/.exec(text);
    if (join && closeOf(mask, a + join[0].length) === b - 1) {
      return joined(listIn(mask, a + join[0].length).map((p) => valuesOf(p, ctx, depth + 1)), (x, y) => (path.posix.isAbsolute(y) || !x ? y : path.posix.join(x, y)));
    }
    return [];
  }

  const joined = (lists, join) => (lists.some((l) => !l.length) ? [] : product(lists, join).filter((v) => v.length <= MAX_PATH));
  const unescaped = (s) => s.replace(/\\(.)/gs, "$1");

  function nameValues(name, pos, ctx, depth) {
    if (ctx.has(name)) {
      const bound = ctx.get(name);
      return bound ? valuesOf(bound.range, bound.ctx, depth + 1) : [];
    }
    const values = assignmentsFor(name, pos).map((x) => valuesOf(x.value, ctx, depth + 1));
    return values.some((v) => !v.length) ? [] : [...new Set(values.flat())];
  }

  function templateValues(text, pos, ctx, depth) {
    const pieces = text.split(/\$\{([^{}]*)\}/);
    return joined(pieces.map((p, i) => (i % 2 === 0 ? [unescaped(p)] : /^\s*[\w$]+\s*$/.test(p) ? nameValues(p.trim(), pos, ctx, depth + 1) : [])), (x, y) => x + y);
  }

  /** The items of an array (or the entries of an object) an expression stands for, each with the names it was written under. */
  function itemsOf(range, ctx, depth = 0) {
    const [a, b] = trim(mask, range);
    if (a >= b || depth > MAX_DEPTH) return [];
    const text = mask.slice(a, b);
    if (text[0] === "[" && closeOf(mask, a) === b - 1) return listIn(mask, a).filter(([x]) => mask[x] !== ".").map((r) => ({ range: r, ctx }));
    const entries = /^Object\s*\.\s*(entries|keys)\s*(?=\()/.exec(text);
    if (entries) return keysOf(trim(mask, [a + entries[0].length + 1, b - 1]), ctx, entries[1] === "entries", depth + 1);
    if (!/^[\w$]+$/.test(text)) return [];
    if (ctx.has(text)) {
      const bound = ctx.get(text);
      return bound ? itemsOf(bound.range, bound.ctx, depth + 1) : [];
    }
    const from = assignmentsFor(text, a);
    return from.length === 1 ? itemsOf(from[0].value, ctx, depth + 1) : [];
  }

  /** An object's quoted keys; `entry` marks one that stands for `[key, value]`. */
  function keysOf(range, ctx, entry, depth) {
    let [a, b] = range;
    if (mask[a] !== "{") {
      const from = /^[\w$]+$/.test(mask.slice(a, b)) ? assignmentsFor(mask.slice(a, b), a) : [];
      if (from.length !== 1 || depth > MAX_DEPTH) return [];
      [a, b] = from[0].value;
      if (mask[a] !== "{") return [];
    }
    return listIn(mask, a).flatMap((p) => {
      const key = splitAt(mask, p, ":")[0];
      return "\"'`".includes(mask[key[0]]) ? [{ range: key, ctx, entry }] : [];
    });
  }

  /** `pattern` (a name, or `[a, b]`) taking the value at `item`: the names it binds. */
  function bind(ctx, pattern, item) {
    const text = mask.slice(...pattern);
    if (text[0] === "[") {
      const names = splitAt(mask, [pattern[0] + 1, pattern[1] - 1], ",");
      const values = !item ? [] : item.entry ? [item] : itemsOf(item.range, item.ctx);
      names.forEach((n, i) => ctx.set(mask.slice(...n), values[i] ?? null));
    } else {
      const names = text[0] === "{" ? (text.match(/[\w$]+/g) ?? []) : [/^[\w$]*/.exec(text)[0]];
      const known = text[0] === "{" || item?.entry ? null : item;
      for (const n of names) ctx.set(n, known ?? null);
    }
  }

  /** Every way control reaches a place: one per call of the function around it, and per item of the loop around it. */
  function contextsAt(pos, depth = 0) {
    const b = around(pos);
    if (!b) return [new Map()];
    if (depth > MAX_DEPTH || ++steps > MAX_STEPS) return [];
    const out = [];
    const reach = (outer, values) => {
      const ctx = new Map(outer);
      b.params.forEach((p, i) => bind(ctx, p, values[i]));
      out.push(ctx);
    };
    if (b.items) {
      for (const outer of contextsAt(b.at, depth + 1)) for (const item of itemsOf(b.items, outer)) reach(outer, [item]);
      return out.slice(0, MAX_CONTEXTS);
    }
    const call = new RegExp(`(^|[^\\w$.])${b.name.replace(/\$/g, "\\$")}\\s*\\(`, "g");
    for (const m of mask.matchAll(call)) {
      const at = m.index + m[1].length;
      if (inside(at, b.body) || /\bfunction\s+$/.test(mask.slice(Math.max(0, at - 20), at))) continue;
      const args = listIn(mask, m.index + m[0].length - 1);
      for (const outer of contextsAt(at, depth + 1)) reach(new Map(), args.map((range) => ({ range, ctx: outer })));
      if (out.length > MAX_CONTEXTS) break;
    }
    return out.slice(0, MAX_CONTEXTS);
  }

  const pathsAt = (open, index) => {
    const arg = listIn(mask, open)[index];
    return arg ? contextsAt(open).flatMap((ctx) => valuesOf(arg, ctx)) : [];
  };

  const read = new Set([...mask.matchAll(READS)].flatMap((m) => pathsAt(m.index + m[0].length - 1, 0)));
  const out = new Map();
  for (const m of mask.matchAll(SINKS)) {
    const name = m[1] ?? m[2] ?? m[3] ?? m[4];
    for (const file of pathsAt(m.index + m[0].length - 1, SECOND.has(name) ? 1 : 0)) {
      if (file) out.set(file, name === "appendFile" || read.has(file) ? "edit" : "write");
    }
  }
  return [...out].map(([file, how]) => ({ file, how: /** @type {"edit" | "write"} */ (how) }));
}
