// Copies everything the site stores in one namespace of Supabase into a new folder on this computer, then checks the copy.
// Usage: node --env-file=.env --import tsx scripts/backup-store.ts --namespace prod --to <new empty folder>
// Only reads the store. The folder then holds private data (emails, logins, invite codes): keep it out of synced folders and Git.
import { resolve } from "node:path";
import { backupStore } from "./lib/backup";
import { openStore, readFlags, required, runCommand } from "./lib/commandLine";

const USAGE =
  "usage: backup-store --namespace <ns> --to <new empty folder>\n" +
  "  --namespace (prod, dev, …) is the Supabase side and has no default.\n" +
  "  --to must be new or empty, and outside any Git checkout. Not in a synced folder either, such as OneDrive\n" +
  "  or Google Drive: a backup holds people's emails, login records and working invite codes.\n" +
  "  Take it at a quiet moment: people using the site meanwhile can make it stop, or need a new run.\n" +
  "  Don't paste the output of a failed run anywhere public: an error about a file can hold an invite code.";

runCommand("backup", USAGE, (argv) => {
  const flags = readFlags(argv, ["namespace", "to"], []);
  const namespace = required("namespace", flags.namespace);
  const to = resolve(required("to", flags.to));
  return {
    label: `supabase (namespace ${namespace}) → ${to}`,
    run: (log) => backupStore(openStore("supabase", namespace), to, log),
  };
});
