# Diagram types

Reached from the `diagram` skill, step 2: read the section for the type you draw. Each type keeps the skin, the budget and the drawing rules of `SKILL.md`; a text diagram keeps the shapes and drops the colour.

## Architecture

Components and connections in one snapshot. Group by tier or trust boundary (renderer, main process, worker, backend) with zone rects (`--paper-2` wash, `--rule` border, a small label on a paper mask at top-left, 16 px above the first node). One flow direction, held. Accent on the integration point or the new component.

## Sequence

Messages between actors over time. Actors as boxes along the top (≤ 5; on a phone that is ≤ 4 at about 80 px apart), dashed lifelines down, messages as horizontal arrows top to bottom, never upward. Calls solid with a filled head; returns dashed with a filled head; fire-and-forget dashed with an open head. Activation bars (8 px wide) while an actor holds control. A branch (`alt` with ≤ 2 regions, `opt`, `loop`) is one framed fragment with its operator in a small tab and `[guard]` text; one fragment per diagram, no nesting. Accent on the one headline success message.

## Flow

Decision logic. Shape carries the kind: pill for start and end, rect for a step, diamond for a decision (≤ 3 exits, every exit labelled), small dot where branches merge. Top to bottom; Yes right, No down. Accent on the happy path or the one decision that matters.

## State

Rounded rects for states, a filled dot for start, a ringed dot for end. Every transition labelled `event [guard] / action` (drop the parts you do not need); self-loops above the state. A transition "from any state" is one note (`* → failed on timeout`), not an arrow per state. More transitions than twice the states means two machines. Accent on the state the reader should notice (usually the error or the done state).

## Data model

Entities as two-part boxes, name in the header, fields below in mono (`#` primary key, `→` reference). Lines join boxes with cardinality at each end (`1`, `N`, `0..1`) 10 px from the edge. Lay out so most lines are straight. Accent on the central entity. Read the entities from the schema source (an ORM model, SQL migrations, TypeScript types), not from memory.

## Deployment

Where things run. Zones are real boundaries (a region, a cloud account, a machine, the user's desktop), dashed borders; nodes are hosts or managed services with a type tag; inside a node, artifact chips with a version (`overlay 0.115.1`). Replicas are an `×3` badge on one node. Paths labelled with protocol and port (`HTTPS 443`, `WS`); a path that crosses a zone is `--link`. If no placement decision shows (which host, which zone, which version), it is an architecture diagram instead.

## Before / after

A change to a structure (a refactor, a deepening, a new seam): the same diagram twice, labelled `Before` and `After`, side by side and stacking at 390 px. Nodes that survive keep their position and size, so the eye lands on what moved; what the change removes is drawn `--muted` and dashed in Before, what it adds is accent in After. Pick the base from this file or one of the shapes below, which carry a module's depth (the `codebase-design` vocabulary):

- **Mass**: two rectangles per module, interface above implementation, heights to scale. Shallow: the interface nearly as tall as the implementation. Deep: a short interface over a tall implementation.
- **Cross-section**: horizontal bands for the layers a call passes through, thickness by how much each does. Before: many thin bands each doing little. After: one thick band named for the merged responsibility.
- **Call-graph collapse**: Before, a tree of calls as nested boxes. After, the same tree inside one module box, the now-internal calls `--muted` within it.
- **Seams and leaks**: a seam is a dashed line across the connectors it cuts; a dependency that crosses a seam it should not is `--danger`, labelled with what leaks.
