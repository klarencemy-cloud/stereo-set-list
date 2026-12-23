# Stage is tested at its own interface

Card 6 of the architecture review of 2026-12-23 (at `26cbf89`). Agreed with the user on 2026-12-23. Tests only: nothing in `src/` changes.

## The problem

- `StageView` gets the song and its gig through `StageViewProps`, and this device's stage settings from local storage. It had no test file.
- Its 61 tests were in `SongPage.test.tsx`, in "SongPage stage" (55) and "stage when a song in the gig can't load" (6). Each set up a fake server, the router and the whole song page to look at one slide.

## Decisions

1. **What moves.** A test moves when `StageViewProps` alone can set up and show everything it checks. It stays when it checks what the page passes to stage, or what the page does when stage calls back. A test that does both is split. 50 move whole, 4 are split, 7 stay whole.
2. **The three tests for opening and leaving stage** in the main "SongPage" group stay as they are.
3. **Two new test files, both drawing `StageView`.** `StageView.test.tsx` has no fake server, which shows stage needs only its props and this device's settings. `StageViewSave.test.tsx` holds the 11 Save panel tests, with the fake server and a stand-in for writing the PDF. They open the panel with stage's Save button, not `StageDownload` alone: three of them depend on the stage around it.
4. **One helper file, `stageHelpers.tsx`,** shared by both and by the stage tests left on the page. `npm test` checks only `src` and `netlify` for copied code, so nothing enforces this in `tests`.
5. **Four new tests**, for what stage does that had no direct test:
   - at either end it asks for the next song or the song before
   - it opens on the last slide when told to
   - a song that didn't load hints only at the ways you can go
   - Save is greyed out for a song that didn't load, opened outside a gig
6. **Proof, test by test.** Each old test and what replaces it must fail for the same deliberate break, in stage or in what the page passes to it. Each new test must fail for its own break. No break is committed.
7. **A real bug found on the way is reported, not fixed here.**

## Not part of this

- `StageView`'s interface, its insides, and what people see.
- `SongFormPage`, `repo.ts`, `src/shared/song.ts` and their tests: card 2 is changing them at the same time.
