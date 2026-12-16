# Where each skill comes from

Reviewed copies of upstream skills, changed where noted, plus our own. Licence
texts are in `LICENSES/`. A project that adopts als keeps its own
`.claude/skills/SOURCES.md` (see `ADOPT.md`).

| Skill | Source | Licence | Changed |
|---|---|---|---|
| code-review | mattpocock/skills@58af1d77d729 | MIT | issue tracker → the project's (`gh` by default) |
| codebase-design | mattpocock/skills@58af1d77d729 | MIT | no |
| diagnosing-bugs | mattpocock/skills@58af1d77d729 | MIT | no |
| domain-modeling | mattpocock/skills@58af1d77d729 | MIT | no |
| grilling | mattpocock/skills@58af1d77d729 | MIT | no |
| improve-codebase-architecture | mattpocock/skills@58af1d77d729 | MIT | report through `html` in `.agent/reports/`, drawings through `diagram`; no CDN, no Mermaid |
| perfect-docs | mattpocock/skills@58af1d77d729 | MIT | no |
| pr | mattpocock/skills@58af1d77d729 | MIT | opened with `gh` or the project's tool; text diagrams from `diagram` instead of Mermaid |
| prototype | mattpocock/skills@58af1d77d729 | MIT | no |
| research | mattpocock/skills@58af1d77d729 | MIT | no |
| tdd | mattpocock/skills@58af1d77d729 | MIT | no |
| to-spec | mattpocock/skills@58af1d77d729 | MIT | issue tracker → the project's (`gh` by default), `## Decisions` |
| wizard | mattpocock/skills@58af1d77d729 | MIT | no |
| writing-for-agents | mattpocock/skills@58af1d77d729 | MIT | no |
| html | anthropics/skills@6e83444fface (frontend-design) | Apache-2.0 | made project-neutral: the page renderer (page rules, check, link) and visual reports |
| mockup | anthropics/skills@6e83444fface (frontend-design) | Apache-2.0 | made project-neutral: phone, desktop-window or browser frames; renders through `html` |
| diagram | cathrynlavery/diagram-design@8a6398c954b6 | MIT | condensed for browser/phone; text diagrams for Markdown; renders through `html` |
| retro | mattpocock/skills@58af1d77d729 | MIT | reads the session from `als session`; files lessons by category and level; triggers for the stop hook |
| grill-with-docs | mattpocock/skills@58af1d77d729 | MIT | model-invoked: offered when designing together; routes decisions to ADR, glossary or issue |
| implement | mattpocock/skills@58af1d77d729 | MIT | model-invoked; routes through design note, tdd, checks, code-review, retro, pr |
| commit | ours (tsyk) | | |
