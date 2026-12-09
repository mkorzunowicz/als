---
name: grill-with-docs
description: A relentless interview that sharpens a plan or design and records the decisions as glossary entries and ADRs as they land. Use when designing something together with the user, when they want to think a plan through, or when a decision or new issue comes out of the discussion.
---

Adapted from mattpocock/skills@58af1d77d729 `grill-with-docs` (MIT): the interview is `grilling`'s, the records are `domain-modeling`'s. Added: the trigger, and where the outcome goes.

1. **Offer it first** when the conversation turned into design and the user did not ask: one line saying what it does and that it records the decisions. Unattended, or when the user said to go ahead, start.
2. **Load `grilling` and `domain-modeling`** with the Skill tool and run them together: each answered question that settles a term goes to the glossary, each settled trade-off to an ADR, as it happens.
   **Done when** the user says the plan is sharp, or every open branch of the design has an answer or is listed as open.
3. **Route the outcome.** Work that came out of it goes to the tracker (`to-spec` when it is ready to build, an issue marked as a draft when it is not); a decision on how to build goes into the ADR; the glossary and ADRs are committed by the `commit` skill.
   **Done when** each decision has one home (ADR, glossary, issue) and the user has the links.
