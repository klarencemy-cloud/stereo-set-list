# A song's place in its gig gets one module

Card 3 of the architecture review of 2026-12-23 (at `46ea51e`). Agreed with the user on 2026-12-23. A clean-up: nothing changes on screen.

## The problem

- `SongPage` works out the song's place in the gig itself: eight fields that can each be empty, an effect that loads the setlist, and rules for waiting and for a failed fetch. They can only be tested through the whole page.
- The address `/songs/ID?gig=ID` is built by hand in ten places. Two encode the gig id, eight don't.
- `gigSongs.ts` already holds one of those addresses (`stageEntry`) and what is sent along with it (`StageState`), with no tests of its own.

## Decisions

1. **One module, `src/app/components/songInGig.ts`, owns the place, how it is fetched, and the addresses.** How it is fetched: this phone's setlist first, however old, then the newer one; the old answer stays if the fetch fails; the songs before and after are fetched ahead.
2. **`SongPage` keeps what it does with the place:** the song bar's look (with `lastHadBar`, which only stops the controls jumping), the next song's key, the two effects that open stage on arrival and then forget the request, and connecting swipe, the bar and stage.
3. **One hook for the place, pure functions for the addresses.** The step from a setlist to a place stays private: only tests would use it.
4. **A song has a place or it doesn't:**

   ```ts
   useSongPlace(songId, gigId): { place: Place | null; waiting: boolean }

   interface Place {
     at: number; of: number;                                  // "2 of 3"
     title: string;                                           // for stage, when the song can't load
     note: string | null;
     breaks: string[];                                        // between this song and the next
     prev: { id: string; to: string } | null;                 // null: start of set
     next: { id: string; title: string; to: string } | null;  // null: end of set
   }
   ```

   `waiting` is true while there is no answer yet, which the bar tells apart from no place at all.
5. **Three address functions, used only where a gig can be involved:** `songPath(songId, gigId)`, `editSongPath(songId, gigId)` and `gigIdFrom(searchParams)`. A null `gigId` gives the plain address. The gig id is always encoded; real ids are UUIDs, so no address changes. The plain `/songs/ID` links (Songs list, Now playing, Original Songs) and the `/gigs/ID` links stay as they are.
6. **`stageEntry` and `StageState` move to `songInGig.ts`.** `gigSongs.ts` keeps `gigSongIds` and `songCountText`, which are about a gig's list.
7. **"Place" is a glossary term.**

## Must stay true

- Swipe, the song bar, stage running on to the next song, going back to its last slide, and offline look and work as before.
- With no place, stage gets the same empty `breaks` list on every render: a new one makes it cut the slides again.
- A failed fetch never takes away a place already showing.
- `src/sw` and `tests/sw` are not touched (another session is changing them).

## Tests

- **First, against the code as it was:** the pencil link keeps the gig; the edit form goes back to the song with the gig kept; a gig's only song shows "1 of 1" and no bar.
- **New, direct, `tests/app/songInGig.test.ts`:** first, middle, last and only song; titles, note and breaks; a deleted song skipped; not in the setlist; no gig; waiting; a failed fetch, with and without a setlist on this phone; an old setlist fetched again; changing gig; the songs before and after fetched ahead; the setlist loaded once while moving; the three address functions; `stageEntry` with and without songs.
- **Moved there from "setlist navigation" in `SongPage.test.tsx`:** no note when the gig has none; prefetches the next and previous songs; loads the setlist once while moving; keeps the next song while the setlist is fetched again; keeps it when the fetch fails; a song that isn't in the setlist; the gig can't be loaded.
- Every other song page test stays, all of stage's included.
