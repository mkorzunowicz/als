// server/checkDigest.mjs
//
// One line about how a check went, derived from what it printed.
//
// WHY THIS EXISTS
// The Checks row is a 120px box above the commit button on a phone. It showed
// the raw tail of the command's output, which is the right thing for a runner
// that ends with a summary and useless for one that does not. `tsc` prints
// errors and nothing else: a 27-error run across six files rendered as three
// visible lines of the first file's complaints, with no way to tell whether
// that was the whole story. "How bad, and where" was answerable from the
// output all along and simply never answered.
//
// THE TWO RULES
//
//   Where the runner summarised itself, use ITS words. jest, eslint and node's
//   test runner all end with a count. Re-deriving one from their body text
//   would be a second implementation of something already correct, and the two
//   would disagree the first time a runner changed its format — with this one
//   sounding equally confident.
//
//   Never invent certainty. What arrives here is a TAIL, clipped to 8000 chars
//   by exec.mjs, so a parsed count can be an undercount. When the clip marker
//   is present the digest says "at least", because a bare "27 errors" over a
//   truncated stream is a number someone will act on.
//
// It returns null rather than guessing. A check that printed a single line of
// prose ("could not run: spawn sh ENOENT") has no digest, and the panel shows
// that line as-is — which is already the whole answer.
//
// KNOWN LIMIT, worth knowing before trusting a figure: for a check that runs
// TWO runners (`npm test` here is `jest && npm run test:server`), the digest
// describes whichever summary survives in the tail — in practice the last one.
// `1214 passed, 0 failed` over a command that also ran 600-odd jest tests is
// true about node's runner and silent about jest's. Summing them would be
// inventing a number neither runner reported, and picking the first would be
// as arbitrary; a check that wants one figure should be one command.

/** The phone, not the terminal: five rows is what fits without scrolling. */
const MAX_GROUPS = 5;

/** exec.mjs's own marker. Its presence means the counts below are a floor. */
const CLIP_MARKER = /earlier characters dropped/;

/**
 * @typedef {object} DigestGroup
 * @property {string} label          a file, a suite or a rule
 * @property {number} count
 * @property {string} [detail]       e.g. the dominant error code in that file
 */

/**
 * @typedef {object} CheckDigest
 * @property {string} headline       one line, fit for a label
 * @property {DigestGroup[]} groups  worst first, capped at MAX_GROUPS
 * @property {number} more           groups not shown — never silently dropped
 * @property {number} failed         what the runner counted as failing (tests,
 *   errors, new failures); 0 on a clean run
 * @property {number|null} passed    what it counted as passing, or null when
 *   it never says (tsc, eslint, green)
 */

/** A count named in a summary line ("3 failed", "120 passed"), or 0. */
const countIn = (line, word) => Number(new RegExp(`(\\d+)\\s+${word}`).exec(line)?.[1] ?? 0);

/** Descending by count, then by label so equal counts order predictably. */
function ranked(counts) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function bump(map, key, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

/** Cap the list, and say how much was left off. */
function capped(groups) {
  return { groups: groups.slice(0, MAX_GROUPS), more: Math.max(0, groups.length - MAX_GROUPS) };
}

/**
 * jest and vitest both end with a line beginning `Tests:`. The LAST one, since
 * a watch-mode-ish or multi-project run prints several and only the last is
 * about the whole run.
 */
function fromJest(text) {
  const lines = text.split("\n").filter((l) => /^\s*Tests:?\s+\S/.test(l));
  if (!lines.length) return null;
  const headline = lines[lines.length - 1].replace(/^\s*Tests:?\s+/, "").trim();
  if (!headline) return null;

  // Failing SUITES, not failing tests: jest names the suite on its FAIL lines
  // and the test only inside the body, and the suite is the unit someone opens.
  const failing = new Map();
  for (const match of text.matchAll(/^\s*FAIL\s+(\S+)/gm)) bump(failing, match[1]);
  return {
    headline,
    failed: countIn(headline, "failed"),
    passed: countIn(headline, "passed"),
    ...capped(ranked(failing).map(([label, count]) => ({ label, count }))),
  };
}

/**
 * node --test speaks TAP. `# pass`/`# fail` are the run's totals; the `not ok`
 * lines name what failed, at every nesting depth — which is why the leading
 * whitespace is allowed and the suite-level duplicates are tolerated: a parent
 * suite reported as failing alongside its failing child is more informative
 * than either alone, and deduping would have to guess which is which.
 */
function fromTap(text) {
  const pass = text.match(/^#\s*pass\s+(\d+)\s*$/m);
  const fail = text.match(/^#\s*fail\s+(\d+)\s*$/m);
  if (!pass || !fail) return null;

  const failing = new Map();
  for (const match of text.matchAll(/^\s*not ok \d+ - (.+?)\s*$/gm)) bump(failing, match[1]);
  return {
    headline: `${pass[1]} passed, ${fail[1]} failed`,
    failed: Number(fail[1]),
    passed: Number(pass[1]),
    ...capped(ranked(failing).map(([label, count]) => ({ label, count }))),
  };
}

/**
 * eslint's stylish reporter: a totals line, and messages whose last column is
 * the rule. Grouped by RULE rather than by file, because a lint backlog is
 * worked down one rule at a time — and because a rule name is a thing you can
 * look up, where "17 problems in 9 files" is only a mood.
 */
function fromEslint(text) {
  const totals = text.match(/(\d+)\s+errors?,\s+(\d+)\s+warnings?/);
  if (!totals) return null;

  const errors = new Map();
  const warnings = new Map();
  for (const match of text.matchAll(/^\s+\d+:\d+\s+(error|warning)\s+.*?\s{2,}(\S+)\s*$/gm)) {
    bump(match[1] === "error" ? errors : warnings, match[2]);
  }

  // Errors alone while there are any. Counting both put the biggest WARNING
  // group at the top of a run that failed on four errors — which points the
  // reader at the wrong rule while looking like a summary of the failure.
  // Warnings still get listed when they are all there is, because then they
  // are the only information in the output.
  const rules = errors.size ? errors : warnings;
  return {
    headline: `${totals[1]} errors, ${totals[2]} warnings`,
    failed: Number(totals[1]),
    passed: null,
    ...capped(ranked(rules).map(([label, count]) => ({ label, count }))),
  };
}

/**
 * `tsc`, which says nothing about itself.
 *
 * Only column 0 counts. tsc elaborates an error by printing INDENTED follow-up
 * lines in the same shape ("  Property 'reason' does not exist on type …"),
 * and counting those doubles every union-narrowing failure — the exact error
 * this repo has eight of, so the first version of this read 35 where tsc
 * reported 27.
 */
function fromTsc(text) {
  const perFile = new Map();
  const perCode = new Map();
  const codesByFile = new Map();
  let total = 0;

  for (const match of text.matchAll(/^(\S[^(\n]*)\((\d+),(\d+)\): error (TS\d+):/gm)) {
    const [, file, , , code] = match;
    total += 1;
    bump(perFile, file, 1);
    bump(perCode, code, 1);
    if (!codesByFile.has(file)) codesByFile.set(file, new Map());
    bump(codesByFile.get(file), code, 1);
  }
  if (!total) return null;

  const files = ranked(perFile);
  const [topCode, topCodeCount] = ranked(perCode)[0];
  const atLeast = CLIP_MARKER.test(text) ? "at least " : "";
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return {
    headline:
      `${atLeast}${plural(total, "error")} in ${plural(files.length, "file")}` +
      // Only when it is actually dominant. "1× TS2339" out of one error is
      // noise, and a flat spread across codes is itself worth not claiming.
      (topCodeCount > 1 ? ` · ${topCodeCount}× ${topCode}` : ""),
    failed: total,
    passed: null,
    ...capped(
      files.map(([label, count]) => {
        const codes = ranked(codesByFile.get(label));
        return {
          label,
          count,
          detail: codes.map(([code, n]) => (n > 1 ? `${code} ×${n}` : code)).slice(0, 2).join(", "),
        };
      }),
    ),
  };
}

/**
 * `scripts/green.mjs` ends with `green: ok|FAIL, A new, K known, F fixed`,
 * preceded by `  NEW    <key>` lines when failing. Matched before `fromTsc` so
 * a failing `green` output carrying tsc errors is summarised by its delta.
 */
function fromGreen(text) {
  const matches = [
    ...text.matchAll(/^green:\s+(ok|FAIL),\s+(\d+)\s+new,\s+(\d+)\s+known,\s+(\d+)\s+fixed\s*$/gm),
  ];
  if (!matches.length) return null;
  const [, , added, known, fixed] = matches[matches.length - 1];
  const headline =
    `${added} new, ${known} known` + (Number(fixed) > 0 ? `, ${fixed} fixed` : "");
  const failing = new Map();
  for (const match of text.matchAll(/^\s*NEW\s+(.+?)\s*$/gm)) bump(failing, match[1]);
  return {
    headline,
    failed: Number(added),
    passed: null,
    ...capped(ranked(failing).map(([label, count]) => ({ label, count }))),
  };
}

/**
 * The best one-line account of this output, or null if there isn't one.
 *
 * Order is load-bearing: a runner's own summary beats anything parsed out of
 * its body. ts-jest prints TS codes inside a failing suite, and reporting "2
 * errors in 1 file" over jest's "1 failed, 2 total" would contradict the
 * authority on how a jest run went.
 *
 * @param {string} output
 * @returns {CheckDigest|null}
 */
export function digestOutput(output) {
  const text = String(output ?? "");
  if (!text.trim()) return null;
  return (
    fromGreen(text) ??
    fromJest(text) ??
    fromTap(text) ??
    fromEslint(text) ??
    fromTsc(text) ??
    null
  );
}
