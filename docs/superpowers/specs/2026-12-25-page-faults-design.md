# Pages leave you where you are, and say failures in plain words

Two suspected faults from the architecture review. Both reproduced against `741a709` with a throwaway test; agreed with the user on 2026-12-25.

## The faults

- **Pulled away.** Opening a recording that has no song page yet (`TracksPage`), creating a gig (`GigsPage`) and deleting a gig (`GigPage`) navigate once the answer comes, also when the person has gone to another page meanwhile. On a form with unsaved changes, the warning about leaving pops up by itself.
- **Cancel during Create gig.** Cancel closes the form, but the gig is created anyway and opened.
- **Raw technical text.** With no signal at all the words are plain. When the signal drops partway through an answer, or a web page comes back instead of data, the browser's own error text shows ("network error", "Unexpected token '<'…"): on `TracksPage`, in `PlaylistImport` and `TrackPlayer`, and for every list from `listCache.ts`.

## Decisions

1. **After leaving, nothing moves and nothing is said**, whether it worked or failed. The three pages use `useHere`, as `EventFormPage` does; on `GigPage`, where another gig can open on the same page, through `stillOpen` of `useShownRecord`, before `allowNavigation()` too.
2. **Cancel on the New gig form is off from Create gig until the answer.** After a failure it works again, and everything typed is still there.
3. **The places below use `failureOf`.** After "You need a connection to":
   - lists: "see the songs", "see the gigs", "see the original songs", "see the events", "see the categories"
   - `TracksPage`: "upload a recording", "download a recording", "rename a song", "open a song", "delete a song"
   - `TrackPlayer`: "download a recording"
   - `PlaylistImport`: "load a playlist"
   - `GigsPage`: "create a gig" (added after the review of PR #81, so the page speaks with one voice)
4. **The upload's own refusals stay word for word** ("Only mp3 files", "That file is over 25 MB"), through the existing `Told` and `explain`.

The site's own reasons still show as they are.

## Out of scope

- The gig page and song form keep "Can't reach the server…" with no signal.
- `SongFormPage` looks like it has both faults. Not reproduced, and being worked on elsewhere.
- No edits to `SongFormPage`, `EventFormPage`, `CategoriesPage`, `StageView`, `src/shared/stage.ts`, `api.ts` or `netlify/functions`.
