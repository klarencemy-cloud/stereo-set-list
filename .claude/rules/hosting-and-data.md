---
paths:
  - "scripts/*.ts"
  - "scripts/lib/**"
  - "supabase/**"
  - "vercel.json"
  - "netlify.toml"
  - ".env.example"
  - "public/_redirects"
  - "public/_headers"
  - "netlify/functions/lib/store.ts"
  - "netlify/functions/lib/supabaseKV.ts"
  - "src/app/main.tsx"
  - "src/app/moveDevice.ts"
  - "src/app/**/MovedPage.tsx"
---

# Hosting and stored data

## Vercel: the live site

- Project `stereo-set-list`, team `kla14`, free Hobby plan, functions in Singapore (`sin1`) beside the database. `vercel.json` holds the addresses, region and headers. Plan: `docs/superpowers/plans/2026-12-23-vercel-migration.md`.
- Production sets `STORAGE_BACKEND=supabase` and `STORAGE_NAMESPACE=prod`; previews use `dev`. Blobs can't be used there.
- Changed settings reach the functions only on a newly built deploy, never on republishing an old one.

## Supabase: the live storage

- Project `stereo-set-list`, ref `nlbagdhhyuzedyedtoam`, Singapore. On the free plan it pauses after about a week without visits.
- Locally, data is kept in a local Blobs store, unless `.env` sets `STORAGE_BACKEND=supabase`, which then uses `dev`.
- Netlify Blobs still holds the data from before 2026-12-19, but is not a way back.

## The way back to before HQs

Revert the merge of PR #71 and let Vercel build. That version reads the originals at the top of the `prod` store, so anything added in HQs doesn't show there. Vercel's own rollback to a deploy from before 2026-12-24 doesn't work: those hold a deleted Supabase key. Plan: `docs/superpowers/plans/2026-12-24-accounts-and-hqs.md`.

## Netlify: the old address

- https://stereo-set.netlify.app only shows `MovedPage`. It has no Supabase settings, its builds are stopped and its older deploys are deleted, so a change to `MovedPage` reaches it only when the user turns builds on for one deploy.
- `VITE_NEW_ADDRESS`, set only in Netlify's Production context, makes a build show only `MovedPage`, at every address (`src/app/main.tsx`). Its link carries the phone's `stereo-set:` settings to the new address (`src/app/moveDevice.ts`), and the page removes the old app's service worker and saved copies.

## Routing

The SPA fallback is `public/_redirects` on Netlify and the rewrite to `/index.html` in `vercel.json` on Vercel. `netlify.toml` `[dev]` runs Vite as a custom framework, so add no redirect rules there.

## Scripts

Each checks its own result. Do a dry run first where there is one, and drop `--dry-run` to write. They share `scripts/lib/commandLine.ts`.

- Copy everything between backends (`scripts/lib/mirror.ts`; swap `--from` and `--to` for the other way):
  `node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev --dry-run`
  Blobs needs `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN`. It refuses key prefixes missing from `STORED_KEY_KINDS` in `repo.ts`, an empty source, and, without `--allow-delete`, a copy that would delete what only the target has.
- Back up one namespace into a new, empty folder outside any Git checkout (`scripts/lib/backup.ts` over `folderKV.ts`):
  `node --env-file=.env --import tsx scripts/backup-store.ts --namespace prod --to <folder>`
  An unfinished backup keeps a file `UNFINISHED-BACKUP` and can't be read back.
- Copy the data from before HQs into an HQ (`scripts/lib/moveIntoHq.ts`):
  `node --env-file=.env --import tsx scripts/move-into-hq.ts --namespace prod --hq <id> --dry-run`
  It only adds, never changes the original, and refuses once either side was edited after an earlier run.
