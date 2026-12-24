import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { folderKV, UNFINISHED } from "./folderKV";
import { mirrorStore, type MirrorReport, type MirrorSource } from "./mirror";

/** The Git checkout `path` is in or would be in, links followed. */
function checkoutAround(path: string): string | null {
  let at = path;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  if (!existsSync(at)) return null;
  for (at = realpathSync(at); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return at;
    if (dirname(at) === at) return null;
  }
}

/** Throws unless `folder` is a good place for a backup: outside any Git checkout, and new or empty. */
function checkFolder(folder: string): void {
  // A backup holds people's emails and logins: in a checkout it could be committed.
  const checkout = checkoutAround(folder);
  if (checkout) throw new Error(`${folder} is inside the Git checkout ${checkout}, and a backup holds private data: choose a folder outside it`);
  if (!existsSync(folder)) return;
  if (!statSync(folder).isDirectory()) throw new Error(`${folder} isn't a folder`);
  if (readdirSync(folder).length > 0) throw new Error(`${folder} isn't empty: choose a new or empty folder`);
}

/**
 * Copies everything in `store` into `dir`, a new or empty folder, and checks the copy. `folderKV(dir)` then reads it.
 * Until that is done, and for good when it is cut short, an item differs or one was added meanwhile, the folder holds a file saying it isn't
 * finished, and folderKV refuses it.
 */
export async function backupStore(store: MirrorSource, dir: string, log?: (line: string) => void): Promise<MirrorReport> {
  const folder = resolve(dir);
  checkFolder(folder);
  if ((await store.list("")).length === 0) throw new Error("there is nothing in the store, so nothing was backed up: check --namespace");

  mkdirSync(folder, { recursive: true });
  const target = folderKV(folder);
  const marker = join(folder, UNFINISHED);
  writeFileSync(marker, "This backup was cut short, or the site changed while it was made. Delete the folder and make a new one.\n");
  const report = await mirrorStore(store, target, { dryRun: false, allowDelete: false, advice: { added: "Make a new backup" }, log });
  if (report.mismatches.length === 0) rmSync(marker);
  return report;
}
