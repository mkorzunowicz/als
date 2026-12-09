# Diagrams

Reached from the `html` skill, step 1: one HTML page holding one or two inline SVG diagrams. Condensed from diagram-design; its Python checks, PNG export and Google Fonts are gone.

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

## Types

**Architecture**: components and connections in one snapshot. Group by tier or trust boundary (renderer, main process, worker, backend) with zone rects (`--paper-2` wash, `--rule` border, a small label on a paper mask at top-left, 16 px above the first node). One flow direction, held. Accent on the integration point or the new component.

**Sequence**: messages between actors over time. Actors as boxes along the top (≤ 5; on a phone that is ≤ 4 at about 80 px apart), dashed lifelines down, messages as horizontal arrows top to bottom, never upward. Calls solid with a filled head; returns dashed with a filled head; fire-and-forget dashed with an open head. Activation bars (8 px wide) while an actor holds control. A branch (`alt` with ≤ 2 regions, `opt`, `loop`) is one framed fragment with its operator in a small tab and `[guard]` text; one fragment per diagram, no nesting. Accent on the one headline success message.

**Flow** (decision logic): shape carries the kind: pill for start and end, rect for a step, diamond for a decision (≤ 3 exits, every exit labelled), small dot where branches merge. Top to bottom; Yes right, No down. Accent on the happy path or the one decision that matters.

**State**: rounded rects for states, a filled dot for start, a ringed dot for end. Every transition labelled `event [guard] / action` (drop the parts you do not need); self-loops above the state. A transition "from any state" is one note (`* → failed on timeout`), not an arrow per state. More transitions than twice the states means two machines. Accent on the state the reader should notice (usually the error or the done state).

**Data model**: entities as two-part boxes, name in the header, fields below in mono (`#` primary key, `→` reference). Lines join boxes with cardinality at each end (`1`, `N`, `0..1`) 10 px from the edge. Lay out so most lines are straight. Accent on the central entity. Read the entities from the schema source (an ORM model, SQL migrations, TypeScript types), not from memory.

**Deployment**: where things run. Zones are real boundaries (a region, a cloud account, a machine, the user's desktop), dashed borders; nodes are hosts or managed services with a type tag; inside a node, artifact chips with a version (`overlay 0.115.1`). Replicas are an `×3` badge on one node. Paths labelled with protocol and port (`HTTPS 443`, `WS`); a path that crosses a zone is `--link`. If no placement decision shows (which host, which zone, which version), it is an architecture diagram instead.

## Checklist

- [ ] Can any node, arrow or label go without the reader losing something? Removed.
- [ ] Within the budget; over it, split into overview and detail.
- [ ] Accent on at most 2 elements; legend covers exactly the kinds used.
- [ ] Every connector orthogonal, labelled beside its line on a mask, no overlaps, no transit behind a box.
- [ ] Text ≥ 10 px at the size it renders on a 390 px screen.
- [ ] `role="img"`, `<title>` first, `<desc>` filled, ids prefixed with the slug.
- [ ] Every colour through a class or `style`, styled in both themes.
