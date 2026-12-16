# AGENTS.md - {{PROJECT}} Dev Guide

{{ONE_PARAGRAPH: what the product is, who uses it, how it runs (processes, targets, where it ships). Name the glossary if there is one; new prose uses its words.}}

## Done
**Green** = {{CHECK_COMMANDS}} show no new failures against the baseline you recorded before changing anything (pre-existing failures are not yours; moved ones are not either). `{{GREEN_RECORD}}` before your first edit, `{{GREEN}}` after: it runs them all and prints only new and fixed failures. Run a check unpiped, or with `set -o pipefail`: `npm test | tail` reports tail's exit code, so a failing run reads as passing. Hand long runs to the `checks` agent so their output stays out of the chat.

## Tripwires
Each is *condition → required action*, written as what to do. Many are also rules in `docs/agents/rules.json`, which `als gate` applies at the moment they fire; what must never happen is a guardrail there, whose refusal says what to do instead.
- **Building or changing code** (a request, a spec or an issue) → the `implement` skill.
- **Designing something together** (a plan, a feature, a design question the user wants to think through) → offer the `grill-with-docs` skill: it interviews until the decisions are sharp and records them as glossary entries and ADRs; decisions that become work go to the tracker.
- **A bigger architectural decision** (a new module boundary, a cross-cutting refactor, where a seam goes) → the `codebase-design` skill for the words, and `improve-codebase-architecture` to survey the options before choosing.
- **Backlog work** (adding, refining, closing an item) → {{TRACKER: e.g. GitHub issues labelled `backlog`, through `gh`}}. Refinement answers go into the issue body under "Decisions".
- **Opening a PR** → `code-review` first; its description follows the `pr` skill. A PR for an issue names every issue it finishes (`Closes #N`), or the merge leaves them open.
- **Any git write** (commit, push, tag) → {{GIT_WRITE: plain git, or the project's wrapper}}. Commit messages follow the `commit` skill.
- **Creating a file, component or module, or giving an existing one a new concern** → write its three-line design note in your reply before coding: **owner** (who it serves), **interface** (what callers see), **deletion test** (what breaks if it is removed). The `codebase-design` skill has the words.
- **A UI change the user will see** (new screen or component, changed layout or flow) → before coding, a self-contained HTML mockup (`mockup` skill) with 2-3 options side by side, saved under `.agent/reports/` and linked; the user picks one. Skip for fixes that restore the intended look and for a design the user already gave.
- **Drawing a diagram** (a design discussion, a report, an architecture review, a PR or issue body) → the `diagram` skill: SVG on an HTML page, or a text diagram where only Markdown goes.
- **Adding a dependency** → say what it costs (size, native build steps, licence, maintenance) and offer the standard-library or existing-dependency alternative when one comes close; ask before adding one with native code.
- **A word in the request matches no file, symbol or doc** → ask with your best readings ("Did you mean X?") before any development; one clear reading (an obvious typo) → proceed.
- **A lesson** (a check failed and you fixed it, you edited a file you had already committed, you reverted, or the user corrected you) → the `retro` skill before you finish.
- **Writing a doc an agent reads** (AGENTS.md, a skill, `docs/agents/`) → the `writing-for-agents` skill.
- **Writing or changing a UI test** (drop this line when the project has none) → address elements by testID; a step that has to route around the app (a longer wait, a forced click, a retry) has found a defect: fix the app or file it, and make the test assert what the user needs.
- **Deploying anything** → {{DEPLOY_GUIDE: the doc that says how}}; name the target (dev, staging, prod) first, and get a fresh yes for each production action.
- **A change to what is reachable without a token, or where secrets live** → update {{SECURITY_DOC: e.g. docs/security.md}} in the same change.
{{STACK_TRIPWIRES: one line per stack hazard from the stack guides, e.g. "Changing IPC between main and renderer → ..."}}

## Ask or proceed
Irreversible, outward-facing, or an ambiguous term → ask. Otherwise pick the smaller, reversible change, state the assumption in one line, and carry on.

## Read before working on
{{READ_BEFORE: one line per guide, "**Area** → [`docs/agents/<guide>.md`](docs/agents/<guide>.md)". The stack guides from `adopt` go here.}}

## Code
{{CODE: layout (what lives where and what may import what), naming, error handling, logging. Only what a linter or the code itself does not already say.}}

## Testing
- **Test first** (`tdd` skill): write it, watch it fail for the right reason, then make it pass.
- **Test through the interface** and test the caller too: a pure function extracted only for testing leaves the real bugs in how it is called.
{{TEST_RUNNERS: which runner covers what}}

## Secrets
Secrets reach code through the environment ({{SECRET_STORE: e.g. `.env`, the OS keychain, the CI secret store}}). To check whether one is set, ask the user to run a command that reports only `set` or `missing`; to show a file's shape, read its `.example`. Reading secret-bearing files ({{SECRET_FILES: `.env`, `.env.*`, `*.pem`}}) is a guardrail at the gate.

## Commits
- **Message** → the `commit` skill (Conventional Commits, a body saying why).
- **Stage only what belongs together**: with unrelated work in the tree, stage hunks, not whole files.

## Reporting back
Terse; name the files you changed with one reason each; quote the key line of an error and say what it means. Last thing in every reply: a **TL;DR of at most two sentences** (what happened, what is left).
