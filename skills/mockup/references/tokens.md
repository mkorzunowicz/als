# Mockup tokens

Reached from the `mockup` skill, step 1, and from the `html` skill's report reference for page and status colours: how to pull tokens from the project's theme source, and when to invent.

## The product's tokens

Copy colours, radii, spacing and type sizes from the project's theme source (AGENTS.md names it; otherwise find the CSS variables, Tailwind config or theme module the UI imports). The files win over memory. Name them as custom properties on `:root`, light first and dark under `prefers-color-scheme`, plus `--page` and `--frame` for the area around the frames. With the toggle, repeat each block under `[data-theme="light"]` / `[data-theme="dark"]`.

- Font: the system stack when the product's font is not bundled; keep the sizes.
- Copy the nearest existing screen and mock its real header, titles and spacing around the change.
- For any colour not in the theme, read the component you are changing and use its literals.

## New brand surfaces

A surface with no sibling to copy (onboarding, an empty state with an illustration) is where intentional design matters most: ground it in what the product is, let one element be the memorable thing and keep the rest quiet, keep one accent. Everywhere else, fidelity to the product wins over invention.
