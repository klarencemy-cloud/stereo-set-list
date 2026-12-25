# Drawing a screen of the redesign

A clickable HTML prototype of every Stereo Set screen in the style "Ring and bolt". It is a design to check before the app itself is changed. Nothing in `src/` is touched.

- `index.html`: the viewer (phone and desktop side by side, light and dark).
- `screens/kit.css`, `screens/kit.js`: the shared look, icons, made-up data, top bar, menu, sheets, player. Read both completely first.
- `screens/song.html`: a finished screen, approved by the user. Copy its way of working.
- `screens/lists/<list>.js`: names the screens and states for the viewer and the check.
- `check.mjs`: opens every state in Chrome at four sizes and reports faults.

## What the user decided on 25 December 2026

**Building the app from these screens? Read this first.** These are the only changes to how things work. They win over rule 1 below ("add no feature"), over what the app does today, and over what a screen here shows. Everything else works as it does in the app today.

### Drawn in the screens (in the viewer: "Your answers, 1 to 9")

| # | Decision | Where to see it |
|---|---|---|
| 1 | Stage's controls still hide after 3 seconds without a mouse move or a tap, but not while the Stage tools (or another panel or a note) are open, while the mouse is on one of the buttons, or while a button was reached with the Tab key. | `stage.html#state=tools` |
| 2 | The song's metronome plays on when its panel closes. While it plays, its button in Song tools is black and says "Stop · 96" with a square; one tap stops it. The next tap opens the panel again. It stops when another song opens. | `song.html#state=playing-tools` |
| 3 | A playlist can't take a setlist over 100 songs (`LIMITS.gigSongs`). While too many are ticked, a message says how many still fit and how many to untick, it counts down, and Add is off. Nothing is added to Songs or the setlist before that, and the ticks stay. The same in New gig, where Create gig is off. The server refuses it too. | `import-playlist.html#state=truncated` |
| 4 | Leaving Import Playlist asks "Leave without saving?" when a list was pasted or a tick was changed: on Cancel, Back, the menu and any other link. A playlist that was only loaded doesn't ask. | `import-playlist.html#state=leave` |
| 5 | Enter in New gig's Spotify playlist box loads the playlist. It never creates the gig. | `gigs.html#state=new-link` |
| 6 | One line says that the playlist's picture becomes the gig's photo. Only when it will: the gig has no photo of its own, and the songs come from Spotify, not from a pasted list. Import Playlist shows the same line for a gig without a photo (Lantern Room has one, so it isn't there). | `gigs.html#state=new-playlist` |
| 7 | A playlist looks and works the same in New gig and in Import Playlist: one component for the link box, the list, the ticks, the messages and the limit (here `PL` in `kit.js`). | `import-playlist.html#state=loaded`, `gigs.html#state=new-playlist` |
| 8 | On a phone, Now playing is one line on top of the Save bar while a setlist, song, event or playlist is being edited: Pause, the name, the time, the X. The position and the volume are there again on other screens. Desktop keeps the whole card. | `setlist.html#state=recording-on` |
| 9 | On a phone held sideways, the menu at the bottom is gone on a screen with a Save bar. | any of those screens at 844 by 390 |

### Not drawn, only written here

| # | Decision |
|---|---|
| 10 | Autoscroll switches itself off when it reaches the end of the song. |
| 11 | Edit details, opened from Edit setlist with unsaved changes, keeps those changes, as today. |
| 12 | The event form on desktop has Cancel beside Save, like the song form. |
| 13 | The next gig's photo is shown whole, not cropped, as today. |
| 14 | The ring of a gig that is one day away says "Tomorrow", not "1 day to go". |
| 15 | "Cancel invite" is a plain button, not a red one. |

### Two bugs in the app of today, not part of the redesign

- **Playlist** (`PLAYLIST-BUG.md`): an import that goes over 100 songs is refused, but its songs are already in Songs. Fix it on its own, before the redesign.
- **Stage** (`STAGE-BUG.md`): a full slide can lose its last line. The user does this one on another day. Leave it alone until they say so.

## What a screen must do

1. **Keep everything.** Read the real page in `src/app/pages/` and every component it uses, to the end, before drawing. Every control, message, empty state, choice and rule there must be in the prototype; add no feature, field or button that isn't there. Only look and layout change.
2. **Use the app's own words.** Copy button names, labels, hints and messages from the source. Follow `GLOSSARY.md` for any new word (never an `_Avoid_` word). Plain, short sentences, sentence case, no em dashes.
3. **Be better laid out than today, not just recoloured.** Phone: the main thing first, the main action within thumb reach, one column. Desktop: use the width, with things side by side, not a phone column in the middle of an empty page.
4. **Work when pressed.** Tabs, chips, switches, sheets, steppers, pickers and links do what they do in the app, with made-up results. Nothing is saved between pages. A button that can't do anything here still opens its result state, if it has one.
5. **Show each state** through the address: `gig.html#state=more`. `STATE` in `kit.js` holds it ('' for the normal one). List every state worth checking: empty, loading, error or conflict, each open sheet, each confirm question, a role that sees less. Leave out ones that look the same as another.
6. **Look right in all four:** phone and desktop, light and dark.

## The style

- Font Rubik; grounds, colours, radii only through the variables in `kit.css` (never a raw hex in a screen, except a picture). Text on yellow and on the band's blue is near-black (`--on`), never white. Yellow on that blue is only 1.3:1, so it always gets a thin near-black outline (`--edge`).
- **Yellow (`.btn.y`) marks the one main action** of a screen or sheet. Everything else is `.btn`, `.btn.text`, or a row. Destructive: `.btn.bad`, and `.btn.fullbad` only for the final yes.
- **The band's blue (`.deep`, `--dp` #99d9ea, exact, the same in light and dark)** for the one most important block on a screen (next gig, song tools, now playing), not for every card.
- The logo's **broken ring** (`mark()`, `bolt()`, `days()`) is used where it means something (days to go, tempo, tuning, progress), not as decoration everywhere.
- Rows in a `.list` rather than many separate cards. Keys in `.key`, with `?` and `.key.none` when not known.
- Asking and choosing happens in `<dialog class="sheet">`: from the bottom on a phone, in the middle on desktop.
- Things to press are at least 44 by 44 px. Text at least 12px, fields 16px. Icons only from `I()`; an icon-only button has an `aria-label`. Colour never carries meaning alone.
- `<body data-tab="gigs" data-shell="in">`: see `kit.js` for the values. One `h1` per screen. Breakpoint 900px, the same as the app; `.phone` and `.desktop` show something on one only.

## The files, so that links between screens work

| List | Screens |
|---|---|
| gigs | `gigs.html` (list, New gig), `gig.html` |
| setlist | `setlist.html` (Edit setlist), `import-playlist.html`, `print.html` (`` floor sheet, `lyrics`, `lyrics-only`) |
| stage | `stage.html` |
| calendar | `calendar.html`, `event.html`, `categories.html` |
| songs | `songs.html`, `song-form.html` (`` edit, `new`, `chords`, `links`) |
| song | `song.html` (done) |
| originals | `originals.html`, `tools.html` (`logged-out`) |
| hq | `hq.html`, `account.html`, `hq-new.html`, `hq-lost.html`, `no-hq.html` |
| login | `welcome.html`, `forgot.html`, `email-link.html`, `name.html`, `join.html`, `join-code.html`, `privacy.html`, `not-found.html`, `moved.html`, `cant-reach.html`, `messages.html` |

A list file looks like `lists/song.js`. `lists/answers.js` holds the nine answers above, each with a line on what to try (`tip`) and, for a phone on its side, `side`. Groups are: Your answers, 1 to 9, Gigs, Stage and printing, Calendar, Songs, Original Songs and Tools, HQ and account, Logging in and joining, Messages.

## Words the app has and no screen here shows

Keep them when building. Each goes in the same red or grey note as the messages that are drawn on that screen.

| Screen | Words | Today in |
|---|---|---|
| Any | "Something went wrong. Try again." | `noSignal.ts` |
| Song | "Could not save the tempo."; the question before a tempo that a bandmate changed meanwhile is replaced; "Your browser only plays a preview here." with "Play the full song on spotify.com"; "Could not load the lyrics to print. Check your connection and try again." | `SongPage.tsx`, `SongMetronome.tsx`, `OriginalRecording.tsx`, `PrintLyrics.tsx` |
| Edit song | "This song was deleted."; "You need a connection to change a song / import chords / delete a song." | `SongFormPage.tsx` |
| Edit setlist | "Could not save the setlist." | `GigPage.tsx` |
| Import Playlist | loading, and "Could not load this gig." (it becomes a page of its own) | `GigPage.tsx` |
| Original Songs | "Only mp3 files"; "You need a connection to delete a song / open a song." | `upload.ts`, `TracksPage.tsx` |
| New event | "That category was deleted. Choose another one."; "The last of these dates is too far away."; "An event with an end needs a start." | the server's `lib/calendar.ts`, `src/shared/calendar.ts` |
| Categories | "You need a connection to add / change / delete a category."; "Could not add / change / delete ..." on the page once its sheet is closed; "An HQ can have at most 50 categories."; "Choose another category for its events first." | `CategoriesPage.tsx`, the server's `lib/calendar.ts` |
| HQ | "You need a connection to make an invite / cancel the invite / change the photo / change that / remove (name) / hand over the HQ."; "We can't tell if that worked. Try again when you have a connection."; "You're not a member of this HQ."; "Hand over or delete every HQ you own first."; "That person isn't a member of this HQ."; "Hand over the HQ before you leave."; "That isn't the HQ's name." | `HqPage.tsx`, `useSure.ts`, the server's `lib/hqs.ts` |
| Create an HQ | "You need a connection to add the photo / open it." | `CreateHqPage.tsx` |
| Any cover photo | "The photo is empty."; "That photo is too big, even after shrinking."; "That photo didn't upload. Add it again." | the server's `lib/repo.ts` |

"Save for offline" stays hidden on a device that can't save.

## Checking

`node prototype/redesign/check.mjs gigs --shots <a folder outside the project>` from the project's root. Fix what it reports (a link to a file another person is still making is fine; so is a listed word that means something else there). Then **look at the pictures** of every state in all four versions and fix what looks wrong: cramped, empty, cut off, covered, uneven, unclear.
