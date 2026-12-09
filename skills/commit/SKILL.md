---
name: commit
description: Use when writing a git commit message.
---

How a commit message is written here. Read it before every commit.

[Conventional Commits](https://www.conventionalcommits.org):

- **First line**: `<type>(<scope>): <summary>`, imperative, lower case, no period, at most 72 characters.
  - **Types**: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.
  - **Scope** = area, not file (`feat(auth)`, `chore(deps)`).
  - **Breaking**: `!` after the scope, plus a `BREAKING CHANGE:` footer.
- **Body**: a blank line, then what changed and WHY, wrapped at about 80 columns. Describe only what the diff changes.
- **Footers**: `Refs #N` for an issue the commit moves along, `Closes #N` when it finishes one (the PR then closes it on merge), `Co-Authored-By:`.
