---
name: mockup
description: Mockup of a UI change: 2-3 options side by side in phone, desktop-window or browser frames, an HTML page the user picks one from. Use before coding a visible UI change (a new screen or component, a changed layout or flow), and when designing a screen together.
---

Adapted from anthropics/skills@6e83444fface (Apache-2.0), made project-neutral.

The page answers one question ("which of these?"), so the options differ in the decision and match everywhere else. It renders through the `html` skill.

## Steps

### 1. Plan the options

Read [references/tokens.md](references/tokens.md) for how to take colours and tokens from the project's theme source, and the project's UI patterns guide if it has one. Then write in your working notes: each option's one-sentence idea, its name and its cost, the one you recommend, the states that change the pick, and the existing screen you copy around the change.

**Done when** each option is a different answer to the same question, and every frame's surroundings are named from a real screen.

### 2. Render it

Invoke the `html` skill and follow its steps from step 2 with this plan, writing `.agent/reports/<screen>-mockup.html`. Its check reads the checklist below; its reply follows "Reply" below.

**Done when** the `html` skill's step 5 is done.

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
- **Desktop window** (an Electron or native app): `width: 100%; max-width: 1100px; aspect-ratio: 16 / 10`, radius 10 px, a 28 px title bar with the platform's window controls (traffic lights on macOS, the three buttons on Windows) and the app's own menu or toolbar when it has one. Inside a 390 px viewer it scrolls in its own `overflow-x: auto` wrapper at `min-width: 900px`. Show the window at the size users actually run it, and a narrow-window state when resizing would change the pick.
- **Wide web** (when the user asked for it, or the change only exists there): a separate row below the phones with one browser-shaped frame per option, `width: 100%; max-width: 1024px`, its inner layout at ≥ 820 px (its real navigation and content column). Inside a 390 px viewer it scrolls in its own `overflow-x: auto` wrapper with the frame at `min-width: 900px`.
- No real interactivity beyond the theme toggle and, when a flow is the question, tapping through 2-3 steps of it (each step a sibling element shown by a radio or a small script).

## Reply

After the link: one or two lines per option in plain words (what it is, what it costs, which you recommend and why), then "tell me A, B or C". End the turn there: on a phone a question card covers the chat and hides the link, so the `AskUserQuestion` card comes in the next turn, after the user has looked (or they answer in text). Its options are labelled exactly as on the page: "Option A: …".

## Checklist

- [ ] 2-3 options, each a different answer, labelled `Option A/B/C` with a name, one marked Recommended.
- [ ] Identical data and copy in every frame; only the decision differs.
- [ ] Tokens from the project's theme source (per `references/tokens.md`); no colour outside the token set.
- [ ] Frames stack at 390 px with no sideways page scroll; a wide-web or desktop-window row scrolls in its own wrapper.
- [ ] Light and dark both styled; the toggle switches them.
- [ ] Each interactive-looking element in a frame is a real app element (no invented chrome).
