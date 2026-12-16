---
name: diagram
description: A diagram (architecture, sequence, flow, state, data model, deployment, before/after) as inline SVG on a phone-readable HTML page, or as a text diagram where only Markdown goes. Use whenever you draw one: in a design discussion, a report, an architecture review, a PR or issue body.
---

Adapted from cathrynlavery/diagram-design@8a6398c954b6 (MIT), made project-neutral: its Python checks, PNG export and Google Fonts are gone.

## Steps

### 1. Pick the medium

- **A page the user opens** (a design discussion, an explanation, a report, an architecture review): HTML, one page holding one or two inline SVG diagrams, rendered by the `html` skill.
- **Markdown that travels** (a PR or issue body, a commit message, a `.md` doc): a text diagram in a ```` ```text ```` block, read the same on GitHub and in any plain-text or phone Markdown viewer. See "Text diagrams".

**Done when** you can name the medium and, for HTML, the file it lands in (`.agent/reports/<subject>-<type>.html`).

### 2. Plan the diagram

Read the section of [references/types.md](references/types.md) for your type. Write in your working notes every node, every arrow with its label, and the one or two accent elements; then run the deletion pass below against it.

**Done when** the plan is within the budget and every node and arrow survives the deletion pass.

### 3. Render it

- **HTML**: invoke the `html` skill and follow its steps from step 2 with this plan. Its check reads the checklist below; its reply is the link, then the two or three findings that matter, in text, for a reader who never opens the file.
- **Text**: write the block where it goes, then read it against the checklist items that apply (deletion, budget, labels) and "Text diagrams".

**Done when** the `html` skill's step 5 is done, or the text block sits in its destination and passes the checks.

## When a diagram

Draw when the reader learns more from the picture than from a paragraph. A list of things is a table or bullets; a 3-column table that says the same is the table; one shape is a sentence.

**The best move is deletion.** Every node is a distinct idea (two that always travel together are one node), every arrow carries information the layout does not already show. Target density 4/10: complete, not crowded. Above 9 nodes it is two diagrams: an overview and a detail.

## Budget (per diagram)

| Limit | Value |
|---|---|
| Nodes | 9 |
| Arrows or transitions | 12 |
| Accent (focal) elements | 2 |
| Zones | 3 |
| Lifelines (sequence) | 5 |
| Entities (data model) | 8 |

## Skin

CSS variables, used through classes on SVG elements (`class="ink"`, `.ink { fill: var(--ink) }`):

| Role | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#FFFFFF` | `#07090B` | Page and node mask fill |
| `--paper-2` | `#F4F6F7` | `#12171B` | Node fill, zone wash |
| `--ink` | `#0A1E2A` | `#F2F5F7` | Names, main strokes |
| `--muted` | `#5F707B` | `#8C979F` | Default arrows, sublabels |
| `--rule` | `#E3E8EB` | `#2A343B` | Zone borders, lifelines |
| `--accent` | `#047857` | `#6EE7B7` | 1-2 focal elements only |
| `--accent-tint` | `rgba(16,185,129,.10)` | `rgba(16,185,129,.14)` | Focal node fill |
| `--link` | `#2563EB` | `#7AA2F7` | Calls across a network boundary |
| `--danger` | `#C2410C` | `#FF8A65` | A failure path, when the diagram is about one |

The accent is the product's primary colour (or a neutral blue), darkened for text contrast in light. **Accent marks the one or two things the reader must notice** (the new piece, the single point of failure, the happy path); everything else is ink and muted.

Type: names in the system sans, 12-13 px, weight 600. Technical strings (ports, paths, commands, table columns) in the system mono, 10-11 px, `--muted`. Arrow labels 10 px. Nothing under 10 px: the phone does not zoom an SVG that fits.

## Fitting a phone

- **Prefer top-to-bottom flow** with a `viewBox` about 360 wide: it fits 390 px with no scroll and keeps text at its drawn size. A left-to-right flow of more than three columns turns into a vertical one.
- When a diagram must be wide, put it in `<div style="overflow-x:auto">` and give the SVG `min-width` equal to its `viewBox` width, so it scrolls instead of shrinking its text below legibility. Say "scroll sideways" in the caption.
- Geometry on a 4 px grid: node sizes, gaps (24-40 between nodes), padding (8-16 inside).

## Drawing rules

- **Arrows first, boxes after**, so lines sit behind nodes. Each node starts with an opaque `--paper` rect under its styled rect so lines never show through.
- **Orthogonal connectors**: a straight line when both ends share x or y; otherwise right-angle elbows with rounded corners (`Q` curves, r = 8). A diagonal reads as a mistake.
- **Labels beside the line**, never on it: a `--paper` mask rect behind the text and a 6 px gap to the stroke; beside vertical segments, not across them. At most 14 characters.
- **No shared paths**: parallel connectors 12 px apart; connectors on one box edge get their own attach points; a crossing gets a small hop on the less important line. A connector passes behind no box that is not its end.
- Markers: define `arrow` (muted), `arrow-accent`, `arrow-link` once in `<defs>`; fill them with the class colours. Dashed (`5,4`) means optional, async or a return.
- Node: `rx="6"`, a small rectangular type tag (`API`, `DB`, `BOX`) when kinds mix, the name, an optional mono sublabel. Vary size by importance; identical boxes erase hierarchy.
- Legend, when shapes or colours need one: a strip under the diagram, outside the drawing area.
- Plain is the house style: no shadows, no glow, no gradients, radius 6-8 at most.
- Accessible: `<svg role="img" aria-labelledby="<slug>-title <slug>-desc">` with `<title id="<slug>-title">` first and a one-sentence `<desc>` about the content.

## Text diagrams

The same budget, deletion and labels, drawn in box-drawing characters in a ```` ```text ```` block:

- At most 60 columns, so a phone shows it whole; top to bottom flow, as on a page.
- Boxes `┌─┐ │ └─┘`, arrows `─▶ ◀─ ▼ ▲`, a dashed return `◀ ─ ─`; one blank line between rows of boxes.
- Emphasis is a word, not a colour: `(new)`, `(fails here)`, beside the one or two accent elements.
- A sequence is actors across the top and one message per line below:

```text
User          UI            Daemon
 │ choose      │              │
 │────────────▶│ prompt       │
 │             │─────────────▶│
 │             │◀ ─ ─ ─ ─ ─ ─ │ stream
```

## Checklist

- [ ] Can any node, arrow or label go without the reader losing something? Removed.
- [ ] Within the budget; over it, split into overview and detail.
- [ ] Accent on at most 2 elements; legend covers exactly the kinds used.
- [ ] Every connector orthogonal, labelled beside its line on a mask, no overlaps, no transit behind a box.
- [ ] Text ≥ 10 px at the size it renders on a 390 px screen.
- [ ] `role="img"`, `<title>` first, `<desc>` filled, ids prefixed with the slug.
- [ ] Every colour through a class or `style`, styled in both themes.
