Fix one bug in the real app (Stereo Set): importing a playlist that makes a setlist too long adds the songs anyway. Check and fix only this. Don't touch `prototype/`.

**What goes wrong**

A setlist can hold at most 100 songs (`LIMITS.gigSongs` in `src/shared/types.ts`). In `src/app/pages/GigPage.tsx`, `addFromPlaylist` (line 180) first adds the ticked songs to Songs (`api.importSongs`), and only then saves the setlist. If the setlist would go over 100, the server refuses that save ("a setlist can hold at most 100 songs", `netlify/functions/lib/repo.ts`, line 134). The setlist stays as it was, but the new songs are already in Songs.

Example: a gig with 7 songs and a playlist with 96 other songs, all ticked. The setlist is refused, and Songs has 96 new songs that nobody meant to keep on their own.

This was proven against the server code with a store in memory, not by hand on the live site.

**Done when**

- A choice that is sure to go over 100 is stopped before anything is added, with a message saying how many songs still fit. The ticks stay as they were.
- Songs that are already in the setlist don't count twice.
- A test shows that nothing is added to Songs in that case.
- `npm test` and `npm run build` pass.

Reproduce it before you change anything. Follow `CLAUDE.md`. Don't commit, push or merge unless the user says so.
