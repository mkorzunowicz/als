/**
 * Agents change files with scripts about as often as with the Edit tool (`node -e`, a heredoc run by node, `sed -i`,
 * a redirect). Rules on files saw only the Edit and Write tools, so those changes passed every one of them. A shell
 * call now carries the project files it changes: `edits` (changed in place) and `writes` (written whole). Only paths
 * the line itself settles: an enforced rule has no retry, so a guess here would block honest work.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { callFact, changesFact, followShell } from "../lib/calls.mjs";

const changed = (command, opts) => {
  const { edits = [], writes = [] } = callFact("Bash", { command }, "/p", 0, opts);
  return { edits, writes };
};
const edits = (...files) => ({ edits: files, writes: [] });
const writes = (...files) => ({ edits: [], writes: files });
const NOTHING = edits();
const sorted = ({ edits, writes }) => ({ edits: edits.toSorted(), writes: writes.toSorted() });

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

/** Found by trying to break it: each named a file the line does not change, which an enforced rule would refuse. */
describe("never names a file the line leaves alone", () => {
  const node = (code) => `node - <<'E'\n${code}\nE`;
  const W = "fs.writeFileSync(f, 1)";
  const nothing = {
    "a test after a keyword": "if [[ $a > a.md ]]; then :; fi; while ! [[ $a > b.md ]]; do :; done",
    "a bracket in a commit message's heredoc": "git commit -m \"$(cat <<'EOF'\n1) say \"old -> a.md now\"\nEOF\n)\"",
    "a shell variable read, unset or added to": "X=a.md; read X; echo > $X; Y=a.md; unset Y; echo > $Y; Z=a; Z+=b; echo > $Z",
    "a variable set in a subshell or for one command": "(X=a.md); echo > $X; Y=b.md true; echo > $Y",
    "a variable a branch may have changed": "X=/tmp/a; if true; then X=a.md; fi; echo > $X; Y=/tmp/a; test -f q && Y=b.md; echo > $Y",
    "a function nobody calls": "f() { sed -i s/a/b/ a.md; }; function g { echo > b.md; }",
    "a check of a script's syntax": "bash -n <<'E'\necho > a.md\nE\nnode --check - <<'E'\nfs.writeFileSync('a.md', 1)\nE",
    "input to a script": "bash /nowhere/run.sh <<'E'\necho > a.md\nE\nnode /nowhere/x.js -e 'fs.writeFileSync(\"a.md\", 1)'",
    "an unknown target": "cp a b \"$OUT\"; echo x >&12; sed -i s/a/b/ x{1..3}.md",
    "a name shadowed in a script": node(`const f = "a.md"; { const f = "/tmp/b"; ${W} } items.forEach(function (f) { ${W} }); q.on("x", f => { ${W} }); try {} catch (f) { ${W} } const o = { m(f) { ${W} } }; for (f of q()) ${W};`),
    "a name taken from an object": node(`const f = "a.md"; function g() { const { f } = q; ${W} } g();`),
    "a name added to": node(`let f = "a"; f += ".md"; ${W}`),
    "a name a branch may have changed": node(`let f = "/tmp/a"; if (q) f = "a.md"; ${W}; let g = "/tmp/a"; if (q) { g = "b.md"; } fs.writeFileSync(g, 1)`),
    "a parameter given a new value": node(`function g(f) { f = "/tmp/" + f; ${W} } g("a.md")`),
    "a method of something else": node(`git.rename("a.md", "b.md"); sandbox.writeFile("a.md", 1); function writeFile(x) {} writeFile("a.md");`),
    "a regex after a condition": node("if (a) /[`]/.test(q); const s = `fs.writeFileSync('a.md', 1)`"),
  };
  for (const [what, command] of Object.entries(nothing)) it(what, () => assert.deepEqual(changed(command), NOTHING));

  it("a folder change that does not last", () => {
    assert.deepEqual(changed("cd docs | cat; echo > z.md"), writes("z.md"));
    assert.deepEqual(changed("cd docs & echo > z.md"), writes("z.md"));
    assert.deepEqual(changed("f() { cd docs; }; echo > z.md"), writes("z.md"));
    assert.deepEqual(changed("(cd docs; echo > a.md); echo > z.md"), writes("docs/a.md", "z.md"));
    assert.deepEqual(changed("pushd /tmp; echo > z.md; popd; echo > z.md"), NOTHING);
    assert.deepEqual(changed("builtin cd docs; echo > z.md"), writes("docs/z.md"));
  });
});

describe("the last value counts", () => {
  const node = (code) => `node - <<'E'\n${code}\nE`;
  it("one name for one file after another", () => {
    assert.deepEqual(changed(node(`let f = "a.md"; fs.writeFileSync(f, 1); f = "b.md"; fs.writeFileSync(f, 1);`)), writes("a.md", "b.md"));
    assert.deepEqual(changed(node(`let f = "/tmp/a"; f = "b.md"; fs.writeFileSync(f, 1);`)), writes("b.md"));
    assert.deepEqual(changed("X=/tmp/a; X=b.md; echo > $X"), writes("b.md"));
  });
  it("a shell function that is called, a target folder, options after --, and fs under another name", () => {
    assert.deepEqual(changed("f() { sed -i s/a/b/ a.md; }; f"), edits("a.md"));
    assert.deepEqual(changed("cp -t docs a.md; cp x/b.md ."), writes("docs/a.md", "b.md"));
    assert.deepEqual(changed("sed -i -es/a/b/ a.md; sed -i s/a/b/ -- b.md; sudo sed -i s/a/b/ c.md"), edits("a.md", "b.md", "c.md"));
    assert.deepEqual(changed(node(`import disk from "node:fs"; import { writeFileSync } from "node:fs"; disk.writeFileSync("a.md", 1); writeFileSync("b.md", 1);`)), writes("a.md", "b.md"));
  });
});

describe("a hook must answer quickly, and always", () => {
  const long = {
    "a value that doubles": `X=a; ${"X=$X$X; ".repeat(40)} echo > $X`,
    "many calls": `node - <<'E'\n${'function g(){f="a";fs.writeFileSync(f,1)};g();'.repeat(200)}\nE`,
    "loops in loops": `node - <<'E'\nconst l=[${'"a",'.repeat(300)}];${"abcdefgh".split("").map((v) => `for(const ${v} of l)`).join("")}fs.writeFileSync(a+b+c+d+e+f+g+h,1)\nE`,
    "one long word": `node - <<'E'\nfs.writeFileSync("a",1);${"x".repeat(100_000)}\nE`,
    "open brackets": `node - <<'E'\nfs.writeFileSync("a",1);${"f=(".repeat(20_000)}\nE`,
    "open templates": `node - <<'E'\nfs.writeFileSync("a",1);${"`${".repeat(50_000)}\nE`,
    "a long path": `echo > ${"a/".repeat(20_000)}b`,
    "a comment in a function's head": `node - <<'E'\nfs.writeFileSync("a", 1); function /*${"x".repeat(50_000)}*/ (a) {}\nE`,
    "very many bangs": `${"! ".repeat(50_000)}>a`,
    "a long variable used very often": `X=${"a".repeat(990)}; node - <<E\nfs.writeFileSync(1);${"$X".repeat(100_000)}\nE`,
    "nested groups": "{ ( if ".repeat(10_000),
    "very many names": Array.from({ length: 8000 }, (_, i) => `v${i}=1 && x`).join("; "),
    "open quotes and substitutions": "$(\"".repeat(20_000),
    "comments in an expression": `node - <<'E'\nfs.writeFileSync("a" +\n${"// more\n".repeat(10_000)}"b",1)\nE`,
  };
  for (const [what, command] of Object.entries(long)) {
    it(what, () => {
      const start = performance.now();
      changed(command);
      const took = performance.now() - start;
      assert.ok(took < 600, `took ${took | 0} ms`);
    });
  }
});

describe("shellWrites: groups, loops and chains", () => {
  const cases = {
    "a loop variable used twice": ["for s in a b; do t=$s.x; echo > $s/$t; done", writes("a/a.x", "b/b.x")],
    "a loop inside a loop on one line": ["for d in x y; do for f in a b; do sed -i s/1/2/ $d/$f.md; done; done", edits("x/a.md", "x/b.md", "y/a.md", "y/b.md")],
    "a copy per item": ["for f in a b; do cp /tmp/$f.md docs/$f.md; mv $f.js $f.ts; done", writes("docs/a.md", "a.ts", "docs/b.md", "b.ts")],
    "a script per item": ["for f in a b; do node -e \"require('fs').writeFileSync('$f.md', 1)\"; done", writes("a.md", "b.md")],
    "a cd inside a condition": ["if [ -d docs ]; then cd docs; fi; echo > a.md", NOTHING],
    "a cd after a test": ["[ -d docs ] && cd docs; echo > a.md", NOTHING],
    "a cd in the same chain as a test": ["[ -d docs ] && cd docs && echo > a.md", writes("docs/a.md")],
    "one cd or the other": ["cd docs || cd lib; echo > a.md", NOTHING],
    "a cd or give up": ["cd docs || exit 1; echo > a.md", writes("docs/a.md")],
    "a cd in a piped group or loop": ["ls | while read f; do cd docs; done; { cd docs; ls; } | cat; echo > a.md", writes("a.md")],
    "a loop that reuses a name": ["f=a.md; for d in x; do for f in /tmp/1; do echo > $f; done; done", NOTHING],
    "a nested if": ["X=/tmp/a; if p; then if q; then :; fi; X=a.md; fi; echo > $X", NOTHING],
    "a group after a test": ["X=/tmp/a; [ q ] && { echo hi; X=b.md; }; echo > $X; Y=/tmp/a; [ q ] && export Y=b.md; echo > $Y", NOTHING],
    "a local name": ["F=/tmp/x; f() { local F=a.md; cat $F; }; f; echo > $F", NOTHING],
    "the other branch": ["F=/tmp/x; if q; then F=a.md; else echo > $F; fi; case $q in a) G=a.md;; b) echo > $G;; esac", NOTHING],
    "each branch": ["case $q in a|b) echo > a.md;; *) echo > b.md;; esac > c.md", writes("a.md", "b.md", "c.md")],
    "functions never called": ["f() ( echo > a.md ); function g\n{\n echo > a.md\n}\nh() { if q; then { echo; }; fi; echo > a.md; }; ls", NOTHING],
    "a function called": ["f() { if q; then { echo; }; fi; echo > a.md; }; f", writes("a.md")],
    "an array of words": ['cmd=(cp /tmp/x a.md); echo "${cmd[@]}"', NOTHING],
    "the home folder in a variable": ["OUT=~/notes; echo > $OUT/a.md; export P=~/a.md; echo > $P", NOTHING],
    "a script that moves": [`node -e "process.chdir('/tmp/x'); require('fs').writeFileSync('a.md', 1)"`, NOTHING],
    "a heredoc the shell fills in": ["N=a; node - <<E\nrequire('fs').writeFileSync('docs/$N.md', '$(date)'); require('fs').writeFileSync('$Q.md', 1)\nE", writes("docs/a.md")],
    "a comment in a substitution": ["X=$(\n# don't\nls)\ngit commit -m 'a) b > c.md'", NOTHING],
    "a property given a new value": [`node -e "const o = { p: 'a.md' }; o.p = '/tmp/x'; fs.writeFileSync(o.p, 1)"`, NOTHING],
    "nothing past an exit": ["f() { return; echo > a.md; }; f; echo > b.md; exit 0; echo > a.md", writes("b.md")],
    "a function's arguments": ['f() { local p=$2; sed -i s/a/b/ "$1" $p; }; f a.md b.md; f c.md; echo > "$1"', edits("a.md", "b.md", "c.md")],
    "a copy into a folder the line made": ["mkdir -p docs/new && cp /tmp/a.md docs/new", writes("docs/new/a.md")],
    "a script on /dev/stdin": ["node /dev/stdin <<'E'\nrequire('fs').writeFileSync('a.md', 1)\nE", writes("a.md")],
  };
  for (const [what, [command, want]] of Object.entries(cases)) it(what, () => assert.deepEqual(sorted(changed(command)), sorted(want)));

  it("a list of objects, an object's entries, and a parameter built on itself", () => {
    const js = `const fs = require("fs"); for (const e of [{ file: "a.md" }, { file: "b.md" }]) fs.writeFileSync(e.file, 1);
      const all = { "c.md": [["x", "y"]] }; for (const [f, pairs] of Object.entries(all)) { let s = fs.readFileSync(f); fs.writeFileSync(f, s); }
      function put(f) { f = "docs/" + f; fs.writeFileSync(f, 1); } put("d.md");`;
    assert.deepEqual(sorted(changed(`node - <<'E'\n${js}\nE`)), { edits: ["c.md"], writes: ["a.md", "b.md", "docs/d.md"] });
  });
});

describe("changesFact: the file system around a line", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "als-changes-"));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const project = path.join(tmp, "p");
  fs.mkdirSync(path.join(project, "docs"), { recursive: true });
  const fact = (command) => changesFact(command, project, { cwd: project, openScripts: true });

  it("a copy into a folder names the file in it", () => assert.deepEqual(fact("cp /tmp/a.md docs"), { writes: ["docs/a.md"] }));
  it("reads a script the line did not touch, and not one it wrote over", () => {
    const script = path.join(tmp, "e.mjs");
    fs.writeFileSync(script, "fs.writeFileSync('a.md', 1)");
    assert.deepEqual(fact(`node ${script}`), { writes: ["a.md"] });
    assert.deepEqual(fact(`echo x > ${script}; node ${script}`), {});
  });
  it("leaves pipes and devices alone", { timeout: 5000 }, () => {
    execFileSync("mkfifo", [path.join(tmp, "pipe")]);
    assert.deepEqual(fact(`bash ${tmp}/pipe; bash /dev/zero; node /dev/stdin`), {});
  });
  it("answers quickly about very many files", () => {
    const start = performance.now();
    fact(`for a in ${Array.from({ length: 50 }, (_, i) => `d${i}`).join(" ")}; do sed -i s/a/b/ ${Array.from({ length: 3000 }, (_, i) => `$a/f${i}`).join(" ")}; done`);
    assert.ok(performance.now() - start < 600);
  });
});

describe("followShell", () => {
  it("keeps a cd for the next call, but not one that failed or left the project", () => {
    const shell = followShell("/p");
    assert.deepEqual(shell.changes("cd docs && ls"), {});
    assert.deepEqual(shell.changes("echo > a.md"), { writes: ["docs/a.md"] });
    shell.changes("cd deeper && false");
    shell.failed();
    assert.deepEqual(shell.changes("echo > a.md"), { writes: ["docs/a.md"] });
    shell.changes("cd /tmp/x");
    assert.deepEqual(shell.changes("echo > a.md"), { writes: ["a.md"] });
    shell.changes("cd $(somewhere)");
    assert.deepEqual(shell.changes("echo > a.md; cd /p/docs; echo > b.md"), { writes: ["docs/b.md"] });
  });
});
