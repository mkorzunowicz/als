// lib/scriptWrites.mjs
//
// The files a throwaway node script changes, read from its text without running it. It knows the shapes agents write
// edits in: a path written out or held in a variable, a helper called once per file, a loop over a list. It follows
// values, not control flow: a name takes its last value above the place it is used, and one a branch, an unknown
// caller or another scope may have set is unknown. An unknown path is left out, because a wrong one would refuse
// honest work. Used by shellWrites.mjs only.

import path from "node:path";

/** A call on fs, by its receiver (`fs.`, `fs.promises.`, `require("fs").`) or an imported name. */
const CALLS = /(?<![\w$.])(?:([\w$]+|\))\s*\.\s*(?:promises\s*\.\s*)?)?((writeFile|appendFile|copyFile|cp|rename|createWriteStream|readFile)(?:Sync)?)\s*\(/g;
const FS = "[\"'](?:node:)?fs(?:/promises)?[\"']";
/** The argument that names the file a call changes, where it is not the first. */
const SECOND = new Set(["copyFile", "cp", "rename"]);

const MAX_CONTEXTS = 300;
const MAX_DEPTH = 8;
const MAX_NESTED_STRINGS = 40;
/** Longer than any path, or the expression for one: it is a file's content. */
const MAX_PATH = 1000;

/** Called through every loop; throws when the caller's time is up. Set for the length of one (synchronous) read. */
let tick = () => {};

const PAIRS = { "(": ")", "[": "]", "{": "}" };

/** The code with the insides of strings, templates, regexes and comments blanked, so what is left is structure. Same length. */
function maskOf(code) {
  const out = code.split("");
  const blank = (from, to) => {
    for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  };
  let last = ""; // the last character that was code, which tells a regex from a division
  let word = "";
  const heads = []; // for each open bracket, whether it is a condition's: a regex may follow its close
  let afterHead = false;
  for (let i = 0; i < code.length; i++) {
    tick();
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
    } else if (c === "/" && (!last || afterHead || "(,=:[!&|?{};><+-*%~^".includes(last) || /^(return|typeof|case|of|in)$/.test(word))) {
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
      afterHead = false;
      if (c === "(") heads.push(/^(if|while|for|with)$/.test(word));
      else if (c === ")") afterHead = heads.pop() ?? false;
      word = /[\w$]/.test(c) ? (/[\w$]/.test(code[i - 1] ?? "") ? word + c : c) : "";
      last = c;
    }
  }
  return out.join("");
}

/** The index of the quote that ends the string opening at `i`, over any `${}` in a template. */
function endOfString(code, i, nested = 0) {
  if (nested > MAX_NESTED_STRINGS) throw new Error("strings nested too deep to follow");
  const quote = code[i];
  for (i++; i < code.length && code[i] !== quote; i++) {
    if (code[i] === "\\") i++;
    else if (quote === "`" && code[i] === "$" && code[i + 1] === "{") {
      let depth = 1;
      for (i += 2; i < code.length && depth; i++) {
        if ("\"'`".includes(code[i])) i = endOfString(code, i, nested + 1);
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
    tick();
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
  let last = "";
  for (let i = from; i < mask.length; i++) {
    tick();
    const c = mask[i];
    if (PAIRS[c]) {
      i = closeOf(mask, i);
      last = ")";
    } else if (";,)]}".includes(c)) return i;
    else if (c === "\n" && /[\w$"'`)]/.test(last) && !/^\s*[.+?:&|]/.test(mask.slice(i, i + 80))) return i;
    else if (!/\s/.test(c)) last = c;
  }
  return mask.length;
}

/** The body after `at`: a block, or one expression or statement. @returns {Range} */
function bodyFrom(mask, at) {
  const open = at + (/^\s*/.exec(mask.slice(at))?.[0].length ?? 0);
  return mask[open] === "{" ? [open, closeOf(mask, open) + 1] : [open, endOfExpression(mask, open)];
}

/**
 * A stretch of code with names of its own: a named function (reached once per call), a loop over a list (once per
 * item), or any other function, whose caller and so whose arguments are unknown.
 * @typedef {{ body: Range, at: number, params: Range[], name?: string, items?: Range }} Scope
 */

/** @returns {Scope[]} */
function scopesOf(mask) {
  /** @type {Scope[]} */
  const out = [];
  const taken = new Set();
  const add = (re, make) => {
    for (const m of mask.matchAll(re)) {
      tick();
      const scope = make(m, m.index + m[0].length);
      if (!scope || taken.has(scope.body[0])) continue;
      taken.add(scope.body[0]);
      out.push(scope);
    }
  };
  /** The `=>` after `at`, and where its body starts. */
  const arrowAt = (at) => {
    const arrow = /^\s*=>/.exec(mask.slice(at, at + 40));
    return arrow ? at + arrow[0].length : 0;
  };
  // function name(a, b) { … }
  add(/\bfunction(?:\s*\*\s*|\s+)([\w$]+)\s*(?=\()/g, (m, open) => ({ name: m[1], at: m.index, params: listIn(mask, open), body: bodyFrom(mask, closeOf(mask, open) + 1) }));
  // name = (a, b) => …, name = function (a) { … }, name = a => …
  add(/(?<![\w$.])([\w$]+)\s*=\s*(?:async\s+)?(function\s*)?(?=\()/g, (m, open) => {
    const after = closeOf(mask, open) + 1;
    const body = m[2] ? after : arrowAt(after);
    return body ? { name: m[1], at: m.index, params: listIn(mask, open), body: bodyFrom(mask, body) } : null;
  });
  add(/(?<![\w$.])([\w$]+)\s*=\s*(?:async\s+)?(?<![\w$])(?=([\w$]+)\s*=>)/g, (m, at) => ({ name: m[1], at: m.index, params: [[at, at + m[2].length]], body: bodyFrom(mask, arrowAt(at + m[2].length)) }));
  // for (const f of list) …
  add(/\bfor\s*(?:await\s*)?(?=\()/g, (m, open) => {
    const close = closeOf(mask, open);
    const head = /^\(\s*(?:(?:const|let|var)\s+)?/.exec(mask.slice(open, open + 40))[0].length;
    const of = /(?<![\w$])(of|in)(?![\w$])/.exec(mask.slice(open, close));
    if (!of) return null;
    const items = of[1] === "of" ? { items: trim(mask, [open + of.index + 2, close]) } : {};
    return { at: m.index, params: [trim(mask, [open + head, open + of.index])], ...items, body: bodyFrom(mask, close + 1) };
  });
  // list.forEach((f) => …), and map
  add(/\.\s*(?:forEach|map)\s*\(\s*(?:async\s+)?(?=\(|[\w$]+\s*=>)/g, (m, open) => {
    const single = /^[\w$]+/.exec(mask.slice(open, open + 80));
    const after = single ? open + single[0].length : closeOf(mask, open) + 1;
    const items = listBefore(mask, m.index);
    if (!arrowAt(after) || !items) return null;
    return { at: items[0], params: single ? [[open, after]] : listIn(mask, open), items, body: bodyFrom(mask, arrowAt(after)) };
  });
  // Any other function, method or catch: its names are its own, their values unknown.
  add(/(?<![\w$])(?:([\w$]+)\s*)?(?=\()/g, (m, open) => {
    if (/^(if|for|while|switch|with|await|return)$/.test(m[1] ?? "")) return null;
    const after = closeOf(mask, open) + 1;
    const body = arrowAt(after) || (/^\s*\{/.test(mask.slice(after, after + 40)) && m[1] ? after : 0);
    return body ? { at: m.index, params: listIn(mask, open), body: bodyFrom(mask, body) } : null;
  });
  add(/(?<![\w$])([\w$]+)\s*=>/g, (m, after) => ({ at: m.index, params: [[m.index, m.index + m[1].length]], body: bodyFrom(mask, after) }));
  return out;
}

/** The array or name that ends just before `end`. @returns {Range | null} */
function listBefore(mask, end) {
  let b = end;
  while (b > 0 && /\s/.test(mask[b - 1])) b--;
  if (mask[b - 1] !== "]") {
    const name = /(?:^|[^\w$.)\]])([\w$]+)$/.exec(mask.slice(Math.max(0, b - 80), b));
    return name ? [b - name[1].length, b] : null;
  }
  let depth = 0;
  for (let i = b - 1; i >= 0; i--) {
    tick();
    if (mask[i] === "]") depth++;
    else if (mask[i] === "[" && !--depth) return /[\w$)\]]\s*$/.test(mask.slice(Math.max(0, i - 3), i)) ? null : [i, b];
  }
  return null;
}

const product = (lists, join) => lists.reduce((acc, list) => acc.flatMap((a) => list.map((b) => join(a, b)).filter((v) => v.length <= MAX_PATH)).slice(0, MAX_CONTEXTS), [""]);

/** How the script can call fs: the names it is held under, and its functions imported by name. */
function fsNames(code) {
  const held = new Set(["fs", "fsp"]);
  const all = (re) => [...code.matchAll(new RegExp(re, "g"))];
  for (const m of all(`import\\s+(?:\\*\\s+as\\s+)?([\\w$]+)\\s*(?:,\\s*\\{[^{}]*\\}\\s*)?from\\s*${FS}`)) held.add(m[1]);
  for (const m of all(`(?<![\\w$])([\\w$]+)\\s*=\\s*(?:await\\s+import|require)\\(\\s*${FS}`)) held.add(m[1]);
  const named = new Set(all(`\\{([^{}]*)\\}\\s*(?:from\\s*|=\\s*(?:await\\s+import|require)\\(\\s*)${FS}`).flatMap((m) => m[1].split(",").map((n) => n.trim())));
  if (named.has("promises")) held.add("promises");
  return { held, named };
}

/** @typedef {{ at: number, end: number, value: Range | null, own: boolean, maybe: boolean }} Assignment `own`: declared here, so seen in its block only. `maybe`: a branch decides. */

/**
 * The files the script changes: `edit` when it also reads the file or appends to it, else `write`.
 * @param {string} code
 * @param {() => void} [tickOf] called as it works; throws to stop it
 * @returns {Array<{ file: string, how: "edit" | "write" }>}
 */
export function scriptWrites(code, tickOf = () => {}) {
  if (!/writeFile|appendFile|copyFile|createWriteStream|\bcp|rename/.test(code)) return [];
  tick = tickOf;
  const mask = maskOf(code);
  const { held, named } = fsNames(code);
  const calls = [...mask.matchAll(CALLS)].filter((m) => {
    if (!m[1]) return named.has(m[2]);
    return m[1] === ")" ? new RegExp(`(?:require|import)\\(\\s*${FS}\\s*\\)$`).test(code.slice(Math.max(0, m.index - 60), m.index + 1)) : held.has(m[1]);
  });
  if (!calls.some((m) => m[3] !== "readFile")) return [];

  const scopes = scopesOf(mask);
  const inside = (pos, [a, b]) => pos >= a && pos < b;
  const innermost = (pos, ranges) => {
    let best = null;
    for (const r of ranges) {
      tick();
      if (inside(pos, r.body) && (!best || r.body[1] - r.body[0] < best.body[1] - best.body[0])) best = r;
    }
    return best;
  };
  const near = new Map();
  /** The innermost scope around a place. @returns {Scope | null} */
  const around = (pos) => {
    if (!near.has(pos)) near.set(pos, innermost(pos, scopes));
    return near.get(pos);
  };
  const namesOf = (scope) => scope.params.flatMap((p) => mask.slice(...p).match(/[A-Za-z_$][\w$]*/g) ?? []);

  /** @type {Array<{ body: Range }>} what each `{}` holds */
  const blocks = [];
  const open = [];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === "{") open.push(i);
    else if (mask[i] === "}" && open.length) blocks.push({ body: [(open.pop() ?? 0) + 1, i] });
  }
  const heads = new Set([...mask.matchAll(/(?<![\w$])(?:if|while|for)\s*(?=\()/g)].map((m) => closeOf(mask, m.index + m[0].length)));

  /** @type {Map<string, Assignment[]>} */
  const assigned = new Map();
  const assign = (name, at, value) => {
    if (scopes.some((x) => x.params.some((p) => inside(at, p)))) return; // a default value
    let before = at - 1;
    while (before >= 0 && /\s/.test(mask[before])) before--;
    const lead = mask.slice(Math.max(0, at - 300), at);
    const maybe = heads.has(before) || /(?:(?<![\w$])else|&&|\|\||\?|:)\s*$/.test(lead);
    assigned.set(name, [...(assigned.get(name) ?? []), { at, end: value ? value[1] : at, value, own: /(?:^|[;{}()\n])\s*(?:export\s+)?(?:const|let)\s[^;\n]*$/.test(lead), maybe }]);
  };
  for (const m of mask.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:=(?![=>])|(?:[-+*/%&|^?]{1,2}=(?!=)|\+\+|--))/g)) {
    tick();
    const from = m.index + m[0].length;
    assign(m[1], m.index, /[\w$\s]=$/.test(m[0]) ? trim(mask, [from, endOfExpression(mask, from)]) : null);
  }
  for (const m of mask.matchAll(/(?<![\w$])(?:const|let|var)\s*(?=[[{])/g)) {
    const at = m.index + m[0].length;
    if (/^\s*=/.test(mask.slice(closeOf(mask, at) + 1, closeOf(mask, at) + 40))) for (const name of mask.slice(at, closeOf(mask, at)).match(/[A-Za-z_$][\w$]*/g) ?? []) assign(name, at, null);
  }

  /**
   * The value a name has at `pos` from the assignments in `scope`: undefined when none is seen from there, null when
   * it can't be told.
   */
  function valueIn(scope, name, pos) {
    const seen = (assigned.get(name) ?? []).filter((x) => {
      const block = innermost(x.at, blocks);
      return !x.own || !block || inside(pos, block.body);
    });
    const here = seen.filter((x) => around(x.at) === scope);
    // Set from a function inside this scope, at a time only the calls decide.
    const elsewhere = seen.some((x) => !x.own && around(x.at) !== scope && (!scope || inside(x.at, scope.body)));
    if (!here.length) return undefined;
    if (elsewhere) return null;
    const at = around(pos) === scope ? here.filter((x) => x.end <= pos).at(-1) : here.length === 1 ? here[0] : null;
    // Not set yet, so still what the caller passed: `f = "docs/" + f`.
    if (!at && scope && around(pos) === scope && namesOf(scope).includes(name)) return undefined;
    if (!at || at.maybe) return null;
    const block = innermost(at.at, blocks);
    return block && !inside(pos, block.body) ? null : at.value;
  }

  /** @typedef {Map<string, { range: Range, ctx: Ctx } | null>} Ctx names bound by the functions and loops around a place */

  /** Every string an expression can be, or [] when it can't be settled. @param {Range} range @param {Ctx} ctx @returns {string[]} */
  function valuesOf(range, ctx, depth = 0) {
    const [a, b] = trim(mask, range);
    tick();
    if (a >= b || b - a > MAX_PATH || depth > MAX_DEPTH) return [];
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
    const member = /^([\w$]+)\s*\.\s*([\w$]+)$/.exec(text);
    if (member) {
      const value = propertyOf(meaning(member[1], a, ctx), member[2]);
      return value ? valuesOf(value.range, value.ctx, depth + 1) : [];
    }
    const join = /^(?:path\s*\.\s*(?:posix\s*\.\s*)?)?(?:join|resolve)\s*(?=\()/.exec(text);
    if (join && closeOf(mask, a + join[0].length) === b - 1) {
      return joined(listIn(mask, a + join[0].length).map((p) => valuesOf(p, ctx, depth + 1)), (x, y) => (path.posix.isAbsolute(y) || !x ? y : path.posix.join(x, y)));
    }
    return [];
  }

  const joined = (lists, join) => (lists.some((l) => !l.length) ? [] : product(lists, join));
  const unescaped = (s) => s.replace(/\\(.)/gs, "$1");

  /** What a name stands for at a place: a range and the names around it, or null when unknown. @returns {{ range: Range, ctx: Ctx, entry?: boolean } | null} */
  function meaning(name, pos, ctx) {
    for (let scope = around(pos); ; scope = around(scope.at)) {
      tick();
      const range = valueIn(scope, name, pos);
      if (range !== undefined) return range && { range, ctx };
      if (!scope) return null;
      if (namesOf(scope).includes(name)) return ctx.get(name) ?? null;
    }
  }

  function nameValues(name, pos, ctx, depth) {
    const bound = meaning(name, pos, ctx);
    return bound && !bound.entry ? valuesOf(bound.range, bound.ctx, depth + 1) : [];
  }

  function templateValues(text, pos, ctx, depth) {
    const pieces = text.split(/\$\{([^{}]*)\}/);
    return joined(pieces.map((p, i) => (i % 2 === 0 ? [unescaped(p)] : /^\s*[\w$]+\s*$/.test(p) ? nameValues(p.trim(), pos, ctx, depth + 1) : [])), (x, y) => x + y);
  }

  /** The items of an array (or the entries of an object) an expression stands for, each with the names it was written under. */
  function itemsOf(range, ctx, depth = 0) {
    const [a, b] = trim(mask, range);
    tick();
    if (a >= b || depth > MAX_DEPTH) return [];
    const text = mask.slice(a, b);
    if (text[0] === "[" && closeOf(mask, a) === b - 1) return listIn(mask, a).filter(([x]) => mask[x] !== ".").map((r) => ({ range: r, ctx }));
    const entries = /^Object\s*\.\s*(entries|keys)\s*(?=\()/.exec(text);
    if (entries) return keysOf(trim(mask, [a + entries[0].length + 1, b - 1]), ctx, entries[1] === "entries", depth + 1);
    if (!/^[\w$]+$/.test(text)) return [];
    const bound = meaning(text, a, ctx);
    return bound ? itemsOf(bound.range, bound.ctx, depth + 1) : [];
  }

  /** An object's quoted keys; `entry` marks one that stands for `[key, value]`. */
  function keysOf(range, ctx, entry, depth) {
    let [a, b] = range;
    if (/^[\w$]+$/.test(mask.slice(a, b))) [a, b] = (depth <= MAX_DEPTH && meaning(mask.slice(a, b), a, ctx)?.range) || [a, a];
    if (mask[a] !== "{") return [];
    return listIn(mask, a).flatMap((p) => {
      const key = splitAt(mask, p, ":")[0];
      return "\"'`".includes(mask[key[0]]) ? [{ range: key, ctx, entry }] : [];
    });
  }

  /** What an object written out has under a name. */
  function propertyOf(item, name) {
    if (!item || item.entry || mask[item.range[0]] !== "{") return null;
    // Set somewhere in the script, on this object or another.
    if (new RegExp(`\\.\\s*${name.replace(/\$/g, "\\$")}\\s*(?:[-+*/|&?]{1,2})?=(?![=>])`).test(mask)) return null;
    const found = listIn(mask, item.range[0]).map((p) => splitAt(mask, p, ":")).filter(([key, value]) => value && mask.slice(...key) === name);
    return found.length === 1 ? { range: found[0][1], ctx: item.ctx } : null;
  }

  /** `pattern` (a name, `[a, b]` or `{ a, b }`) taking the value at `item`: the names it binds. */
  function bind(ctx, pattern, item) {
    const text = mask.slice(...pattern);
    for (const name of text.match(/[A-Za-z_$][\w$]*/g) ?? []) ctx.set(name, null);
    if (!item) return;
    if (text[0] === "[") {
      const values = item.entry ? [{ range: item.range, ctx: item.ctx }] : itemsOf(item.range, item.ctx);
      splitAt(mask, [pattern[0] + 1, pattern[1] - 1], ",").forEach((n, i) => ctx.set(mask.slice(...n), values[i] ?? null));
    } else if (text[0] === "{") {
      for (const n of splitAt(mask, [pattern[0] + 1, pattern[1] - 1], ",")) ctx.set(mask.slice(...n), propertyOf(item, mask.slice(...n)));
    } else if (!item.entry) ctx.set(/^[\w$]*/.exec(text)[0], item);
  }

  /** Every way control reaches a place: one per call of the function around it, and per item of the loop around it. */
  function contextsAt(pos, depth = 0) {
    tick();
    const scope = around(pos);
    if (!scope) return [new Map()];
    if (depth > MAX_DEPTH) return [];
    const out = [];
    const reach = (outer, values) => {
      const ctx = new Map(outer);
      scope.params.forEach((p, i) => bind(ctx, p, values[i]));
      out.push(ctx);
    };
    if (scope.name === undefined) {
      for (const outer of contextsAt(scope.at, depth + 1)) {
        if (!scope.items) reach(outer, []);
        else for (const item of itemsOf(scope.items, outer)) reach(outer, [item]);
        if (out.length > MAX_CONTEXTS) break;
      }
      return out.slice(0, MAX_CONTEXTS);
    }
    const call = new RegExp(`(?<![\\w$.])${scope.name.replace(/\$/g, "\\$")}\\s*\\(`, "g");
    for (const m of mask.matchAll(call)) {
      if (inside(m.index, scope.body) || /\bfunction\s*\*?\s+$/.test(mask.slice(Math.max(0, m.index - 20), m.index))) continue;
      const args = listIn(mask, m.index + m[0].length - 1);
      for (const outer of contextsAt(m.index, depth + 1)) reach([], args.map((range) => ({ range, ctx: outer })));
      if (out.length > MAX_CONTEXTS) break;
    }
    return out.slice(0, MAX_CONTEXTS);
  }

  const pathsAt = (open, index) => {
    const arg = listIn(mask, open)[index];
    return arg ? contextsAt(open).flatMap((ctx) => valuesOf(arg, ctx)) : [];
  };

  const bracket = (m) => m.index + m[0].length - 1;
  const read = new Set(calls.filter((m) => m[3] === "readFile").flatMap((m) => pathsAt(bracket(m), 0)));
  /** @type {Map<string, "edit" | "write">} */
  const out = new Map();
  for (const m of calls) {
    if (m[3] === "readFile") continue;
    for (const file of pathsAt(bracket(m), SECOND.has(m[3]) ? 1 : 0)) if (file) out.set(file, m[3] === "appendFile" || read.has(file) ? "edit" : "write");
  }
  // After a `chdir` the script's own folder is no longer the shell's.
  const moved = /\.\s*chdir\s*\(/.test(mask);
  return [...out].filter(([file]) => !moved || path.posix.isAbsolute(file)).map(([file, how]) => ({ file, how }));
}
