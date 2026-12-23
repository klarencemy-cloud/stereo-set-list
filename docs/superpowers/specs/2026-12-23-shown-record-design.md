# One module holds the song or gig a page shows

Card 1 of the architecture review of 2026-12-23 (at `8ef2ee3`). Agreed with the user on 2026-12-23.

## The fault

On the gig page: edit the details, get a conflict (409), press Cancel. The message goes, but the old setlist stays with nothing to say it is old. No data is lost, and the next save conflicts again.

- `cancelDetails` calls `dismiss()` and then `refresh()` in one go, and `refresh` still sees the old conflict in its closure, so it does nothing.
- The 409 made the app forget its cached gig, and the bandmate's copy was held only in `conflict`, so there may be nothing newer to show.
- Second way in (read from the code, not run): conflict, then Save again with no signal. The second failure replaces the conflict, the bandmate's copy is dropped, Reload goes, and Cancel leaves the old gig unmarked.

## Decisions

1. **After Cancel on a conflict** the page shows the bandmate's version at once, with no message. As their setlist may name songs this phone doesn't know, the Songs list is fetched again, as Reload does.
2. **All three Cancels on the gig page follow that rule**: details form, setlist editor, Import Playlist panel. They also clear a save error that isn't a conflict. The setlist editor still asks "Throw away your changes to the setlist?" first. Save on a setlist with no changes left counts as Cancel.
   Added in review: Cancel is off while a save runs, as Import Playlist's already was. A failure answering after Cancel would bring the message, and the old gig, back.
3. **Details form and setlist editor both open:** cancelling one keeps the conflict and Reload on show until the other is closed too. Their version shows once both are closed.
4. **The bandmate's copy is kept in the app's cache as soon as the 409 arrives** (`remember`), not only on Reload. The open page still shows the user's copy and the message until they reload or cancel.
5. **`useShownRecord` replaces `useVersionedRecord`** (it doesn't wrap it), for both callers.

## Interface

```ts
const shown = useShownRecord<Gig, Partial<GigInput>>(id, {
  peek, load, save, remember, // this phone's copy, and the server
  held: editing || editingDetails || importBusy,
  loadFailed: "Could not load this gig.",
});
// { record, loadError, saving, error, conflict, save, reload, dismiss }
```

- Pages no longer call `load`, `refresh` or `catchUp`.
- The rule inside: once nothing is held, no save is running and no conflict is waiting, a newer copy shows as it arrives.
- A newer copy arriving is ignored while held, while a save runs, while a conflict waits for an answer, or when it is older than the one on show. After any other failed save it shows, and the message stays.
- The gig page's `peek` answers only when the Songs list is here too (without it the setlist would look empty). Its `load` is `loadGigAndSongs`, which also sets the page's songs; the hook knows about one record only.
- The song page never passes `held`.
- Load errors come from the hook; the pages keep their own `error` for everything else.

## Must stay true

- The cached copy shows on the very first render (scroll position needs it).
- A failed save never clears what was typed or ticked. An import that conflicts keeps its panel and ticks, with Reload on offer.
- Added in review: Reload is off while an import runs. The import would add its songs to the setlist it started from and save that over the bandmate's.
- A newer copy never overwrites an open edit, and that edit saves against the version it started from.
- A save that answers after moving to another song leaves the new one alone.

## Tests

Start with failing tests for the fault: Cancel after a conflict, and Cancel after a conflict followed by a save with no signal.

- The 17 `useVersionedRecord` tests stay, adjusted. The one saying the copy isn't stored before Reload changes (decision 4).
- 7 page tests move to the hook:
  - Gig page: after 60 seconds shows the old copy then the new one; keeps the old copy when the refresh fails; shows the newer copy once the edit is cancelled; shows it after Save with nothing changed.
  - Song page: the same first two; "keeps the new key, so the next tap isn't a false conflict".
- The other page tests stay: they are the only check that each page is connected properly (each source of `held`, the notice, Reload).
- `GigPage.test.tsx:1057` ("keeps Reload on offer after a setlist clash…") relied on Cancel leaving the conflict. Rewrite it with a conflict from a cover photo.
- New page tests: each of the three Cancels, and both edits open.

## Not included

`SongFormPage` keeps its own conflict handling. The song page has no Cancel, so only decision 4 changes what it does.
