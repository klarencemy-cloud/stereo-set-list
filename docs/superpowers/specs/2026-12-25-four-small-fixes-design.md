# Four small fixes: design

From a QA run over the whole site, 2026-12-25. The user asked for a spec of the four problems it found. The user hasn't been through the choices marked **(chosen)** one by one: they are settled for building unless the user changes them here first. Line numbers are from `main` at 741a709.

## Goal

Four small bugs are gone, each with a test that fails before its fix. Nothing else changes.

| # | What a bandmate notices | Where |
|---|---|---|
| 1 | A chords link typed without `https://` saves, but never shows on the song | Song form, song page, server |
| 2 | Searching "senorita" doesn't find "Señorita" | Songs page, adding songs to a setlist |
| 3 | The icon in "Save for offline" is squashed on narrow phones | Gig page |
| 4 | A wrong address says "Coming soon." | Any address with no page |

The four don't depend on each other. One branch and one PR, with a commit for each.

## 1. A chords link without https://

### Reproduce

Edit a song, type `tabs.ultimate-guitar.com/tab/123` in **Link** on the Chords tab, and save. It saves without a word, and the song page has no **Source** link.

### Cause

Three places disagree about what a link is:

- `inputOf` in `src/app/songForm.ts:140` sends whatever was typed.
- `sourceUrl` in `netlify/functions/lib/repo.ts:51` accepts any text up to 500 characters, even `javascript:alert(1)`.
- `src/app/pages/SongPage.tsx:200` shows only links that start with `http://` or `https://`. This check is what keeps a `javascript:` link from ever being clickable.

### What it should do

One helper in `src/shared/` (for example `webLink.ts`) decides what a web link is, and the form, the server and the song page all call it. The check in `SongPage.tsx` goes away in favour of it.

| Typed | Result |
|---|---|
| nothing, or only spaces | no link |
| `https://…` or `http://…` | kept as typed, without spaces around it |
| `tabs.ultimate-guitar.com/tab/123` | `https://` is put in front |
| `a.com:8080/x` | `https://` is put in front |
| `hello`, `hello not a link`, `localhost:3000` | not a link |
| `javascript:…`, also `javascript://a.com/…`; `data:…`, `mailto:…`, `ftp://…` | not a link |
| `a@b.com`, or any link with a name or password before the host | not a link |
| `//a.com/x`, `https:a.com` | not a link |

So a link is http or https, with a dot inside its host name. The text is kept as typed, not rewritten by `new URL().href`.

**The form**

- `https://` is added when saving, not while typing. **(chosen)**
- Text that isn't a link blocks Save, as a wrong Spotify link does: a new `SongFormProblem`, the dot on the **Chords** tab (`needsFix`), `aria-invalid`, and a `FieldError` under the box: "Paste a web link, or leave this empty." **(chosen)**
- Import uses the link with `https://` added. Text that isn't a link goes as typed, so the server's own message still explains it. When Import can be pressed doesn't change.

**The server**

- It applies the same helper: it adds a missing `https://` itself, so a phone still running the older app also saves a good link, and refuses anything else with a `ValidationError`.
- The limit of 500 characters counts for the finished link.
- `null` still means no link.

**Links already saved**

- The song page reads them through the helper, so an old link without `https://` shows up again. Stored data is not changed and no script is run.
- A link box nobody touched never blocks Save and is never sent, whatever it holds. Someone fixing a title mustn't be stopped by an old link, and opening Edit and pressing Save must still count as "nothing changed". `inputOf` must therefore keep the stored text while the box still equals `loaded.sourceUrl`; otherwise `changesOf` would see the added `https://` as a change.

### Tests

- The helper: every row of the table.
- `tests/app/songForm.test.ts`: the prefix is added; a wrong link is a problem; an untouched old link, with no `https://` or not a link at all, neither blocks nor appears in `changesOf`.
- `tests/app/SongFormPage.test.tsx`: the message shows and Save is off; both clear once the box is fixed or emptied; Import sends the finished link.
- `tests/app/SongPage.test.tsx`: a saved link without `https://` shows **Source** with `https://` in its address. The existing `javascript:` test stays as it is and passes.
- The server's song tests: the prefix is added on create and on update; `javascript:alert(1)` is refused; a change that leaves the link out still works on a song with an old odd link.

## 2. Search ignores accents

### Reproduce

With a song called "Señorita", search "senorita" on Songs: "No matches." It is the same the other way round, "señorita" for a song called "Senorita".

### Cause

`src/app/pages/SongsPage.tsx:25` and `src/app/components/AddSongsPicker.tsx:18` each compare lower-case text only, with the same rule written twice.

### What it should do

- One shared helper answers whether a song matches what was typed, in its title or its artist. Both places call it.
- It ignores case, accents and spaces around the typed text, in both directions. An empty search still matches every song.
- Accents are ignored by splitting letters from their marks (`normalize("NFD")`) on both sides and dropping U+0300 to U+036F. So ñ counts as n and é as e. **(chosen)**
- Letters that are not an accented form of another, such as ø and ß, still have to be typed as they are. **(chosen)**

### Stays the same

The order of the songs, the filters and "No matches." So does the rule for whether two songs are the same one: `songMatchKey` in `src/shared/playlist.ts` still tells accents apart, because it decides which songs an import reuses. The same goes for `sameName` in `src/shared/calendar.ts`.

### Tests

- The helper: accents in the title, in the artist and in the typed text; case; spaces around it; an empty search; and no match for a different word.
- One test each in `tests/app/SongsPage.test.tsx` and `tests/app/AddSongsPicker.test.tsx` that "senorita" finds "Señorita".

## 3. The squashed icon

### Reproduce

Open a gig on a screen 360 px wide. The icon in **Save for offline** is 5 px wide instead of 18.

### Cause

The button's text can't wrap (`.btn { white-space: nowrap; }`, `src/app/styles.css:1480`), so when space runs out the icon is what shrinks. Several places already stop that one by one with `.x .icon { flex: none; }`; there is no rule for buttons in general.

### What it should do

- One rule beside the `.btn` rules: `.btn .icon { flex: none; }`. An icon in any button keeps its size.
- Remove an older `flex: none` rule only where it covers nothing but icons in a `.btn`, so that the new rule replaces it exactly. Leave the others.
- **Stage mode** and **Save for offline** sit side by side while the words of both fit, and under each other when they don't. Added after the review: the site uses each device's own font, and with the wider one on GitHub's computer the words ran past the button's edge at 360 px.
- No other change to padding, text or layout: in this computer's font the two buttons look as they do in this table. Measured in Chrome on this computer with the built stylesheet:

| Screen | Icon today | Icon with the rule | Room left at each side |
|---|---|---|---|
| 320 px | 18 px (the buttons sit under each other) | 18 px | 77 px |
| 360 px | 5.1 px | 18 px | 13 px |
| 375 px | 12.6 px | 18 px | 16 px |
| 390 px | 18 px | 18 px | 20 px |

### Tests

jsdom lays nothing out, so this needs the real-Chrome tests in `tests/browser/` (`npm run check:covered`):

- On a gig page at 360 px and 375 px wide, every icon in a `.btn` is as wide as its `width` attribute, and the content of the button stays inside it.
- 360 px isn't one of the four screens there now. Open it for this test only; the other tests don't need a fifth screen.

## 4. A page that doesn't exist

### Reproduce

While logged in with an HQ open, go to `/nothing-here`. It says "Not found" and "Coming soon."

### Cause

`Placeholder` in `src/app/App.tsx:34` is left from when pages were still being built. Its only use now is for addresses with no page (line 82).

### What it should do

- Replace `Placeholder` with a `NotFoundPage`. The heading "Not found" and the browser title "Not found · Stereo Set" stay.
- Under the heading: "This page doesn't exist. The address may be wrong." **(chosen)**
- Above the heading, a link back to Gigs in the usual style: `back-link` with the left arrow and "All gigs", to `/`. **(chosen)**
- "Coming soon." is gone from the site.

### Stays the same

Who sees what at an unknown address: someone not logged in, with no display name, with no HQ, or with a lost or deleted HQ still gets the page they get now. The "Not found" for a deleted song or gig doesn't change either.

### Tests

`tests/app/App.test.tsx`: at an unknown address the sentence shows, "All gigs" leads to `/`, and "Coming soon" isn't there. The tests that expect "Not found" stay as they are.

## Not part of this

The QA run also had three suggestions, left out on purpose: a faster first load on slow phones, a header that keeps other sites from framing this one, and a taller box for the tuner's reference pitch.

## Done when

- Every test above exists, and failed before its fix.
- `npm test`, `npm run build` and `npm run check:covered` pass.
- `CHANGELOG.md` has a section "Unreleased: Small fixes" at the top, with the four under "### Fixed", in the words a bandmate would use.
- No glossary entry or ADR is expected: nothing here is a new term or a decision that is hard to undo.
