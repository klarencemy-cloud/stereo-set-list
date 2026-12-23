# The song form's rules get their own module

Card 2 of the architecture review of 2026-12-23, at `26cbf89`. Agreed with the user on 2026-12-23. A clean-up: nothing changes on screen.

## The problem

- `SongFormPage` holds the form's rules inside the page: song to form, form to song, which fields changed, reading a typed tempo or Spotify link, what an import changes, what the Chords box sends, and what stops Save. They can only be tested through the whole page.
- Each field is its own `useState`, so every list of fields is written out again. One new field takes about eight edits.
- Six more states (`loaded`, `baseline`, `existing`, `imported`, `initialPlain`, `isOriginal`) track what the form started from, and are kept in step by hand.
- Three rules are written in both the page and `netlify/functions/lib/repo.ts`: the list of song fields, "no original key, no band key", and "a field missing on an older song counts as empty".

## Decisions

1. **The page holds one form value**, not one state per field.
2. **The form carries what it started from:** the song as loaded (none for a new song) and the sheet the Chords box started from. The page has no form while a song loads.
3. **One pure module, `src/app/songForm.ts`, without React.** Names may shift slightly:

   ```ts
   newForm()                      // Add song
   formOf(song)                   // Edit song, and Reload after a conflict
   withOriginalKey(form, key)     // moves the band key too, when it should
   withImport(form, imported, asked) // adding and editing each keep their own rules; `asked` is the form when Import was pressed
   contentOf(form)                // the sheet the preview shows and Save sends
   isUnsaved(form)
   problemsOf(form)               // any of: "title" | "tempo" | "spotify" | "videoLink"
   inputOf(form)                  // the whole song, which creating one needs
   changesOf(form)                // what Save sends
   ```

4. **The module says what is wrong, the page says it in words.** Save is on when there are no problems and nothing is being saved. The page keeps the messages, which tab gets a dot, and the choice between the two Spotify help texts.
5. **`changesOf` refuses a form that still has problems**, rather than send a wrong tempo or link as empty. Save is off then, so nobody sees this.
6. **Three rules move to `src/shared/song.ts`, and the server and the form both call them:** the song field list (tied to the `SongInput` type, so forgetting a field fails the build), no original key means no band key, and a field missing on an older song counts as empty. `songTempo` stays for its other callers and reads the same defaults. Added in review, for the same reason: what counts as a tempo (`isTempo` in `src/shared/metronome.ts`) and the highest capo (`MAX_CAPO` in `src/shared/types.ts`).
7. **The page keeps** the inputs, tabs, link or paste, Write or Preview, text size, messages, loading, importing, saving, deleting and conflicts.

## Must stay true

- Everything on screen is the same.
- Save sends only the changed fields, with the loaded version. Unchanged chords are sent exactly as stored.
- The server's checks and messages, and the shape of stored songs, are the same: the old Netlify site reads the same data.
- An import whose chords read the same but are stored differently, with nothing else changed, is still not noticed as unsaved. That is a small bug of its own, not part of this card.
- `StageView.tsx`, `SongPage.tsx` and `tests/app/SongPage.test.tsx` are not touched (card 6 is changing them).

## Tests

1. **First, against the code as it was:** page tests for today's behaviour that has none, such as typing chords after an import on a new song.
2. **The refactor, with every page test untouched.**
3. **Then, in a commit of its own,** the page tests that only check a rule become direct tests in `tests/app/songForm.test.ts`. The page keeps at least one test for each connection: an import fills the boxes, Save sends only the changes with the loaded version, Reload loads the bandmate's version.
