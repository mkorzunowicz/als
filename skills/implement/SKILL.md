---
name: implement
description: The route from a request to a reviewed commit, through tdd, the checks, code-review and retro. Use whenever a request, a spec or an issue asks for a change in the code.
---

Adapted from mattpocock/skills@58af1d77d729 `implement` (MIT). Each step names the skill that owns it; load that skill at the step, not before.

1. **Pin the work.** An issue reference: fetch it and state its title. A request: restate the behaviour change in one sentence. A word that matches no file, symbol or doc, or two readings that lead to different code: ask.
   **Done when** you can state what will behave differently, and how a test will show it.

2. **Shape it.** For a new module, or a new concern in an existing one, write the three-line design note (owner, interface, deletion test; `codebase-design` has the words). Name the **seams** you will test at, each with one line on what it catches.
   **Done when** the seams are written in your reply. The user confirms them when present; unattended, state them and carry on.

3. **Build it with `tdd`**: one seam, one failing test, the least code that passes it, repeat. Typecheck and run the single test file as you go.
   **Done when** every seam from step 2 has a test that went red before it went green.

4. **Green.** The project's full checks against its baseline (the `checks` agent keeps the output out of the chat).
   **Done when** no new failures; a pre-existing one is named, not fixed in passing.

5. **Review with `code-review`** against the commit you started from (it reads uncommitted changes too). Fix what it finds and run step 4 again.
   **Done when** each finding is fixed, or answered in your reply with why it stays.

6. **Commit** by the `commit` skill.
   **Done when** `git status` shows nothing of this work left uncommitted.

7. **Retro.** A failing check you fixed, rework or a correction in this session: load `retro` and file the lessons; the stop hook asks otherwise.
   **Done when** each lesson printed `proposed` or `+1`, or your reply says there was none.

8. **Hand over.** A PR when the work goes to review (`pr` skill, `Closes #N` for each issue it finishes); otherwise the branch and commits.
   **Done when** the user has the PR link or the branch name, and what is left.
