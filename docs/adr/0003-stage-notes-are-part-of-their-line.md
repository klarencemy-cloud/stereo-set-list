# Stage notes are part of their line

A stage note sits at the end of the line it is about, as part of that line, rather than floating over the slide where it was dragged. It wraps with the line and takes room when the song is cut into slides, so it moves with the words when the text size, columns or Lyrics/Both/Chords change, never covers them, and never changes the slide area on one slide only (the cause of the setlist note's bug, where Next bounced back to slide 1). The cost is that a note can push a line onto the next slide.

## Considered options

- **Dragged anywhere on the slide** (built first, removed in 2026-12): it stayed where it was dropped while the words moved away from it when the text size or columns changed, and several notes ended up scattered over the wrong slides.
- **Pinned to a word, floating just above it**: it follows its word, but covers part of the line above.
- **On a line of its own under the line**: it takes a whole line even for one word.
- **In a margin beside each column**: the slide area stays the same on every slide, but the lyrics lose about a third of their width, even on slides without a note.

The four were tried side by side in a throwaway prototype (kept out of the repo), not part of the app.
