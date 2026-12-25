# Calendar: design

Agreed with the user in conversation, 2026-12-25. Words in **bold** on first use are defined in `GLOSSARY.md`.
The look and the behaviour were agreed on a clickable prototype of the whole calendar.

## Goal

Each **HQ** has a **calendar**. Bands plan their rehearsals and other **events** there, and see them together with their gigs. Today the site only knows gigs, so everything else is planned in chats.

## What was agreed

### The page

- **Calendar** is a tab of its own, between Gigs and Songs. Gigs stays the first tab, and gets a ticket icon, since the calendar icon now belongs to Calendar.
- A switch chooses **Month** or **List**. Each view gets the whole page. The page remembers the view, the month, whether past dates are shown, and how far it was scrolled, while the site stays open. The month in sight carries over from one view to the other.
- Month: a big grid with labels. Weeks start on Monday. Each day shows up to two bars, each with its time and title, then "+N more". There are buttons for the previous month, the next month and Today, and a legend of the colours with "Edit categories".
- Tapping a day opens a sheet with everything on it, or "Nothing on this day.". For today and later days it also has "New event on this day".
- List: what is coming, grouped by month. "Show past" adds what has been, and "Hide past" takes it away again.
- On one day the order is: all day first, then by start time. A gig comes before an event at the same time.
- With nothing planned, the page says "Nothing planned yet" and "Add your first event with New event. Your gigs appear here by themselves."
- Without internet the calendar opens with what the phone last loaded, and says "No internet" and "This is what this phone last loaded. Changes need internet.". New event, Edit, Delete and Edit categories are off then.

### Events

- Any **member** can add, change and delete events. A change gets the usual **conflict** notice and Reload when someone else changed the event first; deleting, as with a gig, doesn't check for that.
- Needed: a title (at most 100 characters), a **category** and a date. Optional: a start, an end, a location (at most 200) and notes (at most 2000).
- An event without a start is all day.
- An end earlier than the start is after midnight, shown as "the next day". An end equal to the start is refused: "The end is the same as the start.". An event has one date, no end date and no time zone.
- A new event can't be in the past: "The date can't be in the past.". The phone checks this when saving; the server doesn't, since it can't know the band's time zone. Past events can still be corrected and deleted.
- "Also add for the next N weeks" (at most 12) is only on New event. It makes separate events; after that each is on its own.
- A new event starts at 19:00, with no end and the first category. Moving the start keeps the length.
- Tapping an event shows its details, with Edit and Delete. Delete asks first: `Delete "…"?`, with the date and "This cannot be undone.".
- Leaving a changed form asks first. A failed save keeps everything that was typed.
- After a change the calendar shows that event's month and says what happened: "Added on …", "Added 5 events, up to 22 January.", "Saved.", `Deleted "…".` Deleting is the exception: the event is gone, so the calendar stays where it was.

### Choosing a time

- The time opens as a wheel under its row, as on an iPhone: hours and minutes, minutes in steps of five, both going round. Only one wheel is open at a time.
- Ends, when empty, opens one hour after the start, and has "No end". A gig's start time uses the same wheel, opens at 19:00 and has "Remove time".
- It also works with the arrow keys, by typing digits, by clicking and with the mouse wheel. Escape closes the wheel.

### Categories

- A category is a name (at most 30 characters) and one of six colours: green, orange, purple, pink, brown or grey.
- Every HQ, also those that exist already, starts with Rehearsal (green) and Recording (orange).
- Any member can add, change and delete them, on a Categories page that leads back to the calendar. A new one can also be added inside the event form.
- Gig is not a category, and the name is refused: "Gigs are already on the calendar. Choose another name.". So is a name the HQ already has: `The band already has "X". Choose another name.`. Capital letters make no difference for either.
- Deleting a category that events use asks for another category for those events first. No event is ever deleted with its category. At least one category always stays.

### Gigs

- Every gig is on the calendar by itself, with a ticket icon and the site's accent colour. Tapping it opens the gig, whose back link then returns to the calendar.
- Gigs are still made and changed only in the Gigs tab. A gig is never called an event.
- A gig gets an optional start time and location, in the New gig and Edit details forms. They show on the gig's page, in the Gigs list and on the calendar. A gig without a time shows none, and isn't called all day.
- In the gig's Edit details form there is space between Save and Cancel and the Stage mode button. On today's site they touch.

### How it is stored

- Events are records of their own under `events/` in the HQ's part of the store. All of an HQ's categories are in one record, so checks on names and on the last category can't be passed by two saves at once. An HQ without that record has the two it starts with.
- An event whose category is gone, because it was deleted at the same moment, shows as the HQ's first category.

### Not in this version

- Reminders. A link that a phone's own calendar can subscribe to is the next small project; notifications come only if they are missed after that.
- Answers from members ("can come").
- Real repeating events, where changing one changes all.
- Songs to practise at a rehearsal. They can go in the notes.
