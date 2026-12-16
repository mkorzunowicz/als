---
name: html
description: Single-file HTML pages read in a browser or phone viewer: the page rules, the source check, the reply link. Use for a visual report (findings, a comparison, a status, numbers), and from the `mockup` and `diagram` skills, which render through it.
---

Adapted from anthropics/skills@6e83444fface (Apache-2.0), made project-neutral.

The page is opened from a markdown link in your reply, on a desktop browser or on a **phone** (about 390 px wide, often in dark mode). It has to read well on both, so it is built phone first and widens.

This skill renders; what goes on the page is the caller's. A mockup comes from the `mockup` skill, a diagram from the `diagram` skill, each with its plan, its checklist and its reply; they start at step 2. A visual report starts at step 1.

## Rules for every page

- **One file, offline.** CSS in one `<style>`, drawings as inline SVG, script inline and only when the page needs it (a theme toggle, a tab). Every asset ships inside the file; fonts are the system stacks: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif` and `ui-monospace, Menlo, Consolas, monospace`. The viewer has no network you can count on and no address to resolve relative paths against.
- **Phone first.** Starts with `<!doctype html>`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width,initial-scale=1">`. At 390 px nothing scrolls the page sideways: columns wrap or stack (`flex-wrap`, `grid-template-columns: repeat(auto-fit, minmax(…, 1fr))`), and anything that must stay wide (a table, a wide SVG) scrolls inside its own `overflow-x: auto` wrapper. Body text 14-16 px, nothing under 11 px; tap targets 44 px.
- **Both themes.** Colours live in CSS custom properties: light values on `:root`, dark values in `@media (prefers-color-scheme: dark)`, plus `<meta name="color-scheme" content="light dark">`. In SVG, colour through classes or `style` (`.ink { fill: var(--ink) }`), since a `fill="var(--x)"` attribute does not resolve.
- **Real content.** Real labels, real copy, real numbers from the task; placeholder text hides the decision the page exists for. The `<title>` and the `<h1>` name the subject.
- **Saved under `.agent/reports/`, relative to the checkout you work in,** as `<subject>-<kind>.html` (`users-search-mockup.html`, `relay-sequence.html`). The viewer looks for a link in the chat's own checkout first (a worktree chat's included), then in main.

## Steps

### 1. Plan a report

Read [references/visual-pages.md](references/visual-pages.md) in full. Write the plan in your working notes before any markup: each section's claim, the tokens (per `visual-pages.md`), and the one thing the reader should see first. A diagram in the report is drawn by the `diagram` skill.

**Done when** every section has a claim and the conclusion fits in two sentences.

### 2. Hold the plan against the generic defaults

Identical cards in a row, a gradient hero, an ALL-CAPS eyebrow over every heading, `A · B · C` meta strings, numbered `01 / 02` markers on content that is no sequence, glow on dark. Each one stays only where the content asks for it; say what you changed.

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

Then read the file back once against the caller's checklist (the `mockup` or `diagram` skill's, or `visual-pages.md`'s for a report), and do the 390 px arithmetic by hand: every fixed width (a phone frame, an SVG `min-width`, a table) either fits in 390 minus the page padding or sits in its own scroller.

**Done when** the script prints `ok`, and every item of the caller's checklist holds or is fixed.

### 5. Reply with the link

The link goes in the **final text of the reply, after the last tool call**, so it lands in a message the user sees: `[Relay: the reconnect sequence](.agent/reports/relay-sequence.html)`. Write each link once, in that final text. What follows the link is the caller's reply rule; for a report, the two or three findings that matter, in text, for a reader who never opens the file.

**Done when** the reply's final text holds the link to the file written in step 3, followed by what the caller's reply rule asks for.
