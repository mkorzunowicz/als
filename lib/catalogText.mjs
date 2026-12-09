// lib/catalogText.mjs
//
// Edits to a rule catalog made on its text, so a hand-written layout survives:
// a proposal adds its own lines, a vote one line, an acceptance changes the
// status line. Rewriting the file with JSON.stringify would reformat every
// compact line and bury a one-line vote in a diff of hundreds.
//
// Each edit is checked by parsing the result, so a layout this cannot follow
// fails loudly instead of writing a broken catalog.

/** Compact JSON with a space after each colon and comma, the way catalogs are written by hand. */
function compact(v) {
  if (Array.isArray(v)) return `[${v.map(compact).join(", ")}]`;
  if (v && typeof v === "object") {
    const parts = Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${compact(x)}`);
    return parts.length ? `{ ${parts.join(", ")} }` : "{}";
  }
  return JSON.stringify(v);
}

/** Index just past the value that starts at `i` (an object, array or string). */
function skipValue(text, i) {
  const open = text[i];
  if (open === '"') {
    for (let j = i + 1; j < text.length; j++) {
      if (text[j] === "\\") j++;
      else if (text[j] === '"') return j + 1;
    }
    throw new Error("catalog: unterminated string");
  }
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '"') j = skipValue(text, j) - 1;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  throw new Error("catalog: unbalanced brackets");
}

/** Where the array under `"key": [` opens and closes, searched from `from` to `to`. */
function arraySpan(text, key, from = 0, to = text.length) {
  const m = new RegExp(`"${key}"\\s*:\\s*\\[`, "g");
  m.lastIndex = from;
  const hit = m.exec(text);
  if (!hit || hit.index >= to) return null;
  const open = hit.index + hit[0].length - 1;
  return { open, close: skipValue(text, open) - 1 };
}

/** The start and end of each element of the array whose `[` is at `open`. */
function elements(text, open, close) {
  const out = [];
  for (let i = open + 1; i < close; i++) {
    if (text[i] === "{" || text[i] === "[" || text[i] === '"') {
      const end = skipValue(text, i);
      out.push({ start: i, end });
      i = end - 1;
    }
  }
  return out;
}

const indentAt = (text, i) => /[ \t]*$/.exec(text.slice(text.lastIndexOf("\n", i - 1) + 1, i))[0];

/** Insert `item` (already laid out) as the array's last element. */
function append(text, span, itemFor) {
  const items = elements(text, span.open, span.close);
  const last = items.at(-1);
  const base = last ? indentAt(text, last.start) : `${indentAt(text, span.open)}  `;
  const item = itemFor(base);
  // An array written on one line stays on one line.
  const lineStart = text.lastIndexOf("\n", last?.start ?? 0) + 1;
  if (last && text.slice(lineStart, last.start).trim()) return `${text.slice(0, last.end)}, ${item}${text.slice(last.end)}`;
  if (!last) return `${text.slice(0, span.open + 1)}\n${base}${item}\n${indentAt(text, span.open)}${text.slice(span.close)}`;
  return `${text.slice(0, last.end)},\n${base}${item}${text.slice(last.end)}`;
}

function checked(text) {
  JSON.parse(text);
  return text;
}

/** A rule laid out one key per line, the way people write the longer ones. */
function ruleLines(rule, indent) {
  const inner = `${indent}  `;
  return `{\n${Object.entries(rule).map(([k, v]) => `${inner}${compact(k)}: ${Array.isArray(v) && v.length && typeof v[0] === "object" ? `[\n${v.map((x) => `${inner}  ${compact(x)}`).join(",\n")}\n${inner}]` : compact(v)}`).join(",\n")}\n${indent}}`;
}

export function addSituation(text, situation) {
  return checked(append(text, arraySpan(text, "situations"), () => compact(situation)));
}

export function addRule(text, rule) {
  return checked(append(text, arraySpan(text, "rules"), (indent) => ruleLines(rule, indent)));
}

/** The span of the rule with this id. */
function ruleSpan(text, id) {
  const rules = arraySpan(text, "rules");
  for (const el of elements(text, rules.open, rules.close)) {
    if (JSON.parse(text.slice(el.start, el.end)).id === id) return el;
  }
  throw new Error(`no rule ${id}`);
}

/** One more vote, on a line of its own. */
export function addVote(text, id, vote) {
  const rule = ruleSpan(text, id);
  const votes = arraySpan(text, "votes", rule.start, rule.end);
  if (votes) return checked(append(text, votes, () => compact(vote)));
  // No votes yet: a `votes` key after the rule's last one.
  const items = /[^\s]\s*}$/.exec(text.slice(rule.start, rule.end));
  const lastValueEnd = rule.start + items.index + 1;
  const indent = `${indentAt(text, rule.start)}  `;
  return checked(`${text.slice(0, lastValueEnd)},\n${indent}"votes": [\n${indent}  ${compact(vote)}\n${indent}]${text.slice(lastValueEnd)}`);
}

/** A new status on the rule's own status line; `extra` keys join that line. */
export function setStatus(text, id, status, given = {}) {
  const extra = { ...given };
  const rule = ruleSpan(text, id);
  let body = text.slice(rule.start, rule.end);
  for (const [k, v] of Object.entries(extra)) {
    const existing = new RegExp(`"${k}"\\s*:\\s*[^,}\\n]+`);
    if (existing.test(body)) {
      body = body.replace(existing, `${compact(k)}: ${compact(v)}`);
      delete extra[k];
    }
  }
  const tail = Object.entries(extra).map(([k, v]) => `, ${compact(k)}: ${compact(v)}`).join("");
  body = body.replace(/"status"\s*:\s*"[^"]*"/, `"status": ${compact(status)}${tail}`);
  return checked(text.slice(0, rule.start) + body + text.slice(rule.end));
}
