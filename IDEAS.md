# Ideas

Not in `TODO.md`, so not built. Small leftovers from the 2026-12-23 review.

- Shrink `public/logo-512.png` (558 KB) and `logo-192.png` (68 KB).
- Download a recording from the pieces already saved by Play, instead of fetching it again (`upload.ts` `loadTrackUrl`).
- Refuse an upload part whose size doesn't match the file, and a gig date that doesn't exist (2027-02-31). Neither can happen from the app itself.
- Show Download, Rename and Delete errors next to the recording they are about, not above the list.
- "Chords: on" reads to a screen reader as "Chords: on, not pressed".
- A band key field on Edit song.
- Warn before leaving a half-filled New gig form or a running upload.
- Run the storage contract against a test Supabase project in CI.
