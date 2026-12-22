# TODO

From the 2026-12-23 review, most serious first. Each was confirmed in the code. `[x]` = fixed, with a passing test.

## Lost data and wrong chords

- [x] **1.** Tests fail when run from a terminal that says `c:` instead of `C:` (jsdom isn't applied: 364 false failures). `vite.config.ts`
- [x] **2.** Deleting a song (or a recording) removes the cover photo of every gig it was in, for good after a day. `repo.ts` `removeSongFromGigs`
- [x] **3.** Edit song can be saved before the song has loaded, or after it failed to load: it overwrites the song with blanks. `SongFormPage.tsx`
- [x] **4.** One save (a transpose, a setlist edit, any recording upload) deletes the phone's offline copies and nothing puts them back. `sw.ts`
- [x] **5.** A gig that refreshes while its setlist or details are being edited lets the save overwrite a bandmate's change without a conflict. `GigPage.tsx`
- [x] **6.** Saving a setlist drops a bandmate's new song when this phone's Songs list is older than the gig. `GigPage.tsx`, `songCache.ts`
- [x] **7.** The copy script empties its target when the source is empty (a mistyped namespace) and reports success. `scripts/lib/mirror.ts`
- [x] **8.** On stage, the controls hide while they are being used, and the next tap turns the slide or changes song. `StageView.tsx`
- [x] **9.** Pasted chord lines with `(x2)`, `||`, `/`, `%`, `N.C.` or `E7(#9)` aren't seen as chords, so they never transpose. `sheet.ts`
- [x] **10.** `Cb`, `Fb`, `E#` and `B#` chords (and `C#/E#`) don't transpose. `transpose.ts`
- [x] **11.** Correcting a song's original key in Edit transposes its chords, because the band key stays behind. `SongFormPage.tsx`

## Gets in the way at a gig or rehearsal

- [x] **12.** A server error hides the copy saved for offline. `strategy.ts`
- [x] **13.** Leaving a gig with an unsaved setlist loses it without asking. `GigPage.tsx`
- [x] **14.** A song refresh that answers after a transpose puts the old key back on screen; the next tap is then a false conflict. `useVersionedRecord.ts`
- [x] **15.** The next song's title covers the Speed button in the floating bar, so tapping Speed can open the next song. `styles.css`
- [x] **16.** iPhones zoom in on the chords box, setlist notes and tuner reference (text under 16px). `styles.css`, `SongFormPage.tsx`
- [x] **17.** After a deploy, a missing script can be saved as a web page, breaking Stage PDF or the offline app. `strategy.ts`
- [x] **18.** "Saved N songs for offline" counts songs that weren't stored; full storage never makes room. `offline.ts`, `strategy.ts`
- [x] **19.** If deleting a file from Supabase storage fails, the file stays there for good and can't be found again. `supabaseKV.ts`
- [x] **20.** An upload that failed can come back after its clean-up, as a duplicate recording. `repo.ts`
- [x] **21.** "Try again" after a recording fails to play does nothing. `AudioCard.tsx`
- [x] **22.** Two parts of a song can share a key, so a stage note shows on both. `stage.ts`

## Speed and usage

- [x] **23.** Every list reads each record with its own request (151 for 150 songs); opening a gig reads every song in full. `repo.ts`, `kv.ts`, `supabaseKV.ts`
- [x] **24.** Moving between songs in a gig fetches songs the phone already has. `songCache.ts`
- [x] **25.** Importing a playlist saves songs one after another: about 20 s for 100. `repo.ts`
- [ ] **26.** Every deploy leaves old scripts on the phone for good, and makes the Stage PDF unavailable offline. `strategy.ts`, `vite.config.ts`
- [ ] **27.** The band logo (shown when a cover can't load) isn't available offline. `strategy.ts`

## Mobile and accessibility

- [ ] **28.** Menus and sheets don't take focus, give it back, or (Listen) close with Escape. `GigPage.tsx`, `SongPage.tsx`, `PrintEditor.tsx`
- [ ] **29.** The recording's seek and volume sliders are 14px targets. `styles.css`
- [ ] **30.** A new page opens at the old page's scroll position, and every page has the same title. `App.tsx`
- [ ] **31.** The Now playing card covers the last line of a gig's song on Android. `styles.css`
- [ ] **32.** Text below the 4.5:1 contrast minimum: start/end of set, "In tune", key chips. `styles.css`
- [ ] **33.** Song form: Save is greyed out without saying a title is needed, and field errors aren't announced. `SongFormPage.tsx`
- [ ] **34.** The metronome flashes more than 3 times a second above 180 BPM (a seizure risk). `BeatDisplay.tsx`
- [ ] **35.** Screen readers get a stream of cents from the tuner, raw ids when reordering, and "Remove" with no name. `Tuner.tsx`, `SetlistEditor.tsx`
- [ ] **36.** No `noindex` or `nosniff` headers, though the site's address is its only protection. `public/_headers`

## Needs a phone or a decision

- [ ] **37.** With Notes on, the stage controls cover the bottom lines, so those can't be tapped. `StageView.tsx`
- [ ] **38.** On iPhone, starting the metronome may stop the tuner from using the microphone until a reload. `audio.ts`, `useTuner.ts`
