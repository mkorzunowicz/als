# Mockups

Reached from the `html` skill, step 1: 2-3 options of a UI change, side by side, for the user to pick one. The page answers one question ("which of these?"), so the options differ in the decision and match everywhere else.

## The options

- **2 or 3 options**, each a genuinely different answer (a sheet vs an inline row vs a separate screen), not one layout in three colours. When only one sensible answer exists, say so in the reply and mock that one.
- **Labelled `Option A`, `Option B`, `Option C`** with a short name ("Option A: Search in the header"). The later `AskUserQuestion` options use exactly these labels, in this order.
- Under each frame, two or three lines: what changes for the user, what it costs (a new screen, a native package, more taps), and a "Recommended" badge on the one you would pick.
- **Same content in every frame**: same data, same copy, same screen around the change. The eye should land on the difference.
- **States that matter for the decision**: empty, loading, an error, a long name, the keyboard open. Show them as a second small frame or a labelled strip under the option, only where they would change the pick.

## Layout of the page

- A header: `<h1>` naming the screen and the question, one sentence of context, and a light/dark toggle (a two-button segment that sets `data-theme` on `<html>`; the `prefers-color-scheme` default stays). Theme is the second thing the user checks, after layout.
- A row of option columns: `display: flex; flex-wrap: wrap; justify-content: center; gap: 24px`. At 390 px they stack, one option per screen height.
- **Phone frame**: `width: min(340px, 100%)`, `aspect-ratio: 1 / 2` (or a fixed height that fits the content), `border-radius: 34px`, 1 px border, `overflow: hidden`, a thin status bar strip at the top. Frames hold only the app's UI, drawn at 1:1 size: a 14 px label in the app is 14 px here.
- **Wide web** (when the user asked for it, or the change only exists there): a separate row below the phones with one browser-shaped frame per option, `width: 100%; max-width: 1024px`, its inner layout at ≥ 820 px (its real navigation and content column). Inside a 390 px viewer it scrolls in its own `overflow-x: auto` wrapper with the frame at `min-width: 900px`.
- No real interactivity beyond the theme toggle and, when a flow is the question, tapping through 2-3 steps of it (each step a sibling element shown by a radio or a small script).

## The product's tokens

Copy colours, radii, spacing and type sizes from the project's theme source (AGENTS.md names it; otherwise find the CSS variables, Tailwind config or theme module the UI imports). The files win over memory. Name them as custom properties on `:root`, light first and dark under `prefers-color-scheme`, plus `--page` and `--frame` for the area around the frames. With the toggle, repeat each block under `[data-theme="light"]` / `[data-theme="dark"]`.

- Font: the system stack when the product's font is not bundled; keep the sizes.
- Copy the nearest existing screen and mock its real header, titles and spacing around the change.
- For any colour not in the theme, read the component you are changing and use its literals.

## Frames by target

- **Phone**: the frame above.
- **Desktop window** (an Electron or native app): `width: 100%; max-width: 1100px; aspect-ratio: 16 / 10`, radius 10 px, a 28 px title bar with the platform's window controls (traffic lights on macOS, the three buttons on Windows) and the app's own menu or toolbar when it has one. Inside a 390 px viewer it scrolls in its own `overflow-x: auto` wrapper at `min-width: 900px`. Show the window at the size users actually run it, and a narrow-window state when resizing would change the pick.
- **Wide web**: the browser frame above.

## New brand surfaces

A surface with no sibling to copy (onboarding, an empty state with an illustration) is where intentional design matters most: ground it in what the product is, let one element be the memorable thing and keep the rest quiet, keep one accent. Everywhere else, fidelity to the product wins over invention.

## Checklist

- [ ] 2-3 options, each a different answer, labelled `Option A/B/C` with a name, one marked Recommended.
- [ ] Identical data and copy in every frame; only the decision differs.
- [ ] Tokens from the project's theme source; no colour outside the token set.
- [ ] Frames stack at 390 px with no sideways page scroll; a wide-web row scrolls in its own wrapper.
- [ ] Light and dark both styled; the toggle switches them.
- [ ] Each interactive-looking element in a frame is a real app element (no invented chrome).
