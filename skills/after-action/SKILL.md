---
name: after-action
description: After-action review that files what went wrong into the knowledge map's Inbox. Use when a task ends after a check failed and you fixed it, you edited a file you had already committed, you reverted, or the user corrected you.
---

An **after-action review**: what was supposed to happen, what happened, and the one rule that would have prevented the difference. It lands in the knowledge map's Inbox (`docs/agents/rules.json`) as a vote; a person decides what becomes a rule. You never edit AGENTS.md, a skill or a doc from here.

`als` below is `npx als` (a dev dependency), run from your checkout (a worktree included).

1. **Name the miss** in one or two sentences: the situation (what you were doing), what went wrong, and what fixed it. Write the cause, not the symptom: "skipped ui-pitfalls, so the modal lost its safe area", not "modal looked wrong". Done when a person who did not see the session could tell what to change.
2. **Read the live rules**: `als rules`. Done when you have either the id of a rule that already covers the miss (same situation, same doc or skill it points to) or a clear reason none does.
3. **File it, one vote per miss:**
   - A rule already covers it (followed or not): `als plus <id> --note "<the miss>"`. A +1 on an active rule says it failed again; that is the signal it needs to move from prose to just-in-time or enforced.
   - Nothing covers it: `als propose <new-id> --kind <tripwire|guide|skill> --situation <id> --target <doc or skill path> --title "<do Y>" --note "<the miss>"`. A situation not in the list gets `--situation-label "<what the agent is doing>"`. When it refuses because a rule already covers the situation and target, +1 that rule instead.
   Done when the command printed `proposed` or `+1`.
4. **Commit `docs/agents/rules.json`** on its own (`chore(als): …`), with the rest of your work or after it.
5. **Tell the user** in one line which rule you +1'd or proposed, linked to [the map](.agent/reports/als-knowledge.html) after `als knowledge` regenerates it.

A miss with no lesson (a flaky network call, a typo you caught at once) gets no vote; say so in your reply instead.
