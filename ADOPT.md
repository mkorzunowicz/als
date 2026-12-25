# Adopting als in a project

For the agent doing it. The user said something like "adopt als from `node_modules/als/ADOPT.md`". `<als>` below is `node_modules/als`. Work on a branch; merge into what the project already has instead of overwriting it, and ask before replacing anything.

**The lesson this kit is built on:** a skill that nothing routes to does not get used. Its description is a hint the agent may or may not act on, and in measured sessions the hints lost most of the time. So adoption's real work is **wiring**: every skill the project keeps gets a **route** that makes it fire at its moment, and you prove each route before handing over.

| Route | How it fires | For |
|---|---|---|
| **gate** | a catalog rule at level `jit` (refused once with the reason) or `enforced` (refused until done), applied by `als gate` before the tool call | a skill or guide tied to a call the gate can see: an edit to certain files, `gh pr`, a commit, `npx als propose` |
| **stop** | the Stop hook holds the agent's finish once | `retro`, after a session with a lesson |
| **implement** | a step of the `implement` skill, which AGENTS.md routes every build request to | `tdd`, `code-review`, the checks, `commit`, `pr` |
| **guardrail** | a catalog rule with a `never` check at `enforced`: the gate refuses the call and its `instead` says what to do; every refusal is logged and counted on the map | what must not happen (secrets read, generated or release-owned files edited, a tool the project does not use) |
| **pointer** | a line in AGENTS.md naming the condition | guides and skills with no gateable moment (a mockup before a visible change) |
| **user** | the user types `/name` | everything else |

## 1. Survey

Read the project: `package.json` (scripts, dependencies, engines), lockfile, config (`tsconfig*`, bundler, Electron Forge or electron-builder, linters, test runners), the source layout, an existing `AGENTS.md` / `CLAUDE.md` / `.claude/`, the git remote and tracker, the theme source if there is a UI. Then read `.agent/als/events/` and `npx als session` if the project has sessions already: what agents actually did here is the best evidence for what to wire.

Write in your reply: the **stacks**, the **check commands** and whether each passes today, the **tracker**, the **layout** (which folders hold which process or layer, which are tests), and **what already exists** (an earlier adoption included: then follow *Upgrading* below instead).

**Done when** every item has an answer, "none" included. For a near-empty project, ask the user for the stacks.

## 2. Recorder and hooks

1. `npm i -D github:mkorzunowicz/als` (already done if you are reading this from `node_modules`).
2. Merge `<als>/template/claude-settings.json` into `.claude/settings.json`: its hooks record (`record`), gate (`gate`) and ask for the retro (`stop`). Keep the project's own hooks.
3. `.agent/` in `.gitignore`.

Under the tsyk overlay, leave out the `record` entries (the overlay records sessions itself); keep `gate` and `stop`.

**Done when** `.claude/settings.json` parses and holds all four hook events. Hooks load at session start: the live check is in step 6.

## 3. Skills

Copy `<als>/skills/*` to `.claude/skills/` and `<als>/agents/checks.md` to `.claude/agents/`; a same-named skill the project has already: diff and ask. Drop skills the project will not use, and say which. Write `.claude/skills/SOURCES.md` (`| <skill> | als@<version> | changed: no |` per skill) and copy `<als>/LICENSES` beside it.

Fit each copy: a command, folder or tracker the project lacks gets the project's own, and its row says `changed: <what>`. Sharpen each kept skill's **description** with the project's words for its trigger (an Electron app says "main process" and "IPC", not "backend"): the description is what the agent sees.

**Done when** every skill has a row and none names a tool, path or command the project lacks.

## 4. Stack guides

A **stack guide** is `docs/agents/<stack>.md`: the hazards an agent walks into in that technology, written for this project.

- A seed in `<als>/stacks/` (Electron, TypeScript, ML): copy it, then hold every line against the project (its versions, build tool, process layout, what its lint already enforces). Rewrite generic lines in the project's names ("the IPC channel module" becomes `src/shared/ipc.ts`), delete what cannot happen here, add what the survey showed.
- No seed: write one in the same shape from the technology's official docs (`research` skill), not memory. Hazards only.

Then sort each hazard: **mechanical** (a fixed pattern a lint rule, type or test can see: `nodeIntegration: true`, a channel name outside the channel module) becomes a check now (a lint rule, a test) or a line in the catalog at `enforced`; a **judgement call** tied to editing certain files becomes the guide's catalog rule at `jit`; the rest stays prose in the guide.

**Done when** each line is true for this project, and each mechanical hazard has its check or catalog rule. Offer new seeds back to `<als>/stacks/`.

## 5. AGENTS.md and the catalog

1. Fill `<als>/template/AGENTS.md` into `AGENTS.md` (plus `<als>/template/CLAUDE.md` when there is no `CLAUDE.md`). Every `{{SLOT}}` filled from the survey or its line deleted; an existing AGENTS.md keeps its rules, merged into the template's sections, shown to the user before committing. AGENTS.md holds pointers and the tripwires; the reference goes to guides.
2. Copy `<als>/template/rules.json` to `docs/agents/rules.json` and fit it: `edit-source` and `edit-agent-docs` to the real folders (tests excluded), each `target` to where its file now lives. Add each stack guide's rules from step 4. Give every kept skill a route from the table above; a skill with none is `user`-only, which is fine when it is a tool the user reaches for (`grilling`, `wizard`).

**Write every rule as the action to take.** A tripwire names what to do ("changing shipped code → add a changeset"); what must not happen becomes a guardrail rule with `instead`, and its AGENTS.md line, if it needs one, states the positive action. An existing AGENTS.md line built on "do NOT" or "never" is rewritten this way: a prohibition in prose puts the forbidden act in front of the agent, and the map can only count its breaches.

Start levels at `jit` for skills and guides and `enforced` for safety (secrets) and for `retro-before-filing`; the retro raises a `jit` rule to `enforced` when sessions keep breaking it. A level higher than the evidence turns the gate into friction the agent routes around.

**Done when** every rule points at a line that exists, every kept skill has a route, and `npx als knowledge` writes `.agent/reports/als-knowledge.html`.

## 6. Prove the wiring

For every gated rule, `npx als try <Tool> <path or command>` with a call that should trip it (`npx als try Edit src/main/ipc.ts`, `npx als try Bash "gh pr create"`) prints the rule and its reason; one that should not prints `passes`. Fix the situation's matcher until both hold. Then, in a new session (hooks load at start), make one source edit without `tdd`: the gate's refusal is the end-to-end proof; `.agent/als/events/` gains a file.

**Done when** every gated rule has a tripping and a passing `als try` in your reply, and the live refusal happened (or you say it waits for the next session).

## 7. Hand over

Commit in three commits (hooks and skills; guides and checks; AGENTS.md and catalog), by the `commit` skill. Tell the user the route of each skill as a short table, the stack guides and what they came from, the levels you chose and why, and how to see it work: the gate's refusals in the chat, the retro at the end of a bumpy session, `npx als knowledge` for the map, the Inbox for what agents propose.

## Upgrading

`npm update als`, then read `<als>/CHANGELOG.md` from the version in `.claude/skills/SOURCES.md` on, and:

1. **Skills**: for each row, `diff` the project's copy against `<als>/skills/<name>`. `changed: no` takes the new version whole; a changed one gets the upstream change carried in by hand. New skills in the kit: copy them and give each a route. Removed ones: remove them. Bump the rows.
2. **Hooks**: merge new entries from `<als>/template/claude-settings.json`.
3. **Catalog**: add the template's new situations, rules and top-level keys that fit (keep the project's levels and matchers); a rule whose target skill was removed moves to the replacement or is retired.
4. **AGENTS.md**: the template's new tripwires, merged into the project's wording; each "do NOT" / "never" line rewritten as its positive action plus a guardrail rule (see *Write every rule as the action to take* in step 5 above).
5. Step 6 again for every rule you added or changed.

Stack guides and AGENTS.md are the project's own: read `<als>/stacks/` and `<als>/template/` for ideas and keep the project's own wording.
