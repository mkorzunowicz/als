# Changelog

Read by `ADOPT.md` › Upgrading: what an adopted project has to carry over.

## 0.9.1

- **Fixes to 0.9.0's reading of shell lines:** two inputs that could stall or crash the hook, arguments of shell functions (`f a.md` with `"$1"` inside), a copy into a folder the same line made, and nothing after an `exit`. Take this one instead of 0.9.0. Nothing to carry over.

## 0.9.0

- **Rules see files changed by scripts.** `sed -i`, a redirect, `tee`, `cp`, `mv` and the node scripts a shell line runs (`node -e`, a heredoc, a throwaway script outside the project) are now edits of the files they change, for the gate, the recorder and the map. Rules on files saw only the Edit and Write tools, so a script passed every one of them. In-place changes match `Edit`, whole files match `Write`. Only paths the line settles count: one from a command's output, a glob or an argument is left out, and so are the project's own scripts (`npm run …`, `node scripts/x.mjs`). Expect more reminders, and higher "came up" counts: from the day you upgrade for recorded sessions, which kept no such files, and in hindsight for sessions read from chat logs. `als session` shows them. Carry over: check your `enforced` rules on files, which now refuse scripts too; a recorder of your own adds `changesFact` (`lib/calls.mjs`) next to `readsFact`, or `followShell` when its shell keeps a `cd` between calls.

## 0.8.2

- **A command that ran and failed still counts.** 0.8.1 left every failed call out of a `before` rule; a failed shell command is now left out only when the refusal log names it. Nothing to carry over.

## 0.8.1

- **Doing what a reminder says counts as following it.** A `before` rule ("read X before Y") is judged on calls that went through. A call the gate refused, followed by the guide and a retry, was counted as a break, so moving a rule to `jit` could make it look worse. Applies to recorded sessions too. Nothing to carry over.

## 0.8.0

- **Piped checks keep their status.** With `"keepCheckStatus": true` at the top of the catalog, `als gate` changes a check piped into filters (`npm test | tail`) so the line ends with the check's own status, printing the same; it reported the filter's, and a failure read as a success. Plain lines only: a loop, a group, a substitution, a watcher or a check behind `||` is left as it was. The hook approves nothing, so the permission prompt still comes, for the changed command. A failing check no longer carries its `cd` to the next call, as when it runs unpiped. Carry over: add the key to your catalog, and retire a rule against piped checks (the template's `unpiped-checks`), which would refuse the call first; a permission rule with a pattern (`Bash(npm test:*)`) asks again for a changed line, a plain `Bash` rule does not.

## 0.7.1

- **A skill read is a skill loaded.** A `skill` matcher also takes a Read (or a `cat`) of `skills/<name>/SKILL.md`: engines without a Skill tool load skills that way, and were counted as skipping them. "Load skill X first" rules show more sessions following, also for sessions already recorded. Nothing to carry over; an `any` that listed the SKILL.md next to the skill can go.

## 0.7.0

- **`html` split into `mockup`, `diagram` and `html`.** `mockup` handles 2-3 UI options side by side (phone, desktop window or browser frames, tokens in `references/tokens.md`) and `diagram` handles inline SVG and Markdown text diagrams (`references/types.md`, adding a `Before / after` type); both render HTML pages through `html`, which keeps the shared page rules, source check and visual reports.
- **`improve-codebase-architecture` and `pr` use `diagram`.** Architecture reviews write offline pages under `.agent/reports/` via `html` and draw before/after diagrams with `diagram` (no Tailwind or Mermaid CDN, no temp-dir open); `pr` uses text diagrams instead of Mermaid so PR bodies read the same in plain Markdown viewers as on GitHub.
- **Template updates.** `template/AGENTS.md` updates the UI-mockup tripwire to `mockup` and adds a "Drawing a diagram" tripwire; `template/rules.json` points `mockup-first` at `.claude/skills/mockup/SKILL.md` and adds `draw-diagram` / `diagram-skill`.
- Carry over: copy `mockup` and `diagram`, update `html`, `improve-codebase-architecture` and `pr`, remove `skills/html/references/mockups.md` and `skills/html/references/diagrams.md`, and merge the tripwire and catalog rule updates.

## 0.6.2

- **Rules hold in worktrees.** The gate, the recorder and the map name a file by its place in the project whichever checkout it is in, read from git's own worktree pointer: a session in the main checkout editing a worktree, a session in a worktree touching the main checkout or another worktree, and worktrees of a repo nested in the project. Before, all of these passed the gate, and a guide read in another checkout did not count.
- **One log.** Refusals, hook state and recorded events of a session in a worktree go to the main checkout's `.agent/als/`; they were written into the worktree, out of the map's sight, and went with it. The readers look there too, so `als session` works from a worktree. Refusal counts from before are too low where chats ran in worktrees. Nothing to carry over; code that imported `fileFact` (lib/calls) or `projectPath` (lib/facts) takes `projectPath` from `lib/projectPath.mjs`.

## 0.6.1

- **Skills in chat logs.** A chat log's Skill call is read as the skill its target names (the tsyk overlay writes it there from its next release), so "load skill X first" rules stop counting every chat-log session as broken. Older logs left the target empty and stay unnamed. Nothing to carry over.

## 0.6.0

- **Reads through the shell count.** A shell line that prints a project file (`cat`, `head`, `tail`, `sed -n`, `less`, `nl`, `bat`, after any `cd`) records its path in `reads`; a matcher asking for a Read, and the used count, take it. A "read X first" rule no longer counts as broken when the doc was read with `cat`. Earlier recorder sessions kept no commands, so only chat-log sessions gain it in hindsight. Nothing to carry over.

## 0.5.0

- **`issue` in a matcher.** A call that names an issue (a handoff filed under one) carries `issue: true` in its facts, never which issue; `{ "tools": ["mcp__app__handoff"], "issue": true }` is "start an issue" without the handoffs for other work.
- **Used, for every rule.** The map counts the sessions that loaded each rule's target (a Skill call, or a Read of the file or inside its folder), measured or not; an unmeasured rule shows "used in N" instead of a blank. Nothing to carry over.
- **`als propose --situation-label` alone** makes the situation id from the label, and a missing situation is named as such (it used to fail on `"id": undefined` in the catalog text).
- **Writing a rule** (`docs/als.md`): how a trigger, target and check are chosen together, situations that start with the user, how the gate runs a rule, and the path from proposal to measured rule. Carry over: when you accept a rule, write its `when` and `check` in the same commit.

## 0.4.1

- **Windows paths.** File facts now use `/` separators, as catalog patterns are written; on Windows every rule matched on a path never fired at the gate and was miscounted on the map. Nothing to carry over: the next sessions record correctly; earlier Windows sessions keep their `\` paths.

## 0.4.0

- **Guardrails.** A rule's `instead` is what the gate's refusal tells the agent to do; every refusal is logged (`.agent/als/refusals.jsonl`) and a `never` rule shows on the map as refusals and breaches, not a follow rate. `als propose --never --instead …` files one.
- **Positive tripwires.** The template's AGENTS.md names actions; secrets and the tracker are written as what to do. New tripwires: designing together (`grill-with-docs`), bigger architectural decisions (`codebase-design`, `improve-codebase-architecture`), UI tests, deploying, security docs.
- **`grill-with-docs`** joins the kit, offered when designing together.
- Carry over: add `instead` to your `never` rules and raise them to `enforced`; rewrite "do NOT" / "never" lines in AGENTS.md as their positive action (ADOPT.md › Upgrading, step 4); copy `grill-with-docs` and give it its tripwire.

## 0.3.0

- **A timeline per rule.** Changes come from git (the rule's catalog entry, and edits to its target when that is a file of its own); each card gets an Over time section (weekly followed/broken with the changes marked, and before vs after the latest change once each side has 5 sessions), and `als timeline <rule>` prints the same. Nothing to carry over: it reads the history the project already has.

## 0.2.2

- Type fixes in `plusRule` and the hook recorder, and `npm run typecheck` (tsc over the JSDoc types) so the next ones are caught here. Nothing to carry over.

## 0.2.1

- Command verbs: `npx expo`, `eas`, `electron-forge` and `prisma` keep their subcommand again (0.2.0 dropped expo and eas); `make` and `package` count as build. Nothing to carry over.

## 0.2.0

- **Rules act, not only measure.** A catalog rule's `level` is now real: `als gate` (a PreToolUse hook) refuses a call that breaks a `jit` rule once, with its reason, and one that breaks an `enforced` rule until it is satisfied. `als stop` (a Stop hook) holds the finish once after a session with a lesson (a fixed failing check, rework, a revert) and no retro. Both read Claude Code's transcript. Carry over: the new hook entries in `template/claude-settings.json`; levels on your rules.
- **`retro` replaces `after-action`**: Pocock's retro, reading the session with `als session` and filing each lesson by category and level. Carry over: remove `.claude/skills/after-action`, copy `retro`, point any rule or AGENTS.md line at it.
- **`implement`**: the route for every build request (tdd → checks → code-review → retro → pr). Carry over: copy it and add the AGENTS.md tripwire from the template.
- `als propose` / `plus` need `--category` (a retro category) and `propose` a `--level`; a `checks` lesson filed as `prose` needs `--why-prose`.
- `als try <Tool> <arg>`: a dry run of the gate, to prove wiring. `als session [<id>]`: a session as a timeline.
- Catalog writes keep the file's own layout (one vote is one line).
- Command verbs: `gh pr`, `npx als propose` keep their subcommand.
- Starter catalog: situations `open-pr`, `edit-agent-docs`, `file-lesson`; rules at `jit` and `enforced`.

## 0.1.0

First release: recorder hooks, knowledge map, Inbox, kit (skills, templates, stack guides).
