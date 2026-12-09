# Adopting als in a project

For the agent doing it. The user said something like "adopt als from `node_modules/als/ADOPT.md`". You bring in four things, each owned by the project afterwards: the **recorder** (Claude Code hooks), the **skills** and the `checks` agent, **stack guides** for the project's technologies, and an **AGENTS.md** with its rule catalog. `<als>` below is `node_modules/als`.

Work on a branch. Ask before overwriting anything the project already has; merge into it instead.

## 1. Survey

Read the project before changing it: `package.json` (scripts, dependencies, engines), lockfile, config files (`tsconfig*`, bundler, Electron Forge or electron-builder, linters, test runners), the source layout, an existing `AGENTS.md` / `CLAUDE.md` / `.claude/`, the git remote and how issues are tracked, and the theme source if there is a UI.

Write down in your reply: the **stacks** (language, framework, runtimes, ML runtime or API), the **check commands** (typecheck, tests, lint) and whether each passes today, the **tracker**, the **layout** (which folders hold which process or layer), and what already exists that the kit would duplicate.

**Done when** every item has an answer, "none" included. A new, near-empty project is fine: then the survey is what the user plans, so ask them for the stacks.

## 2. The recorder

1. `npm i -D github:mkorzunowicz/als` (done already when you are reading this from `node_modules`).
2. Merge `<als>/template/claude-settings.json` into `.claude/settings.json`: add its hook entries next to any the project has; keep everything else.
3. `.agent/` goes in `.gitignore` (sessions and reports are local).

Skip step 2 when the project runs inside the tsyk overlay: it records sessions itself, and both would count every call twice.

**Done when** a test call shows up: run `ls` with your shell tool, then `npx als rules` fails only for the missing catalog (step 5) and `.agent/als/events/` holds a file. Hooks load at session start, so in a session that started before step 2 this check waits for the next session; say so.

## 3. Skills and the checks agent

Copy `<als>/skills/*` to `.claude/skills/` and `<als>/agents/checks.md` to `.claude/agents/`. A skill the project already has under the same name: diff them and ask which wins. Drop skills the project will not use (a library without docs needs no `perfect-docs`), and say which.

Then write `.claude/skills/SOURCES.md`: one row per copied skill, `| <skill> | als@<version from <als>/package.json> | <changed: no> |`, and copy `<als>/LICENSES` next to it. That row is how a later update knows what to carry over (see Updating).

Read each copied skill once for project specifics that no longer hold (a command, a folder, a tracker) and fix them in the copy, marking the row `changed: <what>`.

**Done when** every skill in `.claude/skills/` has a row, and none names a tool, path or command the project lacks.

## 4. Stack guides

A **stack guide** is `docs/agents/<stack>.md`: the hazards an agent walks into in that technology, written for this project. One per stack from the survey.

- A seed exists in `<als>/stacks/` (Electron, TypeScript, ML today): copy it, then check every line against the project: its versions, its build tool, its process layout, what it already enforces (a lint rule makes a line redundant). Rewrite generic lines in the project's own names ("the IPC channel module" becomes `src/shared/ipc.ts`), delete what cannot happen here, add what the survey showed that the seed misses.
- No seed: write one in the same shape, from the technology's official docs (the `research` skill), not from memory. Hazards only, each a line an agent could act on; no tutorial.

**Done when** each line of each guide is true for this project and names something an agent could get wrong; the length does not matter. Offer the user any new seed back for `<als>/stacks/`.

## 5. AGENTS.md and the rule catalog

1. Fill `<als>/template/AGENTS.md` into `AGENTS.md` (and `<als>/template/CLAUDE.md`, which only imports it, when there is no `CLAUDE.md`). Every `{{SLOT}}` is filled from the survey or its line deleted. An existing AGENTS.md: keep its rules and merge the template's sections around them; show the user the result before committing.
   - **Read before working on**: one line per stack guide, worded with the area it covers: "**Main process or IPC** → `docs/agents/electron.md`".
   - **Stack tripwires**: only the hazards worth a check *every* time (an IPC change, a native module, a model swap without an eval). The rest stay in the guides.
   - With no baseline-diff script, the Done section names the check commands and drops the baseline sentence; offer to write one later.
2. Copy `<als>/template/rules.json` to `docs/agents/rules.json`, then fit it: the `edit-source` situation's `file` regex to the real source folders, each rule's `target` to where the skill or doc now lives (`.claude/skills/<name>/SKILL.md`). Add one rule per stack guide: a `guide`, its situation an edit to the files that guide covers, its check `{ "before": { "tools": ["Read"], "file": "docs/agents/<stack>\\.md$" } }`. Add a rule for each stack tripwire you can measure; one you cannot gets `"check": null` and a situation with `"when": null`.

**Done when** every rule in the catalog points at a line that exists in AGENTS.md, a skill or a guide, and `npx als knowledge` writes `.agent/reports/als-knowledge.html` without an error.

## 6. Hand over

Commit in two or three commits (recorder and skills; guides; AGENTS.md and catalog), following the `commit` skill. Tell the user: which skills you dropped, which stack guides you wrote and from what, which tripwires you chose, and that the knowledge map fills as sessions run, with a link to it. Point them at `npx als knowledge` to refresh it, and at the Inbox for what agents propose.

## Updating

`npm update als`, then for each row in `.claude/skills/SOURCES.md`: `diff` the project's copy against `<als>/skills/<name>`. A row marked `changed: no` takes the new version whole; a changed one gets the upstream change carried in by hand. Bump the row's version. Stack guides and AGENTS.md are the project's own: read `<als>/stacks/` and `<als>/template/` for ideas, never copy over them.
