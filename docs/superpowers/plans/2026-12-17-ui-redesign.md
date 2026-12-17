# UI redesign: master plan

A **restyle** of the whole site to match the wireframes, under a **behaviour freeze**: every feature works exactly as it does on `main` today (same data, same requests, same saves, same messages, same order of events). Only the look and the placement of controls change. When the wireframe and the app disagree about what something *does*, the app wins.

## Sources

- **Wireframes**: the canvas "Stereo Set redesign wireframes", <https://claude.ai/artifact/RXSmi2ufJAoVJVqNzU22vo> (artifact slug `c69b85d4-4f20-45c9-894b-67b71037e60c`). With the claude-artifacts tools, `read_file` on `project/<Screen>.dc.html` gives a screen's markup and inline styles; the user can also open it in the browser. Screens: `Main` (Gigs), `Gig`, `GigMenu`, `GigEdit`, `Songs`, `Song`, `SongListen`, `SongEdit`, `Stage`, `Tracks` (Original Songs), `Tools`, `GigDesktop`, `SongEditDesktop`. The wireframes show layout and look only: they leave out many existing controls (listed below), and every one of those stays.
- **How the app works**: the code on `main`, and its tests in `tests/app/`. The [Feature inventory](#feature-inventory) is the checklist of what must still work.
- `CLAUDE.md` conventions apply throughout (optimistic saves, empty keys shown as unknown, one home per rule, embedded players behave alike).

## The freeze

**Edit only:** `src/app/styles.css`, the JSX and class names in `src/app/pages/*.tsx` and `src/app/components/*.tsx`, the matching tests in `tests/app/`, and new presentational components (top bar, tab bar, icons, sheet, floating song bar, filter chips) under `src/app/components/`.

**Leave exactly as they are:** `netlify/`, `src/shared/`, `src/sw/`, `src/app/api.ts`, the caches (`cache.ts`, `songCache.ts`, `listCache.ts`, `offline.ts`), `upload.ts`, the logic inside every `use*` hook, the tuner and metronome maths and audio, stage mode's logic, and what the print editor outputs. The check at the end of every step: `git diff main --stat` lists only the files above.

**No new network requests.** The site runs on Netlify's Free plan, where going over the credit cap pauses the whole site. A design detail that would need data the page doesn't already have is dropped, not fetched.

**Approved changes**, the full list (anything else that changes behaviour goes to the user first):

1. New look: colours, type, spacing, icons, the real logo.
2. Controls moved into a **More menu** (bottom sheet on phones, side column on desktop): same buttons, same handlers.
3. Song page: setlist Prev / Next and Autoscroll move into a **floating bar** above the tab bar; the tool buttons sit in one row that scrolls sideways.
4. Song page: the Spotify player and the reference videos move into a **Listen sheet**.
5. Song form: fields split across **tabs** (Details / Chords / Links) on phones; three columns on desktop. Still one form and one Save.
6. Songs page: **filter chips** All / Covers / Originals / No chords, filtering the list the page already has (Original = `trackId` set; No chords = `hasChords === false`; Covers = no `trackId`).
7. Gigs page: the next upcoming gig shown as a large card; Past gigs folded behind a "Show past gigs" button.
8. Desktop (wide screens): a top menu in place of the bottom tab bar.

**Accessible names:** keep each control's current name where the new design allows. Tests find controls by name (more than 900 lookups across the page tests). When a name has to change, change the test to match on purpose, and list every renamed control in the step's summary for the user.

## Where the wireframe and the app disagree

Each of these is decided; build it this way.

- **Edit setlist saves every change straight away** (`SetlistEditor` → `GigPage.save`). The header button is **Done**, as today, never Save / Cancel. Kept: the Add songs picker, Add set break, renaming a break, the note under each song, Remove, dragging, and keyboard dragging.
- **The gig's setlist shows set breaks and song notes**, which the wireframe doesn't draw. Breaks stay as dividers between songs; a note shows under its song.
- **Song page controls the wireframe leaves out, all kept:** Speed (cycles the autoscroll speed), ♯/♭ spelling, Stage, Print lyrics (and its with/without chords choice), the Metronome panel with "Save as song tempo", the Transpose panel, the Source link, the artist line, the setlist note, the "Key unknown" note, the save notice, the empty-sheet message, the mp3 player for original songs (`TrackPlayer`), and swiping left/right between songs.
- **Floating song bar:** shown only when the song was opened from a gig and has a neighbour, the same rule as today's `song-nav`. Previous keeps its stage behaviour (opens the song on its last slide in stage mode). The next song's title comes from the setlist titles `loadSetlist` already returns. Show its key only when `peekSong(next)` already holds it: never fetch for it. Add bottom padding so the end of the sheet scrolls clear of the bar. The bar is hidden in stage mode. Speed sits next to Autoscroll.
- **Listen sheet:** `OriginalRecording` and `ReferenceVideos` move inside it unchanged (same keys, same "needs internet" lines, same links; the reference video bar still starts closed). Closing the sheet hides it with CSS and keeps it mounted, so a playing preview keeps playing. The Listen button shows only when the song has a Spotify track or reference videos, and neither player shows in stage mode, as today. `TrackPlayer` stays on the page.
- **Song form tabs:** one form, one Save, one unsaved-changes warning. Tabs only change which fields show; hidden tabs stay mounted so what was typed survives a tab switch. A tab holding an error (bad Spotify link, tempo out of range, a YouTube link still in the box) shows a marker, and Save stays disabled by the same rules as today. Add song keeps its "Import from link / Paste chords" choice; editing keeps Import from a link, the conflict notice, the preview, and Delete song.
- **Gigs page card** uses only what the gig list already has: name, date, cover, and a song count from the setlist. "N without chords" is dropped (it would need the songs list). "In N days" is worked out in the browser. "New gig" opens today's form (cover photo, name, date, Import Playlist).
- **Original Songs:** "Upload mp3" opens today's upload form (title, mp3 up to 25 MB, progress bar, Retry upload). Kept: rename, open or create the song page, download, delete with its confirm. The docked player is a restyle of the existing playback, with no new player logic. The wireframe's `[bracketed]` text is placeholder.
- **Tools:** stays one page with the Tuner and the Metronome, restyled. The wireframe's tabs would stop the tuner's microphone on each switch, so they wait for the user to ask. The metronome keeps its slider, −/+, beat buttons 2–7, Tap tempo, Start/Stop, the iPhone note, and its saved settings.
- **Stage mode:** restyle the controls only. Everything else stays: columns, Chords/Lyrics, text size and Fit, background and colours, notes, set breaks, the clicker, the unavailable-song slide, Exit, and the stage PDF. `body.stage` still hides the top bar and the tab bar, including the new ones.
- **Light mode:** the site follows the phone's light/dark setting today, and keeps doing so. The wireframes are dark only. Light mode keeps today's light colours, with blue as the action colour, as `styles.css` already decides.
- **Fonts:** the app must work offline, so it keeps the system font stack and today's monospace for sheets. The wireframes' web fonts are for the mockup only.

## Design language

Dark theme tokens, from the wireframes (they extend today's dark theme in `styles.css`; put them in `:root` custom properties and use those everywhere):

| Token | Value | Use |
|---|---|---|
| bg | `#141416` | page |
| surface | `#1e1e22` | cards, bars, sheets |
| raised | `#26262b` | chips, inputs on cards, the floating bar |
| border | `#34343a` | outlines, dividers |
| text | `#f1f1ee` | body |
| muted | `#9c9ca3` | secondary text |
| brand yellow | `#fff200`, text `#141416` | the one main action per screen, the active tab |
| brand blue | `#00a2e8` | chords |
| key chip | background `rgba(0,162,232,0.16)`, text `#5cc8f5` | keys |
| error | `#ff8a9b` | errors, Delete |

- **Parts:** top bar (back, title, at most one main action, More); bottom tab bar with icons (Gigs, Songs, Original Songs, Tools); cards with 12–16 px corners; buttons and chips with 10 px corners.
- **Logo:** `public/logo-64.png` / `logo-192.png`, in the top bar.
- **Icons:** small inline-SVG React components with `aria-hidden`, and an `aria-label` on every icon-only button. No new dependency.
- **Sizes:** touch targets at least 44 px; text contrast at least 4.5:1.

## Steps

Work on the branch `feat/ui-redesign` (branched from `main`; its first commit is this plan). In every step, write or change tests first, then the UI. The step ends only when **all** of these are true:

- **(a)** every inventory item for the pages it touched works in the real app, at 390 px and 1280 px wide.
- **(b)** `npm test` and `npm run build` are green, and you show the output.
- **(c)** `git diff main --stat` lists only allowed files, and `git diff main -- src/app/api.ts src/shared netlify src/sw` is empty.
- **(d)** you give the user a summary: what changed, which controls were renamed or moved, and anything still open.

Then wait for the user before committing. This project commits, pushes and merges only when the user says so, and with no "Generated with Claude" or Co-Authored-By lines.

The app runs with `npm run dev` at <http://localhost:8888>. Check whether something already serves :8888 first: a second `netlify dev` breaks the first.

0. **Baseline.** Check out `feat/ui-redesign`, run `npm test` and `npm run build`, and record the test count. Read `CLAUDE.md`, the wireframe screens, and this plan. Done when the baseline is green and recorded.
1. **Foundation.** Tokens, the top bar with the logo, the tab bar with icons, the desktop top menu, and the shared button / chip / card / sheet styles. Page layouts stay as they are. Done when every existing test passes without edits and stage mode still hides both bars.
2. **Gigs page** (`GigsPage`).
3. **Gig page**, More menu and desktop side column (`GigPage`, `GigCover` buttons, `PlaylistImport` panel).
4. **Setlist editing** (`SetlistEditor`, `AddSongsPicker`, `SortableRow`).
5. **Song page**: tool row, floating song bar, Listen sheet (`SongPage`, `TransposeControl`, `SongMetronome`, `OriginalRecording`, `ReferenceVideos`, `TrackPlayer`, `ChordSheet`).
6. **Song form**: tabs, a large chords editor on phones, three columns on desktop (`SongFormPage`, `ReferenceVideosEditor`).
7. **Songs page** and the filter chips (`SongsPage`). It has 5 tests today: add tests for the current search and badges before restyling.
8. **Original Songs** (`TracksPage`).
9. **Tools** (`ToolsPage`, `Tuner`, `Metronome`, `BeatDisplay`).
10. **Stage mode** controls (`StageView`, `StageDownload`).
11. **Final pass**, the whole site: offline (save a gig for offline, go offline, open its songs), light mode, printing the setlist and the lyrics (the paper output looks as it did on `main`), and the "needs internet" lines. Then ask the user to try it on a real phone, in stage mode too: the floating bar clear of the iPhone home bar, and the keyboard not covering the editor. Done when the user says it's ready for a PR.

## Feature inventory

Every line below works after the redesign as it does now. Tick each line for a page in the step that touches that page.

### App shell (`App.tsx`)
- Top bar; bottom tab bar Gigs / Songs / Original Songs / Tools with the active one marked; routes `/`, `/gigs/:id`, `/songs`, `/songs/new`, `/songs/:id`, `/songs/:id/edit`, `/tracks`, `/tools`, Not found.
- The error boundary resets on navigation. Both bars hide in stage mode.

### Gigs (`GigsPage`)
- Upcoming / Past sections (rules in `gigList.ts`), "No upcoming gigs.", "No gigs yet…", Loading, load error.
- Each row opens its gig and shows its cover (`GigCover`: the gig's photo, else the band logo, also when the photo can't load offline), name and date.
- New gig form: cover photo pick / remove, Name, Date (no past dates), Import Playlist (tick tracks; with no photo picked, the playlist's cover is previewed and sent as `spotifyCover`), Cancel, Create gig, and its errors.

### Gig (`GigPage`)
- Shows the gig at once if it was seen before, then refreshes; Loading; load error.
- Cover, name, date. Edit details (name and date form, Cancel, Save; "Enter a name and a date."; the form stays open until the save works).
- Change photo, Remove photo, and "Your new cover photo isn't saved." with Try again.
- Setlist: numbered songs with the key in this phone's spelling (`shownBandKey`), "No chords yet" badge, set breaks, song notes; each song opens `/songs/:id?gig=…`; "No songs in the setlist yet."
- Edit setlist / Done (see Setlist editing). Import Playlist panel: tick tracks, "Add N songs", Cancel; the panel stays open until the save works.
- Save for offline ("Saving…", the status or error line); Print setlist (print editor); Print lyrics (with/without chords choice, then the print editor).
- The save notice with conflict Reload (Reload also closes the details form and refreshes the songs). Delete gig with its confirm, then back to Gigs.
- The hidden `print-setlist` list for the browser's own Print (Ctrl+P).

### Setlist editing (`SetlistEditor`)
- Each change saves at once; controls are disabled while a save runs.
- Add songs picker (songs not yet in the setlist, A–Z); drag and keyboard reorder; Remove; Add set break (labelled "Set N"); rename a break (cannot be empty, saves on blur or Enter); a note per song (up to 200 characters, may be empty, saves on blur or Enter; a failed save keeps what was typed).

### Song (`SongPage`)
- Shows a cached copy at once, then refreshes; each song opens fresh at the top; Loading; load error. Keeps the screen awake.
- Title, artist, key (with the spelling applied, `?` when unknown), capo or "No capo", Source link (http/https only), the "Key unknown — fix it in Edit" note, the setlist note.
- Autoscroll on/off (tapping the sheet stops it), Speed cycle, text size A−/A+ (with limits), Transpose panel (saves the band key; disabled while saving), ♯/♭ (this phone only, never saved), Chords on/off, Stage, Print lyrics, Metronome panel (live dot while playing, the BPM in its label, "Save as song tempo" when changed), Edit (keeps `?gig=`).
- One save notice for key and tempo saves, with conflict Reload.
- `TrackPlayer` when the song has an mp3; Spotify player; reference videos (start closed, one per song).
- The chord sheet, or "No lyrics or chords yet — tap Edit to add them."
- Opened from a gig: Previous / Next (neighbours fetched ahead so they open at once), swipe left/right. Stage receives the song, its breaks, Next/Previous, and the unavailable-song fallback.

### Stage (`StageView`)
- All controls and settings as today (see "Where the wireframe and the app disagree"). Opening from Previous starts on the last slide.

### Song form (`SongFormPage`)
- Add: "Import from link" / "Paste chords" choice. Edit: chords box filled with the current sheet.
- Link plus Import ("Importing…"; Ultimate Guitar can be blocked, and pasting is the fallback). Title, Artist, Spotify link (short-link and invalid-link help), reference videos editor (oEmbed title check, add / remove, the draft must be cleared or added before Save), Original key (setting it in Add also sets the band key; an unlisted saved key still shows), Capo 0–12, Tempo 30–300 with its error, Beats per bar.
- Preview of the sheet. Save (disabled by the same rules); the conflict notice with Reload; the unsaved-changes warning when leaving; Delete song ("Deleting…", confirm) when editing.

### Songs (`SongsPage`)
- Search by title or artist; "No songs yet…", "No matches.", Loading, error.
- Rows: title, artist, "Original" badge, "No chords yet" badge, key chip in this phone's spelling; Add song.

### Original Songs (`TracksPage`)
- Upload: title (filled from the file name), mp3 up to 25 MB, chunked upload with progress, "Uploading…", "Retry upload", errors.
- List: play (one at a time; loading state), download, rename (Cancel / Save, "Enter a title."), the title opens the song page or creates it, delete with confirm (also deletes its song page; stops it if playing). Empty and loading states.

### Tools (`ToolsPage`)
- Tuner: microphone start/stop, note, cents, needle, in-tune state, direction arrows, hold fill.
- Metronome: beat display, slider, −/+ (disabled at 30 and 300), beats per bar 2–7, Tap tempo, Start/Stop, the iPhone note, settings remembered on this device, screen kept awake while running.

### Offline and printing
- The service worker, saved-for-offline gigs and songs, and every "needs internet" line behave as on `main`.
- `@media print` and the print editor produce the same paper output as on `main`.
