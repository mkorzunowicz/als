# Visual reports

Reached from the `html` skill, step 1 (a report): findings, a comparison, a status or a set of numbers, laid out for a phone. A report earns HTML over Markdown when it needs a table that would wrap badly, side-by-side comparison, colour-coded status, a diagram or a chart; otherwise write the `.md`.

## Shape

- **The answer first.** Under the `<h1>`, a short block with the conclusion in one or two sentences and what the user needs to do, if anything. Everything below supports it.
- **Sections in order of what the reader needs**, each with an `<h2>` that states its claim ("Startup is 1.2 s cold, 0.3 s warm"), not its topic ("Benchmarks").
- One column, `max-width: 720px; margin: 0 auto; padding: 16px`. Body 15-16 px, line-height 1.5, lines under 80 characters.
- Detail the reader may skip goes in `<details><summary>`; it works without script and keeps the page short on a phone.

## Pieces

- **Tokens**: CSS custom properties from the project's theme source (see the `mockup` skill's [references/tokens.md](../../mockup/references/tokens.md)) for page, card, text and status (`--bg`, `--card`, `--border`, `--text`, `--text-2`, `--primary`, `--success`, `--warning`, `--error`), light and dark.
- **Tables**: in an `overflow-x: auto` wrapper; first column sticky (`position: sticky; left: 0; background: var(--bg)`) when there are more than three columns; numbers right-aligned with `font-variant-numeric: tabular-nums`. A table of more than five columns on a phone usually reads better as one card per row.
- **Comparisons** (option A vs B, before vs after): a grid of two or three columns that collapses to one at 390 px (`grid-template-columns: repeat(auto-fit, minmax(260px, 1fr))`), the same rows in the same order in each.
- **Status**: a small chip with a word and a colour (`ok`, `failing`, `pending`), never colour alone (`--success`, `--warning`, `--error` on `--card`).
- **Numbers**: a big figure only for the one number the report is about; the rest sit in tables.
- **Code, paths, commands**: `<code>` / `<pre>` in the system mono, `--card` background, `overflow-x: auto`, `white-space: pre`.
- **Links** to files, PRs or other pages: relative paths for files in the project (`.agent/reports/other.html`), full URLs for PRs and issues. Each one names its target.
- **Diagrams**: drawn by the `diagram` skill. **Charts**: inline SVG in this file, keeping the skin and 390 px rules.

## Checklist

- [ ] The conclusion is readable without scrolling on a 390 px screen.
- [ ] Every `<h2>` states a claim.
- [ ] Every wide element scrolls in its own wrapper; no sideways page scroll.
- [ ] Status carries a word as well as a colour; both themes styled.
