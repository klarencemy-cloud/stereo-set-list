---
paths:
  - "src/app/**/*.css"
  - "src/app/**/*.tsx"
  - "src/app/fonts/**"
  - "index.html"
  - "tests/browser/**"
---

# Look and layout

## Styles

- The styles are in `src/app/styles/`, imported by `src/app/styles.css` in an order that counts: where two rules are equally specific, the later file wins. A new file goes in that list.
- Colours, corners and the usual text sizes (12 to 20 px and titles) are variables in `src/app/styles/tokens.css`, the dark ones in the `prefers-color-scheme: dark` block right after. One written elsewhere in the stylesheets fails `tests/shared/styles.test.ts`, except colours on paper and Stage.
- The font, Rubik, is in `src/app/fonts/` (licence in `public/fonts/`). `index.html` names its files, which is how the service worker keeps them for offline.
- A chord sheet's look on screen, the song form's preview too, is in `chord-sheet.css`.
- Chord sheets (but for their section labels), Stage's slides and printed pages have fonts of their own, checked by `tests/browser/fonts.test.ts`.

## Something new that floats or stays in sight

- Give it its room in `styles/base.css` (`--floats-h`, `--under-topbar-h`; their defaults are in `tokens.css`, the calendar's own in `calendar.css`), so the keyboard never moves to something under it.
- Give it a test in `tests/browser/nothingLiesOver.ts`, which runs on every screen size, or in `nothingCovered.test.ts` when it is about one size only.
- A new page gets a line in `buttons.test.ts`.

## What `npm run check:covered` checks

It opens the built app over made-up data in this computer's Chrome, at four screen sizes, in light and in dark (`--project light` or `--project dark` for one of them). It fails when:

- anything lies over a button or text;
- a button on a main page squashes its icon, is too narrow for its words, reaches past the screen's side (at 360 and 375 px; the top bar and its menu at 900 and 960 px too, also in a wide font), or would look the same switched off;
- stage cuts a song into the wrong slides, hides its controls at the wrong time, or they don't fit the screen (`stage.test.ts`).

A test file runs from top to bottom, so the longest one decides how long the checks take: split one that grows past the others. Each screen size has its own `nothingCovered.<size>.test.ts` for that reason.
