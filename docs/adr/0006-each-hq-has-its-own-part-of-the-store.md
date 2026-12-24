# Each HQ has its own part of the store

An HQ's songs, gigs, recordings and photos are kept under `hq-data/<hqId>/`, with the same keys below it as the single band had before. The code for songs and gigs gets a view of the store that can only see that one part (`scopedKV`). It doesn't know that other HQs exist, so a mistake in it can't show or change another band's songs. The HQ is also part of every address (`/api/hq/<hqId>/songs/<id>`), and one check, `inHq`, confirms the login and the membership before any of that code runs.

## Considered options

- **An HQ id on every song, gig and recording.** This was rejected because every read would have to remember to filter on it. Forgetting once would show one band's songs to another.
- **New database tables with Supabase's access rules.** This was rejected because the site would need a second way of storing things, and Blobs couldn't follow. The rules also wouldn't help much: the functions use the secret key, which skips them.
- **The open HQ in a cookie or header, with the addresses unchanged.** This was rejected because phones keep saved copies by address, so two HQs' songs could mix there.

## Consequences

- The HQ record alone decides who is a member. The list of HQs on a person's record is only for finding them.
- A new function for a band's data goes through `inHq`, and gets its store from there.
- Moving a band's data in is a copy to longer keys. Ids stay the same, and the original isn't touched.
- Nothing is shared between HQs. Copying a song from one to another would have to be built on purpose.
