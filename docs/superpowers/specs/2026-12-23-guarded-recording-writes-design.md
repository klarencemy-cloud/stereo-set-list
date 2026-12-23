# Every change to a stored band recording goes through `modify`

Card 4 of the architecture review of 2026-12-23 (at `8ef2ee3`). Agreed with the user on 2026-12-23.

## The fault

`modify` in `netlify/functions/lib/repo.ts` re-reads and retries, and returns null if the record is gone. Three plain writes of a recording went around it. All of this was reproduced against `0006ac7` with a throwaway script:

- **A deleted recording comes back**, without its audio, when it is deleted at the same moment as a rename (`renameTrack`), a change to its song's title (`updateSong`), or the linking of a recording whose song already exists (`linkTrackSong`).
- **A rename is lost** when it lands during that same linking.
- **A link is lost** when a recording is linked to its song during a rename.

## Decisions

1. **Rename, recording deleted meanwhile:** answers "track not found" (404), as when it was already gone.
2. **Song title save, recording deleted meanwhile:** the save succeeds and the recording stays deleted.
3. **Link to a song that already exists, recording deleted meanwhile:** answers "track not found". The song is left alone: it may hold chords someone added. It can be deleted by hand.
4. **Out of scope, listed in the PR as known:** titles that end up different. `modify` alone doesn't cure either case, and the next rename does.
   - A song title save and a rename at the same moment can leave the song with one title and the recording with the other.
   - Renaming a recording not yet linked to its song can leave the song with the old title: a song that already exists always, a new one only if someone opens the recording during the rename.

## Changes, only in `repo.ts`

- `linkTrackSong`, song exists: `modify` sets only `songId`.
- `updateSong`: `modify` sets only `title`.
- `renameTrack`: still writes the song first, then `modify` sets only `title`. It shares one helper, `setTrackTitle`, with `updateSong`.

`createTrack` keeps its plain write: it makes a new record.

## Must stay true

- The stored data keeps its shape: the old Netlify site reads the same data.
- `renameTrack` writes the song first, on purpose.

## Tests

In `tests/server/repo.test.ts`, each failing first. `interleave()` fires just before the next write of a record, plain or guarded. Firing after a tagged read, as it did, would never run the other bandmate's change against the old code, so the tests would fail for the wrong reason.

| At the same moment | Expected |
|---|---|
| Rename + delete | "track not found", nothing left in the store |
| Song title save + delete | Save succeeds, nothing left in the store |
| Link + delete | "track not found", recording stays gone, song stays |
| Link + rename | Recording has the new name and the link |
| Rename + link | Recording has the new name and the link |
