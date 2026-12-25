# Agent Learning System (ALS)

What each agent session did, kept as facts (failed commands, which checks ran
and how they went, which skills loaded, what a turn cost), measured against
the project's rules on one page, the **knowledge map**. Agents file what went
wrong into its Inbox; a person decides what becomes a rule. `ADOPT.md` brings
it into a project.

## Recorders

Two writers produce the same lines, one append-only file per session:
`<project>/.agent/als/events/<session id>.jsonl` (`.agent/` is gitignored), in the
main checkout even for a session in a git worktree.

- **Claude Code hooks**: `lib/hookRecorder.mjs`, run as `als record` from the
  project's `.claude/settings.json` (`template/claude-settings.json`) on
  `UserPromptSubmit`, `PostToolUse`, `PostToolUseFailure` and `Stop`. The
  session id is Claude Code's. It never fails a hook: bad input is skipped.
- **The tsyk overlay** records every engine it runs (Claude, Codex, Goose,
  opencode) from its own event stream, on unless the box is a customer's. A
  project inside tsyk leaves the hooks out, or each call counts twice.

## What a line holds

Every line has `v` (1), `ts`, `logId`, `engine` and `model`, plus one `kind`:

| kind | fields |
|---|---|
| `turn.started` | `promptChars` (the length, never the text) |
| `session` | `engineSession`: the engine's own id, e.g. the Claude transcript name |
| `tool` | `id`, `tool`; `cmd: {class, head}` for shell commands; `file` (relative to the project, or `<outside>`); `files` (a count); `skill`; `reads`: the project files a shell line prints (`cat`, `head`, `tail`, `sed -n`, `less`, `nl`, `bat`); `edits`, `writes`: the project files it changes (below); paths only |
| `tool.result` | `id`, `ok`, `exitCode`, `reason`: `exit`, `denied`, `invalid` or `error`; `check: {pass, failed, passed}` for a check |
| `turn.completed` | `costUsd`, `contextTokens`, `isError`, `stop`; `tokens: {input, output, cacheRead, cacheWrite}` when reported |
| `compact` | `trigger`, `preTokens`, `postTokens` |
| `retry` | `status` |

`edits` are files a shell line changes in place, `writes` those it writes
whole: `sed -i`, `perl -i`, a redirect, `tee`, `cp`, `mv`, and the node
scripts it runs (`node -e`, a heredoc, a script file outside the project).
The line is read, never run (`lib/shellWrites.mjs`), and only a path it
settles is kept: one from a command's output, a glob or an argument is
missing. The project's own scripts are its tools, so what they write is not
listed.

`cmd.head` is the verb only (`npm run green`, `git commit`, `npx vitest`).
Arguments are dropped, and anything shaped like a secret becomes `?`.
`cmd.class` is one of `test`, `typecheck`, `lint`, `check`, `build`, `git`,
`install`, `deploy`, `other`. Prompts, replies, tool output and command
arguments are never written.

## Coverage by recorder

A field a recorder cannot see is absent or null. It is never guessed.

| Recorder · engine | tool + id | success | failure | exit code | cost | context tokens |
|---|---|---|---|---|---|---|
| Hooks · Claude Code | yes | yes | yes (`PostToolUseFailure`) | Bash: `Exit code N` from the error, 0 on success | no | no |
| Overlay · Claude (Agent SDK) | yes | yes | yes, with a reason | Bash only: `Exit code N`, or 0 when it did not fail | yes | yes |
| Overlay · Codex (app-server) | yes | yes | yes (`failed`, `declined`) | commands | no | yes |
| Overlay · Goose, Antigravity (ACP) | yes | yes | yes (`failed`, no reason) | no | when the agent reports it | when reported |
| Overlay · opencode | yes | yes (`session.tool.success`) | **no**: the failure event's spelling hasn't been seen in a recording, so it isn't guessed | no | yes | yes |
| Overlay · Copilot | no ids or outcomes yet | | | | | |

Things to know when reading Claude data:
- `is_error` covers more than failures. In recorded sessions about a quarter of
  the errors were "The user answered your question(s)", which is recorded as
  `ok`, and about a sixth were a person or rule saying no (`denied`).
- A subagent's own tool calls are not recorded, only its `Task` call.

`cmd.piped` is true when the line's status went through a single `|` outside
quotes and without `pipefail`: then a failing `npm test | tail` reads as `ok`,
so treat a piped check's exit status as unknown, unless the project's catalog
has `keepCheckStatus` (Levels that act, below).

`check` is how a check went, read from what it printed, so a pipe does not
hide it. It is written for a `test`, `typecheck`, `lint` or `check` command
and for the verify tool, and only when the output carries the runner's own
summary (vitest/jest `Tests`, node's `# pass`/`# fail`, eslint's totals,
tsc's errors, green's `N new`), through `lib/checkDigest.mjs`. `failed` is the runner's count of failing tests,
errors or new failures; `passed` is null where the runner does not say. A
clean `tsc` prints nothing, so it has no `check`. Claude only so far.

`tokens` is the run's use as the engine reports it. Claude only so far.

# The knowledge map

Which rules the agents were given, whether each rule's situation came up, and
whether it was followed or broken, as one page (Map · Inbox · Rules):

```sh
npx als knowledge [--days 30] [--out <file>]
npx als accept <rule id>   # proposed → active
npx als reject <rule id>   # → retired
npx als rules                # the live rules, for an agent
npx als propose <id> --kind … --situation … --target … --title … --note …
npx als plus <id> --note …   # the same miss again
```

`--project` (default: the current directory) names the project; its
`.agent/als/events/` and `.agent/sessions/` are read in the main checkout, also
when it is a git worktree; `--rules` defaults to `docs/agents/rules.json`
inside it; the page goes to `.agent/reports/als-knowledge.html`. It is
self-contained: a browser, or a phone viewer, opens it.

- `lib/facts.mjs` reads each session's facts: the recorder's file when
  there is one (with outcomes), otherwise the chat log reduced to the same
  facts (tool names, command verbs, project-relative paths; no outcomes).
  Paths line up across checkouts (`lib/projectPath.mjs`): a file in any git
  worktree, of the project or of a repo inside it, is the project's file.
  Each session also gets an `outcome`: `checks` (runs, how many failed, and
  whether the last one passed), `tokens` and `costUsd` summed over its turns
  (recorder only, null from a chat log), `rework` (files edited again with
  the edit tools after a commit in the same session; edits by a script are
  not counted yet) and `reverts` (`git revert`, `restore`,
  `reset`). A commit is the commit or publish tool, `git commit`, or the
  `npm run git` wrapper, whose verb is not kept, so a push counts too.
- `lib/knowledge.mjs` measures the catalog against them, and splits
  the sessions where a rule came up into followed and broken, each with how
  it went (`outcomes`: sessions, checks passing at the end, reworked,
  reverted). A rule that helps shows fewer reworks on the followed side.
- `lib/proposals.mjs` is the agent's side of the Inbox (below).
- `lib/knowledgePage.mjs` draws the page.

## Guardrails and refusals

A rule whose check is `never` is a **guardrail**: the situation coming up is
the breach, so it has no follow rate. At `enforced`, `als gate` refuses the
call and the rule's `instead` says what to do; every refusal of any gated
rule is logged to `.agent/als/refusals.jsonl` (a recorder sees at most a call
that failed, not why). The map shows a guardrail as refusals and breaches
("refused 3 times in 2 sessions; got through 0 times"), `ok` while nothing
got through. A rising refusal count says the positive guidance for that
moment needs work; a breach says the guardrail has a hole.

`als propose … --never --instead "<what to do>"` files a guardrail.

## Over time

Each rule's card has an **Over time** section, and `als timeline <rule>`
prints the same:

- **Changes**, read from git (`lib/history.mjs`): `added` (the rule entered
  the catalog: tracking began), `rule` (its status, level, check, situation or
  target changed) and `target` (the file it points to was edited while it
  pointed there). Votes are evidence, not changes. Target edits count only
  for a target that is one file no other rule shares: a folder or AGENTS.md
  changes for reasons unrelated to the rule. Merge commits are skipped and
  renames followed.
- **Weeks**: the sessions where the rule came up, per week (Monday, UTC),
  followed against broken, with a line at each change. Empty weeks stay, so a
  gap shows.
- **Before and after** the latest `rule` or `target` change: followed, checks
  passing at the end, rework. Nothing is compared until each side has 5
  sessions (`MIN_SIDE`).

Read it as a hint, not a proof: a rule comes up a few times a week, and two
changes close together can't be told apart (both are marked). A change is
dated when it was committed, not when it reached the branch the sessions ran on.

## The words

- **Situation**: what the agent is doing (edits a `.tsx`, commits).
- **Rule**: a **tripwire** (do Y), a **guide** (read X first) or a **skill**
  (load procedure Z), attached to one situation and pointing at a target.
- **Level**: **prose** (written in AGENTS.md), **jit** (just-in-time: shown at
  the moment it applies), **enforced** (a hook, test or the environment stops it).
- **Status**: **proposed** (in the Inbox) → **active** → **retired**. Only a
  person moves a rule out of proposed.
- **Health**: `ok` (followed in ≥ 90% of sessions where it came up), `warn`
  (≥ 60%), `err`, `idle` (never came up), `unmeasured` (the facts can't see
  the situation). Idle and unmeasured are never counted as followed.
- **Used**: how many sessions loaded the rule's target (a Skill call, or a
  Read of the file or of anything in its folder), counted for every rule,
  measured or not; none for AGENTS.md or CLAUDE.md, which every session
  starts with. An unmeasured rule shows it in place of a rate ("used in 9").
  Use is not following: it says the target is reached, not that it was
  reached at the right moment.

## Proposals and votes

After a session with a lesson, an agent runs the **retro** skill: it reads
`als session`, sorts each cause into one of its categories (`CATEGORIES` in
`lib/proposals.mjs`) and a level, reads `als rules`, then either **+1s** the rule
that already covers it (`als plus <id> --category … --note …`) or **proposes**
a new one (`als propose`). Each finding is a **vote**
(`{ ts, session?, category, note }`) in the rule's `votes`.

- One rule per situation and target: a second proposal for the same pair is
  refused and names the rule to +1, so findings pile up as votes, not copies.
- An agent writes only `proposed` rules with `check: null`, at the level it
  argues for; a `checks` lesson filed as `prose` carries `whyProse`. A person
  accepts them (`acceptedAt` is recorded) and writes the check.
- A rejected (retired) rule takes no votes and can't be proposed again.
- A +1 on an active rule means it was broken again; the card shows the
  reports since it was accepted, the cue to raise its level.
- The Inbox lists the most-voted proposals first.
- Writes keep the catalog's own layout (`lib/catalogText.mjs`): a vote is one
  line in the diff.

## Levels that act

A rule's `level` decides what happens at the moment its situation comes up,
in Claude Code sessions with the kit's hooks (`template/claude-settings.json`):

- `prose`: measured only.
- `jit`: `als gate` (PreToolUse) refuses the call once per session, with the
  rule's title and `followedMeans`; a retry goes through.
- `enforced`: `als gate` refuses the call until the rule is satisfied.

The gate judges `before` (a match earlier in the session), `not` (this call
matches) and `never` (the situation itself); `alsoInSession` stays with the
map. It reads the session from Claude Code's transcript, so it works under
the tsyk overlay too. `als try <Tool> <arg>` is its dry run.

With `"keepCheckStatus": true` at the top of the catalog, the gate also changes
a check piped into filters so it ends with the check's own status:
`npm test | tail -5` runs as `npm test | tail -5; (exit ${PIPESTATUS[0]})`
(`lib/checkStatus.mjs`). It approves nothing: the permission prompt still comes.
The session's record keeps the command the agent wrote, so `piped` stays true.
A rule against piped checks would refuse the call first: use one or the other.

`als stop` (Stop) holds the finish once, asking for `retro`, when the session
had a check that failed and later passed, rework, or a revert, and no retro.
Hook state (which jit rules nudged, whether the retro was asked) is per session
under `.agent/als/hooks/`, in the main checkout even for a session in a worktree;
the rules are read from the session's own checkout. Every hook exits quietly on bad input: a broken
hook lets the call through.

## The catalog

```jsonc
{
  "version": 1,
  "keepCheckStatus": true,   // optional: a piped check ends with its own status
  "situations": [
    { "id": "edit-tsx", "label": "Edit a .tsx file",
      "when": { "tools": ["Edit", "Write"], "file": "\\.tsx$" } },  // null: not measurable yet
  ],
  "rules": [
    { "id": "read-ui-pitfalls", "kind": "guide", "level": "prose", "status": "active",
      "title": "Read ui-pitfalls.md before a .tsx edit", "short": "Read pitfalls",
      "situation": "edit-tsx", "target": "docs/agents/ui-pitfalls.md",
      "source": "AGENTS.md › Read before working on",
      "followedMeans": "…plain words for the check…", "evidence": "…for a proposal…",
      "check": { "before": { "tools": ["Read"], "file": "ui-pitfalls\\.md$" } } }
  ]
}
```

A **matcher** (`when`) matches one fact; every field given must match: `tools`
(names; `Edit` also takes a shell line's `edits`, `Write` its `writes`), `file` (regex on the project path), `cmd` (regex on the verb),
`class` (command classes), `piped`, `skill` (loaded with the Skill tool, or by
reading its `skills/<name>/SKILL.md`), `issue` (the call names an issue,
like a handoff filed under one; which issue is not kept), `any` (one of
several matchers).

A **check** says when a session followed the rule:

| check | followed when |
|---|---|
| `before: <matcher>` | something matching came earlier than the situation's first call that went through (one the gate refused doesn't count) |
| `not: <matcher>` | no occurrence of the situation matches |
| `alsoInSession: [<matcher>…]` | each matcher matches somewhere in the same session |
| `never: true` | the situation never comes up (coming up is the breach) |

The unit is the session: a rule "came up" in a session where its situation
occurred at least once. Two limits to read the numbers with: a doc read in an
earlier session of the same chat doesn't count, and a read through the shell
counts only when it prints the file (`cat`, `sed -n`, `head`, …), not a `grep`
or a script.

## Writing a rule

A rule is three parts written together: the **trigger** (its situation's
`when`), the **target** and the **check**. Without a trigger and a check a
rule is a sentence in a file: the map shows only its use, and the gate can't
act on it. So a rule is accepted with all three, or with a line in its
`followedMeans` saying why the facts can't see it yet.

### The trigger

The trigger is the one tool call that means the situation has come up. Pick
it in this order:

1. **The call the agent makes when it commits to the action**, and only
   then: `mcp__app__handoff` for starting a worker chat, `mcp__app__publish`
   for opening a PR, a Write under `.changeset/`. One call, one meaning.
2. **A file path that only this work touches**: `^i18n/translations\.ts$`,
   `^convex/schema\.ts$`.
3. **Not a broad proxy.** "Any `.tsx` write" for "a visible UI change" also
   fires on a fix that restores the intended look, which the rule exempts.
   Every such false break lowers a correct rule's rate, and at `jit` or
   `enforced` the gate refuses innocent calls. A noisy trigger is worse than
   none: leave the situation at `when: null` (its use is still counted).

Before accepting a trigger, measure it on the sessions you have: `als
knowledge`, then open three of the sessions where the rule shows as broken
(`als session <id>`). If one is not a real breach, the trigger is too broad.
`als try <Tool> <arg>` shows what the gate would do with one call.

Several rules can share a situation: reuse an id from `als rules` before
adding one.

### Situations that start with the user

Some situations begin in what the user says ("start #66", "let's design
this"), not in a tool call. The facts can't see them: the recorder keeps a
prompt's length, never its words. Two ways to measure them, best first:

- **Trigger on the action the rule leads to, and check backwards.** "Start
  an issue" is followed when the start-issue skill is loaded before the
  `handoff` call. The catch is a call shared with other work (a handoff that
  is not for an issue): narrow it with the call's own facts where they
  differ (`{ "tools": ["mcp__app__handoff"], "issue": true }`), or accept
  the noise only at `prose`.
- **Leave it unmeasured** and read its use: whether the target is reached at
  all is still worth knowing.

### The check

| The rule says | Check |
|---|---|
| read X / load skill Z before doing Y (guide, skill) | `before`: the matcher for loading the target (`{ "skill": "z" }`, or `{ "tools": ["Read"], "file": "x\\.md$" }`) |
| do Y this way, not that way (tripwire) | `not`: the wrong variant of the situation's own call |
| when you do Y, also do W (tripwire) | `alsoInSession`: one matcher per companion step |
| never do Y (guardrail) | `never`, with `instead` |

A `before` check on a skill takes a Skill call or a Read of its SKILL.md (the
**used** count also takes any other file of the skill); a matcher asking for a Read also takes a file
printed through the shell (`cat x`, `sed -n 1,80p x`).

### How the gate runs a rule

On every tool call, `als gate` (PreToolUse) takes the active rules at `jit`
and `enforced` whose situation's `when` matches the call, and judges each
check against the session so far, read from the transcript:

- `before`: has a matching fact come earlier in this session?
- `not`: does this call match the forbidden variant?
- `never`: the call itself is the breach.

A `jit` rule that fails refuses the call once per session, with its title and
`followedMeans`; the retry goes through. An `enforced` rule refuses until the
check passes, and a guardrail's refusal says its `instead`. `alsoInSession`
can only be judged at the end, so it stays with the map. So a rule can only
be raised past `prose` once it has a trigger and a check the gate can judge,
and a trigger that is too broad at `prose` (a low rate) becomes a blocker at
`jit`.

### From proposal to measured rule

1. An agent proposes: situation, target, level, `check: null`, the finding as
   its first vote.
2. A person accepts, and in the same commit writes the `when` (if the
   situation has none) and the `check`, or a `followedMeans` saying why it
   can't be seen yet.
3. The map shows it from the next `als knowledge`: a rate, or its use while
   unmeasured.
4. A broken rule's next level is the fix: `prose` → `jit` → `enforced`.

## Not yet

Check results and tokens from engines other than Claude, a model per turn
(it comes from the run's settings, not the engine), the stats report, backfill
from the archived Claude transcripts, AGENTS.md lines generated from the
catalog, levels for engines other than Claude Code, and benchmarks.
