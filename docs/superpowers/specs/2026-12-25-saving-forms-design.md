# The song and event forms save the way everything else does

Candidate 3 of the architecture review of 2026-12-25, at `741a709`. Agreed with the user on 2026-12-25.

## The problem

`SongFormPage`, `EventFormPage` and the edit sheet of `CategoriesPage` each wrote out how a save goes. They drifted. Reproduced with throwaway tests:

- The song form, left while it saves, adds or deletes, pulls the person off the page they went to. The event form doesn't.
- The song form shows raw error text ("Unexpected token '<'...") and other words without signal; for a song deleted meanwhile it says "song not found".
- On the song form, an import that fails after a conflict shows its own error with the conflict's Reload. One that works takes Reload away.
- On both forms, going straight from one record's edit page to another's (several steps back in the browser's history) lets the first one's answer land on the second one's form. Reload then fills in the wrong record.

## Decisions

1. **No module for "editing something a bandmate can change too".** It would be shallow. Loading differs in all three (one song that may be in another HQ; an event found in a list, with the categories; nothing), and so does what follows a save (where to go, what is said, which lists change, where the focus goes). Each would be an option. What they do share is `useSend` and `usePageSend`.
2. **`useShownRecord` isn't extended to forms.** Its rules are the opposite: this phone's copy first, newer ones replace it, and a change shows before it is stored. A form loads fresh, never changes under what is typed, and keeps that apart from the record.
3. **The song form's Save and Delete, and the event form's Save, go through `useSend`,** which isn't changed. Each page keeps its own loading.
4. **An answer that comes after the form was left moves nobody.** The save or delete itself still goes through.
5. **A conflict is one value: its message and the bandmate's version together,** as in the category sheet. It stays until Reload or the next save, also when something is imported or a delete fails meanwhile. Reload waits while a delete or an import is on its way. No shared helper for it: it would hide very little. A fourth form would be the time to think again.
6. **Import has its own message and never holds up Save.**
7. **Each record gets a form of its own:** going from one edit page to another starts afresh.
8. **Words on the song form:** "You need a connection to save a song.", "This song was deleted." when it was deleted meanwhile, "Something went wrong. Try again." for an answer that can't be read, and "You need a connection to change a song." when it can't load. Import and Delete follow the same rule.
9. **Save is off while the song is being deleted.**
10. **The category sheet and `usePageSend` stay as they are.** Only its conflict test grows: saving again after Reload sends the reloaded version.

## Must stay true

- A failed save keeps everything typed, and Reload stays the person's choice.
- The event form's words, focus and scrolling are the same.
- Nothing changes on the server, or in what is sent to it.
- StageView, `stage.ts`, and the Tracks, Gigs and Gig pages aren't touched.

## Not part of this

Text typed while a save is on its way is lost once that save worked, in all three forms. That needs a decision of its own.

## Tests

Through the pages (`SongFormPage`, `EventFormPage`, `CategoriesPage`) with only `api` replaced. A failing test for each fault comes first.
