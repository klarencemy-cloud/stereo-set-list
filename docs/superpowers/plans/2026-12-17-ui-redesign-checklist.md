# UI redesign: checklist before the PR

Steps 1–11 of [the master plan](2026-12-17-ui-redesign.md) are done on `feat/ui-redesign`, one commit per step. Unit tests: 1022 passing (982 at the start). `npm run build` passes. Nothing changed in `netlify/`, `src/shared/`, `src/sw/` or `api.ts`.

Tick each line on a real phone (390 px) and on a laptop (1280 px), and try the phone in stage mode too.

## Already checked in the browser (dev server, Chrome)

- [x] Tab bar with icons on phones ("Originals"), top menu on wide screens ("Original Songs"); the current tab is marked. Not found works.
- [x] Stage mode hides both bars; Exit brings them back.
- [x] Gigs: Next up card, "In N days", Open setlist, Stage mode (opens the first song in stage), Show / Hide past gigs, New gig form.
- [x] Gig: Stage mode, Save for offline, key chips, More sheet (phone) / side column (laptop): Edit details, Add photo, Import Playlist, Print setlist, Print lyrics, Save stage PDF panel, Delete gig.
- [x] Edit setlist: add a set break → Save → saved; remove it → Save → back as it was.
- [x] Song: "2 of 14", Back to gig, tool row scrolls sideways, inline Transpose, floating bar (Previous / Autoscroll / Speed / Next with title), Listen sheet with the Spotify player.
- [x] Song form: Details / Chords / Links tabs, Write / Preview, editor A− / A+, three columns on a laptop.
- [x] Songs: search, All / Covers / Originals / No chords chips.
- [x] Original Songs: Upload mp3 opens the form, play → docked "Now playing" player, More → Rename / Delete.
- [x] Tools: Tuner / Metronome tabs on a phone, side by side on a laptop.
- [x] Stage controls in the new look (landscape), idle hide, Exit.
- [x] Light mode keeps the light colours with blue as the action colour.
- [x] Offline, the Listen sheet shows "Original recording: needs internet."

## Still to check by hand

- [ ] **Real iPhone:** the floating song bar and the docked player sit clear of the home bar. `index.html` has no `viewport-fit=cover`, so the safe-area padding is 0 today; the bars sit 12 px above the tab bar.
- [ ] **Real phone keyboard:** typing in the chords box (Chords tab) and in a setlist note doesn't hide what you type.
- [ ] **Stage mode button on Gigs and Gig:** opens stage on the first song. Fullscreen may not come on, because the button navigates first; stage still works without it.
- [ ] **Save stage PDF from the gig's More menu:** Its Save stage PDF makes the same PDF as from stage. Not tried, because it saves a file.
- [ ] **Offline end to end:** Save for offline on a gig, turn on airplane mode, open its songs. No offline code changed, but this wasn't tried.
- [ ] **Paper:** Print setlist, Print lyrics, and Ctrl+P on a gig look as they did on `main`.
- [ ] **Edit setlist:** leaving the page with unsaved setlist changes gives **no** warning (see "Decide" below).
- [ ] **Each "needs internet" line:** Spotify and reference videos inside the Listen sheet, Original Songs play and download.
- [ ] **Desktop menu breakpoint (900 px):** looks right on a tablet in both orientations.

## Renamed or moved controls (tests updated on purpose)

- The Original Songs tab reads "Originals" on phones.
- Gig page:
  - The back link reads "All gigs".
  - Edit details, the photo buttons, Import Playlist, Print setlist, Print lyrics and Delete gig moved into the More menu ("More actions").
  - New: Stage mode and Save stage PDF.
- Edit setlist: "Done" is gone. The edit header has **Cancel** ("Cancel setlist changes") and **Save** ("Save setlist"), and changes are saved only on Save.
- Song page:
  - The "Transpose" panel button is gone: −/+ sit in the tool row.
  - Edit is an icon link (still named "Edit").
  - New: the "Back to gig" / "All songs" link, the "N of M" counter and the "Listen" button (the players moved into its sheet).
  - Previous / Next moved into the floating bar, with Autoscroll and Speed.
- Song form:
  - Save moved to the header.
  - New: a Cancel link, the tabs, Write / Preview, A− / A+ for the editor text and "Not saved yet".
- Songs: the key shows as a chip (class `key-chip`). New: the filter chips.
- Original Songs:
  - New: "Upload mp3", which opens the upload form.
  - Rename / Delete sit behind "More for …" on phones.
  - The player moved into a docked "Now playing" bar.
- Tools: new Tuner / Metronome tabs; both tools stay running when you switch.

## Decide

- [ ] **Edit setlist leave warning:** should leaving the page with unsaved setlist changes warn first, as the song form does? That needs a small change to how GigPage is tested (a data router).
- [ ] **Song More menu:** the wireframe's More menu on the song page wasn't built. Stage, Print lyrics and the rest are in the tool row instead.
- [ ] **Gig name on the song page:** the back link says "Back to gig", not the gig's name, because the song page doesn't load that.
