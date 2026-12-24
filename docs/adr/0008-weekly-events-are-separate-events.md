# Weekly events are separate events

"Also add for the next N weeks" makes ordinary events, one for each week, and nothing remembers that they were made together. Changing or deleting one leaves the others alone.

## Considered options

- **Real repeats, with one record and a rule such as "every Friday".** This was rejected for now. Every change would have to ask "this one, or all of them?", moved and skipped weeks need exceptions, and bands move their rehearsals often. At most 12 weeks at a time keeps mistakes small.
- **Separate events that share a hidden series id.** This was rejected because nothing would use it yet.

## Consequences

- Moving every rehearsal to another day means changing each one.
- If real repeats come later, events made before then can't be recognised as a series.
