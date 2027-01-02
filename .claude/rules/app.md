---
paths:
  - "src/app/**/*.ts"
  - "src/app/**/*.tsx"
  - "src/sw/**"
  - "src/shared/**"
  - "tests/app/**"
  - "tests/sw/**"
  - "vite.config.ts"
---

# The app

`api.ts` is the fetch wrapper. Hooks such as `useAutoscroll`, `useWakeLock`, `useFontSize` and `useSwipe` are in `components/`.

## Saving

- `save` from `useShownRecord` resolves `true` or `false`.
- A page whose sheets each change something uses `components/usePageSend.ts`: which sheet is open, one change at a time, where it is said how that went, and the focus once a sheet is closed.
- A single form uses `useSend`, and keeps a conflict as one value: the message together with what is stored now.
- The song form, the event form, Edit setlist and Import Playlist save from `components/SaveBar.tsx`: a form's heading with its Cancel and Save, and what to do first when that isn't said at a field of its own. The two forms say at their top why a save failed; Edit setlist and Import Playlist say it in their bar, since the top of the page can be out of sight there.
- The gig's page and Import Playlist both get the gig from `components/useShownGig.ts`.

## Questions

- Nothing uses the browser's own question box (`window.confirm`); `tests/shared/noBrowserQuestions.test.ts` checks. Only reloading or closing the tab still shows it.
- A page has one `components/useQuestion.tsx`. Everything on it asks through that (its print editor and metronome too, by getting its `ask`), so it never asks two things at once. It hands `question.open` to `useShownRecord`'s `held` when the answer changes the record on show.
- Leaving with unsaved changes is asked by `components/useUnsavedChanges.ts`.
- A question that closes with its answer is a `QuestionSheet`. `questions.ts` has the words for leaving and throwing away and the patterns for deleting and replacing; the rest is written where it is asked.
- One that stays open while the server answers, or asks for something too, is an `ActionSheet` (the calendar, categories, HQ and account pages).
- The exception is `StageSavePanel`, which asks inside its own panel.
- Tests answer with `tests/app/question.ts`.

## Song tools

`components/SongTools.tsx` is the bar at the bottom of a song's page (`SongTools`) and what opens in it (`SongPads`). From 900 px the same component is a panel beside the song, where nothing folds (`folding.stands`): a tool added to one is in both. `useFolding.ts` opens and folds the bar; `songInGig.ts` finds the songs around it. Scrolling the page folds it, unless the app does that (`pageMoved`), so a Chrome check presses what is inside through `pressSongTool`, which works on both, and looks at the open bar alone.

## Embedded players

The Spotify original recording and the YouTube reference video share one look and one set of rules: the same "needs internet" line when offline, a link to open it on the service itself whenever the player is showing, the same card spacing. The reference video bar starts closed, and its link opens with it.

## Audio tools

- `tuner/` and `metronome/` are the `/tools` page's. The maths (`pitch.ts`, `schedule.ts`) is pure and unit-tested; Web Audio and microphone code lives in the `use*` hooks, with shared helpers in `audio.ts`.
- The song page's `SongMetronome` reuses the Tools metronome's controls, on that phone only, but never shares its tempo: each song starts at its own saved tempo.

## Calendar

`pages/CalendarPage.tsx` is the page. `calendarItems.ts` puts gigs and events in one order, `calendarPlace.ts` remembers where the calendar was left and holds what links to it carry, `calendarScroll.ts` works out where the list scrolls to. The rules for events and categories, which the server checks too, are in `src/shared/calendar.ts`.

## Offline

- `offline.ts` and `songCache.ts` keep songs on the device.
- `src/sw/` is a second Vite entry, emitted as `/sw.js`. `sw.ts` must import only from `./strategy`, so the build makes one self-contained classic-worker file. Caching logic goes in `strategy.ts`, where it can be unit-tested.

## Tests

Vitest with `globals: true`. `tests/app/` runs under jsdom (`tests/app/setup.ts`, whose `quickReload.ts` keeps `vi.resetModules` fast), `tests/browser/` in a real Chrome, everything else in node.
