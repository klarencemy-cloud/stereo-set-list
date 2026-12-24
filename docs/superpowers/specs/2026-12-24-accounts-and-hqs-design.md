# Accounts and HQs: design

Agreed with the user in conversation, 2026-12-24. Words in **bold** on first use are defined in `GLOSSARY.md`.
The build plan is `docs/superpowers/plans/2026-12-24-accounts-and-hqs.md`.

## Goal

Any band can use the site. People sign up, and each band has an **HQ** that only its **members** can open. Today the site has one band's data and no login: anyone with the address can read and change everything.

## What was agreed

### Accounts

- Log in with email and password, or with Google. A new email account must confirm its address first, and types its password again on the page the email opens; that one becomes the account's password, so nobody who signed up earlier with someone else's address can get in. "Forgot password" works from the first day.
- Everyone picks a **display name**. Bandmates see it, and never the email address.
- Logged out, only the welcome page (log in, sign up) and Tools (tuner, metronome) open.
- People can delete their account. What they added stays with each band. An owner must first hand over or delete every HQ they own.

### HQs and roles

- Anyone with an account can create and join as many HQs as they like. One is shown at a time and nothing is mixed. Songs can't be copied between HQs in this version.
- Deleting an HQ asks for its name to be typed. The owner or an admin can bring it back for 30 days; then it is gone for good.
- Leaving or being removed ends access at once. What the person added stays.

| | Member | Admin | Owner |
|---|---|---|---|
| Add, change and delete gigs, songs and recordings | yes | yes | yes |
| Create and cancel the invite | yes | yes | yes |
| Leave | yes | yes | after handing over |
| Rename the HQ; delete it and bring it back; change the band cover photo | | yes | yes |
| Make a member an admin; remove a plain member | | yes | yes |
| Take admin away; remove an admin; hand over the HQ (the old owner stays as an admin) | | | yes |

### Invites

- A link and a code that do the same thing, for example `/join/K7QM-42XP`. An invite works for 1 day and for any number of people. Joining is instant after pressing Join.
- An HQ has one working invite at most. Making a new one, or removing a member, ends the old one.

### Band cover photo

- One per HQ, optional, separate from each gig's own photo. It shows as a banner on the HQ page and on the "Join … HQ?" page, as a small square in the top bar and the switcher, and on gigs with no photo of their own.
- Any shape works. The banner always shows the whole photo, with a blurred, darker copy filling the space around it. Small squares are cropped.
- An HQ without one shows a coloured tile with its first letter, on its gigs too. The lightning bolt stays the website's own logo.

### Phones and offline

- No signal never logs anyone out.
- Logging out takes saved songs, gigs and recordings off the phone. It also hides that person's stage notes, which come back when the same person logs in there again.
- A removed member's phone loses the saved copies of that HQ the next time it is online.

### Old address and existing data

- Today's data moves into Stereobloc HQ, with the user as its owner, after a full backup.
- The Netlify address becomes a "we've moved" page with one button. The button still carries that phone's settings and stage notes. Netlify stops being the way back, and old deploy links must stop reaching the data.
- One launch, after everything has been tested on a preview with made-up data.

### Look

Prototype A, "Simple": https://claude.ai/artifact/3u912Uhah6QYhGTgja65TR (private to the user). Its wording and layout are the reference for every screen. The plan quotes the wording that tests pin.

## How it is built

### 1. Logging in: Supabase checks who you are, the site keeps you logged in

Supabase Auth holds the passwords, sends the emails and handles Google. Only our functions talk to it. After it says who someone is, our function makes a random login token, stores its hash, and sets an `HttpOnly` cookie.

Why not keep Supabase's own login in the browser: cover photos and recordings are loaded by `<img>` and `<audio>`, which can send a cookie but not a login header. Supabase's own tokens also last about an hour and must be renewed; a page that loads ten photos at once would try to renew ten times. Our token needs one lookup and can be ended at once.

- The cookie is `HttpOnly`, `SameSite=Lax`, `Secure` (except on localhost), and lasts 400 days, renewed while in use.
- Changes (anything but GET) from another site are refused.
- Choosing a new password logs the person out everywhere else.
- Email links open a page with a button, and only pressing it uses the link. Mail scanners open links, and each works once.
- Supabase counts login attempts per internet address. Ours would all come from Vercel's, so the function passes on the visitor's address (`Sb-Forwarded-For`). This needs a Supabase setting turned on.

### 2. Each HQ has its own part of the store

People, HQs, invites and logins are records in the existing store, like songs and gigs. No new database tables. An HQ record holds its members, roles and current invite, so one safe write changes them together.

| Key | Holds |
|---|---|
| `people/<personId>` | display name, ids of their HQs |
| `sessions/<personId>/<hash>` | one login on one phone |
| `hqs/<hqId>` | name, cover, members with roles, invite, deleted date |
| `invites/<code>` | which HQ the code is for |
| `hq-data/<hqId>/songs/…`, `gigs/…`, `tracks/…`, `covers/…`, `audio/…` | exactly today's keys, one level down |

Today's `makeRepo` runs unchanged on a view of the store that can only see one HQ's part. So a mistake in song code can't reach another band's songs. The HQ record, not the person's list, decides who is a member.

### 3. The HQ is part of every address

`/api/songs/<id>` becomes `/api/hq/<hqId>/songs/<id>`, and the same for gigs, tracks and covers. One function, `openHq`, checks the login and the membership before any of them runs. The phone's saved copies are kept by address, so two HQs can't mix there either.

Page addresses (`/gigs/<id>`) don't change. The phone remembers which HQ is open. When a link is for another of the person's HQs, the page finds it there and switches.

Changing HQ, logging in and logging out load the page anew. That clears everything held in memory at once.

### 4. What the phone does when access ends

Losing access must not throw away typed text or blank a stage screen mid-song. So a refused request shows a message, and the page changes only on the next move to another page. The service worker deletes the saved copies straight away.

Logging out needs a connection, because only the server can end the login. Without one, the app says so and changes nothing.

### 5. Launch

The new version starts with no HQs. The user signs up, creates Stereobloc HQ, and a script copies today's data into it and compares every item. The original stays where it is, untouched, until the user says it can go.

Replacing the Supabase secret key cuts off every older version on Vercel and Netlify at once, since each was built with the old key. Older Netlify deploys from before 2026-12-19 use Netlify's own storage instead and must be deleted.

## Known limits

- **Shared space.** Supabase's free plan has 1 GB of file storage for all bands together. If it fills, uploads and downloads both fail for everyone until there is room. The user chose no limit per HQ; 25 MB per recording stays.
- **Email.** Sending from a plain Gmail account is untested until the setup step. Supabase's guide describes Google Workspace. If Gmail refuses, launch waits for another sender.
- **Google inside Messenger or Facebook.** Google may refuse to log in there. The invite page says to open it in Chrome or Safari.
- **Local work now needs Supabase settings**, since logging in does. Storage itself can still be Blobs locally.
- **One login service for testing and live.** An account made on a preview can log in on the live site too, but starts there with no HQs. Deleting it on one deletes the login for both.

## Not in this version

Copying songs between HQs, limits per HQ, an approval step for joining, changing your email address, a list of the phones you're logged in on.
