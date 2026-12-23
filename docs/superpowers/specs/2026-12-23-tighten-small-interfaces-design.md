# Tighten three small interfaces

Card 7 of the architecture review of 2026-12-23 (at `b3e15bf`). Agreed with the user on 2026-12-23. A clean-up: nothing changes on screen.

## The problem

- `SetlistEditor`'s `onChange` promises "resolves true when the save succeeded", and `BlurField` and `AddSongsPicker` wait for it. Its only caller, the gig page, sets a draft and always answers true, so the failure they handle can't happen.
- The text boxes repeat limits the server keeps in `LIMITS` in `repo.ts`: break label 100, setlist note 200, reference video title 200.
- `printableSong` repeats the "in the band key, or as written" rule of `shownSheet`.
- `TrackPlayer` and `TracksPage` hold the same lines for downloading a band recording.

## Decisions

1. **`SetlistEditor`'s `onChange` and `AddSongsPicker`'s `onAdd` are plain callbacks** that return nothing. `BlurField` reports the trimmed text, then goes back to showing the saved value. The two picker tests that describe a failing or slow save go: neither can happen.
2. **All of `LIMITS` moves, unchanged, to `src/shared/types.ts`**, beside the other limits both sides use. `repo.ts` and the three text boxes import it. Not only the three the boxes need: that would split the limits over two files.
3. **`printableSong` calls `shownSheet`.**
4. **`downloadTrack(track)` in `src/app/upload.ts`** loads the whole recording and saves it as a file, beside the file-name and loading code it uses. Each page keeps its own busy state and error message. `loadTrackUrl` is no longer exported.

## Must stay true

- Typed text in a break label or note is never lost, also when Save setlist fails: the gig page's draft holds it.
- An empty break label goes back to the old one; an empty note removes the note.
- The three boxes stop at 100, 200 and 200 characters, and the server refuses more.
- A sheet whose key can't be read prints as written.
- A download is named after the recording's title, and its temporary link is released after 10 seconds.
- Imports in `src/shared` end in `.js`.
- `api.ts`, `songCache.ts`, `listCache.ts` and `src/sw` are not touched (card 5).

## Tests

- **Gig page:** the failed-save tests for a note and a break label stay as they are. New: an empty break label goes back to the old one; the label and note boxes stop at 100 and 200.
- **Song form:** new: the video title box stops at 200.
- **Server:** the tests that refuse 101 and 201 characters stay.
- **`shownSheet`:** new, direct: a readable key, and one that can't be read. `printableSong`'s "as written" test stays.
- **`downloadTrack`:** replaces the `loadTrackUrl` test: parts joined in order, the file name, the link released after 10 seconds. The download tests of both pages stay.
