# als

An Agent Learning System for coding agents, and the starter kit that comes with it.

- **Recorder**: Claude Code hooks write what each session did as facts (commands by verb, files by path, skills loaded, how each check went). Never prompts, output or arguments.
- **Knowledge map**: `npx als knowledge` measures the project's rules (`docs/agents/rules.json`) against those sessions: how often each rule's situation came up, whether it was followed, and how followed and broken sessions went (checks passing at the end, rework, reverts). One self-contained HTML page: Map, Inbox, Rules.
- **Guardrails**: what must not happen is a rule the gate refuses, saying what to do `instead`; refusals are logged and counted on the map. AGENTS.md lines name the action to take.
- **Rules that act**: a rule's level decides what happens when its moment comes. `jit` rules are refused once with their reason, `enforced` ones until satisfied (`als gate`, a pre-call hook), so the right skill loads at the right time instead of hoping its description gets noticed.
- **Retro and Inbox**: after a session with a lesson, the stop hook asks for the `retro` skill, which sorts each cause and +1s the rule that covers it (`als plus`) or proposes a new one (`als propose`). Repeats become votes, not duplicates. A person accepts (`als accept`) or rejects (`als reject`).
- **Kit**: an AGENTS.md template (Done, tripwires, ask-or-proceed, reporting), 21 skills with `implement` as the route for every build request, a `checks` agent, and stack guides (Electron, TypeScript, ML) that the adopting agent fits to the project.

## Start a project with it

```sh
npm i -D github:mkorzunowicz/als
```

Then tell Claude Code: **"adopt als, following node_modules/als/ADOPT.md"**. It surveys the project, installs the hooks, copies and fits the skills, writes the stack guides and AGENTS.md, and sets up the rule catalog. Everything it copies belongs to the project afterwards; `ADOPT.md` › Updating says how to take later improvements.

## Commands

```sh
npx als knowledge [--days 30]          # write .agent/reports/als-knowledge.html
npx als rules                          # the live rules
npx als propose <id> --kind … --situation … --target … --title … --note …
npx als plus <id> --note …             # the same miss again
npx als accept <id> | reject <id>      # a person's call on a proposal
npx als timeline <id>                  # a rule's changes from git, weekly, before vs after
npx als try Edit src/main/ipc.ts       # which rule would stop this call
npx als session [<id>]                 # a session as a timeline (for retro)
npx als record | gate | stop           # the Claude Code hooks (stdin JSON)
```

## Layout

| Path | What |
|---|---|
| `bin/als.mjs` | the command line |
| `lib/` | recorder (`hookRecorder`, `calls`, `projectPath`, `commands`, `shellWrites`, `scriptWrites`, `checkDigest`), hooks that act (`gate`, `checkStatus`, `stop`, `transcript`), analysis (`facts`, `knowledge`, `history`, `knowledgePage`, `sessionText`, `timelineText`) and catalog writes (`proposals`, `catalogText`) |
| `docs/als.md` | the event format, the catalog language, what each number means |
| `ADOPT.md` | the adopting agent's steps, and upgrading |
| `CHANGELOG.md` | what each version asks an adopted project to carry over |
| `template/` | AGENTS.md, CLAUDE.md, `rules.json`, the hooks for `.claude/settings.json` |
| `skills/`, `agents/` | copied into a project's `.claude/` |
| `stacks/` | seed guides, fitted into a project's `docs/agents/` |

`npm test` runs the tests (Node 20+, no runtime dependencies); `npm run typecheck` checks the JSDoc types.
