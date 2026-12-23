# Stage is tested at its own interface

Card 6 of the architecture review of 2026-12-23 (at `26cbf89`). Agreed with the user on 2026-12-23. Tests only: nothing in `src/` changes.

## The problem

- `StageView` gets the song and its gig through `StageViewProps`, and this device's stage settings from local storage. It had no test file.
- Its 61 tests were in `SongPage.test.tsx`, in "SongPage stage" (55) and "stage when a song in the gig can't load" (6). Each set up a fake server, the router and the whole song page to look at one slide.

## Decisions

1. **What moves.** A test moves when `StageViewProps` alone can set up and show everything it checks. It stays when it checks what the page passes to stage, or what the page does when stage calls back. A test that does both is split. 42 move whole, 12 are split, 7 stay whole. (The plan said 50, 4 and 7: see the proof below.)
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

## Where each old test went, and the proof

Checked on 2026-12-23 with 139 deliberate breaks, one at a time, each run against the old tests (`SongPage.test.tsx` at `26cbf89`) and the new ones. With no break, both pass.

- Every old test fails for the break in its row, and so does each test that replaces it. A split test has two lines: one for each half.
- Each of these breaks that an old test caught is caught by at least one new test.
- Some moved tests no longer fail for a break their old version did, and another test catches it. The break was in what the page passes to stage (the page's own tests catch it), in a step the old test only used to get where it started, or in the test before it, which left a slide on the screen.
- The proof and the review found checks that had been lost, now back:
  - The moved tests didn't notice stage leaving by mistake at the end of a song. `renderStage` now takes stage off the page when it asks to leave, as the song page does.
  - Eight tests planned to move whole had also checked something the page does: staying in stage while a song loads, when it can't be fetched offline, when it has no sheet, and when there is no song to go to, and giving stage the song's own id. They are now split, and six page tests check it.
  - The Save tests no longer noticed a PDF made from this phone's own, perhaps older, copies of the songs. The old ones did only because the song page had loaded those songs first. Two Save tests now load one first.

"Page" is `SongPage.test.tsx`. A new name is given where it changed.

| # | Old test | Now in | Fails before and after when |
|---|---|---|---|
| 1 | shows the setlist's title and why, and the clicker still moves on and back | page | the page doesn't say its place |
| 2 | shows the breaks after a song that didn't load before moving on, and back again | page | the page passes no breaks for one that didn't load |
| 3 | uses the colours picked for stage | `StageView` | a song that didn't load ignores the picked colours |
| 4 | says the song isn't available offline | `StageView`<br>page: "tells stage when the song couldn't be fetched offline" | offline, the server's error shows instead<br>the page says nothing went wrong when offline |
| 5 | moves on with the clicker while the song is still loading | `StageView`<br>page: "stays in stage while the song is still loading, and the clicker moves on" | Next does nothing on a song that didn't load<br>the page leaves stage while a song is loading |
| 6 | a tap on the right third moves on, on the left third goes back, and Escape leaves stage | `StageView`: "a tap on the right third moves on, on the left third goes back, and Escape asks to leave stage"<br>page: "leaves stage with Escape" | Back does nothing on a song that didn't load<br>the page ignores stage's Exit on one that didn't load |
| 7 | shows the song one part at a time, with the title, in the band key | `StageView`: "shows the song one part at a time, with the title"<br>page: "hands stage the song in the band key, and never shows the key itself" | the whole song is on one slide<br>the page passes the sheet in the original key |
| 8 | moves between slides with the arrow keys, Space and Page Down/Up, staying put at either end | `StageView`<br>page: "stays in stage at either end of a song opened from the Songs list, and asks for no gig" | Next on the last slide goes round to the first<br>the page leaves stage before the first song |
| 9 | goes forward with a tap on the right third and back on the left third | `StageView` | a tap on the left third does nothing |
| 10 | goes forward with a swipe left and back with a swipe right | `StageView` | a swipe left does nothing |
| 11 | leaves stage with Escape | `StageView`: "asks to leave stage with Escape" | Escape does nothing |
| 12 | from a gig, runs on from the last slide into the next song and back to the previous song's last slide | page | the page never asks for the last slide |
| 13 | still runs on into the next song while the setlist is fetched again | page | an old setlist doesn't count while a new one is fetched |
| 14 | starts on the first slide again when stage is reopened after coming back from the next song | page | the page never forgets it came back from the next song |
| 15 | stays on the last slide of the gig's last song | `StageView`<br>page: "stays in stage at the end of the gig's last song" | Next on the last slide of the last song leaves stage<br>the page leaves stage past the last song |
| 16 | shows a break in the setlist as a slide of its own between the songs | `StageView`: "shows a break as a slide of its own after the song, before asking for the next song"<br>page: "goes through a break in the setlist on the way to the next song, and back onto it" | breaks get no slide<br>the page passes no breaks |
| 17 | leaves the setlist note off stage | page | the page passes the setlist note along with the title |
| 18 | from a gig with a setlist note, Next reaches slide 2 of a long verse | page | every Next also asks for the next song |
| 19 | opened from the Songs list, stops at the end of the song | `StageView`<br>page: "stays in stage at either end of a song opened from the Songs list, and asks for no gig" | Next on the last slide goes round to the first<br>the page leaves stage past the last song |
| 20 | with Notes on, a tap on a line writes a note at its end, kept for the song on this device | `StageView` | notes aren't remembered |
| 21 | turns Notes off once a note is done, so the next tap turns the slide | `StageView` | Notes stays on after a note is done |
| 22 | finishes a note with Enter the same way | `StageView` | Enter doesn't finish a note |
| 23 | doesn't turn the slide on a tap while Notes is on; the clicker still does | `StageView` | with Notes on, a tap still turns the slide |
| 24 | opens a line's note on a tap on the line or the note, and Delete takes it off | `StageView` | Delete leaves the note |
| 25 | in Lyrics, a tap on a lyric showing its chord line's note starts the lyric's own note | `StageView` | a tap on a lyric opens the chord line's note showing on it |
| 26 | moves the lines clear of the controls while Notes is on, so the bottom ones can be tapped too | `StageView` | the lines don't move clear of the controls |
| 27 | comes back to the same slide after Notes is turned on and off, though the song is cut again each time | `StageView` | the line stayed on is taken again from every new cut |
| 28 | throws a note away when it's left empty | `StageView`<br>page: "has what is chosen in stage kept under the song's own id" | an empty note is kept<br>the page hands stage the wrong song id |
| 29 | shows lyrics only or chords only, starting at both | `StageView` | Chords still shows the lyrics |
| 30 | remembers the mode for the song in this gig only, apart from the song on its own | `StageView`<br>page: "keeps the mode chosen in a gig apart from the song on its own" | the mode is shared between the gig and the song on its own<br>the page doesn't say which gig |
| 31 | puts the slide in two columns, taking in the next part, remembered for the song | `StageView` | a two-column slide doesn't take in the next part |
| 32 | changes the lyric and chord colours with one tap, for every song on this device, and Automatic undoes it | `StageView` | Automatic does nothing |
| 33 | on Auto follows the phone going dark while open, and a colour picked by day doesn't follow it | `StageView` | stage doesn't follow the phone going dark |
| 34 | keeps the colours for white and for black apart, and Automatic clears only the background showing | `StageView` | Automatic clears both backgrounds |
| 35 | never flips a White or Black background with the phone, remembered on this device | `StageView` | a White or Black background follows the phone |
| 36 | opens with automatic colours when this device kept colours from before they were per background | `StageView` | colours kept from before are read as they are |
| 37 | closes an open panel with a press outside it, without turning the slide | `StageView` | the press that closes the panel also turns the slide |
| 38 | fits the text to the screen until A+ or A− picks a size, and Fit goes back to fitting | `StageView` | Fit does nothing |
| 39 | stays on the lines showing when a bigger size cuts the song into more slides | `StageView` | a new cut keeps the slide number, not the lines |
| 40 | stays on the part showing when Lyrics hides the chord line the slide starts with | `StageView` | when the line is hidden, stage keeps the slide number |
| 41 | stays on the part showing from the second slide of a part, Both to Lyrics | `StageView` | when the line is hidden, stage keeps the slide number |
| 42 | stays on the part showing, Both to Chords | `StageView` | a new cut keeps the slide number, not the lines |
| 43 | stays on the part showing, Lyrics to Both | `StageView` | a new cut keeps the slide number, not the lines |
| 44 | makes the text bigger and smaller, remembered on this device | `StageView` | the text size isn't remembered |
| 45 | hides the controls after 3 seconds still, and shows them on a mouse move or a tap in the middle | `StageView` | a mouse move doesn't show the controls |
| 46 | keeps the controls up while they are being used, so the next tap isn't taken for a slide turn | `StageView` | using the controls doesn't keep them up |
| 47 | gives the controls their 3 seconds again after a panel closes | `StageView` | closing a panel leaves the controls idle |
| 48 | shows the controls when the keyboard reaches one, so focus is never on something invisible | `StageView` | the keyboard reaching a control doesn't show them |
| 49 | keeps the controls hidden when a tap on a side changes the slide | `StageView` | a touch shows the controls |
| 50 | says when a song has no lyrics or chords yet | `StageView`<br>page: "opens a song with no lyrics or chords in stage too" | a song with no sheet says nothing<br>the page doesn't open stage for a song with no sheet |
| 51 | offers Save for offline and Save stage PDF from a gig | `StageViewSave` | Save for offline isn't offered |
| 52 | offers only Save stage PDF from a gig on a device that can't save for offline, as the gig page does | `StageViewSave` | Save for offline is offered on a device that can't |
| 53 | leaves nothing drawn over the site when stage is left while asking about a song with no lyrics or chords | `StageViewSave` | the PDF waits for an answer after stage is left |
| 54 | offers only Save stage PDF for a song on its own | `StageViewSave` | Save for offline is offered for a song on its own |
| 55 | makes the whole setlist's PDF from a gig: a page per slide, breaks included, named after the gig | `StageViewSave` | a gig's PDF is named after the song |
| 56 | makes the PDF with this device's stage choices, such as Lyrics only for the gig | `StageViewSave`<br>page: "has what is chosen in stage kept under the song's own id" | the PDF ignores the gig's own Lyrics / Chords choice<br>the page hands stage the wrong song id |
| 57 | makes the PDF of a song on its own, named after it | `StageViewSave` | a song's own PDF has no name |
| 58 | makes no PDF when a song won't load, names it, and tries again | `StageViewSave` | the failed song isn't named |
| 59 | asks before a PDF with a song with no lyrics or chords, and makes nothing on Cancel | `StageViewSave` | Cancel makes the PDF anyway |
| 60 | keeps making the PDF when another panel opens, and shows the result on coming back | `StageViewSave` | another panel stops the PDF |
| 61 | shows how far it has got, with a Cancel that stops it | `StageViewSave` | Cancel doesn't stop the PDF |

### The four new tests

| New test in `StageView` | Fails when |
|---|---|
| asks for the next song only from the last slide, and for the one before only from the first | every Next also asks for the next song; every Back also asks for the song before |
| opens on the last slide when told to, and goes back from there | stage always opens on the first slide |
| hints only at the ways there are to go | the hint always names both ways, or leaves out Next before a break |
| greys out Save when opened outside a gig, where there is nothing to save | Save stays on with nothing to save; Save is greyed out in a gig too |
