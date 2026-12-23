# The app and the offline service worker agree on what a change makes out of date

Card 5 of the architecture review of 2026-12-23 (at `b3e15bf`). Agreed with the user on 2026-12-23.

## The fault

What a change makes out of date is stated twice: in the app (`src/app/api.ts`, read by `songCache.ts` and `listCache.ts`) and in the service worker (`src/sw/strategy.ts`). Every change in `api.ts` was run through the real `sw.ts` and the real server handlers:

| Change | Server really changed | App marks | Worker marks |
|---|---|---|---|
| Delete a song | song, songs list, its gigs, gigs list | the same, plus all other gigs | no gigs |
| Playlist import | songs list, reused song | the same | songs list only |
| 409 on a song or gig | that item and its list | the same | nothing |
| Rename a recording | its song, songs list | the same | every saved song |
| Open a recording's song (already linked) | nothing | that song, songs list | every saved song |
| Upload a recording part | songs list, after the last part | songs list | every saved song |

Marked too little, an older copy passes for current: 4 seconds into a slow signal it shows instead of the server's answer. After a 409 with the server 6 seconds slow, the next read showed the old song, although the 409 had carried the bandmate's version. Marked too much, a good copy waits for a weak signal for nothing.

## Decisions

1. **The rule stays in both places, and a test compares them.** A shared module makes the build split `sw.js` in two, which a classic worker can't load. A `?sw` import suffix avoids that but needs a type workaround, and the app would have to describe its changes by web address as the worker does. Too much for a low-impact fault. `FRESH_HEADER` and `AUDIO_PART_SIZE` are already kept in step by a test.
2. **On a 409 the worker saves the bandmate's version it carries as the copy, and marks only the list.** That version is exactly what a normal read returns, and the pages already keep it. When the 409 carries none (the gig was deleted meanwhile), the old copy is marked and kept.
3. **The worker marks exactly what the app does.**
   - Song delete: also every saved gig and the gigs list.
   - Playlist import: also each song returned.
   - Renaming a recording, or opening its song: that song and the songs list.
   - Uploading a part: the songs list only.
   - Deleting a recording: every saved song and gig, as now (neither side knows its song).
4. **Left out:** a list still loading while a change is saved is stored after it and loses its mark. That is about timing, not about which copies a change affects: a separate task.

## Must stay true

- `sw.js` stays one self-contained file, and `sw.ts` imports only from `./strategy`.
- Outdated copies are marked, never dropped: without signal they open the gig.
- Card 7's files are not touched: `SetlistEditor`, `GigPage`, `TracksPage`, `TrackPlayer`, `print.ts`.

## Tests

New `tests/sw/changes.test.ts`: the real app caches, the real `sw.ts` and the real server handlers, one row per change.

- The app and the worker treat the same copies as out of date.
- No saved copy that differs from the server passes for current.
- A new method in `api.ts` that the test doesn't list fails it.
- One named exception: starting an upload marks the songs list in the app only. Harmless, as nothing has changed yet.
- Fails first on seven rows: song delete, import, song 409, gig 409, and the three recording rows.

In `tests/sw/strategy.test.ts`, failing first:

- After a 409 the bandmate's version opens offline.
- A 409 without a version marks the old copy and keeps it.
- After a song delete a saved gig waits for a slow server, and still opens with no signal.
- The test that expects a rename to mark every song changes to match decision 3.
