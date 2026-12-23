# Stereo Set

A private website for the band: gig setlists, chord sheets, and mp3s of our unreleased songs. It works on phones and desktop, and keeps working offline for anything you've opened.

There is no login. Anyone with the site's address can view, add, change and delete everything, including the mp3s. Only share the address with the band.

## What it does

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

```bash
npm run dev
```

Then open http://localhost:8888. Data you add locally stays on your computer. Run only one `npm run dev` at a time.

Run the tests, and build (the build also type-checks):

```bash
npm test
npm run build
```

With Chrome installed, `npm run check:covered` also checks that nothing on the screen covers a button or a line of a song.

## Deploy on Vercel (free Hobby plan)

Hobby is for non-commercial use. Songs, gigs and mp3s are stored in a [Supabase](https://supabase.com) project (its free plan is enough), set up with the files in `supabase/migrations/`.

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

   Preview deployments then use data of their own, never the band's.
5. Deploy, then set **Settings → General → Node.js Version** to 22.x.

Supabase pauses a free project after about a week without visits. If the site stops loading songs, open the Supabase dashboard and restore the project.

The same code also runs on Netlify, with the settings in `netlify.toml` and the same environment variables. The band's old Netlify address still works, but its automatic builds are stopped, so it no longer gets new versions.

### Check after the first deploy

- Open `/api/songs`. It should show `[]` or a list.
- Open a song link directly (for example reload a song's page). It should load the song, not a Vercel error page.
- Import an Ultimate Guitar link. Ultimate Guitar may block requests from Vercel's servers; if so, the site switches to the paste box.
- Transpose a song on one phone, then reload it on another phone. Both should show the same key.

## Notes for this computer

`package.json` swaps Rollup's native binary for `@rollup/wasm-node`, because Windows Application Control blocks the native one here. The swap also works on Netlify, just with slightly slower builds. You can remove the `overrides` entry if the project moves to a machine without that block.
