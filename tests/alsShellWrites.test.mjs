/**
 * Agents change files with scripts about as often as with the Edit tool (`node -e`, a heredoc run by node, `sed -i`,
 * a redirect). Rules on files saw only the Edit and Write tools, so those changes passed every one of them. A shell
 * call now carries the project files it changes: `edits` (changed in place) and `writes` (written whole). Only paths
 * the line itself settles: an enforced rule has no retry, so a guess here would block honest work.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { callFact } from "../lib/calls.mjs";

const changed = (command, opts) => {
  const { edits = [], writes = [] } = callFact("Bash", { command }, "/p", 0, opts);
  return { edits, writes };
};
const edits = (...files) => ({ edits: files, writes: [] });
const writes = (...files) => ({ edits: [], writes: files });
const NOTHING = edits();

describe("files a shell line changes", () => {
  it("sed -i, perl -i, redirects, tee, cp and mv", () => {
    assert.deepEqual(changed("sed -i 's/a/b/' docs/a.md docs/b.md"), edits("docs/a.md", "docs/b.md"));
    assert.deepEqual(changed("sed -i -e 's/a/b/' -e 's/c/d/' docs/a.md"), edits("docs/a.md"));
    assert.deepEqual(changed("sed -n 1,5p docs/a.md"), NOTHING);
    assert.deepEqual(changed("perl -pi -e 's/a/b/' docs/a.md"), edits("docs/a.md"));
    assert.deepEqual(changed("echo hi > docs/a.md && echo more >> docs/b.md"), { edits: ["docs/b.md"], writes: ["docs/a.md"] });
    assert.deepEqual(changed("npm test > /tmp/log 2>&1; ls 2>/dev/null"), NOTHING);
    assert.deepEqual(changed("echo hi | tee docs/a.md"), writes("docs/a.md"));
    assert.deepEqual(changed("cp /tmp/x.ts core/x.ts; mv a.ts lib/"), writes("core/x.ts", "lib/a.ts"));
  });

  it("follows cd, shell variables and a for loop", () => {
    assert.deepEqual(changed("cd docs && sed -i 's/a/b/' a.md"), edits("docs/a.md"));
    assert.deepEqual(changed("F=docs/a.md; sed -i 's/a/b/' \"$F\""), edits("docs/a.md"));
    assert.deepEqual(changed("F='docs/a.md docs/b.md'; sed -i 's/a/b/' $F"), edits("docs/a.md", "docs/b.md"));
    assert.deepEqual(changed("for f in a b; do sed -i 's/x/y/' docs/$f.md; done"), edits("docs/a.md", "docs/b.md"));
    assert.deepEqual(changed("for f in $(ls docs); do sed -i 's/x/y/' $f; done"), NOTHING);
  });

  it("starts from the folder the shell is in", () => {
    assert.deepEqual(changed("sed -i 's/a/b/' a.md", { cwd: "/p/docs" }), edits("docs/a.md"));
    assert.deepEqual(changed("sed -i 's/a/b/' a.md", { cwd: "/elsewhere" }), NOTHING);
  });

  it("a heredoc into a file writes that file, whatever the text says", () => {
    assert.deepEqual(changed("cat > docs/a.md <<'E'\nrun: sed -i s/a/b/ docs/b.md > docs/c.md\nE"), writes("docs/a.md"));
    assert.deepEqual(changed("cat > tests/a.test.ts <<'E'\nfs.writeFileSync('AGENTS.md', 'x');\nE"), writes("tests/a.test.ts"));
  });

  it("a test's > compares, and one never closed ends the line", () => {
    assert.deepEqual(changed("[[ $a > docs/b.md ]] && echo x > docs/a.md"), writes("docs/a.md"));
    assert.deepEqual(changed("until [[ $s == done* ; do sleep 1; done"), NOTHING);
  });

  it("quoted text is not a command", () => {
    assert.deepEqual(changed("git commit -m 'sed -i x > AGENTS.md'"), NOTHING);
    assert.deepEqual(changed("grep -n 'writeFileSync(\"AGENTS.md\")' -r lib"), NOTHING);
    assert.deepEqual(changed("ls # > AGENTS.md"), NOTHING);
  });
});

describe("files a node script changes", () => {
  const node = (code) => `node -e '${code}'`;
  it("a path written out, or held in a variable", () => {
    assert.deepEqual(changed(node(`fs.writeFileSync("docs/a.md", "x")`)), writes("docs/a.md"));
    assert.deepEqual(changed(node(`const f="docs/a.md";let s=fs.readFileSync(f,"utf8");fs.writeFileSync(f,s.replace("a","b"))`)), edits("docs/a.md"));
    assert.deepEqual(changed(node(`fs.appendFileSync("docs/a.md", "x")`)), edits("docs/a.md"));
  });
  it("a path joined from known parts", () => {
    assert.deepEqual(changed(node(`const d="docs/"; fs.appendFileSync(d+"a.md", "x")`)), edits("docs/a.md"));
    assert.deepEqual(changed(node(`fs.writeFileSync(path.join("docs", "a.md"), "x")`)), writes("docs/a.md"));
    assert.deepEqual(changed(node("const d=\"docs\"; fs.writeFileSync(`${d}/a.md`, \"x\")")), writes("docs/a.md"));
  });
  it("a helper called for each file, the usual shape", () => {
    const script = `cat > /tmp/e.mjs <<'E'
import fs from 'node:fs';
const ed = (f, a, b) => { const s = fs.readFileSync(f, 'utf8'); if (s.split(a).length !== 2) throw new Error(f); fs.writeFileSync(f, s.replace(a, () => b)); };
ed('docs/a.md', 'x', 'fs.writeFileSync("no.md")');
ed("docs/b.md", /['"]/, "y");
E
node /tmp/e.mjs`;
    assert.deepEqual(changed(script), edits("docs/a.md", "docs/b.md"));
    assert.deepEqual(changed(node(`function put(name, text) { fs.writeFileSync("docs/" + name, text); } put("a.md", "x");`)), writes("docs/a.md"));
  });

  it("a loop over a list", () => {
    assert.deepEqual(changed(node(`for (const f of ["docs/a.md","docs/b.md"]) fs.writeFileSync(f, fs.readFileSync(f,"utf8")+"x")`)), edits("docs/a.md", "docs/b.md"));
    assert.deepEqual(changed(node(`for (const [f, a] of [["docs/a.md","x"],["docs/b.md","y"]]) fs.writeFileSync(f, a)`)), writes("docs/a.md", "docs/b.md"));
    assert.deepEqual(changed(node(`const list=["docs/a.md"]; list.forEach((f) => { fs.writeFileSync(f, "x") })`)), writes("docs/a.md"));
  });

  it("gives up on a script that takes too long to follow", () => {
    const grow = Array.from({ length: 12 }, (_, i) => `p = p + q + "${i}"; q = q + p;`).join("");
    const start = performance.now();
    changed(node(`let p = "a", q = "b"; ${grow} fs.writeFileSync(p, "x")`));
    assert.ok(performance.now() - start < 1000);
  });

  it("a script on stdin; a script file written by the same call, only when it runs", () => {
    assert.deepEqual(changed(`node - <<'E'\nfs.writeFileSync("docs/a.md","x")\nE`), writes("docs/a.md"));
    assert.deepEqual(changed(`cat > /tmp/e.mjs <<'E'\nfs.writeFileSync("docs/a.md","x")\nE`), NOTHING);
    assert.deepEqual(changed(`cat > /tmp/e.ts <<'E'\nfs.writeFileSync("docs/a.md","x")\nE\nnpx -y tsx /tmp/e.ts`), writes("docs/a.md"));
  });

  it("a path it cannot settle is left out", () => {
    assert.deepEqual(changed(node(`fs.writeFileSync(process.argv[1], "docs/a.md")`)), NOTHING);
    assert.deepEqual(changed(node(`for (const f of fs.readdirSync("docs")) fs.writeFileSync(f, "x")`)), NOTHING);
    assert.deepEqual(changed(node(`// fs.writeFileSync("docs/a.md")`)), NOTHING);
  });

  it("opens a script an earlier call left outside the project; the project's own scripts are its tools", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "als-script-"));
    const file = path.join(dir, "e.mjs");
    fs.writeFileSync(file, `fs.writeFileSync("docs/a.md", "x")`);
    assert.deepEqual(changed(`node ${file}`, { openScripts: true }), writes("docs/a.md"));
    assert.deepEqual(changed(`node ${file}`), NOTHING);
    assert.equal(callFact("Bash", { command: `node ${file}` }, dir, 0, { openScripts: true }).writes, undefined);
  });
});
