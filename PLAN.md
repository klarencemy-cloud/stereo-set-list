# Plan: review and fixes (2026-12-23)

Branch `chore/review-and-fixes`, cut from `fix/gig-bar-end-of-set`. Nothing is pushed or deployed, and no real storage
(Blobs or Supabase) is read or written: server work is tested with the in-memory store and a fake `fetch`.

There was no `TODO.md`, so `TODO.md` is built from four read-only reviews (bugs; security and data loss; mobile UI and
accessibility; performance and missing tests). A finding goes in only once it was confirmed in the code.

1. Make the test suite trustworthy (it failed from a `c:` terminal).
2. Work down `TODO.md`, one item at a time: write a failing test, fix it, run every test and the build, tick, commit.
3. An item that fails three times, or that needs a real phone or the band's decision, is marked BLOCKED with the reason.
4. A fresh reviewer reads the whole diff; fix what is real.

Rules kept throughout: saved data keeps its format; no test is deleted, skipped or weakened (a test that asserts a bug is
changed on purpose and named in the commit); no new features (those go in `IDEAS.md`).
