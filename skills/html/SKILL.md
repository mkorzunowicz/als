---
name: html
description: Single-file HTML pages the user opens in a browser or a phone viewer. Use for a UI mockup with options to pick from, a diagram (architecture, flow, sequence, state, data model, deployment), or a visual report.
---

Adapted from anthropics/skills@6e83444fface (Apache-2.0) and cathrynlavery/diagram-design@8a6398c954b6 (MIT), made project-neutral.

The page is opened from a markdown link in your reply, on a desktop browser or on a **phone** (about 390 px wide, often in dark mode). It has to read well on both, so it is built phone first and widens.

## Rules for every page

- **One file, offline.** CSS in one `<style>`, drawings as inline SVG, script inline and only when the page needs it (a theme toggle, a tab). Every asset ships inside the file; fonts are the system stacks: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif` and `ui-monospace, Menlo, Consolas, monospace`. The viewer has no network you can count on and no address to resolve relative paths against.
- **Phone first.** Starts with `<!doctype html>`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width,initial-scale=1">`. At 390 px nothing scrolls the page sideways: columns wrap or stack (`flex-wrap`, `grid-template-columns: repeat(auto-fit, minmax(…, 1fr))`), and anything that must stay wide (a table, a wide SVG) scrolls inside its own `overflow-x: auto` wrapper. Body text 14-16 px, nothing under 11 px; tap targets 44 px.
- **Both themes.** Colours live in CSS custom properties: light values on `:root`, dark values in `@media (prefers-color-scheme: dark)`, plus `<meta name="color-scheme" content="light dark">`. In SVG, colour through classes or `style` (`.ink { fill: var(--ink) }`), since a `fill="var(--x)"` attribute does not resolve.
- **Real content.** Real labels, real copy, real numbers from the task; placeholder text hides the decision the page exists for. The `<title>` and the `<h1>` name the subject.
- **Saved under `.agent/reports/`, relative to the checkout you work in,** as `<subject>-<kind>.html` (`users-search-mockup.html`, `relay-sequence.html`). The viewer looks for a link in the chat's own checkout first (a worktree chat's included), then in main.

## Steps

### 1. Pick the branch and read its reference

| The page is… | Read |
|---|---|
| A UI change to choose between: 2-3 options in phone or window frames (the AGENTS.md mockup tripwire) | [references/mockups.md](references/mockups.md) |
| A diagram: architecture, sequence, flow, state, data model, deployment | [references/diagrams.md](references/diagrams.md) |
| A visual report: findings, a comparison, a status, numbers | [references/visual-pages.md](references/visual-pages.md) |

A report that carries a diagram reads both. Charts of data also go through the `dataviz` skill.

**Done when** the matching reference is read in full and you can name the branch's budget (options, nodes, sections) for this page.

### 2. Plan in a few lines

Write the plan in your working notes before any markup: the content (each option's one-sentence idea, or each node and arrow, or each section's claim), the tokens (the project's theme, per `mockups.md`, for anything inside the product; the diagram skin otherwise), and the one thing the reader should see first.

Then hold it against the generic defaults: identical cards in a row, a gradient hero, an ALL-CAPS eyebrow over every heading, `A · B · C` meta strings, numbered `01 / 02` markers on content that is no sequence, glow on dark. Each one stays only where the content asks for it; say what you changed.

**Done when** every element in the plan earns its place: removing any one of them would lose information the reader needs.

### 3. Write the file

Write the whole page in one `Write` call to `.agent/reports/<slug>.html`.

**Done when** the file exists at that path.

### 4. Check it

There is no browser here; check the source. Run:

```sh
node -e '
const s=require("fs").readFileSync(process.argv[1],"utf8"),p=[];
if(!/^<!doctype html>/i.test(s.trim()))p.push("no doctype");
if(!/name=["\x27]?viewport/.test(s))p.push("no viewport meta");
if(!/prefers-color-scheme/.test(s))p.push("no prefers-color-scheme");
for(const m of s.matchAll(/(?:src|href|xlink:href)\s*=\s*["\x27]?(?:https?:)?\/\/[^"\x27\s>]+|url\(\s*["\x27]?(?:https?:)?\/\/[^)]+|@import[^;]+/gi))p.push("external: "+m[0]);
const b=s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi,"");
for(const t of["div","section","svg","g","table","ul","figure","button","p"]){const o=(b.match(new RegExp("<"+t+"[\\s>]","gi"))||[]).length,c=(b.match(new RegExp("</"+t+">","gi"))||[]).length;if(o!==c)p.push(`<${t}> ${o} open, ${c} closed`)}
console.log(p.length?p.join("\n"):"ok")' .agent/reports/<slug>.html
```

Then read the file back once against the checklist of its reference, and do the 390 px arithmetic by hand: every fixed width (a phone frame, an SVG `min-width`, a table) either fits in 390 minus the page padding or sits in its own scroller.

**Done when** the script prints `ok`, and every item of the reference's checklist holds or is fixed.

### 5. Reply with the link

The link goes in the **final text of the reply, after the last tool call**, so it lands in a message the user sees: `[Users search: three options](.agent/reports/users-search-mockup.html)`. Write each link once, in that final text.

- **Mockups and anything the user picks from:** link first, then one or two lines per option in plain words (what it is, what it costs, which you recommend and why), then "tell me A, B or C". End the turn there. On the phone a question card covers the chat and hides the link, so the `AskUserQuestion` card comes in the next turn, after the user has looked (or they answer in text). Its options are labelled exactly as on the page: "Option A: …".
- **Diagrams and reports:** link, then the two or three findings that matter, in text, for a reader who never opens the file.

**Done when** the reply's final text holds the link to the file written in step 3 and the turn ends without a question card over it.
