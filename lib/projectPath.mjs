// lib/projectPath.mjs
//
// The one place that turns a path in any checkout into the project's own path.
// Chats work in git worktrees, and a project can hold a second repo with
// worktrees of its own; an edit in any of them is an edit to the same project
// file. Git's own pointer says where a live worktree belongs: its `.git` is a
// file naming the main repo's `.git/worktrees/<name>`.

import fs from "node:fs";
import path from "node:path";

/** What each directory's `.git` says, kept for a moment: one transcript names the same few directories thousands of times. */
const KEEP_MS = 1000;
let seen = new Map();
let seenAt = 0;

/** The main checkout that `dir`, a linked worktree's root, belongs to; null for any other directory. */
function worktreeOf(dir) {
  if (Date.now() - seenAt > KEEP_MS) {
    seen = new Map();
    seenAt = Date.now();
  }
  if (!seen.has(dir)) seen.set(dir, readPointer(dir));
  return seen.get(dir);
}

function readPointer(dir) {
  const dotGit = path.join(dir, ".git");
  try {
    if (!fs.statSync(dotGit, { throwIfNoEntry: false })?.isFile()) return null;
    const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, "utf8"))?.[1];
    if (!pointer) return null;
    // <main>/.git/worktrees/<name>; a submodule's pointer has another shape.
    const worktrees = path.dirname(path.resolve(dir, pointer));
    const gitDir = path.dirname(worktrees);
    return path.basename(worktrees) === "worktrees" && path.basename(gitDir) === ".git" ? path.dirname(gitDir) : null;
  } catch {
    return null;
  }
}

/**
 * The same file in the main checkout, when `file` is inside a linked worktree;
 * otherwise `file`. The file need not exist. A clone or submodule nested in a
 * worktree is no worktree itself, so the walk goes on to the one around it.
 */
export function inMainCheckout(file) {
  let mapped = path.resolve(file);
  for (let dir = mapped; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const main = worktreeOf(dir);
    if (!main) continue;
    mapped = path.join(main, path.relative(dir, mapped));
    dir = main;
  }
  return mapped;
}

/** `file` with the links in its folders followed, as far as they exist. Its own name stays: a linked `.env` is still the project's `.env`. */
function realFolder(file) {
  const dir = path.dirname(file);
  if (dir === file) return file;
  try {
    return path.join(fs.realpathSync(dir), path.basename(file));
  } catch {
    return path.join(realFolder(dir), path.basename(file));
  }
}

const inside = (rel) => !(rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));

/**
 * A path inside the project with `/` separators, as catalog patterns are
 * written, the same from every checkout; or "<outside>". A worktree that is
 * gone can't be asked, so a chat's prefix is stripped by name; a nested repo's
 * worktree that is gone keeps the folder it had there.
 */
export function projectPath(file, projectDir) {
  if (typeof file !== "string" || !file) return undefined;
  const root = path.resolve(projectDir);
  const target = path.resolve(root, file);
  let rel = path.relative(inMainCheckout(root), inMainCheckout(target));
  // Git's pointers are real paths, so a project opened through a link compares by those.
  if (!inside(rel)) rel = path.relative(inMainCheckout(path.dirname(realFolder(path.join(root, ".git")))), inMainCheckout(realFolder(target)));
  if (!inside(rel)) return "<outside>";
  return rel.split(path.sep).join("/").replace(/^\.agent\/worktrees\/[^/]+\//, "");
}
