# Stereo Set

A website where each band keeps its own gig setlists, chord sheets, and mp3s of unreleased songs. It works on phones and desktop, and keeps working offline for anything you've opened.

People sign up, and each band has an **HQ** that only its members can open. Without logging in, only the welcome page and Tools open.

> **Not live yet.** Until the launch, the live site still runs the version before this one. It has no login: anyone with its address can view, change and delete everything, including the mp3s. Until then, only share that address with the band.

## What it does

- **Accounts and HQs**
  - Sign up with email or Google, and pick the name your bandmates see.
  - Create an HQ for your band, with an optional band cover photo, and invite members with a link or a code that works for one day.
  - Be in several HQs and switch between them. Nothing is shared between HQs.
- **Songs**
  - Paste an Ultimate Guitar chords link and the site imports the title, artist, key, capo and chords. If the import fails, paste the chords instead.
  - **Transpose** changes the key for the whole band, with a flats/sharps switch.
  - **Lyrics mode** hides the chords. **Print lyrics** prints a song with or without chords.
  - Autoscroll, text size (A− / A+), and **Stage mode**, which goes fullscreen and keeps the screen on.
  - A song can have a tempo and beats per bar, a Spotify link to play the original recording, and up to 5 YouTube reference videos.
- **Gigs**
  - A name, a date and an ordered setlist, split into Upcoming and Past.
  - Set breaks, a note on any song, drag to reorder, and add several songs at once.
  - **Import Playlist** turns a Spotify playlist into a setlist (or paste a "Title - Artist" list).
  - Swipe between songs, print the setlist or its lyrics, and **Save for offline** before a gig.
- **Original Songs:** upload mp3s (max 25 MB each). Each one gets its own song page, for lyrics and chords.
- **Tools:** a chromatic tuner and a metronome. Each song page has the metronome too, starting at the song's tempo.

See [CHANGELOG.md](CHANGELOG.md) for the details of each feature.

## Run it on your computer

You need Node.js 22 or newer.

```bash
npm install
```

Logging in goes through a [Supabase](https://supabase.com) project, so the site needs one on your computer too. Copy `.env.example` to `.env` and fill in `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. Without them, nothing that needs a login works.

```bash
npm run dev
```

Then open http://localhost:8888. Songs, gigs, HQs and mp3s you add stay on your computer, unless `.env` sets `STORAGE_BACKEND=supabase`. Accounts are always made in the Supabase project. Run only one `npm run dev` at a time.

Run the tests, and build (the build also type-checks):

```bash
npm test
npm run build
```

With Chrome installed, `npm run check:covered` also checks that nothing on the screen covers a button or a line of a song.

## Deploy on Vercel (free Hobby plan)

Hobby is for non-commercial use. Accounts, songs, gigs and mp3s are stored in a [Supabase](https://supabase.com) project (its free plan is enough), set up with the files in `supabase/migrations/`.

1. Push this repository to GitHub.
2. In Vercel, choose **Add New → Project**, then import the GitHub repository. The project's name becomes the site's address (`<name>.vercel.app`). Choose it with care: phones keep stage notes, settings and saved gigs per address, so changing it later loses them.
3. Leave the build settings alone: Vercel reads them from `vercel.json`.
4. Before you deploy, add these environment variables:

   | Name | Production | Preview |
   |---|---|---|
   | `STORAGE_BACKEND` | `supabase` | `supabase` |
   | `STORAGE_NAMESPACE` | `prod` | `dev` |
   | `SUPABASE_URL` | your project's URL | same |
   | `SUPABASE_SECRET_KEY` (mark it Sensitive) | your project's secret key | same |
   | `CRON_SECRET` (mark it Sensitive) | a long random value | leave it out |

   Preview deployments then use data of their own, never the bands'. Accounts are shared between the two. `CRON_SECRET` turns on the daily clean-up, which removes HQs that were deleted more than 30 days ago.
5. Deploy, then set **Settings → General → Node.js Version** to 22.x.
6. In Supabase, set up the emails, the addresses people may return to, and Google. The exact settings are in Task 16 of [the accounts plan](docs/superpowers/plans/2026-12-24-accounts-and-hqs.md).

Supabase pauses a free project after about a week without visits. If the site stops loading songs, open the Supabase dashboard and restore the project.

The site used to be on Netlify. Until the launch, that old address still runs the version of 2026-12-23. From the launch on it only shows that Stereo Set has a new address, with a button that takes a phone's stage notes and settings along. `VITE_NEW_ADDRESS`, set when that site is built, turns this page on.

### Check after the first deploy

- Open the site without logging in. It should show the welcome page, and `/api/me` should say you're not logged in.
- Sign up with an email address. The email should arrive, and its button should finish the sign-up. Then create an HQ.
- Open a song link directly (for example reload a song's page). It should load the song, not a Vercel error page.
- Import an Ultimate Guitar link. Ultimate Guitar may block requests from Vercel's servers; if so, the site switches to the paste box.
- Transpose a song on one phone, then reload it on another phone. Both should show the same key.

## Back up and move data

These commands work on the Supabase project named in `.env`.

Copy everything in one namespace into a new, empty folder outside the repository, and compare every item. Run it at a quiet moment, when nobody is editing, and don't paste what it prints anywhere:

```bash
node --env-file=.env --import tsx scripts/backup-store.ts --namespace prod --to <folder>
```

The folder then holds everything: the bands' songs and mp3s, people's names and emails, login records and invite codes that still work. Keep it private, and not in a synced folder such as OneDrive or Google Drive.

Copy the songs, gigs, recordings and photos from before HQs into an HQ. `--dry-run` only shows what would be copied; leave it out to copy. The HQ must be new, with nothing in it yet, also no band cover photo. The original stays as it is:

```bash
node --env-file=.env --import tsx scripts/move-into-hq.ts --namespace prod --hq <id> --dry-run
```

## Notes for this computer

`package.json` swaps Rollup's native binary for `@rollup/wasm-node`, because Windows Application Control blocks the native one here. The swap also works on Netlify, just with slightly slower builds. You can remove the `overrides` entry if the project moves to a machine without that block.
