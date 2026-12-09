---
name: retro
description: Retrospective on a coding session that turns each lesson into a fix in the agent's environment, filed in the knowledge map. Use when a session hit a failing check it then fixed, rework on a committed file, a revert or a correction from the user; when the stop hook asks for it; or when the user asks for a retro or lessons.
---

Adapted from mattpocock/skills@58af1d77d729 `retro` (MIT): its categories and the rule that a mechanical mistake gets a check, not a sentence. Added: the session is read from `als`, and each lesson is filed in the project's rule catalog (`docs/agents/rules.json`), where the knowledge map measures whether the fix worked. A person accepts what becomes a rule.

A **lesson** is a change to the **environment** (a check, a gate, a doc, a pointer, a tool) that would have stopped the miss from happening, for any agent, next time. "Be more careful" is no lesson.

## Steps

1. **Load `writing-for-agents`** with the Skill tool, unless this session already did: every fix you propose is read by an agent.
   **Done when** it is in this session.

2. **Read the session**: `npx als session` (the latest; `npx als session <id>` for another) prints each tool call with how it went, and the session's checks, rework and reverts. Read the chat for the why where the timeline shows only the what.
   **Done when** each failed check, reworked file, revert and user correction in the session has its cause named in one sentence.

3. **Sort each cause** into one category, then a level:

   | Category | When |
   |---|---|
   | `navigation` | finding the right file or doc took long; a hidden dependency between files |
   | `checks` | a lint rule, type, test or filesystem check could have caught the mistake, or the check exists but is not wired |
   | `standards` | the reviewer should enforce a judgement call it missed |
   | `agents-md` | an AGENTS.md line belongs in a skill, a guide or a check instead |
   | `tool-economy` | an expensive or noisy tool call; a tool that wastes tokens |
   | `no-op` | a steering line that changes nothing |
   | `information-access` | the agent could not see what it needed (logs, a service, a state) |
   | `skipped-rule` | a rule on the map was there and was not followed |

   The **level** is where the fix lives:
   - `enforced`: a **mechanical** mistake (a fixed pattern, a banned call, a file location) gets a deterministic check: a lint rule, a test, a hook, or a catalog rule whose `level` is `enforced`, which `als gate` refuses before the call. Default to this.
   - `jit`: a judgement call tied to a moment the gate can see (an edit to these files, a PR, a commit) gets a catalog rule at `jit`: refused once, with the reason, at that moment.
   - `prose`: a judgement call with no such moment goes into a guide, a skill or `CODING_STANDARDS.md`; AGENTS.md holds only pointers.

   A `skipped-rule` that was already `prose` is the signal to move it to `jit`; one already at `jit` moves to `enforced`. Read `npx als timeline <id>` first: a change made days ago may not have had its sessions yet.

   A lesson that something must never happen becomes a **guardrail**: `--never` with `--instead "<what to do>"`, so the gate refuses the call and says the alternative. Any prose for it, in AGENTS.md or a guide, names the action to take.

   **Done when** each cause has one category and one level, and every `prose` one says why no check or gate can see it.

4. **File each lesson**: read `npx als rules`, then
   - a rule already covers it (same situation, same target): `npx als plus <id> --category <c> --note "<cause, one or two sentences>"`;
   - nothing covers it: `npx als propose <id> --kind <tripwire|guide|skill> --level <l> --category <c> --situation <id> --target <file the fix lives in> --title "<do Y>" --note "<cause>"`. A situation not in the list gets `--situation-label "<what the agent is doing>"`; a `checks` lesson filed as `prose` needs `--why-prose`.

   **Done when** every cause from step 2 printed `proposed` or `+1`, or is listed in your reply as having no lesson (a flaky network call, a typo caught at once).

5. **Commit** `docs/agents/rules.json` on its own (`chore(als): …`) and **report** to the user, most severe first: the cause, its category and level, and the rule id; then `npx als knowledge` and link `.agent/reports/als-knowledge.html`.
   **Done when** the commit exists and the user has the list and the link.

## Reference

**Implementation and review.** Every change goes through an implementer (most context pressure: exploring, writing, debugging) and a reviewer (least: it gets a diff). Standards are the reviewer's to enforce, so a judgement-call lesson lands in what the reviewer reads (`code-review`'s sources, `CODING_STANDARDS.md`), not in what the implementer carries.

**Where fixes live.** AGENTS.md is in every agent's context: pointers only. Skills carry procedures (their description is always loaded, so it must name its triggers). Guides under `docs/agents/` carry reference, reached by a pointer. The catalog makes a rule act (`jit`, `enforced`) and measures it (all levels).
